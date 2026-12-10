// Plume navigateur par défaut (PLU-75) : ligne « Navigateur par défaut » de la
// section « Général » des paramètres, et commande « Définir Plume comme
// navigateur par défaut ». Les liens reçus des autres applications sont
// ouverts par src/main/index.ts (second-instance, process.argv, open-url).
//
// Windows 10 et 11 ne laissent aucune application se déclarer navigateur par
// défaut toute seule : l'installeur inscrit Plume parmi les navigateurs
// (build/installer.nsh), et le bouton ouvre la page de Plume dans les
// Paramètres de Windows, où l'on choisit Plume pour HTTP et HTTPS. Sous
// macOS, setAsDefaultProtocolClient fait poser la question par le système.
//
// Rien n'est demandé au démarrage : l'état n'est lu qu'à l'ouverture des
// paramètres, puis relu quand une fenêtre de Plume revient au premier plan
// (retour des Paramètres de Windows, réponse à la question de macOS).

import { app, BrowserWindow, ipcMain, shell } from 'electron'
import type { DefaultBrowserState } from '../shared/default-browser'
import { IPC_CHANNELS } from '../shared/ipc'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'

// Nom sous lequel l'installeur inscrit Plume (build/installer.nsh) : valeur de
// Software\RegisteredApplications, et nom d'application de la classe PlumeURL,
// que Windows donne pour le navigateur choisi.
const REGISTERED_NAME = 'Plume'
const WINDOWS_DEFAULT_APPS_URL = `ms-settings:defaultapps?registeredAppUser=${REGISTERED_NAME}`

let state: DefaultBrowserState = 'unavailable'

function readState(): DefaultBrowserState {
  // Hors version installée, Plume n'est inscrit nulle part : electron.exe
  // n'a pas à devenir le navigateur par défaut.
  if (!app.isPackaged) return 'unavailable'
  // Sous Windows, seul ce nom suit le vrai choix de l'utilisateur (clé
  // UserChoice) ; isDefaultProtocolClient lit une autre clé, que Windows
  // ignore pour http et https.
  if (process.platform === 'win32') {
    return app.getApplicationNameForProtocol('https://') === REGISTERED_NAME
      ? 'default'
      : 'notDefault'
  }
  return app.isDefaultProtocolClient('https') ? 'default' : 'notDefault'
}

// Relit l'état, et prévient les interfaces s'il a changé.
function refreshState(): void {
  const next = readState()
  if (next === state) return
  state = next
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.defaultBrowserStateChanged, state)
  }
}

export function getDefaultBrowserState(): DefaultBrowserState {
  refreshState()
  return state
}

// Bouton « Définir par défaut » : la page de Plume dans les Paramètres de
// Windows ; sous macOS, la question du système (« Utiliser Plume comme
// navigateur par défaut ? »).
export function makeDefaultBrowser(): void {
  if (!app.isPackaged) return
  if (process.platform === 'win32') {
    void shell.openExternal(WINDOWS_DEFAULT_APPS_URL)
    return
  }
  app.setAsDefaultProtocolClient('http')
  app.setAsDefaultProtocolClient('https')
  refreshState()
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function setupDefaultBrowser(): void {
  ipcMain.handle(IPC_CHANNELS.defaultBrowserGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return getDefaultBrowserState()
  })
  // Le choix se fait hors de Plume (Paramètres de Windows, question de
  // macOS) : on le relit au retour dans Plume. Lecture du registre, rapide.
  app.on('browser-window-focus', () => {
    if (app.isPackaged) refreshState()
  })
}
