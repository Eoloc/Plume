// Preload de Notes : seul pont entre la page plume://notes et le main. Comme
// celui de Plume Mail, il s'exécute isolé (contextIsolation) et sandboxé, et
// n'expose que l'API de Notes, sous window.plumeNotes. La page ne donne que
// des identifiants, jamais un chemin, et le main vérifie chaque message
// (src/main/notes/index.ts).

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS, type WindowState } from '../shared/ipc'
import type {
  NoteContent,
  NoteId,
  NotesApi,
  NoteSaved,
  NotesRequest,
  NotesResult,
  NotesState
} from '../shared/notes'
import type { SpellingChange } from '../shared/spelling'

// Donnée transportée par chaque message envoyé du main vers la page.
interface MainEvents {
  [IPC_CHANNELS.notesStateChanged]: NotesState
  [IPC_CHANNELS.notesSaved]: NoteSaved
  [IPC_CHANNELS.notesRequest]: NotesRequest
  [IPC_CHANNELS.spellingChanged]: SpellingChange
  [IPC_CHANNELS.windowStateChanged]: WindowState
}

// Abonne la page à un message du main et renvoie la fonction de
// désabonnement. On ne transmet que la donnée, pas l'objet event.
function subscribe<C extends keyof MainEvents>(
  channel: C,
  listener: (value: MainEvents[C]) => void
): () => void {
  const handler = (_event: IpcRendererEvent, value: MainEvents[C]): void => {
    listener(value)
  }
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const act = (channel: string, ...args: unknown[]): Promise<NotesResult> =>
  ipcRenderer.invoke(channel, ...args) as Promise<NotesResult>

const api: NotesApi = {
  getState: () => ipcRenderer.invoke(IPC_CHANNELS.notesGetState) as Promise<NotesState>,
  onStateChange: (listener) => subscribe(IPC_CHANNELS.notesStateChanged, listener),
  chooseFolder: () => {
    ipcRenderer.send(IPC_CHANNELS.notesChooseFolder)
  },
  read: (id) => ipcRenderer.invoke(IPC_CHANNELS.notesRead, id) as Promise<NoteContent | null>,
  search: (text) => ipcRenderer.invoke(IPC_CHANNELS.notesSearch, text) as Promise<NoteId[]>,
  create: (folderId) => act(IPC_CHANNELS.notesCreate, folderId),
  draft: (draft) => {
    ipcRenderer.send(IPC_CHANNELS.notesDraft, draft)
  },
  draftTitle: (id, title) => {
    ipcRenderer.send(IPC_CHANNELS.notesDraftTitle, id, title)
  },
  commitTitle: (id) => {
    ipcRenderer.send(IPC_CHANNELS.notesCommitTitle, id)
  },
  onSaved: (listener) => subscribe(IPC_CHANNELS.notesSaved, listener),
  move: (id, folderId) => act(IPC_CHANNELS.notesMove, id, folderId),
  remove: (id) => act(IPC_CHANNELS.notesRemove, id),
  createFolder: (name) => act(IPC_CHANNELS.notesCreateFolder, name),
  renameFolder: (id, name) => act(IPC_CHANNELS.notesRenameFolder, id, name),
  removeFolder: (id) => act(IPC_CHANNELS.notesRemoveFolder, id),
  undo: (undoId) => ipcRenderer.invoke(IPC_CHANNELS.notesUndo, undoId) as Promise<boolean>,
  openLink: (url) => {
    ipcRenderer.send(IPC_CHANNELS.notesOpenLink, url)
  },
  onRequest: (listener) => subscribe(IPC_CHANNELS.notesRequest, listener),
  spelling: {
    onChange: (listener) => subscribe(IPC_CHANNELS.spellingChanged, listener),
    confirmFocus: () => {
      ipcRenderer.send(IPC_CHANNELS.spellingConfirmFocus)
    }
  },
  windowControls: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.windowGetState) as Promise<WindowState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.windowStateChanged, listener)
  }
}

contextBridge.exposeInMainWorld('plumeNotes', api)
