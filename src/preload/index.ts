// Preload : seul pont entre le renderer (le cadre de la fenêtre, la barre, la
// palette et la page des paramètres) et le main. Il s'exécute isolé
// (contextIsolation) et sandboxé, et n'expose via contextBridge que le strict
// nécessaire : jamais ipcRenderer lui-même. Il n'est chargé que dans ces
// interfaces : les pages web n'y ont jamais accès.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Bounds } from '../shared/layout'
import {
  IPC_CHANNELS,
  type FrameState,
  type PaletteRequest,
  type PlumeApi,
  type SettingsPanelRequest,
  type TabsState,
  type WindowState
} from '../shared/ipc'
import type { Settings } from '../shared/settings'

// Donnée transportée par chaque message envoyé du main vers l'interface.
interface MainEvents {
  [IPC_CHANNELS.windowStateChanged]: WindowState
  [IPC_CHANNELS.tabsStateChanged]: TabsState
  [IPC_CHANNELS.paletteRequest]: PaletteRequest
  [IPC_CHANNELS.frameStateChanged]: FrameState
  [IPC_CHANNELS.framePageBounds]: Bounds
  [IPC_CHANNELS.settingsStateChanged]: Settings
  [IPC_CHANNELS.settingsPanelRequest]: SettingsPanelRequest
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
  },
  frame: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.frameGetState) as Promise<FrameState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.frameStateChanged, listener),
    applied: (revision) => {
      ipcRenderer.send(IPC_CHANNELS.frameApplied, revision)
    },
    onPageBounds: (listener) => subscribe(IPC_CHANNELS.framePageBounds, listener)
  },
  settings: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetState) as Promise<Settings>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.settingsStateChanged, listener)
  },
  settingsPanel: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.settingsPanelRequest, listener),
    close: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.settingsPanelClose, openId)
    }
  }
}

contextBridge.exposeInMainWorld('plume', api)
