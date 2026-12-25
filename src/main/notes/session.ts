// Page de Notes (plume://notes) : sa session et ses préférences. Comme celle
// de Plume Mail, c'est une page de Plume : elle n'a accès qu'à l'API de Notes
// (src/preload/notes.ts), et ne quitte jamais son adresse.
//
// Sa session n'a pas de réseau : les notes ne sortent pas de l'ordinateur, et
// une image ou une adresse écrite dans une note ne demande rien à personne.
// Elle n'est pas enregistrée non plus : tout est dans les fichiers.

import { join } from 'node:path'
import { session, type WebContentsView } from 'electron'
import { appOfUrl } from '../../shared/apps'
import { serveAppPage, watchAppBackground } from '../app-pages'

const NOTES_PARTITION = 'plume-notes'

let notesSession: Electron.Session | null = null

function getNotesSession(): Electron.Session {
  if (!notesSession) {
    notesSession = session.fromPartition(NOTES_PARTITION)
    notesSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false)
    })
    notesSession.setPermissionCheckHandler(() => false)
    notesSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'file://*/*'] },
      (_details, callback) => {
        callback({ cancel: true })
      }
    )
    notesSession.on('will-download', (event) => {
      event.preventDefault()
    })
    serveAppPage('notes', notesSession)
  }
  return notesSession
}

export function notesPreferences(): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/notes.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    session: getNotesSession()
  }
}

// Navigation verrouillée : un lien d'une note passe par le main
// (src/main/notes/index.ts), jamais par une navigation.
export function watchNotesView(view: WebContentsView): void {
  watchAppBackground(view)
  const { webContents } = view
  const refuse = (event: { preventDefault: () => void; url: string }): void => {
    if (appOfUrl(event.url) !== 'notes') event.preventDefault()
  }
  webContents.on('will-navigate', refuse)
  webContents.on('will-redirect', refuse)
  webContents.on('will-frame-navigate', refuse)
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
}
