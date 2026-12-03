// Plume Mail côté main : les comptes Gmail (src/main/mail/accounts.ts), leur
// connexion (oauth.ts), la liste des fils de chaque page plume://mail et les
// messages IPC de cette page. Tout l'accès à Google se fait ici : la page ne
// reçoit que des données (fils, messages), jamais un jeton.
//
// Jetons : le jeton d'accès de chaque compte (une heure de validité) reste en
// mémoire et se renouvelle seul avec le jeton d'actualisation, enregistré
// chiffré. Si Google refuse ce dernier (invalid_grant : expiré, révoqué), le
// compte affiche « Reconnecter ».
//
// Fraîcheur : la page demande les changements toutes les 60 s tant qu'elle
// est affichée (refresh). Seul history.list de Gmail est appelé, depuis le
// dernier historyId de chaque compte ; la liste n'est relue que si quelque
// chose a changé, ou si Google ne garde plus cet historyId.

import { BrowserWindow, dialog, ipcMain, net, shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc'
import {
  isMailAccountId,
  isMailListQuery,
  isMailThreadRef,
  type MailAccount,
  type MailAccountId,
  type MailConnection,
  type MailErrorKind,
  type MailFolder,
  type MailList,
  type MailListQuery,
  type MailMessage,
  type MailResult,
  type MailState,
  type MailThread,
  type MailThreadRef
} from '../../shared/mail'
import { mergeThreads } from '../../shared/mail-list'
import { ignoreHistoryPrefix } from '../history'
import {
  mailWindowFromEvent,
  sendToInterfaces,
  sendToMailPages,
  windowFromEvent
} from '../ipc-guard'
import { getPanels } from '../panels'
import { isPrivateWindow } from '../private-window'
import { getTabManager } from '../tabs'
import {
  getMailAccount,
  getMailAccounts,
  getMailAccountsState,
  getMailClient,
  getRefreshToken,
  loadMailAccounts,
  onMailAccountsChange,
  removeMailAccount,
  saveMailAccount,
  setNeedsReconnect
} from './accounts'
import { createGmail, forgetGmailAccount } from './gmail'
import {
  AuthorizationCancelled,
  refreshAccessToken,
  revokeToken,
  startAuthorization,
  type Authorization
} from './oauth'
import { failureKind, MailFailure, type MailProvider } from './provider'
import { setupMailBackground } from './session'

// Fils demandés à chaque compte par page de la liste.
const PAGE_SIZE = 25
// Gmail renvoie au plus 500 fils par appel ; une liste rechargée en demande
// autant qu'elle en avait chargé, dans cette limite.
const MAX_PAGE_SIZE = 500
// Un jeton d'accès est renouvelé un peu avant son expiration.
const TOKEN_MARGIN_MS = 60 * 1000
// L'onglet de Google montre « Compte connecté » le temps de le lire, puis se ferme.
const CONSENT_CLOSE_DELAY_MS = 1500
// La page de retour reste hors de l'historique un moment après la connexion.
const HISTORY_IGNORE_DELAY_MS = 10 * 1000

// Libellés Gmail de chaque boîte.
const FOLDER_LABELS: Readonly<Record<MailFolder, readonly string[]>> = {
  inbox: ['INBOX'],
  unread: ['UNREAD'],
  sent: ['SENT'],
  all: []
}

const accessTokens = new Map<MailAccountId, { token: string; expiresAt: number }>()
const pendingTokens = new Map<MailAccountId, Promise<string>>()
// Dernier point de l'historique lu pour chaque compte.
const historyIds = new Map<MailAccountId, string>()

let connection: MailConnection = { isPending: false, error: null }
// Connexion en cours : la page de Google, et l'onglet où elle s'affiche.
let authorization: {
  auth: Authorization
  window: Electron.BrowserWindow
  page: Electron.WebContents | null
} | null = null

// Fils d'un compte chargés pour une page.
interface AccountListing {
  accountId: MailAccountId
  threads: MailThread[]
  nextPageToken: string | null
  // Nombre de pages chargées (défilement) : une liste rechargée en relit autant.
  pages: number
  error: MailErrorKind | null
}

// Liste affichée par une page de Plume Mail.
interface Listing {
  query: MailListQuery
  accounts: AccountListing[]
}

const listings = new WeakMap<Electron.WebContents, Listing>()

function mailState(): MailState {
  return { ...getMailAccountsState(), connection }
}

function notifyState(): void {
  sendToMailPages(IPC_CHANNELS.mailStateChanged, mailState())
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.mailAccountsStateChanged, getMailAccountsState())
  }
}

function setConnection(next: MailConnection): void {
  connection = next
  notifyState()
}

// Jeton d'accès d'un compte, renouvelé au besoin (un seul renouvellement à
// la fois par compte). forceRefresh : Google vient de refuser celui qu'on a.
async function accessToken(id: MailAccountId, forceRefresh: boolean): Promise<string> {
  const cached = accessTokens.get(id)
  if (!forceRefresh && cached && cached.expiresAt - TOKEN_MARGIN_MS > Date.now()) {
    return cached.token
  }
  let pending = pendingTokens.get(id)
  if (!pending) {
    pending = renewAccessToken(id).finally(() => {
      pendingTokens.delete(id)
    })
    pendingTokens.set(id, pending)
  }
  return pending
}

async function renewAccessToken(id: MailAccountId): Promise<string> {
  if (!net.isOnline()) throw new MailFailure('offline')
  const client = await getMailClient()
  if (!client) throw new MailFailure('noClient')
  const refreshToken = await getRefreshToken(id)
  if (!refreshToken) {
    setNeedsReconnect(id, true)
    throw new MailFailure('reconnect')
  }
  try {
    const tokens = await refreshAccessToken(client, refreshToken)
    accessTokens.set(id, { token: tokens.accessToken, expiresAt: tokens.expiresAt })
    setNeedsReconnect(id, false)
    return tokens.accessToken
  } catch (error) {
    if (failureKind(error) === 'reconnect') setNeedsReconnect(id, true)
    throw error
  }
}

function providerFor(account: MailAccount): MailProvider {
  return createGmail(account.id, account.email, (force) => accessToken(account.id, force))
}

function toMailList({ accounts }: Listing): MailList {
  return {
    threads: mergeThreads(
      accounts.map(({ threads, nextPageToken }) => ({ threads, hasMore: nextPageToken !== null }))
    ),
    hasMore: accounts.some(({ nextPageToken, error }) => nextPageToken !== null && error === null),
    errors: accounts.flatMap(({ accountId, error }) => (error ? [{ accountId, error }] : []))
  }
}

// Comptes concernés par une demande : un compte, ou tous.
function queryAccounts(query: MailListQuery): MailAccount[] {
  const accounts = getMailAccounts()
  return query.accountId === null ? accounts : accounts.filter(({ id }) => id === query.accountId)
}

// Lit les fils d'un compte depuis le début : la première page, ou autant de
// fils que la liste en avait déjà chargé. Le point de l'historique est lu
// d'abord : un changement arrivé pendant la lecture sera vu au prochain refresh.
async function loadAccount(query: MailListQuery, listing: AccountListing): Promise<void> {
  const account = getMailAccount(listing.accountId)
  if (!account) return
  if (account.needsReconnect) {
    listing.error = 'reconnect'
    return
  }
  try {
    const provider = providerFor(account)
    const { historyId } = await provider.getProfile()
    const page = await provider.listThreads({
      labelIds: FOLDER_LABELS[query.folder],
      search: query.search,
      pageToken: null,
      pageSize: Math.min(MAX_PAGE_SIZE, PAGE_SIZE * Math.max(1, listing.pages))
    })
    listing.threads = page.threads
    listing.nextPageToken = page.nextPageToken
    listing.pages = Math.max(1, listing.pages)
    listing.error = null
    if (historyId !== '') historyIds.set(account.id, historyId)
  } catch (error) {
    listing.error = failureKind(error)
  }
}

async function listFor(page: Electron.WebContents, query: MailListQuery): Promise<MailList> {
  const listing: Listing = {
    query,
    accounts: queryAccounts(query).map((account) => ({
      accountId: account.id,
      threads: [],
      nextPageToken: null,
      pages: 0,
      error: null
    }))
  }
  listings.set(page, listing)
  await Promise.all(listing.accounts.map((account) => loadAccount(query, account)))
  return toMailList(listing)
}

// Fils suivants : la page suivante de chaque compte qui en a encore.
async function moreFor(page: Electron.WebContents): Promise<MailList> {
  const listing = listings.get(page)
  if (!listing) return { threads: [], hasMore: false, errors: [] }
  await Promise.all(
    listing.accounts.map(async (item) => {
      const account = getMailAccount(item.accountId)
      if (!account || item.nextPageToken === null || item.error !== null) return
      try {
        const next = await providerFor(account).listThreads({
          labelIds: FOLDER_LABELS[listing.query.folder],
          search: listing.query.search,
          pageToken: item.nextPageToken,
          pageSize: PAGE_SIZE
        })
        const known = new Set(item.threads.map(({ id }) => id))
        item.threads.push(...next.threads.filter(({ id }) => !known.has(id)))
        item.nextPageToken = next.nextPageToken
        item.pages += 1
      } catch (error) {
        item.error = failureKind(error)
      }
    })
  )
  return toMailList(listing)
}

// Vrai si le compte a changé depuis le dernier chargement (ou s'il n'a pas
// pu être lu : on réessaie).
async function hasChanged(item: AccountListing): Promise<boolean> {
  const account = getMailAccount(item.accountId)
  const historyId = historyIds.get(item.accountId)
  if (!account || item.error !== null || historyId === undefined) return true
  try {
    const changes = await providerFor(account).changesSince(historyId)
    if ('tooOld' in changes) return true
    historyIds.set(account.id, changes.historyId)
    return changes.changed
  } catch (error) {
    item.error = failureKind(error)
    return false
  }
}

// Changements depuis le dernier chargement : la liste relue, ou null si rien
// n'a changé. Les comptes connectés ou retirés depuis comptent comme un changement.
async function refreshFor(page: Electron.WebContents): Promise<MailList | null> {
  const listing = listings.get(page)
  if (!listing) return null
  const expected = queryAccounts(listing.query).map(({ id }) => id)
  const current = listing.accounts.map(({ accountId }) => accountId)
  if (expected.join() !== current.join()) return listFor(page, listing.query)
  const errorsBefore = listing.accounts.map(({ error }) => error).join()
  const changed = await Promise.all(listing.accounts.map(hasChanged))
  const toReload = listing.accounts.filter((_item, index) => changed[index])
  if (toReload.length === 0) {
    const errorsAfter = listing.accounts.map(({ error }) => error).join()
    return errorsAfter === errorsBefore ? null : toMailList(listing)
  }
  await Promise.all(toReload.map((item) => loadAccount(listing.query, item)))
  return toMailList(listing)
}

async function messageFor(ref: MailThreadRef): Promise<MailResult<MailMessage>> {
  const account = getMailAccount(ref.accountId)
  if (!account) return { ok: false, error: 'unknown' }
  try {
    return { ok: true, value: await providerFor(account).readThread(ref.threadId) }
  } catch (error) {
    return { ok: false, error: failureKind(error) }
  }
}

// Page de Google qui refuse la connexion dans Plume (« Ce navigateur n'est
// peut-être pas sécurisé ») : on passe au navigateur du système.
function isGoogleRejection(address: string): boolean {
  try {
    const url = new URL(address)
    return (
      url.hostname === 'accounts.google.com' &&
      (url.pathname.includes('/rejected') || url.search.includes('disallowed_useragent'))
    )
  } catch {
    return false
  }
}

// Ferme l'onglet de la page de Google, sans le garder parmi les onglets fermés.
function closeConsentPage(window: Electron.BrowserWindow, page: Electron.WebContents | null): void {
  if (!page || page.isDestroyed() || window.isDestroyed()) return
  getTabManager(window)?.closePage(page, false)
}

// Repli : la page de consentement s'ouvre dans le navigateur du système, et
// l'onglet de Plume se ferme. Le serveur de retour attend toujours.
function openConsentInBrowser(): void {
  const current = authorization
  if (!current) return
  void shell.openExternal(current.auth.url)
  const { page } = current
  current.page = null
  closeConsentPage(current.window, page)
}

// Connecte un compte Gmail (ou reconnecte reconnectId) : la page de
// consentement de Google s'ouvre dans un nouvel onglet de l'espace affiché,
// dans son profil, où l'on est en général déjà connecté à Google. Sans
// identifiants du client, Paramètres > Mail s'ouvre à la place.
export async function connectMailAccount(
  window: Electron.BrowserWindow,
  reconnectId: MailAccountId | null = null
): Promise<void> {
  const tabs = getTabManager(window)
  if (!tabs || isPrivateWindow(window)) return
  const client = await getMailClient()
  if (!client) {
    getPanels(window)?.open('settings', null, 'mail')
    setConnection({ isPending: false, error: 'noClient' })
    return
  }
  authorization?.auth.cancel()
  const hint = reconnectId === null ? null : (getMailAccount(reconnectId)?.email ?? null)
  let auth: Authorization
  try {
    auth = await startAuthorization(client, hint)
  } catch {
    setConnection({ isPending: false, error: 'unknown' })
    return
  }
  const stopIgnoring = ignoreHistoryPrefix(`${auth.redirectOrigin}/`)
  const page = tabs.openFromMail(auth.url)
  const current: NonNullable<typeof authorization> = { auth, window, page }
  authorization = current
  setConnection({ isPending: true, error: null })
  page.on('did-navigate', (_event, url) => {
    if (authorization === current && isGoogleRejection(url)) openConsentInBrowser()
  })
  // Onglet de Google fermé avant la fin : la connexion est abandonnée.
  page.once('destroyed', () => {
    if (authorization === current && current.page === page) auth.cancel()
  })

  try {
    const tokens = await auth.result
    const { email } = await createGmail('', '', () =>
      Promise.resolve(tokens.accessToken)
    ).getProfile()
    if (email === '' || tokens.refreshToken === null) throw new MailFailure('unknown')
    const account = await saveMailAccount(email, tokens.refreshToken)
    if (!account) throw new MailFailure('encryption')
    accessTokens.set(account.id, { token: tokens.accessToken, expiresAt: tokens.expiresAt })
    setConnection({ isPending: false, error: null })
    // « Compte connecté », puis l'onglet se ferme et Plume Mail s'affiche.
    const shownPage = current.page
    current.page = null
    setTimeout(() => {
      closeConsentPage(window, shownPage)
      if (!window.isDestroyed()) getTabManager(window)?.openMail()
    }, CONSENT_CLOSE_DELAY_MS)
  } catch (error) {
    if (authorization === current || !(error instanceof AuthorizationCancelled)) {
      setConnection({
        isPending: false,
        error: error instanceof AuthorizationCancelled ? null : failureKind(error)
      })
    }
  } finally {
    if (authorization === current) authorization = null
    setTimeout(stopIgnoring, HISTORY_IGNORE_DELAY_MS)
  }
}

// Retire un compte après confirmation : son jeton est révoqué chez Google
// (l'accès disparaît de myaccount.google.com/permissions), puis effacé.
export async function removeMailAccountWithConfirm(
  window: Electron.BrowserWindow,
  id: MailAccountId
): Promise<void> {
  const account = getMailAccount(id)
  if (!account) return
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: `Retirer le compte ${account.email} de Plume Mail ?`,
    detail:
      "Plume Mail n'y aura plus accès : l'autorisation est révoquée chez Google. " +
      'Vos messages restent dans Gmail.',
    buttons: ['Annuler', 'Retirer le compte'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  if (response !== 1) return
  const token = await removeMailAccount(id)
  accessTokens.delete(id)
  historyIds.delete(id)
  forgetGmailAccount(id)
  const isRevoked = token !== null && (await revokeToken(token))
  if (!isRevoked && !window.isDestroyed()) {
    await dialog.showMessageBox(window, {
      type: 'info',
      message: 'Le compte est retiré de Plume Mail.',
      detail:
        "Google n'a pas pu être prévenu (hors ligne ?). Retirez l'accès de Plume Mail depuis " +
        'https://myaccount.google.com/permissions.',
      buttons: ['OK'],
      noLink: true
    })
  }
}

// « Plume Mail : actualiser » : les pages de Plume Mail de la fenêtre rechargent leur liste.
export function requestMailRefresh(window: Electron.BrowserWindow): void {
  sendToMailPages(IPC_CHANNELS.mailRefreshRequest, null, window)
}

// Vérifie qu'une demande vient d'une page de Plume Mail ; sinon, erreur.
function checkMailSender(event: Electron.IpcMainInvokeEvent): void {
  if (!mailWindowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
}

// À appeler une seule fois au démarrage, avant la première fenêtre.
export function setupMail(): void {
  loadMailAccounts()
  setupMailBackground()
  onMailAccountsChange(() => {
    // Les identifiants du client viennent d'être renseignés : l'erreur qui
    // les réclamait n'a plus lieu d'être.
    if (connection.error === 'noClient' && getMailAccountsState().hasClient) {
      connection = { isPending: false, error: null }
    }
    notifyState()
  })

  // Interfaces (paramètres, palette) : les comptes, sans jeton.
  ipcMain.handle(IPC_CHANNELS.mailAccountsGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return getMailAccountsState()
  })

  // Page de Plume Mail seulement.
  ipcMain.handle(IPC_CHANNELS.mailGetState, (event) => {
    checkMailSender(event)
    return mailState()
  })
  ipcMain.handle(IPC_CHANNELS.mailList, (event, query: unknown) => {
    checkMailSender(event)
    if (!isMailListQuery(query)) throw new Error('Demande invalide')
    return listFor(event.sender, query)
  })
  ipcMain.handle(IPC_CHANNELS.mailMore, (event) => {
    checkMailSender(event)
    return moreFor(event.sender)
  })
  ipcMain.handle(IPC_CHANNELS.mailRefresh, (event) => {
    checkMailSender(event)
    return refreshFor(event.sender)
  })
  ipcMain.handle(IPC_CHANNELS.mailMessage, (event, ref: unknown) => {
    checkMailSender(event)
    if (!isMailThreadRef(ref)) throw new Error('Demande invalide')
    return messageFor(ref)
  })
  // Messages sans réponse : ceux d'un autre émetteur sont ignorés.
  ipcMain.on(IPC_CHANNELS.mailAddAccount, (event) => {
    const window = mailWindowFromEvent(event)
    if (window) void connectMailAccount(window)
  })
  ipcMain.on(IPC_CHANNELS.mailReconnect, (event, id: unknown) => {
    const window = mailWindowFromEvent(event)
    if (window && isMailAccountId(id)) void connectMailAccount(window, id)
  })
  ipcMain.on(IPC_CHANNELS.mailOpenInBrowser, (event) => {
    if (mailWindowFromEvent(event)) openConsentInBrowser()
  })
  ipcMain.on(IPC_CHANNELS.mailOpenSettings, (event) => {
    const window = mailWindowFromEvent(event)
    if (window) getPanels(window)?.open('settings', null, 'mail')
  })
}
