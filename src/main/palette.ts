// Palette de commandes côté main. Elle s'affiche dans sa propre WebContentsView,
// transparente, posée au-dessus des pages et de l'interface de la fenêtre : un
// élément HTML de l'interface serait caché par les pages, qui sont des vues à part.
// La vue est créée et chargée dès l'ouverture de la fenêtre puis simplement
// affichée ou masquée : la palette apparaît sans délai.
//
// Le main ouvre la palette (Ctrl+K, Ctrl+L, Ctrl+T, listes de choix) ; elle
// descend de l'adresse de la barre (PLU-84). C'est elle qui se ferme (Échap,
// clic à côté, commande lancée) et qui le prévient : le clavier revient
// aussitôt à la page, puis la vue est masquée une fois sa sortie finie et son
// contenu effacé : à la prochaine ouverture, l'ancien contenu ne réapparaît
// pas, même une fraction de seconde.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import type { BookmarkId } from '../shared/bookmarks'
import { IPC_CHANNELS, type PaletteMode, type PaletteRequest } from '../shared/ipc'
import { getDayOpening } from './day-opening'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { getBar } from './bar'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { getPrivateSession } from './private-window'
import { getPanels } from './panels'
import { getTabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seuls le voile et le panneau de
// la palette sont dessinés, la page reste visible dessous.
const TRANSPARENT = '#00000000'

export class Palette {
  private readonly window: BrowserWindow
  private readonly view: WebContentsView
  private isReady = false
  // Ouverture demandée avant que la palette soit chargée (au démarrage).
  private pendingMode: PaletteMode | null = null
  private pendingBookmarkId: BookmarkId | null = null
  // Numéro de la dernière ouverture (voir PaletteRequest).
  private openId = 0
  // Contenu affiché ; null quand la palette est fermée.
  private mode: PaletteMode | null = null
  // Favori à modifier (bookmarkTitle, bookmarkUrl), null pour les autres contenus.
  private bookmarkId: BookmarkId | null = null

  constructor(window: BrowserWindow) {
    this.window = window
    // Même isolation que l'interface de la fenêtre : la palette n'a accès qu'à
    // l'API du preload. Elle reste active masquée, pour s'afficher sans attendre.
    this.view = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(getPrivateSession(window)),
        backgroundThrottling: false
      }
    })
    this.view.setBackgroundColor(TRANSPARENT)
    this.view.setVisible(false)
    this.layout()
    window.contentView.addChildView(this.view)
    registerInterface(window, this.view.webContents)

    window.on('resize', () => {
      this.layout()
    })
    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.view.webContents.close()
    })

    this.view.webContents.once('did-finish-load', () => {
      this.isReady = true
      if (this.pendingMode) this.open(this.pendingMode, this.pendingBookmarkId)
    })
    loadInterfacePage(this.view.webContents, 'palette.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  open(mode: PaletteMode, bookmarkId: BookmarkId | null = null): void {
    if (!this.isReady) {
      this.pendingMode = mode
      this.pendingBookmarkId = bookmarkId
      return
    }
    this.pendingMode = null
    this.openId += 1
    this.mode = mode
    this.bookmarkId = bookmarkId
    // La palette mène ailleurs (un onglet, une adresse…) : les panneaux
    // (paramètres, historique) se ferment pour laisser voir le résultat.
    getPanels(this.window)?.requestClose()
    // Par sécurité, on la remet au premier plan, au-dessus de toute autre vue.
    this.window.contentView.addChildView(this.view)
    this.view.setVisible(true)
    // Ouverte au démarrage, elle attend sous le ciel de l'accueil du matin, et
    // reçoit déjà les frappes (PLU-123).
    getDayOpening(this.window)?.raise()
    this.view.webContents.focus()
    const address = getBar(this.window)?.getAddress() ?? null
    this.send({ type: 'open', openId: this.openId, mode, bookmarkId, address })
  }

  // Raccourci de la palette : ferme la palette si elle affiche déjà ce contenu,
  // sinon l'ouvre (ou passe de Ctrl+K à Ctrl+L, d'une liste de choix à une autre…).
  toggle(mode: PaletteMode, bookmarkId: BookmarkId | null = null): void {
    if (this.mode === mode && this.bookmarkId === bookmarkId) this.requestClose()
    else this.open(mode, bookmarkId)
  }

  // Demande à la palette de se fermer ; elle répond par close().
  requestClose(): void {
    if (this.mode) this.send({ type: 'close' })
  }

  // La palette se ferme : le clavier revient tout de suite à la page (une
  // frappe pendant sa sortie n'est pas perdue) ; la vue reste affichée le
  // temps de la sortie.
  close(openId: number): void {
    if (this.mode === null || openId !== this.openId) return
    this.mode = null
    getTabManager(this.window)?.focusActive()
  }

  // Sortie finie : on masque la vue, sauf si la palette a été rouverte entre-temps.
  hidden(openId: number): void {
    if (this.mode === null && openId === this.openId) this.view.setVisible(false)
  }

  // Redonne le clavier à la palette si elle est ouverte : après un raccourci
  // (Ctrl+Tab…) qui l'aurait donné à une page, ou à l'affichage de la fenêtre.
  refocus(): void {
    if (this.mode || this.pendingMode) this.view.webContents.focus()
  }

  // La vue couvre toute la fenêtre : un clic à côté du panneau la ferme.
  private layout(): void {
    const [width = 0, height = 0] = this.window.getContentSize()
    this.view.setBounds({ x: 0, y: 0, width, height })
  }

  private send(request: PaletteRequest): void {
    this.view.webContents.send(IPC_CHANNELS.paletteRequest, request)
  }
}

const palettes = new WeakMap<Electron.BrowserWindow, Palette>()

// Palette d'une fenêtre, null si la fenêtre n'en a pas.
export function getPalette(window: Electron.BrowserWindow): Palette | null {
  return palettes.get(window) ?? null
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerPalette(): void {
  ipcMain.on(IPC_CHANNELS.paletteClose, (event, openId: unknown) => {
    const window = windowFromEvent(event)
    if (window && Number.isSafeInteger(openId)) getPalette(window)?.close(openId as number)
  })
  ipcMain.on(IPC_CHANNELS.paletteHidden, (event, openId: unknown) => {
    const window = windowFromEvent(event)
    if (window && Number.isSafeInteger(openId)) getPalette(window)?.hidden(openId as number)
  })
}

// Crée la palette d'une fenêtre, masquée.
export function attachPalette(window: BrowserWindow): Palette {
  const palette = new Palette(window)
  palettes.set(window, palette)
  return palette
}
