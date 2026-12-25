// Panneaux de l'interface côté main : la page des paramètres (settings.html),
// la page historique (history.html), celle des favoris (bookmarks.html),
// celle des téléchargements (downloads.html), le petit panneau du bloqueur de publicités
// (adblock.html) et le menu des extensions (extensions.html), accrochés au
// coin de la page, et le contenu d'un dossier de la grille des favoris
// (folder.html), sous sa tuile quand la barre est horizontale, et le cercle de
// couleurs (color-wheel.html, PLU-118). Ce sont des pages de l'interface de
// Plume, pas des sites : comme la palette, chacune s'affiche dans sa propre
// WebContentsView, transparente, posée au-dessus des pages, et n'est jamais
// chargée dans un onglet. Les pages web n'ont donc aucun moyen d'atteindre
// leur API.
//
// Paramètres, historique, favoris et téléchargements sont des pages de Plume
// (PAGE_PANELS, PLU-128) : elles prennent la place de la page web, dans sa
// carte, et la suivent quand la barre bouge (Ctrl+S, autre bord). Leur vue
// passe sous la barre, qui reste visible et utilisable ; s'en servir pour
// aller ailleurs les ferme (uncoverPage). Les petits panneaux couvrent toute
// la fenêtre, au-dessus de la barre à laquelle ils s'accrochent.
//
// Les vues sont créées dès l'ouverture de la fenêtre puis simplement affichées
// ou masquées. Comme pour la palette, le main ouvre un panneau (Ctrl+,,
// Ctrl+H, Ctrl+Maj+O, Ctrl+J) et c'est lui qui se ferme (Échap, clic à côté) puis le prévient,
// une fois effacé. Un seul panneau est ouvert à la fois. Chacun sort de ce qui
// l'a ouvert et y retourne (PLU-84) : le bouton cliqué dans la barre, la
// tuile du dossier, ou, au clavier, le bord de la barre.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import {
  IPC_CHANNELS,
  type ColorWheelRequest,
  type FolderPanelRequest,
  type PanelRequest,
  type SettingsSection
} from '../shared/ipc'
import { centerOf, type Point } from '../shared/motion-origin'
import { getBar } from './bar'
import { getDayOpening } from './day-opening'
import { interfacePreferences, loadInterfacePage, type InterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { getPrivateSession } from './private-window'
import { getTabManager } from './tabs'

export type PanelName =
  | 'settings'
  | 'history'
  | 'bookmarks'
  | 'downloads'
  | 'adblock'
  | 'extensions'
  | 'folder'
  | 'colorWheel'

const PANEL_PAGES: Readonly<Record<PanelName, InterfacePage>> = {
  settings: 'settings.html',
  history: 'history.html',
  bookmarks: 'bookmarks.html',
  downloads: 'downloads.html',
  adblock: 'adblock.html',
  extensions: 'extensions.html',
  folder: 'folder.html',
  colorWheel: 'color-wheel.html'
}

// Pages de Plume, à la place de la page web.
const PAGE_PANELS: ReadonlySet<PanelName> = new Set<PanelName>([
  'settings',
  'history',
  'bookmarks',
  'downloads'
])

// Couleur de fond transparente (#RRGGBBAA) : seuls le voile et le panneau
// sont dessinés.
const TRANSPARENT = '#00000000'

interface PanelOptions {
  page: InterfacePage
  // Vue sous laquelle se place une page de Plume, null pour un petit
  // panneau, au-dessus de tout.
  ceiling: Electron.WebContents | null
  // Le panneau s'ouvre, commence à se fermer ou est effacé.
  onChange: () => void
}

class Panel {
  private readonly window: BrowserWindow
  private readonly view: WebContentsView
  private readonly ceiling: Electron.WebContents | null
  private readonly onChange: () => void
  private isReady = false
  private isPending = false
  // Numéro de la dernière ouverture (voir PanelRequest).
  private openId = 0
  private isOpen = false
  // Il s'envole : encore visible, mais déjà quitté.
  private isLeaving = false
  // Site et section demandés à l'ouverture, gardés si le panneau n'est pas
  // encore chargé.
  private pendingSite: string | null = null
  private pendingSection: SettingsSection | null = null
  private pendingFolder: FolderPanelRequest | null = null
  private pendingWheel: ColorWheelRequest | null = null
  private pendingOrigin: Point = { x: 0, y: 0 }

  constructor(window: BrowserWindow, { page, ceiling, onChange }: PanelOptions) {
    this.window = window
    this.ceiling = ceiling
    this.onChange = onChange
    // Même isolation que les autres interfaces : la page n'a accès qu'à l'API du preload.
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

    const tabs = ceiling ? getTabManager(window) : null
    if (tabs) {
      // Une page de Plume suit celle des pages web, image par image pendant
      // les animations de la barre ; plein écran, la souris au bord y fait
      // aussi ressortir la barre masquée.
      tabs.onPageBoundsChange((_bounds, isFinal) => {
        if (isFinal || this.view.getVisible()) this.layout()
      })
      tabs.watchPointer(this.view.webContents)
    } else {
      window.on('resize', () => {
        this.layout()
      })
    }
    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.view.webContents.close()
    })

    this.view.webContents.once('did-finish-load', () => {
      this.isReady = true
      if (this.isPending) {
        this.open(
          this.pendingSite,
          this.pendingSection,
          this.pendingFolder,
          this.pendingWheel,
          this.pendingOrigin
        )
      }
    })
    loadInterfacePage(this.view.webContents, page)
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  // Vrai si le panneau est ouvert, ou le sera dès qu'il sera chargé.
  get isShown(): boolean {
    return this.isOpen || this.isPending
  }

  // Vrai tant qu'il est ouvert et qu'on ne lui a pas demandé de se fermer.
  get isStaying(): boolean {
    return this.isShown && !this.isLeaving
  }

  // site : origine dont la page des paramètres montre les autorisations (ou
  // site dont le panneau du bloqueur montre le niveau) ; section : section
  // des paramètres à montrer ; folder : dossier de la grille à montrer ;
  // wheel : couleur à choisir sur le cercle ; origin : point d'où il sort, en
  // coordonnées de la fenêtre.
  open(
    site: string | null,
    section: SettingsSection | null,
    folder: FolderPanelRequest | null,
    wheel: ColorWheelRequest | null,
    origin: Point
  ): void {
    this.pendingSite = site
    this.pendingSection = section
    this.pendingFolder = folder
    this.pendingWheel = wheel
    this.pendingOrigin = origin
    this.isLeaving = false
    if (!this.isReady) {
      this.isPending = true
      this.onChange()
      return
    }
    this.isPending = false
    this.openId += 1
    this.isOpen = true
    // Un panneau demandé pendant l'accueil du matin le termine (PLU-123).
    getDayOpening(this.window)?.finish()
    this.raise()
    this.layout()
    this.view.setVisible(true)
    // Tant qu'il est ouvert, le panneau garde le clavier à la place de la page
    // web (changement d'onglet, fermeture de la palette…).
    getTabManager(this.window)?.setCover(this.view.webContents)
    this.view.webContents.focus()
    // Emplacement de la page, auquel s'accroche le panneau du bloqueur.
    const page = getTabManager(this.window)?.getPageArea() ?? { x: 0, y: 0, width: 0, height: 0 }
    // Le point d'origine est donné dans la fenêtre : on le ramène à la vue.
    const { x, y } = this.view.getBounds()
    this.send({
      type: 'open',
      openId: this.openId,
      site,
      section,
      page,
      folder,
      wheel,
      origin: { x: origin.x - x, y: origin.y - y }
    })
    this.onChange()
  }

  // Demande au panneau de se fermer ; il répond par close().
  requestClose(): void {
    this.isPending = false
    if (this.isOpen) {
      this.isLeaving = true
      this.send({ type: 'close' })
    }
    this.onChange()
  }

  // On va ailleurs depuis la barre ou au clavier : le panneau se ferme et
  // rend tout de suite le clavier, sans attendre la fin de sa sortie.
  leave(): void {
    getTabManager(this.window)?.releaseCover(this.view.webContents)
    this.requestClose()
  }

  // Le panneau s'est fermé : on le masque et le clavier revient à la page web,
  // sauf s'il est déjà ailleurs (la palette ou un autre panneau, ouverts entre-temps).
  close(openId: number): void {
    if (!this.isOpen || openId !== this.openId) return
    this.isOpen = false
    this.isLeaving = false
    const hadFocus = this.view.webContents.isFocused()
    this.view.setVisible(false)
    const tabs = getTabManager(this.window)
    tabs?.releaseCover(this.view.webContents)
    if (hadFocus) tabs?.focusActive()
    this.onChange()
  }

  // Un petit panneau passe au-dessus des pages et de la barre ; une page de
  // Plume, au-dessus des pages, de Plume Mail et de l'aperçu, sous la barre.
  // La palette, rouverte, repasse devant.
  private raise(): void {
    const { contentView } = this.window
    if (!this.ceiling) {
      contentView.addChildView(this.view)
      return
    }
    const { children } = contentView
    const top = children.findIndex(
      (child) => child instanceof WebContentsView && child.webContents === this.ceiling
    )
    // Déjà plus bas dans la liste, la vue la raccourcit en la quittant.
    const isBelow = children.indexOf(this.view) < top
    contentView.addChildView(this.view, isBelow ? top - 1 : top)
  }

  // Une page de Plume occupe la carte de la page web, coins compris. Un petit
  // panneau couvre toute la fenêtre : un clic à côté de lui le ferme.
  private layout(): void {
    const tabs = this.ceiling ? getTabManager(this.window) : null
    if (tabs) {
      this.view.setBorderRadius(tabs.pageRadius)
      this.view.setBounds(tabs.getPageArea())
      return
    }
    const [width = 0, height = 0] = this.window.getContentSize()
    this.view.setBounds({ x: 0, y: 0, width, height })
  }

  private send(request: PanelRequest): void {
    this.view.webContents.send(IPC_CHANNELS.panelRequest, request)
  }
}

// Panneaux d'une fenêtre.
export class Panels {
  private readonly window: BrowserWindow
  private readonly panels: Readonly<Record<PanelName, Panel>>

  constructor(window: BrowserWindow, ceiling: Electron.WebContents) {
    this.window = window
    const create = (name: PanelName): Panel =>
      new Panel(window, {
        page: PANEL_PAGES[name],
        ceiling: PAGE_PANELS.has(name) ? ceiling : null,
        onChange: () => {
          getBar(window)?.setPageCovered(this.pagePanels.some((panel) => panel.isStaying))
        }
      })
    this.panels = {
      settings: create('settings'),
      history: create('history'),
      bookmarks: create('bookmarks'),
      downloads: create('downloads'),
      adblock: create('adblock'),
      extensions: create('extensions'),
      folder: create('folder'),
      colorWheel: create('colorWheel')
    }
  }

  private get pagePanels(): Panel[] {
    return [...PAGE_PANELS].map((name) => this.panels[name])
  }

  get webContents(): Electron.WebContents[] {
    return Object.values(this.panels).map((panel) => panel.webContents)
  }

  // Ctrl+,, Ctrl+H, Ctrl+Maj+O ou Ctrl+J : ouvre le panneau, ou le ferme s'il est ouvert.
  toggle(name: PanelName): void {
    const panel = this.panels[name]
    if (panel.isShown) panel.requestClose()
    else this.open(name)
  }

  // Ouvre le panneau (sans effet s'il l'est déjà et le reste, sauf pour y montrer un
  // site ou une section). Un autre panneau ouvert se ferme. site : origine
  // dont la page des paramètres montre les autorisations (« Autorisations de
  // ce site »), ou site du panneau du bloqueur ; section : section des
  // paramètres à montrer (« Mots de passe », « Confidentialité ») ; folder :
  // dossier de la grille à montrer (panneau du dossier) ; wheel : couleur à
  // choisir (cercle de couleurs).
  open(
    name: PanelName,
    site: string | null = null,
    section: SettingsSection | null = null,
    folder: FolderPanelRequest | null = null,
    wheel: ColorWheelRequest | null = null
  ): void {
    const panel = this.panels[name]
    if (panel.isStaying && !site && !section && !folder && !wheel) return
    for (const other of Object.values(this.panels)) {
      if (other !== panel) other.requestClose()
    }
    // Le dossier sort de sa tuile ; les autres panneaux, du bouton cliqué
    // ou du bord de la barre.
    const origin = getBar(this.window)?.takeOrigin() ?? { x: 0, y: 0 }
    panel.open(site, section, folder, wheel, folder ? centerOf(folder.anchor) : origin)
  }

  // Vrai si une page interne de Plume (paramètres, historique, favoris,
  // téléchargements) couvre la page web ; les petits panneaux n'en sont pas.
  get coversPage(): boolean {
    return this.pagePanels.some((panel) => panel.isShown)
  }

  // On va ailleurs (clic dans la barre, autre onglet, autre espace) : la page
  // de Plume ouverte se ferme, et le clavier va tout de suite à la page de
  // l'onglet. Sans effet si aucune n'est ouverte, ou si elle part déjà.
  uncoverPage(): void {
    const staying = this.pagePanels.filter((panel) => panel.isStaying)
    if (staying.length === 0) return
    for (const panel of staying) panel.leave()
    getTabManager(this.window)?.focusActive()
  }

  // Vrai pour la page des paramètres de la fenêtre.
  isSettings(webContents: Electron.WebContents): boolean {
    return this.panels.settings.webContents === webContents
  }

  // Ferme tous les panneaux (la palette s'ouvre : elle mène ailleurs).
  requestClose(): void {
    for (const panel of Object.values(this.panels)) panel.requestClose()
  }

  // Panneau affiché par une interface, null si ce n'en est pas un.
  fromWebContents(webContents: Electron.WebContents): Panel | null {
    return Object.values(this.panels).find((panel) => panel.webContents === webContents) ?? null
  }
}

const windowPanels = new WeakMap<Electron.BrowserWindow, Panels>()

// Panneaux d'une fenêtre, null si la fenêtre n'en a pas.
export function getPanels(window: Electron.BrowserWindow): Panels | null {
  return windowPanels.get(window) ?? null
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerPanels(): void {
  ipcMain.on(IPC_CHANNELS.panelClose, (event, openId: unknown) => {
    const window = windowFromEvent(event)
    // Seul un panneau peut dire qu'il s'est fermé, et seulement lui-même.
    const panel = window ? getPanels(window)?.fromWebContents(event.sender) : null
    if (panel && Number.isSafeInteger(openId)) panel.close(openId as number)
  })
  // Seule la barre dit qu'on y a cliqué pour aller ailleurs.
  ipcMain.on(IPC_CHANNELS.frameUncover, (event) => {
    const window = windowFromEvent(event)
    if (window && event.sender === getBar(window)?.webContents) getPanels(window)?.uncoverPage()
  })
}

// Crée les panneaux d'une fenêtre, masqués. ceiling : la vue sous laquelle
// s'ouvrent les pages de Plume (le voile de dépôt, lui-même sous la barre).
export function attachPanels(window: BrowserWindow, ceiling: Electron.WebContents): Panels {
  const panels = new Panels(window, ceiling)
  windowPanels.set(window, panels)
  return panels
}
