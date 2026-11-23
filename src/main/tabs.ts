// Gestionnaire d'onglets : chaque fenêtre garde la liste ordonnée de ses onglets
// et l'onglet actif. Chaque onglet a sa propre WebContentsView (sa page, son
// historique, son process) ; seule celle de l'onglet actif est visible, placée
// sous la barre du haut, à droite de la barre d'onglets. L'interface pilote les
// onglets et la navigation par IPC et reçoit l'état complet des onglets à chaque
// changement. Les raccourcis clavier des onglets sont gérés ici.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { APP_NAME } from '../shared/app'
import {
  IPC_CHANNELS,
  MAX_ADDRESS_LENGTH,
  type TabId,
  type TabState,
  type TabsState
} from '../shared/ipc'
import { CONTENT_INSET, CONTENT_RADIUS, SIDEBAR_WIDTH, TITLEBAR_HEIGHT } from '../shared/layout'
import { isWebUrl, resolveAddress } from './address'
import { windowFromEvent } from './ipc-guard'
import { isRepeatable, matchTabShortcut, type TabShortcut } from './shortcuts'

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

// Compteur global : un identifiant n'est jamais réutilisé, même entre fenêtres.
let nextTabId = 1

// Seules les icônes web ou intégrées à la page sont transmises à l'interface.
function isFaviconUrl(url: string): boolean {
  return isWebUrl(url) || url.startsWith('data:image/')
}

class TabManager {
  private readonly window: BrowserWindow
  private readonly tabs: Tab[] = []
  private activeTabId: TabId | null = null
  private isNotifyScheduled = false

  constructor(window: BrowserWindow) {
    this.window = window

    window.on('resize', () => {
      for (const tab of this.tabs) this.layout(tab.view)
    })

    // Raccourcis tapés pendant que l'interface a le focus (barre d'adresse…).
    this.watchShortcuts(window.webContents)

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

    // Le clavier va à la page ; pour un onglet vide, à l'interface (barre d'adresse).
    if (tab.hasPage) tab.view.webContents.focus()
    else this.window.webContents.focus()

    this.updateWindowTitle()
    this.scheduleNotify()
  }

  // Active l'onglet situé `offset` places plus loin (négatif : en arrière),
  // en repartant de l'autre bout de la liste après le dernier.
  private activateRelative(offset: number): void {
    const count = this.tabs.length
    if (count === 0) return
    const index = Math.max(
      0,
      this.tabs.findIndex((tab) => tab.id === this.activeTabId)
    )
    const next = this.tabs[(((index + offset) % count) + count) % count]
    if (next) this.activate(next.id)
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

  // Intercepte les raccourcis des onglets avant qu'ils n'atteignent la page ou
  // l'interface. L'action est lancée juste après l'événement : Ctrl+W ferme
  // ainsi la page dont il provient sans la détruire en plein traitement.
  private watchShortcuts(webContents: Electron.WebContents): void {
    webContents.on('before-input-event', (event, input) => {
      const shortcut = matchTabShortcut(input)
      if (!shortcut) return
      // Même ignorée, une répétition est bloquée : sinon le menu par défaut
      // d'Electron (invisible) la traiterait, et Ctrl+W fermerait la fenêtre.
      event.preventDefault()
      if (input.isAutoRepeat && !isRepeatable(shortcut)) return
      setImmediate(() => {
        if (!this.window.isDestroyed()) this.runShortcut(shortcut)
      })
    })
  }

  private runShortcut(shortcut: TabShortcut): void {
    switch (shortcut) {
      case 'new-tab':
        this.create({ url: null, activate: true, openerId: null })
        break
      case 'close-tab':
        if (this.activeTabId !== null) this.close(this.activeTabId)
        break
      case 'next-tab':
        this.activateRelative(1)
        break
      case 'previous-tab':
        this.activateRelative(-1)
        break
    }
  }

  // Suit les événements de la page qui modifient l'état de l'onglet.
  private watch(tab: Tab): void {
    const { webContents } = tab.view
    this.watchShortcuts(webContents)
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

  // Envoie l'état à l'interface. Une page déclenche souvent plusieurs événements
  // d'affilée (début de chargement, navigation, titre…) : on les regroupe en un
  // seul message, envoyé juste après.
  private scheduleNotify(): void {
    if (this.isNotifyScheduled) return
    this.isNotifyScheduled = true
    setImmediate(() => {
      this.isNotifyScheduled = false
      if (this.window.isDestroyed()) return
      this.window.webContents.send(IPC_CHANNELS.tabsStateChanged, this.getState())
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

function managerFromEvent(event: Parameters<typeof windowFromEvent>[0]): TabManager | null {
  const window = windowFromEvent(event)
  return window ? (managers.get(window) ?? null) : null
}

function isAddress(input: unknown): input is string {
  return typeof input === 'string' && input.length <= MAX_ADDRESS_LENGTH
}

// Un identifiant d'onglet valide est un entier positif ; le gestionnaire
// vérifie ensuite qu'il désigne bien un onglet de la fenêtre.
function isTabId(id: unknown): id is TabId {
  return Number.isSafeInteger(id) && (id as number) > 0
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerTabs(): void {
  ipcMain.on(IPC_CHANNELS.tabsCreate, (event, input: unknown) => {
    const manager = managerFromEvent(event)
    if (!manager || (input !== undefined && !isAddress(input))) return
    const url = input === undefined ? null : resolveAddress(input)
    manager.create({ url, activate: true, openerId: null })
  })

  ipcMain.on(IPC_CHANNELS.tabsClose, (event, id: unknown) => {
    if (isTabId(id)) managerFromEvent(event)?.close(id)
  })

  ipcMain.on(IPC_CHANNELS.tabsActivate, (event, id: unknown) => {
    if (isTabId(id)) managerFromEvent(event)?.activate(id)
  })

  ipcMain.handle(IPC_CHANNELS.tabsGetState, (event) => {
    const manager = managerFromEvent(event)
    if (!manager) throw new Error('Émetteur IPC non autorisé')
    return manager.getState()
  })

  // La navigation agit toujours sur l'onglet actif.
  const activeWebContents = (
    event: Parameters<typeof windowFromEvent>[0]
  ): Electron.WebContents | null =>
    managerFromEvent(event)?.getActiveTab()?.view.webContents ?? null

  ipcMain.on(IPC_CHANNELS.navigationGo, (event, input: unknown) => {
    if (isAddress(input)) managerFromEvent(event)?.go(input)
  })

  ipcMain.on(IPC_CHANNELS.navigationBack, (event) => {
    activeWebContents(event)?.navigationHistory.goBack()
  })

  ipcMain.on(IPC_CHANNELS.navigationForward, (event) => {
    activeWebContents(event)?.navigationHistory.goForward()
  })

  ipcMain.on(IPC_CHANNELS.navigationReload, (event) => {
    activeWebContents(event)?.reload()
  })

  ipcMain.on(IPC_CHANNELS.navigationStop, (event) => {
    activeWebContents(event)?.stop()
  })
}

// Prépare les onglets d'une fenêtre. Elle démarre sans onglet : la première
// adresse saisie en ouvre un.
export function attachTabs(window: BrowserWindow): void {
  managers.set(window, new TabManager(window))
}
