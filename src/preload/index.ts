// Preload : seul pont entre le renderer (l'interface de la fenêtre et la palette)
// et le main. Il s'exécute isolé (contextIsolation) et sandboxé, et n'expose via
// contextBridge que le strict nécessaire : jamais ipcRenderer lui-même.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  IPC_CHANNELS,
  type PaletteRequest,
  type PlumeApi,
  type TabsState,
  type WindowState
} from '../shared/ipc'

// Donnée transportée par chaque message envoyé du main vers l'interface.
interface MainEvents {
  [IPC_CHANNELS.windowStateChanged]: WindowState
  [IPC_CHANNELS.tabsStateChanged]: TabsState
  [IPC_CHANNELS.paletteRequest]: PaletteRequest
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
  commands: {
    // L'identifiant et l'argument sont vérifiés par le main avant d'agir.
    run: (id, ...args) => {
      ipcRenderer.send(IPC_CHANNELS.commandsRun, id, ...args)
    }
  },
  tabs: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.tabsGetState) as Promise<TabsState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.tabsStateChanged, listener)
  },
  palette: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.paletteRequest, listener),
    close: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.paletteClose, openId)
    }
  }
}

contextBridge.exposeInMainWorld('plume', api)
