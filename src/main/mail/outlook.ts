// Outlook.com et Microsoft 365 (PLU-49), branchés à Plume Mail par
// l'interface de fournisseur (src/main/mail/provider.ts), avec Microsoft Graph
// (https://learn.microsoft.com/graph/api/resources/mail-api-overview).
//
// Plume Mail parle la langue de Gmail : chaque message de Graph lui est
// présenté comme un message de Gmail (src/main/mail/outlook-format.ts), et le
// résumé des fils, leur découpage en transferts (PLU-67) et le cache
// (PLU-70) restent ceux de src/main/mail/gmail.ts et thread-cache.ts. Correspondances :
// - fil : la conversation (conversationId), lue en entier d'un seul appel ;
// - boîtes : dossiers Boîte de réception, Éléments envoyés, Éléments
//   supprimés ; « Tous les messages » : tous les dossiers, sans les
//   brouillons, la corbeille ni le courrier indésirable ;
// - libellés : INBOX, SENT, TRASH (dossier), UNREAD (isRead), STARRED
//   (indicateur de suivi, flag) ; un dossier à soi (PLU-89) : son identifiant ;
// - dossiers de l'utilisateur (PLU-89) : mailFolders et leurs childFolders,
//   sans les dossiers connus ; classer, c'est déplacer (move). Un dossier
//   supprimé part avec ses mails dans Éléments supprimés (Outlook le permet,
//   on peut l'en sortir) ;
// - archiver : déplacer vers le dossier Archive ; supprimer : vers Éléments
//   supprimés ; restaurer : vers la boîte de réception (ou Éléments envoyés
//   pour ses propres messages) ;
// - corps : le HTML du message, et sa version texte, que Graph donne aussi ;
//   images intégrées : pièces jointes isInline avec leur contentId ;
// - fraîcheur : requêtes delta sur la boîte de réception et les éléments
//   envoyés (historyId : leur état, en JSON) ;
// - recherche : la syntaxe de Gmail traduite en KQL ($search), ou un filtre
//   ($filter) pour rfc822msgid:.
//
// Envoi : le message part tel que Plume Mail le construit (MIME, comme pour
// Gmail : texte, HTML, pièces jointes, citation), par sendMail. Une réponse
// garde In-Reply-To et References, et reçoit l'en-tête Thread-Index de la
// conversation : Exchange la range dans la même conversation. Graph limite une
// requête à 4 Mo : un message de plus de 3 Mo (base64 compris) est refusé
// (MAX_MESSAGE_BYTES). Un brouillon MIME ne peut pas être modifié : chaque
// enregistrement le remplace (updateDraft renvoie le nouvel identifiant).
//
// Identifiants : toujours « immuables » (en-tête Prefer IdType="ImmutableId") :
// un message déplacé (archivé, supprimé) garde le sien.
// Chaque appel passe par le limiteur du compte et les nouveaux essais de
// src/main/mail/quota.ts, comme pour Gmail.

import { createHash } from 'node:crypto'
import { net } from 'electron'
import type { MailAccountId, MailMessage, MailPart, MailThread } from '../../shared/mail'
import { threadOfPiece } from '../../shared/mail-forward'
import { outlookFolders, type GraphFolderInfo } from '../../shared/mail-folders'
import { emailAddress, normalizeSubject } from '../../shared/mail-list'
import type { AddedMessage, IncomingMessage } from '../../shared/mail-live'
import { isUnverifiedByMicrosoft } from '../../shared/mail-safety'
import {
  cacheEntry,
  header,
  headerValues,
  limiterOf,
  loadInGroups,
  mapLimit,
  piecesOf,
  shownMessages,
  summarize,
  withCategory,
  type AccessToken,
  type GmailMessage
} from './gmail'
import { categoryOfLabels, type SenderKnowledge } from '../../shared/mail-categories'
import { chosenCategory } from './category-choices'
import { logBudgetWait, logMailError } from './mail-log'
import { encodeHeaderText } from './mime'
import {
  asGmailMessage,
  EXTENDED_EXPAND,
  formatRecipient,
  graphSearch,
  knownFolderIds,
  messageLabels,
  messageTime,
  replyThreadIndex,
  searchParam,
  toGraphId,
  toLocalId,
  type GraphMessage,
  type OutlookFolders
} from './outlook-format'
import {
  MailFailure,
  type FoundMessage,
  type MailProvider,
  type PartSource,
  type ProviderFolder,
  type ReplyHeaders,
  type ThreadContent,
  type ThreadPage,
  type ThreadQuery,
  type UnreadInbox
} from './provider'
import {
  sendWithRetries,
  unitCost,
  type GoogleResponse,
  type GraphMethod,
  type MailPriority
} from './quota'
import {
  cachedThread,
  cachedThreadOf,
  forgetThread,
  readMark,
  rememberThread,
  type CachedThread
} from './thread-cache'

const API_ROOT = 'https://graph.microsoft.com/'
const API_URL = 'https://graph.microsoft.com/v1.0/me'
// Message envoyé ou brouillon : au plus 3 Mo, 4 Mo une fois en base64 (la
// limite d'une requête de Graph).
const MAX_MESSAGE_BYTES = 3 * 1024 * 1024
// Conversations lues en même temps (Graph n'accepte que 4 requêtes à la fois
// par boîte).
const CONVERSATION_CONCURRENCY = 3
// Messages lus d'une conversation, au plus.
const CONVERSATION_SIZE = 100
// Requêtes delta (fraîcheur) : messages par page, pages lues à chaque regard,
// et pour la première lecture (qui ne signale rien).
const DELTA_PAGE_SIZE = 100
const DELTA_PAGES = 5
const INITIAL_DELTA_PAGES = 30
// Messages suivis par les requêtes delta : ceux reçus depuis une semaine.
const DELTA_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
// Un message reçu un peu avant le début du suivi compte encore comme nouveau
// (horloges du poste et de Microsoft légèrement décalées).
const DELTA_MARGIN_MS = 2 * 60 * 1000
// Messages non lus lus d'un coup pour les compter, et pages lues au plus.
const UNREAD_PAGE_TOP = 200
const UNREAD_PAGES = 3
// Derniers messages envoyés où l'on relève les adresses à qui le compte a déjà
// écrit (PLU-136).
const SENT_SAMPLE_SIZE = 500
// Images intégrées lues avec le message, au plus de cette taille chacune.
const MAX_INLINE_BYTES = 2 * 1024 * 1024
// Champs lus pour la liste, et en plus pour la lecture d'une conversation.
const LIST_FIELDS = [
  'id',
  'conversationId',
  'changeKey',
  'subject',
  'bodyPreview',
  'from',
  'toRecipients',
  'ccRecipients',
  'replyTo',
  'receivedDateTime',
  'sentDateTime',
  'isRead',
  'isDraft',
  'flag',
  'parentFolderId',
  'internetMessageId'
].join(',')
const FULL_FIELDS = `${LIST_FIELDS},body,hasAttachments,internetMessageHeaders`
// Champs lus pour ranger les messages d'une conversation.
const ACTION_FIELDS =
  'id,conversationId,from,receivedDateTime,sentDateTime,isRead,isDraft,flag,parentFolderId'
const DELTA_FIELDS = 'id,conversationId,receivedDateTime,isRead,isDraft,parentFolderId'
const FOLDER_NAMES = [
  'inbox',
  'sentitems',
  'deleteditems',
  'junkemail',
  'drafts',
  'archive',
  'outbox'
] as const
// Dossiers de l'utilisateur (PLU-89) : champs lus, dossiers par page, et au
// plus autant de dossiers en tout.
const FOLDER_FIELDS = 'id,displayName,parentFolderId,unreadItemCount,childFolderCount'
const FOLDER_PAGE_SIZE = 100
const MAX_FOLDERS = 500
const IMMUTABLE_IDS = 'IdType="ImmutableId"'

interface GraphPage<T> {
  value?: T[]
  '@odata.nextLink'?: string
  '@odata.deltaLink'?: string
}

interface GraphAttachment {
  '@odata.type'?: string
  id: string
  name?: string
  contentType?: string
  size?: number
  isInline?: boolean
  contentId?: string
  contentBytes?: string
}

// Élément d'une requête delta : un message, ou un message retiré du dossier.
type DeltaItem = GraphMessage & { '@removed'?: unknown }

// Suivi d'un dossier par requête delta : la prochaine adresse à lire, et
// ready faux tant que la première lecture n'est pas finie.
interface DeltaState {
  link: string
  ready: boolean
}

// « historyId » d'un compte Outlook : le suivi de ses deux dossiers, et
// l'heure de réception au-delà de laquelle un message est nouveau.
interface OutlookHistory {
  inbox: DeltaState
  sent: DeltaState
  since: number
}

// Dossiers connus de chaque compte, lus une fois.
const folderCache = new Map<MailAccountId, Promise<OutlookFolders>>()

// Adresses à qui chaque compte a déjà écrit, relues après un envoi.
const recipientCache = new Map<MailAccountId, Promise<ReadonlySet<string>>>()

// Oublie ce qui est gardé d'un compte retiré (les fils : forgetGmailAccount).
export function forgetOutlookAccount(accountId: MailAccountId): void {
  folderCache.delete(accountId)
  recipientCache.delete(accountId)
}

// Paramètres d'une requête OData : les espaces en %20 (jamais en +), le $ gardé.
function query(params: Readonly<Record<string, string>>): string {
  return Object.entries(params)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&')
}

const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`
const segment = (localId: string): string => encodeURIComponent(toGraphId(localId))

// Empreinte d'un message dans son état actuel : elle change avec lui (lu,
// déplacé…), par sa changeKey ; et avec ce que Plume sait de son expéditeur
// (PLU-136 : rangé à la main, ou déjà contacté), qui peut changer sa boîte.
const messageKey = (message: GraphMessage, knowledge: SenderKnowledge): string => {
  const sender = emailAddress(formatRecipient(message.from))
  const mark = knowledge.chosen(sender) ?? (knowledge.isKnown(sender) ? 'known' : '')
  return createHash('sha1')
    .update(`${message.id}:${message.changeKey ?? ''}:${mark}`)
    .digest('hex')
    .slice(0, 12)
}

// « historyId » d'un fil gardé : les empreintes de tous ses messages. Une
// page de la liste le garde tant que chacun de ses messages y figure.
const historyOf = (messages: readonly GraphMessage[], knowledge: SenderKnowledge): string =>
  messages
    .map((message) => messageKey(message, knowledge))
    .sort()
    .join(',')

const isCurrent = (
  entry: CachedThread,
  listed: readonly GraphMessage[],
  knowledge: SenderKnowledge
): boolean => {
  const keys = new Set(entry.historyId.split(','))
  return listed.every((message) => keys.has(messageKey(message, knowledge)))
}

// Un message présenté comme chez Gmail, avec le libellé de sa boîte (PLU-136).
const asClassifiedMessage = (
  message: GraphMessage,
  known: OutlookFolders,
  knowledge: SenderKnowledge
): GmailMessage => withCategory(asGmailMessage(message, known), knowledge)

const byTime = (a: GraphMessage, b: GraphMessage): number => messageTime(a) - messageTime(b)

function parseHistory(historyId: string): OutlookHistory | null {
  try {
    const data = JSON.parse(historyId) as Partial<OutlookHistory>
    const isState = (state: unknown): state is DeltaState =>
      typeof state === 'object' &&
      state !== null &&
      typeof (state as DeltaState).link === 'string' &&
      (state as DeltaState).link.startsWith(API_ROOT) &&
      typeof (state as DeltaState).ready === 'boolean'
    if (!isState(data.inbox) || !isState(data.sent) || typeof data.since !== 'number') return null
    return { inbox: data.inbox, sent: data.sent, since: data.since }
  } catch {
    return null
  }
}

// Outlook pour un compte : email sert à reconnaître « moi » ; priority : qui
// attend les réponses (src/main/mail/quota.ts).
export function createOutlook(
  accountId: MailAccountId,
  email: string,
  accessToken: AccessToken,
  priority: MailPriority = 'user'
): MailProvider {
  const limiter = limiterOf(accountId)
  const own = email.toLowerCase()

  // Appel à Graph (method : son nom, pour son coût et le journal), à son tour
  // dans le budget du compte, refait seul si Microsoft freine ou a une panne
  // passagère. Un jeton refusé (401) est renouvelé une fois. null : la
  // ressource n'existe pas (404), ou plus (410 : suivi delta expiré). target :
  // un chemin sous /me, ou une adresse donnée par Graph (page suivante, delta).
  const request = async (
    method: GraphMethod,
    target: string,
    init: { method?: string; body?: string; contentType?: string; prefer?: string[] } = {},
    retried = false
  ): Promise<Response | null> => {
    const url = target.startsWith('https://') ? target : `${API_URL}/${target}`
    if (!url.startsWith(API_ROOT))
      throw new MailFailure('unknown', `adresse inattendue : ${method}`)
    const token = await accessToken(retried)
    let last: Response | null = null
    const send = async (): Promise<GoogleResponse> => {
      last = await net.fetch(url, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Prefer: [IMMUTABLE_IDS, ...(init.prefer ?? [])].join(', '),
          ...(init.contentType === undefined ? {} : { 'Content-Type': init.contentType })
        },
        ...(init.body === undefined ? {} : { body: init.body })
      })
      return last
    }
    let sent: Awaited<ReturnType<typeof sendWithRetries>>
    try {
      sent = await sendWithRetries(send, {
        method,
        cost: unitCost(method),
        priority,
        limiter,
        log: (entry) => {
          logMailError(accountId, entry)
        },
        logWait: (entry) => {
          logBudgetWait(accountId, entry)
        }
      })
    } catch (error) {
      throw new MailFailure('offline', String(error))
    }
    const { response, error } = sent
    if (response.status === 401 && !retried) return request(method, target, init, true)
    if (response.status === 404 || response.status === 410) return null
    if (response.status === 401) throw new MailFailure('reconnect', method)
    // Un dossier du même nom existe déjà (création, renommage).
    if (response.status === 409) throw new MailFailure('folderExists', method)
    if (error) {
      throw new MailFailure(error.kind, `${String(response.status)} ${method} ${error.reason}`)
    }
    return last
  }

  // Appel dont la réponse est en JSON ; null : 404, ou rien à lire (204).
  const call = async <T>(
    method: GraphMethod,
    target: string,
    init: { method?: string; body?: string; contentType?: string; prefer?: string[] } = {}
  ): Promise<T | null> => {
    const response = await request(method, target, init)
    if (!response || response.status === 204) return null
    const text = await response.text()
    return text === '' ? null : (JSON.parse(text) as T)
  }

  const required = <T>(value: T | null, what: string): T => {
    if (value === null) throw new MailFailure('unknown', `introuvable : ${what}`)
    return value
  }

  const jsonInit = (
    method: string,
    body: unknown
  ): { method: string; body: string; contentType: string } => ({
    method,
    body: JSON.stringify(body),
    contentType: 'application/json'
  })

  // ----- Dossiers -----

  const readFolders = async (): Promise<OutlookFolders> => {
    const ids = await Promise.all(
      FOLDER_NAMES.map(async (name) => {
        const folder = await call<{ id?: string }>('graph.folder', `mailFolders/${name}?$select=id`)
        return [name, folder?.id ?? ''] as const
      })
    )
    return Object.fromEntries(ids) as unknown as OutlookFolders
  }

  const folders = (): Promise<OutlookFolders> => {
    let pending = folderCache.get(accountId)
    if (!pending) {
      pending = readFolders()
      // Un échec (hors ligne) n'est pas gardé : on redemandera.
      pending.catch(() => folderCache.delete(accountId))
      folderCache.set(accountId, pending)
    }
    return pending
  }

  // Dossier Archive : celui que connaît Outlook, sinon un dossier « Archive »
  // à la racine (créé au premier archivage s'il n'existe pas).
  const archiveFolder = async (): Promise<string> => {
    const known = await folders()
    if (known.archive !== '') return known.archive
    const found = await call<GraphPage<{ id: string }>>(
      'graph.folder',
      `mailFolders?${query({ $filter: "displayName eq 'Archive'", $select: 'id' })}`
    )
    const id =
      found?.value?.[0]?.id ??
      required(
        await call<{ id?: string }>(
          'graph.folder',
          'mailFolders',
          jsonInit('POST', { displayName: 'Archive' })
        ),
        'dossier Archive'
      ).id ??
      ''
    if (id === '') throw new MailFailure('unknown', 'dossier Archive')
    folderCache.set(accountId, Promise.resolve({ ...known, archive: id }))
    return id
  }

  // ----- Expéditeurs -----

  // Adresses à qui le compte a déjà écrit, d'après ses derniers messages envoyés.
  const readRecipients = async (): Promise<ReadonlySet<string>> => {
    const page = await call<GraphPage<GraphMessage>>(
      'graph.list',
      `mailFolders/sentitems/messages?${query({
        $select: 'toRecipients,ccRecipients,bccRecipients',
        $orderby: 'sentDateTime desc',
        $top: String(SENT_SAMPLE_SIZE)
      })}`
    )
    return new Set(
      (page?.value ?? [])
        .flatMap((message) => [
          ...(message.toRecipients ?? []),
          ...(message.ccRecipients ?? []),
          ...(message.bccRecipients ?? [])
        ])
        .map((recipient) => (recipient.emailAddress?.address ?? '').trim().toLowerCase())
        .filter((address) => address !== '')
    )
  }

  // Ce que Plume sait des expéditeurs, pour classer leurs mails (PLU-136).
  const senderKnowledge = async (): Promise<SenderKnowledge> => {
    let reading = recipientCache.get(accountId)
    if (!reading) {
      reading = readRecipients()
      recipientCache.set(accountId, reading)
      // Un échec n'est pas gardé : la prochaine liste réessaie.
      const failed = reading
      failed.catch(() => {
        if (recipientCache.get(accountId) === failed) recipientCache.delete(accountId)
      })
    }
    const recipients = await reading
    return {
      chosen: (address) => chosenCategory(accountId, address),
      isKnown: (address) => address === own || recipients.has(address)
    }
  }

  // ----- Conversations -----

  // Messages d'une conversation (tous dossiers confondus), du plus ancien au
  // plus récent. fields : les champs à lire.
  const conversationMessages = async (
    threadId: string,
    fields: string,
    options: { expand?: boolean; prefer?: string[] } = {}
  ): Promise<GraphMessage[]> => {
    const params: Record<string, string> = {
      $filter: `conversationId eq ${quote(toGraphId(threadId))}`,
      $select: fields,
      $top: String(CONVERSATION_SIZE)
    }
    if (options.expand === true) params['$expand'] = EXTENDED_EXPAND
    const page = await call<GraphPage<GraphMessage>>(
      'graph.conversation',
      `messages?${query(params)}`,
      { prefer: options.prefer ?? [] }
    )
    return [...(page?.value ?? [])].sort(byTime)
  }

  // Une conversation relue pour la liste et gardée en mémoire ; null si elle
  // n'existe plus.
  const fetchThread = async (id: string): Promise<CachedThread | null> => {
    const since = readMark()
    const [known, knowledge, messages] = await Promise.all([
      folders(),
      senderKnowledge(),
      conversationMessages(id, LIST_FIELDS, { expand: true })
    ])
    if (messages.length === 0) {
      forgetThread(accountId, id)
      return null
    }
    const thread = {
      id,
      messages: messages.map((message) => asClassifiedMessage(message, known, knowledge))
    }
    const entry = cacheEntry(accountId, email, thread, historyOf(messages, knowledge))
    return rememberThread(accountId, id, entry, since)
  }

  // Une conversation gardée, si elle est à jour pour ces messages de la liste
  // (listed ; null : celle du cache convient), sinon relue.
  const loadThread = async (
    id: string,
    listed: readonly GraphMessage[] | null
  ): Promise<CachedThread> => {
    const cached = cachedThread(accountId, id)
    if (cached && (listed === null || isCurrent(cached, listed, await senderKnowledge()))) {
      return cached
    }
    const entry = await fetchThread(id)
    if (!entry) throw new MailFailure('unknown', `introuvable : conversation ${id}`)
    return entry
  }

  // ----- Liste -----

  // Adresse de la première page d'une boîte : son dossier, la recherche (ou
  // à défaut le tri par date) et les non lus.
  const listUrl = (listQuery: ThreadQuery): string => {
    const { labelIds, search, pageSize } = listQuery
    // Un dossier de l'utilisateur (PLU-89) : son identifiant, seul libellé demandé.
    const folder = labelIds.find(
      (label) => !['INBOX', 'SENT', 'TRASH', 'UNREAD', 'STARRED'].includes(label)
    )
    const base = folder
      ? `mailFolders/${encodeURIComponent(folder)}/messages`
      : labelIds.includes('TRASH')
        ? 'mailFolders/deleteditems/messages'
        : labelIds.includes('INBOX')
          ? 'mailFolders/inbox/messages'
          : labelIds.includes('SENT')
            ? 'mailFolders/sentitems/messages'
            : 'messages'
    const params: Record<string, string> = { $select: LIST_FIELDS, $top: String(pageSize) }
    // De quoi classer chaque message sans relire sa conversation (PLU-136).
    if (listQuery.category !== null) params['$expand'] = EXTENDED_EXPAND
    const translated = graphSearch(search, email)
    if (translated && 'filter' in translated) params['$filter'] = translated.filter
    else if (translated) params['$search'] = searchParam(translated.search)
    else {
      // Graph veut le champ du tri en tête du filtre.
      const filters = ['receivedDateTime ge 1900-01-01T00:00:00Z']
      if (labelIds.includes('UNREAD')) filters.push('isRead eq false')
      if (base === 'messages') filters.push('isDraft eq false')
      params['$filter'] = filters.join(' and ')
      params['$orderby'] = 'receivedDateTime desc'
    }
    return `${base}?${query(params)}`
  }

  // Conversations d'une page de la liste, dans l'ordre, avec leurs messages
  // listés. Hors corbeille, ni brouillon, ni courrier indésirable, ni message
  // supprimé ; les non lus seulement si on les demande (une recherche ne
  // peut pas les filtrer elle-même).
  const listConversations = async (
    listQuery: ThreadQuery
  ): Promise<{
    conversations: { id: string; listed: GraphMessage[] }[]
    nextPageToken: string | null
  }> => {
    const target = listQuery.pageToken ?? listUrl(listQuery)
    const [known, page] = await Promise.all([
      folders(),
      call<GraphPage<GraphMessage>>('graph.list', target).then((value) => required(value, 'liste'))
    ])
    const isTrash = listQuery.labelIds.includes('TRASH')
    const conversations = new Map<string, GraphMessage[]>()
    for (const message of page.value ?? []) {
      const labels = messageLabels(message, known)
      if (labels.includes('DRAFT') || labels.includes('SPAM')) continue
      if (!isTrash && labels.includes('TRASH')) continue
      if (listQuery.labelIds.includes('UNREAD') && !labels.includes('UNREAD')) continue
      const id = toLocalId(message.conversationId ?? message.id)
      conversations.set(id, [...(conversations.get(id) ?? []), message])
    }
    return {
      conversations: [...conversations].map(([id, listed]) => ({ id, listed })),
      nextPageToken: page['@odata.nextLink'] ?? null
    }
  }

  // Le morceau d'une conversation qui contient ce message ; null s'il n'y est plus.
  const pieceOfMessage = async (
    threadId: string,
    messageId: string
  ): Promise<MailThread | null> => {
    const entry = await loadThread(threadId, null)
    const id = [...entry.members].find(([, ids]) => ids.includes(messageId))?.[0]
    return entry.pieces.find((piece) => piece.id === id) ?? null
  }

  // ----- Rangement -----

  const update = (message: GraphMessage, changes: unknown): Promise<unknown> =>
    call('graph.update', `messages/${encodeURIComponent(message.id)}`, jsonInit('PATCH', changes))

  const move = (message: GraphMessage, destinationId: string): Promise<unknown> =>
    call(
      'graph.move',
      `messages/${encodeURIComponent(message.id)}/move`,
      jsonInit('POST', { destinationId })
    )

  const isOwnMessage = (message: GraphMessage, known: OutlookFolders): boolean =>
    (known.sentitems !== '' && message.parentFolderId === known.sentitems) ||
    emailAddress(formatRecipient(message.from)) === own

  // Applique à des messages les libellés de Gmail : lu / non lu, suivi, et la
  // boîte de réception (archiver, désarchiver). Les changements d'état
  // d'abord, puis les déplacements.
  const applyLabels = async (
    messages: readonly GraphMessage[],
    add: readonly string[],
    remove: readonly string[]
  ): Promise<void> => {
    const known = await folders()
    const shown = messages.filter((message) => message.isDraft !== true).sort(byTime)
    const last = shown.at(-1)
    const lastReceived = shown.filter((message) => !isOwnMessage(message, known)).at(-1) ?? last
    const updates: [GraphMessage, unknown][] = []
    if (remove.includes('UNREAD')) {
      for (const message of shown)
        if (message.isRead === false) updates.push([message, { isRead: true }])
    }
    // Non lu, comme une messagerie : le dernier message reçu suffit.
    if (add.includes('UNREAD') && lastReceived) updates.push([lastReceived, { isRead: false }])
    if (add.includes('STARRED') && last) updates.push([last, { flag: { flagStatus: 'flagged' } }])
    if (remove.includes('STARRED')) {
      for (const message of shown) {
        if (message.flag?.flagStatus === 'flagged') {
          updates.push([message, { flag: { flagStatus: 'notFlagged' } }])
        }
      }
    }
    await mapLimit(updates, CONVERSATION_CONCURRENCY, ([message, changes]) =>
      update(message, changes)
    )
    const moves: [GraphMessage, string][] = []
    if (remove.includes('INBOX')) {
      const inbox = shown.filter((message) => message.parentFolderId === known.inbox)
      if (inbox.length > 0) {
        const archive = await archiveFolder()
        for (const message of inbox) moves.push([message, archive])
      }
    }
    if (add.includes('INBOX')) {
      const archived = new Set([known.archive, known.deleteditems].filter((id) => id !== ''))
      for (const message of shown) {
        if (!archived.has(message.parentFolderId ?? '') || isOwnMessage(message, known)) continue
        moves.push([message, 'inbox'])
      }
    }
    await mapLimit(moves, CONVERSATION_CONCURRENCY, ([message, destination]) =>
      move(message, destination)
    )
  }

  // Met des messages à la corbeille (Éléments supprimés).
  const trashMessages = async (messages: readonly GraphMessage[]): Promise<void> => {
    const known = await folders()
    const kept = messages.filter(
      (message) => message.isDraft !== true && message.parentFolderId !== known.deleteditems
    )
    await mapLimit(kept, CONVERSATION_CONCURRENCY, (message) => move(message, 'deleteditems'))
  }

  // Les sort de la corbeille : les siens vers Éléments envoyés, les autres
  // vers la boîte de réception.
  const untrashMessages = async (messages: readonly GraphMessage[]): Promise<void> => {
    const known = await folders()
    const trashed = messages.filter((message) => message.parentFolderId === known.deleteditems)
    await mapLimit(trashed, CONVERSATION_CONCURRENCY, (message) =>
      move(message, isOwnMessage(message, known) ? 'sentitems' : 'inbox')
    )
  }

  // ----- Dossiers de l'utilisateur (PLU-89) -----

  // Tous les dossiers d'une liste (page après page).
  const folderPages = async (
    target: string
  ): Promise<(GraphFolderInfo & { childFolderCount?: number })[]> => {
    const found: (GraphFolderInfo & { childFolderCount?: number })[] = []
    for (let next: string | null = target; next !== null && found.length < MAX_FOLDERS;) {
      const page: GraphPage<GraphFolderInfo & { childFolderCount?: number }> | null = await call<
        GraphPage<GraphFolderInfo & { childFolderCount?: number }>
      >('graph.folder', next)
      found.push(...(page?.value ?? []))
      next = page?.['@odata.nextLink'] ?? null
    }
    return found
  }

  // Les dossiers de la racine, puis les sous-dossiers de ceux qui en ont.
  const allFolders = async (): Promise<GraphFolderInfo[]> => {
    const params = query({ $select: FOLDER_FIELDS, $top: String(FOLDER_PAGE_SIZE) })
    const all: (GraphFolderInfo & { childFolderCount?: number })[] = await folderPages(
      `mailFolders?${params}`
    )
    for (let index = 0; index < all.length && all.length < MAX_FOLDERS; index++) {
      const folder = all[index]
      if (!folder || (folder.childFolderCount ?? 0) === 0) continue
      all.push(
        ...(await folderPages(
          `mailFolders/${encodeURIComponent(folder.id)}/childFolders?${params}`
        ))
      )
    }
    return all
  }

  // Classe des messages dans un dossier ('inbox' : la boîte de réception ;
  // 'archive' : le dossier Archive).
  // Restent où ils sont : brouillons, envoyés, corbeille, indésirables, et
  // vers la boîte de réception ses propres messages.
  const moveMessagesTo = async (
    messages: readonly GraphMessage[],
    target: string
  ): Promise<void> => {
    const known = await folders()
    const destination =
      target === 'inbox' ? known.inbox : target === 'archive' ? await archiveFolder() : target
    const fixed = new Set(
      [known.sentitems, known.deleteditems, known.drafts, known.junkemail, known.outbox].filter(
        (id) => id !== ''
      )
    )
    const moving = messages.filter(
      (message) =>
        message.isDraft !== true &&
        message.parentFolderId !== destination &&
        !fixed.has(message.parentFolderId ?? '') &&
        (target !== 'inbox' || !isOwnMessage(message, known))
    )
    await mapLimit(moving, CONVERSATION_CONCURRENCY, (message) =>
      move(message, target === 'inbox' ? 'inbox' : destination)
    )
  }

  const readMessage = async (messageId: string, fields: string): Promise<GraphMessage | null> =>
    call<GraphMessage>(
      'graph.message',
      `messages/${segment(messageId)}?${query({ $select: fields, $expand: EXTENDED_EXPAND })}`
    )

  const readMessages = async (messageIds: readonly string[]): Promise<GraphMessage[]> => {
    const messages = await mapLimit(messageIds, CONVERSATION_CONCURRENCY, (id) =>
      call<GraphMessage>('graph.message', `messages/${segment(id)}?$select=${ACTION_FIELDS}`)
    )
    return messages.filter((message) => message !== null)
  }

  // ----- Lecture d'une conversation -----

  // Pièces d'un message : ses pièces jointes, et ses images intégrées (avec
  // leur contenu, lu tout de suite, et leur contentId). Les autres pièces ne
  // sont lues qu'à la demande (readAttachment).
  const messageParts = async (message: GraphMessage, html: string): Promise<PartSource[]> => {
    const localId = toLocalId(message.id)
    const page = await call<GraphPage<GraphAttachment>>(
      'graph.attachments',
      `messages/${encodeURIComponent(message.id)}/attachments?$select=id,name,contentType,size,isInline`
    )
    const lowerHtml = html.toLowerCase()
    const items = (page?.value ?? []).map((item, index) => ({ item, partId: String(index + 1) }))
    const parts = await mapLimit(items, CONVERSATION_CONCURRENCY, async ({ item, partId }) => {
      const type = item['@odata.type'] ?? ''
      // Lien vers un fichier OneDrive : rien à télécharger ici.
      if (type.endsWith('referenceAttachment')) return null
      const isItem = type.endsWith('itemAttachment')
      const size = item.size ?? 0
      let contentId: string | null = null
      let data: string | null = null
      const mayBeInline = item.isInline === true || lowerHtml.includes('cid:')
      if (!isItem && mayBeInline && size <= MAX_INLINE_BYTES) {
        const full = await call<GraphAttachment>(
          'graph.attachment',
          `messages/${encodeURIComponent(message.id)}/attachments/${encodeURIComponent(item.id)}`
        )
        contentId = full?.contentId?.trim().replace(/^<|>$/g, '').trim() || null
        data = full?.contentBytes
          ? Buffer.from(full.contentBytes, 'base64').toString('base64url')
          : null
      }
      const isInline = contentId !== null && lowerHtml.includes(`cid:${contentId.toLowerCase()}`)
      const name = (item.name ?? '').trim()
      if (!isInline && name === '') return null
      const filename = isItem && name !== '' && !/\.eml$/i.test(name) ? `${name}.eml` : name
      const mailPart: MailPart = {
        partId,
        filename: isInline ? '' : filename,
        mimeType: (
          item.contentType ?? (isItem ? 'message/rfc822' : 'application/octet-stream')
        ).toLowerCase(),
        size,
        contentId,
        isInline
      }
      const source: PartSource = {
        messageId: localId,
        part: mailPart,
        attachmentId: data === null ? item.id : null,
        data
      }
      return source
    })
    return parts.filter((part) => part !== null)
  }

  // En-têtes Thread-Index et Thread-Topic d'une réponse dans cette
  // conversation (src/main/mail/outlook-format.ts) ; vide si on ne peut pas
  // les lire.
  const threadHeaders = async (threadId: string): Promise<string> => {
    const messages = await conversationMessages(
      threadOfPiece(threadId),
      'id,subject,conversationIndex,receivedDateTime,sentDateTime'
    ).catch(() => [])
    const first = messages[0]
    const last = messages.at(-1)
    const index = last?.conversationIndex
      ? replyThreadIndex(last.conversationIndex, Date.now(), Math.random())
      : null
    if (index === null) return ''
    const topic = normalizeSubject(first?.subject ?? '').replace(/[\r\n]+/g, ' ')
    return `Thread-Index: ${index}\r\n${topic === '' ? '' : `Thread-Topic: ${encodeHeaderText(topic)}\r\n`}`
  }

  // Message MIME pour Graph : en base64, avec les en-têtes de la conversation
  // pour une réponse.
  const mimeBody = async (raw: Buffer, threadId: string | null): Promise<string> => {
    if (raw.byteLength > MAX_MESSAGE_BYTES) throw new MailFailure('refused', 'message trop lourd')
    const extra = threadId === null ? '' : await threadHeaders(threadId)
    return Buffer.concat([Buffer.from(extra, 'utf8'), raw]).toString('base64')
  }

  const createDraft = async (raw: Buffer, threadId: string | null): Promise<string> => {
    const draft = await call<{ id?: string }>('graph.draft', 'messages', {
      method: 'POST',
      body: await mimeBody(raw, threadId),
      contentType: 'text/plain'
    })
    return toLocalId(required(draft?.id ?? null, 'brouillon'))
  }

  const deleteDraft = async (draftId: string): Promise<void> => {
    await call('graph.delete', `messages/${segment(draftId)}`, { method: 'DELETE' })
  }

  return {
    // L'état de départ du suivi : aucun appel ici, la première lecture des
    // requêtes delta a lieu au premier regard (changesSince).
    getProfile: async () => {
      const me = required(
        await call<{ mail?: string | null; userPrincipalName?: string }>(
          'graph.me',
          'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName'
        ),
        'profil'
      )
      const since = Date.now() - DELTA_MARGIN_MS
      const start = new Date(since - DELTA_WINDOW_MS).toISOString().replace(/\.\d+Z$/, 'Z')
      const deltaUrl = (folder: string): string =>
        `${API_URL}/mailFolders/${folder}/messages/delta?${query({
          $select: DELTA_FIELDS,
          $filter: `receivedDateTime ge ${start}`
        })}`
      const history: OutlookHistory = {
        inbox: { link: deltaUrl('inbox'), ready: false },
        sent: { link: deltaUrl('sentitems'), ready: false },
        since
      }
      return { email: me.mail ?? me.userPrincipalName ?? '', historyId: JSON.stringify(history) }
    },

    listThreads: async (listQuery, options = {}) => {
      const { category } = listQuery
      const [page, known, knowledge] = await Promise.all([
        listConversations(listQuery),
        folders(),
        senderKnowledge()
      ])
      // Une conversation dont le dernier message reçu est d'une autre boîte
      // (PLU-136) n'est pas lue : elle ne serait pas affichée.
      const isWanted = (listed: readonly GraphMessage[]): boolean => {
        const last = listed.find((message) => !isOwnMessage(message, known))
        if (category === null || !last) return true
        const { labelIds } = asClassifiedMessage(last, known, knowledge)
        return categoryOfLabels(labelIds ?? []) === category
      }
      const entries = await loadInGroups(
        page.conversations.filter(({ listed }) => isWanted(listed)),
        CONVERSATION_CONCURRENCY,
        ({ id, listed }) => {
          const cached = cachedThread(accountId, id)
          return cached && isCurrent(cached, listed, knowledge) ? cached : undefined
        },
        ({ id, listed }) => loadThread(id, listed),
        options
      )
      const result: ThreadPage = {
        threads: entries.flatMap(({ pieces }) => pieces),
        nextPageToken: page.nextPageToken
      }
      return result
    },

    cachedThreads: async (listQuery) => {
      const [knowledge, page] = await Promise.all([senderKnowledge(), listConversations(listQuery)])
      const threads: MailThread[] = []
      const missing: { id: string; historyId: string }[] = []
      for (const { id, listed } of page.conversations) {
        const cached = cachedThread(accountId, id)
        if (cached && isCurrent(cached, listed, knowledge)) threads.push(...cached.pieces)
        else missing.push({ id, historyId: historyOf(listed, knowledge) })
      }
      return { threads, missing, listed: page.conversations.length }
    },

    refreshThreads: async (ids) => {
      const entries = await mapLimit(ids, CONVERSATION_CONCURRENCY, async (id) => {
        const entry = await fetchThread(id)
        return [id, entry ? entry.pieces : null] as const
      })
      return new Map(entries)
    },

    readThread: async (id) => {
      const threadId = threadOfPiece(id)
      const since = readMark()
      // Le corps tel qu'il est (HTML le plus souvent), et sa version texte.
      const [known, knowledge, graphMessages, texts] = await Promise.all([
        folders(),
        senderKnowledge(),
        conversationMessages(threadId, FULL_FIELDS, { expand: true }),
        conversationMessages(threadId, 'id,body,receivedDateTime,sentDateTime', {
          prefer: ['outlook.body-content-type="text"']
        })
      ])
      if (graphMessages.length === 0) throw new MailFailure('unknown', `introuvable : ${threadId}`)
      const textOf = new Map(texts.map((message) => [message.id, message.body?.content ?? '']))
      const byLocalId = new Map(graphMessages.map((message) => [toLocalId(message.id), message]))
      const thread = {
        id: threadId,
        messages: graphMessages.map((message) => asClassifiedMessage(message, known, knowledge))
      }
      const entry = cacheEntry(accountId, email, thread, historyOf(graphMessages, knowledge))
      rememberThread(accountId, threadId, entry, since)
      const pieces = piecesOf(thread, email)
      const piece = pieces.find((item) => item.id === id)
      if (!piece) throw new MailFailure('unknown', `morceau introuvable : ${id}`)
      const pieceOf = new Map(
        pieces.flatMap((item) => item.messages.map((message) => [message.id, item.id] as const))
      )
      const sources: PartSource[] = []
      const replyHeaders = new Map<string, ReplyHeaders>()
      const all = await Promise.all(
        pieces
          .flatMap(({ messages }) => shownMessages(messages))
          .map(async (message): Promise<MailMessage> => {
            const { payload } = message
            const graphMessage = byLocalId.get(message.id)
            const isShown = pieceOf.get(message.id) === id
            replyHeaders.set(message.id, {
              messageId: header(payload, 'Message-ID').trim(),
              inReplyTo: header(payload, 'In-Reply-To').trim(),
              references: header(payload, 'References').trim(),
              listUnsubscribe: header(payload, 'List-Unsubscribe').trim(),
              listUnsubscribePost: header(payload, 'List-Unsubscribe-Post').trim(),
              listId: header(payload, 'List-Id').trim(),
              isSpam: message.labelIds?.includes('SPAM') ?? false
            })
            const body = graphMessage?.body
            const html = body?.contentType?.toLowerCase() === 'html' ? (body.content ?? '') : ''
            const plain =
              textOf.get(graphMessage?.id ?? '') ?? (html === '' ? (body?.content ?? '') : '')
            const hasParts =
              graphMessage !== undefined &&
              (graphMessage.hasAttachments === true || html.toLowerCase().includes('cid:'))
            const parts = isShown && hasParts ? await messageParts(graphMessage, html) : []
            sources.push(...parts)
            const from = header(payload, 'From')
            const isOwn =
              (message.labelIds?.includes('SENT') ?? false) || emailAddress(from) === own
            return {
              id: message.id,
              threadId,
              from,
              to: header(payload, 'To'),
              cc: header(payload, 'Cc'),
              replyTo: header(payload, 'Reply-To'),
              date: Number(message.internalDate ?? 0),
              subject: header(payload, 'Subject').trim(),
              isOwn,
              text: plain,
              html,
              parts: parts.map(({ part }) => part),
              isNewsletter: header(payload, 'List-Unsubscribe') !== '',
              // Calculé par src/main/mail/index.ts (PLU-79).
              unsubscribe: null,
              // Calculé avec les autres fils de la conversation (src/main/mail/index.ts).
              isReply: false,
              // Verdict de Microsoft à la réception (PLU-66).
              isUnverified:
                !isOwn && isUnverifiedByMicrosoft(headerValues(payload, 'Authentication-Results'))
            }
          })
      )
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
      const entry = await loadThread(threadId, null)
      if (id === threadId && entry.pieces.length <= 1) return null
      const members = entry.members.get(id)
      if (!members) throw new MailFailure('unknown', `morceau introuvable : ${id}`)
      return members
    },

    findMessages: async (search, max) => {
      const translated = graphSearch(search, email)
      if (!translated) return []
      const params: Record<string, string> = { $select: LIST_FIELDS, $top: String(max) }
      if ('filter' in translated) params['$filter'] = translated.filter
      else params['$search'] = searchParam(translated.search)
      const page = required(
        await call<GraphPage<GraphMessage>>('graph.list', `messages?${query(params)}`),
        'recherche'
      )
      const found = await mapLimit(page.value ?? [], CONVERSATION_CONCURRENCY, async (message) => {
        if (message.isDraft === true) return null
        const thread = await pieceOfMessage(
          toLocalId(message.conversationId ?? message.id),
          toLocalId(message.id)
        )
        if (!thread) return null
        const result: FoundMessage = {
          id: toLocalId(message.id),
          from: formatRecipient(message.from),
          subject: (message.subject ?? '').trim(),
          date: messageTime(message),
          snippet: (message.bodyPreview ?? '').replace(/\s+/g, ' ').trim(),
          thread
        }
        return result
      })
      return found.filter((message) => message !== null)
    },

    readAttachment: async ({ messageId, attachmentId }) => {
      const response = await request(
        'graph.attachment',
        `messages/${segment(messageId)}/attachments/${encodeURIComponent(attachmentId)}/$value`
      )
      if (!response) throw new MailFailure('unknown', 'pièce jointe introuvable')
      return Buffer.from(await response.arrayBuffer())
    },

    senderName: async () => {
      const me = await call<{ displayName?: string }>(
        'graph.me',
        'https://graph.microsoft.com/v1.0/me?$select=displayName'
      )
      return me?.displayName?.trim() ?? ''
    },

    maxMessageBytes: MAX_MESSAGE_BYTES,

    send: async (raw, threadId) => {
      await call('graph.send', 'sendMail', {
        method: 'POST',
        body: await mimeBody(raw, threadId),
        contentType: 'text/plain'
      })
      recipientCache.delete(accountId)
    },

    createDraft,

    // Un brouillon MIME ne se modifie pas : le nouveau remplace l'ancien.
    updateDraft: async (draftId, raw, threadId) => {
      const next = await createDraft(raw, threadId)
      await deleteDraft(draftId).catch(() => undefined)
      return next
    },

    deleteDraft,

    modifyLabels: async (threadId, add, remove) => {
      await applyLabels(await conversationMessages(threadId, ACTION_FIELDS), add, remove)
    },

    trash: async (threadId) => {
      await trashMessages(await conversationMessages(threadId, ACTION_FIELDS))
    },

    untrash: async (threadId) => {
      await untrashMessages(await conversationMessages(threadId, ACTION_FIELDS))
    },

    modifyMessageLabels: async (messageId, add, remove) => {
      await applyLabels(await readMessages([messageId]), add, remove)
    },

    modifyMessagesLabels: async (messageIds, add, remove) => {
      await applyLabels(await readMessages(messageIds), add, remove)
    },

    trashMessage: async (messageId) => {
      await trashMessages(await readMessages([messageId]))
    },

    untrashMessage: async (messageId) => {
      await untrashMessages(await readMessages([messageId]))
    },

    // Messages non lus de la boîte de réception, par conversation, dans la limite
    // de UNREAD_PAGES pages. Une conversation pas encore gardée est classée
    // d'après son dernier message listé, sans la relire.
    unreadInbox: async () => {
      const [known, knowledge] = await Promise.all([folders(), senderKnowledge()])
      const conversations = new Map<string, GraphMessage[]>()
      let target: string | undefined = `mailFolders/inbox/messages?${query({
        $filter: 'receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false',
        $orderby: 'receivedDateTime desc',
        $select: LIST_FIELDS,
        $expand: EXTENDED_EXPAND,
        $top: String(UNREAD_PAGE_TOP)
      })}`
      for (let pages = 0; target !== undefined && pages < UNREAD_PAGES; pages++) {
        const page: GraphPage<GraphMessage> | null = await call('graph.list', target)
        for (const message of page?.value ?? []) {
          if (message.isDraft === true) continue
          const id = toLocalId(message.conversationId ?? message.id)
          conversations.set(id, [...(conversations.get(id) ?? []), message])
        }
        target = page?.['@odata.nextLink']
      }
      const result: UnreadInbox = { threads: [], missing: [], overflow: [] }
      for (const [id, listed] of conversations) {
        const cached = cachedThread(accountId, id)
        const [last] = listed
        if (cached && isCurrent(cached, listed, knowledge)) result.threads.push(...cached.pieces)
        else if (last) {
          const { labelIds } = asClassifiedMessage(last, known, knowledge)
          result.missing.push({ id, historyId: null, category: categoryOfLabels(labelIds ?? []) })
        }
      }
      return result
    },

    // Requêtes delta de la boîte de réception et des éléments envoyés depuis
    // leur dernier état. La première lecture de chacune (ready faux) ne
    // signale rien. Sont « ajoutés » les messages de la boîte de réception
    // reçus après since. Au-delà de DELTA_PAGES pages, les conversations
    // changées ne sont pas toutes connues (threadIds : null).
    changesSince: async (historyId) => {
      const history = parseHistory(historyId)
      if (!history) return { tooOld: true }
      const added: AddedMessage[] = []
      const threadIds = new Set<string>()
      let changed = false
      let isComplete = true
      let since = history.since
      for (const name of ['inbox', 'sent'] as const) {
        const state = history[name]
        const wasReady = state.ready
        let link = state.link
        let isDone = false
        for (let pages = 0; pages < (wasReady ? DELTA_PAGES : INITIAL_DELTA_PAGES); pages++) {
          let page: GraphPage<DeltaItem> | null
          try {
            page = await call<GraphPage<DeltaItem>>('graph.delta', link, {
              prefer: [`odata.maxpagesize=${String(DELTA_PAGE_SIZE)}`]
            })
          } catch (error) {
            // Suivi expiré chez Microsoft : tout relire.
            if (error instanceof MailFailure && /syncstate/i.test(error.message))
              return { tooOld: true }
            throw error
          }
          if (page === null) return { tooOld: true }
          if (wasReady) {
            for (const item of page.value ?? []) {
              changed = true
              // Un mail envoyé (d'ici ou d'ailleurs) : peut-être à une nouvelle adresse.
              if (name === 'sent') recipientCache.delete(accountId)
              if (item['@removed'] !== undefined) {
                const thread = cachedThreadOf(accountId, toLocalId(item.id))
                if (thread !== null) threadIds.add(thread)
                continue
              }
              const threadId = toLocalId(item.conversationId ?? item.id)
              threadIds.add(threadId)
              const received = messageTime(item)
              if (name === 'inbox' && item.isDraft !== true && received > history.since) {
                added.push({
                  id: toLocalId(item.id),
                  threadId,
                  labelIds: item.isRead === false ? ['INBOX', 'UNREAD'] : ['INBOX']
                })
                since = Math.max(since, received)
              }
            }
          }
          const delta = page['@odata.deltaLink']
          const next = page['@odata.nextLink']
          if (delta !== undefined) {
            link = delta
            isDone = true
            break
          }
          if (next === undefined) {
            isDone = true
            break
          }
          link = next
        }
        if (wasReady && !isDone) isComplete = false
        history[name] = { link, ready: wasReady || isDone }
      }
      history.since = since
      return {
        changed,
        historyId: JSON.stringify(history),
        added,
        threadIds: isComplete ? [...threadIds] : null
      }
    },

    incomingMessage: async (messageId) => {
      const [known, knowledge, message] = await Promise.all([
        folders(),
        senderKnowledge(),
        readMessage(messageId, LIST_FIELDS)
      ])
      if (!message) return null
      const gmail = asClassifiedMessage(message, known, knowledge)
      const result: IncomingMessage = {
        id: gmail.id,
        threadId: gmail.threadId,
        labelIds: gmail.labelIds ?? [],
        from: header(gmail.payload, 'From'),
        subject: header(gmail.payload, 'Subject').trim(),
        snippet: gmail.snippet ?? '',
        isNewsletter: header(gmail.payload, 'List-Unsubscribe') !== ''
      }
      return result
    },

    // Un message est dans un seul dossier : classer, c'est déplacer.
    multipleFolders: false,

    listFolders: async () => {
      const [known, all] = await Promise.all([folders(), allFolders()])
      return outlookFolders(all, knownFolderIds(known)).map((folder): ProviderFolder => ({
        ...folder,
        color: null
      }))
    },

    createFolder: async (name, parentId) => {
      const target =
        parentId === null
          ? 'mailFolders'
          : `mailFolders/${encodeURIComponent(parentId)}/childFolders`
      const created = await call<{ id?: string }>(
        'graph.createFolder',
        target,
        jsonInit('POST', { displayName: name.trim() })
      )
      return required(created?.id ?? null, 'dossier créé')
    },

    renameFolder: async (id, name) => {
      await call(
        'graph.update',
        `mailFolders/${encodeURIComponent(id)}`,
        jsonInit('PATCH', { displayName: name.trim() })
      )
      return id
    },

    // Outlook le range, avec ses mails, dans Éléments supprimés.
    deleteFolder: async (id) => {
      await call('graph.delete', `mailFolders/${encodeURIComponent(id)}`, { method: 'DELETE' })
    },

    moveThread: async (threadId, target) => {
      await moveMessagesTo(
        await conversationMessages(threadOfPiece(threadId), ACTION_FIELDS),
        target
      )
    },

    moveMessages: async (messageIds, target) => {
      await moveMessagesTo(await readMessages(messageIds), target)
    }
  }
}
