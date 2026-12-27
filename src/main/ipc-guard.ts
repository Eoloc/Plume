// Interfaces de Plume et vérification de l'émetteur des messages IPC reçus par le main.
// Une fenêtre a seize interfaces : celle de la fenêtre (le cadre autour de la
// page), la barre (onglets, navigation), la palette de commandes, la barre de
// recherche dans la page, la bulle du zoom, celle des applications, la demande d'autorisation d'un site, la liste des
// comptes sous un champ de connexion, le voile de l'aperçu d'un lien, le
// voile de dépôt d'un onglet glissé sur la page, les pages des paramètres, de
// l'historique et des téléchargements, le panneau du bloqueur de publicités,
// le menu des extensions et le cercle de couleurs, chacune dans sa propre vue. S'y ajoute la page
// d'erreur d'une page qui ne s'affiche pas (src/main/page-errors.ts), le
// temps de l'erreur, et le ciel de l'accueil du matin (src/main/day-opening.ts),
// le temps de l'animation. Et la note rapide (src/main/quick-note), avec son
// coin de papier : dans la fenêtre, ou dans la sienne, qui n'a pas d'onglets.
// Seules ces interfaces, déclarées ici, peuvent piloter le main ; les pages web jamais.
//
// Les pages des applications (plume://mail, plume://notes, plume://tasks) sont déclarées à
// part : chacune n'a droit qu'aux canaux de son application, que ni les
// interfaces, ni les pages web, ni l'autre application ne peuvent appeler.

import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { appOfUrl, type AppId } from '../shared/apps'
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

// Application et fenêtre de chaque page d'application (Plume Mail, Notes, Tâches).
const appPages = new Map<Electron.WebContents, { app: AppId; window: Electron.BrowserWindow }>()

// Déclare la page d'une application, dans une fenêtre. Sa navigation est
// verrouillée par le module de l'application (src/main/mail/session.ts,
// src/main/local-app.ts).
export function registerAppPage(
  app: AppId,
  window: Electron.BrowserWindow,
  webContents: Electron.WebContents
): void {
  appPages.set(webContents, { app, window })
  webContents.once('destroyed', () => {
    appPages.delete(webContents)
  })
}

// Retrouve la fenêtre de la page de cette application qui a envoyé le
// message. Seul son document principal, à l'adresse de l'application
// (plume://mail, plume://notes…), est accepté : ni une interface, ni une page
// web, ni un sous-cadre, ni une autre application.
export function appWindowFromEvent(
  app: AppId,
  event: IpcMainEvent | IpcMainInvokeEvent
): Electron.BrowserWindow | null {
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame || appOfUrl(frame.url) !== app) return null
  const page = appPages.get(event.sender)
  return page?.app === app && !page.window.isDestroyed() ? page.window : null
}

// Pages d'une application dans une fenêtre.
export function appPagesOf(app: AppId, window: Electron.BrowserWindow): Electron.WebContents[] {
  return [...appPages]
    .filter(([page, owner]) => owner.app === app && owner.window === window && !page.isDestroyed())
    .map(([page]) => page)
}

// Envoie un message aux pages d'une application (celles d'une fenêtre, ou toutes).
export function sendToAppPages(
  app: AppId,
  channel: string,
  value: unknown,
  window: Electron.BrowserWindow | null = null
): void {
  for (const [page, owner] of appPages) {
    if (owner.app !== app || (window !== null && owner.window !== window)) continue
    if (!page.isDestroyed()) page.send(channel, value)
  }
}
