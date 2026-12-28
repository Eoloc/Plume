// Suivre les changements d'un compte (PLU-68, PLU-141), sans Electron, testé par
// src/main/mail/mail-sync.test.ts avec un faux Gmail. Le cache
// (src/main/mail/thread-cache.ts) est à jour jusqu'à un point de l'historique,
// enregistré avec lui : après un redémarrage, Plume ne demande que la suite.
//
// Le point n'avance qu'une fois ses changements appliqués au cache. Si la lecture d'un
// fil échoue en route (réseau, service qui freine), il ne bouge pas, et le prochain
// regard reprend du même endroit.

import type { MailAccountId, MailErrorKind, MailThread } from '../../shared/mail'
import type { AddedMessage } from '../../shared/mail-live'
import { MailFailure, type MailProvider } from './provider.ts'
import {
  confirmThreads,
  distrustCache,
  doubtThreads,
  historyPoint,
  readMark,
  saveHistoryPoint,
  uncheckedThreads
} from './thread-cache.ts'

// Pages de versions lues, au plus, pour vérifier les fils gardés : de quoi couvrir
// les 10 000 d'un compte (threads.list de Gmail en donne 500 à la fois).
const MAX_VERSION_PAGES = 20
// Fils absents de ces pages relus à la fois.
const MISSING_BATCH = 10
// Erreurs passagères : le même regard réussira plus tard.
const TEMPORARY_ERRORS: readonly MailErrorKind[] = [
  'offline',
  'rateLimited',
  'unavailable',
  'reconnect'
]

// Changements trouvés par un regard. threads : les fils changés, relus (null : un
// fil supprimé) ; null : ils ne sont pas tous connus, les listes sont à relire.
// isReset : le cache n'était plus à jour, il est à vérifier.
export interface SyncedChanges {
  changed: boolean
  threads: Map<string, MailThread[] | null> | null
  added: AddedMessage[]
  isReset: boolean
}

type SyncProvider = Pick<MailProvider, 'getProfile' | 'changesSince' | 'refreshThreads' | 'kept'>

// Comptes déjà suivis depuis le démarrage : un service dont le point ne vaut que pour
// une session (IMAP, Outlook) repart de son point actuel.
const followed = new Set<MailAccountId>()
const starting = new Map<MailAccountId, Promise<void>>()

const pointOf = (provider: SyncProvider, accountId: MailAccountId): string | null =>
  provider.kept || followed.has(accountId) ? historyPoint(accountId) : null

// Part du point actuel du compte : rien ne dit ce qui a changé avant, chaque fil gardé
// est à vérifier.
async function startFromNow(provider: SyncProvider, accountId: MailAccountId): Promise<void> {
  const { historyId } = await provider.getProfile()
  if (historyId === '') return
  distrustCache(accountId, historyId)
  followed.add(accountId)
}

// Un compte sans point de l'historique en prend un avant de lire une liste : un
// changement arrivé pendant la lecture sera vu au prochain regard.
export function ensureHistoryPoint(
  provider: SyncProvider,
  accountId: MailAccountId
): Promise<void> {
  if (pointOf(provider, accountId) !== null) return Promise.resolve()
  let start = starting.get(accountId)
  if (!start) {
    start = startFromNow(provider, accountId).finally(() => {
      starting.delete(accountId)
    })
    starting.set(accountId, start)
  }
  return start
}

// Oublie le suivi d'un compte retiré, ou dont le cache est vidé.
export function forgetHistory(accountId: MailAccountId): void {
  followed.delete(accountId)
}

// Applique au cache ce qui a changé chez le service depuis le dernier regard, au plus
// maxThreads fils relus un par un.
export async function syncChanges(
  provider: SyncProvider,
  accountId: MailAccountId,
  maxThreads: number
): Promise<SyncedChanges> {
  const point = pointOf(provider, accountId)
  if (point === null) {
    await ensureHistoryPoint(provider, accountId)
    return { changed: false, threads: null, added: [], isReset: false }
  }
  const changes = await provider.changesSince(point)
  if ('tooOld' in changes) {
    await startFromNow(provider, accountId)
    return { changed: true, threads: null, added: [], isReset: true }
  }
  const { changed, historyId, added, threadIds } = changes
  if (!changed) {
    saveHistoryPoint(accountId, historyId)
    return { changed, threads: new Map(), added: [], isReset: false }
  }
  if (threadIds !== null && threadIds.length <= maxThreads) {
    try {
      const threads = await provider.refreshThreads(threadIds)
      saveHistoryPoint(accountId, historyId)
      return { changed, threads, added, isReset: false }
    } catch (error) {
      if (error instanceof MailFailure && TEMPORARY_ERRORS.includes(error.kind)) throw error
      // Un fil refuse d'être lu : inutile d'y rester bloqué.
    }
  }
  if (threadIds === null) distrustCache(accountId, historyId)
  else doubtThreads(accountId, threadIds, historyId)
  return { changed, threads: null, added, isReset: true }
}

// Vérifie d'un coup les fils gardés, en comparant leur version à celle du service.
// Ceux qui ont bougé seront relus quand ils serviront ; ceux que le service ne donne
// plus du tout le sont maintenant : supprimés, ils quittent le PC (refreshThreads).
export async function verifyThreads(
  provider: Pick<MailProvider, 'refreshThreads' | 'kept'>,
  accountId: MailAccountId
): Promise<void> {
  if (!provider.kept) return
  const listed = new Set<string>()
  let pageToken: string | null = null
  for (let pages = 0; pages < MAX_VERSION_PAGES; pages++) {
    if (uncheckedThreads(accountId).length === 0) return
    const since = readMark()
    const page: Awaited<ReturnType<typeof provider.kept.threadVersions>> =
      await provider.kept.threadVersions(pageToken)
    confirmThreads(accountId, page.threads, since)
    for (const { id } of page.threads) listed.add(id)
    pageToken = page.nextPageToken
    if (pageToken === null) break
  }
  // Un compte plus grand que ces pages : rien ne dit que les autres n'existent plus.
  if (pageToken !== null) return
  const missing = uncheckedThreads(accountId).filter((id) => !listed.has(id))
  for (let start = 0; start < missing.length; start += MISSING_BATCH) {
    await provider.refreshThreads(missing.slice(start, start + MISSING_BATCH))
  }
}
