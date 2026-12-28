// Mises à jour de Plume, comme dans Chrome ou Brave : Plume vérifie au
// démarrage, puis toutes les quatre heures, si une nouvelle version est
// publiée dans les releases GitHub du dépôt (workflow
// .github/workflows/release.yml).
//
// - Windows et AppImage de Linux (méthode « install ») : electron-updater
//   télécharge la mise à jour en arrière-plan ; une fois prête, la barre
//   propose « Redémarrer ». Sans clic, elle s'installe à la fermeture de
//   Plume. Réglage « seulement prévenir » : la barre annonce la version, rien
//   n'est téléchargé avant un clic.
// - Un clic cherche d'abord s'il y a plus récent (PLU-138). L'enchaînement
//   (vérifier, télécharger, redémarrer) est dans update-flow.ts, testé sans
//   Electron ; ce fichier le branche sur electron-updater, GitHub et l'app.
// - macOS et paquet .deb (méthode « link ») : la mise à jour automatique
//   exige une application signée par Apple (macOS) ou les droits
//   d'administrateur (.deb). Plume prévient seulement, avec un lien vers la
//   release, en lisant la dernière version sur l'API de GitHub.
// - npm run dev, npm run preview : pas de mise à jour.
//
// Après le redémarrage d'une mise à jour, les onglets sont rouverts même si la
// restauration de session est désactivée (consumeUpdateRestart).

import { app, BrowserWindow, ipcMain, net } from 'electron'
import { autoUpdater } from 'electron-updater'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { IPC_CHANNELS } from '../shared/ipc'
import {
  compareVersions,
  isMolting,
  UPDATE_REPOSITORY,
  type UpdateMethod,
  type UpdateState
} from '../shared/updates'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { prepareQuit } from './session-store'
import { getSettings } from './settings'
import { readSettings, writeSettings } from './settings-file'
import { createUpdateFlow, type UpdateFlow } from './update-flow'

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
// Première vérification peu après le démarrage : elle ne ralentit pas
// l'ouverture de la fenêtre.
const FIRST_CHECK_DELAY_MS = 10_000
const CHECK_TIMEOUT_MS = 15_000
const LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`
// Fichier laissé juste avant le redémarrage d'une mise à jour, dans le
// dossier de données de Plume.
const UPDATE_RESTART_FILE = 'update-restart'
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
// elle s'installe alors aussi à la fermeture.
let isRequested = false
// Un installeur téléchargé est-il sur le disque ? Télécharger une version plus
// récente efface le précédent dès le départ (downloadUpdate).
let hasInstaller = false

// Installation à la fermeture de Plume d'une mise à jour téléchargée : pas
// avec le réglage « seulement prévenir », sauf si on l'a demandée d'un clic.
// Jamais pendant un téléchargement : l'installeur que garde electron-updater
// n'existe plus, et l'AppImage effacerait Plume avant de s'en apercevoir.
export function applyUpdateSetting(): void {
  if (flow?.state().method !== 'install') return
  autoUpdater.autoInstallOnAppQuit =
    hasInstaller && (getSettings().autoInstallUpdates || isRequested)
}

function systemMethod(): UpdateMethod {
  if (!app.isPackaged) return 'none'
  if (process.platform === 'win32') return 'install'
  // Une AppImage connaît son propre fichier (variable APPIMAGE) : electron-updater le remplace.
  if (process.platform === 'linux' && process.env['APPIMAGE']) return 'install'
  return 'link'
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
  hasInstaller = false
  applyUpdateSetting()
  const onDownloaded = (event: { version: string }): void => {
    downloaded.version = event.version
    // Avant qu'electron-updater ne décide de l'installation à la fermeture.
    hasInstaller = true
    applyUpdateSetting()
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
    autoUpdater.quitAndInstall(true, true)
  } catch (error) {
    failure = error
  }
  autoUpdater.off('error', onError)
  if (failure === null) return true
  console.error('Plume : impossible d’installer la mise à jour', failure)
  rmSync(restartFile, { force: true })
  hasInstaller = false
  applyUpdateSetting()
  return false
}

function setupAutoUpdater(): void {
  // Le téléchargement est lancé par Plume, selon le réglage (update-flow.ts).
  autoUpdater.autoDownload = false
  autoUpdater.logger = null
  applyUpdateSetting()
  // Sans abonné, une erreur émise ferait planter le main. Les échecs arrivent
  // aussi par les promesses, traitées par update-flow.ts.
  autoUpdater.on('error', () => undefined)
  autoUpdater.on('download-progress', ({ percent }) => {
    flow?.setProgress(percent / 100)
  })
}

// Méthode « link » : la dernière release publiée, lue sur l'API de GitHub.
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
  return compareVersions(version, app.getVersion()) > 0 ? version : null
}

// Vérification en arrière-plan ou demandée par « Rechercher les mises à jour »,
// sauf si une vérification ou un téléchargement est en cours.
export function checkForUpdates(): void {
  flow?.check()
}

// Clic sur la mise à jour annoncée ou prête : cherche s'il y a plus récent,
// puis télécharge ou redémarre. Méthode « link » : latestReleaseUrl.
export function installUpdate(): void {
  if (flow?.state().method !== 'install') return
  isRequested = true
  applyUpdateSetting()
  flow.install()
}

// Méthode « link » : page de la dernière version, vérifiée au moment du clic.
// Null : rien à ouvrir, ou un premier clic est déjà en cours.
export async function latestReleaseUrl(): Promise<string | null> {
  return flow === null ? null : flow.latestUrl()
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
