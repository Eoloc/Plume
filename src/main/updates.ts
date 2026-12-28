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
  releaseUrl,
  UPDATE_REPOSITORY,
  type UpdateMethod,
  type UpdateState,
  type UpdateStatus
} from '../shared/updates'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { prepareQuit } from './session-store'
import { getSettings } from './settings'
import { readSettings, writeSettings } from './settings-file'
import { classifyUpdateError, updateErrorDetail } from './update-errors'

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

let method: UpdateMethod = 'none'
let status: UpdateStatus = { type: 'idle' }
let checkedAt: number | null = null
// Vrai pendant une vérification (ou le téléchargement qui la suit).
let isBusy = false
// Vrai si le téléchargement a été demandé d'un clic (réglage « seulement
// prévenir ») : la mise à jour s'installe alors aussi à la fermeture.
let isRequested = false

function updateState(): UpdateState {
  return { method, status, checkedAt }
}

function setStatus(next: UpdateStatus): void {
  status = next
  const state = updateState()
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.updatesStateChanged, state)
  }
}

// Échec d'une vérification ou d'un téléchargement, classé pour l'afficher en
// une phrase (update-errors.ts). Aucune version publiée n'est pas un échec :
// la vérification a abouti. Une version déjà annoncée reste affichée.
function fail(error: unknown): void {
  const kind = classifyUpdateError(error, net.isOnline())
  if (kind === 'noRelease') {
    checkedAt = Date.now()
  } else {
    console.error('Plume : impossible de vérifier ou de télécharger la mise à jour', error)
  }
  if (status.type !== 'available') {
    setStatus(
      kind === 'noRelease'
        ? { type: 'noRelease' }
        : { type: 'failed', reason: kind, detail: updateErrorDetail(error) }
    )
  }
  isBusy = false
}

// Installation à la fermeture de Plume d'une mise à jour téléchargée : pas
// avec le réglage « seulement prévenir », sauf si on l'a demandée d'un clic.
export function applyUpdateSetting(): void {
  if (method !== 'install') return
  autoUpdater.autoInstallOnAppQuit = getSettings().autoInstallUpdates || isRequested
}

function systemMethod(): UpdateMethod {
  if (!app.isPackaged) return 'none'
  if (process.platform === 'win32') return 'install'
  // Une AppImage connaît son propre fichier (variable APPIMAGE) : electron-updater le remplace.
  if (process.platform === 'linux' && process.env['APPIMAGE']) return 'install'
  return 'link'
}

// Méthode « install » : tout passe par electron-updater, qui lit latest.yml
// dans la dernière release.
function setupAutoUpdater(): void {
  // Le téléchargement est lancé par Plume, selon le réglage (ci-dessous et
  // installUpdate).
  autoUpdater.autoDownload = false
  autoUpdater.logger = null
  applyUpdateSetting()

  // Sans abonné, une erreur émise ferait planter le main.
  autoUpdater.on('error', fail)
  autoUpdater.on('update-available', ({ version }) => {
    checkedAt = Date.now()
    if (getSettings().autoInstallUpdates) {
      setStatus({ type: 'downloading', version, progress: null, background: true })
      void download()
    } else {
      setStatus({ type: 'available', version, url: releaseUrl(version) })
      isBusy = false
    }
  })
  autoUpdater.on('update-not-available', () => {
    checkedAt = Date.now()
    setStatus({ type: 'upToDate' })
    isBusy = false
  })
  autoUpdater.on('download-progress', ({ percent }) => {
    if (status.type !== 'downloading') return
    setStatus({ ...status, progress: Math.min(Math.max(percent / 100, 0), 1) })
  })
  autoUpdater.on('update-downloaded', ({ version }) => {
    setStatus({ type: 'ready', version })
    isBusy = false
  })
}

async function download(): Promise<void> {
  try {
    await autoUpdater.downloadUpdate()
  } catch (error) {
    fail(error)
  }
}

// Méthode « link » : la dernière release publiée, lue sur l'API de GitHub.
// Les cookies ne sont pas envoyés.
async function checkLatestRelease(): Promise<void> {
  try {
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
    checkedAt = Date.now()
    const version = tag.slice(1)
    if (compareVersions(version, app.getVersion()) > 0) {
      setStatus({ type: 'available', version, url: releaseUrl(version) })
    } else {
      setStatus({ type: 'upToDate' })
    }
    isBusy = false
  } catch (error) {
    fail(error)
  }
}

// Lance une vérification, sauf si une est déjà en cours ou qu'une mise à jour
// est prête ou en téléchargement.
export function checkForUpdates(): void {
  if (method === 'none' || isBusy) return
  if (status.type === 'ready' || status.type === 'downloading') return
  isBusy = true
  // Une version déjà annoncée reste affichée pendant la vérification.
  if (status.type !== 'available') setStatus({ type: 'checking' })
  if (method === 'link') {
    void checkLatestRelease()
    return
  }
  autoUpdater.checkForUpdates().catch(fail)
}

// Action de l'indicateur de la barre : redémarre sur la mise à jour prête, ou
// télécharge celle qui n'a été qu'annoncée. Méthode « link » : rien à faire
// ici, la commande ouvre la release dans un onglet.
export function installUpdate(): void {
  if (method !== 'install') return
  if (status.type === 'ready') {
    // La session est enregistrée avec toutes ses fenêtres avant qu'elles ne se
    // ferment (sous macOS, c'est avant before-quit), l'installeur remplace
    // Plume sans rien demander, puis le relance.
    prepareQuit()
    writeFileSync(join(app.getPath('userData'), UPDATE_RESTART_FILE), '')
    autoUpdater.quitAndInstall(true, true)
    return
  }
  if (status.type === 'available' && !isBusy) {
    isBusy = true
    isRequested = true
    applyUpdateSetting()
    setStatus({ type: 'downloading', version: status.version, progress: null, background: false })
    void download()
  }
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
  return updateState()
}

// À appeler une seule fois au démarrage, après les réglages.
export function setupUpdates(): void {
  method = systemMethod()
  ipcMain.handle(IPC_CHANNELS.updatesGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return updateState()
  })
  if (method === 'none') return
  if (method === 'install') setupAutoUpdater()
  setTimeout(checkForUpdates, FIRST_CHECK_DELAY_MS)
  setInterval(checkForUpdates, CHECK_INTERVAL_MS)
}
