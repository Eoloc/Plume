// Mise à jour téléchargée, à installer au démarrage suivant (PLU-139). Rien ne
// s'installe à la fermeture de Plume : c'est souvent juste avant l'arrêt du PC,
// et un installeur coupé après la suppression de l'ancienne version ne laisse
// plus de Plume du tout.
//
// electron-updater ne connaît l'installeur qu'il a téléchargé qu'après une
// vérification sur Internet. Plume note donc lui-même où il est, sa version et
// son empreinte (update-pending.json, écrit par updates.ts), pour l'installer
// sans attendre le réseau.
//
// Un seul essai par version : il est noté avant de lancer l'installeur. S'il
// échoue, Plume s'ouvre dans la version actuelle, et la barre propose toujours
// « Mise à jour prête · Redémarrer ».
//
// Ici, rien d'Electron, pour le tester avec Node (update-pending.test.ts).

import { createHash } from 'node:crypto'
import { chmodSync, closeSync, copyFileSync, createReadStream, openSync, renameSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { parseLaunchUrl } from '../shared/launch-urls.ts'
import { compareVersions } from '../shared/updates.ts'

// Au-delà, un installeur encore ouvert est bloqué : Plume s'ouvre quand même.
export const INSTALL_TIMEOUT_MS = 5 * 60 * 1000

export interface PendingUpdate {
  version: string
  // Installeur téléchargé (chemin complet) et son empreinte, en base64.
  file: string
  sha512: string
  // Demandée d'un clic : elle s'installe même avec « seulement prévenir ».
  isRequested: boolean
  // Heure du lancement de l'installeur (Date.now()) ; null : pas encore essayé.
  attemptedAt: number | null
  // Liens cliqués ailleurs qui ont lancé Plume pendant l'installation : il les
  // ouvre ensuite.
  urls: string[]
}

// Relecture du fichier ; null s'il manque ou s'il est abîmé.
export function parsePendingUpdate(data: Record<string, unknown> | null): PendingUpdate | null {
  if (data === null) return null
  const { version, file, sha512, isRequested, attemptedAt, urls } = data
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version)) return null
  if (typeof file !== 'string' || file === '') return null
  if (typeof sha512 !== 'string' || sha512 === '') return null
  return {
    version,
    file,
    sha512,
    isRequested: isRequested === true,
    attemptedAt: typeof attemptedAt === 'number' ? attemptedAt : null,
    urls: Array.isArray(urls)
      ? urls.flatMap((url) => (typeof url === 'string' ? (parseLaunchUrl(url) ?? []) : []))
      : []
  }
}

// Une mise à jour vient d'être téléchargée. La même qu'avant (electron-updater
// l'a retrouvée sur le disque) : l'essai déjà fait et le clic comptent toujours.
export function notePendingUpdate(
  previous: PendingUpdate | null,
  downloaded: Pick<PendingUpdate, 'version' | 'file' | 'sha512' | 'isRequested'>
): PendingUpdate {
  const same = previous?.sha512 === downloaded.sha512 ? previous : null
  return {
    ...downloaded,
    isRequested: downloaded.isRequested || same?.isRequested === true,
    attemptedAt: same?.attemptedAt ?? null,
    urls: []
  }
}

export interface PendingUpdateDeps {
  // Version de Plume en cours d'exécution.
  version: string
  // Réglage « Installer automatiquement ». Faux : « seulement prévenir ».
  autoInstall: boolean
  read: () => PendingUpdate | null
  // Null : plus rien à installer.
  write: (pending: PendingUpdate | null) => void
  isIntact: (pending: PendingUpdate) => Promise<boolean>
  isInstallerRunning: (file: string) => boolean
  // Lance l'installeur, qui rouvrira Plume. Faux : impossible.
  launch: (file: string) => Promise<boolean>
  // Liens reçus par ce lancement de Plume.
  launchUrls: () => readonly string[]
}

export interface PendingUpdateResult {
  // Vrai : une installation est en cours, Plume doit se fermer tout de suite.
  isInstalling: boolean
  // Liens à ouvrir, reçus pendant une installation précédente.
  urls: string[]
}

// À appeler au démarrage, avant d'ouvrir la fenêtre. Sans mise à jour en
// attente, seul un petit fichier est lu.
export async function installPendingUpdate(deps: PendingUpdateDeps): Promise<PendingUpdateResult> {
  const pending = deps.read()
  if (pending === null) return { isInstalling: false, urls: [] }

  const open = (kept: PendingUpdate | null): PendingUpdateResult => {
    if (kept === null || pending.urls.length > 0) {
      deps.write(kept === null ? null : { ...kept, urls: [] })
    }
    return { isInstalling: false, urls: pending.urls }
  }
  const installing = (attemptedAt: number): PendingUpdate => ({
    ...pending,
    attemptedAt,
    urls: [...pending.urls, ...deps.launchUrls()]
  })

  // Installée depuis.
  if (compareVersions(pending.version, deps.version) <= 0) return open(null)

  if (pending.attemptedAt !== null) {
    // Plume relancé pendant l'installation : le garder ouvert la ferait échouer.
    const elapsed = Date.now() - pending.attemptedAt
    const isRecent = elapsed >= 0 && elapsed < INSTALL_TIMEOUT_MS
    if (isRecent && deps.isInstallerRunning(pending.file)) {
      deps.write(installing(pending.attemptedAt))
      return { isInstalling: true, urls: [] }
    }
    return open(pending)
  }

  if (!deps.autoInstall && !pending.isRequested) return open(pending)
  if (!(await deps.isIntact(pending))) return open(null)

  const attempt = installing(Date.now())
  deps.write(attempt)
  // Essai impossible à noter (disque plein) : Plume réessaierait à chaque
  // démarrage, il n'installe rien.
  if (deps.read()?.attemptedAt !== attempt.attemptedAt) return open(pending)
  if (await deps.launch(pending.file)) return { isInstalling: true, urls: [] }
  deps.write({ ...attempt, urls: [] })
  return { isInstalling: false, urls: pending.urls }
}

// L'installeur est-il là, et complet ?
export async function isInstallerIntact({
  file,
  sha512
}: Pick<PendingUpdate, 'file' | 'sha512'>): Promise<boolean> {
  try {
    const hash = createHash('sha512')
    await pipeline(createReadStream(file, { highWaterMark: 1024 * 1024 }), hash)
    return hash.digest('base64') === sha512
  } catch {
    return false
  }
}

// Windows refuse d'ouvrir en écriture un programme en cours d'exécution.
export function isInstallerRunning(file: string): boolean {
  try {
    closeSync(openSync(file, 'r+'))
    return false
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : null
    return code === 'EBUSY' || code === 'ETXTBSY'
  }
}

// AppImage de Linux : Plume est un seul fichier. La nouvelle version est copiée
// à côté, puis prend sa place d'un coup : il y a toujours un Plume entier.
export function replaceAppImage(downloaded: string, appImage: string): void {
  const copy = `${appImage}.new`
  copyFileSync(downloaded, copy)
  chmodSync(copy, 0o755)
  renameSync(copy, appImage)
}
