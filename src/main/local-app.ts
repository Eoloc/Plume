// Pages de Notes et de Tâches (plume://notes, plume://tasks) : leur session et
// leurs préférences. Comme celle de Plume Mail, ce sont des pages de Plume :
// chacune n'a accès qu'à l'API de son application (src/preload/notes.ts,
// src/preload/tasks.ts), et ne quitte jamais son adresse.
//
// Leur session n'a pas de réseau : ce qu'on y écrit ne sort pas de
// l'ordinateur, et une adresse écrite dans une note ne demande rien à personne.
// Elle n'est pas enregistrée non plus : tout est dans les fichiers.

import { join } from 'node:path'
import { session, type WebContentsView } from 'electron'
import { appOfUrl, type AppId } from '../shared/apps'
import { serveAppPage, watchAppBackground } from './app-pages'

export type LocalAppId = Exclude<AppId, 'mail'>

const sessions = new Map<LocalAppId, Electron.Session>()

// Une session en mémoire par application (partition sans « persist: »).
function getSession(app: LocalAppId): Electron.Session {
  const existing = sessions.get(app)
  if (existing) return existing
  const appSession = session.fromPartition(`plume-${app}`)
  sessions.set(app, appSession)
  appSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
  appSession.setPermissionCheckHandler(() => false)
  appSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'file://*/*'] },
    (_details, callback) => {
      callback({ cancel: true })
    }
  )
  appSession.on('will-download', (event) => {
    event.preventDefault()
  })
  serveAppPage(app, appSession)
  return appSession
}

export function localAppPreferences(app: LocalAppId): Electron.WebPreferences {
  return {
    preload: join(__dirname, `../preload/${app}.js`),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    session: getSession(app)
  }
}

// Navigation verrouillée : un lien d'une note passe par le main
// (src/main/notes/index.ts), jamais par une navigation.
export function watchLocalAppView(app: LocalAppId, view: WebContentsView): void {
  watchAppBackground(view)
  const { webContents } = view
  const refuse = (event: { preventDefault: () => void; url: string }): void => {
    if (appOfUrl(event.url) !== app) event.preventDefault()
  }
  webContents.on('will-navigate', refuse)
  webContents.on('will-redirect', refuse)
  webContents.on('will-frame-navigate', refuse)
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
}
