// Dossier choisi pour les fichiers de Notes et de Tâches (PLU-131, PLU-135) :
// un seul pour les deux, qui y ont chacune le leur (« Notes », « Tâches »).
// Demandé à la première ouverture de l'une ou de l'autre, changé dans
// Paramètres > Général.

import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { app, dialog } from 'electron'
import { NOTES_FOLDER, TASKS_FOLDER } from './notes/note-files'
import { prepareRoot } from './notes/store'
import { getSettings, isFolderPath, updateSettings } from './settings'

const listeners = new Set<{ before: () => void; after: () => void }>()

// before : écrire ce qui attend dans l'ancien dossier, et l'oublier.
// after : le nouveau est choisi.
export function onAppsFolderChange(before: () => void, after: () => void): void {
  listeners.add({ before, after })
}

// Dossier proposé : celui qui suit d'un ordinateur à l'autre (OneDrive, iCloud
// Drive), sinon Documents.
function suggestedFolder(): string {
  const home = app.getPath('home')
  const { OneDrive, OneDriveConsumer, OneDriveCommercial } = process.env
  const candidates =
    process.platform === 'darwin'
      ? [
          join(home, 'Library/Mobile Documents/com~apple~CloudDocs'),
          join(home, 'Library/CloudStorage/OneDrive-Personal'),
          join(home, 'OneDrive')
        ]
      : [OneDrive, OneDriveConsumer, OneDriveCommercial, join(home, 'iCloudDrive')]
  return (
    candidates.find((path) => path !== undefined && path !== '' && existsSync(path)) ??
    app.getPath('documents')
  )
}

// Fenêtre du système pour choisir ce dossier. Les fichiers de l'ancien ne sont
// ni déplacés ni supprimés.
export async function chooseAppsFolder(window: Electron.BrowserWindow): Promise<void> {
  const current = getSettings().appsFolder
  const result = await dialog.showOpenDialog(window, {
    title: 'Dossier de tes notes et de tes tâches',
    buttonLabel: 'Choisir ce dossier',
    defaultPath: current !== '' && existsSync(current) ? current : suggestedFolder(),
    properties: ['openDirectory', 'createDirectory']
  })
  const chosen = result.filePaths[0]
  if (result.canceled || !isFolderPath(chosen) || window.isDestroyed()) return
  // « Notes » ou « Tâches » choisi lui-même (sur un second ordinateur) : c'est
  // son parent qu'il faut, pour ne pas créer Notes/Notes.
  const name = basename(chosen).normalize('NFC')
  const isOurs = name === NOTES_FOLDER || name === TASKS_FOLDER
  const folder = isOurs && !existsSync(join(chosen, name)) ? dirname(chosen) : chosen
  if (folder === current) return
  if (!prepareRoot(folder)) {
    await dialog.showMessageBox(window, {
      type: 'warning',
      message: 'Plume ne peut pas écrire dans ce dossier.',
      detail: 'Choisis-en un autre, dans tes documents ou dans OneDrive par exemple.',
      buttons: ['OK'],
      noLink: true
    })
    return
  }
  for (const { before } of listeners) before()
  updateSettings({ appsFolder: folder })
  for (const { after } of listeners) after()
}
