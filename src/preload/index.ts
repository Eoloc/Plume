// Preload : seul pont entre le renderer (l'interface) et le main.
// Il s'exécute isolé (contextIsolation) et sandboxé, et n'expose via
// contextBridge que le strict nécessaire : jamais ipcRenderer lui-même.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS, type PlumeApi, type WindowState } from '../shared/ipc'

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
    onStateChange: (listener) => {
      // On ne transmet que l'état, pas l'objet event qui donne accès à ipcRenderer.
      const handler = (_event: IpcRendererEvent, state: WindowState): void => {
        listener(state)
      }
      ipcRenderer.on(IPC_CHANNELS.windowStateChanged, handler)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.windowStateChanged, handler)
      }
    }
  }
}

contextBridge.exposeInMainWorld('plume', api)
