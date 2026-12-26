// Glisser un onglet de la barre sur la page affichée, comme dans Arc : la
// moitié gauche ou droite de la page (en vue partagée, la page survolée) se
// recouvre d'un voile translucide qui montre la place que prendra l'onglet ;
// le lâcher forme la vue partagée (commande split.merge).
//
// Chaque page est une WebContentsView posée au-dessus du cadre de la fenêtre
// et à côté de la barre : ni l'un ni l'autre ne peut dessiner sur elle. Le
// voile de dépôt (page-drop.html) est donc une interface à part, transparente,
// posée sur la zone des pages, comme le voile de l'aperçu d'un lien
// (src/main/preview.ts). Il est créé et chargé dès l'ouverture de la fenêtre,
// puis simplement affiché ou masqué.
//
// Pendant le glissement, la barre garde la souris, même au-dessus des pages
// (capture du pointeur, src/renderer/tab-drag.ts) : c'est elle qui suit la
// souris et dit au main quelle zone elle survole. Le main place l'indicateur
// et la copie de l'onglet sur le voile.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import {
  IPC_CHANNELS,
  type PageDropHover,
  type PageDropRequest,
  type PageDropZone,
  type TabId
} from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import type { Point } from '../shared/motion-origin'
import { getBar } from './bar'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { getPrivateSession } from './private-window'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seuls l'indicateur et la copie
// de l'onglet sont dessinés.
const TRANSPARENT = '#00000000'

// Onglet glissé : ses zones de dépôt, en coordonnées de la fenêtre, et ce
// que la copie qui suit la souris en montre.
interface Drag {
  zones: PageDropZone[]
  tab: { title: string; favicon: string | null }
}

export class PageDrop {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly view: WebContentsView
  private isReady = false
  private drag: Drag | null = null
  private isShown = false
  // Numéro du dernier affichage (voir PageDropRequest).
  private showId = 0

  constructor(window: BrowserWindow, tabs: TabManager) {
    this.window = window
    this.tabs = tabs
    // Même isolation que les autres interfaces : le voile n'a accès qu'à
    // l'API du preload. Il reste actif masqué, pour s'afficher sans attendre.
    this.view = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(getPrivateSession(window)),
        backgroundThrottling: false
      }
    })
    this.view.setBackgroundColor(TRANSPARENT)
    this.view.setVisible(false)
    window.contentView.addChildView(this.view)
    registerInterface(window, this.view.webContents)

    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.view.webContents.close()
    })

    this.view.webContents.once('did-finish-load', () => {
      this.isReady = true
    })
    loadInterfacePage(this.view.webContents, 'page-drop.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  // Un onglet commence à être glissé depuis la barre : zones de la page où
  // le lâcher, en coordonnées de la barre (placée à `bar` dans la fenêtre).
  // Le voile n'étant pas encore chargé (au démarrage), aucune.
  startDrag(id: TabId, bar: Bounds): PageDropZone[] {
    const tab = this.tabs.getTabState(id)
    const zones = this.isReady && tab ? this.tabs.getDropZones(id) : []
    this.drag = tab ? { zones, tab: { title: tab.title, favicon: tab.favicon } } : null
    return zones.map(({ bounds, target, side }) => ({
      bounds: { ...bounds, x: bounds.x - bar.x, y: bounds.y - bar.y },
      target,
      side
    }))
  }

  // La souris survole une zone (hover, en coordonnées de la barre), ou n'en
  // survole plus aucune (null) : le voile montre la place que prendrait
  // l'onglet, ou s'efface.
  hover(hover: PageDropHover | null, bar: Bounds): void {
    const zone = hover && this.drag?.zones[hover.zone]
    if (!hover || !zone || !this.drag) {
      this.hide()
      return
    }
    this.show(zone.bounds, { x: bar.x + hover.x, y: bar.y + hover.y }, this.drag.tab)
  }

  // La note rapide, tenue près d'un bord de la page (PLU-134) : la place
  // qu'elle prendrait, en coordonnées de la fenêtre ; null l'efface.
  hintNote(place: Bounds | null): void {
    if (place) this.show(place, { x: 0, y: 0 }, null)
    else this.hide()
  }

  private show(place: Bounds, pointer: Point, tab: Drag['tab'] | null): void {
    // Le voile couvre la zone des pages ; ce qu'il dessine s'y place.
    const area = this.tabs.getPageArea()
    if (!this.isShown) {
      this.isShown = true
      this.showId += 1
      this.view.setBounds(area)
      this.view.setVisible(true)
    }
    this.send({
      type: 'show',
      showId: this.showId,
      indicator: { ...place, x: place.x - area.x, y: place.y - area.y },
      pointer: { x: pointer.x - area.x, y: pointer.y - area.y },
      tab
    })
  }

  // Le voile est effacé : on masque sa vue, sauf s'il a été réaffiché entre-temps.
  hidden(showId: number): void {
    if (!this.isShown && showId === this.showId) this.view.setVisible(false)
  }

  // L'indicateur s'efface en fondu ; le voile préviendra quand c'est fait.
  private hide(): void {
    if (!this.isShown) return
    this.isShown = false
    this.send({ type: 'hide' })
  }

  private send(request: PageDropRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.view.webContents.send(IPC_CHANNELS.pageDropRequest, request)
    }
  }
}

const pageDrops = new WeakMap<Electron.BrowserWindow, PageDrop>()

export function getPageDrop(window: Electron.BrowserWindow): PageDrop | null {
  return pageDrops.get(window) ?? null
}

function isTabId(arg: unknown): arg is TabId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

function isCoordinate(arg: unknown): arg is number {
  return typeof arg === 'number' && Number.isFinite(arg)
}

function isHover(arg: unknown): arg is PageDropHover | null {
  if (arg === null) return true
  if (typeof arg !== 'object') return false
  const { zone, x, y } = arg as Record<string, unknown>
  return Number.isSafeInteger(zone) && isCoordinate(x) && isCoordinate(y)
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerPageDrop(): void {
  // Seule la barre glisse des onglets : elle seule peut demander les zones
  // et signaler celle qu'elle survole.
  const fromBar = (
    event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent
  ): { pageDrop: PageDrop; bar: Bounds } | null => {
    const window = windowFromEvent(event)
    const bar = window ? getBar(window) : null
    const pageDrop = window ? pageDrops.get(window) : undefined
    return bar && pageDrop && event.sender === bar.webContents
      ? { pageDrop, bar: bar.bounds }
      : null
  }
  ipcMain.handle(IPC_CHANNELS.pageDropZones, (event, id: unknown) => {
    const sender = fromBar(event)
    if (!sender) throw new Error('Émetteur IPC non autorisé')
    return isTabId(id) ? sender.pageDrop.startDrag(id, sender.bar) : []
  })
  ipcMain.on(IPC_CHANNELS.pageDropHover, (event, hover: unknown) => {
    const sender = fromBar(event)
    if (sender && isHover(hover)) sender.pageDrop.hover(hover, sender.bar)
  })
  // Seul le voile lui-même peut dire qu'il est effacé.
  ipcMain.on(IPC_CHANNELS.pageDropHidden, (event, showId: unknown) => {
    const window = windowFromEvent(event)
    const pageDrop = window ? pageDrops.get(window) : undefined
    if (pageDrop && event.sender === pageDrop.webContents && Number.isSafeInteger(showId)) {
      pageDrop.hidden(showId as number)
    }
  })
}

// Crée le voile de dépôt d'une fenêtre, masqué. À créer avant la barre :
// celle-ci passe au-dessus quand elle ressort par-dessus la page.
export function attachPageDrop(window: BrowserWindow, tabs: TabManager): PageDrop {
  const pageDrop = new PageDrop(window, tabs)
  pageDrops.set(window, pageDrop)
  return pageDrop
}
