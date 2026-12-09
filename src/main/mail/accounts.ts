// Comptes de Plume Mail et identifiants du client OAuth, communs à toutes les
// fenêtres et à tous les profils.
//
// Stockage : mail-accounts.json, dans le dossier de données de Plume
// (%APPDATA%\Plume sous Windows). Les secrets y sont chiffrés par safeStorage,
// comme les mots de passe (src/main/password-vault.ts) : l'ID client et le
// code secret ensemble, et le jeton d'actualisation (refresh token) de chaque
// compte. Ils restent chiffrés en mémoire et ne sont déchiffrés qu'au moment
// de parler à Google. Le jeton d'accès, lui, n'est jamais enregistré
// (src/main/mail/index.ts). Sans chiffrement du système, rien n'est enregistré.
// Outlook (PLU-49) : l'ID d'application de Microsoft Entra (outlookClient),
// chiffré de même, et le service de chaque compte (sans service : Gmail).
//   { "version": 1, "client": "<chiffré, base64>", "outlookClient": "<chiffré, base64>",
//     "accounts": [{ "id": "…", "email": "alex@gmail.com", "name": "Perso",
//       "color": "blue", "service": "gmail", "needsReconnect": false,
//       "refreshToken": "<chiffré, base64>" }] }

import { randomBytes } from 'node:crypto'
import {
  isMailAccountColor,
  isMailAccountId,
  isMailAccountName,
  isMailClientValue,
  isMailService,
  nextAccountColor,
  type MailAccount,
  type MailAccountId,
  type MailAccountsState,
  type MailService
} from '../../shared/mail'
import type { SpaceColorId } from '../../shared/space-colors'
import { canEncrypt, decryptSecret, encryptSecret } from '../password-vault'
import { readSettings, writeSettings } from '../settings-file'

const ACCOUNTS_FILE = 'mail-accounts.json'
const ACCOUNTS_VERSION = 1

// Identifiants du client OAuth (Google Cloud, « Application de bureau »).
export interface MailClient {
  clientId: string
  clientSecret: string
}

interface StoredAccount extends MailAccount {
  refreshToken: Buffer
}

let client: Buffer | null = null
let outlookClient: Buffer | null = null
let accounts: StoredAccount[] = []
let hasEncryption = true
const listeners: (() => void)[] = []

function fromBase64(value: unknown): Buffer | null {
  return typeof value === 'string' && value !== '' ? Buffer.from(value, 'base64') : null
}

// Le fichier vient du disque : un compte invalide (ou en double : même
// identifiant, ou même adresse chez le même service) est ignoré.
function parseAccounts(data: unknown): StoredAccount[] {
  if (!Array.isArray(data)) return []
  const seen = new Set<string>()
  return data.flatMap((item: unknown): StoredAccount[] => {
    if (typeof item !== 'object' || item === null) return []
    const { id, email, name, color, service, needsReconnect, refreshToken } = item as Record<
      string,
      unknown
    >
    const token = fromBase64(refreshToken)
    if (!isMailAccountId(id) || typeof email !== 'string' || email === '' || !token) return []
    const accountService = isMailService(service) ? service : 'gmail'
    const address = `${accountService}:${email.toLowerCase()}`
    if (seen.has(id) || seen.has(address)) return []
    seen.add(id)
    seen.add(address)
    return [
      {
        id,
        email,
        name: isMailAccountName(name) ? name.trim() : email,
        color: isMailAccountColor(color) ? color : 'blue',
        service: accountService,
        needsReconnect: needsReconnect === true,
        refreshToken: token
      }
    ]
  })
}

// À appeler une seule fois au démarrage.
export function loadMailAccounts(): void {
  const data = readSettings(ACCOUNTS_FILE)
  if (data?.['version'] !== ACCOUNTS_VERSION) return
  client = fromBase64(data['client'])
  outlookClient = fromBase64(data['outlookClient'])
  accounts = parseAccounts(data['accounts'])
  void canEncrypt().then((isAvailable) => {
    if (isAvailable === hasEncryption) return
    hasEncryption = isAvailable
    notify()
  })
}

function save(): void {
  writeSettings(
    ACCOUNTS_FILE,
    {
      version: ACCOUNTS_VERSION,
      client: client?.toString('base64') ?? null,
      outlookClient: outlookClient?.toString('base64') ?? null,
      accounts: accounts.map(({ refreshToken, ...account }) => ({
        ...account,
        refreshToken: refreshToken.toString('base64')
      }))
    },
    true
  )
}

function notify(): void {
  for (const listener of listeners) listener()
}

// Appelée à chaque changement des comptes ou du client.
export function onMailAccountsChange(listener: () => void): void {
  listeners.push(listener)
}

// Comptes tels que les interfaces et la page les voient : sans jeton.
export function getMailAccounts(): MailAccount[] {
  return accounts.map(({ id, email, name, color, service, needsReconnect }) => ({
    id,
    email,
    name,
    color,
    service,
    needsReconnect
  }))
}

export function getMailAccount(id: MailAccountId): MailAccount | null {
  return getMailAccounts().find((account) => account.id === id) ?? null
}

export function getMailAccountsState(): MailAccountsState {
  return {
    hasClient: client !== null,
    hasOutlookClient: outlookClient !== null,
    encryption: hasEncryption,
    accounts: getMailAccounts()
  }
}

// Identifiants du client, déchiffrés ; null s'ils ne sont pas renseignés ou illisibles.
export async function getMailClient(): Promise<MailClient | null> {
  if (!client) return null
  try {
    const data: unknown = JSON.parse(await decryptSecret(client))
    if (typeof data !== 'object' || data === null) return null
    const { clientId, clientSecret } = data as Record<string, unknown>
    return isMailClientValue(clientId) && isMailClientValue(clientSecret)
      ? { clientId, clientSecret }
      : null
  } catch {
    return null
  }
}

// Enregistre les identifiants du client, chiffrés. Faux si le système ne
// chiffre pas : rien n'est alors enregistré.
export async function setMailClient(next: MailClient): Promise<boolean> {
  if (!(await canEncrypt())) {
    hasEncryption = false
    notify()
    return false
  }
  client = await encryptSecret(
    JSON.stringify({ clientId: next.clientId.trim(), clientSecret: next.clientSecret.trim() })
  )
  save()
  notify()
  return true
}

// ID d'application de Microsoft Entra, déchiffré ; null s'il n'est pas
// renseigné ou illisible.
export async function getOutlookClient(): Promise<string | null> {
  if (!outlookClient) return null
  try {
    const clientId = await decryptSecret(outlookClient)
    return isMailClientValue(clientId) ? clientId : null
  } catch {
    return null
  }
}

// Enregistre l'ID d'application de Microsoft, chiffré. Faux si le système ne
// chiffre pas : rien n'est alors enregistré.
export async function setOutlookClient(clientId: string): Promise<boolean> {
  if (!(await canEncrypt())) {
    hasEncryption = false
    notify()
    return false
  }
  outlookClient = await encryptSecret(clientId.trim())
  save()
  notify()
  return true
}

// Jeton d'actualisation d'un compte, déchiffré ; null si illisible.
export async function getRefreshToken(id: MailAccountId): Promise<string | null> {
  const account = accounts.find((other) => other.id === id)
  if (!account) return null
  try {
    return await decryptSecret(account.refreshToken)
  } catch {
    return null
  }
}

// Nouveau jeton d'actualisation d'un compte : Microsoft en donne un à chaque
// renouvellement (PLU-49). Ignoré si le système ne chiffre plus.
export async function updateRefreshToken(id: MailAccountId, refreshToken: string): Promise<void> {
  const account = accounts.find((other) => other.id === id)
  if (!account || !(await canEncrypt())) return
  account.refreshToken = await encryptSecret(refreshToken)
  save()
}

// Enregistre un compte qui vient de se connecter : un nouveau compte, ou un
// compte déjà connu (même adresse, même service) qui reçoit son nouveau
// jeton. null si le système ne chiffre pas.
export async function saveMailAccount(
  email: string,
  refreshToken: string,
  service: MailService
): Promise<MailAccount | null> {
  if (!(await canEncrypt())) {
    hasEncryption = false
    notify()
    return null
  }
  const encrypted = await encryptSecret(refreshToken)
  const known = accounts.find(
    (account) => account.service === service && account.email.toLowerCase() === email.toLowerCase()
  )
  if (known) {
    known.refreshToken = encrypted
    known.needsReconnect = false
  } else {
    // Nom court de départ : le début de l'adresse ; à changer dans les paramètres.
    const name = (email.split('@')[0] ?? email).slice(0, 30) || email
    accounts.push({
      id: randomBytes(8).toString('hex'),
      email,
      name,
      color: nextAccountColor(accounts.map(({ color }) => color)),
      service,
      needsReconnect: false,
      refreshToken: encrypted
    })
  }
  save()
  notify()
  return (
    getMailAccounts().find(
      (account) => account.service === service && account.email === (known?.email ?? email)
    ) ?? null
  )
}

// Google ou Microsoft a refusé le jeton du compte (ou l'accepte de nouveau).
export function setNeedsReconnect(id: MailAccountId, needsReconnect: boolean): void {
  const account = accounts.find((other) => other.id === id)
  if (!account || account.needsReconnect === needsReconnect) return
  account.needsReconnect = needsReconnect
  save()
  notify()
}

export function updateMailAccount(
  id: MailAccountId,
  changes: { name?: string; color?: SpaceColorId }
): void {
  const account = accounts.find((other) => other.id === id)
  if (!account) return
  if (changes.name !== undefined) account.name = changes.name.trim()
  if (changes.color !== undefined) account.color = changes.color
  save()
  notify()
}

// Retire un compte ; renvoie son jeton (déchiffré) pour le révoquer chez
// Google, null s'il n'était pas lisible.
export async function removeMailAccount(id: MailAccountId): Promise<string | null> {
  const token = await getRefreshToken(id)
  const index = accounts.findIndex((account) => account.id === id)
  if (index === -1) return null
  accounts.splice(index, 1)
  save()
  notify()
  return token
}
