// Mises à jour de Plume, comme dans Chrome ou Brave : Plume vérifie au
// démarrage, puis toutes les quatre heures, si une nouvelle version est
// publiée dans les releases GitHub du dépôt (workflow
// .github/workflows/release.yml).
//
// - Windows et AppImage de Linux (méthode « install ») : electron-updater
//   télécharge la mise à jour en arrière-plan ; une fois prête, la barre
//   propose « Redémarrer ». Sans clic, elle s'installe au démarrage suivant de
//   Plume, avant d'ouvrir la fenêtre ; jamais à sa fermeture (PLU-139,
//   update-pending.ts). Réglage « seulement prévenir » : la barre annonce la
//   version, rien n'est téléchargé avant un clic.
// - PC éteint pendant l'installation : l'installeur reprend tout seul à
//   l'ouverture de session suivante (build/installer.nsh).
// - Un clic cherche d'abord s'il y a plus récent (PLU-138). L'enchaînement
//   (vérifier, télécharger, redémarrer) est dans update-flow.ts, testé sans
//   Electron ; ce fichier le branche sur electron-updater, GitHub et l'app.
// - macOS (méthode « download ») et paquet .deb (méthode « link ») : la mise à
//   jour automatique exige une application signée par Apple (macOS) ou les
//   droits d'administrateur (.deb). Plume prévient seulement, en lisant la
//   dernière version sur l'API de GitHub. Un clic télécharge l'image disque
//   (macOS, PLU-143) ou ouvre la page de la release (.deb, ou image absente) ;
//   l'installation se fait à la main.
// - npm run dev, npm run preview : pas de mise à jour.
//
// Après le redémarrage d'une mise à jour, les onglets sont rouverts même si la
// restauration de session est désactivée (consumeUpdateRestart).

import { app, BrowserWindow, ipcMain, net } from 'electron'
import { autoUpdater, type UpdateDownloadedEvent } from 'electron-updater'
import { spawn } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { IPC_CHANNELS } from '../shared/ipc'
import {
  compareVersions,
  hasDiskImage,
  isMolting,
  manualUpdate,
  UPDATE_REPOSITORY,
  type ManualUpdate,
  type UpdateMethod,
  type UpdateState
} from '../shared/updates'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { prepareQuit } from './session-store'
import { getSettings } from './settings'
import { readSettings, writeSettings } from './settings-file'
import { createUpdateFlow, type UpdateFlow } from './update-flow'
import {
  installPendingUpdate,
  isInstallerIntact,
  isInstallerRunning,
  notePendingUpdate,
  parsePendingUpdate,
  replaceAppImage,
  type PendingUpdate,
  type PendingUpdateResult
} from './update-pending'

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
// Première vérification peu après le démarrage : elle ne ralentit pas
// l'ouverture de la fenêtre.
const FIRST_CHECK_DELAY_MS = 10_000
const CHECK_TIMEOUT_MS = 15_000
const LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`
// Fichier laissé juste avant le redémarrage d'une mise à jour, dans le
// dossier de données de Plume.
const UPDATE_RESTART_FILE = 'update-restart'
// Mise à jour téléchargée, à installer au démarrage suivant (PLU-139).
const PENDING_FILE = 'update-pending.json'
// Version du dernier lancement de Plume (la mue, PLU-124).
const VERSION_FILE = 'version.json'
// Hors version installée : aucune mise à jour.
const DISABLED_STATE: UpdateState = {
  method: 'none',
  status: { type: 'idle' },
  checkedAt: null,
  isVerifying: false
}

let flow: UpdateFlow | null = null
// Vrai si un clic a demandé la mise à jour (réglage « seulement prévenir ») :
// elle s'installe alors aussi au démarrage suivant.
let isRequested = false
// macOS : versions lues sur GitHub dont la release contient l'image disque.
const diskImageVersions = new Set<string>()

function readPending(): PendingUpdate | null {
  return parsePendingUpdate(readSettings(PENDING_FILE))
}

function writePending(pending: PendingUpdate | null): void {
  if (pending !== null) writeSettings(PENDING_FILE, pending)
  else rmSync(join(app.getPath('userData'), PENDING_FILE), { force: true })
}

// Retient l'installeur téléchargé, pour l'installer au démarrage suivant sans
// attendre le réseau.
function rememberDownload({ version, files, downloadedFile }: UpdateDownloadedEvent): void {
  const name = basename(downloadedFile)
  const sha512 = files.find(({ url }) => basename(url) === name)?.sha512
  if (sha512 === undefined) return
  writePending(
    notePendingUpdate(readPending(), { version, file: downloadedFile, sha512, isRequested })
  )
}

// Lance l'installeur au démarrage. Sans /S : sa petite fenêtre « Installation »
// fait patienter, et demande à Windows de retarder l'arrêt du PC.
function launchInstaller(file: string): Promise<boolean> {
  return new Promise((resolve) => {
    const installer = spawn(file, ['--updated', '--force-run'], {
      cwd: dirname(file),
      detached: true,
      stdio: 'ignore'
    })
    installer.once('error', (error) => {
      console.error('Plume : impossible d’installer la mise à jour au démarrage', error)
      resolve(false)
    })
    installer.once('spawn', () => {
      installer.unref()
      resolve(true)
    })
  })
}

// AppImage : remplacée sur place, puis relancée une fois ce Plume fermé.
function launchAppImage(file: string, appImage: string): boolean {
  try {
    replaceAppImage(file, appImage)
    app.relaunch({ execPath: appImage, args: [] })
    return true
  } catch (error) {
    console.error('Plume : impossible d’installer la mise à jour au démarrage', error)
    return false
  }
}

// Installe la mise à jour téléchargée avant la dernière fermeture, s'il y en a
// une. À appeler au démarrage, après les réglages et avant tout le reste.
export async function installUpdateOnStart(
  launchUrls: () => readonly string[]
): Promise<PendingUpdateResult> {
  if (systemMethod() !== 'install') return { isInstalling: false, urls: [] }
  const appImage = process.env['APPIMAGE']
  return installPendingUpdate({
    version: app.getVersion(),
    autoInstall: getSettings().autoInstallUpdates,
    read: readPending,
    write: writePending,
    isIntact: isInstallerIntact,
    isInstallerRunning,
    launch: (file) =>
      process.platform === 'linux' && appImage !== undefined
        ? Promise.resolve(launchAppImage(file, appImage))
        : launchInstaller(file),
    launchUrls
  })
}

function systemMethod(): UpdateMethod {
  if (!app.isPackaged) return 'none'
  if (process.platform === 'win32') return 'install'
  // Une AppImage connaît son propre fichier (variable APPIMAGE) : electron-updater le remplace.
  if (process.platform === 'linux' && process.env['APPIMAGE']) return 'install'
  return process.platform === 'darwin' ? 'download' : 'link'
}

// Méthode « install » : tout passe par electron-updater, qui lit latest.yml
// dans la dernière release. Null : rien de plus récent que la version
// installée.
async function findLatestUpdate(): Promise<string | null> {
  const result = await autoUpdater.checkForUpdates()
  return result?.isUpdateAvailable ? result.updateInfo.version : null
}

// Télécharge la dernière version trouvée. electron-updater vide d'abord son
// dossier : la version déjà prête n'est plus installable, même si le
// téléchargement échoue.
async function downloadUpdate(): Promise<string> {
  const downloaded: { version: string | null } = { version: null }
  const onDownloaded = (event: UpdateDownloadedEvent): void => {
    downloaded.version = event.version
    rememberDownload(event)
  }
  autoUpdater.once('update-downloaded', onDownloaded)
  try {
    await autoUpdater.downloadUpdate()
  } finally {
    autoUpdater.off('update-downloaded', onDownloaded)
  }
  if (downloaded.version === null) throw new Error('Mise à jour téléchargée sans version')
  return downloaded.version
}

// Installe la mise à jour prête et redémarre. Faux si l'installeur n'a pas pu
// être lancé : electron-updater le dit par une erreur émise aussitôt.
function restartOnUpdate(): boolean {
  const restartFile = join(app.getPath('userData'), UPDATE_RESTART_FILE)
  let failure: unknown = null
  const onError = (error: unknown): void => {
    failure = error
  }
  autoUpdater.on('error', onError)
  try {
    // La session est enregistrée avec toutes ses fenêtres avant qu'elles ne se
    // ferment (sous macOS, c'est avant before-quit), l'installeur remplace
    // Plume sans rien demander, puis le relance.
    prepareQuit()
    writeFileSync(restartFile, '')
    // Essai noté : Plume relancé pendant l'installation s'efface devant elle, et
    // un échec n'est pas retenté au démarrage.
    const pending = readPending()
    if (pending) writePending({ ...pending, attemptedAt: Date.now() })
    autoUpdater.quitAndInstall(true, true)
  } catch (error) {
    failure = error
  }
  autoUpdater.off('error', onError)
  if (failure === null) return true
  console.error('Plume : impossible d’installer la mise à jour', failure)
  rmSync(restartFile, { force: true })
  writePending(null)
  return false
}

function setupAutoUpdater(): void {
  // Le téléchargement est lancé par Plume, selon le réglage (update-flow.ts).
  autoUpdater.autoDownload = false
  autoUpdater.logger = null
  // Fermer Plume le ferme, c'est tout (PLU-139).
  autoUpdater.autoInstallOnAppQuit = false
  // Sans abonné, une erreur émise ferait planter le main. Les échecs arrivent
  // aussi par les promesses, traitées par update-flow.ts.
  autoUpdater.on('error', () => undefined)
  autoUpdater.on('download-progress', ({ percent }) => {
    flow?.setProgress(percent / 100)
  })
}

// Méthodes « download » et « link » : la dernière release publiée, lue sur
// l'API de GitHub.
// Les cookies ne sont pas envoyés. Null : rien de plus récent.
async function findLatestRelease(): Promise<string | null> {
  const response = await net.fetch(LATEST_RELEASE_URL, {
    credentials: 'omit',
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
  })
  // statusCode : lu par classifyUpdateError (404 : aucune release publiée).
  if (!response.ok) {
    throw Object.assign(new Error(`${LATEST_RELEASE_URL} : ${String(response.status)}`), {
      statusCode: response.status
    })
  }
  const release: unknown = await response.json()
  const tag =
    typeof release === 'object' && release !== null && 'tag_name' in release
      ? release.tag_name
      : null
  if (typeof tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error(`Version de la release illisible : ${String(tag)}`)
  }
  const version = tag.slice(1)
  if (hasDiskImage(release, version)) diskImageVersions.add(version)
  else diskImageVersions.delete(version)
  return compareVersions(version, app.getVersion()) > 0 ? version : null
}

// Vérification en arrière-plan ou demandée par « Rechercher les mises à jour »,
// sauf si une vérification ou un téléchargement est en cours.
export function checkForUpdates(): void {
  flow?.check()
}

// Clic sur la mise à jour annoncée ou prête : cherche s'il y a plus récent,
// puis télécharge ou redémarre. Méthodes « download » et « link » :
// latestManualUpdate.
export function installUpdate(): void {
  if (flow?.state().method !== 'install') return
  isRequested = true
  flow.install()
}

// Méthodes « download » et « link » : que faire de la dernière version, vérifiée
// au moment du clic. Null : rien d'annoncé, ou un premier clic est déjà en cours.
export async function latestManualUpdate(): Promise<ManualUpdate | null> {
  if (flow === null) return null
  const version = await flow.latestVersion()
  if (version === null) return null
  return manualUpdate(flow.state().method, version, diskImageVersions.has(version))
}

// Plume redémarre-t-il après une mise à jour ? Le fichier n'est lu qu'une
// fois : au démarrage suivant, la restauration reprend son réglage.
export function consumeUpdateRestart(): boolean {
  const path = join(app.getPath('userData'), UPDATE_RESTART_FILE)
  if (!existsSync(path)) return false
  rmSync(path, { force: true })
  return true
}

// La mue (PLU-124) : Plume se lance-t-il pour la première fois dans cette
// version ? La réponse n'est oui qu'une fois : la version est notée aussitôt.
// Pour l'essayer : écrire {"version":"0.0.1"} dans version.json, Plume fermé.
export function consumeMolt(isUpdateRestart: boolean): boolean {
  const saved = readSettings(VERSION_FILE)?.['version']
  const lastVersion = typeof saved === 'string' ? saved : null
  const version = app.getVersion()
  if (lastVersion !== version) writeSettings(VERSION_FILE, { version })
  return isMolting(lastVersion, version, isUpdateRestart)
}

export function getUpdateState(): UpdateState {
  return flow?.state() ?? DISABLED_STATE
}

// À appeler une seule fois au démarrage, après les réglages.
export function setupUpdates(): void {
  const method = systemMethod()
  ipcMain.handle(IPC_CHANNELS.updatesGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return getUpdateState()
  })
  if (method === 'none') return
  flow = createUpdateFlow(method, {
    autoInstall: () => getSettings().autoInstallUpdates,
    findLatest: method === 'install' ? findLatestUpdate : findLatestRelease,
    download: downloadUpdate,
    restart: restartOnUpdate,
    isOnline: () => net.isOnline(),
    onChange: (state) => {
      for (const window of BrowserWindow.getAllWindows()) {
        sendToInterfaces(window, IPC_CHANNELS.updatesStateChanged, state)
      }
    }
  })
  if (method === 'install') setupAutoUpdater()
  setTimeout(checkForUpdates, FIRST_CHECK_DELAY_MS)
  setInterval(checkForUpdates, CHECK_INTERVAL_MS)
}
