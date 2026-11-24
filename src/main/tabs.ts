// Gestionnaire d'onglets : chaque fenêtre garde la liste ordonnée de ses onglets
// et l'onglet actif. Chaque onglet a sa propre WebContentsView (sa page, son
// historique, son process) ; seule celle de l'onglet actif est visible, placée
// sous la barre du haut, à droite de la barre d'onglets. Les commandes du
// registre (src/main/commands.ts) pilotent les onglets et la navigation ;
// les interfaces (fenêtre et palette) reçoivent l'état complet des onglets à
// chaque changement.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { APP_NAME } from '../shared/app'
import { IPC_CHANNELS, type TabId, type TabState, type TabsState } from '../shared/ipc'
import { CONTENT_INSET, CONTENT_RADIUS, SIDEBAR_WIDTH, TITLEBAR_HEIGHT } from '../shared/layout'
import { isWebUrl, resolveAddress } from '../shared/address'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'

const NEW_TAB_TITLE = 'Nouvel onglet'

interface Tab {
  id: TabId
  view: WebContentsView
  // Vrai dès qu'une adresse a été demandée. Avant, la vue reste masquée et
  // l'interface montre son état vide.
  hasPage: boolean
  favicon: string | null
  // Onglet depuis lequel celui-ci a été ouvert par un lien : on y revient
  // quand on le ferme.
  openerId: TabId | null
}

interface CreateTabOptions {
  // Adresse à charger tout de suite ; null pour un onglet vide.
  url: string | null
  // Faux pour un onglet ouvert en arrière-plan (Ctrl+clic sur un lien).
  activate: boolean
  openerId: TabId | null
}

// Appelée pour la fenêtre puis pour chaque nouvelle page : de quoi y brancher
// les raccourcis clavier.
type WebContentsListener = (webContents: Electron.WebContents) => void

// Compteur global : un identifiant n'est jamais réutilisé, même entre fenêtres.
let nextTabId = 1

// Seules les icônes web ou intégrées à la page sont transmises à l'interface.
function isFaviconUrl(url: string): boolean {
  return isWebUrl(url) || url.startsWith('data:image/')
}

export class TabManager {
  private readonly window: BrowserWindow
  private readonly onWebContents: WebContentsListener
  private readonly tabs: Tab[] = []
  private activeTabId: TabId | null = null
  private isNotifyScheduled = false

  constructor(window: BrowserWindow, onWebContents: WebContentsListener) {
    this.window = window
    this.onWebContents = onWebContents

    window.on('resize', () => {
      for (const tab of this.tabs) this.layout(tab.view)
    })

    // Interface de la fenêtre (barre de titre, onglets…).
    onWebContents(window.webContents)

    // Les pages ne sont pas détruites avec la fenêtre : on les ferme explicitement.
    window.on('closed', () => {
      for (const tab of this.tabs) tab.view.webContents.close()
      this.tabs.length = 0
    })
  }

  getState(): TabsState {
    return { tabs: this.tabs.map(getTabState), activeTabId: this.activeTabId }
  }

  getActiveTab(): Tab | null {
    return this.tabs.find((tab) => tab.id === this.activeTabId) ?? null
  }

  // Page de l'onglet actif, sur laquelle agit la navigation.
  getActivePage(): Electron.WebContents | null {
    return this.getActiveTab()?.view.webContents ?? null
  }

  create({ url, activate, openerId }: CreateTabOptions): Tab {
    // Les pages web n'ont aucun accès à Node ni au preload de l'interface.
    const view = new WebContentsView({
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    view.setBorderRadius(CONTENT_RADIUS)
    view.setVisible(false)
    this.layout(view)
    this.window.contentView.addChildView(view)

    const tab: Tab = { id: nextTabId++, view, hasPage: false, favicon: null, openerId }
    // Un onglet ouvert par un lien se place juste après celui qui l'a ouvert,
    // les autres à la fin.
    const openerIndex = this.tabs.findIndex((other) => other.id === openerId)
    if (openerIndex === -1) this.tabs.push(tab)
    else this.tabs.splice(openerIndex + 1, 0, tab)

    this.watch(tab)
    if (url) this.load(tab, url)
    if (activate) this.activate(tab.id)
    else this.scheduleNotify()
    return tab
  }

  close(id: TabId): void {
    const index = this.tabs.findIndex((tab) => tab.id === id)
    const tab = this.tabs[index]
    if (!tab) return

    if (tab.id === this.activeTabId) {
      // On revient à l'onglet d'origine s'il existe encore, sinon à l'onglet
      // qui prend la place de celui qu'on ferme, sinon au précédent.
      const next =
        this.tabs.find((other) => other.id === tab.openerId) ??
        this.tabs[index + 1] ??
        this.tabs[index - 1]
      this.activeTabId = null
      if (next) this.activate(next.id)
    }

    this.tabs.splice(index, 1)
    this.window.contentView.removeChildView(tab.view)
    tab.view.webContents.close()
    this.updateWindowTitle()
    this.scheduleNotify()
  }

  activate(id: TabId): void {
    const tab = this.tabs.find((other) => other.id === id)
    if (!tab) return
    const previous = this.getActiveTab()
    this.activeTabId = tab.id

    // La nouvelle page est affichée avant de masquer l'ancienne : aucune image
    // intermédiaire vide entre les deux.
    tab.view.setVisible(tab.hasPage)
    if (previous && previous !== tab) previous.view.setVisible(false)

    this.focusActive()
    this.updateWindowTitle()
    this.scheduleNotify()
  }

  // Donne le clavier à la page de l'onglet actif ; pour un onglet vide ou sans
  // onglet, à l'interface de la fenêtre.
  focusActive(): void {
    const tab = this.getActiveTab()
    if (tab?.hasPage) tab.view.webContents.focus()
    else this.window.webContents.focus()
  }

  // Active l'onglet situé `offset` places plus loin (négatif : en arrière),
  // en repartant de l'autre bout de la liste après le dernier.
  activateRelative(offset: number): void {
    const count = this.tabs.length
    if (count === 0) return
    const index = Math.max(
      0,
      this.tabs.findIndex((tab) => tab.id === this.activeTabId)
    )
    const next = this.tabs[(((index + offset) % count) + count) % count]
    if (next) this.activate(next.id)
  }

  // Déplace un onglet à la position `index` de la liste (0 : en haut), par
  // exemple après un glisser-déposer. Une position au-delà de la fin place
  // l'onglet en dernier. L'onglet actif ne change pas.
  move(id: TabId, index: number): void {
    const from = this.tabs.findIndex((tab) => tab.id === id)
    const tab = this.tabs[from]
    if (!tab) return
    this.tabs.splice(from, 1)
    this.tabs.splice(Math.min(index, this.tabs.length), 0, tab)
    // Même si l'ordre n'a pas changé, l'interface reçoit l'état : c'est à sa
    // réception qu'elle range l'onglet déposé.
    this.scheduleNotify()
  }

  // Ouvre le texte saisi dans l'onglet actif, ou dans un nouvel onglet s'il n'y en a pas.
  go(input: string): void {
    const url = resolveAddress(input)
    if (!url) return
    const tab = this.getActiveTab()
    if (tab) this.load(tab, url)
    else this.create({ url, activate: true, openerId: null })
    // Le clavier passe à la page, comme dans tout navigateur.
    this.getActiveTab()?.view.webContents.focus()
  }

  private load(tab: Tab, url: string): void {
    tab.hasPage = true
    if (tab.id === this.activeTabId) tab.view.setVisible(true)
    // Un échec (site injoignable, navigation annulée…) rejette la promesse ;
    // la page reste alors sur l'erreur, sans faire planter le main.
    tab.view.webContents.loadURL(url).catch(() => undefined)
  }

  // Place la page sous la barre du haut et à droite de la barre d'onglets,
  // avec une marge à droite et en bas.
  private layout(view: WebContentsView): void {
    const [width = 0, height = 0] = this.window.getContentSize()
    view.setBounds({
      x: SIDEBAR_WIDTH,
      y: TITLEBAR_HEIGHT,
      width: Math.max(0, width - SIDEBAR_WIDTH - CONTENT_INSET),
      height: Math.max(0, height - TITLEBAR_HEIGHT - CONTENT_INSET)
    })
  }

  // Suit les événements de la page qui modifient l'état de l'onglet.
  private watch(tab: Tab): void {
    const { webContents } = tab.view
    this.onWebContents(webContents)
    const onChange = (): void => {
      if (tab.id === this.activeTabId) this.updateWindowTitle()
      this.scheduleNotify()
    }
    webContents.on('did-start-loading', onChange)
    webContents.on('did-stop-loading', onChange)
    webContents.on('did-navigate-in-page', onChange)
    webContents.on('page-title-updated', onChange)

    // Nouvelle page : l'ancienne icône disparaît en attendant celle du nouveau site.
    webContents.on('did-navigate', () => {
      tab.favicon = null
      onChange()
    })
    webContents.on('page-favicon-updated', (_event, favicons) => {
      tab.favicon = favicons.find(isFaviconUrl) ?? null
      onChange()
    })

    // Liens « nouvel onglet » et window.open : pas de nouvelle fenêtre, un
    // nouvel onglet à la place, en arrière-plan pour un Ctrl+clic.
    webContents.setWindowOpenHandler(({ url, disposition }) => {
      if (isWebUrl(url)) {
        this.create({ url, activate: disposition !== 'background-tab', openerId: tab.id })
      }
      return { action: 'deny' }
    })
  }

  // Le titre de l'onglet actif devient celui de la fenêtre (barre des tâches, Alt+Tab).
  private updateWindowTitle(): void {
    if (this.window.isDestroyed()) return
    const tab = this.getActiveTab()
    this.window.setTitle(tab?.hasPage ? `${getTabState(tab).title} — ${APP_NAME}` : APP_NAME)
  }

  // Envoie l'état aux interfaces. Une page déclenche souvent plusieurs événements
  // d'affilée (début de chargement, navigation, titre…) : on les regroupe en un
  // seul message, envoyé juste après.
  private scheduleNotify(): void {
    if (this.isNotifyScheduled) return
    this.isNotifyScheduled = true
    setImmediate(() => {
      this.isNotifyScheduled = false
      if (this.window.isDestroyed()) return
      sendToInterfaces(this.window, IPC_CHANNELS.tabsStateChanged, this.getState())
    })
  }
}

function getTabState(tab: Tab): TabState {
  const { webContents } = tab.view
  return {
    id: tab.id,
    // getTitle() renvoie l'adresse quand la page n'a pas (encore) de titre.
    title: webContents.getTitle() || NEW_TAB_TITLE,
    url: webContents.getURL(),
    favicon: tab.favicon,
    isLoading: webContents.isLoading(),
    canGoBack: webContents.navigationHistory.canGoBack(),
    canGoForward: webContents.navigationHistory.canGoForward()
  }
}

const managers = new WeakMap<Electron.BrowserWindow, TabManager>()

// Gestionnaire d'onglets d'une fenêtre, null si la fenêtre n'en a pas.
export function getTabManager(window: Electron.BrowserWindow): TabManager | null {
  return managers.get(window) ?? null
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerTabs(): void {
  ipcMain.handle(IPC_CHANNELS.tabsGetState, (event) => {
    const window = windowFromEvent(event)
    const manager = window ? getTabManager(window) : null
    if (!manager) throw new Error('Émetteur IPC non autorisé')
    return manager.getState()
  })
}

// Prépare les onglets d'une fenêtre. Elle démarre sans onglet : la première
// adresse saisie en ouvre un. onWebContents est appelée pour l'interface de la
// fenêtre puis pour chaque page ouverte.
export function attachTabs(window: BrowserWindow, onWebContents: WebContentsListener): void {
  managers.set(window, new TabManager(window, onWebContents))
}
