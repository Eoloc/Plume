// Glisser un onglet hors de sa fenêtre (PLU-137), comme dans Arc : lâché dans
// le vide, il ouvre une nouvelle fenêtre sous la souris ; lâché sur une autre
// fenêtre de Plume, il la rejoint.
//
// Pendant tout le glissement, la barre garde la souris (capture du pointeur,
// src/renderer/tab-drag.ts), mais elle ne connaît que sa propre page : ni les
// écrans, ni les autres fenêtres. C'est donc ici qu'on lit où est la souris
// (screen.getCursorScreenPoint), une fois par image, tant qu'un onglet est
// glissé. La barre apprend seulement s'il est dehors ; c'est elle qui dit quand
// il est lâché, ou que le glissement est abandonné (Échap).
//
// Toutes ces coordonnées sont celles d'Electron, indépendantes de la mise à
// l'échelle de chaque écran : elles se comparent entre elles d'un écran à 100 %
// à un autre à 150 %.

import { ipcMain, screen } from 'electron'
import { IPC_CHANNELS, type TabGhostTab, type TabId } from '../shared/ipc'
import { getBar } from './bar'
import { windowFromEvent } from './ipc-guard'
import { getPageDrop } from './page-drop'
import { hideTabGhost, moveTabGhost } from './tab-ghost'
import { areOnlyTabs, moveToNewWindow, moveToOtherWindow } from './tab-windows'
import { getTabManager, type TabManager } from './tabs'
import { isOutside, type Offset } from './window-bounds'
import { tornPlacement } from './window-state'
import { normalWindows } from './windows'

// Marge (px) autour de la fenêtre où l'onglet n'en est pas encore sorti : un
// geste un peu large le long du bord ne l'arrache pas.
const EDGE_MARGIN = 16
const FRAME_MS = 1000 / 60

interface Tear {
  window: Electron.BrowserWindow
  tabs: TabManager
  bar: Electron.WebContents
  id: TabId
  // Le cadre d'une vue partagée : ses deux onglets.
  withSplit: boolean
  ghost: TabGhostTab[]
  // Où la souris a saisi l'onglet, dans la fenêtre.
  grab: Offset
  isOutside: boolean
  // Autre fenêtre de Plume survolée, passée devant.
  target: Electron.BrowserWindow | null
  timer: NodeJS.Timeout
}

let tear: Tear | null = null

function isOver(window: Electron.BrowserWindow, cursor: Electron.Point): boolean {
  return !isOutside(cursor, window.getBounds(), 0)
}

// Autre fenêtre normale sous la souris : celle déjà passée devant, sinon la
// dernière utilisée (Electron ne dit pas laquelle est au-dessus).
function windowUnder(current: Tear, cursor: Electron.Point): Electron.BrowserWindow | null {
  const { window, target } = current
  if (target && !target.isDestroyed() && isOver(target, cursor)) return target
  return (
    normalWindows().find(
      (other) =>
        other !== window && other.isVisible() && !other.isMinimized() && isOver(other, cursor)
    ) ?? null
  )
}

// La fenêtre survolée passe devant et sa zone de pages s'allume ; celle qu'on
// quitte s'éteint.
function setTarget(current: Tear, target: Electron.BrowserWindow | null): void {
  const previous = current.target
  if (target === previous) return
  if (previous && !previous.isDestroyed()) getPageDrop(previous)?.hintNote(null)
  current.target = target
  const tabs = target && getTabManager(target)
  if (!target || !tabs) return
  target.moveTop()
  getPageDrop(target)?.hintNote(tabs.getPageArea())
}

function follow(current: Tear): void {
  const { window, bar } = current
  if (window.isDestroyed() || bar.isDestroyed()) {
    stop()
    return
  }
  const cursor = screen.getCursorScreenPoint()
  const isGone = isOutside(cursor, window.getBounds(), EDGE_MARGIN)
  // Une fenêtre passée devant peut couvrir celle de départ : la souris y est encore.
  const raised = current.target
  const isOnRaised = raised !== null && !raised.isDestroyed() && isOver(raised, cursor)
  const isNowOutside = isGone || isOnRaised
  setTarget(current, isNowOutside ? windowUnder(current, cursor) : null)
  if (isNowOutside !== current.isOutside) {
    current.isOutside = isNowOutside
    bar.send(IPC_CHANNELS.tabTearOutside, isNowOutside)
    if (!isNowOutside) {
      hideTabGhost()
      // Revenu dans sa fenêtre : elle repasse devant celle qu'on a survolée.
      if (raised) window.moveTop()
    }
  }
  if (isNowOutside) moveTabGhost(current.ghost, cursor)
}

function stop(): void {
  if (!tear) return
  const current = tear
  tear = null
  clearInterval(current.timer)
  setTarget(current, null)
}

function begin(window: Electron.BrowserWindow, id: TabId, withSplit: boolean): void {
  cancel()
  const tabs = getTabManager(window)
  const bar = getBar(window)
  // Fenêtre privée : ses onglets n'en sortent pas.
  if (!tabs || !bar || !normalWindows().includes(window)) return
  const moved = tabs.tabsMovedWith(id, withSplit)
  if (moved.length === 0) return
  const cursor = screen.getCursorScreenPoint()
  const { x, y, width, height } = window.getBounds()
  const current: Tear = {
    window,
    tabs,
    bar: bar.webContents,
    id,
    withSplit,
    ghost: moved.map(({ title, favicon }) => ({ title, favicon })),
    grab: { x: cursor.x - x, y: cursor.y - y, width, height },
    isOutside: false,
    target: null,
    timer: setInterval(() => {
      follow(current)
    }, FRAME_MS)
  }
  tear = current
}

function cancel(): void {
  if (!tear) return
  stop()
  hideTabGhost()
}

// Lâché : la souris est relue, elle a pu bouger depuis la dernière image.
function drop(): void {
  const current = tear
  if (!current) return
  follow(current)
  const { window, tabs, id, withSplit, grab, target, isOutside: isDroppedOutside } = current
  if (tear !== current || !isDroppedOutside) {
    cancel()
    if (!window.isDestroyed()) tabs.resendState()
    return
  }
  stop()
  if (target) {
    hideTabGhost()
    void moveToOtherWindow(window, id, withSplit, target)
    return
  }
  const bounds = tornPlacement(window, grab, screen.getCursorScreenPoint())
  if (areOnlyTabs(tabs, id, withSplit)) {
    // Le seul onglet de la fenêtre : c'est elle qui se déplace.
    hideTabGhost()
    tabs.resendState()
    placeWindow(window, bounds)
    return
  }
  // La vignette reste là où l'onglet a été lâché jusqu'à ce que sa fenêtre
  // s'affiche.
  void moveToNewWindow(window, id, withSplit, bounds, () => {
    if (!tear?.isOutside) hideTabGhost()
  })
}

// Déplace une fenêtre, sortie d'abord du plein écran et de l'agrandissement.
function placeWindow(window: Electron.BrowserWindow, bounds: Electron.Rectangle): void {
  const place = (): void => {
    if (window.isDestroyed()) return
    if (window.isMaximized()) window.unmaximize()
    window.setBounds(bounds)
    // Vers un écran à une autre échelle, Windows ajuste la taille en chemin.
    window.setBounds(bounds)
  }
  if (window.isFullScreen()) {
    window.once('leave-full-screen', () => setImmediate(place))
    window.setFullScreen(false)
  } else place()
}

function isTabId(arg: unknown): arg is TabId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les
// fenêtres. Seule la barre glisse des onglets, et seulement les siens.
export function registerTabTear(): void {
  const barWindow = (event: Electron.IpcMainEvent): Electron.BrowserWindow | null => {
    const window = windowFromEvent(event)
    return window && event.sender === getBar(window)?.webContents ? window : null
  }
  ipcMain.on(IPC_CHANNELS.tabTearBegin, (event, id: unknown, withSplit: unknown) => {
    const window = barWindow(event)
    if (window && isTabId(id)) begin(window, id, withSplit === true)
  })
  ipcMain.on(IPC_CHANNELS.tabTearDrop, (event) => {
    if (tear && barWindow(event) === tear.window) drop()
  })
  ipcMain.on(IPC_CHANNELS.tabTearEnd, (event) => {
    if (tear && barWindow(event) === tear.window) cancel()
  })
}
