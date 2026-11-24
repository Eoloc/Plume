import { join } from 'node:path'
import { app, BrowserWindow, nativeTheme } from 'electron'
import { APP_NAME } from '../shared/app'
import { registerCommands, watchShortcuts } from './commands'
import { loadInterfacePage } from './interface-page'
import { registerInterface } from './ipc-guard'
import { attachPalette, registerPalette } from './palette'
import { loadSession, watchSession } from './session-store'
import { attachTabs, registerTabs } from './tabs'
import { setupWebSession } from './web-session'
import { registerWindowControls, watchWindowState } from './window-controls'

// Couleurs de fond affichées avant le premier rendu du renderer : elles évitent
// le flash blanc au démarrage. Doivent rester alignées avec --color-bg (tokens.css).
const BACKGROUND_COLOR = { dark: '#16161a', light: '#f7f7f8' }

// Hors version installée, F12 ouvre les outils de développement de l'interface
// (ou de la palette, si elle est ouverte) dans une fenêtre séparée : la console
// permet d'essayer l'API window.plume.
// Ce n'est pas une fonctionnalité de Plume, juste une aide au développement.
function watchDevToolsKey(webContents: Electron.WebContents): void {
  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F12') return
    event.preventDefault()
    if (webContents.isDevToolsOpened()) webContents.closeDevTools()
    else webContents.openDevTools({ mode: 'detach' })
  })
}

function createWindow(): void {
  const window = new BrowserWindow({
    title: APP_NAME,
    width: 1200,
    height: 800,
    minWidth: 480,
    minHeight: 320,
    backgroundColor: nativeTheme.shouldUseDarkColors
      ? BACKGROUND_COLOR.dark
      : BACKGROUND_COLOR.light,
    show: false,
    // Fenêtre sans bordure système : la barre de titre et ses boutons sont
    // dessinés par l'interface. Windows garde le redimensionnement par les bords
    // et l'ancrage (glisser vers un bord de l'écran, Win+flèches, Win+Z).
    frame: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  registerInterface(window, window.webContents)
  watchWindowState(window)
  // Les raccourcis du registre de commandes marchent dans l'interface et la
  // palette comme dans les pages.
  const tabs = attachTabs(window, (webContents) => {
    watchShortcuts(window, webContents)
  })
  const palette = attachPalette(window)
  watchShortcuts(window, palette.webContents)

  // On rouvre les onglets de la dernière session, puis on enregistre chaque changement.
  const session = loadSession()
  if (session) tabs.restore(session)
  watchSession(window, tabs)
  // Sans onglet à rouvrir (ou si l'onglet actif est vide), la palette attend
  // la première adresse.
  if (!tabs.getActiveTab()?.hasPage) palette.open('search')

  // On n'affiche la fenêtre qu'une fois le contenu prêt : pas d'écran blanc.
  window.once('ready-to-show', () => {
    window.show()
    // Le clavier va à la page de l'onglet actif, ou à la palette si elle est ouverte.
    tabs.focusActive()
    palette.refocus()
  })

  if (!app.isPackaged) {
    watchDevToolsKey(window.webContents)
    watchDevToolsKey(palette.webContents)
  }

  loadInterfacePage(window.webContents, 'index.html')
}

void app.whenReady().then(() => {
  setupWebSession()
  registerWindowControls()
  registerTabs()
  registerPalette()
  registerCommands()
  createWindow()

  // Comportement macOS (sans effet sous Windows) : recréer une fenêtre au clic sur l'icône du dock.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Sous Windows, fermer la dernière fenêtre quitte l'application.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
