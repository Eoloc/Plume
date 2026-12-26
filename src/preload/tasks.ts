// Preload de Tâches : seul pont entre la page plume://tasks et le main. Comme
// celui de Notes, il s'exécute isolé (contextIsolation) et sandboxé, et
// n'expose que l'API de Tâches, sous window.plumeTasks. La page ne donne que
// des identifiants, jamais un chemin, et le main vérifie chaque message
// (src/main/tasks/index.ts).

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS, type WindowState } from '../shared/ipc'
import type { TasksApi, TasksRequest, TasksResult, TasksState } from '../shared/tasks'

// Donnée transportée par chaque message envoyé du main vers la page.
interface MainEvents {
  [IPC_CHANNELS.tasksStateChanged]: TasksState
  [IPC_CHANNELS.tasksRequest]: TasksRequest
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

const act = (channel: string, ...args: unknown[]): Promise<TasksResult> =>
  ipcRenderer.invoke(channel, ...args) as Promise<TasksResult>

const api: TasksApi = {
  getState: () => ipcRenderer.invoke(IPC_CHANNELS.tasksGetState) as Promise<TasksState>,
  onStateChange: (listener) => subscribe(IPC_CHANNELS.tasksStateChanged, listener),
  chooseFolder: () => {
    ipcRenderer.send(IPC_CHANNELS.tasksChooseFolder)
  },
  add: (task) => act(IPC_CHANNELS.tasksAdd, task),
  addGoal: (goal) => act(IPC_CHANNELS.tasksAddGoal, goal),
  edit: (id, patch) => act(IPC_CHANNELS.tasksEdit, id, patch),
  remove: (id) => act(IPC_CHANNELS.tasksRemove, id),
  createProject: (name) => act(IPC_CHANNELS.tasksCreateProject, name),
  renameProject: (id, name) => act(IPC_CHANNELS.tasksRenameProject, id, name),
  setPhrase: (id, phrase) => act(IPC_CHANNELS.tasksSetPhrase, id, phrase),
  finishProject: (id, isFinished) => act(IPC_CHANNELS.tasksFinishProject, id, isFinished),
  removeProject: (id) => act(IPC_CHANNELS.tasksRemoveProject, id),
  undo: (undoId) => ipcRenderer.invoke(IPC_CHANNELS.tasksUndo, undoId) as Promise<boolean>,
  onRequest: (listener) => subscribe(IPC_CHANNELS.tasksRequest, listener),
  windowControls: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.windowGetState) as Promise<WindowState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.windowStateChanged, listener)
  }
}

contextBridge.exposeInMainWorld('plumeTasks', api)
