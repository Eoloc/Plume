// Chargement des pages de l'interface (src/renderer) : la fenêtre, la barre,
// la palette, la recherche dans la page, les demandes d'autorisation, la
// liste des comptes sous un champ de connexion, le voile de l'aperçu d'un
// lien et les panneaux (paramètres, historique, téléchargements, bloqueur de
// publicités).

import { join } from 'node:path'
import { app, session } from 'electron'

export type InterfacePage =
  | 'index.html'
  | 'bar.html'
  | 'palette.html'
  | 'find.html'
  | 'permission.html'
  | 'autofill.html'
  | 'preview.html'
  | 'settings.html'
  | 'history.html'
  | 'downloads.html'
  | 'adblock.html'

// Préférences des vues d'une interface de la fenêtre : isolée, sandboxée, avec
// pour seul accès au main l'API du preload. Dans une fenêtre privée
// (privateSession : sa session, null pour une fenêtre normale), les
// interfaces utilisent la session privée de ses pages : les icônes des sites
// qu'elles affichent (onglets, suggestions) ne passent pas par le cache
// enregistré sur le disque.
export function interfacePreferences(
  privateSession: Electron.Session | null
): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    session: privateSession ?? session.defaultSession
  }
}

// En dev, electron-vite sert les pages avec rechargement à chaud ;
// en production, on charge les fichiers HTML compilés.
export function loadInterfacePage(webContents: Electron.WebContents, page: InterfacePage): void {
  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServerUrl) {
    void webContents.loadURL(`${devServerUrl}/${page}`)
  } else {
    void webContents.loadFile(join(__dirname, '../renderer', page))
  }
}
