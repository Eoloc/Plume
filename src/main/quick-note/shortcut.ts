// Raccourci de la note rapide dans tout l'ordinateur (PLU-133), Ctrl+Alt+N par
// défaut. globalShortcut demande au système de prévenir Plume quand ces touches
// sont pressées, même si un autre logiciel est devant ; le système refuse si un
// autre logiciel les a déjà (register renvoie faux), et Paramètres le dit.

import { app, globalShortcut, ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc'
import { isQuickShortcut, type QuickShortcutState } from '../../shared/quick-shortcut'
import { sendToInterfaces, windowFromEvent } from '../ipc-guard'
import { getSettings, updateSettings } from '../settings'

let onPress: () => void = () => undefined
// Raccourci que le système a donné à Plume, null sans.
let held: string | null = null
let isTaken = false
// Page des Paramètres où l'on appuie sur un nouveau raccourci.
let recorder: Electron.WebContents | null = null
let listeners: readonly Electron.BrowserWindow[] = []

function release(): void {
  if (held !== null) globalShortcut.unregister(held)
  held = null
}

function claim(): void {
  const { quickNoteShortcut } = getSettings()
  if (held === quickNoteShortcut) return
  release()
  isTaken = false
  if (quickNoteShortcut === '' || recorder) return
  isTaken = !globalShortcut.register(quickNoteShortcut, () => {
    onPress()
  })
  if (!isTaken) held = quickNoteShortcut
}

function state(): QuickShortcutState {
  return { shortcut: getSettings().quickNoteShortcut, isTaken }
}

function notify(): void {
  listeners = listeners.filter((window) => !window.isDestroyed())
  for (const window of listeners) {
    sendToInterfaces(window, IPC_CHANNELS.quickShortcutStateChanged, state())
  }
}

// Paramètres > Général : '' le coupe.
export function setQuickShortcut(shortcut: string): void {
  if (!isQuickShortcut(shortcut)) return
  recorder = null
  updateSettings({ quickNoteShortcut: shortcut })
  claim()
  notify()
}

// Vrai pendant qu'on y appuie sur un nouveau raccourci : ceux de Plume le
// laissent passer (src/main/commands.ts).
export function isRecordingShortcut(webContents: Electron.WebContents): boolean {
  return recorder === webContents
}

// À appeler une seule fois, Electron prêt.
export function setupQuickShortcut(press: () => void): void {
  onPress = press
  claim()
  ipcMain.handle(IPC_CHANNELS.quickShortcutGetState, (event) => {
    const window = windowFromEvent(event)
    if (!window) throw new Error('Émetteur IPC non autorisé')
    if (!listeners.includes(window)) listeners = [...listeners, window]
    // L'autre logiciel l'a peut-être rendu depuis.
    claim()
    return state()
  })
  ipcMain.on(IPC_CHANNELS.quickShortcutRecord, (event, isRecording: unknown) => {
    if (!windowFromEvent(event) || typeof isRecording !== 'boolean') return
    const page = event.sender
    if (isRecording) {
      recorder = page
      release()
      page.once('blur', () => {
        if (recorder === page) stopRecording()
      })
    } else if (recorder === page) stopRecording()
  })
  app.on('will-quit', release)
}

function stopRecording(): void {
  recorder = null
  claim()
  notify()
}
