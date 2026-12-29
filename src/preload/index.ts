// Preload : seul pont entre le renderer (le cadre de la fenêtre, la barre, la
// palette, la recherche dans la page, la bulle du zoom, celle des applications, la note rapide, les demandes d'autorisation, la liste
// des comptes sous un champ de connexion, le voile de l'aperçu d'un lien, le
// voile du panneau Plume Mail, le voile de dépôt d'un onglet sur la page, le ciel de l'accueil du matin, les pages d'erreur et les panneaux : paramètres, historique, favoris, téléchargements, bloqueur
// de publicités, menu des extensions) et le main. Il s'exécute isolé (contextIsolation) et
// sandboxé, et n'expose via contextBridge que le strict nécessaire : jamais
// ipcRenderer lui-même. Il n'est chargé que dans ces interfaces : les pages
// web n'y ont jamais accès (elles ont leur propre script, src/preload/web.ts,
// qui n'expose rien).

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { PageLayout } from '../shared/layout'
import {
  IPC_CHANNELS,
  type AutofillRequest,
  type DayOpeningRequest,
  type ErrorPageRequest,
  type FindRequest,
  type FrameState,
  type AppPanelRequest,
  type AppsBubbleRequest,
  type MediaMenuState,
  type PageMotionRequest,
  type PageDropRequest,
  type TabGhostRequest,
  type PageDropZone,
  type PaletteRequest,
  type PanelRequest,
  type PermissionPromptRequest,
  type PlumeApi,
  type PreviewRequest,
  type TabsState,
  type WindowState,
  type ZoomBubbleRequest
} from '../shared/ipc'
import type { AboutState } from '../shared/about'
import type { DayOpeningScene } from '../shared/day-opening'
import type { DefaultBrowserState } from '../shared/default-browser'
import type { AdblockState } from '../shared/adblock'
import type { ArchivedTab } from '../shared/archive'
import type { BookmarksState } from '../shared/bookmarks'
import type { ImportSource } from '../shared/browser-import'
import type { Download } from '../shared/downloads'
import type { ExtensionsState } from '../shared/extensions'
import type { HistoryEntry, HistoryList } from '../shared/history'
import type { MailAccountsState, MailCacheSize } from '../shared/mail'
import type { PasswordId, PasswordsState } from '../shared/passwords'
import type { SitePermissions } from '../shared/permissions'
import type { QuickNoteRequest } from '../shared/quick-note'
import type { QuickShortcutState } from '../shared/quick-shortcut'
import { systemWindowControlsStyle, type Settings } from '../shared/settings'
import type { SpellingChange } from '../shared/spelling'
import type { UpdateState } from '../shared/updates'
import type { VerificationState } from '../shared/user-verification'

// Donnée transportée par chaque message envoyé du main vers l'interface.
interface MainEvents {
  [IPC_CHANNELS.windowStateChanged]: WindowState
  [IPC_CHANNELS.trackpadScrollBegan]: null
  [IPC_CHANNELS.tabsStateChanged]: TabsState
  [IPC_CHANNELS.tabsMediaMenu]: MediaMenuState
  [IPC_CHANNELS.paletteRequest]: PaletteRequest
  [IPC_CHANNELS.frameStateChanged]: FrameState
  [IPC_CHANNELS.framePageLayout]: PageLayout
  [IPC_CHANNELS.settingsStateChanged]: Settings
  [IPC_CHANNELS.panelRequest]: PanelRequest
  [IPC_CHANNELS.archiveStateChanged]: ArchivedTab[]
  [IPC_CHANNELS.bookmarksStateChanged]: BookmarksState
  [IPC_CHANNELS.downloadsStateChanged]: Download[]
  [IPC_CHANNELS.findRequest]: FindRequest
  [IPC_CHANNELS.zoomBubbleRequest]: ZoomBubbleRequest
  [IPC_CHANNELS.appsBubbleRequest]: AppsBubbleRequest
  [IPC_CHANNELS.quickNoteRequest]: QuickNoteRequest
  [IPC_CHANNELS.spellingChanged]: SpellingChange
  [IPC_CHANNELS.quickCornerRequest]: boolean
  [IPC_CHANNELS.quickShortcutStateChanged]: QuickShortcutState
  [IPC_CHANNELS.permissionsStateChanged]: SitePermissions[]
  [IPC_CHANNELS.permissionPromptRequest]: PermissionPromptRequest
  [IPC_CHANNELS.previewRequest]: PreviewRequest
  [IPC_CHANNELS.appPanelRequest]: AppPanelRequest
  [IPC_CHANNELS.pageMotionRequest]: PageMotionRequest
  [IPC_CHANNELS.pageDropRequest]: PageDropRequest
  [IPC_CHANNELS.tabTearOutside]: boolean
  [IPC_CHANNELS.tabGhostRequest]: TabGhostRequest
  [IPC_CHANNELS.dayOpeningRequest]: DayOpeningRequest
  [IPC_CHANNELS.dayOpeningReveal]: boolean
  [IPC_CHANNELS.errorPageRequest]: ErrorPageRequest
  [IPC_CHANNELS.passwordsStateChanged]: PasswordsState
  [IPC_CHANNELS.passwordsCopied]: PasswordId
  [IPC_CHANNELS.passwordsHide]: null
  [IPC_CHANNELS.autofillRequest]: AutofillRequest
  [IPC_CHANNELS.adblockStateChanged]: AdblockState
  [IPC_CHANNELS.extensionsStateChanged]: ExtensionsState
  [IPC_CHANNELS.aboutStateChanged]: AboutState
  [IPC_CHANNELS.defaultBrowserStateChanged]: DefaultBrowserState
  [IPC_CHANNELS.updatesStateChanged]: UpdateState
  [IPC_CHANNELS.updatesMolt]: string
  [IPC_CHANNELS.mailAccountsStateChanged]: MailAccountsState
  [IPC_CHANNELS.mailNewMailSound]: null
  [IPC_CHANNELS.mailUnreadChanged]: number
  [IPC_CHANNELS.tasksLeftChanged]: number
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
    // Le preload, même sandboxé, connaît le système (process.platform) : la
    // barre en déduit le style des contrôles sans attendre le main.
    systemStyle: systemWindowControlsStyle(process.platform),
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
  haptics: {
    // Hors de macOS, rien ne part : le main n'a pas de module natif à appeler.
    perform:
      process.platform === 'darwin'
        ? (pattern) => {
            ipcRenderer.send(IPC_CHANNELS.hapticsPerform, pattern)
          }
        : () => undefined
  },
  trackpad: {
    onScrollBegan: (listener) => subscribe(IPC_CHANNELS.trackpadScrollBegan, listener)
  },
  commands: {
    // L'identifiant et l'argument sont vérifiés par le main avant d'agir.
    run: (id, ...args) => {
      ipcRenderer.send(IPC_CHANNELS.commandsRun, id, ...args)
    }
  },
  tabs: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.tabsGetState) as Promise<TabsState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.tabsStateChanged, listener),
    onMediaMenu: (listener) => subscribe(IPC_CHANNELS.tabsMediaMenu, listener)
  },
  palette: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.paletteRequest, listener),
    close: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.paletteClose, openId)
    },
    hidden: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.paletteHidden, openId)
    }
  },
  frame: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.frameGetState) as Promise<FrameState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.frameStateChanged, listener),
    applied: (revision) => {
      ipcRenderer.send(IPC_CHANNELS.frameApplied, revision)
    },
    onPageLayout: (listener) => subscribe(IPC_CHANNELS.framePageLayout, listener),
    // L'emplacement est vérifié par le main, qui ne l'accepte que de la barre.
    setAppsButton: (bounds) => {
      ipcRenderer.send(IPC_CHANNELS.frameAppsButton, bounds)
    },
    setAddress: (bounds) => {
      ipcRenderer.send(IPC_CHANNELS.frameAddress, bounds)
    },
    setTrigger: (bounds) => {
      ipcRenderer.send(IPC_CHANNELS.frameTrigger, bounds)
    },
    uncover: () => {
      ipcRenderer.send(IPC_CHANNELS.frameUncover)
    }
  },
  settings: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetState) as Promise<Settings>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.settingsStateChanged, listener)
  },
  panel: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.panelRequest, listener),
    close: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.panelClose, openId)
    }
  },
  history: {
    // La recherche est vérifiée par le main avant d'interroger l'historique.
    search: (text) =>
      ipcRenderer.invoke(IPC_CHANNELS.historySearch, text) as Promise<HistoryEntry[]>,
    list: (query) => ipcRenderer.invoke(IPC_CHANNELS.historyList, query) as Promise<HistoryList>
  },
  archive: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.archiveGetState) as Promise<ArchivedTab[]>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.archiveStateChanged, listener)
  },
  bookmarks: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.bookmarksGetState) as Promise<BookmarksState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.bookmarksStateChanged, listener)
  },
  downloads: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.downloadsGetState) as Promise<Download[]>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.downloadsStateChanged, listener)
  },
  find: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.findRequest, listener),
    hidden: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.findHidden, openId)
    }
  },
  zoomBubble: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.zoomBubbleRequest, listener),
    hidden: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.zoomBubbleHidden, openId)
    }
  },
  appsBubble: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.appsBubbleRequest, listener),
    release: () => {
      ipcRenderer.send(IPC_CHANNELS.appsBubbleRelease)
    },
    // Le geste est vérifié par le main, qui ne l'accepte que de la bulle.
    mouse: (mouse) => {
      ipcRenderer.send(IPC_CHANNELS.appsBubbleMouse, mouse)
    },
    hidden: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.appsBubbleHidden, openId)
    }
  },
  // Tout est vérifié par le main, qui ne l'accepte que de la note rapide.
  quickNote: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.quickNoteRequest, listener),
    ready: () => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteReady)
    },
    draft: (text) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteDraft, text)
    },
    close: () => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteClose)
    },
    closing: (text) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteClosing, text)
    },
    move: (at, rest) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteMove, at, rest)
    },
    drag: (pointer) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteDrag, pointer)
    },
    drop: (pointer) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteDrop, pointer)
    },
    docked: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteDocked, openId)
    },
    undock: (pointer) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteUndock, pointer)
    },
    landed: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteLanded, openId)
    },
    hidden: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteHidden, openId)
    },
    mouse: (mouse) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteMouse, mouse)
    },
    mouseThrough: (isThrough) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteMouseThrough, isThrough)
    },
    openLink: (url) => {
      ipcRenderer.send(IPC_CHANNELS.quickNoteOpenLink, url)
    },
    spelling: {
      onChange: (listener) => subscribe(IPC_CHANNELS.spellingChanged, listener),
      confirmFocus: () => {
        ipcRenderer.send(IPC_CHANNELS.spellingConfirmFocus)
      }
    }
  },
  quickCorner: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.quickCornerRequest, listener),
    hidden: () => {
      ipcRenderer.send(IPC_CHANNELS.quickCornerHidden)
    }
  },
  quickShortcut: {
    getState: () =>
      ipcRenderer.invoke(IPC_CHANNELS.quickShortcutGetState) as Promise<QuickShortcutState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.quickShortcutStateChanged, listener),
    record: (isRecording) => {
      ipcRenderer.send(IPC_CHANNELS.quickShortcutRecord, isRecording)
    }
  },
  permissions: {
    getState: () =>
      ipcRenderer.invoke(IPC_CHANNELS.permissionsGetState) as Promise<SitePermissions[]>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.permissionsStateChanged, listener)
  },
  permissionPrompt: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.permissionPromptRequest, listener),
    hidden: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.permissionPromptHidden, openId)
    }
  },
  preview: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.previewRequest, listener),
    revealed: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.previewRevealed, openId)
    },
    covered: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.previewCovered, openId)
    },
    hidden: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.previewHidden, openId)
    }
  },
  appPanel: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.appPanelRequest, listener),
    covered: (id) => {
      ipcRenderer.send(IPC_CHANNELS.appPanelCovered, id)
    },
    hidden: (id) => {
      ipcRenderer.send(IPC_CHANNELS.appPanelHidden, id)
    }
  },
  pageMotion: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.pageMotionRequest, listener),
    covered: (id) => {
      ipcRenderer.send(IPC_CHANNELS.pageMotionCovered, id)
    },
    done: (id) => {
      ipcRenderer.send(IPC_CHANNELS.pageMotionDone, id)
    },
    hidden: (id) => {
      ipcRenderer.send(IPC_CHANNELS.pageMotionHidden, id)
    }
  },
  pageDrop: {
    // L'onglet et la zone sont vérifiés par le main, qui ne répond qu'à la barre.
    zones: (id) => ipcRenderer.invoke(IPC_CHANNELS.pageDropZones, id) as Promise<PageDropZone[]>,
    hover: (hover) => {
      ipcRenderer.send(IPC_CHANNELS.pageDropHover, hover)
    },
    onRequest: (listener) => subscribe(IPC_CHANNELS.pageDropRequest, listener),
    hidden: (showId) => {
      ipcRenderer.send(IPC_CHANNELS.pageDropHidden, showId)
    }
  },
  tabTear: {
    // L'onglet est vérifié par le main, qui n'écoute que la barre.
    begin: (id, withSplit) => {
      ipcRenderer.send(IPC_CHANNELS.tabTearBegin, id, withSplit)
    },
    onOutside: (listener) => subscribe(IPC_CHANNELS.tabTearOutside, listener),
    drop: () => {
      ipcRenderer.send(IPC_CHANNELS.tabTearDrop)
    },
    end: () => {
      ipcRenderer.send(IPC_CHANNELS.tabTearEnd)
    }
  },
  tabGhost: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.tabGhostRequest, listener),
    hidden: (showId) => {
      ipcRenderer.send(IPC_CHANNELS.tabGhostHidden, showId)
    }
  },
  dayOpening: {
    // Le main ne répond qu'à la scène elle-même.
    getScene: () => ipcRenderer.invoke(IPC_CHANNELS.dayOpeningGetScene) as Promise<DayOpeningScene>,
    ready: () => {
      ipcRenderer.send(IPC_CHANNELS.dayOpeningReady)
    },
    leaving: (isQuick) => {
      ipcRenderer.send(IPC_CHANNELS.dayOpeningLeaving, isQuick)
    },
    done: () => {
      ipcRenderer.send(IPC_CHANNELS.dayOpeningDone)
    },
    onRequest: (listener) => subscribe(IPC_CHANNELS.dayOpeningRequest, listener),
    onReveal: (listener) => subscribe(IPC_CHANNELS.dayOpeningReveal, listener)
  },
  errorPage: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.errorPageRequest, listener)
  },
  browserImport: {
    getSources: () =>
      ipcRenderer.invoke(IPC_CHANNELS.browserImportSources) as Promise<ImportSource[]>
  },
  passwords: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.passwordsGetState) as Promise<PasswordsState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.passwordsStateChanged, listener),
    // L'identifiant est vérifié par le main, qui ne répond qu'à la page des paramètres.
    reveal: (id) => ipcRenderer.invoke(IPC_CHANNELS.passwordsReveal, id) as Promise<string | null>,
    onCopied: (listener) => subscribe(IPC_CHANNELS.passwordsCopied, listener),
    onHide: (listener) => subscribe(IPC_CHANNELS.passwordsHide, listener),
    getVerification: () =>
      ipcRenderer.invoke(IPC_CHANNELS.userVerificationGetState) as Promise<VerificationState>
  },
  autofill: {
    onRequest: (listener) => subscribe(IPC_CHANNELS.autofillRequest, listener),
    dismiss: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.autofillDismiss, openId)
    },
    hidden: (openId) => {
      ipcRenderer.send(IPC_CHANNELS.autofillHidden, openId)
    }
  },
  adblock: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.adblockGetState) as Promise<AdblockState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.adblockStateChanged, listener)
  },
  extensions: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.extensionsGetState) as Promise<ExtensionsState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.extensionsStateChanged, listener)
  },
  about: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.aboutGetState) as Promise<AboutState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.aboutStateChanged, listener)
  },
  defaultBrowser: {
    getState: () =>
      ipcRenderer.invoke(IPC_CHANNELS.defaultBrowserGetState) as Promise<DefaultBrowserState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.defaultBrowserStateChanged, listener)
  },
  updates: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.updatesGetState) as Promise<UpdateState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.updatesStateChanged, listener),
    onMolt: (listener) => subscribe(IPC_CHANNELS.updatesMolt, listener)
  },
  // Comptes de Plume Mail, sans jeton : la page plume://mail a son propre
  // preload (src/preload/mail.ts), qui n'expose que son API.
  mailAccounts: {
    getState: () =>
      ipcRenderer.invoke(IPC_CHANNELS.mailAccountsGetState) as Promise<MailAccountsState>,
    onStateChange: (listener) => subscribe(IPC_CHANNELS.mailAccountsStateChanged, listener),
    getCacheSize: () => ipcRenderer.invoke(IPC_CHANNELS.mailCacheSize) as Promise<MailCacheSize>,
    onNewMailSound: (listener) => subscribe(IPC_CHANNELS.mailNewMailSound, listener),
    getUnread: () => ipcRenderer.invoke(IPC_CHANNELS.mailUnreadGet) as Promise<number | null>,
    onUnreadChange: (listener) => subscribe(IPC_CHANNELS.mailUnreadChanged, listener)
  },
  tasksLeft: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.tasksGetLeft) as Promise<number>,
    onChange: (listener) => subscribe(IPC_CHANNELS.tasksLeftChanged, listener)
  }
}

contextBridge.exposeInMainWorld('plume', api)
