// Un onglet change de fenêtre (PLU-137) : il part dans une nouvelle fenêtre, ou
// rejoint une autre fenêtre normale. Glissé hors de la barre
// (src/main/tab-tear.ts) ou déplacé par une commande, tout passe par ici.
//
// Le déplacement lui-même est dans le gestionnaire d'onglets
// (TabManager.moveToWindow) : la page garde sa WebContentsView et ne se recharge
// pas. Ici, on range d'abord ce que la fenêtre de départ a posé sur la page
// (aperçu, recherche, note, vidéo en plein écran), et on s'occupe des fenêtres :
// en ouvrir une, passer au premier plan, fermer celle qui n'a plus d'onglet.

import type { TabId } from '../shared/ipc'
import type { SpaceId } from '../shared/spaces'
import { getFindBar } from './find-bar'
import { getPalette } from './palette'
import { getPanels } from './panels'
import { getPreview } from './preview'
import { getQuickNotes } from './quick-note'
import { getTabManager, type MovedTab, type TabManager } from './tabs'
import type { Rect } from './window-bounds'
import { cascadeWindowPlacement } from './window-state'
import { normalWindows, onNormalWindowsChange, otherNormalWindow } from './windows'

// Une page qui ne sort pas de son plein écran à temps part quand même.
const LEAVE_FULL_SCREEN_MS = 800
// Monde isolé, le temps d'un appel : le site n'a pas pu y remplacer
// document.exitFullscreen.
const ISOLATED_WORLD_ID = 1370

// Fenêtre à ouvrir pour un onglet qui sort de la sienne.
export interface TornWindowRequest {
  bounds: Rect
  // Espace à afficher : celui de l'onglet.
  spaceId: SpaceId | null
  // Appelée quand la fenêtre, encore cachée, est prête à recevoir l'onglet ;
  // faux si l'onglet n'existe plus : la fenêtre est alors abandonnée.
  fill: (tabs: TabManager) => boolean
  // La fenêtre est affichée, ou abandonnée.
  onSettled: () => void
}

let openTornWindow: (request: TornWindowRequest) => void = () => undefined

// À appeler une seule fois au démarrage. open : ouvre une fenêtre
// (src/main/index.ts, qui les crée toutes).
export function setupTabWindows(open: (request: TornWindowRequest) => void): void {
  openTornWindow = open
  // Une fenêtre ouverte ou fermée : les autres proposent, ou non, d'y
  // déplacer un onglet.
  onNormalWindowsChange(() => {
    for (const window of normalWindows()) getTabManager(window)?.resendState()
  })
}

// Ce que la fenêtre garde pour cette page se range : elle s'en va.
function releasePage(window: Electron.BrowserWindow, { page, noteId }: MovedTab): void {
  getFindBar(window)?.forget(page)
  // La note posée à côté suit son onglet : sa carte se libère ici sans
  // s'envoler, l'autre fenêtre l'ouvrira.
  if (noteId !== null) getQuickNotes(window)?.release(noteId)
}

function leaveFullScreen(page: Electron.WebContents): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      if (!page.isDestroyed()) page.off('leave-html-full-screen', done)
      resolve()
    }
    const timer = setTimeout(done, LEAVE_FULL_SCREEN_MS)
    page.once('leave-html-full-screen', done)
    page
      .executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code: 'document.exitFullscreen()' }])
      .catch(() => undefined)
  })
}

// À attendre avant de déplacer des onglets : l'aperçu ouvert au-dessus de la
// page se ferme, une vidéo sort de son plein écran.
async function settlePages(
  window: Electron.BrowserWindow,
  tabs: TabManager,
  id: TabId,
  withSplit: boolean
): Promise<void> {
  getPreview(window)?.close()
  const pages = tabs.tabsMovedWith(id, withSplit).map(({ page }) => page)
  await Promise.all(pages.filter((page) => tabs.isFullScreenPage(page)).map(leaveFullScreen))
}

// Déplace l'onglet d'une fenêtre à l'autre, puis ferme la première si elle n'a
// plus aucun onglet, dans aucun espace.
function transfer(
  window: Electron.BrowserWindow,
  id: TabId,
  withSplit: boolean,
  target: TabManager
): boolean {
  const tabs = window.isDestroyed() ? null : getTabManager(window)
  if (!tabs) return false
  for (const tab of tabs.tabsMovedWith(id, withSplit)) releasePage(window, tab)
  if (!tabs.moveToWindow(id, target, withSplit)) return false
  if (tabs.countTabs() === 0) {
    // Juste après : la commande qui a déplacé l'onglet peut s'en servir encore.
    setImmediate(() => {
      if (!window.isDestroyed() && tabs.countTabs() === 0) window.close()
    })
  }
  return true
}

// Vrai si ce sont les seuls onglets de la fenêtre : ils n'ont pas à en sortir.
export function areOnlyTabs(tabs: TabManager, id: TabId, withSplit: boolean): boolean {
  return tabs.countTabs() === tabs.tabsMovedWith(id, withSplit).length
}

// Ouvre une fenêtre avec cet onglet (et l'autre de sa vue partagée, withSplit).
// bounds : sa place, par défaut décalée par rapport à la fenêtre de départ.
export async function moveToNewWindow(
  window: Electron.BrowserWindow,
  id: TabId,
  withSplit: boolean,
  bounds: Rect | null = null,
  onSettled: () => void = () => undefined
): Promise<void> {
  const tabs = getTabManager(window)
  if (!tabs || tabs.spaceOfTab(id) === null || areOnlyTabs(tabs, id, withSplit)) {
    tabs?.resendState()
    onSettled()
    return
  }
  const placement = bounds ?? cascadeWindowPlacement(window).bounds
  const spaceId = tabs.spaceOfTab(id)
  await settlePages(window, tabs, id, withSplit)
  openTornWindow({
    bounds: placement,
    spaceId,
    fill: (target) => {
      const isMoved = transfer(window, id, withSplit, target)
      if (!isMoved && !window.isDestroyed()) tabs.resendState()
      return isMoved
    },
    onSettled
  })
}

// Passe l'onglet dans une autre fenêtre normale (par défaut, la dernière
// utilisée), qui vient au premier plan.
export async function moveToOtherWindow(
  window: Electron.BrowserWindow,
  id: TabId,
  withSplit: boolean,
  target = otherNormalWindow(window)
): Promise<void> {
  const tabs = getTabManager(window)
  if (!tabs) return
  await settlePages(window, tabs, id, withSplit)
  const targetTabs = target && !target.isDestroyed() ? getTabManager(target) : null
  if (!target || !targetTabs || !transfer(window, id, withSplit, targetTabs)) {
    if (!window.isDestroyed()) tabs.resendState()
    return
  }
  getPalette(target)?.requestClose()
  getPanels(target)?.uncoverPage()
  if (target.isMinimized()) target.restore()
  target.moveTop()
  target.focus()
  targetTabs.focusActive()
}

// La fenêtre se ferme et une autre reste ouverte (heir) : ses onglets lui passent.
export function handOverTabs(
  window: Electron.BrowserWindow,
  tabs: TabManager,
  heir: TabManager
): void {
  for (const { note } of tabs.getSideNotes()) getQuickNotes(window)?.release(note.id)
  tabs.handOver(heir)
}
