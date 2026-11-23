// Preload : seul pont entre le renderer (l'interface) et le main.
// Il s'exécute isolé (contextIsolation) et sandboxé, et n'expose via
// contextBridge que le strict nécessaire : jamais ipcRenderer lui-même.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS, type PlumeApi, type TabsState, type WindowState } from '../shared/ipc'

// Donnée transportée par chaque message envoyé du main vers l'interface.
interface MainEvents {
  [IPC_CHANNELS.windowStateChanged]: WindowState
  [IPC_CHANNELS.tabsStateChanged]: TabsState
}

// Abonne l'interface à un message du main et renvoie la fonction de désabonnement.
// On ne transmet que la donnée, pas l'objet event qui donne accès à ipcRenderer.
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

const api: PlumeApi = {
  windowControls: {
    minimize: () => {
      ipcRenderer.send(IPC_CHANNELS.windowMinimize)
    },
    toggleMaximize: () => {
      ipcRenderer.send(IPC_CHANNELS.windowToggleMaximize)
    },
    close: () => {
      ipcRenderer.send(IPC_CHANNELS.windowClose)
    },
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.windowGetState) as Promise<WindowState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.windowStateChanged, listener)
  },
  navigation: {
    go: (input) => {
      ipcRenderer.send(IPC_CHANNELS.navigationGo, input)
    },
    back: () => {
      ipcRenderer.send(IPC_CHANNELS.navigationBack)
    },
    forward: () => {
      ipcRenderer.send(IPC_CHANNELS.navigationForward)
    },
    reload: () => {
      ipcRenderer.send(IPC_CHANNELS.navigationReload)
    },
    stop: () => {
      ipcRenderer.send(IPC_CHANNELS.navigationStop)
    }
  },
  tabs: {
    create: (input) => {
      ipcRenderer.send(IPC_CHANNELS.tabsCreate, input)
    },
    close: (id) => {
      ipcRenderer.send(IPC_CHANNELS.tabsClose, id)
    },
    activate: (id) => {
      ipcRenderer.send(IPC_CHANNELS.tabsActivate, id)
    },
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.tabsGetState) as Promise<TabsState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.tabsStateChanged, listener)
  }
}

contextBridge.exposeInMainWorld('plume', api)
