// Interfaces de Plume et vérification de l'émetteur des messages IPC reçus par le main.
// Une fenêtre a treize interfaces : celle de la fenêtre (le cadre autour de la
// page), la barre (onglets, navigation), la palette de commandes, la barre de
// recherche dans la page, la demande d'autorisation d'un site, la liste des
// comptes sous un champ de connexion, le voile de l'aperçu d'un lien, le
// voile de dépôt d'un onglet glissé sur la page, les pages des paramètres, de
// l'historique et des téléchargements, le panneau du bloqueur de publicités
// et le menu des extensions, chacune dans sa propre vue.
// Seules ces interfaces, déclarées ici, peuvent piloter le main ; les pages web jamais.

import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { isInterfaceUrl } from './interface-page'

// Fenêtre à laquelle appartient chaque interface.
const interfaceWindows = new WeakMap<Electron.WebContents, Electron.BrowserWindow>()
// Interfaces de chaque fenêtre, qui reçoivent l'état des onglets.
const windowInterfaces = new WeakMap<Electron.BrowserWindow, Electron.WebContents[]>()

// Déclare une interface de Plume, chargée par le preload, dans une fenêtre.
// Sa page ne doit jamais quitter son fichier : aucun site ne peut s'afficher
// dans une vue qui a accès au preload (pas même un lien glissé-déposé sur la
// barre), ni ouvrir de fenêtre depuis elle.
export function registerInterface(
  window: Electron.BrowserWindow,
  webContents: Electron.WebContents
): void {
  webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  interfaceWindows.set(webContents, window)
  windowInterfaces.set(window, [...(windowInterfaces.get(window) ?? []), webContents])
}

// Vrai pour une interface de Plume, faux pour une page web.
export function isInterface(webContents: Electron.WebContents): boolean {
  return interfaceWindows.has(webContents)
}

// Envoie un message à toutes les interfaces d'une fenêtre.
export function sendToInterfaces(
  window: Electron.BrowserWindow,
  channel: string,
  value: unknown
): void {
  for (const webContents of windowInterfaces.get(window) ?? []) {
    if (!webContents.isDestroyed()) webContents.send(channel, value)
  }
}

// Retrouve la fenêtre dont une interface a envoyé le message. Seul le document
// principal d'une interface, chargé depuis les fichiers de Plume, est accepté :
// ni un sous-cadre (iframe), ni une page web affichée dans la fenêtre ne
// peuvent la piloter.
export function windowFromEvent(
  event: IpcMainEvent | IpcMainInvokeEvent
): Electron.BrowserWindow | null {
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame || !isInterfaceUrl(frame.url)) return null
  const window = interfaceWindows.get(event.sender)
  return window && !window.isDestroyed() ? window : null
}
