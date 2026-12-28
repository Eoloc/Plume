// Preload de Plume Mail : seul pont entre la page plume://mail (dans un
// onglet) et le main. Comme celui de l'interface, il s'exécute isolé
// (contextIsolation) et sandboxé, et n'expose via contextBridge que l'API de
// Plume Mail, sous window.plumeMail : ni ipcRenderer, ni l'API de
// l'interface (window.plume). Le main vérifie de son côté que chaque message
// vient bien d'une page de Plume Mail (src/main/ipc-guard.ts).

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc'
import type {
  MailAccountFolders,
  MailApi,
  MailConversation,
  MailConversationChange,
  MailDiscovery,
  MailList,
  MailPageAction,
  MailResult,
  MailSendResult,
  MailState,
  MailUnreadCounts,
  MailUnsubscribeResult,
  MailUserFolder
} from '../shared/mail'

// Donnée transportée par chaque message envoyé du main vers la page.
interface MainEvents {
  [IPC_CHANNELS.mailStateChanged]: MailState
  [IPC_CHANNELS.mailRefreshRequest]: null
  [IPC_CHANNELS.mailListChanged]: MailList | null
  [IPC_CHANNELS.mailConversationChanged]: MailConversationChange
  [IPC_CHANNELS.mailAction]: MailPageAction
  [IPC_CHANNELS.mailLinkRequest]: string
  [IPC_CHANNELS.mailHoverLink]: string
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

const api: MailApi = {
  getState: () => ipcRenderer.invoke(IPC_CHANNELS.mailGetState) as Promise<MailState>,
  onStateChange: (listener) => subscribe(IPC_CHANNELS.mailStateChanged, listener),
  // La demande est vérifiée par le main avant d'appeler Gmail.
  list: (query) => ipcRenderer.invoke(IPC_CHANNELS.mailList, query) as Promise<MailList>,
  more: () => ipcRenderer.invoke(IPC_CHANNELS.mailMore) as Promise<MailList>,
  refresh: () => ipcRenderer.invoke(IPC_CHANNELS.mailRefresh) as Promise<MailList | null>,
  conversation: (ref) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailConversation, ref) as Promise<MailResult<MailConversation>>,
  olderMessages: () =>
    ipcRenderer.invoke(IPC_CHANNELS.mailOlderMessages) as Promise<MailResult<MailConversation>>,
  setCanGoBack: (canGoBack) => {
    ipcRenderer.send(IPC_CHANNELS.mailCanGoBack, canGoBack)
  },
  conversationClosed: () => {
    ipcRenderer.send(IPC_CHANNELS.mailConversationClosed)
  },
  setGrouping: (grouping) => {
    ipcRenderer.send(IPC_CHANNELS.mailSetGrouping, grouping)
  },
  image: (ref) => ipcRenderer.invoke(IPC_CHANNELS.mailImage, ref) as Promise<string | null>,
  download: (ref) => {
    ipcRenderer.send(IPC_CHANNELS.mailDownload, ref)
  },
  isRiskyArchive: (ref) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailRiskyArchive, ref) as Promise<boolean>,
  isKnownSender: (ref) => ipcRenderer.invoke(IPC_CHANNELS.mailKnownSender, ref) as Promise<boolean>,
  allowImageSender: (ref) => {
    ipcRenderer.send(IPC_CHANNELS.mailAllowImageSender, ref)
  },
  onLinkRequest: (listener) => subscribe(IPC_CHANNELS.mailLinkRequest, listener),
  // Le main n'ouvre que l'adresse qu'il vient de signaler à la page.
  openLink: (url) => {
    ipcRenderer.send(IPC_CHANNELS.mailOpenLink, url)
  },
  onHoverLink: (listener) => subscribe(IPC_CHANNELS.mailHoverLink, listener),
  unreadCounts: () =>
    ipcRenderer.invoke(IPC_CHANNELS.mailUnreadCounts) as Promise<MailUnreadCounts[] | null>,
  addAccount: (service) => {
    ipcRenderer.send(IPC_CHANNELS.mailAddAccount, service)
  },
  // Comptes IMAP (PLU-73) : le main vérifie l'adresse et la demande.
  discover: (email) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailDiscover, email) as Promise<MailDiscovery>,
  connectImap: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailConnectImap, request) as Promise<MailResult<null>>,
  openProviderPage: (id) => {
    ipcRenderer.send(IPC_CHANNELS.mailOpenProviderPage, id)
  },
  reconnect: (id) => {
    ipcRenderer.send(IPC_CHANNELS.mailReconnect, id)
  },
  openInBrowser: () => {
    ipcRenderer.send(IPC_CHANNELS.mailOpenInBrowser)
  },
  openSettings: () => {
    ipcRenderer.send(IPC_CHANNELS.mailOpenSettings)
  },
  onRefreshRequest: (listener) => subscribe(IPC_CHANNELS.mailRefreshRequest, listener),
  onListChange: (listener) => subscribe(IPC_CHANNELS.mailListChanged, listener),
  onConversationChange: (listener) => subscribe(IPC_CHANNELS.mailConversationChanged, listener),
  onAction: (listener) => subscribe(IPC_CHANNELS.mailAction, listener),
  // Chaque demande est vérifiée par le main (forme, tailles, messages du fil ouvert).
  modifyThreads: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailModifyThreads, request) as Promise<MailResult<null>>,
  modifyMessage: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailModifyMessage, request) as Promise<MailResult<null>>,
  send: (outgoing) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailSend, outgoing) as Promise<MailSendResult>,
  cancelSend: (sendId) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailCancelSend, sendId) as Promise<boolean>,
  saveDraft: (outgoing) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailSaveDraft, outgoing) as Promise<MailResult<string>>,
  deleteDraft: (ref) => {
    ipcRenderer.send(IPC_CHANNELS.mailDeleteDraft, ref)
  },
  unsubscribe: (ref) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailUnsubscribe, ref) as Promise<MailUnsubscribeResult>,
  // Dossiers (PLU-89) : chaque demande est vérifiée par le main.
  folders: (force) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailFolders, force) as Promise<MailAccountFolders[]>,
  fileThreads: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailFileThreads, request) as Promise<MailResult<null>>,
  changeFolder: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.mailChangeFolder, request) as Promise<
      MailResult<MailUserFolder | null>
    >
}

contextBridge.exposeInMainWorld('plumeMail', api)
