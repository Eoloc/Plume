// Accès au disque de Notes (PLU-131) et de Tâches (PLU-135) : lire, écrire sans jamais laisser un
// fichier à moitié écrit, et ne jamais sortir du dossier choisi, même par un
// lien symbolique. Sans Electron, testé par store.test.ts.

import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  fsyncSync,
  futimesSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
  type Stats
} from 'node:fs'
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { MAX_NOTE_BYTES, type NoteLock } from '../../shared/notes.ts'
import { isVisibleFolder, noteNameOf } from './file-names.ts'

// Sous-dossier des notes dans le dossier choisi, et celui des tâches
// (src/main/tasks). Partout ici, top est l'un des deux.
export const NOTES_FOLDER = 'Notes'
export const TASKS_FOLDER = 'Tâches'

export interface FoundFile {
  folder: string
  // Nom exact, avec son extension.
  filename: string
  mtime: number
  birthtime: number
  size: number
  isRemote: boolean
}

export interface FoundTree {
  folders: string[]
  files: FoundFile[]
}

export function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 20)
}

export function errorCode(error: unknown): string {
  return error instanceof Error && 'code' in error ? String(error.code) : ''
}

// Vrai si ce chemin réel est dans ce dossier réel.
export function isInside(folder: string, path: string): boolean {
  const way = relative(folder, path)
  return way !== '' && way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

// Un nom seul : ni chemin, ni « .. », ni flux de Windows (« note.md:autre »).
export function isPlainName(name: string): boolean {
  return (
    name !== '' && name !== '.' && name !== '..' && !/[/\\:]/.test(name) && !name.includes('\0')
  )
}

// Fichier du nuage pas encore arrivé ici (OneDrive, iCloud Drive) : il a une
// taille, mais n'occupe rien sur le disque. Le lire le télécharge. Un petit
// fichier peut aussi n'occuper aucun bloc : il est lu comme les autres.
export function isRemoteFile({ blocks, size }: Pick<Stats, 'blocks' | 'size'>): boolean {
  return blocks === 0 && size > 1024
}

// Dossier des notes (ou un de ses sous-dossiers), vérifié à chaque opération :
// ni lui ni le chemin qui y mène ne sortent du dossier choisi.
export function checkedFolder(
  chosen: string,
  folder: string,
  shouldCreate = false,
  top = NOTES_FOLDER
): string {
  const root = realpathSync(chosen)
  const path = join(chosen, top, folder)
  if (folder !== '' && !isPlainName(folder)) throw new Error('Dossier refusé.')
  if (shouldCreate) mkdirSync(path, { recursive: true })
  if (!statSync(path).isDirectory() || !isInside(root, realpathSync(path))) {
    throw new Error('Ce dossier sort du dossier choisi.')
  }
  return path
}

export function checkedFile(
  chosen: string,
  folder: string,
  filename: string,
  top = NOTES_FOLDER
): string {
  if (!isPlainName(filename)) throw new Error('Fichier refusé.')
  const path = join(checkedFolder(chosen, folder, false, top), filename)
  const stats = lstatSync(path, { throwIfNoEntry: false })
  if (stats !== undefined && !stats.isFile()) throw new Error('Ce fichier est un lien.')
  return path
}

// Fichier temporaire à côté, vidé sur le disque, puis renommé : une coupure
// laisse l'ancien texte ou le nouveau, jamais un fichier vide. modified : date
// du fichier, en millisecondes, quand il ne fait que revenir de la corbeille.
export function writeAtomic(path: string, content: string, modified?: number): void {
  const temporary = join(path, '..', `.plume-${randomUUID()}.tmp`)
  try {
    const file = openSync(temporary, 'wx')
    try {
      const data = Buffer.from(content, 'utf8')
      for (let done = 0; done < data.length;) done += writeSync(file, data, done)
      if (modified !== undefined) futimesSync(file, modified / 1000, modified / 1000)
      fsyncSync(file)
    } finally {
      closeSync(file)
    }
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

export function decodeNote(data: Buffer): { text: string } | { lock: NoteLock } {
  if (data.length > MAX_NOTE_BYTES) return { lock: 'size' }
  try {
    // La marque d'ordre des octets est gardée : elle sera réécrite.
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
    return text.includes('\0') ? { lock: 'encoding' } : { text }
  } catch {
    return { lock: 'encoding' }
  }
}

export async function readNote(
  chosen: string,
  file: FoundFile,
  top = NOTES_FOLDER
): Promise<{ text: string } | { lock: NoteLock }> {
  if (file.size > MAX_NOTE_BYTES) return { lock: 'size' }
  return decodeNote(await readFile(join(chosen, top, file.folder, file.filename)))
}

export function readNoteNow(path: string): { text: string } | { lock: NoteLock } {
  return statSync(path).size > MAX_NOTE_BYTES ? { lock: 'size' } : decodeNote(readFileSync(path))
}

export async function eachLimit<Item>(
  items: readonly Item[],
  limit: number,
  run: (item: Item) => Promise<void>
): Promise<void> {
  const queue = items.values()
  const work = async (): Promise<void> => {
    for (const item of queue) await run(item)
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, work))
}

// Dossiers et fichiers des notes, sans les lire : un seul niveau de dossiers
// (aucun pour les tâches).
// Un lien symbolique n'est pas suivi. Échoue si le dossier choisi a disparu.
export async function readTree(chosen: string, topName = NOTES_FOLDER): Promise<FoundTree> {
  const root = await realpath(chosen)
  if (!(await stat(root)).isDirectory()) throw new Error('Dossier introuvable.')
  const tree: FoundTree = { folders: [], files: [] }
  const top = join(chosen, topName)
  let real: string
  try {
    real = await realpath(top)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return tree
    throw error
  }
  if (!isInside(root, real)) throw new Error(`Le dossier ${topName} sort du dossier choisi.`)

  const readFolder = async (folder: string): Promise<void> => {
    const path = join(top, folder)
    const entries = await readdir(path, { withFileTypes: true })
    await eachLimit(entries, 16, async (entry) => {
      const isNote = noteNameOf(entry.name) !== null
      // Un fichier de OneDrive est annoncé comme un lien : lstat tranche.
      const canBeFolder =
        topName === NOTES_FOLDER && folder === '' && !entry.isFile() && isVisibleFolder(entry.name)
      if (!isNote && !canBeFolder) return
      try {
        const stats = await lstat(join(path, entry.name))
        if (stats.isDirectory() && canBeFolder) tree.folders.push(entry.name)
        if (!stats.isFile() || !isNote) return
        tree.files.push({
          folder,
          filename: entry.name,
          mtime: stats.mtimeMs,
          birthtime: stats.birthtimeMs,
          size: stats.size,
          isRemote: isRemoteFile(stats)
        })
      } catch (error) {
        // Disparu entre la liste et sa lecture.
        if (errorCode(error) !== 'ENOENT') throw error
      }
    })
  }
  await readFolder('')
  await eachLimit([...tree.folders], 4, readFolder)
  return tree
}
