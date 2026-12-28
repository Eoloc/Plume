// Chargement des pages de l'interface (src/renderer) : la fenêtre, la barre,
// la palette, la recherche dans la page, la bulle du zoom, celle des applications, la note rapide et son coin de papier, les demandes d'autorisation, la
// liste des comptes sous un champ de connexion, le voile de l'aperçu d'un
// lien, la vignette d'un onglet glissé hors de Plume, le ciel de l'accueil du matin, les pages d'erreur posées sur une page et les panneaux (paramètres, historique, favoris, téléchargements,
// bloqueur de publicités, menu des extensions, dossier de la grille, cercle de couleurs).

import { join } from 'node:path'
import { app, session } from 'electron'

export type InterfacePage =
  | 'index.html'
  | 'bar.html'
  | 'palette.html'
  | 'find.html'
  | 'zoom-bubble.html'
  | 'apps-bubble.html'
  | 'quick-note.html'
  | 'quick-corner.html'
  | 'permission.html'
  | 'autofill.html'
  | 'preview.html'
  | 'app-panel.html'
  | 'page-motion.html'
  | 'page-drop.html'
  | 'tab-ghost.html'
  | 'day-opening.html'
  | 'error.html'
  | 'settings.html'
  | 'history.html'
  | 'bookmarks.html'
  | 'downloads.html'
  | 'adblock.html'
  | 'extensions.html'
  | 'folder.html'
  | 'color-wheel.html'

let interfaceSession: Electron.Session | null = null

// Session des interfaces des fenêtres normales, à part de celles des pages
// web : les extensions sont chargées dans les sessions des pages
// (src/main/extensions.ts), aucune ne peut donc atteindre les interfaces de
// Plume (ni leurs scripts, ni leurs requêtes). Enregistrée sur le disque,
// elle garde en cache les icônes des sites qu'affichent la barre et la
// palette. Les interfaces n'ont besoin d'aucune autorisation (caméra,
// notifications…) : tout est refusé.
function getInterfaceSession(): Electron.Session {
  if (!interfaceSession) {
    interfaceSession = session.fromPartition('persist:plume-interface')
    interfaceSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false)
    })
    interfaceSession.setPermissionCheckHandler(() => false)
  }
  return interfaceSession
}

// Préférences des vues d'une interface de la fenêtre : isolée, sandboxée, avec
// pour seul accès au main l'API du preload. Dans une fenêtre privée
// (privateSession : sa session, null pour une fenêtre normale), les
// interfaces utilisent la session privée de ses pages : les icônes des sites
// qu'elles affichent (onglets, suggestions) ne passent pas par le cache
// enregistré sur le disque. Aucune extension n'y est jamais chargée.
export function interfacePreferences(
  privateSession: Electron.Session | null
): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    session: privateSession ?? getInterfaceSession()
  }
}

// Adresse du serveur de développement d'electron-vite ; null hors développement.
export function devServerUrl(): string | null {
  const url = process.env['ELECTRON_RENDERER_URL']
  return !app.isPackaged && url ? url : null
}

// En dev, electron-vite sert les pages avec rechargement à chaud ;
// en production, on charge les fichiers HTML compilés.
export function loadInterfacePage(webContents: Electron.WebContents, page: InterfacePage): void {
  const devServer = devServerUrl()
  if (devServer) {
    void webContents.loadURL(`${devServer}/${page}`)
  } else {
    void webContents.loadFile(join(__dirname, '../renderer', page))
  }
}

// Vrai pour l'adresse d'une page de l'interface, telle que loadInterfacePage
// la charge : le serveur de développement, ou un fichier local. Une page web
// ne peut ni s'ouvrir en file:// (Chromium l'interdit aux sites), ni prendre
// la place d'une interface (registerInterface bloque toute navigation).
export function isInterfaceUrl(url: string): boolean {
  const devServer = devServerUrl()
  try {
    const { origin, protocol } = new URL(url)
    return devServer ? origin === new URL(devServer).origin : protocol === 'file:'
  } catch {
    return false
  }
}
