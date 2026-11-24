// Contrôles de la fenêtre frameless : réduire, agrandir/restaurer, fermer.
// Le renderer les déclenche par IPC ; le main vérifie l'émetteur avant d'agir
// et renvoie l'état de la fenêtre (agrandie, active) à la barre, qui affiche les boutons.

import { ipcMain, type BrowserWindow } from 'electron'
import { IPC_CHANNELS, type WindowState } from '../shared/ipc'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'

function getWindowState(window: Electron.BrowserWindow): WindowState {
  return { isMaximized: window.isMaximized(), isFocused: window.isFocused() }
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerWindowControls(): void {
  ipcMain.on(IPC_CHANNELS.windowMinimize, (event) => {
    windowFromEvent(event)?.minimize()
  })

  ipcMain.on(IPC_CHANNELS.windowToggleMaximize, (event) => {
    const window = windowFromEvent(event)
    if (!window) return
    if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })

  ipcMain.on(IPC_CHANNELS.windowClose, (event) => {
    windowFromEvent(event)?.close()
  })

  ipcMain.handle(IPC_CHANNELS.windowGetState, (event) => {
    const window = windowFromEvent(event)
    if (!window) throw new Error('Émetteur IPC non autorisé')
    return getWindowState(window)
  })
}

// Prévient l'interface à chaque changement d'état, y compris quand il vient de
// Windows (double-clic sur la barre, Win+↑, glisser la fenêtre en haut de l'écran…).
export function watchWindowState(window: BrowserWindow): void {
  const notify = (): void => {
    sendToInterfaces(window, IPC_CHANNELS.windowStateChanged, getWindowState(window))
  }
  window.on('maximize', notify)
  window.on('unmaximize', notify)
  window.on('focus', notify)
  window.on('blur', notify)
}
