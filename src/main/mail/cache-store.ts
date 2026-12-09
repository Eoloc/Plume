// Cache de Plume Mail sur le disque (PLU-70) : les résumés des fils de chaque
// compte (src/main/mail/gmail.ts, avec leur historyId) et les boîtes dont la
// première page a déjà été lue. Au démarrage, la liste de ces boîtes
// s'affiche tout de suite depuis ce cache, puis Gmail ne relit que les fils
// qui ont changé.
//
// Stockage : mail-cache\<compte>.cache, dans le dossier de données de Plume
// (%APPDATA%\Plume sous Windows), chiffré par safeStorage comme les mots de
// passe (src/main/password-vault.ts) : les résumés contiennent des objets et
// des adresses. Sans chiffrement du système, rien n'est enregistré. Au plus
// MAX_SAVED_THREADS fils par compte (les plus récemment utilisés), et un
// fichier de plus de MAX_FILE_BYTES n'est pas relu. Il est effacé quand on
// retire le compte.
//
// Comptes IMAP (PLU-73) : leur index local (en-têtes, extraits, drapeaux et
// dossiers des messages, src/main/mail/imap.ts), dans mail-cache\<compte>.imap,
// chiffré de même et effacé avec le compte. Une fois déchiffré :
//   { "version": 1, "folders": ["inbox"], "threads": [{ "id": "…", "historyId": "…",
//     "pieces": [<MailThread>…], "members": [["<morceau>", ["<message>"…]]] }] }

import { app } from 'electron'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isMailFolder, type MailAccountId, type MailFolder } from '../../shared/mail'
import { canEncrypt, decryptSecret, encryptSecret } from '../password-vault'
import { exportGmailCache, onGmailCacheChange, restoreGmailCache, type StoredThread } from './gmail'

const CACHE_DIR = 'mail-cache'
const CACHE_VERSION = 1
const MAX_SAVED_THREADS = 1000
const MAX_FILE_BYTES = 16 * 1024 * 1024
// Les changements d'une série sont enregistrés ensemble, un peu après le dernier.
const SAVE_DELAY_MS = 5 * 1000

// Lecture du cache de chaque compte (une fois, au démarrage).
const restoring = new Map<MailAccountId, Promise<void>>()
// Boîtes de chaque compte dont la première page a été lue (sans recherche).
const listedFolders = new Map<MailAccountId, Set<MailFolder>>()
const saveTimers = new Map<MailAccountId, ReturnType<typeof setTimeout>>()
// Comptes retirés : une écriture en cours ne recrée pas leur fichier.
const removed = new Set<MailAccountId>()
let writing: Promise<void> = Promise.resolve()

const cacheDir = (): string => join(app.getPath('userData'), CACHE_DIR)
const cachePath = (accountId: MailAccountId): string => join(cacheDir(), `${accountId}.cache`)
const imapIndexPath = (accountId: MailAccountId): string => join(cacheDir(), `${accountId}.imap`)
// Index IMAP à enregistrer, par compte (le dernier état demandé).
const imapIndexTimers = new Map<MailAccountId, ReturnType<typeof setTimeout>>()

const isString = (value: unknown): value is string => typeof value === 'string'

// Un fil enregistré, vérifié : le fichier vient du disque.
function parseThread(value: unknown, accountId: MailAccountId): StoredThread | null {
  if (typeof value !== 'object' || value === null) return null
  const { id, historyId, pieces, members } = value as Record<string, unknown>
  if (!isString(id) || !isString(historyId) || !Array.isArray(pieces) || !Array.isArray(members)) {
    return null
  }
  const isPiece = (piece: unknown): boolean => {
    if (typeof piece !== 'object' || piece === null) return false
    const fields = piece as Record<string, unknown>
    return (
      fields['accountId'] === accountId &&
      isString(fields['id']) &&
      isString(fields['subject']) &&
      typeof fields['date'] === 'number' &&
      Array.isArray(fields['threadIds']) &&
      Array.isArray(fields['senders'])
    )
  }
  const isMember = (member: unknown): member is [string, string[]] =>
    Array.isArray(member) &&
    isString(member[0]) &&
    Array.isArray(member[1]) &&
    (member[1] as unknown[]).every(isString)
  if (!pieces.every(isPiece) || !members.every(isMember)) return null
  return { id, historyId, pieces: pieces as StoredThread['pieces'], members }
}

async function readCache(accountId: MailAccountId): Promise<void> {
  const path = cachePath(accountId)
  try {
    if ((await stat(path)).size > MAX_FILE_BYTES) return
    const data: unknown = JSON.parse(await decryptSecret(await readFile(path)))
    if (typeof data !== 'object' || data === null) return
    const { version, folders, threads } = data as Record<string, unknown>
    if (version !== CACHE_VERSION || !Array.isArray(threads) || !Array.isArray(folders)) return
    restoreGmailCache(
      accountId,
      threads.flatMap((item: unknown) => parseThread(item, accountId) ?? [])
    )
    const known = listedFolders.get(accountId) ?? new Set<MailFolder>()
    for (const folder of folders) if (isMailFolder(folder)) known.add(folder)
    listedFolders.set(accountId, known)
  } catch {
    // Pas encore de cache, ou illisible (autre session Windows) : la liste
    // sera lue chez Gmail.
  }
}

// Attend que le cache du compte soit relu (une seule lecture par compte).
export function mailCacheReady(accountId: MailAccountId): Promise<void> {
  let reading = restoring.get(accountId)
  if (!reading) {
    reading = readCache(accountId)
    restoring.set(accountId, reading)
  }
  return reading
}

async function save(accountId: MailAccountId): Promise<void> {
  if (removed.has(accountId) || !(await canEncrypt())) return
  const data = {
    version: CACHE_VERSION,
    folders: [...(listedFolders.get(accountId) ?? [])],
    threads: exportGmailCache(accountId, MAX_SAVED_THREADS)
  }
  const encrypted = await encryptSecret(JSON.stringify(data))
  if (removed.has(accountId)) return
  const path = cachePath(accountId)
  await mkdir(cacheDir(), { recursive: true })
  await writeFile(`${path}.tmp`, encrypted)
  await rename(`${path}.tmp`, path)
}

function scheduleSave(accountId: MailAccountId): void {
  if (accountId === '' || removed.has(accountId)) return
  const timer = saveTimers.get(accountId)
  if (timer !== undefined) clearTimeout(timer)
  saveTimers.set(
    accountId,
    setTimeout(() => {
      saveTimers.delete(accountId)
      writing = writing
        .then(() => save(accountId))
        .catch((error: unknown) => {
          console.error('Plume : impossible d’enregistrer le cache de Plume Mail', error)
        })
    }, SAVE_DELAY_MS)
  )
}

// Vrai si la première page de cette boîte a déjà été lue pour le compte :
// le cache en contient alors les fils les plus récents.
export function isFolderListed(accountId: MailAccountId, folder: MailFolder): boolean {
  return listedFolders.get(accountId)?.has(folder) ?? false
}

export function markFolderListed(accountId: MailAccountId, folder: MailFolder): void {
  const known = listedFolders.get(accountId) ?? new Set<MailFolder>()
  if (known.has(folder)) return
  known.add(folder)
  listedFolders.set(accountId, known)
  scheduleSave(accountId)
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
    }, SAVE_DELAY_MS)
  )
}

// Efface le cache d'un compte retiré (mémoire et disque).
export async function forgetMailCache(accountId: MailAccountId): Promise<void> {
  removed.add(accountId)
  const timer = saveTimers.get(accountId)
  if (timer !== undefined) clearTimeout(timer)
  saveTimers.delete(accountId)
  const indexTimer = imapIndexTimers.get(accountId)
  if (indexTimer !== undefined) clearTimeout(indexTimer)
  imapIndexTimers.delete(accountId)
  listedFolders.delete(accountId)
  restoring.delete(accountId)
  await writing
  await rm(cachePath(accountId), { force: true }).catch(() => undefined)
  await rm(imapIndexPath(accountId), { force: true }).catch(() => undefined)
}

// À appeler une seule fois au démarrage : relit le cache de ces comptes et
// enregistre chaque changement des fils gardés.
export function setupMailCache(accountIds: readonly MailAccountId[]): void {
  for (const id of accountIds) void mailCacheReady(id)
  onGmailCacheChange(scheduleSave)
}
