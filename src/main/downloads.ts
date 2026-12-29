// Téléchargements (src/shared/downloads.ts), communs à toutes les fenêtres.
// Quand une page envoie un fichier au lieu de s'afficher, la session de
// Chromium émet l'événement will-download avec un DownloadItem : l'objet qui
// pilote ce téléchargement (pause, reprise, annulation) et signale sa
// progression. Ce module choisit où enregistrer le fichier, suit sa
// progression, prévient les interfaces (barre, page des téléchargements,
// palette) et affiche une notification de Windows à la fin si Plume est au
// second plan. Les commandes du registre (src/main/commands.ts) agissent sur
// les téléchargements par les fonctions exportées ici.
//
// Stockage : le fichier downloads.json du dossier de données de Plume
// (%APPDATA%\Plume sous Windows), en JSON mis en forme, comme les favoris :
//   { "version": 1, "downloads": [{ "filename": "…", "path": "C:\\…", … }] }
// Il garde les 100 téléchargements les plus récents, réécrit à chaque
// changement d'état (début, pause, fin…), jamais pendant la progression.
//
// Les téléchargements d'une fenêtre privée (src/main/private-window.ts) ne
// sont jamais enregistrés ni notifiés par Windows. Ils ne s'affichent que dans
// leur fenêtre, et quittent la liste à sa fermeture ; les fichiers restent
// sur le disque. Une fenêtre normale ne montre pas les téléchargements privés.

import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, join, parse } from 'node:path'
import {
  canRunDownloadAction,
  defaultDownload,
  isActiveDownload,
  type Download,
  type DownloadAction,
  type DownloadId,
  type DownloadState
} from '../shared/downloads'
import { IPC_CHANNELS, MAX_ADDRESS_LENGTH } from '../shared/ipc'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { getPalette } from './palette'
import { getPanels } from './panels'
import { getPreview } from './preview'
import { getPrivateSession } from './private-window'
import { getSettings, isFolderPath, MAX_FOLDER_PATH_LENGTH, updateSettings } from './settings'
import { writeSettings } from './settings-file'
import { getTabManager } from './tabs'

const DOWNLOADS_FILE = 'downloads.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const DOWNLOADS_VERSION = 1
// Au-delà, les plus anciens téléchargements terminés sortent de la liste
// (leurs fichiers restent sur le disque).
const MAX_DOWNLOADS = 100
// Pendant un téléchargement, la progression est envoyée aux interfaces au plus
// cinq fois par seconde : assez pour une barre fluide, sans les inonder.
const PROGRESS_INTERVAL_MS = 200

const DOWNLOAD_STATES: readonly DownloadState[] = [
  'progressing',
  'paused',
  'completed',
  'cancelled',
  'interrupted'
]

// Téléchargements, du plus récent au plus ancien.
let downloads: Download[] = []
// DownloadItem de chaque téléchargement de cette session pas encore terminé :
// c'est par lui qu'on le met en pause, le reprend ou l'annule.
const items = new Map<DownloadId, Electron.DownloadItem>()
// Session privée de chaque téléchargement d'une fenêtre privée.
const privateSessions = new Map<DownloadId, Electron.Session>()
// Téléchargements demandés par Plume lui-même (downloadOnce), jusqu'à leur fin.
// item : null tant que le site n'a pas répondu. La liste ne suffit pas : un
// téléchargement n'y entre qu'après la fenêtre « Enregistrer sous ».
interface DownloadRequest {
  url: string
  privateSession: Electron.Session | null
  item: Electron.DownloadItem | null
}
const requests = new Set<DownloadRequest>()
// Compteur global : un identifiant n'est jamais réutilisé.
let nextDownloadId = 1
let notifyTimer: NodeJS.Timeout | null = null
// Notifications affichées : gardées en mémoire jusqu'au clic, sans quoi
// Electron pourrait les libérer et oublier ce que fait le clic.
const notifications = new Set<Notification>()

function downloadsPath(): string {
  return join(app.getPath('userData'), DOWNLOADS_FILE)
}

function isDownloadState(value: unknown): value is DownloadState {
  return DOWNLOAD_STATES.includes(value as DownloadState)
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

// Un téléchargement lu sur le disque, null s'il est invalide. Un
// téléchargement en cours à la fermeture de Plume a été interrompu.
function readDownload(item: unknown): Download | null {
  if (typeof item !== 'object' || item === null) return null
  const { path, url, state, receivedBytes, totalBytes, startTime, endTime, isSavedPdf } =
    item as Record<string, unknown>
  if (
    typeof path !== 'string' ||
    path.length > MAX_FOLDER_PATH_LENGTH ||
    !isAbsolute(path) ||
    typeof url !== 'string' ||
    url.length > MAX_ADDRESS_LENGTH ||
    !isDownloadState(state) ||
    !isCount(receivedBytes) ||
    !isCount(totalBytes) ||
    !isCount(startTime) ||
    !(endTime === null || isCount(endTime))
  ) {
    return null
  }
  const wasActive = state === 'progressing' || state === 'paused'
  return {
    id: nextDownloadId++,
    filename: basename(path),
    path,
    url,
    state: wasActive ? 'interrupted' : state,
    receivedBytes,
    totalBytes,
    canResume: false,
    startTime,
    endTime: wasActive ? startTime : endTime,
    isMissing: state === 'completed' && !existsSync(path),
    isSavedPdf: isSavedPdf === true
  }
}

// Le fichier vient du disque (et a pu être modifié à la main) : un
// téléchargement invalide est ignoré. Un fichier illisible est mis de côté
// (downloads.json.bak), comme pour les favoris.
function loadDownloads(): Download[] {
  let text: string
  try {
    text = readFileSync(downloadsPath(), 'utf8')
  } catch {
    // Pas encore de téléchargements.
    return []
  }
  try {
    const data = JSON.parse(text) as Record<string, unknown> | null
    const list = data?.['version'] === DOWNLOADS_VERSION ? data['downloads'] : null
    if (!Array.isArray(list)) throw new Error('Format de fichier inconnu')
    return list.flatMap((item: unknown) => readDownload(item) ?? []).slice(0, MAX_DOWNLOADS)
  } catch (error) {
    console.error(`Plume : ${DOWNLOADS_FILE} illisible, copié dans ${DOWNLOADS_FILE}.bak`, error)
    try {
      copyFileSync(downloadsPath(), `${downloadsPath()}.bak`)
    } catch {
      // Rien de plus à faire : on repart d'une liste vide.
    }
    return []
  }
}

// Un téléchargement s'affiche dans la fenêtre privée qui l'a lancé, ou dans
// les fenêtres normales s'il vient d'une fenêtre normale.
function isShownIn(download: Download, window: Electron.BrowserWindow): boolean {
  return (privateSessions.get(download.id) ?? null) === getPrivateSession(window)
}

// Téléchargements affichés dans une fenêtre, du plus récent au plus ancien.
function downloadsOf(window: Electron.BrowserWindow): Download[] {
  return downloads.filter((download) => isShownIn(download, window))
}

// Remplace la liste ; les téléchargements privés qui en sortent sont oubliés.
function setDownloads(list: Download[]): void {
  downloads = list
  for (const id of privateSessions.keys()) {
    if (!list.some((download) => download.id === id)) privateSessions.delete(id)
  }
}

// Seuls les téléchargements des fenêtres normales sont enregistrés.
function save(): void {
  writeSettings(
    DOWNLOADS_FILE,
    {
      version: DOWNLOADS_VERSION,
      downloads: downloads
        .filter(({ id }) => !privateSessions.has(id))
        .map(
          ({
            filename,
            path,
            url,
            state,
            receivedBytes,
            totalBytes,
            startTime,
            endTime,
            isSavedPdf
          }) => ({
            filename,
            path,
            url,
            state,
            receivedBytes,
            totalBytes,
            startTime,
            endTime,
            isSavedPdf
          })
        )
    },
    true
  )
}

// Progression des téléchargements en cours dans la barre des tâches de
// Windows, sur l'icône de chaque fenêtre (ceux qu'elle affiche) : verte
// pendant le téléchargement, jaune en pause, animée si la taille est inconnue.
function updateTaskbar(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    const active = downloadsOf(window).filter(isActiveDownload)
    const total = active.reduce((sum, download) => sum + download.totalBytes, 0)
    const received = active.reduce((sum, download) => sum + download.receivedBytes, 0)
    const isPaused = active.length > 0 && active.every(({ state }) => state === 'paused')
    if (active.length === 0) window.setProgressBar(-1)
    else if (total <= 0) window.setProgressBar(1, { mode: 'indeterminate' })
    else window.setProgressBar(received / total, { mode: isPaused ? 'paused' : 'normal' })
  }
}

// Envoie à chaque fenêtre la liste qu'elle affiche, tout de suite.
function notify(): void {
  if (notifyTimer) clearTimeout(notifyTimer)
  notifyTimer = null
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.downloadsStateChanged, downloadsOf(window))
  }
  updateTaskbar()
}

// Progression : la liste part au plus tard dans PROGRESS_INTERVAL_MS, avec
// toutes les progressions arrivées entre-temps.
function notifySoon(): void {
  notifyTimer ??= setTimeout(notify, PROGRESS_INTERVAL_MS)
}

// Changement d'état : enregistré, puis envoyé aux interfaces.
function commit(): void {
  save()
  notify()
}

// Dossier où enregistrer les fichiers : celui des paramètres, ou le dossier
// Téléchargements de Windows (par défaut, ou si celui choisi n'existe plus).
export function downloadFolder(): string {
  const chosen = getSettings().downloadFolder
  return chosen !== '' && existsSync(chosen) ? chosen : app.getPath('downloads')
}

// Chemin libre pour le fichier dans le dossier : « rapport.pdf », sinon
// « rapport (1).pdf », « rapport (2).pdf »… comme Chrome. Un fichier en cours
// de téléchargement compte comme pris, même s'il n'existe pas encore.
function freePath(folder: string, filename: string): string {
  const { name, ext } = parse(filename)
  for (let copy = 0; ; copy++) {
    const path = join(folder, copy === 0 ? filename : `${name} (${String(copy)})${ext}`)
    const isTaken =
      existsSync(path) || downloads.some((other) => isActiveDownload(other) && other.path === path)
    if (!isTaken) return path
  }
}

// Au-delà de MAX_DOWNLOADS, les plus anciens téléchargements terminés sortent
// de la liste (qui va du plus récent au plus ancien).
function trim(list: Download[]): Download[] {
  const excess = list.length - MAX_DOWNLOADS
  if (excess <= 0) return list
  const finished = list.filter((download) => !isActiveDownload(download))
  const dropped = new Set(finished.slice(Math.max(0, finished.length - excess)))
  return list.filter((download) => !dropped.has(download))
}

// Met à jour un téléchargement d'après son DownloadItem. Vrai si son état a
// changé (à enregistrer), faux pour une simple progression.
function refresh(download: Download, item: Electron.DownloadItem, state: DownloadState): boolean {
  download.receivedBytes = item.getReceivedBytes()
  download.totalBytes = item.getTotalBytes()
  download.canResume = item.canResume()
  const hasChanged = download.state !== state
  download.state = state
  return hasChanged
}

// Fichier terminé à nouveau présent, ou disparu (supprimé, déplacé) : relu à
// l'ouverture de la page des téléchargements et avant d'ouvrir un fichier.
function checkFile(download: Download): void {
  const isMissing = download.state === 'completed' && !existsSync(download.path)
  if (isMissing === download.isMissing) return
  download.isMissing = isMissing
  notify()
}

// Fenêtre de Plume où montrer un téléchargement : la dernière utilisée qui
// l'affiche, sinon la première.
function windowShowing(download: Download): Electron.BrowserWindow | null {
  const windows = BrowserWindow.getAllWindows().filter((window) => isShownIn(download, window))
  const focused = BrowserWindow.getFocusedWindow()
  return focused && windows.includes(focused) ? focused : (windows[0] ?? null)
}

// Ramène Plume au premier plan, sur la page des téléchargements.
function showDownloads(download: Download): void {
  const window = windowShowing(download)
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.focus()
  getPalette(window)?.requestClose()
  getPanels(window)?.open('downloads')
}

// Fin d'un téléchargement : la barre l'annonce dans la fenêtre. Si Plume est
// au second plan, une notification de Windows prévient aussi ; un clic dessus
// ramène Plume sur la page des téléchargements.
function notifyCompleted(download: Download): void {
  if (BrowserWindow.getFocusedWindow() || !Notification.isSupported()) return
  const notification = new Notification({
    title: 'Téléchargement terminé',
    body: download.filename
  })
  notifications.add(notification)
  notification.on('click', () => {
    notifications.delete(notification)
    showDownloads(download)
  })
  notification.on('close', () => {
    notifications.delete(notification)
  })
  notification.show()
}

// Un nouveau fichier arrive. L'événement attend une réponse immédiate : soit
// le chemin où l'enregistrer, soit les options de la fenêtre « Enregistrer
// sous » (réglage « Toujours demander »), qu'Electron affiche ensuite.
// privateSession : la session de la fenêtre privée d'où il vient, null pour
// une fenêtre normale.
function onWillDownload(
  item: Electron.DownloadItem,
  webContents: Electron.WebContents | undefined,
  privateSession: Electron.Session | null
): void {
  // La première adresse de la chaîne est celle demandée, avant les redirections.
  const url = item.getURLChain()[0]
  const request = [...requests].find(
    (other) => other.item === null && other.url === url && other.privateSession === privateSession
  )
  if (request) request.item = item

  // Le nom proposé par le site, sans dossier : le fichier reste dans le dossier choisi.
  const filename = basename(item.getFilename())
  const folder = downloadFolder()
  if (getSettings().askDownloadLocation) {
    item.setSaveDialogOptions({ defaultPath: join(folder, filename) })
  } else {
    item.setSavePath(freePath(folder, filename))
  }

  // Le téléchargement n'entre dans la liste qu'une fois son emplacement connu :
  // tout de suite, ou après la fenêtre « Enregistrer sous » (rien si on l'annule).
  let download: Download | null = null
  const track = (): Download | null => {
    if (download) return download
    const path = item.getSavePath()
    if (path === '') return null
    download = {
      id: nextDownloadId++,
      filename: basename(path),
      path,
      url: item.getURL(),
      state: 'progressing',
      receivedBytes: 0,
      totalBytes: item.getTotalBytes(),
      canResume: false,
      startTime: Date.now(),
      endTime: null,
      isMissing: false,
      isSavedPdf: false
    }
    items.set(download.id, item)
    if (privateSession) privateSessions.set(download.id, privateSession)
    setDownloads(trim([download, ...downloads]))
    commit()
    return download
  }
  track()

  item.on('updated', (_event, state) => {
    const tracked = track()
    if (!tracked) return
    const next =
      state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing'
    if (refresh(tracked, item, next)) commit()
    else notifySoon()
  })

  item.once('done', (_event, state) => {
    if (request) requests.delete(request)
    const tracked = track()
    if (!tracked) return
    items.delete(tracked.id)
    refresh(tracked, item, state)
    // Terminé, annulé ou interrompu pour de bon : plus rien à reprendre.
    tracked.canResume = false
    tracked.endTime = Date.now()
    commit()
    // Pas de notification pour un téléchargement privé : Windows la garderait
    // dans son centre de notifications.
    if (state === 'completed' && !privateSessions.has(tracked.id)) notifyCompleted(tracked)
  })

  // Un lien vers un fichier ouvert dans un nouvel onglet (ou en aperçu)
  // laisserait un onglet vide : on le ferme, comme Chrome (juste après l'événement, pour ne pas
  // détruire la page pendant qu'elle le traite).
  if (webContents) {
    setImmediate(() => {
      for (const window of BrowserWindow.getAllWindows()) {
        getTabManager(window)?.closeIfDownloadOnly(webContents)
        getPreview(window)?.closeIfDownloadOnly(webContents)
      }
    })
  }
}

// Lance un téléchargement sans passer par une page (l'image disque d'une mise à
// jour, PLU-143) : il suit ensuite le chemin de tous les autres. Demandé de
// nouveau avant la fin, il n'est pas lancé deux fois ; en pause ou coupé par le
// réseau, il reprend.
export function downloadOnce(
  window: Electron.BrowserWindow,
  webSession: Electron.Session,
  url: string
): void {
  const privateSession = getPrivateSession(window)
  const request = [...requests].find(
    (other) => other.url === url && other.privateSession === privateSession
  )
  if (!request) {
    requests.add({ url, privateSession, item: null })
    webSession.downloadURL(url)
    return
  }
  for (const [id, item] of items) {
    if (item === request.item) runDownloadAction(window, 'resume', id)
  }
}

// Page enregistrée en PDF depuis une fenêtre (src/main/print.ts) : elle
// rejoint la liste comme un téléchargement terminé, que la barre annonce
// « PDF enregistré » ; la page des téléchargements (Ctrl+J) et la palette
// l'ouvrent ou l'affichent dans son dossier. Depuis une fenêtre privée, elle
// ne s'affiche que dans celle-ci et n'est jamais enregistrée (le fichier,
// lui, reste sur le disque).
export function addSavedPdf(
  window: Electron.BrowserWindow,
  path: string,
  url: string,
  size: number
): void {
  const now = Date.now()
  const download: Download = {
    id: nextDownloadId++,
    filename: basename(path),
    path,
    url: url.slice(0, MAX_ADDRESS_LENGTH),
    state: 'completed',
    receivedBytes: size,
    totalBytes: size,
    canResume: false,
    startTime: now,
    endTime: now,
    isMissing: false,
    isSavedPdf: true
  }
  const privateSession = getPrivateSession(window)
  if (privateSession) privateSessions.set(download.id, privateSession)
  setDownloads(trim([download, ...downloads]))
  commit()
}

export function getDownloads(): readonly Download[] {
  return downloads
}

// Relit la présence des fichiers terminés (à l'ouverture de la page des téléchargements).
export function checkDownloadFiles(): void {
  for (const download of downloads) checkFile(download)
}

// Lance une action sur un téléchargement affiché dans la fenêtre ; sans
// identifiant, sur le plus récent qui s'y prête. Une action impossible
// (fichier pas encore terminé…) est ignorée.
export function runDownloadAction(
  window: Electron.BrowserWindow,
  action: DownloadAction,
  id: DownloadId | undefined
): void {
  const shown = downloadsOf(window)
  const download =
    id === undefined
      ? defaultDownload(action, shown)
      : (shown.find((other) => other.id === id) ?? null)
  if (download && (action === 'open' || action === 'showInFolder')) checkFile(download)
  if (!download || !canRunDownloadAction(action, download)) return
  const item = items.get(download.id)
  switch (action) {
    case 'open':
      // Windows ouvre le fichier avec son application habituelle.
      void shell.openPath(download.path)
      break
    case 'showInFolder':
      // L'Explorateur s'ouvre sur le dossier, le fichier sélectionné.
      shell.showItemInFolder(download.path)
      break
    case 'pause':
      item?.pause()
      if (item && refresh(download, item, 'paused')) commit()
      break
    case 'resume':
      if (!item?.canResume()) break
      item.resume()
      if (refresh(download, item, 'progressing')) commit()
      break
    case 'cancel':
      // L'événement done suit, avec l'état « annulé » ; Chromium supprime le
      // fichier incomplet.
      item?.cancel()
      break
  }
}

// Retire un téléchargement terminé de la liste de la fenêtre ; son fichier
// reste sur le disque.
export function removeDownload(window: Electron.BrowserWindow, id: DownloadId): void {
  const download = downloadsOf(window).find((other) => other.id === id)
  if (!download || isActiveDownload(download)) return
  setDownloads(downloads.filter((other) => other !== download))
  commit()
}

// Retire de la liste de la fenêtre tous les téléchargements terminés (les
// fichiers restent).
export function clearDownloads(window: Electron.BrowserWindow): void {
  const isCleared = (download: Download): boolean =>
    !isActiveDownload(download) && isShownIn(download, window)
  if (!downloads.some(isCleared)) return
  setDownloads(downloads.filter((download) => !isCleared(download)))
  commit()
}

// Fenêtre privée fermée : ses téléchargements en cours sont annulés (Chromium
// supprime les fichiers incomplets) et tous quittent la liste. Les fichiers
// terminés restent sur le disque.
export function forgetPrivateDownloads(privateSession: Electron.Session): void {
  for (const request of requests) {
    if (request.privateSession === privateSession) requests.delete(request)
  }
  const isForgotten = (download: Download): boolean =>
    privateSessions.get(download.id) === privateSession
  const forgotten = downloads.filter(isForgotten)
  if (forgotten.length === 0) return
  for (const download of forgotten) items.get(download.id)?.cancel()
  setDownloads(downloads.filter((download) => !isForgotten(download)))
  notify()
}

// Ouvre le dossier de téléchargement dans l'Explorateur.
export function openDownloadFolder(): void {
  void shell.openPath(downloadFolder())
}

// Fenêtre de Windows pour choisir le dossier de téléchargement. Le dossier
// Téléchargements de Windows est enregistré comme « par défaut » (vide).
export async function chooseDownloadFolder(window: Electron.BrowserWindow): Promise<void> {
  const result = await dialog.showOpenDialog(window, {
    title: 'Dossier de téléchargement',
    defaultPath: downloadFolder(),
    properties: ['openDirectory', 'createDirectory']
  })
  const folder = result.filePaths[0]
  if (result.canceled || !isFolderPath(folder)) return
  updateSettings({ downloadFolder: folder === app.getPath('downloads') ? '' : folder })
}

// Suit les téléchargements d'une session : celle par défaut, au démarrage
// (src/main/web-session.ts), puis celle de chaque fenêtre privée.
export function watchDownloads(webSession: Electron.Session, isPrivate: boolean): void {
  webSession.on('will-download', (_event, item, webContents) => {
    onWillDownload(item, webContents, isPrivate ? webSession : null)
  })
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupDownloads(): void {
  downloads = loadDownloads()
  ipcMain.handle(IPC_CHANNELS.downloadsGetState, (event) => {
    const window = windowFromEvent(event)
    if (!window) throw new Error('Émetteur IPC non autorisé')
    return downloadsOf(window)
  })
}
