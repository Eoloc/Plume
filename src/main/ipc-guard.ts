// Interfaces de Plume et vérification de l'émetteur des messages IPC reçus par le main.
// Une fenêtre a quinze interfaces : celle de la fenêtre (le cadre autour de la
// page), la barre (onglets, navigation), la palette de commandes, la barre de
// recherche dans la page, la bulle du zoom, la demande d'autorisation d'un site, la liste des
// comptes sous un champ de connexion, le voile de l'aperçu d'un lien, le
// voile de dépôt d'un onglet glissé sur la page, les pages des paramètres, de
// l'historique et des téléchargements, le panneau du bloqueur de publicités,
// le menu des extensions et le cercle de couleurs, chacune dans sa propre vue. S'y ajoute la page
// d'erreur d'une page qui ne s'affiche pas (src/main/page-errors.ts), le
// temps de l'erreur, et le ciel de l'accueil du matin (src/main/day-opening.ts),
// le temps de l'animation.
// Seules ces interfaces, déclarées ici, peuvent piloter le main ; les pages web jamais.
//
// Les pages de Plume Mail (plume://mail, dans un onglet) sont déclarées à
// part : elles n'ont droit qu'aux canaux de Plume Mail, que ni les interfaces
// ni les pages web ne peuvent appeler.

import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { isMailUrl } from '../shared/mail'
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
  // Une interface peut être fermée avant sa fenêtre (une page d'erreur) :
  // elle ne reçoit plus rien.
  webContents.once('destroyed', () => {
    const remaining = windowInterfaces.get(window)?.filter((other) => other !== webContents)
    if (remaining) windowInterfaces.set(window, remaining)
  })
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

// Fenêtre de chaque page de Plume Mail.
const mailWindows = new Map<Electron.WebContents, Electron.BrowserWindow>()

// Déclare la page d'un onglet Plume Mail, dans une fenêtre. Sa navigation est
// verrouillée par src/main/mail/session.ts.
export function registerMailPage(
  window: Electron.BrowserWindow,
  webContents: Electron.WebContents
): void {
  mailWindows.set(webContents, window)
  webContents.once('destroyed', () => {
    mailWindows.delete(webContents)
  })
}

// Retrouve la fenêtre de la page de Plume Mail qui a envoyé le message. Seul
// son document principal, à l'adresse plume://mail, est accepté : ni une
// interface, ni une page web, ni un sous-cadre.
export function mailWindowFromEvent(
  event: IpcMainEvent | IpcMainInvokeEvent
): Electron.BrowserWindow | null {
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame || !isMailUrl(frame.url)) return null
  const window = mailWindows.get(event.sender)
  return window && !window.isDestroyed() ? window : null
}

// Pages de Plume Mail d'une fenêtre.
export function mailPagesOf(window: Electron.BrowserWindow): Electron.WebContents[] {
  return [...mailWindows]
    .filter(([webContents, owner]) => owner === window && !webContents.isDestroyed())
    .map(([webContents]) => webContents)
}

// Envoie un message aux pages de Plume Mail (celles d'une fenêtre, ou toutes).
export function sendToMailPages(
  channel: string,
  value: unknown,
  window: Electron.BrowserWindow | null = null
): void {
  for (const [webContents, owner] of mailWindows) {
    if (window !== null && owner !== window) continue
    if (!webContents.isDestroyed()) webContents.send(channel, value)
  }
}
