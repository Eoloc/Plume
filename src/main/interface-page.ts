// Chargement des pages de l'interface (src/renderer) : la fenêtre, la barre,
// la palette, les paramètres et l'historique.

import { join } from 'node:path'
import { app } from 'electron'

export type InterfacePage =
  'index.html' | 'bar.html' | 'palette.html' | 'settings.html' | 'history.html'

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
