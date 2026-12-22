// Programme installé sur l'ordinateur avec lequel une extension discute
// (« native messaging » de Chrome, PLU-121) : le trouver, vérifier que
// l'extension y est autorisée, le lancer et échanger des messages avec lui.
// Sans Electron : testé par native-host.test.ts. Le lien avec les extensions
// est dans src/main/native-messaging.ts.
//
// L'application de bureau dépose un manifeste JSON (nom, chemin du programme,
// extensions autorisées), déclaré pour Chrome dans le registre de Windows ou
// rangé dans un dossier précis sous macOS. Le navigateur lance le programme et
// lui parle par son entrée et sa sortie standard : chaque message est du JSON
// en UTF-8, précédé de sa taille en octets (4 octets).

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve, win32 } from 'node:path'

export type NativeFailure =
  // Aucun programme de ce nom, manifeste illisible, ou programme disparu.
  | 'introuvable'
  // Le manifeste du programme ne cite pas l'extension.
  | 'non_autorisée'
  | 'lancement_impossible'
  // Le programme n'a pas respecté le format des messages.
  | 'message_illisible'
  // Le programme s'est arrêté de lui-même.
  | 'arrêt'

// detail part dans le journal : jamais le contenu d'un message, qui peut
// contenir un mot de passe.
export class NativeHostError extends Error {
  readonly failure: NativeFailure
  constructor(failure: NativeFailure, detail: string) {
    super(detail)
    this.failure = failure
  }
}

// ----- Messages -----

const HEADER_BYTES = 4
// Taille maximale d'un message du programme, comme dans Chrome.
export const MAX_HOST_MESSAGE_BYTES = 1024 * 1024

export function encodeMessage(message: unknown): Buffer {
  // undefined n'existe pas en JSON.
  const body = Buffer.from(JSON.stringify(message ?? null), 'utf8')
  const header = Buffer.alloc(HEADER_BYTES)
  header.writeUInt32LE(body.length, 0)
  return Buffer.concat([header, body])
}

// Rend les messages complets au fil des morceaux reçus, qui ne suivent pas le
// découpage des messages : un message peut arriver en plusieurs morceaux, ou
// plusieurs messages dans le même.
export function messageReader(): (chunk: Buffer) => Generator {
  let chunks: Buffer[] = []
  let size = 0
  // Octets à attendre avant de relire : la taille, puis le message entier.
  let needed = HEADER_BYTES

  return function* (chunk) {
    chunks.push(chunk)
    size += chunk.length
    while (size >= needed) {
      const data = Buffer.concat(chunks)
      const length = data.readUInt32LE(0)
      if (length > MAX_HOST_MESSAGE_BYTES) {
        throw new NativeHostError(
          'message_illisible',
          `message annoncé de ${String(length)} octets (1 Mo au plus)`
        )
      }
      const end = HEADER_BYTES + length
      const isComplete = size >= end
      const rest = isComplete ? data.subarray(end) : data
      chunks = [rest]
      size = rest.length
      needed = isComplete ? HEADER_BYTES : end
      if (isComplete) yield parseMessage(data.subarray(HEADER_BYTES, end))
    }
  }
}

function parseMessage(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8'))
  } catch {
    // Le texte de l'erreur de JSON.parse cite le message : il est écarté.
    throw new NativeHostError(
      'message_illisible',
      `message de ${String(body.length)} octets qui n’est pas du JSON`
    )
  }
}

// ----- Recherche du programme -----

// Nom d'un programme, selon la règle de Chrome. Il sert dans une commande et
// dans un chemin : rien d'autre n'est accepté.
export function isHostName(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(value)
}

// Chemins de manifestes dans la réponse de « reg query <clé> /ve ». Le nom de
// la valeur par défaut est traduit par Windows (« (Default) », « (par
// défaut) »…), de même que le texte d'une valeur vide : on ne se fie qu'au type
// de la valeur (REG_SZ) et à un chemin complet.
export function manifestPathsFromRegistry(
  output: string,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const paths = output.split(/\r?\n/).flatMap((line) => {
    const match = /^\s+\S.*?\s+REG_(EXPAND_)?SZ\s+(\S.*)$/.exec(line)
    const value = match?.[2]?.trim()
    if (!value) return []
    const path = match?.[1]
      ? value.replace(/%([^%]+)%/g, (text, name: string) => env[name] ?? text)
      : value
    return win32.isAbsolute(path) ? [path] : []
  })
  return [...new Set(paths)]
}

const system32 = (program: string): string =>
  join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', program)

// Lit le registre dans l'ordre de Chrome : l'utilisateur puis l'ordinateur, et
// pour chacun la partie 32 bits puis la partie 64 bits. Tout passe par une
// seule console invisible, mise en UTF-8 (chcp 65001) : sans cela, reg.exe
// remplace les lettres absentes de l'ancienne page de codes de Windows, et un
// chemin comme C:\Users\Éloïse devient introuvable.
function registryManifestPaths(name: string): Promise<string[]> {
  const reg = system32('reg.exe')
  const queries = ['HKCU', 'HKLM'].flatMap((hive) =>
    ['32', '64'].map(
      (view) =>
        `"${reg}" query "${hive}\\Software\\Google\\Chrome\\NativeMessagingHosts\\${name}" /ve /reg:${view}`
    )
  )
  const command = [`"${system32('chcp.com')}" 65001 >nul`, ...queries].join(' & ')
  return new Promise((done, fail) => {
    const child = spawn(system32('cmd.exe'), ['/d', '/s', '/c', `"${command}"`], {
      windowsHide: true,
      windowsVerbatimArguments: true,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    const output: Buffer[] = []
    child.stdout.on('data', (data: Buffer) => output.push(data))
    child.on('error', fail)
    // Une clé absente n'est pas une erreur : elle n'ajoute aucune ligne.
    child.on('close', () => {
      done(manifestPathsFromRegistry(Buffer.concat(output).toString('utf8')))
    })
  })
}

// Manifestes possibles d'un programme, du plus prioritaire au moins
// prioritaire. userData : dossier de données de Plume (macOS).
async function manifestPaths(name: string, userData: string): Promise<string[]> {
  if (process.platform === 'win32') return registryManifestPaths(name)
  if (process.platform !== 'darwin') return []
  const file = join('NativeMessagingHosts', `${name}.json`)
  return [
    join(homedir(), 'Library/Application Support/Google/Chrome', file),
    join('/Library/Google/Chrome', file),
    join(userData, file)
  ]
}

export interface HostManifest {
  // Chemin complet du programme.
  path: string
  allowedOrigins: string[]
}

// Manifeste d'un programme ; null s'il est mal formé ou décrit un autre
// programme. Sous Windows, le chemin du programme peut être donné par rapport
// au dossier du manifeste.
export function parseHostManifest(
  text: string,
  name: string,
  manifestPath: string
): HostManifest | null {
  let data: unknown
  try {
    // trim() retire aussi la marque UTF-8 que certains éditeurs mettent en tête.
    data = JSON.parse(text.trim())
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const manifest = data as Record<string, unknown>
  const path = manifest['path']
  const origins: unknown = manifest['allowed_origins']
  if (manifest['name'] !== name || manifest['type'] !== 'stdio') return null
  if (typeof path !== 'string' || path === '' || !Array.isArray(origins)) return null
  if (!isAbsolute(path) && process.platform !== 'win32') return null
  return {
    path: resolve(dirname(manifestPath), path),
    allowedOrigins: origins.filter((origin): origin is string => typeof origin === 'string')
  }
}

// Programme à lancer pour une extension ; lève NativeHostError sinon.
export async function findHost(
  name: unknown,
  origin: string,
  userData: string,
  search: (name: string, userData: string) => Promise<string[]> = manifestPaths
): Promise<string> {
  if (!isHostName(name)) throw new NativeHostError('introuvable', 'nom de programme invalide')
  const paths = await search(name, userData).catch((error: unknown) => {
    throw new NativeHostError('introuvable', `recherche impossible (${errorCode(error)})`)
  })
  let detail = 'programme non déclaré pour Chrome sur cet ordinateur'
  for (const manifestPath of paths) {
    const text = await readFile(manifestPath, 'utf8').catch(() => null)
    if (text === null) {
      // Sous macOS, ce sont les emplacements possibles : absent est normal.
      if (process.platform === 'win32') detail = `manifeste absent : ${shownPath(manifestPath)}`
      continue
    }
    const manifest = parseHostManifest(text, name, manifestPath)
    if (!manifest) {
      detail = `manifeste invalide : ${shownPath(manifestPath)}`
      continue
    }
    if (!manifest.allowedOrigins.includes(origin)) {
      throw new NativeHostError('non_autorisée', `extension absente de ${shownPath(manifestPath)}`)
    }
    const isFile = await stat(manifest.path).then(
      (stats) => stats.isFile(),
      () => false
    )
    if (!isFile)
      throw new NativeHostError('introuvable', `programme absent : ${shownPath(manifest.path)}`)
    return manifest.path
  }
  throw new NativeHostError('introuvable', detail)
}

// Chemin pour le journal, qu'Alexandre peut transmettre : sans le nom de son
// compte sur l'ordinateur.
export function shownPath(path: string, home: string = homedir()): string {
  return path.toLowerCase().startsWith(home.toLowerCase()) ? `~${path.slice(home.length)}` : path
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : 'erreur inconnue'
}

// ----- Lancement -----

// Lance le programme avec les arguments de Chrome. Un script .bat ou .cmd
// (fréquent pour un programme en Python) passe par cmd.exe : Windows ne sait
// pas le lancer directement.
export function launchHost(path: string, origin: string): ChildProcessWithoutNullStreams {
  const options = { cwd: dirname(path), windowsHide: true }
  if (process.platform !== 'win32') return spawn(path, [origin], options)
  // Fenêtre d'où vient la demande ; 0, comme Chrome pour un service worker.
  const args = [origin, '--parent-window=0']
  if (!/\.(bat|cmd)$/i.test(path)) return spawn(path, args, options)
  return spawn(system32('cmd.exe'), ['/d', '/s', '/c', `""${path}" ${args.join(' ')}"`], {
    ...options,
    windowsVerbatimArguments: true
  })
}

// Après la fin de la conversation, le programme a ce délai pour s'arrêter
// seul (son entrée est fermée) avant d'être arrêté.
const EXIT_DELAY_MS = 2000
// Sortie fermée : délai pour connaître le code d'arrêt du programme.
const EXIT_CODE_DELAY_MS = 500

export interface HostHandlers {
  onMessage: (message: unknown) => void
  // Fin de la conversation à cause du programme, une seule fois ; jamais
  // après close().
  onFailure: (error: NativeHostError) => void
}

export interface NativeHost {
  send: (message: unknown) => void
  close: () => void
}

// Ouvre une conversation avec un programme. Les messages envoyés pendant sa
// recherche partent dès qu'il est lancé.
export function openHost(
  launch: () => Promise<ChildProcessWithoutNullStreams>,
  { onMessage, onFailure }: HostHandlers
): NativeHost {
  let child: ChildProcessWithoutNullStreams | null = null
  let waiting: Buffer[] = []
  let isOpen = true

  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    waiting = []
    if (child) endHost(child)
  }
  const fail = (error: NativeHostError): void => {
    if (!isOpen) return
    close()
    onFailure(error)
  }
  // Un message peut mettre fin à la conversation : les suivants sont perdus.
  const deliver = (message: unknown): void => {
    if (isOpen) onMessage(message)
  }

  const start = async (): Promise<void> => {
    const started = await launch()
    child = started
    const read = messageReader()
    started.stdout.on('data', (chunk: Buffer) => {
      if (!isOpen) return
      try {
        for (const message of read(chunk)) deliver(message)
      } catch (error) {
        fail(asHostError(error, 'message_illisible'))
      }
    })
    started.stdout.on('end', () => {
      setTimeout(() => {
        fail(new NativeHostError('arrêt', 'le programme a fermé la conversation'))
      }, EXIT_CODE_DELAY_MS)
    })
    // À vider, sinon un programme bavard se bloque ; jamais noté : ce texte
    // peut citer un message.
    started.stderr.resume()
    // Écrire à un programme qui vient de s'arrêter lève une erreur sur son
    // entrée : l'arrêt lui-même est signalé par « close ».
    for (const stream of [started.stdin, started.stdout, started.stderr]) {
      stream.on('error', () => undefined)
    }
    started.on('error', (error) => {
      fail(new NativeHostError('lancement_impossible', errorCode(error)))
    })
    started.on('close', (code, signal) => {
      fail(new NativeHostError('arrêt', `code ${String(code ?? signal)}`))
    })
    if (!isOpen) {
      // Fermée pendant la recherche du programme.
      endHost(started)
      return
    }
    for (const data of waiting) started.stdin.write(data)
    waiting = []
  }
  start().catch((error: unknown) => {
    fail(asHostError(error, 'lancement_impossible'))
  })

  return {
    send: (message) => {
      if (!isOpen) return
      const data = encodeMessage(message)
      if (child) child.stdin.write(data)
      else waiting.push(data)
    },
    close
  }
}

function asHostError(error: unknown, failure: NativeFailure): NativeHostError {
  return error instanceof NativeHostError ? error : new NativeHostError(failure, errorCode(error))
}

// Ferme l'entrée du programme (les derniers messages partent d'abord), puis
// l'arrête s'il tourne encore.
function endHost(child: ChildProcessWithoutNullStreams): void {
  child.stdin.end()
  const timer = setTimeout(() => {
    child.kill()
  }, EXIT_DELAY_MS)
  timer.unref()
  child.once('exit', () => {
    clearTimeout(timer)
  })
}
