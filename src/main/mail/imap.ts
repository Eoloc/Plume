// Toute autre adresse que Gmail et Outlook (PLU-73), branchée à Plume Mail
// par l'interface de fournisseur (src/main/mail/provider.ts) : IMAP pour lire
// (ImapFlow), SMTP pour envoyer (Nodemailer), avec l'adresse et le mot de
// passe du compte (déchiffré seulement au moment de se connecter).
//
// Plume Mail parle la langue de Gmail : chaque message est présenté comme un
// message de Gmail (src/main/mail/imap-format.ts), et le résumé des fils, leur
// découpage en transferts (PLU-67) et le cache restent ceux de
// src/main/mail/gmail.ts. Correspondances :
// - dossiers : repérés par leurs attributs (RFC 6154 : \Sent, \Trash,
//   \Archive, \Drafts, \Junk), sinon par leurs noms courants (ImapFlow les
//   connaît dans de nombreuses langues : « Éléments envoyés », « Corbeille »…) ;
// - libellés : INBOX, SENT, TRASH (dossiers), UNREAD (sans \Seen), STARRED
//   (\Flagged) ; un dossier de l'utilisateur (PLU-89) : « # » et son chemin ;
// - dossiers de l'utilisateur (PLU-89) : LIST (avec STATUS pour les non lus),
//   sans la boîte de réception ni les boîtes spéciales ; un dossier ouvert est
//   indexé comme les autres, et ses messages rejoignent leurs fils ; classer,
//   c'est déplacer (MOVE). Un dossier n'est supprimé que vide : DELETE
//   effacerait ses mails pour de bon ;
// - fils : IMAP n'en a pas. Ils sont reconstruits (Message-ID, In-Reply-To,
//   References) sur la boîte de réception, Envoyés, Archive et Corbeille, à
//   partir d'un index local : en-têtes, extrait, drapeaux et dossiers des
//   messages les plus récents de chaque dossier (INDEX_BATCH, puis davantage
//   en faisant défiler). Il est enregistré chiffré (cache-store.ts) ; si
//   UIDVALIDITY change, le dossier est réindexé ;
// - archiver : déplacer vers Archive (créé s'il n'existe pas) ; supprimer :
//   vers la Corbeille ; restaurer : vers le dossier d'origine, mémorisé ;
// - fraîcheur : un compteur de changements (historyId) ; chaque regard lit
//   STATUS des dossiers suivis et ne relit que ceux qui ont bougé (CONDSTORE
//   s'il existe, sinon les drapeaux des messages indexés). En plus, IDLE sur
//   la boîte de réception prévient Plume dès qu'un mail arrive
//   (onImapActivity) ;
// - recherche : la syntaxe de Gmail traduite en SEARCH (imapSearch) ;
// - envoi : SMTP, puis une copie dans Envoyés (APPEND, \Seen), sauf si le
//   serveur l'y a déjà rangée (son Message-ID y est déjà) ;
// - brouillons : APPEND dans Brouillons (\Draft) ; un brouillon modifié est
//   remplacé (nouveau, puis l'ancien supprimé).
//
// Une seule connexion IMAP par compte, partagée, rouverte seule si elle
// tombe (veille du PC, changement de réseau) ; une coupure en cours d'appel
// est réessayée après un délai croissant. Aucune trace d'ImapFlow ni de
// Nodemailer n'est écrite (elles contiendraient LOGIN et AUTH) : seules les
// erreurs vont au journal, sans adresse ni contenu.

import { randomBytes, X509Certificate } from 'node:crypto'
import type { ConnectionOptions } from 'node:tls'
import { net } from 'electron'
import {
  ImapFlow,
  type FetchMessageObject,
  type ListResponse,
  type MessageStructureObject
} from 'imapflow'
import { createTransport } from 'nodemailer'
import type {
  MailAccountId,
  MailCategory,
  MailMessage,
  MailPart,
  MailServer,
  MailThread
} from '../../shared/mail'
import {
  classifyMessage,
  labelsOfCategory,
  type SenderKnowledge
} from '../../shared/mail-categories'
import { imapFolderId, imapFolderPath, imapFolders } from '../../shared/mail-folders'
import { threadOfPiece } from '../../shared/mail-forward'
import { emailAddress, splitAddresses, displayName } from '../../shared/mail-list'
import type { AddedMessage, IncomingMessage } from '../../shared/mail-live'
import { isUnverifiedSender } from '../../shared/mail-safety'
import {
  getImapPassword,
  getImapServer,
  getMailAccount,
  setNeedsReconnect,
  type ImapServer
} from './accounts'
import { readImapIndex, saveImapIndex } from './cache-store'
import { chosenCategory } from './category-choices'
import {
  cacheEntry,
  header,
  headerValues,
  piecesOf,
  shownMessages,
  summarize,
  type GmailThread
} from './gmail'
import {
  asGmailMessage,
  imapSearch,
  isBoxKey,
  isFolderBox,
  messageKey,
  messageLabels,
  messageLocalId,
  shortHash,
  threadIndex,
  type BoxKey,
  type BoxRole,
  type IndexedMessage,
  type Place
} from './imap-format'
import { logMailError } from './mail-log'
import type { ImapMethod } from './quota'
import {
  decodeCharset,
  decodeQuotedPrintable,
  findPartById,
  parseHeaders,
  parseMessage,
  partText,
  textPart,
  type MimePart
} from './mime-read'
import {
  MailFailure,
  UNREAD_PAGE_SIZE,
  type FoundMessage,
  type HistoryChanges,
  type MailProvider,
  type PartSource,
  type ProviderFolder,
  type ReplyHeaders,
  type ThreadContent,
  type ThreadPage,
  type UnreadInbox
} from './provider'
import { cachedThread, forgetThread, rememberThread } from './thread-cache'

// Messages indexés d'un dossier au départ, puis à chaque page de plus.
const INDEX_BATCH = 200
// Extrait lu pour chaque message (octets du début de son texte).
const SNIPPET_BYTES = 2048
// En-têtes lus pour l'index.
const INDEX_HEADERS = [
  'from',
  'to',
  'cc',
  'reply-to',
  'subject',
  'date',
  'message-id',
  'in-reply-to',
  'references',
  'list-unsubscribe',
  'auto-submitted',
  'authentication-results'
]
// Messages dont l'en-tête Auto-Submitted est relu d'un coup (index d'avant PLU-136).
const HEADER_BATCH = 500
// Une boîte clairsemée (Promotions…, PLU-136) ne fait indexer qu'autant de fois
// INDEX_BATCH messages par page : la suite vient en faisant défiler.
const MAX_CATEGORY_EXTENDS = 5
// Dossiers suivis par les regards (nouveaux mails, lus ailleurs…).
const WATCHED_BOXES: readonly BoxRole[] = ['inbox', 'sent']
// Dossiers dont on reconstruit les fils.
const THREAD_BOXES: readonly BoxRole[] = ['inbox', 'sent', 'archive', 'trash']
// Une liste relue moins de LIST_SYNC_GAP_MS après la précédente ne relit pas le serveur.
const LIST_SYNC_GAP_MS = 5 * 1000
// Changements gardés pour les regards (changesSince) ; au-delà, tout est relu.
const MAX_LOG = 200
// Pièces lues avec le message ouvert, au plus de cette taille chacune ;
// au-delà, relues à la demande.
const MAX_INLINE_BYTES = 2 * 1024 * 1024
// Messages bruts gardés en mémoire (pièces jointes lues à la demande).
const MAX_RAW_CACHED = 20
// Nouveaux essais après une coupure : délais croissants.
const RETRY_DELAYS_MS = [1000, 3000]
// Délais de connexion.
const CONNECTION_TIMEOUT_MS = 15 * 1000
// Messages trouvés par une recherche, au plus, par dossier.
const MAX_SEARCH_RESULTS = 200
// Taille d'un message envoyé (pièces jointes comprises), au plus.
const MAX_MESSAGE_BYTES = 35 * 1024 * 1024

// État d'un dossier dans l'index : son chemin, UIDVALIDITY, le prochain UID,
// le plus ancien UID indexé, s'il est indexé en entier, et ses compteurs au
// dernier regard (STATUS).
interface BoxState {
  path: string
  uidValidity: string
  uidNext: number
  oldest: number
  complete: boolean
  modseq: string | null
  messages: number
  unseen: number
}

// Changement noté pour les regards.
interface LogEntry {
  generation: number
  threadIds: string[]
  added: AddedMessage[]
}

interface ImapIndex {
  // Tiré au hasard à la création de l'index : un historyId d'un autre index
  // est « trop ancien ».
  epoch: string
  generation: number
  boxes: Partial<Record<BoxKey, BoxState>>
  messages: Map<string, IndexedMessage>
  log: LogEntry[]
}

// Connexion et index d'un compte.
interface Session {
  accountId: MailAccountId
  client: ImapFlow | null
  opening: Promise<ImapFlow> | null
  paths: Map<BoxRole, string> | null
  index: ImapIndex | null
  loading: Promise<ImapIndex> | null
  // Fils reconstruits (par message), recalculés quand l'index change.
  threads: Map<string, string> | null
  members: Map<string, IndexedMessage[]> | null
  // Adresses à qui le compte a déjà écrit (PLU-136), recalculées de même.
  recipients: Set<string> | null
  lastListSync: number
  syncing: Promise<void> | null
  raw: Map<string, Buffer>
  inboxTimer: ReturnType<typeof setTimeout> | null
}

const sessions = new Map<MailAccountId, Session>()
// Prévenus quand un serveur annonce un changement dans la boîte de réception (IDLE).
const activityListeners: ((accountId: MailAccountId) => void)[] = []

export function onImapActivity(listener: (accountId: MailAccountId) => void): void {
  activityListeners.push(listener)
}

function sessionOf(accountId: MailAccountId): Session {
  let session = sessions.get(accountId)
  if (!session) {
    session = {
      accountId,
      client: null,
      opening: null,
      paths: null,
      index: null,
      loading: null,
      threads: null,
      members: null,
      recipients: null,
      lastListSync: 0,
      syncing: null,
      raw: new Map(),
      inboxTimer: null
    }
    sessions.set(accountId, session)
  }
  return session
}

// Ferme la connexion d'un compte et oublie son index en mémoire (compte
// retiré, ou reconnecté avec un nouveau mot de passe).
export function forgetImapAccount(accountId: MailAccountId): void {
  const session = sessions.get(accountId)
  if (!session) return
  sessions.delete(accountId)
  if (session.inboxTimer !== null) clearTimeout(session.inboxTimer)
  const client = session.client
  session.client = null
  client?.close()
}

// Ferme la connexion d'un compte (mot de passe changé) sans oublier son index.
export function closeImapConnection(accountId: MailAccountId): void {
  const session = sessions.get(accountId)
  if (!session) return
  const client = session.client
  session.client = null
  session.opening = null
  client?.close()
}

// ----- Erreurs -----

const CERTIFICATE_ERRORS = new Set([
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_UNTRUSTED',
  'CERT_REVOKED'
])

// Pourquoi une connexion (IMAP ou SMTP) a échoué, en erreur de Plume Mail.
export function imapFailure(error: unknown): MailFailure {
  if (error instanceof MailFailure) return error
  const fields = (typeof error === 'object' && error !== null ? error : {}) as Record<
    string,
    unknown
  >
  const code = typeof fields['code'] === 'string' ? fields['code'] : ''
  const message = error instanceof Error ? error.message : String(error)
  const responseCode =
    typeof fields['serverResponseCode'] === 'string' ? fields['serverResponseCode'] : ''
  const responseNumber = typeof fields['responseCode'] === 'number' ? fields['responseCode'] : 0
  const detail = `${code} ${responseCode} ${message}`.trim().slice(0, 300)
  if (/login is disabled/i.test(message)) return new MailFailure('oauthOnly', detail)
  if (
    fields['authenticationFailed'] === true ||
    code === 'EAUTH' ||
    responseCode === 'AUTHENTICATIONFAILED'
  )
    return new MailFailure('badCredentials', detail)
  if (CERTIFICATE_ERRORS.has(code) || /certificate/i.test(message))
    return new MailFailure('badCertificate', detail)
  if (fields['tlsFailed'] === true || /STARTTLS/i.test(message))
    return new MailFailure('insecureServer', detail)
  if (responseCode === 'OVERQUOTA' || /quota|mailbox (is )?full/i.test(message))
    return new MailFailure('mailboxFull', detail)
  if (
    code === 'EENVELOPE' ||
    code === 'EMESSAGE' ||
    (responseNumber >= 500 && responseNumber < 600)
  ) {
    const failure = new MailFailure('sendRefused', detail)
    const response = typeof fields['response'] === 'string' ? fields['response'] : message
    failure.reason = response.replace(/^\d{3}[\s-](\d\.\d\.\d+\s)?/, '').slice(0, 200)
    return failure
  }
  if (!net.isOnline()) return new MailFailure('offline', detail)
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EDNS')
    return new MailFailure('serverNotFound', detail)
  if (
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ESOCKET' ||
    code === 'ECONNECTION' ||
    code === 'NoConnection' ||
    /connection|socket|timeout/i.test(message)
  )
    return new MailFailure('unavailable', detail)
  return new MailFailure('unknown', detail)
}

// Vrai pour une coupure de connexion, qu'un nouvel essai peut régler.
const isTransient = (failure: MailFailure): boolean =>
  failure.kind === 'unavailable' || failure.kind === 'offline'

// ----- Connexion -----

// Options TLS : le certificat épinglé de Proton Mail Bridge en local (seul
// cas où un certificat auto-signé est accepté), sinon la vérification
// habituelle de Node.
export function tlsOptions(server: MailServer, certificate: string | null): ConnectionOptions {
  if (certificate === null || server.host !== '127.0.0.1') return {}
  const fingerprint = new X509Certificate(certificate).fingerprint256
  return {
    ca: [certificate],
    checkServerIdentity: (_host, peer) =>
      peer.fingerprint256 === fingerprint
        ? undefined
        : new Error('Le certificat de Proton Mail Bridge a changé')
  }
}

function newClient(settings: ImapServer, password: string): ImapFlow {
  const client = new ImapFlow({
    host: settings.imap.host,
    port: settings.imap.port,
    secure: settings.imap.security === 'tls',
    doSTARTTLS: settings.imap.security === 'starttls',
    auth: { user: settings.username, pass: password },
    tls: tlsOptions(settings.imap, settings.certificate),
    logger: false,
    emitLogs: false,
    clientInfo: { name: 'Plume' },
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: CONNECTION_TIMEOUT_MS
  })
  // Sans écouteur, une erreur de la socket arrêterait Plume.
  client.on('error', () => undefined)
  return client
}

// Vérifie l'adresse, le mot de passe et les serveurs avant d'enregistrer un
// compte : connexion IMAP, puis connexion SMTP authentifiée, sans rien envoyer.
export async function testImapAccount(settings: ImapServer, password: string): Promise<void> {
  const client = newClient(settings, password)
  try {
    await client.connect()
  } catch (error) {
    client.close()
    throw imapFailure(error)
  }
  await client.logout().catch(() => undefined)
  const transport = smtpTransport(settings, password)
  try {
    await transport.verify()
  } catch (error) {
    throw imapFailure(error)
  } finally {
    transport.close()
  }
}

function smtpTransport(settings: ImapServer, password: string): ReturnType<typeof createTransport> {
  return createTransport({
    host: settings.smtp.host,
    port: settings.smtp.port,
    secure: settings.smtp.security === 'tls',
    requireTLS: settings.smtp.security === 'starttls',
    auth: { user: settings.username, pass: password },
    tls: tlsOptions(settings.smtp, settings.certificate),
    logger: false,
    debug: false,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: CONNECTION_TIMEOUT_MS,
    socketTimeout: 60 * 1000
  })
}

// Réglages et mot de passe d'un compte ; à reconnecter si illisibles.
async function credentials(
  accountId: MailAccountId
): Promise<{ settings: ImapServer; password: string }> {
  const settings = getImapServer(accountId)
  const password = await getImapPassword(accountId)
  if (!settings || password === null) throw new MailFailure('reconnect')
  return { settings, password }
}

// Dossiers du compte par rôle (attributs RFC 6154, ou noms courants).
function boxPaths(list: readonly ListResponse[]): Map<BoxRole, string> {
  const paths = new Map<BoxRole, string>()
  const byUse: Record<string, BoxRole> = {
    '\\Sent': 'sent',
    '\\Trash': 'trash',
    '\\Archive': 'archive',
    '\\Drafts': 'drafts',
    '\\Junk': 'junk'
  }
  for (const box of list) {
    if (box.path.toUpperCase() === 'INBOX') paths.set('inbox', box.path)
    const role = box.specialUse === undefined ? undefined : byUse[box.specialUse]
    // Les attributs du serveur passent avant un nom reconnu.
    if (role !== undefined && (!paths.has(role) || box.specialUseSource === 'extension')) {
      paths.set(role, box.path)
    }
  }
  if (!paths.has('inbox')) paths.set('inbox', 'INBOX')
  return paths
}

// La connexion du compte, ouverte au besoin (une seule ouverture à la fois).
async function connection(session: Session): Promise<ImapFlow> {
  if (session.client?.usable) return session.client
  if (!session.opening) {
    session.opening = (async () => {
      const { settings, password } = await credentials(session.accountId)
      const client = newClient(settings, password)
      try {
        await client.connect()
      } catch (error) {
        client.close()
        throw imapFailure(error)
      }
      client.on('close', () => {
        if (session.client === client) session.client = null
      })
      // Nouveau mail pendant IDLE : Plume regarde le compte tout de suite.
      client.on('exists', (data: { path?: string }) => {
        if (data.path === session.paths?.get('inbox')) {
          for (const listener of activityListeners) listener(session.accountId)
        }
      })
      if (!session.paths) session.paths = boxPaths(await client.list())
      session.client = client
      return client
    })().finally(() => {
      session.opening = null
    })
  }
  return session.opening
}

// Revient sur la boîte de réception un peu après la dernière action : ImapFlow
// s'y met en IDLE, et le serveur prévient dès qu'un mail arrive.
function backToInbox(session: Session): void {
  if (session.inboxTimer !== null) clearTimeout(session.inboxTimer)
  session.inboxTimer = setTimeout(() => {
    session.inboxTimer = null
    const client = session.client
    const inbox = session.paths?.get('inbox')
    if (!client?.usable || inbox === undefined) return
    const current = client.mailbox === false ? '' : client.mailbox.path
    if (current === inbox) return
    void client
      .getMailboxLock(inbox)
      .then((lock) => {
        lock.release()
      })
      .catch(() => undefined)
  }, 2000)
}

// Note une erreur dans le journal de Plume Mail (sans adresse ni contenu).
function logImap(
  accountId: MailAccountId,
  method: ImapMethod,
  reason: string,
  attempt: number,
  delayMs: number | null = null
): void {
  logMailError(accountId, { method, status: 0, reason, attempt, delayMs, spent: 0 })
}

// Exécute fn avec la connexion, réessaie après une coupure, et note l'erreur.
async function withClient<T>(
  session: Session,
  what: ImapMethod,
  fn: (client: ImapFlow) => Promise<T>
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const client = await connection(session)
      const result = await fn(client)
      backToInbox(session)
      return result
    } catch (error) {
      const failure = imapFailure(error)
      if (failure.kind === 'badCredentials') {
        // Mot de passe changé ou révoqué : le compte affiche « Reconnecter »,
        // et n'est plus interrogé (le serveur pourrait bloquer l'adresse).
        setNeedsReconnect(session.accountId, true)
        throw new MailFailure('reconnect', failure.message)
      }
      const delay = RETRY_DELAYS_MS[attempt]
      if (!isTransient(failure) || delay === undefined) {
        logImap(session.accountId, what, failure.kind, attempt + 1)
        throw failure
      }
      logImap(session.accountId, what, failure.kind, attempt + 1, delay)
      closeImapConnection(session.accountId)
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}

// Chemin d'un dossier ; créé s'il manque et que create le permet (Archive,
// Corbeille, Brouillons). Un dossier de l'utilisateur porte son chemin.
async function boxPath(
  session: Session,
  client: ImapFlow,
  role: BoxKey,
  create = false
): Promise<string | null> {
  if (isFolderBox(role)) return role.slice(1)
  const known = session.paths?.get(role)
  if (known !== undefined) return known
  if (!create) return null
  const name = role === 'archive' ? 'Archive' : role === 'trash' ? 'Trash' : 'Drafts'
  const created = await client.mailboxCreate(name).catch(() => null)
  const path = created?.path ?? name
  session.paths?.set(role, path)
  return path
}

// ----- Index -----

function emptyIndex(): ImapIndex {
  return {
    epoch: randomBytes(4).toString('hex'),
    generation: 0,
    boxes: {},
    messages: new Map(),
    log: []
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

// Index relu du disque, vérifié ; un index vide s'il est absent ou illisible.
function parseIndex(data: unknown): ImapIndex {
  if (!isRecord(data) || data['version'] !== 1) return emptyIndex()
  const index = emptyIndex()
  if (typeof data['epoch'] === 'string') index.epoch = data['epoch']
  if (typeof data['generation'] === 'number') index.generation = data['generation']
  const boxes = isRecord(data['boxes']) ? data['boxes'] : {}
  for (const [role, box] of Object.entries(boxes)) {
    if (
      !isBoxKey(role) ||
      !isRecord(box) ||
      typeof box['path'] !== 'string' ||
      typeof box['uidValidity'] !== 'string'
    )
      continue
    index.boxes[role] = {
      path: box['path'],
      uidValidity: box['uidValidity'],
      uidNext: Number(box['uidNext']) || 0,
      oldest: Number(box['oldest']) || 0,
      complete: box['complete'] === true,
      modseq: typeof box['modseq'] === 'string' ? box['modseq'] : null,
      messages: Number(box['messages']) || 0,
      unseen: Number(box['unseen']) || 0
    }
  }
  const messages = Array.isArray(data['messages']) ? data['messages'] : []
  for (const item of messages) {
    if (!isRecord(item) || typeof item['id'] !== 'string' || typeof item['key'] !== 'string')
      continue
    const text = (name: string): string => (typeof item[name] === 'string' ? item[name] : '')
    const places = (Array.isArray(item['places']) ? item['places'] : []).filter(
      (place): place is Place =>
        isRecord(place) &&
        isBoxKey(place['box']) &&
        typeof place['uid'] === 'number' &&
        (place['from'] === undefined || isBoxKey(place['from']))
    )
    if (places.length === 0) continue
    index.messages.set(item['id'], {
      id: item['id'],
      key: item['key'],
      messageId: text('messageId'),
      inReplyTo: text('inReplyTo'),
      references: text('references'),
      subject: text('subject'),
      from: text('from'),
      to: text('to'),
      cc: text('cc'),
      replyTo: text('replyTo'),
      date: Number(item['date']) || 0,
      snippet: text('snippet'),
      listUnsubscribe: item['listUnsubscribe'] === true,
      autoSubmitted: typeof item['autoSubmitted'] === 'string' ? item['autoSubmitted'] : null,
      authenticationResults: Array.isArray(item['authenticationResults'])
        ? item['authenticationResults'].filter((value) => typeof value === 'string')
        : [],
      seen: item['seen'] === true,
      flagged: item['flagged'] === true,
      draft: item['draft'] === true,
      places
    })
  }
  return index
}

function indexData(index: ImapIndex): unknown {
  return {
    version: 1,
    epoch: index.epoch,
    generation: index.generation,
    boxes: index.boxes,
    messages: [...index.messages.values()],
    // Le journal des changements ne sert qu'aux regards de cette session.
    log: []
  }
}

async function loadIndex(session: Session): Promise<ImapIndex> {
  if (session.index) return session.index
  if (!session.loading) {
    session.loading = readImapIndex(session.accountId).then((data) => {
      session.index ??= parseIndex(data)
      return session.index
    })
  }
  return session.loading
}

// L'index a changé : les fils seront recalculés, et l'index enregistré.
function indexChanged(session: Session): void {
  session.threads = null
  session.members = null
  session.recipients = null
  const index = session.index
  if (index) saveImapIndex(session.accountId, () => indexData(index))
}

// Fils de l'index : identifiant du fil de chaque message, et messages de
// chaque fil (du plus ancien au plus récent).
function threadsOf(
  session: Session,
  index: ImapIndex
): {
  threads: Map<string, string>
  members: Map<string, IndexedMessage[]>
} {
  if (session.threads && session.members) {
    return { threads: session.threads, members: session.members }
  }
  const messages = [...index.messages.values()].filter((message) =>
    message.places.some(({ box }) => isFolderBox(box) || THREAD_BOXES.includes(box))
  )
  const threads = threadIndex(messages)
  const members = new Map<string, IndexedMessage[]>()
  for (const message of [...messages].sort((a, b) => a.date - b.date)) {
    const thread = threads.get(message.id)
    if (thread === undefined) continue
    members.set(thread, [...(members.get(thread) ?? []), message])
  }
  session.threads = threads
  session.members = members
  return { threads, members }
}

// Adresses à qui le compte a déjà écrit, d'après les messages envoyés de l'index.
function recipientsOf(session: Session, index: ImapIndex): ReadonlySet<string> {
  session.recipients ??= new Set(
    [...index.messages.values()]
      .filter(({ places }) => places.some(({ box }) => box === 'sent'))
      .flatMap(({ to, cc }) => [...splitAddresses(to), ...splitAddresses(cc)])
      .map(emailAddress)
  )
  return session.recipients
}

// Message de l'index à cet emplacement.
function messageAt(index: ImapIndex, box: BoxKey, uid: number): IndexedMessage | undefined {
  for (const message of index.messages.values()) {
    if (message.places.some((place) => place.box === box && place.uid === uid)) return message
  }
  return undefined
}

// Retire un emplacement ; un message qui n'en a plus quitte l'index.
function removePlace(index: ImapIndex, message: IndexedMessage, box: BoxKey, uid: number): void {
  message.places = message.places.filter((place) => !(place.box === box && place.uid === uid))
  if (message.places.length === 0) index.messages.delete(message.id)
}

// Extrait du texte d'un message, d'après sa structure et le début de sa partie de texte.
function textPartOf(structure: MessageStructureObject | undefined): MessageStructureObject | null {
  if (!structure) return null
  const walk = (node: MessageStructureObject, type: string): MessageStructureObject | null => {
    if (node.childNodes) {
      for (const child of node.childNodes) {
        const found = walk(child, type)
        if (found) return found
      }
      return null
    }
    return node.type.toLowerCase() === type && node.disposition !== 'attachment' ? node : null
  }
  return walk(structure, 'text/plain') ?? walk(structure, 'text/html')
}

function snippetText(bytes: Buffer, node: MessageStructureObject): string {
  const encoding = (node.encoding ?? '').toLowerCase()
  // Début d'un contenu en base64 : coupé à un multiple de 4 caractères.
  const base64 = bytes.toString('latin1').replace(/[^A-Za-z0-9+/]/g, '')
  const decoded =
    encoding === 'base64'
      ? Buffer.from(base64.slice(0, base64.length - (base64.length % 4)), 'base64')
      : encoding === 'quoted-printable'
        ? decodeQuotedPrintable(bytes.toString('latin1'))
        : bytes
  let text = decodeCharset(decoded, node.parameters?.['charset'] ?? 'utf-8')
  if (node.type.toLowerCase() === 'text/html') {
    text = text
      .replace(/<(style|script|head)[\s\S]*?(<\/\1>|$)/gi, ' ')
      .replace(/<[^>]*>?/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/g, "'")
  }
  return text.replace(/�/g, '').replace(/\s+/g, ' ').trim().slice(0, 200)
}

// Indexe des messages d'un dossier (déjà ouvert) : en-têtes, drapeaux,
// structure, puis le début de leur texte (extrait). range : des UID.
async function indexMessages(
  client: ImapFlow,
  index: ImapIndex,
  role: BoxKey,
  uidValidity: string,
  range: string,
  bySequence = false
): Promise<IndexedMessage[]> {
  const fetched = await client.fetchAll(
    range,
    { uid: true, flags: true, internalDate: true, headers: INDEX_HEADERS, bodyStructure: true },
    { uid: !bySequence }
  )
  // Début du texte de chaque message, par partie (« 1 », « 1.1 »…).
  const textNodes = new Map<number, MessageStructureObject>()
  const byPart = new Map<string, number[]>()
  for (const item of fetched) {
    const node = textPartOf(item.bodyStructure)
    if (!node) continue
    textNodes.set(item.uid, node)
    const key = node.part ?? '1'
    byPart.set(key, [...(byPart.get(key) ?? []), item.uid])
  }
  const snippets = new Map<number, string>()
  for (const [key, uids] of byPart) {
    const parts = await client
      .fetchAll(
        uids.join(','),
        { uid: true, bodyParts: [{ key, start: 0, maxLength: SNIPPET_BYTES }] },
        { uid: true }
      )
      .catch((): FetchMessageObject[] => [])
    for (const item of parts) {
      const node = textNodes.get(item.uid)
      const bytes = item.bodyParts ? [...item.bodyParts.values()][0] : undefined
      if (node && bytes) snippets.set(item.uid, snippetText(bytes, node))
    }
  }
  const added: IndexedMessage[] = []
  for (const item of fetched) {
    const headers = parseHeaders(item.headers?.toString('utf8') ?? '')
    const value = (name: string): string =>
      headers.find((entry) => entry.name.toLowerCase() === name)?.value ?? ''
    const key = messageKey(value('message-id'), `${role}:${uidValidity}:${String(item.uid)}`)
    const id = messageLocalId(key)
    const flags = item.flags ?? new Set<string>()
    const dateHeader = Date.parse(value('date'))
    const internal = item.internalDate ? new Date(item.internalDate).getTime() : NaN
    const date = Number.isNaN(internal) ? (Number.isNaN(dateHeader) ? 0 : dateHeader) : internal
    const place: Place = { box: role, uid: item.uid }
    const known = index.messages.get(id)
    if (known) {
      if (!known.places.some((other) => other.box === role && other.uid === item.uid)) {
        // Un message déplacé garde son dossier d'origine (corbeille).
        const origin =
          role === 'trash' ? known.places.find(({ box }) => box !== 'trash') : undefined
        known.places = [
          ...known.places.filter((other) => other.box !== role),
          origin ? { ...place, from: origin.box } : place
        ]
      }
      known.seen = flags.has('\\Seen')
      known.flagged = flags.has('\\Flagged')
      known.autoSubmitted ??= value('auto-submitted')
      continue
    }
    const message: IndexedMessage = {
      id,
      key,
      messageId: value('message-id'),
      inReplyTo: value('in-reply-to'),
      references: value('references'),
      subject: value('subject'),
      from: value('from'),
      to: value('to'),
      cc: value('cc'),
      replyTo: value('reply-to'),
      date,
      snippet: snippets.get(item.uid) ?? '',
      listUnsubscribe: value('list-unsubscribe') !== '',
      autoSubmitted: value('auto-submitted'),
      authenticationResults: headers
        .filter((entry) => entry.name.toLowerCase() === 'authentication-results')
        .map((entry) => entry.value),
      seen: flags.has('\\Seen'),
      flagged: flags.has('\\Flagged'),
      draft: flags.has('\\Draft'),
      places: [place]
    }
    index.messages.set(id, message)
    added.push(message)
  }
  return added
}

// Lit l'en-tête Auto-Submitted des messages d'un dossier (déjà ouvert) indexés
// avant PLU-136, une fois pour toutes ; renvoie ceux qui l'ont.
async function readAutoSubmitted(
  client: ImapFlow,
  index: ImapIndex,
  role: BoxKey
): Promise<string[]> {
  const waiting = new Map<number, IndexedMessage>()
  for (const message of index.messages.values()) {
    if (message.autoSubmitted !== null) continue
    for (const { box, uid } of message.places) if (box === role) waiting.set(uid, message)
  }
  const found: string[] = []
  const uids = [...waiting.keys()]
  for (let start = 0; start < uids.length; start += HEADER_BATCH) {
    const batch = uids.slice(start, start + HEADER_BATCH)
    const fetched = await client.fetchAll(
      batch.join(','),
      { uid: true, headers: ['auto-submitted'] },
      { uid: true }
    )
    for (const uid of batch) {
      const message = waiting.get(uid)
      if (message) message.autoSubmitted = ''
    }
    for (const item of fetched) {
      const message = waiting.get(item.uid)
      const value = parseHeaders(item.headers?.toString('utf8') ?? '')[0]?.value ?? ''
      if (!message || value === '') continue
      message.autoSubmitted = value
      found.push(message.id)
    }
  }
  return found
}

const uidsFrom = (uids: number[] | false | undefined, min: number): number[] =>
  (uids === false || uids === undefined ? [] : uids)
    .filter((uid) => uid >= min)
    .sort((a, b) => a - b)

// Met un dossier à jour dans l'index : nouveaux messages, messages
// supprimés, drapeaux. Réindexé en entier si UIDVALIDITY a changé. Renvoie
// les messages ajoutés (sauf à la première lecture du dossier) et les
// identifiants des messages qui ont changé.
async function syncBox(
  session: Session,
  client: ImapFlow,
  index: ImapIndex,
  role: BoxKey
): Promise<{ added: IndexedMessage[]; changed: Set<string> }> {
  const path = await boxPath(session, client, role)
  const changed = new Set<string>()
  if (path === null) return { added: [], changed }
  const lock = await client.getMailboxLock(path)
  try {
    const mailbox = client.mailbox
    if (mailbox === false) return { added: [], changed }
    const uidValidity = mailbox.uidValidity.toString()
    let state = index.boxes[role]
    const modseq = mailbox.highestModseq?.toString() ?? null
    if (!state || state.uidValidity !== uidValidity || state.path !== path) {
      // Première lecture (ou dossier renouvelé) : les INDEX_BATCH plus récents.
      for (const message of [...index.messages.values()]) {
        for (const place of message.places.filter(({ box }) => box === role)) {
          changed.add(message.id)
          removePlace(index, message, role, place.uid)
        }
      }
      state = {
        path,
        uidValidity,
        uidNext: mailbox.uidNext,
        oldest: mailbox.uidNext,
        complete: mailbox.exists <= INDEX_BATCH,
        modseq,
        messages: mailbox.exists,
        unseen: 0
      }
      index.boxes[role] = state
      if (mailbox.exists > 0) {
        const start = Math.max(1, mailbox.exists - INDEX_BATCH + 1)
        const added = await indexMessages(
          client,
          index,
          role,
          uidValidity,
          `${String(start)}:*`,
          true
        )
        for (const message of added) changed.add(message.id)
        const uids = [...index.messages.values()].flatMap(({ places }) =>
          places.filter(({ box }) => box === role).map(({ uid }) => uid)
        )
        state.oldest = uids.length > 0 ? Math.min(...uids) : mailbox.uidNext
      }
      return { added: [], changed }
    }
    let added: IndexedMessage[] = []
    // Nouveaux messages (n:* donne au moins le dernier : il est filtré).
    if (mailbox.uidNext > state.uidNext) {
      const fresh = uidsFrom(
        await client.search({ uid: `${String(state.uidNext)}:*` }, { uid: true }),
        state.uidNext
      ).slice(-INDEX_BATCH)
      if (fresh.length > 0) {
        added = await indexMessages(client, index, role, uidValidity, fresh.join(','))
        for (const message of added) changed.add(message.id)
        for (const uid of fresh) {
          const message = messageAt(index, role, uid)
          if (message) changed.add(message.id)
        }
      }
    }
    // Messages supprimés ou déplacés ailleurs.
    const present = new Set(
      uidsFrom(
        await client.search({ uid: `${String(state.oldest)}:*` }, { uid: true }),
        state.oldest
      )
    )
    for (const message of [...index.messages.values()]) {
      for (const place of message.places.filter(({ box }) => box === role)) {
        if (place.uid < state.uidNext && !present.has(place.uid)) {
          changed.add(message.id)
          removePlace(index, message, role, place.uid)
        }
      }
    }
    // Drapeaux : seulement ceux qui ont changé (CONDSTORE), sinon tous ceux
    // des messages indexés.
    const flags =
      modseq !== null && state.modseq !== null
        ? modseq === state.modseq
          ? []
          : await client.fetchAll(
              '1:*',
              { uid: true, flags: true },
              { changedSince: BigInt(state.modseq) }
            )
        : await client.fetchAll(
            `${String(state.oldest)}:*`,
            { uid: true, flags: true },
            { uid: true }
          )
    for (const item of flags) {
      const message = messageAt(index, role, item.uid)
      if (!message || !item.flags) continue
      const seen = item.flags.has('\\Seen')
      const flagged = item.flags.has('\\Flagged')
      if (message.seen !== seen || message.flagged !== flagged) {
        message.seen = seen
        message.flagged = flagged
        changed.add(message.id)
      }
    }
    if (role === 'inbox') {
      const isOld = [...index.messages.values()].some(
        (message) =>
          message.autoSubmitted === null && message.places.some(({ box }) => box === role)
      )
      if (isOld) {
        for (const id of await readAutoSubmitted(client, index, role)) changed.add(id)
        indexChanged(session)
      }
    }
    state.uidNext = mailbox.uidNext
    state.modseq = modseq
    state.messages = mailbox.exists
    return { added, changed }
  } finally {
    lock.release()
  }
}

// Indexe les INDEX_BATCH messages suivants (plus anciens) d'un dossier ; faux
// s'il n'y en a plus.
async function extendBox(client: ImapFlow, index: ImapIndex, role: BoxKey): Promise<boolean> {
  const state = index.boxes[role]
  if (!state || state.complete || state.oldest <= 1) {
    if (state) state.complete = true
    return false
  }
  const lock = await client.getMailboxLock(state.path)
  try {
    const older = uidsFrom(
      await client.search({ uid: `1:${String(state.oldest - 1)}` }, { uid: true }),
      1
    ).filter((uid) => uid < state.oldest)
    const batch = older.slice(-INDEX_BATCH)
    if (batch.length > 0) {
      await indexMessages(client, index, role, state.uidValidity, batch.join(','))
      state.oldest = Math.min(...batch)
    }
    state.complete = older.length <= INDEX_BATCH
    return batch.length > 0
  } finally {
    lock.release()
  }
}

// Note un changement pour les regards : les fils touchés et les nouveaux mails.
function logChanges(
  session: Session,
  index: ImapIndex,
  changedIds: ReadonlySet<string>,
  added: readonly IndexedMessage[],
  oldThreads: ReadonlyMap<string, string> | null
): void {
  if (changedIds.size === 0) return
  indexChanged(session)
  const { threads } = threadsOf(session, index)
  const threadIds = new Set<string>()
  for (const id of changedIds) {
    const now = threads.get(id)
    const before = oldThreads?.get(id)
    if (now !== undefined) threadIds.add(now)
    if (before !== undefined) threadIds.add(before)
  }
  index.generation += 1
  index.log.push({
    generation: index.generation,
    threadIds: [...threadIds],
    added: added
      .filter((message) => message.places.some(({ box }) => box === 'inbox'))
      .map((message) => ({
        id: message.id,
        threadId: threads.get(message.id) ?? message.id,
        labelIds: messageLabels(message)
      }))
  })
  if (index.log.length > MAX_LOG) index.log.splice(0, index.log.length - MAX_LOG)
}

// Met à jour des dossiers (un seul à la fois par compte) et note ce qui a changé.
async function syncBoxes(session: Session, roles: readonly BoxKey[]): Promise<void> {
  while (session.syncing) await session.syncing.catch(() => undefined)
  const run = (async () => {
    const index = await loadIndex(session)
    const oldThreads = session.threads ?? threadsOf(session, index).threads
    const changed = new Set<string>()
    const added: IndexedMessage[] = []
    await withClient(session, 'imap.sync', async (client) => {
      for (const role of roles) {
        const result = await syncBox(session, client, index, role)
        for (const id of result.changed) changed.add(id)
        added.push(...result.added)
      }
    })
    logChanges(session, index, changed, added, oldThreads)
  })()
  session.syncing = run
  try {
    await run
  } finally {
    if (session.syncing === run) session.syncing = null
  }
}

// Dossiers qui ont bougé depuis le dernier regard (STATUS, sans les ouvrir).
async function movedBoxes(
  session: Session,
  index: ImapIndex,
  roles: readonly BoxRole[]
): Promise<BoxRole[]> {
  return withClient(session, 'imap.status', async (client) => {
    const moved: BoxRole[] = []
    for (const role of roles) {
      const path = await boxPath(session, client, role)
      if (path === null) continue
      const state = index.boxes[role]
      const status = await client.status(path, {
        uidNext: true,
        uidValidity: true,
        messages: true,
        unseen: true,
        highestModseq: true
      })
      if (!status) continue
      const isSame =
        state !== undefined &&
        status.uidValidity?.toString() === state.uidValidity &&
        status.uidNext === state.uidNext &&
        status.messages === state.messages &&
        status.unseen === state.unseen &&
        (status.highestModseq === undefined || status.highestModseq.toString() === state.modseq)
      if (!isSame) moved.push(role)
      if (state) state.unseen = status.unseen ?? state.unseen
    }
    return moved
  })
}

// ----- Fils -----

const PLACE_ORDER: readonly BoxRole[] = ['inbox', 'archive', 'sent', 'trash', 'junk', 'drafts']

// Rang d'un dossier pour la lecture : un dossier de l'utilisateur juste après Archive.
const placeRank = (box: BoxKey): number => (isFolderBox(box) ? 1.5 : PLACE_ORDER.indexOf(box))

// Le meilleur emplacement d'un message pour le lire.
const readablePlace = (message: IndexedMessage): Place | undefined =>
  [...message.places].sort((a, b) => placeRank(a.box) - placeRank(b.box))[0]

// Empreinte d'un fil dans son état actuel (pour le cache des résumés), boîte de
// chaque message comprise (PLU-136) : elle change si l'on range son expéditeur.
const stateOf = (
  messages: readonly IndexedMessage[],
  categoryOf: (message: IndexedMessage) => MailCategory
): string =>
  shortHash(
    messages
      .map(
        (message) =>
          `${message.id}:${message.seen ? '1' : '0'}${message.flagged ? '1' : '0'}:${message.places
            .map(({ box, uid }) => `${box}${String(uid)}`)
            .join('.')}:${categoryOf(message)}`
      )
      .join(',')
  )

// Vrai si un fil correspond à la boîte demandée (libellés de Gmail).
function matchesLabels(messages: readonly IndexedMessage[], labelIds: readonly string[]): boolean {
  const shown = messages.filter(
    (message) =>
      !message.draft && !message.places.every(({ box }) => box === 'drafts' || box === 'junk')
  )
  if (shown.length === 0) return false
  const labels = shown.map(messageLabels)
  if (labelIds.includes('TRASH')) return labels.some((list) => list.includes('TRASH'))
  const kept = labels.filter((list) => !list.includes('TRASH'))
  if (kept.length === 0) return false
  return labelIds.every((label) => kept.some((list) => list.includes(label)))
}

// Dossiers à lire pour une boîte (un dossier de l'utilisateur : lui seul).
function boxesFor(labelIds: readonly string[]): BoxKey[] {
  const folder = labelIds.find(isFolderBox)
  if (folder !== undefined) return [folder]
  if (labelIds.includes('TRASH')) return ['trash']
  if (labelIds.includes('SENT')) return ['sent']
  if (labelIds.includes('INBOX')) return ['inbox', 'sent']
  return ['inbox', 'sent', 'archive']
}

// ----- Fournisseur -----

// IMAP pour un compte : email sert à reconnaître « moi ».
export function createImap(accountId: MailAccountId, email: string): MailProvider {
  const session = sessionOf(accountId)
  const own = email.toLowerCase()

  // Boîte d'un message parmi les quatre de la boîte de réception (PLU-136),
  // d'après l'index seul : rien n'est changé sur le serveur.
  const knowledge: SenderKnowledge = {
    chosen: (address) => chosenCategory(accountId, address),
    isKnown: (address) =>
      address === own ||
      (session.index !== null && recipientsOf(session, session.index).has(address))
  }
  const categoryOf = (message: IndexedMessage): MailCategory =>
    classifyMessage(
      {
        sender: emailAddress(message.from),
        isNewsletter: message.listUnsubscribe,
        autoSubmitted: message.autoSubmitted ?? ''
      },
      knowledge
    )
  const labelsOf = (message: IndexedMessage): string[] => [
    ...messageLabels(message),
    ...labelsOfCategory(categoryOf(message))
  ]
  const gmailThread = (threadId: string, messages: readonly IndexedMessage[]): GmailThread => ({
    id: threadId,
    messages: messages.map((message) => asGmailMessage(message, threadId, labelsOf(message)))
  })

  // Résumé d'un fil gardé (ou recalculé s'il a changé).
  const entryOf = (
    threadId: string,
    messages: readonly IndexedMessage[]
  ): ReturnType<typeof cacheEntry> => {
    const state = stateOf(messages, categoryOf)
    const cached = cachedThread(accountId, threadId)
    if (cached?.historyId === state) return cached
    const entry = cacheEntry(accountId, email, gmailThread(threadId, messages), state)
    rememberThread(accountId, threadId, entry)
    return entry
  }

  const threadMessages = async (threadId: string): Promise<IndexedMessage[]> => {
    const index = await loadIndex(session)
    return threadsOf(session, index).members.get(threadId) ?? []
  }

  // Fils d'une boîte, du plus récent au plus ancien (dernier message).
  // category (PLU-136) : ceux dont un message de la boîte de réception y est.
  const listedThreads = (
    index: ImapIndex,
    labelIds: readonly string[],
    category: MailCategory | null,
    only: ReadonlySet<string> | null
  ): [string, IndexedMessage[]][] => {
    const { threads, members } = threadsOf(session, index)
    const wanted = only === null ? null : new Set([...only].map((id) => threads.get(id)))
    return [...members]
      .filter(
        ([threadId, messages]) =>
          (wanted === null || wanted.has(threadId)) &&
          matchesLabels(messages, labelIds) &&
          (category === null ||
            messages.some(
              (message) =>
                message.places.some(({ box }) => box === 'inbox') &&
                categoryOf(message) === category
            ))
      )
      .sort((a, b) => (b[1].at(-1)?.date ?? 0) - (a[1].at(-1)?.date ?? 0))
  }

  // Messages trouvés par une recherche dans ces dossiers (indexés au besoin).
  const searchMessages = async (search: string, roles: readonly BoxKey[]): Promise<Set<string>> => {
    const query = imapSearch(search, email)
    const found = new Set<string>()
    if (query === null) return found
    const index = await loadIndex(session)
    // Changé dans le rappel ci-dessous (un objet, pour que TypeScript le sache).
    const indexing = { changed: false }
    await withClient(session, 'imap.search', async (client) => {
      for (const role of roles) {
        const path = await boxPath(session, client, role)
        const state = index.boxes[role]
        if (path === null || !state) continue
        const lock = await client.getMailboxLock(path)
        try {
          const uids = uidsFrom(await client.search(query, { uid: true }), 1).slice(
            -MAX_SEARCH_RESULTS
          )
          const missing = uids.filter((uid) => !messageAt(index, role, uid))
          if (missing.length > 0) {
            await indexMessages(client, index, role, state.uidValidity, missing.join(','))
            indexing.changed = true
          }
          for (const uid of uids) {
            const message = messageAt(index, role, uid)
            if (message) found.add(message.id)
          }
        } finally {
          lock.release()
        }
      }
    })
    if (indexing.changed) indexChanged(session)
    return found
  }

  // Lit le message brut (gardé en mémoire un temps pour ses pièces jointes).
  const rawMessage = async (message: IndexedMessage): Promise<Buffer> => {
    const cached = session.raw.get(message.id)
    if (cached) return cached
    const place = readablePlace(message)
    if (!place) throw new MailFailure('unknown', 'message sans dossier')
    const raw = await withClient(session, 'imap.read', async (client) => {
      const path = await boxPath(session, client, place.box)
      if (path === null) throw new MailFailure('unknown', 'dossier introuvable')
      const lock = await client.getMailboxLock(path)
      try {
        const item = await client.fetchOne(
          String(place.uid),
          { uid: true, source: true },
          { uid: true }
        )
        if (!item || !item.source) throw new MailFailure('unknown', 'message introuvable')
        return item.source
      } finally {
        lock.release()
      }
    })
    session.raw.set(message.id, raw)
    if (session.raw.size > MAX_RAW_CACHED) {
      const oldest = session.raw.keys().next().value
      if (oldest !== undefined) session.raw.delete(oldest)
    }
    return raw
  }

  // Pièces d'un message lu : images intégrées et pièces jointes.
  const collectParts = (messageId: string, root: MimePart, html: string): PartSource[] => {
    const sources: PartSource[] = []
    const lowerHtml = html.toLowerCase()
    const walk = (part: MimePart): void => {
      for (const child of part.parts ?? []) walk(child)
      const mimeType = (part.mimeType ?? '').toLowerCase()
      if (mimeType.startsWith('multipart/') || part.partId === undefined) return
      const data = part.body?.data
      if (data === undefined) return
      const filename = part.filename ?? ''
      const isText = mimeType === 'text/plain' || mimeType === 'text/html'
      if (isText && filename === '') return
      const contentId = header(part, 'Content-ID').trim().replace(/^<|>$/g, '').trim() || null
      const isInline = contentId !== null && lowerHtml.includes(`cid:${contentId.toLowerCase()}`)
      if (!isInline && filename === '') return
      const size = part.body?.size ?? 0
      const mailPart: MailPart = {
        partId: part.partId,
        filename,
        mimeType,
        size,
        contentId,
        isInline
      }
      sources.push({
        messageId,
        part: mailPart,
        attachmentId: size > MAX_INLINE_BYTES ? part.partId : null,
        data: size > MAX_INLINE_BYTES ? null : data
      })
    }
    walk(root)
    return sources
  }

  // Applique des drapeaux à des emplacements (par dossier).
  const storeFlags = async (
    places: readonly Place[],
    flag: string,
    add: boolean
  ): Promise<void> => {
    if (places.length === 0) return
    await withClient(session, 'imap.flags', async (client) => {
      for (const role of new Set(places.map(({ box }) => box))) {
        const uids = places.filter(({ box }) => box === role).map(({ uid }) => uid)
        const path = uids.length === 0 ? null : await boxPath(session, client, role)
        if (path === null) continue
        const lock = await client.getMailboxLock(path)
        try {
          if (add) await client.messageFlagsAdd(uids.join(','), [flag], { uid: true })
          else await client.messageFlagsRemove(uids.join(','), [flag], { uid: true })
        } finally {
          lock.release()
        }
      }
    })
  }

  // Déplace des emplacements vers un dossier ; l'index suit (UIDPLUS, sinon
  // les deux dossiers sont relus).
  const moveTo = async (places: readonly Place[], target: BoxKey): Promise<void> => {
    const index = await loadIndex(session)
    const moving = places.filter(({ box }) => box !== target)
    if (moving.length === 0) return
    const moved = { needsSync: false }
    await withClient(session, 'imap.move', async (client) => {
      const destination = await boxPath(session, client, target, true)
      if (destination === null) throw new MailFailure('unknown', 'dossier introuvable')
      for (const role of new Set(moving.map(({ box }) => box))) {
        const uids = moving.filter(({ box }) => box === role).map(({ uid }) => uid)
        const path = uids.length === 0 ? null : await boxPath(session, client, role)
        if (path === null) continue
        const lock = await client.getMailboxLock(path)
        try {
          const result = await client.messageMove(uids.join(','), destination, { uid: true })
          for (const uid of uids) {
            const message = messageAt(index, role, uid)
            if (!message) continue
            const next = result && result.uidMap ? result.uidMap.get(uid) : undefined
            message.places = message.places.filter(
              (place) => !(place.box === role && place.uid === uid)
            )
            if (next !== undefined) {
              message.places.push(
                target === 'trash'
                  ? { box: target, uid: next, from: role }
                  : { box: target, uid: next }
              )
            } else {
              moved.needsSync = true
              if (message.places.length === 0) index.messages.delete(message.id)
            }
          }
        } finally {
          lock.release()
        }
      }
    })
    indexChanged(session)
    if (moved.needsSync)
      await syncBoxes(session, [...new Set([...moving.map(({ box }) => box), target])])
  }

  const isOwnMessage = (message: IndexedMessage): boolean =>
    message.places.some(({ box }) => box === 'sent') || emailAddress(message.from) === own

  // Libellés de Gmail appliqués à des messages : lu / non lu, suivi, et la
  // boîte de réception (archiver, désarchiver).
  const applyLabels = async (
    messages: readonly IndexedMessage[],
    add: readonly string[],
    remove: readonly string[]
  ): Promise<void> => {
    const shown = messages.filter((message) => !message.draft)
    const last = shown.at(-1)
    const lastReceived = shown.filter((message) => !isOwnMessage(message)).at(-1) ?? last
    if (remove.includes('UNREAD')) {
      const unread = shown.filter((message) => !message.seen)
      await storeFlags(
        unread.flatMap(({ places }) => places),
        '\\Seen',
        true
      )
      for (const message of unread) message.seen = true
    }
    // Non lu, comme une messagerie : le dernier message reçu suffit.
    if (add.includes('UNREAD') && lastReceived) {
      await storeFlags(lastReceived.places, '\\Seen', false)
      lastReceived.seen = false
    }
    if (add.includes('STARRED') && last) {
      await storeFlags(last.places, '\\Flagged', true)
      last.flagged = true
    }
    if (remove.includes('STARRED')) {
      const starred = shown.filter((message) => message.flagged)
      await storeFlags(
        starred.flatMap(({ places }) => places),
        '\\Flagged',
        false
      )
      for (const message of starred) message.flagged = false
    }
    if (remove.includes('INBOX')) {
      await moveTo(
        shown.flatMap(({ places }) => places.filter(({ box }) => box === 'inbox')),
        'archive'
      )
    }
    if (add.includes('INBOX')) {
      await moveTo(
        shown
          .filter((message) => !isOwnMessage(message))
          .flatMap(({ places }) => places.filter(({ box }) => box === 'archive')),
        'inbox'
      )
    }
    indexChanged(session)
  }

  // Corbeille : tous les emplacements (sauf Brouillons) y vont.
  const trashMessages = async (messages: readonly IndexedMessage[]): Promise<void> => {
    await moveTo(
      messages
        .filter((message) => !message.draft)
        .flatMap(({ places }) => places.filter(({ box }) => box !== 'trash' && box !== 'drafts')),
      'trash'
    )
  }

  // Restaurer : chaque message retourne à son dossier d'origine (mémorisé),
  // ou à Envoyés (les siens) ou à la boîte de réception.
  const untrashMessages = async (messages: readonly IndexedMessage[]): Promise<void> => {
    const groups = new Map<BoxKey, Place[]>()
    for (const message of messages) {
      for (const place of message.places.filter(({ box }) => box === 'trash')) {
        const target = place.from ?? (isOwnMessage(message) ? 'sent' : 'inbox')
        groups.set(target, [...(groups.get(target) ?? []), place])
      }
    }
    for (const [target, places] of groups) await moveTo(places, target)
  }

  const messagesById = async (ids: readonly string[]): Promise<IndexedMessage[]> => {
    const index = await loadIndex(session)
    return ids.map((id) => index.messages.get(id)).filter((message) => message !== undefined)
  }

  // Ajoute un message à un dossier (Envoyés, Brouillons) ; renvoie son UID.
  const append = async (
    role: BoxRole,
    raw: Buffer,
    flags: string[]
  ): Promise<{ uid: number | null; uidValidity: string }> =>
    withClient(session, 'imap.append', async (client) => {
      const path = await boxPath(session, client, role, true)
      if (path === null) throw new MailFailure('unknown', 'dossier introuvable')
      const result = await client.append(path, raw, flags)
      return {
        uid: result && result.uid !== undefined ? result.uid : null,
        uidValidity: result && result.uidValidity !== undefined ? result.uidValidity.toString() : ''
      }
    })

  // Identifiant d'un brouillon : « UIDVALIDITY.UID » dans Brouillons.
  const draftUid = (draftId: string): number | null => {
    const uid = Number(draftId.split('.')[1])
    return Number.isInteger(uid) && uid > 0 ? uid : null
  }

  const createDraft = async (raw: Buffer): Promise<string> => {
    const { uid, uidValidity } = await append('drafts', withMessageId(raw, email), [
      '\\Draft',
      '\\Seen'
    ])
    if (uid === null) return `${uidValidity || '0'}.0.${randomBytes(4).toString('hex')}`
    return `${uidValidity || '0'}.${String(uid)}`
  }

  const deleteDraft = async (draftId: string): Promise<void> => {
    const uid = draftUid(draftId)
    if (uid === null) return
    await withClient(session, 'imap.draft', async (client) => {
      const path = await boxPath(session, client, 'drafts')
      if (path === null) return
      const lock = await client.getMailboxLock(path)
      try {
        await client.messageDelete(String(uid), { uid: true })
      } finally {
        lock.release()
      }
    })
  }

  const incoming = (message: IndexedMessage, threadId: string): IncomingMessage => ({
    id: message.id,
    threadId,
    labelIds: labelsOf(message),
    from: message.from,
    subject: message.subject.trim(),
    snippet: message.snippet,
    isNewsletter: message.listUnsubscribe
  })

  // Liste à jour : les dossiers relus (au plus une fois par LIST_SYNC_GAP_MS,
  // sauf un dossier jamais lu : un dossier de l'utilisateur qu'on ouvre).
  const syncForList = async (roles: readonly BoxKey[]): Promise<void> => {
    const index = await loadIndex(session)
    const isKnown = roles.every((role) => index.boxes[role] !== undefined)
    if (isKnown && Date.now() - session.lastListSync < LIST_SYNC_GAP_MS) return
    await syncBoxes(session, roles)
    session.lastListSync = Date.now()
  }

  const historyOf = (index: ImapIndex): string => `${index.epoch}:${String(index.generation)}`

  // ----- Dossiers de l'utilisateur (PLU-89) -----

  // Boîtes du compte (LIST), avec leurs non lus si on les demande (STATUS) ;
  // les boîtes de rôle connu sont relues au passage.
  const listBoxes = async (client: ImapFlow, withStatus: boolean): Promise<ListResponse[]> => {
    const list = await client.list(withStatus ? { statusQuery: { unseen: true } } : {})
    session.paths = boxPaths(list)
    return list
  }

  // Délimiteur des sous-dossiers du serveur (« / » par défaut).
  const delimiterOf = (list: readonly ListResponse[], path: string | null): string =>
    list.find((box) => box.path === path)?.delimiter ??
    list.find((box) => box.delimiter !== '')?.delimiter ??
    '/'

  // Chemin d'un dossier de l'utilisateur d'après son identifiant.
  const folderPath = (id: string): string => {
    const path = imapFolderPath(id)
    if (path === null) throw new MailFailure('unknown', 'dossier inconnu')
    return path
  }

  // Oublie un dossier et ses sous-dossiers dans l'index (renommé, supprimé) :
  // ses messages n'y ont plus leur place, ils reviendront s'il est rouvert.
  const forgetBox = async (path: string, delimiter: string): Promise<void> => {
    const index = await loadIndex(session)
    const isGone = (box: BoxKey): boolean =>
      isFolderBox(box) && (box.slice(1) === path || box.slice(1).startsWith(path + delimiter))
    index.boxes = Object.fromEntries(
      Object.entries(index.boxes).filter(([key]) => !(isBoxKey(key) && isGone(key)))
    )
    const changed = new Set<string>()
    for (const message of [...index.messages.values()]) {
      for (const place of message.places.filter(({ box }) => isGone(box))) {
        changed.add(message.id)
        removePlace(index, message, place.box, place.uid)
      }
    }
    logChanges(session, index, changed, [], session.threads)
    indexChanged(session)
  }

  // Classe des messages dans un dossier ('inbox' : la boîte de réception ;
  // 'archive' : Archive). Seuls bougent ceux de la boîte de réception,
  // d'Archive et des dossiers de l'utilisateur ; vers la boîte de réception,
  // jamais les siens.
  const moveMessagesTo = async (
    messages: readonly IndexedMessage[],
    target: string
  ): Promise<void> => {
    const key = target
    if (!isBoxKey(key) || (key !== 'inbox' && key !== 'archive' && !isFolderBox(key)))
      throw new MailFailure('unknown', 'dossier inconnu')
    const movable = (box: BoxKey): boolean =>
      box !== key && (box === 'inbox' || box === 'archive' || isFolderBox(box))
    await moveTo(
      messages
        .filter((message) => !message.draft && (key !== 'inbox' || !isOwnMessage(message)))
        .flatMap(({ places }) => places.filter(({ box }) => movable(box))),
      key
    )
    indexChanged(session)
  }

  return {
    getProfile: async () => {
      const index = await loadIndex(session)
      // Vérifie la connexion (mot de passe toujours valable).
      await withClient(session, 'imap.connect', () => Promise.resolve())
      return { email, historyId: historyOf(index) }
    },

    listThreads: async ({ labelIds, category, search, pageToken, pageSize }) => {
      const roles = boxesFor(labelIds)
      if (pageToken === null) await syncForList(roles)
      const index = await loadIndex(session)
      const offset = pageToken === null ? 0 : Number(pageToken) || 0
      const only = search.trim() === '' ? null : await searchMessages(search, roles)
      let threads = listedThreads(index, labelIds, category, only)
      // Plus assez de fils indexés pour cette page : les messages suivants.
      for (
        let extended = 0;
        only === null &&
        threads.length < offset + pageSize &&
        (category === null || extended < MAX_CATEGORY_EXTENDS);
        extended++
      ) {
        const more = { extended: false }
        await withClient(session, 'imap.more', async (client) => {
          for (const role of roles)
            more.extended = (await extendBox(client, index, role)) || more.extended
        })
        if (!more.extended) break
        indexChanged(session)
        threads = listedThreads(index, labelIds, category, only)
      }
      const page = threads.slice(offset, offset + pageSize)
      const more =
        threads.length > offset + pageSize ||
        (only === null && roles.some((role) => index.boxes[role]?.complete === false))
      const result: ThreadPage = {
        threads: page.flatMap(([threadId, messages]) => entryOf(threadId, messages).pieces),
        // Une page peut être vide sans être la dernière : l'indexation d'une boîte
        // clairsemée s'est arrêtée avant d'en trouver (MAX_CATEGORY_EXTENDS).
        nextPageToken:
          more && (page.length > 0 || category !== null) ? String(offset + page.length) : null
      }
      return result
    },

    // Depuis l'index local, sans relire le serveur.
    cachedThreads: async ({ labelIds, pageSize }) => {
      const index = await loadIndex(session)
      const listed = listedThreads(index, labelIds, null, null).slice(0, pageSize)
      return {
        threads: listed.flatMap(([threadId, messages]) => entryOf(threadId, messages).pieces),
        missing: [],
        listed: listed.length
      }
    },

    refreshThreads: async (ids) => {
      const index = await loadIndex(session)
      const { members } = threadsOf(session, index)
      return new Map(
        ids.map((id) => {
          const messages = members.get(id)
          if (!messages) forgetThread(accountId, id)
          return [id, messages ? entryOf(id, messages).pieces : null] as const
        })
      )
    },

    readThread: async (id) => {
      const threadId = threadOfPiece(id)
      const indexed = await threadMessages(threadId)
      if (indexed.length === 0) throw new MailFailure('unknown', `introuvable : ${threadId}`)
      const entry = entryOf(threadId, indexed)
      const thread = gmailThread(threadId, indexed)
      const pieces = piecesOf(thread, email)
      const piece = pieces.find((item) => item.id === id)
      if (!piece) throw new MailFailure('unknown', `morceau introuvable : ${id}`)
      const pieceOf = new Map(
        pieces.flatMap((item) => item.messages.map((message) => [message.id, item.id] as const))
      )
      const byId = new Map(indexed.map((message) => [message.id, message]))
      const sources: PartSource[] = []
      const replyHeaders = new Map<string, ReplyHeaders>()
      const shown = pieces.flatMap(({ messages }) => shownMessages(messages))
      const all: MailMessage[] = []
      // Un message à la fois : une seule connexion par compte.
      for (const message of shown) {
        const item = byId.get(message.id)
        if (!item) continue
        const isShown = pieceOf.get(message.id) === id
        // Les messages des autres morceaux ne servent qu'aux liens : leurs
        // en-têtes suffisent.
        const root = isShown ? parseMessage(await rawMessage(item)) : null
        // Désabonnement (PLU-79) : les en-têtes du message lu en entier.
        replyHeaders.set(message.id, {
          messageId: item.messageId.trim(),
          inReplyTo: item.inReplyTo.trim(),
          references: item.references.trim(),
          listUnsubscribe: header(root ?? undefined, 'List-Unsubscribe').trim(),
          listUnsubscribePost: header(root ?? undefined, 'List-Unsubscribe-Post').trim(),
          listId: header(root ?? undefined, 'List-Id').trim(),
          isSpam: item.places.some(({ box }) => box === 'junk')
        })
        const plainPart = root ? textPart(root, 'text/plain') : null
        const htmlPart = root ? textPart(root, 'text/html') : null
        const plain = plainPart ? partText(plainPart) : item.snippet
        const html = htmlPart ? partText(htmlPart) : ''
        const parts = root ? collectParts(message.id, root, html) : []
        sources.push(...parts)
        const isOwn = isOwnMessage(item)
        all.push({
          id: message.id,
          threadId,
          from: item.from,
          to: item.to,
          cc: item.cc,
          replyTo: item.replyTo,
          date: item.date,
          subject: item.subject.trim(),
          isOwn,
          text: plain,
          html,
          parts: parts.map(({ part }) => part),
          isNewsletter: item.listUnsubscribe,
          // Calculé par src/main/mail/index.ts (PLU-79).
          unsubscribe: null,
          // Calculé avec les autres fils de la conversation (src/main/mail/index.ts).
          isReply: false,
          // Verdict du serveur de réception (PLU-66), s'il en donne un.
          isUnverified:
            !isOwn && isUnverifiedSender(headerValues(message.payload, 'Authentication-Results'))
        })
      }
      const messages = all.filter((message) => pieceOf.get(message.id) === id)
      const content: ThreadContent = {
        conversation: {
          accountId,
          threadIds: [id],
          subject: messages[0]?.subject ?? '',
          messages,
          hasOlder: false,
          forwards: [],
          origin: null
        },
        summary: summarize(accountId, email, id, piece.messages),
        unread: piece.messages.some(({ labelIds }) => labelIds?.includes('UNREAD') ?? false),
        sources,
        replyHeaders,
        pieces: entry.pieces,
        others: all.filter((message) => pieceOf.get(message.id) !== id),
        pieceOf
      }
      return content
    },

    pieceMessages: async (id) => {
      const threadId = threadOfPiece(id)
      const entry = entryOf(threadId, await threadMessages(threadId))
      if (id === threadId && entry.pieces.length <= 1) return null
      const members = entry.members.get(id)
      if (!members) throw new MailFailure('unknown', `morceau introuvable : ${id}`)
      return members
    },

    findMessages: async (search, max) => {
      const found = await searchMessages(search, ['inbox', 'sent', 'archive'])
      const index = await loadIndex(session)
      const { threads, members } = threadsOf(session, index)
      return [...found]
        .map((messageId) => index.messages.get(messageId))
        .filter((message): message is IndexedMessage => message !== undefined && !message.draft)
        .sort((a, b) => b.date - a.date)
        .slice(0, max)
        .flatMap((message): FoundMessage[] => {
          const threadId = threads.get(message.id)
          const messages = threadId === undefined ? undefined : members.get(threadId)
          if (threadId === undefined || !messages) return []
          const entry = entryOf(threadId, messages)
          const pieceId = [...entry.members].find(([, ids]) => ids.includes(message.id))?.[0]
          const thread: MailThread | undefined = entry.pieces.find((piece) => piece.id === pieceId)
          if (!thread) return []
          return [
            {
              id: message.id,
              from: message.from,
              subject: message.subject.trim(),
              date: message.date,
              snippet: message.snippet,
              thread
            }
          ]
        })
    },

    readAttachment: async ({ messageId, attachmentId }) => {
      const [message] = await messagesById([messageId])
      if (!message) throw new MailFailure('unknown', 'message introuvable')
      const part = findPartById(parseMessage(await rawMessage(message)), attachmentId)
      if (!part?.body?.data) throw new MailFailure('unknown', 'pièce jointe introuvable')
      return Buffer.from(part.body.data, 'base64url')
    },

    // Le nom affiché dans les derniers messages envoyés ; sinon le nom du
    // compte, s'il a été changé dans Paramètres > Mail.
    senderName: async () => {
      const index = await loadIndex(session)
      const sent = [...index.messages.values()]
        .filter((message) => message.places.some(({ box }) => box === 'sent'))
        .sort((a, b) => b.date - a.date)
        .map((message) => splitAddresses(message.from)[0] ?? '')
        .find((from) => emailAddress(from) === own && displayName(from) !== emailAddress(from))
      if (sent !== undefined) return displayName(sent)
      const name = getMailAccount(accountId)?.name ?? ''
      return name === email.split('@')[0] ? '' : name
    },

    maxMessageBytes: MAX_MESSAGE_BYTES,

    // SMTP, puis une copie dans Envoyés si le serveur ne l'y a pas mise.
    send: async (raw) => {
      const message = withMessageId(raw, email)
      const { settings, password } = await credentials(accountId)
      const recipients = ['To', 'Cc', 'Bcc']
        .flatMap((name) => splitAddresses(rawHeader(message, name)))
        .map(emailAddress)
        .filter((address) => address.includes('@'))
      const transport = smtpTransport(settings, password)
      try {
        await transport.sendMail({
          envelope: { from: email, to: [...new Set(recipients)] },
          raw: withoutBcc(message)
        })
      } catch (error) {
        const failure = imapFailure(error)
        logImap(accountId, 'smtp.send', failure.kind, 1)
        throw failure.kind === 'badCredentials'
          ? new MailFailure('reconnect', failure.message)
          : failure
      } finally {
        transport.close()
      }
      const messageId = rawHeader(message, 'Message-ID').trim()
      // La copie dans Envoyés ne doit pas faire échouer un envoi parti.
      try {
        const alreadySaved = await withClient(session, 'imap.sent', async (client) => {
          const path = await boxPath(session, client, 'sent')
          if (path === null) return false
          const lock = await client.getMailboxLock(path)
          try {
            const found = await client.search(
              { header: { 'Message-ID': messageId } },
              { uid: true }
            )
            return found !== false && found !== undefined && found.length > 0
          } finally {
            lock.release()
          }
        })
        if (!alreadySaved) await append('sent', message, ['\\Seen'])
        session.lastListSync = 0
        await syncBoxes(session, ['sent'])
      } catch (error) {
        logImap(accountId, 'imap.sentCopy', imapFailure(error).kind, 1)
      }
    },

    createDraft: (raw) => createDraft(raw),

    updateDraft: async (draftId, raw) => {
      const next = await createDraft(raw)
      await deleteDraft(draftId).catch(() => undefined)
      return next
    },

    deleteDraft,

    modifyLabels: async (threadId, add, remove) => {
      await applyLabels(await threadMessages(threadOfPiece(threadId)), add, remove)
    },

    trash: async (threadId) => {
      await trashMessages(await threadMessages(threadOfPiece(threadId)))
    },

    untrash: async (threadId) => {
      await untrashMessages(await threadMessages(threadOfPiece(threadId)))
    },

    modifyMessageLabels: async (messageId, add, remove) => {
      await applyLabels(await messagesById([messageId]), add, remove)
    },

    modifyMessagesLabels: async (messageIds, add, remove) => {
      await applyLabels(await messagesById(messageIds), add, remove)
    },

    trashMessage: async (messageId) => {
      await trashMessages(await messagesById([messageId]))
    },

    untrashMessage: async (messageId) => {
      await untrashMessages(await messagesById([messageId]))
    },

    // STATUS de la boîte de réception d'abord : l'index n'est relu que si
    // elle a bougé ; puis les fils non lus, tous dans l'index. Les plus récents
    // ont leur résumé ; pour les autres, la boîte de leur dernier message suffit.
    unreadInbox: async () => {
      const index = await loadIndex(session)
      const moved = await movedBoxes(session, index, ['inbox'])
      if (moved.length > 0) await syncBoxes(session, moved)
      const unread = listedThreads(index, ['INBOX', 'UNREAD'], null, null)
      const result: UnreadInbox = {
        threads: unread
          .slice(0, UNREAD_PAGE_SIZE)
          .flatMap(([threadId, messages]) => entryOf(threadId, messages).pieces),
        missing: unread.slice(UNREAD_PAGE_SIZE).flatMap(([id, messages]) => {
          const last = messages
            .filter(({ places }) => places.some(({ box }) => box === 'inbox'))
            .at(-1)
          return last ? [{ id, historyId: null, category: categoryOf(last) }] : []
        }),
        overflow: []
      }
      return result
    },

    changesSince: async (historyId): Promise<HistoryChanges> => {
      const index = await loadIndex(session)
      const [epoch, value] = historyId.split(':')
      const generation = Number(value)
      const oldest = index.log[0]?.generation ?? index.generation + 1
      if (epoch !== index.epoch || !Number.isInteger(generation) || generation > index.generation)
        return { tooOld: true }
      if (generation < index.generation && generation + 1 < oldest) return { tooOld: true }
      const moved = await movedBoxes(session, index, WATCHED_BOXES)
      if (moved.length > 0) await syncBoxes(session, moved)
      const entries = index.log.filter((entry) => entry.generation > generation)
      return {
        changed: entries.length > 0,
        historyId: historyOf(index),
        added: entries.flatMap(({ added }) => added),
        threadIds: [...new Set(entries.flatMap(({ threadIds }) => threadIds))]
      }
    },

    incomingMessage: async (messageId) => {
      const index = await loadIndex(session)
      const message = index.messages.get(messageId)
      if (!message) return null
      return incoming(message, threadsOf(session, index).threads.get(messageId) ?? messageId)
    },

    // Un message est dans un seul dossier : classer, c'est déplacer.
    multipleFolders: false,

    listFolders: async () =>
      withClient(session, 'imap.folders', async (client) => {
        const list = await listBoxes(client, true)
        const known = new Set(session.paths?.values() ?? [])
        return imapFolders(list, known).map(({ id, path, boxPath: boxName }): ProviderFolder => ({
          id,
          path,
          color: null,
          unread: list.find((box) => box.path === boxName)?.status?.unseen ?? null
        }))
      }),

    // Sous un dossier : son chemin, le délimiteur du serveur, puis le nom
    // (ImapFlow ajoute le préfixe de l'espace personnel s'il y en a un).
    createFolder: async (name, parentId) =>
      withClient(session, 'imap.createFolder', async (client) => {
        const list = await listBoxes(client, false)
        const parent = parentId === null ? null : folderPath(parentId)
        const delimiter = delimiterOf(list, parent)
        if (name.includes(delimiter)) throw new MailFailure('folderName')
        const path = parent === null ? name.trim() : `${parent}${delimiter}${name.trim()}`
        if (list.some((box) => box.path === path)) throw new MailFailure('folderExists')
        const created = await client.mailboxCreate(path)
        if (!created.created) throw new MailFailure('folderExists')
        // Abonné, il s'affiche aussi dans les autres messageries.
        await client.mailboxSubscribe(created.path).catch(() => undefined)
        return imapFolderId(created.path)
      }),

    renameFolder: async (id, name) => {
      const path = folderPath(id)
      const { newPath, delimiter } = await withClient(
        session,
        'imap.renameFolder',
        async (client) => {
          const list = await listBoxes(client, false)
          const separator = delimiterOf(list, path)
          if (name.includes(separator)) throw new MailFailure('folderName')
          const at = path.lastIndexOf(separator)
          const target = at < 0 ? name.trim() : `${path.slice(0, at + 1)}${name.trim()}`
          if (list.some((box) => box.path === target)) throw new MailFailure('folderExists')
          const renamed = await client.mailboxRename(path, target)
          await client.mailboxSubscribe(renamed.newPath).catch(() => undefined)
          return { newPath: renamed.newPath, delimiter: separator }
        }
      )
      await forgetBox(path, delimiter)
      return imapFolderId(newPath)
    },

    // Seulement vide et sans sous-dossier : DELETE effacerait ses mails pour
    // de bon, sans passer par la corbeille.
    deleteFolder: async (id) => {
      const path = folderPath(id)
      const delimiter = await withClient(session, 'imap.deleteFolder', async (client) => {
        const list = await listBoxes(client, false)
        const separator = delimiterOf(list, path)
        const status = await client.status(path, { messages: true })
        const hasChildren = list.some((box) => box.path.startsWith(path + separator))
        if (status === false || (status.messages ?? 0) > 0 || hasChildren)
          throw new MailFailure('folderNotEmpty')
        await client.mailboxDelete(path)
        return separator
      })
      await forgetBox(path, delimiter)
    },

    moveThread: async (threadId, target) => {
      await moveMessagesTo(await threadMessages(threadOfPiece(threadId)), target)
    },

    moveMessages: async (messageIds, target) => {
      await moveMessagesTo(await messagesById(messageIds), target)
    }
  }
}

// ----- Messages bruts -----

// Valeur d'un en-tête d'un message brut (en-têtes seulement), décodée.
function rawHeader(raw: Buffer, name: string): string {
  const end = raw.indexOf('\r\n\r\n')
  const head = raw.subarray(0, end === -1 ? raw.length : end).toString('utf8')
  const lower = name.toLowerCase()
  return parseHeaders(head).find((entry) => entry.name.toLowerCase() === lower)?.value ?? ''
}

// Le message avec un Message-ID (Gmail en ajoute un lui-même ; un serveur
// SMTP pas toujours, et Plume doit le retrouver dans Envoyés).
export function withMessageId(raw: Buffer, email: string): Buffer {
  if (rawHeader(raw, 'Message-ID') !== '') return raw
  const domain = email.split('@')[1] ?? 'plume.local'
  const id = `<${randomBytes(12).toString('hex')}.${String(Date.now())}@${domain}>`
  return Buffer.concat([Buffer.from(`Message-ID: ${id}\r\n`, 'utf8'), raw])
}

// Le message sans son en-tête Cci (la copie dans Envoyés le garde).
export function withoutBcc(raw: Buffer): Buffer {
  const end = raw.indexOf('\r\n\r\n')
  if (end === -1) return raw
  const lines = raw.subarray(0, end).toString('utf8').split('\r\n')
  const kept: string[] = []
  let skipping = false
  for (const line of lines) {
    if (/^[ \t]/.test(line)) {
      if (!skipping) kept.push(line)
      continue
    }
    skipping = /^bcc:/i.test(line)
    if (!skipping) kept.push(line)
  }
  return Buffer.concat([Buffer.from(kept.join('\r\n'), 'utf8'), raw.subarray(end)])
}
