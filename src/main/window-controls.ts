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
import { appWindowFromEvent, sendToAppPages, sendToInterfaces, windowFromEvent } from './ipc-guard'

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

// Fenêtres à agrandir à leur affichage (rouvertes agrandies, src/main/window-state.ts).
const maximizeOnShow = new WeakSet<Electron.BrowserWindow>()

// Fenêtres que l'accueil du matin couvre entièrement (src/main/day-opening.ts).
const coveredWindows = new WeakSet<Electron.BrowserWindow>()

function getWindowState(window: Electron.BrowserWindow): WindowState {
  // Une fenêtre qui s'affichera agrandie l'est déjà pour la barre : le bouton
  // Restaurer est là dès le premier affichage, sans bascule visible.
  const isMaximized = window.isMaximized() || maximizeOnShow.has(window)
  const isOnScreen = window.isVisible() && !window.isMinimized() && !coveredWindows.has(window)
  return { isMaximized, isFocused: window.isFocused(), isOnScreen }
}

function notifyWindowState(window: Electron.BrowserWindow): void {
  if (window.isDestroyed()) return
  const state = getWindowState(window)
  sendToInterfaces(window, IPC_CHANNELS.windowStateChanged, state)
  // Notes et Tâches ont un ciel, qui ne bouge que si on le regarde.
  sendToAppPages('notes', IPC_CHANNELS.windowStateChanged, state, window)
  sendToAppPages('tasks', IPC_CHANNELS.windowStateChanged, state, window)
}

// L'accueil du matin couvre la fenêtre, ou commence à s'effacer.
export function setWindowCovered(window: Electron.BrowserWindow, isCovered: boolean): void {
  if (isCovered === coveredWindows.has(window)) return
  if (isCovered) coveredWindows.add(window)
  else coveredWindows.delete(window)
  notifyWindowState(window)
}

// À appeler avant l'affichage : la fenêtre, créée à ses bornes normales,
// s'affichera agrandie (showWindow).
export function setMaximizedOnShow(window: BrowserWindow): void {
  maximizeOnShow.add(window)
}

// Affiche la fenêtre, agrandie si elle doit l'être. Elle l'est alors au sens
// du système, comme avec le bouton Agrandir : le bouton Restaurer la ramène à
// ses bornes normales, et l'ancrage de Windows (Win+flèches, glisser la
// fenêtre depuis le haut) la traite comme une fenêtre agrandie. Sous Windows,
// maximize() affiche directement la fenêtre agrandie, sans passer par sa
// taille normale ; sous macOS, elle reste cachée jusqu'à show().
// isInactive : sans lui donner le clavier (une fenêtre agrandie le prend quand même).
export function showWindow(window: BrowserWindow, isInactive = false): void {
  if (maximizeOnShow.delete(window)) {
    window.maximize()
    // Sous Windows, la fenêtre sans cadre annonce son agrandissement
    // (« resize ») avec une zone intérieure encore un peu trop basse (2 px),
    // corrigée juste après sans nouvel événement : la barre et les vues,
    // disposées sur la première taille, sont alors redisposées.
    const [width, height] = window.getContentSize()
    setImmediate(() => {
      if (window.isDestroyed()) return
      const [finalWidth, finalHeight] = window.getContentSize()
      if (finalWidth !== width || finalHeight !== height) window.emit('resize')
    })
  }
  if (window.isVisible()) return
  if (isInactive) window.showInactive()
  else window.show()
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
    const window =
      windowFromEvent(event) ??
      appWindowFromEvent('notes', event) ??
      appWindowFromEvent('tasks', event)
    if (!window) throw new Error('Émetteur IPC non autorisé')
    return getWindowState(window)
  })
}

// Prévient l'interface à chaque changement d'état, y compris quand il vient de
// Windows (double-clic sur la barre, Win+↑, glisser la fenêtre en haut de l'écran…).
export function watchWindowState(window: BrowserWindow): void {
  const notify = (): void => {
    notifyWindowState(window)
  }
  window.on('show', notify)
  window.on('hide', notify)
  window.on('minimize', notify)
  window.on('restore', notify)
  window.on('maximize', notify)
  window.on('unmaximize', notify)
  window.on('focus', notify)
  window.on('blur', notify)
}
