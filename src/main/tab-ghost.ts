// Vignette d'un onglet glissé hors de Plume (PLU-137) : son icône et son titre
// suivent la souris, au-dessus de tous les logiciels.
//
// Une vue ne peut rien dessiner hors de sa fenêtre ; la vignette a donc sa
// propre petite BrowserWindow, sur le modèle de la note rapide
// (src/main/quick-note/alone.ts) : transparente, sans cadre, absente de la barre
// des tâches. Elle ne prend jamais le clavier et laisse passer la souris : c'est
// la barre d'où l'onglet est parti qui la tient. Créée à la première sortie d'un
// onglet, elle est ensuite seulement montrée et cachée.

import { app, BrowserWindow, ipcMain } from 'electron'
import { IPC_CHANNELS, type TabGhostRequest, type TabGhostTab } from '../shared/ipc'
import { TAB_GHOST_HEIGHT, TAB_GHOST_WIDTH } from '../shared/layout'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface } from './ipc-guard'

const TRANSPARENT = '#00000000'
const IS_MAC = process.platform === 'darwin'

let ghost: BrowserWindow | null = null
let isReady = false
let isShown = false
// Numéro du dernier affichage : la fin d'un effacement ancien est ignorée.
let showId = 0
let shownTabs: readonly TabGhostTab[] = []

function send(request: TabGhostRequest): void {
  if (ghost && isReady && !ghost.isDestroyed()) {
    ghost.webContents.send(IPC_CHANNELS.tabGhostRequest, request)
  }
}

function sendShow(): void {
  send({ type: 'show', showId, tabs: [...shownTabs] })
}

function create(): BrowserWindow {
  const window = new BrowserWindow({
    width: TAB_GHOST_WIDTH,
    height: TAB_GHOST_HEIGHT,
    title: 'Onglet glissé',
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: TRANSPARENT,
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    type: IS_MAC ? 'panel' : 'toolbar',
    webPreferences: { ...interfacePreferences(null), backgroundThrottling: false }
  })
  window.removeMenu()
  window.setAlwaysOnTop(true, 'screen-saver')
  window.setIgnoreMouseEvents(true)
  registerInterface(window, window.webContents)
  window.webContents.once('did-finish-load', () => {
    isReady = true
    if (isShown) sendShow()
  })
  window.on('closed', () => {
    ghost = null
    isReady = false
    isShown = false
  })
  loadInterfacePage(window.webContents, 'tab-ghost.html')
  return window
}

// Montre la vignette sous la souris, ou la déplace. Sa taille est redonnée à
// chaque fois : d'un écran à 100 % à un autre à 150 %, Windows la changerait.
export function moveTabGhost(tabs: readonly TabGhostTab[], cursor: Electron.Point): void {
  ghost ??= create()
  ghost.setBounds({
    x: Math.round(cursor.x - TAB_GHOST_WIDTH / 2),
    y: Math.round(cursor.y - TAB_GHOST_HEIGHT / 2),
    width: TAB_GHOST_WIDTH,
    height: TAB_GHOST_HEIGHT
  })
  if (isShown) return
  isShown = true
  showId += 1
  shownTabs = tabs
  ghost.showInactive()
  sendShow()
}

// La vignette s'efface ; sa fenêtre se cache une fois le fondu fini.
export function hideTabGhost(): void {
  if (!isShown) return
  isShown = false
  if (isReady) send({ type: 'hide', showId })
  else ghost?.hide()
}

// La dernière fenêtre de Plume se ferme : la vignette, cachée, le garderait ouvert.
export function destroyTabGhost(): void {
  ghost?.destroy()
}

// À appeler une seule fois au démarrage.
export function registerTabGhost(): void {
  ipcMain.on(IPC_CHANNELS.tabGhostHidden, (event, id: unknown) => {
    if (!ghost || event.sender !== ghost.webContents) return
    if (!isShown && id === showId) ghost.hide()
  })
  app.on('before-quit', destroyTabGhost)
}
