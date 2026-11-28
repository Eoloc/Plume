// Contrôles de la fenêtre frameless : réduire, agrandir/restaurer, fermer.
// Le renderer les déclenche par IPC ; le main vérifie l'émetteur avant d'agir
// et renvoie l'état de la fenêtre (agrandie, active) à la barre, qui affiche les boutons.
//
// Sous macOS, ce sont les feux tricolores du système qui servent, dessinés par
// macOS par-dessus la barre, quand elle est affichée à gauche ou en haut : à
// leur place habituelle, en haut à gauche. Barre à droite, en bas, masquée ou
// ressortie au survol, ils seraient posés sur la page : ils s'effacent, et la
// barre affiche à leur place les boutons de Plume (window-controls.ts côté
// interface applique la même règle).

import { ipcMain, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import { IPC_CHANNELS, type WindowState } from '../shared/ipc'
import { TRAFFIC_LIGHTS_POSITION, type TabPosition } from '../shared/layout'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'

const HAS_TRAFFIC_LIGHTS = process.platform === 'darwin'

// Options de la fenêtre propres au système.
export function windowFrameOptions(): BrowserWindowConstructorOptions {
  if (HAS_TRAFFIC_LIGHTS) {
    // macOS : pas de barre de titre, mais la fenêtre garde son cadre (coins
    // arrondis, ombre, redimensionnement), ses feux tricolores, le plein
    // écran natif et le double-clic sur la barre (réglages du Dock).
    return { titleBarStyle: 'hiddenInset', trafficLightPosition: TRAFFIC_LIGHTS_POSITION }
  }
  // Windows et Linux : fenêtre sans bordure système, ses boutons sont
  // dessinés dans la barre. Windows garde le redimensionnement par les bords
  // et l'ancrage (glisser vers un bord de l'écran, Win+flèches, Win+Z).
  return { frame: false }
}

// Feux tricolores affichés ou non, par fenêtre : on ne prévient macOS que
// d'un changement.
const trafficLights = new WeakMap<BrowserWindow, boolean>()

// Sous macOS, affiche les feux tricolores si la barre est affichée en entier,
// à gauche ou en haut ; sinon les efface. Sans effet ailleurs.
export function updateTrafficLights(
  window: BrowserWindow,
  position: TabPosition,
  isFullyDocked: boolean
): void {
  if (!HAS_TRAFFIC_LIGHTS || window.isDestroyed()) return
  const isVisible = isFullyDocked && (position === 'left' || position === 'top')
  if (trafficLights.get(window) === isVisible) return
  trafficLights.set(window, isVisible)
  window.setWindowButtonVisibility(isVisible)
}

function getWindowState(window: Electron.BrowserWindow): WindowState {
  return { isMaximized: window.isMaximized(), isFocused: window.isFocused() }
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerWindowControls(): void {
  ipcMain.on(IPC_CHANNELS.windowMinimize, (event) => {
    windowFromEvent(event)?.minimize()
  })

  ipcMain.on(IPC_CHANNELS.windowToggleMaximize, (event) => {
    const window = windowFromEvent(event)
    if (!window) return
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })

  ipcMain.on(IPC_CHANNELS.windowClose, (event) => {
    windowFromEvent(event)?.close()
  })

  ipcMain.handle(IPC_CHANNELS.windowGetState, (event) => {
    const window = windowFromEvent(event)
    if (!window) throw new Error('Émetteur IPC non autorisé')
    return getWindowState(window)
  })
}

// Prévient l'interface à chaque changement d'état, y compris quand il vient de
// Windows (double-clic sur la barre, Win+↑, glisser la fenêtre en haut de l'écran…).
export function watchWindowState(window: BrowserWindow): void {
  const notify = (): void => {
    sendToInterfaces(window, IPC_CHANNELS.windowStateChanged, getWindowState(window))
  }
  window.on('maximize', notify)
  window.on('unmaximize', notify)
  window.on('focus', notify)
  window.on('blur', notify)
}
