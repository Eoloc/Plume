// Bulle du bouton Apps (PLU-132), côté main : Mail, Notes…, ouverte sous le
// bouton de la barre, et qui reste ouverte quand on passe d'une application à
// l'autre.
//
// Elle dépasse sur la page : elle a donc sa propre WebContentsView
// (apps-bubble.html), transparente, au-dessus de la barre et des pages. Le
// bouton et la bulle sont ainsi dans deux vues : la souris qui sort de l'une
// entre souvent dans l'autre, et aucune des deux ne sait si on est vraiment
// parti. C'est donc ici qu'on décide, bulle ouverte seulement : on relit la
// position de la souris et on la compare aux deux zones réunies
// (src/shared/apps-bubble.ts). Cela marche aussi quand elle quitte la fenêtre.
//
// Une vue reçoit tous les clics de son rectangle, même là où elle est
// transparente. L'ombre de la bulle recouvre la barre et la page : ce qui
// tombe dessus est rendu à la vue d'en dessous (sendInputEvent).

import { ipcMain, screen, WebContentsView, type BrowserWindow } from 'electron'
import { APPS } from '../shared/apps'
import {
  contains,
  hasLeftZone,
  isAppsBubbleMouse,
  isInAppsZone,
  NEVER_ENTERED,
  nextPresence,
  placeAppsBubble,
  withShadow,
  type AppsBubbleMouse
} from '../shared/apps-bubble'
import { IPC_CHANNELS, type AppsBubbleRequest } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import { centerOf, type Point } from '../shared/motion-origin'
import type { Bar } from './bar'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { getPrivateSession, isPrivateWindow } from './private-window'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seule la bulle est dessinée.
const TRANSPARENT = '#00000000'
// Intervalle entre deux lectures de la position de la souris, bulle ouverte.
const POINTER_INTERVAL_MS = 50
// Bouton pas encore donné par la barre (elle se dessine) : coin de la fenêtre.
const UNKNOWN_BUTTON: Bounds = { x: 0, y: 0, width: 32, height: 32 }

export class AppsBubble {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly bar: Bar
  private readonly view: WebContentsView
  private isReady = false
  private isOpen = false
  // Numéro de la dernière ouverture (voir AppsBubbleRequest).
  private openId = 0
  private isKeyboard = false
  // Emplacement de la bulle, sans son ombre, dans la fenêtre.
  private card: Bounds = { x: 0, y: 0, width: 0, height: 0 }
  private timer: NodeJS.Timeout | null = null
  // Ce qui n'est écouté que bulle ouverte, à défaire quand elle se ferme.
  private readonly watched = new Map<Electron.WebContents, () => void>()
  // Vue à laquelle on rend un appui commencé sur l'ombre, jusqu'au
  // relâchement ; la vue de la bulle reste là tant qu'elle reçoit la souris.
  private pressed: WebContentsView | null = null
  private isHideDue = false

  constructor(window: BrowserWindow, tabs: TabManager, bar: Bar) {
    this.window = window
    this.tabs = tabs
    this.bar = bar
    // Même isolation que les autres interfaces : la bulle n'a accès qu'à
    // l'API du preload.
    this.view = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(getPrivateSession(window)),
        backgroundThrottling: false,
        focusOnNavigation: false
      }
    })
    this.view.setBackgroundColor(TRANSPARENT)
    this.view.setVisible(false)
    window.contentView.addChildView(this.view)
    registerInterface(window, this.view.webContents)

    // Accrochée au bouton, même pendant les animations de la barre.
    bar.onMove(() => {
      if (!this.view.getVisible()) return
      this.layout()
      this.send({ type: 'move', origin: this.origin() })
    })
    // Une application affichée pour la première fois a une nouvelle vue.
    tabs.onStateChange(() => {
      if (this.isOpen) this.watch()
    })
    window.on('blur', () => {
      this.pressed = null
      this.close()
    })
    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      if (this.timer) clearInterval(this.timer)
      this.view.webContents.close()
    })

    this.view.webContents.once('did-finish-load', () => {
      this.isReady = true
      if (this.isOpen) this.sendShow()
    })
    // Une fenêtre privée n'a pas d'applications : rien à charger.
    if (!isPrivateWindow(window)) loadInterfacePage(this.view.webContents, 'apps-bubble.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  toggle(): void {
    if (this.isOpen) this.close()
    else this.open()
  }

  private open(): void {
    if (isPrivateWindow(this.window)) return
    this.isOpen = true
    this.isHideDue = false
    this.openId += 1
    // Barre masquée : elle ressort, et reste tant que la bulle est ouverte.
    this.bar.peek(true)
    this.bar.setAppsOpen(true)
    this.layout()
    this.view.setVisible(true)

    // Ouverte par la souris si elle est déjà dans la zone (sur le bouton).
    let presence = nextPresence(NEVER_ENTERED, this.isPointerInZone(), performance.now())
    this.isKeyboard = !presence.hasEntered
    this.timer = setInterval(() => {
      const now = performance.now()
      presence = nextPresence(presence, this.isPointerInZone(), now)
      if (hasLeftZone(presence, now)) this.close()
    }, POINTER_INTERVAL_MS)
    this.watch()

    // Le clavier (flèches, Entrée) est à la bulle, sans que la page le reprenne.
    this.tabs.setCover(this.view.webContents)
    this.view.webContents.focus()
    this.sendShow()
  }

  close(): void {
    if (!this.isOpen) return
    this.isOpen = false
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    for (const stop of this.watched.values()) stop()
    this.watched.clear()
    // Le clavier revient tout de suite à la page ou à l'application, sauf
    // s'il est déjà ailleurs.
    const hadKeyboard = this.view.webContents.isFocused()
    this.release()
    if (hadKeyboard) this.tabs.focusActive()
    this.bar.setAppsOpen(false)
    if (this.isReady) this.send({ type: 'hide' })
    else this.view.setVisible(false)
  }

  // Le clavier peut aller à l'application qu'on affiche.
  release(): void {
    this.tabs.releaseCover(this.view.webContents)
  }

  // La bulle est effacée : on masque sa vue, sauf si elle a été rouverte.
  hidden(openId: number): void {
    if (openId !== this.openId || this.isOpen) return
    if (this.pressed) this.isHideDue = true
    else this.view.setVisible(false)
  }

  // Geste reçu à côté de la bulle, sur son ombre : il va à ce qu'il y a
  // dessous. Un appui ferme aussi la bulle ; sur le bouton Apps, il fait ce
  // que ferait le bouton.
  passMouse(mouse: AppsBubbleMouse): void {
    const { x, y } = this.view.getBounds()
    const point = { x: x + mouse.x, y: y + mouse.y }
    if (mouse.type === 'wheel') {
      this.passTo(this.viewUnder(point), mouse, point)
      return
    }
    if (mouse.type === 'down') {
      if (mouse.button !== 'right' && contains(this.button(), point)) {
        this.toggle()
        return
      }
      this.close()
      this.pressed = this.viewUnder(point)
      this.pressed?.webContents.focus()
    }
    this.passTo(this.pressed, mouse, point)
    if (mouse.type !== 'up') return
    this.pressed = null
    if (this.isHideDue) this.view.setVisible(false)
    this.isHideDue = false
  }

  private passTo(view: WebContentsView | null, mouse: AppsBubbleMouse, point: Point): void {
    if (!view || view.webContents.isDestroyed()) return
    const bounds = view.getBounds()
    const { button, clickCount, modifiers } = mouse
    const at = { x: Math.round(point.x - bounds.x), y: Math.round(point.y - bounds.y) }
    if (mouse.type === 'wheel') {
      // Electron compte le défilement dans l'autre sens que le DOM.
      view.webContents.sendInputEvent({
        type: 'mouseWheel',
        ...at,
        deltaX: -mouse.deltaX,
        deltaY: -mouse.deltaY,
        hasPreciseScrollingDeltas: true,
        canScroll: true,
        modifiers
      })
      return
    }
    const type = { down: 'mouseDown', move: 'mouseMove', up: 'mouseUp' } as const
    const held = `${button}buttondown` as const
    view.webContents.sendInputEvent({
      type: type[mouse.type],
      ...at,
      button,
      clickCount,
      modifiers: mouse.type === 'up' ? modifiers : [...modifiers, held]
    })
  }

  // Vue la plus haute sous ce point de la fenêtre, celle de la bulle exceptée.
  private viewUnder(point: Point): WebContentsView | null {
    const views = this.window.contentView.children.filter(
      (child): child is WebContentsView => child instanceof WebContentsView && child !== this.view
    )
    return views.findLast((view) => view.getVisible() && contains(view.getBounds(), point)) ?? null
  }

  // Un appui ailleurs ou Échap ferme la bulle, où que soit le clavier. L'appui
  // n'est pas retenu : il fait ce qu'il doit faire. Celui sur le bouton Apps
  // est laissé au bouton, dont le clic la ferme.
  private watch(): void {
    const { children } = this.window.contentView
    const views = children.filter((child) => child instanceof WebContentsView)
    for (const webContents of [this.window.webContents, ...views.map((view) => view.webContents)]) {
      if (this.watched.has(webContents) || webContents.isDestroyed()) continue
      const onMouse = (_event: Electron.Event, mouse: Electron.MouseInputEvent): void => {
        if (mouse.type !== 'mouseDown' || webContents === this.view.webContents) return
        if (webContents === this.bar.webContents) {
          const { x, y } = this.bar.bounds
          if (contains(this.button(), { x: x + mouse.x, y: y + mouse.y })) return
        }
        this.closeSoon()
      }
      const onInput = (event: Electron.Event, { type, key }: Electron.Input): void => {
        if (type !== 'keyDown' || key !== 'Escape') return
        event.preventDefault()
        this.closeSoon()
      }
      webContents.on('before-mouse-event', onMouse)
      webContents.on('before-input-event', onInput)
      this.watched.set(webContents, () => {
        if (webContents.isDestroyed()) return
        webContents.off('before-mouse-event', onMouse)
        webContents.off('before-input-event', onInput)
      })
    }
  }

  // Après l'événement en cours : le clavier est alors déjà là où l'on a cliqué.
  private closeSoon(): void {
    setImmediate(() => {
      if (!this.window.isDestroyed()) this.close()
    })
  }

  private button(): Bounds {
    return this.bar.getAppsButton() ?? UNKNOWN_BUTTON
  }

  private isPointerInZone(): boolean {
    if (this.window.isDestroyed()) return false
    const cursor = screen.getCursorScreenPoint()
    const { x, y } = this.window.getContentBounds()
    return isInAppsZone({ x: cursor.x - x, y: cursor.y - y }, this.button(), this.card)
  }

  private place(): ReturnType<typeof placeAppsBubble> {
    const [width = 0, height = 0] = this.window.getContentSize()
    return placeAppsBubble(this.button(), this.bar.position, { width, height }, APPS.length)
  }

  private layout(): void {
    if (this.window.isDestroyed()) return
    this.card = this.place().card
    this.view.setBounds(withShadow(this.card))
  }

  // Milieu du bouton, en coordonnées de la vue : la bulle en sort et y rentre.
  private origin(): Point {
    const center = centerOf(this.button())
    const { x, y } = this.view.getBounds()
    return { x: center.x - x, y: center.y - y }
  }

  private sendShow(): void {
    this.send({
      type: 'show',
      openId: this.openId,
      origin: this.origin(),
      isAbove: this.place().isAbove,
      isKeyboard: this.isKeyboard
    })
  }

  private send(request: AppsBubbleRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.view.webContents.send(IPC_CHANNELS.appsBubbleRequest, request)
    }
  }
}

const bubbles = new WeakMap<Electron.BrowserWindow, AppsBubble>()

// Bulle des applications d'une fenêtre, null si la fenêtre n'en a pas.
export function getAppsBubble(window: Electron.BrowserWindow): AppsBubble | null {
  return bubbles.get(window) ?? null
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerAppsBubble(): void {
  // Seule la bulle elle-même peut parler d'elle.
  const fromBubble = (event: Electron.IpcMainEvent): AppsBubble | null => {
    const window = windowFromEvent(event)
    const bubble = window ? getAppsBubble(window) : null
    return bubble && event.sender === bubble.webContents ? bubble : null
  }
  ipcMain.on(IPC_CHANNELS.appsBubbleRelease, (event) => {
    fromBubble(event)?.release()
  })
  ipcMain.on(IPC_CHANNELS.appsBubbleMouse, (event, mouse: unknown) => {
    if (isAppsBubbleMouse(mouse)) fromBubble(event)?.passMouse(mouse)
  })
  ipcMain.on(IPC_CHANNELS.appsBubbleHidden, (event, openId: unknown) => {
    if (Number.isSafeInteger(openId)) fromBubble(event)?.hidden(openId as number)
  })
}

// Crée la bulle des applications d'une fenêtre, masquée. À créer juste après
// la barre : elle passe au-dessus d'elle, sous la palette.
export function attachAppsBubble(window: BrowserWindow, tabs: TabManager, bar: Bar): AppsBubble {
  const bubble = new AppsBubble(window, tabs, bar)
  bubbles.set(window, bubble)
  return bubble
}
