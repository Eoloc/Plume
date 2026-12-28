// Le coin de papier en bas à droite de la page (PLU-133) : la souris s'y
// arrête, une feuille se soulève, un clic ouvre la note rapide.
//
// Rien n'est posé sur la page en attendant : c'est la page elle-même qui dit
// où est la souris (before-mouse-event), et la petite vue n'est ajoutée à la
// fenêtre qu'une fois la souris arrêtée dans les derniers pixels du coin. Dès
// qu'elle quitte la feuille, la vue s'en va : un bouton du site placé là reste
// cliquable.

import { ipcMain, screen, WebContentsView, type BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc'
import type { Point } from '../../shared/motion-origin'
import { CORNER_DELAY_MS, cornerView, isInCorner, isOnCornerPaper } from '../../shared/quick-note'
import { hasNotesFolder } from '../notes'
import { interfacePreferences, loadInterfacePage } from '../interface-page'
import { registerInterface, windowFromEvent } from '../ipc-guard'
import { passMouseTo, viewUnder } from '../pass-mouse'
import { isPrivateWindow } from '../private-window'
import type { TabManager } from '../tabs'

const TRANSPARENT = '#00000000'
// Feuille levée : intervalle entre deux lectures de la position de la souris.
const POINTER_INTERVAL_MS = 50
// Curseurs d'un élément du site sur lequel on peut agir (lien, champ) : la
// feuille ne vient pas le couvrir. « hand » est la main ; « pointer », chez
// Electron, la flèche ordinaire.
const SITE_CURSORS: ReadonlySet<string> = new Set(['hand', 'text', 'vertical-text'])

export interface QuickCornerOptions {
  window: BrowserWindow
  tabs: TabManager
  // Une note rapide est déjà ouverte.
  isBusy: () => boolean
  onClick: () => void
}

const corners = new WeakMap<Electron.WebContents, QuickCorner>()

export class QuickCorner {
  readonly #options: QuickCornerOptions
  #view: WebContentsView | null = null
  #isReady = false
  #isRaised = false
  #delay: NodeJS.Timeout | null = null
  #polling: NodeJS.Timeout | null = null
  #cursor = 'pointer'
  // Pages déjà suivies : l'une d'elles peut quitter la fenêtre et y revenir (PLU-137).
  readonly #watched = new WeakSet<Electron.WebContents>()

  constructor(options: QuickCornerOptions) {
    this.#options = options
    const { window } = options
    window.on('blur', () => {
      this.lower()
    })
    window.on('closed', () => {
      this.#stopWaiting()
      if (this.#polling) clearInterval(this.#polling)
      this.#view?.webContents.close()
    })
  }

  // Suit la souris au-dessus d'une page ou d'une application.
  watch(webContents: Electron.WebContents): void {
    const { window } = this.#options
    if (isPrivateWindow(window) || this.#watched.has(webContents)) return
    this.#watched.add(webContents)
    let isPressed = false
    webContents.on('cursor-changed', (_event, type) => {
      this.#cursor = type
    })
    webContents.on('before-mouse-event', (_event, { type, x, y }) => {
      if (type === 'mouseDown') isPressed = true
      if (type === 'mouseUp' || type === 'mouseEnter') isPressed = false
      if (type === 'mouseLeave' || type === 'mouseDown') this.#stopWaiting()
      if (type !== 'mouseMove' || this.#isRaised || window.isDestroyed()) return
      const point = this.#pointIn(webContents, { x, y })
      const isThere = !isPressed && point !== null && this.#isInCorner(point)
      this.#stopWaiting()
      if (!isThere) return
      // Repart à chaque mouvement : la souris doit s'arrêter.
      this.#delay = setTimeout(() => {
        this.#delay = null
        this.#raise(webContents)
      }, CORNER_DELAY_MS)
    })
  }

  // Repose la feuille.
  lower(): void {
    this.#stopWaiting()
    if (!this.#isRaised) return
    this.#isRaised = false
    if (this.#polling) clearInterval(this.#polling)
    this.#polling = null
    this.#send()
  }

  ready(): void {
    this.#isReady = true
    this.#send()
  }

  // La feuille est reposée : plus rien au-dessus de la page.
  hidden(): void {
    const { window } = this.#options
    if (!this.#isRaised && this.#view && !window.isDestroyed()) {
      window.contentView.removeChildView(this.#view)
    }
  }

  #stopWaiting(): void {
    if (this.#delay) clearTimeout(this.#delay)
    this.#delay = null
  }

  // Point de la fenêtre, null si la page n'y est plus.
  #pointIn(webContents: Electron.WebContents, { x, y }: Point): Point | null {
    const { window } = this.#options
    const view = window.contentView.children.find(
      (child) => child instanceof WebContentsView && child.webContents === webContents
    )
    if (!view) return webContents === window.webContents ? { x, y } : null
    const bounds = view.getBounds()
    return { x: bounds.x + x, y: bounds.y + y }
  }

  #isInCorner(point: Point): boolean {
    const { window, tabs, isBusy } = this.#options
    return isInCorner(point, tabs.getPageArea()) && !window.isFullScreen() && !isBusy()
  }

  #pointer(): Point {
    const cursor = screen.getCursorScreenPoint()
    const { x, y } = this.#options.window.getContentBounds()
    return { x: cursor.x - x, y: cursor.y - y }
  }

  #raise(webContents: Electron.WebContents): void {
    const { window } = this.#options
    if (window.isDestroyed() || webContents.isDestroyed() || !hasNotesFolder()) return
    const point = this.#pointer()
    // La souris est encore là, sur la page elle-même et sur rien d'utile.
    if (!this.#isInCorner(point) || SITE_CURSORS.has(this.#cursor)) return
    const top = viewUnder(window, point, this.#view ? [this.#view] : [])
    if ((top?.webContents ?? window.webContents) !== webContents) return

    this.#isRaised = true
    this.#view ??= this.#create()
    this.#view.setBounds(cornerView(this.#options.tabs.getPageArea()))
    window.contentView.addChildView(this.#view)
    this.#send()
    this.#polling = setInterval(() => {
      if (
        window.isDestroyed() ||
        !isOnCornerPaper(this.#pointer(), this.#options.tabs.getPageArea())
      ) {
        this.lower()
      }
    }, POINTER_INTERVAL_MS)
  }

  #create(): WebContentsView {
    const { window, onClick } = this.#options
    const view = new WebContentsView({
      webPreferences: { ...interfacePreferences(null), focusOnNavigation: false }
    })
    view.setBackgroundColor(TRANSPARENT)
    const { webContents } = view
    registerInterface(window, webContents)
    corners.set(webContents, this)
    webContents.on('before-mouse-event', (event, mouse) => {
      if (mouse.type !== 'mouseDown') return
      event.preventDefault()
      const bounds = view.getBounds()
      const point = { x: bounds.x + mouse.x, y: bounds.y + mouse.y }
      if (this.#isRaised && isOnCornerPaper(point, this.#options.tabs.getPageArea())) {
        if (mouse.button === 'left') setImmediate(onClick)
        return
      }
      // À côté de la feuille : un clic pour la page.
      this.lower()
      const target = viewUnder(window, point, [view])
      const click = {
        x: 0,
        y: 0,
        button: mouse.button ?? 'left',
        clickCount: 1,
        deltaX: 0,
        deltaY: 0,
        modifiers: []
      }
      passMouseTo(target, { ...click, type: 'down' }, point)
      passMouseTo(target, { ...click, type: 'up' }, point)
    })
    webContents.once('did-finish-load', () => {
      this.ready()
    })
    loadInterfacePage(webContents, 'quick-corner.html')
    return view
  }

  #send(): void {
    if (this.#isReady && this.#view && !this.#view.webContents.isDestroyed()) {
      this.#view.webContents.send(IPC_CHANNELS.quickCornerRequest, this.#isRaised)
    }
  }
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerQuickCorners(): void {
  ipcMain.on(IPC_CHANNELS.quickCornerHidden, (event) => {
    if (windowFromEvent(event)) corners.get(event.sender)?.hidden()
  })
}
