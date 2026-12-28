// Mails gardés sur le PC, côté Electron (PLU-70, PLU-141) : ouvre la base de chaque
// compte (src/main/mail/mail-store.ts), y écrit les changements du cache
// (src/main/mail/thread-cache.ts) peu après, la garde sous ses limites et l'efface.
//
// Stockage : mail-cache\<compte>.sqlite, dans le dossier de données de Plume
// (%APPDATA%\Plume sous Windows). La clé de la base est chiffrée par safeStorage,
// comme les mots de passe (src/main/password-vault.ts). Sans chiffrement du système,
// rien n'est enregistré : le cache ne vit qu'en mémoire.
//
// Limites : MAX_CACHE_BYTES et MAX_KEPT_THREADS par compte ; au-delà, les
// conversations ouvertes il y a le plus longtemps s'effacent, par petits lots. Moins de
// MIN_FREE_BYTES libres sur le disque : plus rien ne s'ajoute.
//
// L'ancien cache (mail-cache\<compte>.cache, src/main/mail/cache-format.ts) est
// repris à la première ouverture, puis effacé.
//
// Comptes IMAP (PLU-73) : leur index local (en-têtes, extraits, drapeaux et
// dossiers des messages, src/main/mail/imap.ts), dans mail-cache\<compte>.imap,
// chiffré de même et effacé avec le compte.

import { app } from 'electron'
import { statfsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MailAccountId, MailCacheSize } from '../../shared/mail'
import { isTrackedFolder } from '../../shared/mail-live'
import { isMailFolder } from '../../shared/mail'
import { canEncrypt, decryptSecret, encryptSecret } from '../password-vault'
import { parseCacheFile } from './cache-format'
import { MailStore } from './mail-store'
import {
  attachStore,
  evictOldest,
  flushCache,
  forgetCachedAccount,
  importThreads,
  keptThreadCount,
  onCacheChange
} from './thread-cache'

const CACHE_DIR = 'mail-cache'
const MAX_CACHE_BYTES = 500 * 1024 * 1024
const MAX_KEPT_THREADS = 10_000
const MIN_FREE_BYTES = 5 * 1024 * 1024 * 1024
// La place libre du disque n'est relue qu'après ce délai.
const FREE_SPACE_FRESH_MS = 30 * 1000
// Fils effacés à la fois, et pause entre deux lots.
const EVICT_COUNT = 20
const EVICT_PAUSE_MS = 250
const MAX_FILE_BYTES = 16 * 1024 * 1024
// Les changements d'une série sont enregistrés ensemble, un peu après le premier.
const SAVE_DELAY_MS = 2 * 1000
const IMAP_SAVE_DELAY_MS = 5 * 1000
// Windows garde parfois un fichier ouvert un instant (antivirus).
const REMOVE_OPTIONS = { force: true, maxRetries: 5, retryDelay: 100 } as const

// Ouverture de la base de chaque compte (une fois, au démarrage).
const opening = new Map<MailAccountId, Promise<void>>()
const saveTimers = new Map<MailAccountId, ReturnType<typeof setTimeout>>()
const evictTimers = new Map<MailAccountId, ReturnType<typeof setTimeout>>()
// Comptes retirés : une écriture en cours ne recrée pas leurs fichiers.
const removed = new Set<MailAccountId>()
let writing: Promise<void> = Promise.resolve()
let clearing: Promise<void> | null = null

const cacheDir = (): string => join(app.getPath('userData'), CACHE_DIR)
const storePath = (accountId: MailAccountId): string => join(cacheDir(), `${accountId}.sqlite`)
const oldCachePath = (accountId: MailAccountId): string => join(cacheDir(), `${accountId}.cache`)
const imapIndexPath = (accountId: MailAccountId): string => join(cacheDir(), `${accountId}.imap`)
// Index IMAP à enregistrer, par compte (le dernier état demandé).
const imapIndexTimers = new Map<MailAccountId, ReturnType<typeof setTimeout>>()

// Vrai si le disque a encore de la place pour de nouveaux mails.
let freeSpace = { at: -Infinity, isEnough: true }
function canAdd(): boolean {
  const now = Date.now()
  if (now - freeSpace.at < FREE_SPACE_FRESH_MS) return freeSpace.isEnough
  try {
    const { bavail, bsize } = statfsSync(app.getPath('userData'))
    freeSpace = { at: now, isEnough: bavail * bsize >= MIN_FREE_BYTES }
  } catch {
    freeSpace = { at: now, isEnough: true }
  }
  return freeSpace.isEnough
}

// Vrai si le contenu d'un mail lu maintenant serait gardé après un redémarrage :
// sinon, inutile d'en lire d'avance.
export const canKeepMails = async (): Promise<boolean> => (await canEncrypt()) && canAdd()

async function removeStoreFiles(accountId: MailAccountId): Promise<void> {
  for (const suffix of ['', '-wal', '-shm']) await rm(storePath(accountId) + suffix, REMOVE_OPTIONS)
}

async function openStore(accountId: MailAccountId): Promise<void> {
  if (!(await canEncrypt())) return
  const open = (): Promise<MailStore> =>
    MailStore.open(
      storePath(accountId),
      { encrypt: encryptSecret, decrypt: decryptSecret },
      { maxBytes: MAX_CACHE_BYTES, maxThreads: MAX_KEPT_THREADS, canAdd }
    )
  await mkdir(cacheDir(), { recursive: true })
  let store: MailStore
  try {
    store = await open()
  } catch {
    // Illisible (abîmée, autre session du système) : ce n'est qu'une copie, elle
    // repart de zéro.
    await removeStoreFiles(accountId)
    store = await open()
  }
  if (removed.has(accountId)) {
    store.close()
    await removeStoreFiles(accountId)
    return
  }
  attachStore(accountId, store)
  await importOldCache(accountId, store.count() === 0)
  scheduleEviction(accountId)
}

// Reprend l'ancien fichier du compte, une seule fois (isEmpty : la base n'a encore
// rien), puis l'efface.
async function importOldCache(accountId: MailAccountId, isEmpty: boolean): Promise<void> {
  const path = oldCachePath(accountId)
  const size = await stat(path).then(
    (file) => file.size,
    () => null
  )
  if (size === null) return
  if (isEmpty && size <= MAX_FILE_BYTES) {
    try {
      const data: unknown = JSON.parse(await decryptSecret(await readFile(path)))
      const file = parseCacheFile(data, accountId)
      // Avant PLU-136, une seule « boîte de réception » : Principale s'affiche
      // aussitôt avec ses fils, puis chacun rejoint sa boîte une fois relu.
      const folders = file?.folders.map((folder) => (folder === 'inbox' ? 'primary' : folder)) ?? []
      if (file) {
        importThreads(
          accountId,
          file.threads,
          [...new Set(folders)].filter(isMailFolder).filter(isTrackedFolder)
        )
      }
    } catch {
      // Illisible (autre session du système) : la liste sera lue chez le service.
    }
  }
  await rm(path, REMOVE_OPTIONS)
}

// Attend que le cache du compte soit ouvert (une seule fois par compte). En cas
// d'échec, il ne vit qu'en mémoire.
export function mailCacheReady(accountId: MailAccountId): Promise<void> {
  if (clearing) return clearing.then(() => mailCacheReady(accountId))
  return openOnce(accountId)
}

function openOnce(accountId: MailAccountId): Promise<void> {
  let ready = opening.get(accountId)
  if (!ready) {
    ready = openStore(accountId).catch((error: unknown) => {
      console.error('Plume : impossible d’ouvrir le cache de Plume Mail', error)
    })
    opening.set(accountId, ready)
  }
  return ready
}

function flush(accountId: MailAccountId): void {
  try {
    flushCache(accountId)
  } catch (error) {
    console.error('Plume : impossible d’enregistrer le cache de Plume Mail', error)
  }
}

function scheduleSave(accountId: MailAccountId): void {
  if (accountId === '' || removed.has(accountId) || saveTimers.has(accountId)) return
  saveTimers.set(
    accountId,
    setTimeout(() => {
      saveTimers.delete(accountId)
      flush(accountId)
      scheduleEviction(accountId)
    }, SAVE_DELAY_MS)
  )
}

// Efface les plus anciens, lot par lot, tant que le compte dépasse ses limites.
function scheduleEviction(accountId: MailAccountId): void {
  if (evictTimers.has(accountId)) return
  evictTimers.set(
    accountId,
    setTimeout(() => {
      evictTimers.delete(accountId)
      try {
        if (!removed.has(accountId) && evictOldest(accountId, EVICT_COUNT)) {
          scheduleEviction(accountId)
        }
      } catch (error) {
        console.error('Plume : impossible d’alléger le cache de Plume Mail', error)
      }
    }, EVICT_PAUSE_MS)
  )
}

// Index local d'un compte IMAP, déchiffré ; null s'il n'y en a pas (ou illisible).
export async function readImapIndex(accountId: MailAccountId): Promise<unknown> {
  const path = imapIndexPath(accountId)
  try {
    if ((await stat(path)).size > MAX_FILE_BYTES) return null
    return JSON.parse(await decryptSecret(await readFile(path))) as unknown
  } catch {
    return null
  }
}

// Enregistre l'index d'un compte IMAP un peu après son dernier changement ;
// data le donne au moment d'écrire.
export function saveImapIndex(accountId: MailAccountId, data: () => unknown): void {
  if (removed.has(accountId)) return
  const timer = imapIndexTimers.get(accountId)
  if (timer !== undefined) clearTimeout(timer)
  imapIndexTimers.set(
    accountId,
    setTimeout(() => {
      imapIndexTimers.delete(accountId)
      writing = writing
        .then(async () => {
          if (removed.has(accountId) || !(await canEncrypt())) return
          const encrypted = await encryptSecret(JSON.stringify(data()))
          if (removed.has(accountId)) return
          const path = imapIndexPath(accountId)
          await mkdir(cacheDir(), { recursive: true })
          await writeFile(`${path}.tmp`, encrypted)
          await rename(`${path}.tmp`, path)
        })
        .catch((error: unknown) => {
          console.error('Plume : impossible d’enregistrer l’index IMAP de Plume Mail', error)
        })
    }, IMAP_SAVE_DELAY_MS)
  )
}

function cancelTimers(accountId: MailAccountId): void {
  for (const timers of [saveTimers, evictTimers, imapIndexTimers]) {
    const timer = timers.get(accountId)
    if (timer !== undefined) clearTimeout(timer)
    timers.delete(accountId)
  }
}

// Efface les mails gardés d'un compte retiré (mémoire et disque).
export async function forgetMailCache(accountId: MailAccountId): Promise<void> {
  removed.add(accountId)
  cancelTimers(accountId)
  await opening.get(accountId)
  opening.delete(accountId)
  cancelTimers(accountId)
  forgetCachedAccount(accountId)
  await writing
  try {
    await removeStoreFiles(accountId)
    await rm(oldCachePath(accountId), REMOVE_OPTIONS)
    await rm(imapIndexPath(accountId), REMOVE_OPTIONS)
  } catch (error) {
    console.error('Plume : impossible d’effacer le cache d’un compte retiré', error)
  }
}

// « Vider le cache » : efface tous les mails gardés, de tous les comptes, puis
// rouvre des bases vides. forget oublie ce que le reste de Plume Mail en a retenu.
export function clearMailCache(
  accountIds: readonly MailAccountId[],
  forget: () => void
): Promise<void> {
  clearing ??= (async () => {
    await Promise.all(opening.values())
    opening.clear()
    for (const id of accountIds) {
      cancelTimers(id)
      forgetCachedAccount(id)
    }
    forget()
    await writing
    await rm(cacheDir(), { ...REMOVE_OPTIONS, recursive: true })
    await Promise.all(accountIds.map(openOnce))
  })().finally(() => {
    clearing = null
  })
  return clearing
}

// Place occupée sur le disque par tous les comptes, et conversations gardées.
export async function mailCacheSize(accountIds: readonly MailAccountId[]): Promise<MailCacheSize> {
  await Promise.all(accountIds.map(mailCacheReady))
  const names = await readdir(cacheDir()).catch(() => [])
  const sizes = await Promise.all(
    names.map((name) =>
      stat(join(cacheDir(), name)).then(
        ({ size }) => size,
        () => 0
      )
    )
  )
  return {
    bytes: sizes.reduce((sum, size) => sum + size, 0),
    conversations: accountIds.reduce((sum, id) => sum + keptThreadCount(id), 0)
  }
}

// À appeler une seule fois au démarrage : ouvre le cache de ces comptes et
// enregistre chaque changement des fils gardés.
export function setupMailCache(accountIds: readonly MailAccountId[]): void {
  for (const id of accountIds) void mailCacheReady(id)
  onCacheChange(scheduleSave)
  app.on('will-quit', () => {
    for (const id of opening.keys()) {
      cancelTimers(id)
      flush(id)
      forgetCachedAccount(id)
    }
  })
}
