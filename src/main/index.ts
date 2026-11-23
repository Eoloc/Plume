import { join } from 'node:path'
import { app, BrowserWindow, nativeTheme } from 'electron'
import { APP_NAME } from '../shared/app'
import { attachWebView, registerNavigation, setupWebSession } from './web-view'
import { registerWindowControls, watchWindowState } from './window-controls'

// Couleurs de fond affichées avant le premier rendu du renderer : elles évitent
// le flash blanc au démarrage. Doivent rester alignées avec --color-bg (tokens.css).
const BACKGROUND_COLOR = { dark: '#16161a', light: '#f7f7f8' }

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

  watchWindowState(window)
  attachWebView(window)

  // On n'affiche la fenêtre qu'une fois le contenu prêt : pas d'écran blanc.
  window.once('ready-to-show', () => {
    window.show()
  })

  // En dev, electron-vite sert le renderer avec rechargement à chaud ;
  // en production, on charge le fichier HTML compilé.
  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServerUrl) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

void app.whenReady().then(() => {
  setupWebSession()
  registerWindowControls()
  registerNavigation()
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
