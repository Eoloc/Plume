// Note rapide (PLU-133) : dans une fenêtre de Plume (window-notes.ts, Ctrl+E,
// le bouton Apps, le coin de la page) ou par-dessus un autre logiciel
// (alone.ts, raccourci de l'ordinateur dans shortcut.ts).

import { BrowserWindow } from 'electron'
import { hasNotesFolder } from '../notes'
import { isPrivateWindow } from '../private-window'
import { getTabManager } from '../tabs'
import { createLoneNote, type LoneNote } from './alone'
import { registerQuickCards } from './card'
import { registerQuickCorners } from './corner'
import { setupQuickShortcut } from './shortcut'
import { getQuickNotes } from './window-notes'

export { attachQuickNotes, getQuickNotes } from './window-notes'

// Plume est lancé et au repos.
const PREPARE_DELAY_MS = 4000

let lone: LoneNote | null = null

// Le raccourci de l'ordinateur. Plume devant : exactement comme Ctrl+E.
function press(normalWindow: () => Electron.BrowserWindow | null): void {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && getTabManager(focused) && !lone?.isOpen) {
    if (!isPrivateWindow(focused)) getQuickNotes(focused)?.toggle()
    return
  }
  if (hasNotesFolder()) {
    lone?.toggle()
    return
  }
  // Pas encore de dossier où écrire : Notes propose d'en choisir un.
  const window = normalWindow()
  if (!window) return
  getTabManager(window)?.showApp('notes')
  if (window.isMinimized()) window.restore()
  window.focus()
}

// À appeler une seule fois au démarrage. normalWindow : fenêtre normale
// ouverte, null sans.
export function setupQuickNote(normalWindow: () => Electron.BrowserWindow | null): void {
  registerQuickCards()
  registerQuickCorners()
  lone = createLoneNote(normalWindow)
  setupQuickShortcut(() => {
    press(normalWindow)
  })
  setTimeout(() => {
    if (hasNotesFolder() && normalWindow()) lone?.prepare()
  }, PREPARE_DELAY_MS)
}

// La dernière fenêtre de Plume vient de se fermer. Sous macOS, Plume reste
// ouvert et la note rapide aussi.
export function releaseQuickNote(): void {
  if (process.platform !== 'darwin') lone?.destroy()
}
