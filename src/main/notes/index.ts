// Notes (PLU-131) : ce que la page plume://notes peut demander, et le dossier
// choisi. Le travail sur les fichiers est dans store.ts ; ici, ce qui touche à
// Electron : messages vérifiés, choix du dossier, corbeille, fermeture.
//
// Les notes sont communes à tous les profils et à tous les espaces. Pas de
// Notes dans une fenêtre privée (src/main/tabs.ts, showApp).

import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { app, dialog, ipcMain, shell } from 'electron'
import { isWebUrl } from '../../shared/address'
import { IPC_CHANNELS } from '../../shared/ipc'
import { isNoteLink } from '../../shared/notes-inline'
import {
  isNoteDraft,
  isNoteFolderId,
  isNoteFolderName,
  isNoteId,
  isNoteTitle,
  MAX_NOTE_SEARCH_LENGTH,
  type NoteId,
  type NotesRequest,
  type NotesResult,
  type NotesState
} from '../../shared/notes'
import { finishedNote, isBlankNote, type QuickText } from '../../shared/quick-note'
import { appWindowFromEvent, sendToAppPages } from '../ipc-guard'
import { openMailto } from '../mail/mailto'
import { getSettings, isFolderPath, updateSettings } from '../settings'
import { getTabManager } from '../tabs'
import { NOTES_FOLDER } from './note-files'
import { NoteStore, prepareRoot } from './store'

const RESCUE_FILE = 'notes-rescue.json'
// Plusieurs changements d'affilée (lecture du dossier) : un seul envoi.
const NOTIFY_DELAY_MS = 30

const FAILED: NotesResult = { ok: false, reason: 'failed' }
const UNCHOSEN: NotesState = {
  isChosen: false,
  isReady: true,
  problem: null,
  folders: [],
  notes: []
}

let store: NoteStore | null = null
let notifyTimer: NodeJS.Timeout | null = null
// Pages qui écoutent, et demandes arrivées avant.
const readyPages = new WeakSet<Electron.WebContents>()
const waitingRequests = new WeakMap<Electron.WebContents, NotesRequest>()
// Notes rapides en cours d'écriture.
interface OpenJot {
  id: NoteId
  // Révision dont part ce qu'on y écrit, null avant le premier enregistrement.
  base: string | null
  last: QuickText
  // La note existe : elle est dans la liste de Notes.
  isWritten: boolean
  options: JotOptions
}
const jots = new Set<OpenJot>()
// Ce qui attend que les notes soient lues (whenNoteReady).
const waitingNotes = new Set<() => void>()

// Notes du dossier choisi, lues à leur première utilisation : Notes ne coûte
// rien au démarrage de Plume. null tant qu'aucun dossier n'est choisi.
function getStore(): NoteStore | null {
  const { appsFolder } = getSettings()
  if (appsFolder === '') return null
  if (!store) {
    store = new NoteStore({
      root: appsFolder,
      rescuePath: join(app.getPath('userData'), RESCUE_FILE),
      trash: (path) => shell.trashItem(path),
      onChange: notifySoon,
      onSaved: (saved) => {
        for (const jot of jots) if (jot.id === saved.id) jot.base = saved.revision
        sendToAppPages('notes', IPC_CHANNELS.notesSaved, saved)
      }
    })
    void store.refresh()
  }
  return store
}

function notesState(): NotesState {
  return getStore()?.getState() ?? UNCHOSEN
}

function notifySoon(): void {
  notifyTimer ??= setTimeout(() => {
    notifyTimer = null
    for (const jot of jots) refreshJot(jot)
    for (const check of [...waitingNotes]) check()
    sendToAppPages('notes', IPC_CHANNELS.notesStateChanged, notesState())
  }, NOTIFY_DELAY_MS)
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

// Fenêtre du système pour choisir le dossier de Notes (et bientôt de Tâches).
// Les fichiers de l'ancien dossier ne sont ni déplacés ni supprimés.
export async function chooseNotesFolder(window: Electron.BrowserWindow): Promise<void> {
  const current = getSettings().appsFolder
  const result = await dialog.showOpenDialog(window, {
    title: 'Dossier de tes notes',
    buttonLabel: 'Choisir ce dossier',
    defaultPath: current !== '' && existsSync(current) ? current : suggestedFolder(),
    properties: ['openDirectory', 'createDirectory']
  })
  const chosen = result.filePaths[0]
  if (result.canceled || !isFolderPath(chosen) || window.isDestroyed()) return
  // « Notes » choisi lui-même (sur un second ordinateur) : c'est son parent
  // qu'il faut, pour ne pas créer Notes/Notes.
  const isNotesItself = basename(chosen) === NOTES_FOLDER && !existsSync(join(chosen, NOTES_FOLDER))
  const folder = isNotesItself ? dirname(chosen) : chosen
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
  store?.dispose()
  store = null
  updateSettings({ appsFolder: folder })
  notifySoon()
}

// Affiche Notes, et lui fait une demande dès que sa page est prête.
function requestInNotes(window: Electron.BrowserWindow, request: NotesRequest): void {
  const page = getTabManager(window)?.showApp('notes') ?? null
  if (!page) return
  if (readyPages.has(page)) page.send(IPC_CHANNELS.notesRequest, request)
  else waitingRequests.set(page, request)
}

// « Nouvelle note » : affiche Notes sur une note neuve.
export function openNewNote(window: Electron.BrowserWindow): void {
  requestInNotes(window, 'new')
}

// « Gardé dans Notes · Ouvrir » (PLU-133) : affiche Notes sur cette note.
export function openNote(window: Electron.BrowserWindow, id: NoteId): void {
  requestInNotes(window, { open: id })
}

export function hasNotesFolder(): boolean {
  return getSettings().appsFolder !== ''
}

// La même note a changé ailleurs (Notes, une autre fenêtre, son fichier) : la
// carte le montre, et ce qu'on y écrit ensuite en part (PLU-134).
function refreshJot(jot: OpenJot): void {
  const note = jot.isWritten ? (store?.read(jot.id) ?? null) : null
  if (!note) return
  if (note.title.trim() === jot.last.title.trim() && note.body === jot.last.body) return
  jot.last = { title: note.title, body: note.body }
  jot.base = note.revision
  jot.options.onText?.(jot.last)
}

// Appelle ready quand cette note peut s'ouvrir : le dossier est lu, et le
// fichier n'attend plus dans le nuage. Tout de suite si c'est déjà le cas.
// Renvoie de quoi ne plus attendre.
export function whenNoteReady(id: NoteId, ready: () => void): () => void {
  const check = (): void => {
    const state = notesState()
    const isRemote = state.notes.find((note) => note.id === id)?.lock === 'cloud'
    if (!state.isReady || isRemote) return
    waitingNotes.delete(check)
    ready()
  }
  waitingNotes.add(check)
  check()
  return () => {
    waitingNotes.delete(check)
  }
}

export interface JotOptions {
  // Note déjà commencée, à reprendre (PLU-134) ; absent : une note neuve.
  id?: NoteId
  // Elle a changé ailleurs.
  onText?: (text: QuickText) => void
  // Elle vient d'être supprimée dans Notes.
  onRemoved?: () => void
}

// Note rapide en cours d'écriture (PLU-133, src/main/quick-note) : une note
// sans dossier, dont le fichier suit la frappe dès le premier caractère.
export interface Jot {
  readonly id: NoteId
  // Ce qu'elle contient.
  readonly text: QuickText
  write: (title: string, body: string) => void
  // Renvoie la note gardée, null si elle est vide.
  finish: () => NoteId | null
}

export function startJot(options: JotOptions = {}): Jot | null {
  const notes = getStore()
  if (!notes) return null
  const id = options.id ?? randomUUID()
  const note = notes.read(id)
  const jot: OpenJot = {
    id,
    base: note?.revision ?? null,
    last: { title: note?.title ?? '', body: note?.body ?? '' },
    isWritten: note !== null,
    options
  }
  jots.add(jot)
  return {
    id,
    get text() {
      return jot.last
    },
    write: (title, body) => {
      if (title === jot.last.title && body === jot.last.body) return
      jot.last = { title, body }
      if (!jot.isWritten && isBlankNote(jot.last)) return
      jot.isWritten = true
      getStore()?.jot(id, title, body, jot.base)
    },
    finish: () => {
      if (!jots.delete(jot)) return null
      const { title, body } = finishedNote(jot.last)
      const isKept = jot.isWritten && (getStore()?.endJot(id, title, body, jot.base) ?? false)
      return isKept ? id : null
    }
  }
}

// Supprimée dans Notes : la carte où elle est ouverte ne la récrit pas.
async function removeNote(notes: NoteStore, id: NoteId): Promise<NotesResult> {
  const result = await notes.remove(id)
  if (!result.ok) return result
  for (const jot of [...jots]) {
    if (jot.id === id && jot.options.onRemoved) {
      jots.delete(jot)
      jot.options.onRemoved()
    }
  }
  return result
}

// Ce que demande la page, une fois l'émetteur vérifié.
function handle(
  channel: string,
  run: (notes: NoteStore, ...args: unknown[]) => unknown,
  fallback: unknown
): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!appWindowFromEvent('notes', event)) throw new Error('Émetteur IPC non autorisé')
    const notes = getStore()
    return notes ? run(notes, ...args) : fallback
  })
}

function listen(channel: string, run: (notes: NoteStore, ...args: unknown[]) => void): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    const notes = appWindowFromEvent('notes', event) ? getStore() : null
    if (notes) run(notes, ...args)
  })
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupNotes(): void {
  ipcMain.handle(IPC_CHANNELS.notesGetState, (event) => {
    if (!appWindowFromEvent('notes', event)) throw new Error('Émetteur IPC non autorisé')
    const page = event.sender
    readyPages.add(page)
    const waiting = waitingRequests.get(page)
    waitingRequests.delete(page)
    if (waiting) {
      setImmediate(() => {
        if (!page.isDestroyed()) page.send(IPC_CHANNELS.notesRequest, waiting)
      })
    }
    // Les notes ont pu changer pendant que la page n'était pas là.
    void getStore()?.refresh()
    return notesState()
  })
  ipcMain.on(IPC_CHANNELS.notesChooseFolder, (event) => {
    const window = appWindowFromEvent('notes', event)
    if (window) void chooseNotesFolder(window)
  })
  handle(
    IPC_CHANNELS.notesRead,
    (notes, id) => {
      if (!isNoteId(id)) return null
      notes.dropBlank(id)
      return notes.read(id)
    },
    null
  )
  handle(
    IPC_CHANNELS.notesSearch,
    (notes, text) =>
      typeof text === 'string' ? notes.search(text.slice(0, MAX_NOTE_SEARCH_LENGTH)) : [],
    []
  )
  handle(
    IPC_CHANNELS.notesCreate,
    (notes, folderId) => (isNoteFolderId(folderId) ? notes.create(folderId) : FAILED),
    FAILED
  )
  handle(
    IPC_CHANNELS.notesMove,
    (notes, id, folderId) =>
      isNoteId(id) && isNoteFolderId(folderId) ? notes.move(id, folderId) : FAILED,
    FAILED
  )
  handle(
    IPC_CHANNELS.notesRemove,
    (notes, id) => (isNoteId(id) ? removeNote(notes, id) : FAILED),
    FAILED
  )
  handle(
    IPC_CHANNELS.notesCreateFolder,
    (notes, name) => (isNoteFolderName(name) ? notes.createFolder(name) : FAILED),
    FAILED
  )
  handle(
    IPC_CHANNELS.notesRenameFolder,
    (notes, id, name) =>
      isNoteFolderId(id) && isNoteFolderName(name) ? notes.renameFolder(id, name) : FAILED,
    FAILED
  )
  handle(
    IPC_CHANNELS.notesRemoveFolder,
    (notes, id) => (isNoteFolderId(id) ? notes.removeFolder(id) : FAILED),
    FAILED
  )
  handle(
    IPC_CHANNELS.notesUndo,
    (notes, id) => Number.isSafeInteger(id) && notes.undo(id as number),
    false
  )
  listen(IPC_CHANNELS.notesDraft, (notes, draft) => {
    if (isNoteDraft(draft)) notes.draft(draft)
  })
  listen(IPC_CHANNELS.notesDraftTitle, (notes, id, title) => {
    if (isNoteId(id) && isNoteTitle(title)) notes.draftTitle(id, title)
  })
  listen(IPC_CHANNELS.notesCommitTitle, (notes, id) => {
    if (isNoteId(id)) notes.commitTitle(id)
  })
  // Un lien d'une note : dans un onglet, jamais dans la page.
  ipcMain.on(IPC_CHANNELS.notesOpenLink, (event, url: unknown) => {
    const window = appWindowFromEvent('notes', event)
    if (!window || typeof url !== 'string' || !isNoteLink(url)) return
    if (isWebUrl(url)) getTabManager(window)?.openFromApp(url)
    else openMailto(window, url)
  })
  // Fermer Plume juste après une frappe ne perd rien.
  app.on('browser-window-created', (_event, window) => {
    window.on('close', () => store?.flush())
    // Extinction de Windows : will-quit n'est pas émis.
    window.on('session-end', () => store?.flush())
  })
  app.on('will-quit', () => {
    store?.dispose()
    store = null
  })
}
