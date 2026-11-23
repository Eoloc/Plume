// Vue web de la fenêtre : une WebContentsView qui affiche les pages, placée sous
// la barre du haut. L'interface la pilote par IPC (barre d'adresse, précédent,
// suivant, recharger) et reçoit en retour l'état de navigation.
// Une seule page par fenêtre pour l'instant : les onglets viendront avec PLU-4.

import { app, ipcMain, session, WebContentsView, type BrowserWindow } from 'electron'
import { APP_NAME } from '../shared/app'
import { IPC_CHANNELS, MAX_ADDRESS_LENGTH, type NavigationState } from '../shared/ipc'
import { CONTENT_INSET, CONTENT_RADIUS, TITLEBAR_HEIGHT } from '../shared/layout'
import { isWebUrl, resolveAddress } from './address'
import { windowFromEvent } from './ipc-guard'

// Permissions accordées aux sites sans rien demander. Toutes les autres (caméra,
// micro, position, notifications…) sont refusées en attendant une vraie demande
// d'autorisation dans l'interface.
const ALLOWED_PERMISSIONS = new Set<string>(['fullscreen', 'clipboard-sanitized-write'])

const views = new WeakMap<Electron.BrowserWindow, WebContentsView>()

function getNavigationState(view: WebContentsView): NavigationState {
  const { webContents } = view
  return {
    url: webContents.getURL(),
    canGoBack: webContents.navigationHistory.canGoBack(),
    canGoForward: webContents.navigationHistory.canGoForward(),
    isLoading: webContents.isLoading()
  }
}

function viewFromEvent(event: Parameters<typeof windowFromEvent>[0]): WebContentsView | null {
  const window = windowFromEvent(event)
  return window ? (views.get(window) ?? null) : null
}

// Place la page sous la barre du haut, avec une marge sur les autres côtés.
function layout(window: BrowserWindow, view: WebContentsView): void {
  const [width = 0, height = 0] = window.getContentSize()
  view.setBounds({
    x: CONTENT_INSET,
    y: TITLEBAR_HEIGHT,
    width: Math.max(0, width - 2 * CONTENT_INSET),
    height: Math.max(0, height - TITLEBAR_HEIGHT - CONTENT_INSET)
  })
}

function load(view: WebContentsView, url: string): void {
  // Un échec (site injoignable, navigation annulée…) rejette la promesse ;
  // la page reste alors sur l'erreur, sans faire planter le main.
  view.webContents.loadURL(url).catch(() => undefined)
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupWebSession(): void {
  // Certains sites (connexion Google…) refusent les navigateurs qui s'annoncent
  // comme « Electron » : on retire ces mentions de l'identifiant du navigateur.
  app.userAgentFallback = app.userAgentFallback
    .split(' ')
    .filter((part) => !part.startsWith('Electron/') && !part.startsWith(`${app.getName()}/`))
    .join(' ')

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission))
  })
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerNavigation(): void {
  ipcMain.on(IPC_CHANNELS.navigationGo, (event, input: unknown) => {
    const view = viewFromEvent(event)
    if (!view || typeof input !== 'string' || input.length > MAX_ADDRESS_LENGTH) return
    const url = resolveAddress(input)
    if (!url) return
    view.setVisible(true)
    load(view, url)
    // Le clavier passe à la page, comme dans tout navigateur.
    view.webContents.focus()
  })

  ipcMain.on(IPC_CHANNELS.navigationBack, (event) => {
    viewFromEvent(event)?.webContents.navigationHistory.goBack()
  })

  ipcMain.on(IPC_CHANNELS.navigationForward, (event) => {
    viewFromEvent(event)?.webContents.navigationHistory.goForward()
  })

  ipcMain.on(IPC_CHANNELS.navigationReload, (event) => {
    viewFromEvent(event)?.webContents.reload()
  })

  ipcMain.on(IPC_CHANNELS.navigationStop, (event) => {
    viewFromEvent(event)?.webContents.stop()
  })

  ipcMain.handle(IPC_CHANNELS.navigationGetState, (event) => {
    const view = viewFromEvent(event)
    if (!view) throw new Error('Émetteur IPC non autorisé')
    return getNavigationState(view)
  })
}

// Crée la vue web d'une fenêtre et la garde à la bonne taille.
export function attachWebView(window: BrowserWindow): void {
  // Les pages web n'ont aucun accès à Node ni au preload de l'interface.
  const view = new WebContentsView({
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  view.setBorderRadius(CONTENT_RADIUS)
  // Masquée tant qu'aucune page n'est ouverte : l'interface montre son état vide.
  view.setVisible(false)
  window.contentView.addChildView(view)
  views.set(window, view)

  layout(window, view)
  window.on('resize', () => {
    layout(window, view)
  })

  const { webContents } = view
  const notify = (): void => {
    if (window.isDestroyed()) return
    window.webContents.send(IPC_CHANNELS.navigationStateChanged, getNavigationState(view))
  }
  webContents.on('did-start-loading', notify)
  webContents.on('did-stop-loading', notify)
  webContents.on('did-navigate', notify)
  webContents.on('did-navigate-in-page', notify)

  // Le titre de la page devient celui de la fenêtre (barre des tâches, Alt+Tab).
  webContents.on('page-title-updated', (_event, title) => {
    window.setTitle(`${title} — ${APP_NAME}`)
  })

  // Liens « nouvel onglet » et window.open : pas de nouvelle fenêtre, la page
  // s'ouvre à la place de la page courante en attendant les onglets.
  webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) load(view, url)
    return { action: 'deny' }
  })

  // La page n'est pas détruite avec la fenêtre : on la ferme explicitement.
  window.on('closed', () => {
    webContents.close()
  })
}
