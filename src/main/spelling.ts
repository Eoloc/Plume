// Le correcteur (PLU-144) : celui de Windows ou de macOS, une seule langue à la
// fois dans tout Plume, celle du clavier actif. FRA corrige en français, ENG en
// anglais ; changer de clavier change la langue aussitôt, sans relancer Plume.
//
// Electron ne donne pas la langue du clavier : un petit module natif la lit
// (native/keyboard-language). Sous macOS, il règle aussi le correcteur,
// qu'Electron laisse deviner la langue. S'il manque, rien ne change : le
// correcteur garde la langue du système (Windows) ou la devine (macOS).

import { app, ipcMain, session } from 'electron'
import { join } from 'node:path'
import { IPC_CHANNELS } from '../shared/ipc'
import { spellingLanguage, type SpellingChange } from '../shared/spelling'
import { appWindowFromEvent, windowFromEvent } from './ipc-guard'

// Nom du module compilé par scripts/build-keyboard-language.mjs, copié par
// electron-builder dans les ressources de Plume (hors de app.asar).
const NATIVE_FILE = 'plume_keyboard_language.node'
// Message de Windows à une fenêtre dont le clavier vient de changer.
const WM_INPUTLANGCHANGE = 0x0051

interface NativeKeyboard {
  // « fr-FR » ; null pour un clavier sans langue.
  keyboardLanguage: () => string | null
  // macOS seulement.
  spellingLanguages?: () => string[]
  useSpellingLanguage?: (language: string) => boolean
  onKeyboardChange?: (listener: () => void) => void
}

let native: NativeKeyboard | null = null
// Langue du correcteur, null tant qu'aucun clavier ne l'a donnée.
let current: string | null = null
const sessions = new Set<Electron.Session>()
// Pages où l'on écrit une note : Notes et la note rapide.
const notePages = new Set<Electron.WebContents>()

function loadNative(): NativeKeyboard | null {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return null
  const file = app.isPackaged
    ? join(process.resourcesPath, NATIVE_FILE)
    : join(app.getAppPath(), 'native', 'keyboard-language', 'build', NATIVE_FILE)
  try {
    const module = { exports: {} }
    process.dlopen(module, file)
    // Ce que le module exporte n'est pas typé : on vérifie ses fonctions.
    const exports = module.exports as Partial<NativeKeyboard>
    if (typeof exports.keyboardLanguage !== 'function') throw new Error('Module incomplet')
    return { ...exports, keyboardLanguage: exports.keyboardLanguage }
  } catch (error) {
    console.warn(`Plume : le correcteur ne suivra pas le clavier (${file})`, error)
    return null
  }
}

function tellNotePages(change: SpellingChange): void {
  for (const page of notePages) page.send(IPC_CHANNELS.spellingChanged, change)
}

function setLanguage(language: string): boolean {
  if (native?.useSpellingLanguage) return native.useSpellingLanguage(language)
  for (const each of sessions) each.setSpellCheckerLanguages([language])
  return true
}

// Clavier changé, ou peut-être changé pendant que Plume était derrière.
function followKeyboard(): void {
  if (!native) return
  const available =
    native.spellingLanguages?.() ?? session.defaultSession.availableSpellCheckerLanguages
  const language = spellingLanguage(native.keyboardLanguage(), available)
  if (language === null || language === current || !setLanguage(language)) return
  const previous = current
  current = language
  if (previous !== null) tellNotePages({ type: 'language', language, previous })
}

// Page où l'on écrit une note : elle suit la langue et le dictionnaire.
export function watchNotePage(page: Electron.WebContents): void {
  notePages.add(page)
  page.once('destroyed', () => {
    notePages.delete(page)
  })
}

// Le mot rejoint le dictionnaire de Windows ou de macOS, commun à tout
// l'ordinateur. Electron le refuse à une session en mémoire, comme celle de
// Notes : une note passe donc par la session par défaut.
export function addToDictionary(page: Electron.WebContents, word: string): void {
  const isNote = notePages.has(page)
  const owner = isNote ? session.defaultSession : page.session
  if (owner.addWordToSpellCheckerDictionary(word)) tellNotePages({ type: 'word', word })
}

// À appeler une seule fois au démarrage, avant de créer les autres sessions et
// la première fenêtre.
export function setupSpelling(): void {
  native = loadNative()
  sessions.add(session.defaultSession)
  app.on('session-created', (created) => {
    sessions.add(created)
    if (current !== null && !native?.useSpellingLanguage) {
      created.setSpellCheckerLanguages([current])
    }
  })
  followKeyboard()
  // Windows ne prévient que la fenêtre qui a le clavier ; au retour d'un autre
  // logiciel, on relit.
  app.on('browser-window-focus', followKeyboard)
  native?.onKeyboardChange?.(followKeyboard)
  if (process.platform === 'win32') {
    app.on('browser-window-created', (_event, window) => {
      window.hookWindowMessage(WM_INPUTLANGCHANGE, followKeyboard)
    })
  }

  // La touche Tab, du pavé numérique : aucun clavier n'en a une, la page la
  // reconnaît (src/renderer/notes-spelling.ts).
  ipcMain.on(IPC_CHANNELS.spellingConfirmFocus, (event) => {
    const page = event.sender
    const isOurs = (appWindowFromEvent('notes', event) ?? windowFromEvent(event)) !== null
    if (!isOurs || !notePages.has(page)) return
    const key = { keyCode: 'Tab', modifiers: ['iskeypad' as const] }
    page.sendInputEvent({ type: 'keyDown', ...key })
    page.sendInputEvent({ type: 'keyUp', ...key })
  })
}
