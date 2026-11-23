// Vérification de l'émetteur des messages IPC reçus par le main.

import { BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'

// Retrouve la fenêtre dont l'interface a envoyé le message. Seul le document
// principal de l'interface est accepté : ni un sous-cadre (iframe), ni une page
// web affichée dans la fenêtre ne peuvent la piloter.
// (Type Electron.BrowserWindow : c'est celui que renvoie fromWebContents.)
export function windowFromEvent(
  event: IpcMainEvent | IpcMainInvokeEvent
): Electron.BrowserWindow | null {
  if (event.senderFrame !== event.sender.mainFrame) return null
  const window = BrowserWindow.fromWebContents(event.sender)
  return window?.webContents === event.sender ? window : null
}
