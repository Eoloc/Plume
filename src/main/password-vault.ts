// Coffres des mots de passe (src/shared/passwords.ts), un par profil
// (src/main/spaces.ts) : les espaces d'un même profil partagent ses comptes,
// comme ses cookies.
//
// Chiffrement : safeStorage d'Electron, qui s'appuie sur DPAPI sous Windows,
// lié à la session Windows de l'utilisateur. Deux couches :
// - chaque mot de passe est chiffré à part, et le reste en mémoire : il n'est
//   déchiffré qu'au moment où on en a besoin (remplir, copier, afficher) ;
// - le fichier entier (sites, identifiants, dates, « Jamais pour ce site »)
//   est chiffré à son tour : sur le disque, il est illisible.
// Si le système ne fournit pas le chiffrement, rien n'est enregistré (jamais
// de repli en clair). Un coffre qu'on ne parvient pas à déchiffrer (fichier
// abîmé, autre session Windows) est laissé intact et n'est pas modifié.
// Chiffrer et déchiffrer sont asynchrones : le main ne se bloque jamais.
//
// Stockage : dans le dossier de données de Plume (%APPDATA%\Plume sous
// Windows), passwords.vault pour le profil de la session par défaut,
// passwords-<clé>.vault pour les autres. Une fois déchiffré, le contenu est :
//   { "version": 1, "entries": [{ "origin": "https://github.com", "username": "alex",
//     "password": "<mot de passe chiffré, en base64>", "createdAt": …, "updatedAt": …,
//     "lastUsedAt": … }], "neverSaved": ["https://exemple.fr"] }
//
// Un coffre est désigné par la clé de la session de son profil : '' pour la
// session par défaut (src/main/web-session.ts). Il est lu à sa première utilisation.

import { app, safeStorage } from 'electron'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  comparePasswords,
  isPassword,
  isUsername,
  type PasswordId,
  type SavedPassword,
  type VaultStatus
} from '../shared/passwords'
import { isSiteOrigin } from '../shared/permissions'

// Version du format du coffre, enregistrée dans le coffre lui-même.
const VAULT_VERSION = 1

interface StoredPassword extends SavedPassword {
  // Mot de passe chiffré par safeStorage.
  password: Buffer
}

interface Vault {
  // Faux si le fichier existe mais n'a pas pu être déchiffré : on n'y touche plus.
  isReadable: boolean
  entries: StoredPassword[]
  neverSaved: Set<string>
}

// Compte à ajouter (import, enregistrement), son mot de passe déjà chiffré.
export interface NewPassword {
  origin: string
  username: string
  password: Buffer
}

// Coffres en cours de lecture ou lus, par clé de profil, et ceux déjà lus.
const openings = new Map<string, Promise<Vault>>()
const vaults = new Map<string, Vault>()
// Enregistrement en cours de chaque coffre : les écritures se suivent.
const writes = new Map<string, Promise<void>>()
const listeners: (() => void)[] = []
let nextPasswordId = 1
let encryption: Promise<boolean> | null = null

// Vrai si le système chiffre vraiment. Sous Linux, sans trousseau, Chromium se
// contente d'un mot de passe fixe (« basic_text ») : ce n'en est pas un.
// Plume Mail s'en sert aussi pour ses jetons (src/main/mail/accounts.ts).
export function canEncrypt(): Promise<boolean> {
  encryption ??= safeStorage
    .isAsyncEncryptionAvailable()
    .then(
      (isAvailable) =>
        isAvailable &&
        (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
    )
    .catch(() => false)
  return encryption
}

// Chiffre un secret (mot de passe) pour le garder en mémoire ou dans le coffre.
// À n'appeler que si le coffre est prêt (vaultStatus).
export function encryptSecret(secret: string): Promise<Buffer> {
  return safeStorage.encryptStringAsync(secret)
}

export async function decryptSecret(encrypted: Buffer): Promise<string> {
  return (await safeStorage.decryptStringAsync(encrypted)).result
}

function vaultPath(key: string): string {
  return join(app.getPath('userData'), key === '' ? 'passwords.vault' : `passwords-${key}.vault`)
}

function isTime(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

// Le contenu vient du disque : une entrée invalide (ou en double) est ignorée.
function parseEntries(data: unknown): StoredPassword[] {
  if (!Array.isArray(data)) return []
  const seen = new Set<string>()
  return data.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return []
    const { origin, username, password, createdAt, updatedAt, lastUsedAt } = item as Record<
      string,
      unknown
    >
    if (!isSiteOrigin(origin) || !isUsername(username) || typeof password !== 'string') return []
    if (!isTime(createdAt) || !isTime(updatedAt)) return []
    if (lastUsedAt !== null && !isTime(lastUsedAt)) return []
    const key = `${origin}\n${username}`
    if (seen.has(key)) return []
    seen.add(key)
    return [
      {
        id: nextPasswordId++,
        origin,
        username,
        password: Buffer.from(password, 'base64'),
        createdAt,
        updatedAt,
        lastUsedAt
      }
    ]
  })
}

async function loadVault(key: string): Promise<Vault> {
  const path = vaultPath(key)
  let encrypted: Buffer
  try {
    encrypted = await readFile(path)
  } catch {
    // Pas encore de coffre pour ce profil.
    return { isReadable: true, entries: [], neverSaved: new Set() }
  }
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted)
    const data: unknown = JSON.parse(result)
    if (typeof data !== 'object' || data === null) throw new Error('Coffre invalide')
    const { version, entries, neverSaved } = data as Record<string, unknown>
    if (version !== VAULT_VERSION) throw new Error('Version du coffre inconnue')
    const vault: Vault = {
      isReadable: true,
      entries: parseEntries(entries),
      neverSaved: new Set(Array.isArray(neverSaved) ? neverSaved.filter(isSiteOrigin) : [])
    }
    // Le système a changé de clé : le coffre est rechiffré avec la nouvelle.
    if (shouldReEncrypt) {
      queueMicrotask(() => {
        saveVault(key, vault)
      })
    }
    return vault
  } catch {
    // Jamais le contenu dans le journal : seulement le fait.
    console.error(`Plume : coffre de mots de passe illisible (${path}), laissé intact`)
    return { isReadable: false, entries: [], neverSaved: new Set() }
  }
}

// Coffre d'un profil, lu à sa première utilisation.
function openVault(key: string): Promise<Vault> {
  let opening = openings.get(key)
  if (!opening) {
    opening = loadVault(key).then((vault) => {
      vaults.set(key, vault)
      return vault
    })
    openings.set(key, opening)
  }
  return opening
}

// Écrit le coffre chiffré, puis prévient les interfaces. Comme les réglages
// (settings-file.ts), un fichier temporaire est renommé ensuite, pour ne
// jamais laisser un coffre à moitié écrit ; deux écritures ne se croisent pas.
function saveVault(key: string, vault: Vault): void {
  const write = async (): Promise<void> => {
    const data = {
      version: VAULT_VERSION,
      entries: vault.entries.map((entry) => ({
        origin: entry.origin,
        username: entry.username,
        password: entry.password.toString('base64'),
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        lastUsedAt: entry.lastUsedAt
      })),
      neverSaved: [...vault.neverSaved]
    }
    const path = vaultPath(key)
    const temporaryPath = `${path}.tmp`
    try {
      await writeFile(temporaryPath, await encryptSecret(JSON.stringify(data)))
      await rename(temporaryPath, path)
    } catch (error) {
      console.error("Plume : impossible d'enregistrer le coffre de mots de passe", error)
    }
  }
  const previous = writes.get(key) ?? Promise.resolve()
  writes.set(key, previous.then(write))
  for (const listener of listeners) listener()
}

// Coffre prêt à servir (et à être modifié) ; null sinon.
async function readyVault(key: string): Promise<Vault | null> {
  return (await vaultStatus(key)) === 'ready' ? (vaults.get(key) ?? null) : null
}

function toSaved(entry: StoredPassword): SavedPassword {
  const { id, origin, username, createdAt, updatedAt, lastUsedAt } = entry
  return { id, origin, username, createdAt, updatedAt, lastUsedAt }
}

// Compte et coffre d'un identifiant, quel que soit le profil : seuls les
// coffres lisibles ont des comptes.
function findEntry(id: PasswordId): { key: string; vault: Vault; entry: StoredPassword } | null {
  for (const [key, vault] of vaults) {
    const entry = vault.entries.find((other) => other.id === id)
    if (entry) return { key, vault, entry }
  }
  return null
}

// Profil supprimé : son coffre est effacé du disque, une fois ses
// enregistrements en cours terminés.
export async function deleteVault(key: string): Promise<void> {
  await writes.get(key)
  openings.delete(key)
  vaults.delete(key)
  writes.delete(key)
  try {
    await rm(vaultPath(key), { force: true })
  } catch (error) {
    console.error('Plume : coffre de mots de passe du profil non effacé', error)
  }
  for (const listener of listeners) listener()
}

// Appelée à chaque modification d'un coffre.
export function onVaultChange(listener: () => void): void {
  listeners.push(listener)
}

export async function vaultStatus(key: string): Promise<VaultStatus> {
  if (!(await canEncrypt())) return 'noEncryption'
  return (await openVault(key)).isReadable ? 'ready' : 'unreadable'
}

// Comptes d'un coffre, par site puis par identifiant.
export async function listPasswords(key: string): Promise<SavedPassword[]> {
  return ((await readyVault(key))?.entries ?? []).map(toSaved).sort(comparePasswords)
}

// Comptes d'un site.
export async function sitePasswords(key: string, origin: string): Promise<SavedPassword[]> {
  return (await listPasswords(key)).filter((entry) => entry.origin === origin)
}

export async function neverSavedSites(key: string): Promise<string[]> {
  return [...((await readyVault(key))?.neverSaved ?? [])].sort()
}

export async function isNeverSaved(key: string, origin: string): Promise<boolean> {
  return (await readyVault(key))?.neverSaved.has(origin) ?? false
}

// Compte d'un identifiant et clé de son coffre, null s'il n'existe pas.
export function getPassword(id: PasswordId): { key: string; entry: SavedPassword } | null {
  const found = findEntry(id)
  return found ? { key: found.key, entry: toSaved(found.entry) } : null
}

// Compte d'un site pour un identifiant, null s'il n'est pas enregistré.
export async function findPassword(
  key: string,
  origin: string,
  username: string
): Promise<SavedPassword | null> {
  const entry = (await readyVault(key))?.entries.find(
    (other) => other.origin === origin && other.username === username
  )
  return entry ? toSaved(entry) : null
}

// Mot de passe en clair d'un compte, à n'utiliser que le temps de s'en servir.
export async function revealPassword(id: PasswordId): Promise<string | null> {
  const found = findEntry(id)
  if (!found?.vault.isReadable) return null
  try {
    return await decryptSecret(found.entry.password)
  } catch {
    return null
  }
}

// Enregistre un compte, ou change le mot de passe d'un compte qui existe déjà
// (même site, même identifiant).
export async function savePassword(
  key: string,
  { origin, username, password }: NewPassword
): Promise<void> {
  const vault = await readyVault(key)
  if (!vault) return
  const now = Date.now()
  const existing = vault.entries.find(
    (entry) => entry.origin === origin && entry.username === username
  )
  if (existing) {
    existing.password = password
    existing.updatedAt = now
  } else {
    vault.entries.push({
      id: nextPasswordId++,
      origin,
      username,
      password,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null
    })
  }
  saveVault(key, vault)
}

// Ajoute des comptes importés : un compte déjà enregistré (même site, même
// identifiant) est gardé tel quel. Renvoie le nombre de comptes ajoutés.
export async function addPasswords(
  key: string,
  passwords: readonly NewPassword[]
): Promise<number> {
  const vault = await readyVault(key)
  if (!vault) return 0
  const now = Date.now()
  let added = 0
  for (const { origin, username, password } of passwords) {
    if (vault.entries.some((entry) => entry.origin === origin && entry.username === username)) {
      continue
    }
    vault.entries.push({
      id: nextPasswordId++,
      origin,
      username,
      password,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null
    })
    added++
  }
  if (added > 0) saveVault(key, vault)
  return added
}

// Nouvel identifiant et nouveau mot de passe d'un compte (page des
// paramètres). Sans effet si un autre compte du site a déjà cet identifiant.
export async function updatePassword(
  id: PasswordId,
  username: string,
  password: string
): Promise<void> {
  if (!isPassword(password)) return
  const encrypted = await encryptSecret(password)
  const found = findEntry(id)
  if (!found?.vault.isReadable) return
  const { key, vault, entry } = found
  const taken = vault.entries.some(
    (other) => other !== entry && other.origin === entry.origin && other.username === username
  )
  if (taken) return
  entry.username = username
  entry.password = encrypted
  entry.updatedAt = Date.now()
  saveVault(key, vault)
}

export function deletePassword(id: PasswordId): void {
  const found = findEntry(id)
  if (!found?.vault.isReadable) return
  found.vault.entries = found.vault.entries.filter((entry) => entry !== found.entry)
  saveVault(found.key, found.vault)
}

// Le compte vient de servir à remplir un formulaire.
export function touchPassword(id: PasswordId): void {
  const found = findEntry(id)
  if (!found?.vault.isReadable) return
  found.entry.lastUsedAt = Date.now()
  saveVault(found.key, found.vault)
}

// « Jamais pour ce site » : Plume ne propose plus d'enregistrer ses mots de passe.
export async function addNeverSaved(key: string, origin: string): Promise<void> {
  const vault = await readyVault(key)
  if (!vault || vault.neverSaved.has(origin)) return
  vault.neverSaved.add(origin)
  saveVault(key, vault)
}

export async function removeNeverSaved(key: string, origin: string): Promise<void> {
  const vault = await readyVault(key)
  if (!vault?.neverSaved.delete(origin)) return
  saveVault(key, vault)
}

// Comptes d'un coffre avec leur mot de passe en clair, pour l'export.
export async function exportPasswords(
  key: string
): Promise<{ origin: string; username: string; password: string }[]> {
  const entries = await listPasswords(key)
  const passwords = await Promise.all(entries.map(({ id }) => revealPassword(id)))
  return entries.flatMap(({ origin, username }, index) => {
    const password = passwords[index]
    return password === null || password === undefined ? [] : [{ origin, username, password }]
  })
}
