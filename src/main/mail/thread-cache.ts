// Cache des fils de Plume Mail (PLU-70, PLU-140) : les résumés des fils déjà
// lus, en mémoire, par compte. Une boîte déjà lue s'affiche depuis ce cache à
// chaque clic, avant la réponse du service : il doit donc rester juste. Sans
// Electron, testé par src/main/mail/thread-cache.test.ts ; enregistré sur le
// disque par src/main/mail/cache-store.ts.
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
import { threadOfPiece } from '../../shared/mail-forward.ts'
import { matchesFolder } from '../../shared/mail-list.ts'
import type { TrackedFolder } from '../../shared/mail-live'

// Fils gardés en mémoire, tous comptes confondus.
const MAX_CACHED_THREADS = 2000
// Actions terminées retenues, pour les lectures parties avant leur fin.
const MAX_SETTLED_CHANGES = 200

// Un fil déjà lu : le résumé de chacun de ses morceaux (le fil lui-même en
// premier) et les identifiants Gmail de leurs messages, par morceau.
export interface CachedThread {
  historyId: string
  pieces: MailThread[]
  members: Map<string, string[]>
}

// Fil gardé, tel qu'il est enregistré sur le disque (src/main/mail/cache-store.ts).
export interface StoredThread {
  id: string
  historyId: string
  pieces: MailThread[]
  members: [string, string[]][]
}

// Action en cours, ou terminée (endedAt), sur des fils (ou des morceaux de fil).
export interface LocalChange {
  accountId: MailAccountId
  threadIds: ReadonlySet<string>
  change: (thread: MailThread) => MailThread
  endedAt: number | null
}

// Fils déjà lus, par « compte:fil », et le moment de leur dernier changement
// (0 : relu du disque, pas encore vérifié chez le service).
const threadCache = new Map<string, CachedThread & { changedAt: number }>()
// Prévenus quand les fils gardés d'un compte changent (enregistrement sur le disque).
const listeners: ((accountId: MailAccountId) => void)[] = []
// Actions, dans l'ordre où elles ont été demandées.
let localChanges: LocalChange[] = []
// Compteur des changements : il ordonne les lectures et les actions.
let clock = 0

const cacheKey = (accountId: MailAccountId, threadId: string): string => `${accountId}:${threadId}`

// Moment présent, à noter avant une lecture : ce qui change ensuite est après.
export const readMark = (): number => clock

function* entriesOf(
  accountId: MailAccountId
): Generator<[string, CachedThread & { changedAt: number }]> {
  const prefix = cacheKey(accountId, '')
  for (const [key, entry] of threadCache) {
    if (key.startsWith(prefix)) yield [key.slice(prefix.length), entry]
  }
}

// Le fil passe en dernier (le plus récemment utilisé) ; le plus ancien laisse
// sa place au-delà de MAX_CACHED_THREADS.
function touchThread(key: string, entry: CachedThread & { changedAt: number }): void {
  threadCache.delete(key)
  threadCache.set(key, entry)
  if (threadCache.size > MAX_CACHED_THREADS) {
    const oldest = threadCache.keys().next().value
    if (oldest !== undefined) threadCache.delete(oldest)
  }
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
// (readMark). Renvoie le fil gardé, actions terminées depuis comprises.
export function rememberThread(
  accountId: MailAccountId,
  threadId: string,
  { historyId, pieces, members }: CachedThread,
  since: number = clock
): CachedThread {
  const entry = {
    historyId,
    pieces: pieces.map((piece) =>
      applyChanges(accountId, piece, ({ endedAt }) => endedAt !== null && endedAt > since)
    ),
    members,
    changedAt: ++clock
  }
  touchThread(cacheKey(accountId, threadId), entry)
  notify(accountId)
  return entry
}

export function forgetThread(accountId: MailAccountId, threadId: string): void {
  if (threadCache.delete(cacheKey(accountId, threadId))) notify(accountId)
}

// Fil gardé d'un compte (il passe en dernier) ; undefined s'il ne l'est pas.
export function cachedThread(accountId: MailAccountId, threadId: string): CachedThread | undefined {
  const key = cacheKey(accountId, threadId)
  const entry = threadCache.get(key)
  if (entry) touchThread(key, entry)
  return entry
}

// Fil gardé qui contient ce message ; null s'il n'y en a pas.
export function cachedThreadOf(accountId: MailAccountId, messageId: string): string | null {
  for (const [threadId, { members }] of entriesOf(accountId)) {
    for (const ids of members.values()) if (ids.includes(messageId)) return threadId
  }
  return null
}

// Oublie les fils et les actions d'un compte retiré.
export function forgetCachedAccount(accountId: MailAccountId): void {
  for (const [threadId] of [...entriesOf(accountId)]) {
    threadCache.delete(cacheKey(accountId, threadId))
  }
  localChanges = localChanges.filter((change) => change.accountId !== accountId)
}

// Fils gardés d'un compte, du plus récemment utilisé au plus ancien, au plus max.
export function exportCache(accountId: MailAccountId, max: number): StoredThread[] {
  return [...entriesOf(accountId)]
    .reverse()
    .slice(0, max)
    .map(([id, { historyId, pieces, members }]) => ({
      id,
      historyId,
      pieces,
      members: [...members]
    }))
}

// Remet en mémoire les fils enregistrés d'un compte (au démarrage), sans
// remplacer un fil déjà relu depuis.
export function restoreCache(accountId: MailAccountId, threads: readonly StoredThread[]): void {
  for (const { id, historyId, pieces, members } of [...threads].reverse()) {
    const key = cacheKey(accountId, id)
    if (threadCache.has(key)) continue
    touchThread(key, { historyId, pieces, members: new Map(members), changedAt: 0 })
  }
}

// ----- Actions faites dans Plume -----

// Les fils tels qu'ils seront une fois les actions en cours acceptées.
export function withPending(threads: readonly MailThread[]): MailThread[] {
  if (localChanges.every(({ endedAt }) => endedAt !== null)) return [...threads]
  return threads.map((thread) =>
    applyChanges(thread.accountId, thread, ({ endedAt }) => endedAt === null)
  )
}

// Change les fils gardés d'un compte (change renvoie le même objet pour un fil
// à laisser tel quel).
export function changeCachedThreads(
  accountId: MailAccountId,
  change: (thread: MailThread) => MailThread
): void {
  let isChanged = false
  for (const [threadId, entry] of entriesOf(accountId)) {
    const pieces = entry.pieces.map(change)
    if (pieces.every((piece, index) => piece === entry.pieces[index])) continue
    isChanged = true
    threadCache.set(cacheKey(accountId, threadId), { ...entry, pieces, changedAt: ++clock })
  }
  if (isChanged) notify(accountId)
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
  changeCachedThreads(local.accountId, (thread) =>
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
  return withPending([...entriesOf(accountId)].flatMap(([, { pieces }]) => pieces))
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
      threadCache
        .get(cacheKey(accountId, threadOfPiece(id)))
        ?.pieces.find((piece) => piece.id === id) ?? []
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
// devraient y figurer à coup sûr.
export function unlistedThreads(
  accountId: MailAccountId,
  folder: TrackedFolder,
  listed: readonly MailThread[],
  isComplete: boolean,
  since: number
): { id: string; historyId: string }[] {
  const dates = new Map<string, number>()
  for (const { id, date } of listed) {
    const threadId = threadOfPiece(id)
    dates.set(threadId, Math.max(dates.get(threadId) ?? -Infinity, date))
  }
  const oldest = isComplete ? -Infinity : Math.min(...dates.values())
  const dateIn = ({ pieces }: CachedThread): number =>
    Math.max(
      ...pieces
        .filter((piece) => matchesFolder(piece, folder))
        .map(({ date, categoryDate }) => (categoryDate > 0 ? Math.min(date, categoryDate) : date))
    )
  return [...entriesOf(accountId)]
    .filter(([id, { changedAt }]) => changedAt <= since && !dates.has(id))
    .map(([id, entry]) => ({ id, historyId: entry.historyId, date: dateIn(entry) }))
    .filter(({ date }) => date !== -Infinity && date > oldest)
    .sort((a, b) => b.date - a.date)
    .map(({ id, historyId }) => ({ id, historyId }))
}
