// Bulle du zoom (PLU-116), côté main : « 125 % », les boutons − et + et
// « Réinitialiser », posés en haut à droite de la page juste après un
// changement de zoom (raccourcis, Ctrl+molette, palette). Elle répond à une
// action : un site qui s'ouvre à son zoom mémorisé ne l'affiche pas.
//
// Elle flotte dans sa propre WebContentsView (zoom-bubble.html), petite et
// transparente, comme la barre de recherche (et sous elle quand elle est
// ouverte). La vue prend sa place dans la fenêtre dès l'ouverture, mais sa
// page ne se charge qu'au premier changement de zoom : jusque-là, elle ne
// coûte ni processus ni mémoire, et le démarrage ne l'attend pas.
//
// L'interface compte elle-même le temps d'affichage (la souris posée sur la
// bulle la retient), puis prévient le main, qui masque la vue. La bulle ne
// garde jamais le clavier : il retourne aussitôt à la page.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { IPC_CHANNELS, type ZoomBubbleRequest } from '../shared/ipc'
import {
  FIND_BAR_GAP,
  FIND_BAR_HEIGHT,
  previewCard,
  ZOOM_BUBBLE_GAP,
  ZOOM_BUBBLE_HEIGHT,
  ZOOM_BUBBLE_SHADOW_SIZE,
  ZOOM_BUBBLE_WIDTH,
  type Bounds
} from '../shared/layout'
import type { FindBar } from './find-bar'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import type { Preview } from './preview'
import { getPrivateSession } from './private-window'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seule la bulle est dessinée.
const TRANSPARENT = '#00000000'

export class ZoomBubble {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly findBar: FindBar
  private readonly preview: Preview
  private readonly view: WebContentsView
  // Chargement de la page de la bulle : au premier changement de zoom.
  private loading: 'none' | 'started' | 'done' = 'none'
  // Page dont la bulle montre le zoom, null quand elle est fermée.
  private shown: { page: Electron.WebContents; zoom: number } | null = null
  // Numéro du dernier affichage (voir ZoomBubbleRequest).
  private openId = 0

  constructor(window: BrowserWindow, tabs: TabManager, findBar: FindBar, preview: Preview) {
    this.window = window
    this.tabs = tabs
    this.findBar = findBar
    this.preview = preview
    // Même isolation que les autres interfaces : la bulle n'a accès qu'à
    // l'API du preload.
    this.view = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(getPrivateSession(window)),
        backgroundThrottling: false,
        // Chargée à la première utilisation, elle ne prend pas le clavier à la page.
        focusOnNavigation: false
      }
    })
    this.view.setBackgroundColor(TRANSPARENT)
    this.view.setVisible(false)
    window.contentView.addChildView(this.view)
    registerInterface(window, this.view.webContents)

    // Accrochée au coin de la page, même pendant les animations de la barre.
    tabs.onPageBoundsChange(() => {
      this.layout()
    })
    // Autre onglet, ou autre site avec son propre zoom : le pourcentage
    // affiché n'est plus celui de la page.
    tabs.onStateChange(() => {
      this.sync()
    })
    // Un clic sur la bulle lui donne le clavier : la page le reprend juste
    // après (pendant l'événement lui-même, Electron l'ignorerait).
    this.view.webContents.on('focus', () => {
      setImmediate(() => {
        if (!window.isDestroyed() && this.view.webContents.isFocused()) tabs.focusActive()
      })
    })
    this.view.webContents.once('did-finish-load', () => {
      this.loading = 'done'
      this.sendShow()
    })

    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.view.webContents.close()
    })
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  // Le zoom de la page vient d'être demandé : la bulle apparaît, ou suit le
  // nouveau pourcentage si elle est déjà là.
  show(page: Electron.WebContents, zoom: number): void {
    this.shown = { page, zoom }
    this.openId += 1
    this.layout()
    this.view.setVisible(true)
    if (this.loading === 'none') {
      this.loading = 'started'
      loadInterfacePage(this.view.webContents, 'zoom-bubble.html')
    }
    this.sendShow()
  }

  // La bulle est effacée : on masque sa vue, sauf si elle a été rappelée entre-temps.
  hidden(openId: number): void {
    if (openId !== this.openId) return
    this.shown = null
    this.view.setVisible(false)
  }

  // En haut à droite de la page zoomée (la carte, pour un aperçu), sous la
  // barre de recherche si elle est ouverte ; la vue s'étend à gauche et en
  // bas pour laisser la place à l'ombre de la bulle.
  layout(): void {
    if (!this.shown) return
    const page = this.pageBounds(this.shown.page)
    const isUnderFindBar = this.findBar.isOpenOn(this.shown.page)
    const top = isUnderFindBar ? FIND_BAR_GAP + FIND_BAR_HEIGHT : 0
    const width = Math.min(
      ZOOM_BUBBLE_SHADOW_SIZE + ZOOM_BUBBLE_WIDTH + ZOOM_BUBBLE_GAP,
      page.width
    )
    const height = Math.min(
      ZOOM_BUBBLE_GAP + ZOOM_BUBBLE_HEIGHT + ZOOM_BUBBLE_SHADOW_SIZE,
      Math.max(0, page.height - top)
    )
    this.view.setBounds({ x: page.x + page.width - width, y: page.y + top, width, height })
  }

  private pageBounds(page: Electron.WebContents): Bounds {
    const area = this.tabs.getPageArea()
    if (this.preview.isOpen) {
      const card = previewCard(area)
      return { ...card, x: area.x + card.x, y: area.y + card.y }
    }
    return this.tabs.getShownPageBounds(page) ?? area
  }

  // Ferme la bulle, sans animation, dès que son pourcentage n'est plus celui
  // de la page affichée.
  private sync(): void {
    if (!this.shown) return
    const { page, zoom } = this.shown
    const isCurrent =
      page === this.tabs.getShownPage() &&
      !page.isDestroyed() &&
      Math.round(page.getZoomFactor() * 100) === zoom
    if (isCurrent) return
    this.shown = null
    // Page de la bulle pas encore chargée : rien n'est dessiné.
    if (this.loading === 'done') this.send({ type: 'hide' })
    else this.view.setVisible(false)
  }

  private sendShow(): void {
    if (this.shown) this.send({ type: 'show', openId: this.openId, zoom: this.shown.zoom })
  }

  private send(request: ZoomBubbleRequest): void {
    if (this.loading === 'done' && !this.window.isDestroyed()) {
      this.view.webContents.send(IPC_CHANNELS.zoomBubbleRequest, request)
    }
  }
}

const zoomBubbles = new WeakMap<Electron.BrowserWindow, ZoomBubble>()

// Bulle du zoom d'une fenêtre, null si la fenêtre n'en a pas.
export function getZoomBubble(window: Electron.BrowserWindow): ZoomBubble | null {
  return zoomBubbles.get(window) ?? null
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerZoomBubble(): void {
  ipcMain.on(IPC_CHANNELS.zoomBubbleHidden, (event, openId: unknown) => {
    const window = windowFromEvent(event)
    const bubble = window ? getZoomBubble(window) : null
    // Seule la bulle elle-même peut dire qu'elle est effacée.
    if (bubble && event.sender === bubble.webContents && Number.isSafeInteger(openId)) {
      bubble.hidden(openId as number)
    }
  })
}

// Crée la bulle du zoom d'une fenêtre, masquée. À créer après l'aperçu, dont
// elle montre aussi le zoom, et avant la barre, qui passe au-dessus quand
// elle ressort par-dessus la page.
export function attachZoomBubble(
  window: BrowserWindow,
  tabs: TabManager,
  findBar: FindBar,
  preview: Preview
): ZoomBubble {
  const bubble = new ZoomBubble(window, tabs, findBar, preview)
  zoomBubbles.set(window, bubble)
  return bubble
}
