// Cache des fils de Plume Mail (PLU-70, PLU-140, PLU-141) : les résumés des fils
// déjà lus, par compte. Une boîte déjà lue s'affiche depuis ce cache à chaque clic,
// avant la réponse du service : il doit donc rester juste. Sans Electron, testé par
// src/main/mail/thread-cache.test.ts.
//
// Mémoire et disque (PLU-141) : tout est dans la base du compte
// (src/main/mail/mail-store.ts, ouverte par cache-store.ts) ; la mémoire n'a que les
// fils qui servent, relus un par un. Un changement est fait en mémoire, puis écrit
// avec les autres (flushCache) : au plus tard quand on relit la base.
//
// Confiance (PLU-141) : un fil vérifié (isChecked) est à jour au point de
// l'historique du compte, enregistré avec lui (saveHistoryPoint). Quand ce point ne
// permet plus de suivre les changements (historique expiré, trop de changements),
// distrustCache le dit pour tous : chaque fil est à vérifier avant de resservir. Une
// lecture partie avant (since) ne rend pas sa confiance à un fil. Une boîte lue chez
// le service est ensuite connue en entier jusqu'à une date (markBoxRead) : tant que
// l'historique est suivi, keptBox la donne sans rien redemander.
//
// Actions faites dans Plume (archiver, supprimer, classer, lu…) : beginChange
// les applique tout de suite à ce qui est affiché (withPending), sans toucher
// aux fils gardés ; endChange les y inscrit une fois acceptées par le service,
// ou les oublie s'il refuse. Une lecture partie avant la fin d'une action peut
// revenir avec le fil d'avant : l'action y est appliquée aussi (rememberThread,
// since).
//
// Fils archivés ou supprimés ailleurs pendant que Plume était fermé : ils ne
// sortent plus dans la page de leur boîte, et rien ne les ferait relire.
// unlistedThreads les trouve en comparant la page lue au cache.

import type { MailAccountId, MailThread } from '../../shared/mail'
import { MAIL_CATEGORIES } from '../../shared/mail-categories.ts'
import { threadOfPiece } from '../../shared/mail-forward.ts'
import { matchesFolder } from '../../shared/mail-list.ts'
import type { TrackedFolder } from '../../shared/mail-live'
import {
  MailStore,
  WHOLE_BOX,
  type BoxPlace,
  type MessageLabels,
  type StoreBatch,
  type StoredThread
} from './mail-store.ts'

// Fils gardés en mémoire, tous comptes confondus.
const MAX_CACHED_THREADS = 2000
// Actions terminées retenues, pour les lectures parties avant leur fin.
const MAX_SETTLED_CHANGES = 200
// Boîtes dont le cache suit les fils (TrackedFolder).
const TRACKED_FOLDERS: readonly TrackedFolder[] = [...MAIL_CATEGORIES, 'trash']
// Limites d'une base en mémoire (pas de chiffrement du système, tests).
const MEMORY_LIMITS = { maxBytes: 50 * 1024 * 1024, maxThreads: MAX_CACHED_THREADS }

// Un fil déjà lu : le résumé de chacun de ses morceaux (le fil lui-même en
// premier), les identifiants Gmail de leurs messages, par morceau, et les libellés
// de tous ses messages, dans l'ordre du fil.
export interface CachedThread {
  historyId: string
  pieces: MailThread[]
  members: Map<string, string[]>
  messages: MessageLabels[]
}

// Un fil en mémoire : le moment où sa lecture chez le service est partie, celui de
// son dernier changement (0 : relu du disque), et s'il est à jour au point de
// l'historique du compte (PLU-141).
export interface KeptThread extends CachedThread {
  readAt: number
  changedAt: number
  isChecked: boolean
}

// Action en cours, ou terminée (endedAt), sur des fils (ou des morceaux de fil).
export interface LocalChange {
  accountId: MailAccountId
  threadIds: ReadonlySet<string>
  change: (thread: MailThread) => MailThread
  endedAt: number | null
}

// Fils déjà lus, par « compte:fil ».
const threadCache = new Map<string, KeptThread>()
// Base de chaque compte, et ce qui attend d'y être écrit (threads : les fils
// changés, pris en mémoire au moment d'écrire).
const stores = new Map<MailAccountId, MailStore>()
type PendingWrite = Omit<StoreBatch, 'threads'> & { threads: Set<string> }
const pendingWrites = new Map<MailAccountId, PendingWrite>()
// Moment où l'on a cessé de croire les fils d'un compte (distrustCache).
const distrustedAt = new Map<MailAccountId, number>()
// Prévenus quand les fils gardés d'un compte changent (enregistrement sur le disque).
const listeners: ((accountId: MailAccountId) => void)[] = []
// Actions, dans l'ordre où elles ont été demandées.
let localChanges: LocalChange[] = []
// Compteur des changements : il ordonne les lectures et les actions.
let clock = 0

const cacheKey = (accountId: MailAccountId, threadId: string): string => `${accountId}:${threadId}`

// Moment présent, à noter avant une lecture : ce qui change ensuite est après, et une
// lecture partie plus tard l'emporte.
export const readMark = (): number => ++clock

function* entriesOf(accountId: MailAccountId): Generator<[string, KeptThread]> {
  const prefix = cacheKey(accountId, '')
  for (const [key, entry] of threadCache) {
    if (key.startsWith(prefix)) yield [key.slice(prefix.length), entry]
  }
}

// Le fil passe en dernier (le plus récemment utilisé) ; le plus ancien laisse
// sa place au-delà de MAX_CACHED_THREADS, une fois écrit.
function touchThread(key: string, entry: KeptThread): void {
  threadCache.delete(key)
  threadCache.set(key, entry)
  if (threadCache.size <= MAX_CACHED_THREADS) return
  const oldest = threadCache.keys().next().value
  if (oldest === undefined) return
  const [accountId = '', threadId = ''] = oldest.split(':')
  if (pendingWrites.get(accountId)?.threads.has(threadId) && !tryFlush(accountId)) return
  threadCache.delete(oldest)
}

// ----- Disque (PLU-141) -----

function storeOf(accountId: MailAccountId): MailStore {
  let store = stores.get(accountId)
  if (!store) {
    store = MailStore.inMemory({ ...MEMORY_LIMITS, canAdd: () => true })
    stores.set(accountId, store)
  }
  return store
}

// Branche la base d'un compte : ce que l'on savait déjà de lui y sera écrit.
export function attachStore(accountId: MailAccountId, store: MailStore): void {
  stores.get(accountId)?.close()
  stores.set(accountId, store)
  for (const [threadId] of entriesOf(accountId)) pendingOf(accountId).threads.add(threadId)
}

function pendingOf(accountId: MailAccountId): PendingWrite {
  let pending = pendingWrites.get(accountId)
  if (!pending) {
    pending = {
      uncheck: false,
      threads: new Set(),
      checked: [],
      aside: [],
      gone: [],
      reads: new Map(),
      historyId: null
    }
    pendingWrites.set(accountId, pending)
  }
  return pending
}

// Place d'un fil dans chaque boîte où il a un morceau. sureDate : le service range
// un fil par la date de son dernier message, ou de son dernier message reçu ; il
// est au moins aussi récent que la plus ancienne des deux.
function placesOf(pieces: readonly MailThread[]): BoxPlace[] {
  return TRACKED_FOLDERS.flatMap((box) => {
    const shown = pieces.filter((piece) => matchesFolder(piece, box))
    if (shown.length === 0) return []
    const sureDates = shown.map(({ date, categoryDate }) =>
      categoryDate > 0 ? Math.min(date, categoryDate) : date
    )
    return [
      { box, date: Math.max(...shown.map(({ date }) => date)), sureDate: Math.max(...sureDates) }
    ]
  })
}

// Écrit tout ce qui attend pour un compte, d'un bloc : les fils changés et le point
// de l'historique qui les couvre. Une erreur remonte, et tout attend encore.
export function flushCache(accountId: MailAccountId): void {
  const pending = pendingWrites.get(accountId)
  if (!pending) return
  storeOf(accountId).commit({
    ...pending,
    threads: [...pending.threads].flatMap((id) => {
      const entry = threadCache.get(cacheKey(accountId, id))
      if (!entry) return []
      const { historyId, pieces, members, messages, isChecked } = entry
      const thread = { id, historyId, isChecked, pieces, members: [...members], messages }
      return [{ thread, places: placesOf(pieces) }]
    })
  })
  pendingWrites.delete(accountId)
}

// Écrit ce qui attend avant une lecture de la base ; faux si l'écriture échoue (le
// disque refuse) : ce qui attend sera réessayé.
function tryFlush(accountId: MailAccountId): boolean {
  try {
    flushCache(accountId)
    return true
  } catch {
    return false
  }
}

// La base d'un compte, à jour de tout ce qui a changé en mémoire.
function freshStore(accountId: MailAccountId): MailStore {
  tryFlush(accountId)
  return storeOf(accountId)
}

// Un fil relu de la base et remis en mémoire ; undefined s'il n'y est pas.
function loadThread(accountId: MailAccountId, threadId: string): KeptThread | undefined {
  const pending = pendingWrites.get(accountId)
  if (pending?.gone.includes(threadId)) return undefined
  // Pas encore écrit : la base le croirait vérifié, ou dans ses boîtes.
  const store =
    pending && (pending.uncheck || pending.aside.includes(threadId))
      ? freshStore(accountId)
      : storeOf(accountId)
  const stored = store.thread(threadId)
  if (!stored) return undefined
  const { historyId, isChecked, pieces, members, messages } = stored
  return {
    historyId,
    isChecked,
    pieces,
    members: new Map(members),
    messages,
    readAt: 0,
    changedAt: 0
  }
}

// Reprend les fils d'un cache plus ancien (cache-format.ts), du plus récemment
// utilisé au plus ancien, et les boîtes déjà lues. Ils restent à vérifier.
export function importThreads(
  accountId: MailAccountId,
  threads: readonly StoredThread[],
  folders: readonly TrackedFolder[]
): void {
  storeOf(accountId).commit({
    uncheck: true,
    threads: [...threads].reverse().map((thread) => ({ thread, places: placesOf(thread.pieces) })),
    checked: [],
    aside: [],
    gone: [],
    reads: new Map(folders.map((folder) => [folder, null])),
    historyId: null
  })
}

// Au-delà des limites, efface les fils ouverts il y a le plus longtemps, au plus max
// à la fois ; vrai s'il y en avait.
export function evictOldest(accountId: MailAccountId, max: number): boolean {
  const ids = freshStore(accountId).evict(max)
  for (const id of ids) threadCache.delete(cacheKey(accountId, id))
  return ids.length > 0
}

// Nombre de fils gardés pour un compte.
export const keptThreadCount = (accountId: MailAccountId): number => freshStore(accountId).count()

// ----- Confiance (PLU-141) -----

// Vrai si une lecture partie à ce moment (readMark) compte encore.
const isTrusted = (accountId: MailAccountId, since: number): boolean =>
  since >= (distrustedAt.get(accountId) ?? 0)

// Point de l'historique enregistré avec les fils ; null s'il n'y en a pas.
export function historyPoint(accountId: MailAccountId): string | null {
  return pendingWrites.get(accountId)?.historyId ?? storeOf(accountId).historyId()
}

// Le cache est à jour jusqu'à ce point : à n'appeler qu'une fois tous les
// changements d'avant appliqués. Ils sont écrits avec lui.
export function saveHistoryPoint(accountId: MailAccountId, historyId: string): void {
  if (historyPoint(accountId) === historyId) return
  pendingOf(accountId).historyId = historyId
  notify(accountId)
}

// On ne sait plus ce qui a changé avant ce point : chaque fil est à vérifier, et
// chaque boîte à relire.
export function distrustCache(accountId: MailAccountId, historyId: string): void {
  distrustedAt.set(accountId, ++clock)
  for (const [, entry] of entriesOf(accountId)) entry.isChecked = false
  const pending = pendingOf(accountId)
  pending.uncheck = true
  pending.checked = []
  for (const folder of pending.reads.keys()) pending.reads.set(folder, null)
  pending.historyId = historyId
  notify(accountId)
}

// Ces fils ont changé avant ce point, trop nombreux pour être relus un par un : eux
// seuls sont à vérifier, et les boîtes à relire.
export function doubtThreads(
  accountId: MailAccountId,
  threadIds: readonly string[],
  historyId: string
): void {
  distrustedAt.set(accountId, ++clock)
  for (const id of threadIds) {
    const entry = cachedThread(accountId, id)
    if (!entry) continue
    entry.isChecked = false
    pendingOf(accountId).threads.add(id)
  }
  uncoverBoxes(accountId)
  saveHistoryPoint(accountId, historyId)
}

// Le service vient de donner la version (historyId) de ces fils : ceux qui n'ont
// pas bougé sont à jour. since : le moment où on la lui a demandée.
export function confirmThreads(
  accountId: MailAccountId,
  versions: readonly { id: string; historyId: string }[],
  since: number
): void {
  if (!isTrusted(accountId, since)) return
  const known = versions.filter(({ id, historyId }) => {
    const entry = threadCache.get(cacheKey(accountId, id))
    if (!entry) return true
    if (entry.isChecked || entry.historyId !== historyId) return false
    entry.isChecked = true
    return true
  })
  if (known.length === 0) return
  pendingOf(accountId).checked.push(...known)
  notify(accountId)
}

// Fils à vérifier, du plus récemment ouvert au plus ancien.
export const uncheckedThreads = (accountId: MailAccountId): string[] =>
  freshStore(accountId).unchecked()

// La boîte vient d'être lue chez le service, jusqu'à cette date (WHOLE_BOX : en
// entier ; null : ses changements ne seront pas suivis). since : le moment où elle a été demandée.
export function markBoxRead(
  accountId: MailAccountId,
  folder: TrackedFolder,
  coveredFrom: number | null,
  since: number
): void {
  pendingOf(accountId).reads.set(folder, isTrusted(accountId, since) ? coveredFrom : null)
  notify(accountId)
}

// Les boîtes du compte seront relues chez le service (« Actualiser »).
export function uncoverBoxes(accountId: MailAccountId): void {
  const store = freshStore(accountId)
  for (const folder of TRACKED_FOLDERS) {
    if (store.isListed(folder)) pendingOf(accountId).reads.set(folder, null)
  }
}

// Vrai si la première page de cette boîte (max fils) a déjà été lue pour le compte :
// le cache en contient alors les fils les plus récents. Une boîte seulement préparée
// (quelques fils) ne compte pas.
export function isBoxListed(accountId: MailAccountId, folder: TrackedFolder, max: number): boolean {
  const store = freshStore(accountId)
  if (!store.isListed(folder)) return false
  const coveredFrom = store.coveredFrom(folder)
  return coveredFrom === null || keptBox(accountId, folder, max) !== null
}

// Première page d'une boîte dont le cache connaît tous les fils : rien à redemander
// au service, une fois l'historique lu. null : elle est à relire. isWhole : il n'y
// en a pas d'autres.
export function keptBox(
  accountId: MailAccountId,
  folder: TrackedFolder,
  max: number
): { threads: MailThread[]; isWhole: boolean } | null {
  const store = freshStore(accountId)
  const coveredFrom = store.coveredFrom(folder)
  if (coveredFrom === null) return null
  const isWhole = coveredFrom === WHOLE_BOX
  const count = store.newest(folder, max + 1, isWhole ? 0 : coveredFrom).length
  if (!isWhole && count < max) return null
  return { threads: cachedFolder(accountId, folder, max), isWhole: isWhole && count <= max }
}

function notify(accountId: MailAccountId): void {
  for (const listener of listeners) listener(accountId)
}

// Appelée quand les fils gardés d'un compte changent.
export function onCacheChange(listener: (accountId: MailAccountId) => void): void {
  listeners.push(listener)
}

// Applique à un résumé les actions qui conviennent.
function applyChanges(
  accountId: MailAccountId,
  thread: MailThread,
  isWanted: (change: LocalChange) => boolean
): MailThread {
  return localChanges.reduce(
    (current, change) =>
      change.accountId === accountId && change.threadIds.has(thread.id) && isWanted(change)
        ? change.change(current)
        : current,
    thread
  )
}

// Garde un fil qui vient d'être lu ; since : le moment où sa lecture est partie
// (readMark). Renvoie le fil gardé, actions terminées depuis comprises ; une lecture
// partie après celle-ci, mais arrivée avant, garde sa place.
export function rememberThread(
  accountId: MailAccountId,
  threadId: string,
  { historyId, pieces, members, messages }: CachedThread,
  since: number = clock
): KeptThread {
  const known = threadCache.get(cacheKey(accountId, threadId))
  if (known && known.readAt > since) return known
  const entry: KeptThread = {
    historyId,
    pieces: pieces.map((piece) =>
      applyChanges(accountId, piece, ({ endedAt }) => endedAt !== null && endedAt > since)
    ),
    members,
    messages,
    isChecked: isTrusted(accountId, since),
    readAt: since,
    changedAt: ++clock
  }
  touchThread(cacheKey(accountId, threadId), entry)
  const pending = pendingOf(accountId)
  pending.threads.add(threadId)
  pending.gone = pending.gone.filter((id) => id !== threadId)
  pending.aside = pending.aside.filter((id) => id !== threadId)
  notify(accountId)
  return entry
}

// Le fil n'existe plus : il s'efface partout, contenu compris.
export function forgetThread(accountId: MailAccountId, threadId: string): void {
  threadCache.delete(cacheKey(accountId, threadId))
  // Une lecture encore en route ne le fait pas revenir pour de bon.
  distrustedAt.set(accountId, ++clock)
  const pending = pendingOf(accountId)
  pending.threads.delete(threadId)
  pending.gone.push(threadId)
  notify(accountId)
}

// Le fil n'est plus là où on le croyait : il quitte ses boîtes en attendant d'être
// relu. Son contenu reste, il resservira.
export function setAsideThread(accountId: MailAccountId, threadId: string): void {
  if (pendingWrites.get(accountId)?.threads.has(threadId)) tryFlush(accountId)
  threadCache.delete(cacheKey(accountId, threadId))
  const pending = pendingOf(accountId)
  pending.threads.delete(threadId)
  pending.aside.push(threadId)
  notify(accountId)
}

// Fil gardé d'un compte (il passe en dernier) ; undefined s'il ne l'est pas.
export function cachedThread(accountId: MailAccountId, threadId: string): KeptThread | undefined {
  const key = cacheKey(accountId, threadId)
  const entry = threadCache.get(key) ?? loadThread(accountId, threadId)
  if (entry) touchThread(key, entry)
  return entry
}

// Fil gardé qui contient ce message ; null s'il n'y en a pas.
export function cachedThreadOf(accountId: MailAccountId, messageId: string): string | null {
  for (const [threadId, { members }] of entriesOf(accountId)) {
    for (const ids of members.values()) if (ids.includes(messageId)) return threadId
  }
  return freshStore(accountId).threadOfMessage(messageId)
}

// Oublie les fils et les actions d'un compte retiré, ou dont on vide le cache. Sa
// base se ferme : ses fichiers peuvent être effacés.
export function forgetCachedAccount(accountId: MailAccountId): void {
  for (const [threadId] of [...entriesOf(accountId)]) {
    threadCache.delete(cacheKey(accountId, threadId))
  }
  localChanges = localChanges.filter((change) => change.accountId !== accountId)
  pendingWrites.delete(accountId)
  distrustedAt.set(accountId, ++clock)
  stores.get(accountId)?.close()
  stores.delete(accountId)
}

// ----- Contenu des mails (PLU-141) -----

// Contenu gardé des messages d'un fil, par identifiant de message.
export const keptContents = (accountId: MailAccountId, threadId: string): Map<string, unknown> =>
  freshStore(accountId).contents(threadId)

// Vrai si le contenu de tous les messages du fil est gardé.
export const hasKeptContents = (accountId: MailAccountId, threadId: string): boolean =>
  freshStore(accountId).hasContents(threadId)

// Garde le contenu de messages. Le disque refuse (plein…) : la lecture continue sans.
export function keepContents(
  accountId: MailAccountId,
  contents: ReadonlyMap<string, unknown>
): void {
  try {
    freshStore(accountId).keepContents(contents)
    notify(accountId)
  } catch {
    // Pas gardé : il sera relu chez le service.
  }
}

export const keptImage = (
  accountId: MailAccountId,
  messageId: string,
  partId: string
): Buffer | null => storeOf(accountId).image(messageId, partId)

export function keepImage(
  accountId: MailAccountId,
  messageId: string,
  partId: string,
  data: Buffer
): void {
  try {
    storeOf(accountId).keepImage(messageId, partId, data)
    notify(accountId)
  } catch {
    // Pas gardée : elle sera relue chez le service.
  }
}

export const keptLinks = (accountId: MailAccountId, threadId: string): unknown =>
  storeOf(accountId).links(threadId)

export function keepLinks(accountId: MailAccountId, threadId: string, links: unknown): void {
  try {
    freshStore(accountId).keepLinks(threadId, links)
  } catch {
    // Pas gardés : ils seront cherchés de nouveau.
  }
}

// Le fil vient d'être ouvert : il s'effacera après les autres.
export function markOpened(accountId: MailAccountId, threadId: string): void {
  try {
    freshStore(accountId).touch(threadId)
  } catch {
    // Sans gravité.
  }
}

// Le service vient de changer les libellés de messages (messageIds ; null : tous
// ceux du fil) : leur copie suit, sans attendre l'historique.
export function relabelMessages(
  accountId: MailAccountId,
  threadId: string,
  messageIds: readonly string[] | null,
  add: readonly string[],
  remove: readonly string[]
): void {
  const entry = cachedThread(accountId, threadId)
  if (!entry) return
  entry.messages = entry.messages.map((message) =>
    messageIds === null || messageIds.includes(message.id)
      ? {
          id: message.id,
          labelIds: [
            ...new Set([...message.labelIds.filter((label) => !remove.includes(label)), ...add])
          ]
        }
      : message
  )
  pendingOf(accountId).threads.add(threadId)
  notify(accountId)
}

// ----- Actions faites dans Plume -----

// Les fils tels qu'ils seront une fois les actions en cours acceptées.
export function withPending(threads: readonly MailThread[]): MailThread[] {
  if (localChanges.every(({ endedAt }) => endedAt !== null)) return [...threads]
  return threads.map((thread) =>
    applyChanges(thread.accountId, thread, ({ endedAt }) => endedAt === null)
  )
}

// Change ces fils gardés (change renvoie le même objet pour un morceau à laisser tel
// quel).
function changeThreads(
  accountId: MailAccountId,
  threadIds: Iterable<string>,
  change: (thread: MailThread) => MailThread
): void {
  let isChanged = false
  for (const threadId of threadIds) {
    const key = cacheKey(accountId, threadId)
    const entry = threadCache.get(key) ?? loadThread(accountId, threadId)
    const pieces = entry?.pieces.map(change)
    if (!entry || !pieces || pieces.every((piece, index) => piece === entry.pieces[index])) continue
    isChanged = true
    touchThread(key, { ...entry, pieces, changedAt: ++clock })
    pendingOf(accountId).threads.add(threadId)
  }
  if (isChanged) notify(accountId)
}

// Change tous les fils de la boîte de réception d'un compte.
export function changeCachedThreads(
  accountId: MailAccountId,
  change: (thread: MailThread) => MailThread
): void {
  const store = freshStore(accountId)
  const ids = new Set(MAIL_CATEGORIES.flatMap((box) => store.newest(box, Number.MAX_SAFE_INTEGER)))
  changeThreads(accountId, ids, change)
}

// Une action commence : change dit ce que devient chacun de ces fils.
export function beginChange(
  accountId: MailAccountId,
  threadIds: readonly string[],
  change: (thread: MailThread) => MailThread
): LocalChange {
  const local: LocalChange = { accountId, threadIds: new Set(threadIds), change, endedAt: null }
  localChanges.push(local)
  return local
}

// L'action est finie : acceptée, elle est inscrite dans les fils gardés ;
// refusée, ils n'ont pas bougé.
export function endChange(local: LocalChange, isAccepted: boolean): void {
  if (!isAccepted) {
    localChanges = localChanges.filter((other) => other !== local)
    return
  }
  local.endedAt = ++clock
  changeThreads(local.accountId, new Set([...local.threadIds].map(threadOfPiece)), (thread) =>
    local.threadIds.has(thread.id) ? local.change(thread) : thread
  )
  const settled = localChanges.filter(({ endedAt }) => endedAt !== null)
  const old = new Set(settled.slice(0, Math.max(0, settled.length - MAX_SETTLED_CHANGES)))
  if (old.size > 0) localChanges = localChanges.filter((other) => !old.has(other))
}

// ----- Boîtes -----

// Les fils gardés les plus récents d'une boîte, au plus max, pour l'afficher
// avant la réponse du service. Les actions en cours comptent.
export function cachedFolder(
  accountId: MailAccountId,
  folder: TrackedFolder,
  max: number
): MailThread[] {
  // Une action en cours peut en sortir quelques-uns de la boîte.
  const moving = localChanges.filter(
    (change) => change.accountId === accountId && change.endedAt === null
  )
  const count = moving.reduce((sum, { threadIds }) => sum + threadIds.size, max)
  const ids = new Set([
    ...freshStore(accountId).newest(folder, count),
    // Et en faire revenir d'autres (« Annuler »).
    ...moving.flatMap(({ threadIds }) => [...threadIds].map(threadOfPiece))
  ])
  return withPending([...ids].flatMap((id) => cachedThread(accountId, id)?.pieces ?? []))
    .filter((thread) => matchesFolder(thread, folder))
    .sort((a, b) => b.date - a.date)
    .slice(0, max)
}

// Morceaux gardés parmi ceux-ci, sans les actions en cours.
export function cachedPieces(
  accountId: MailAccountId,
  pieceIds: ReadonlySet<string>
): MailThread[] {
  return [...pieceIds].flatMap(
    (id) =>
      cachedThread(accountId, threadOfPiece(id))?.pieces.find((piece) => piece.id === id) ?? []
  )
}

// Fils lus ou changés depuis ce moment (readMark) : une liste demandée avant ne
// les connaît peut-être pas encore.
export function changedSince(accountId: MailAccountId, since: number): Map<string, MailThread[]> {
  return new Map(
    [...entriesOf(accountId)]
      .filter(([, { changedAt }]) => changedAt > since)
      .map(([threadId, { pieces }]) => [threadId, pieces])
  )
}

// Fils que le cache croit dans une boîte, alors que le service, qui vient de
// donner ses fils les plus récents (listed ; isComplete : il n'y en a pas
// d'autres), ne les y a pas mis : archivés, supprimés ou classés ailleurs. Du
// plus récent au plus ancien ; since : le moment où la liste a été demandée (un
// fil changé depuis n'est pas concerné).
//
// Le service range un fil par la date de son dernier message, ou de son dernier
// message reçu : seuls les fils plus récents que la page de ces deux façons
// (BoxPlace.sureDate) devraient y figurer à coup sûr.
export function unlistedThreads(
  accountId: MailAccountId,
  folder: TrackedFolder,
  listed: readonly MailThread[],
  isComplete: boolean,
  since: number
): { id: string; historyId: string }[] {
  const ids = new Set(listed.map(({ id }) => threadOfPiece(id)))
  return freshStore(accountId)
    .inBoxSince(folder, oldestListed(listed, isComplete))
    .filter(
      ({ id }) =>
        !ids.has(id) && (threadCache.get(cacheKey(accountId, id))?.changedAt ?? 0) <= since
    )
}

// Date jusqu'où une page du service donne tous les fils de sa boîte : celle de son
// fil le plus ancien, ou WHOLE_BOX s'il n'y en a pas d'autres. Une page vide qui a une
// suite ne dit rien (Infinity).
export function oldestListed(listed: readonly MailThread[], isComplete: boolean): number {
  if (isComplete) return WHOLE_BOX
  const dates = new Map<string, number>()
  for (const { id, date } of listed) {
    const threadId = threadOfPiece(id)
    dates.set(threadId, Math.max(dates.get(threadId) ?? 0, date))
  }
  // Sans aucun fil : Infinity.
  return Math.min(...dates.values())
}
