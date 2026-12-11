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
// Comptes IMAP (PLU-73, version 2 du fichier) : le service imap, les
// réglages des serveurs (en clair : ce ne sont pas des secrets) et le mot de
// passe, chiffré comme un jeton (password) ; pour Proton Mail Bridge, le
// certificat épinglé du serveur local. domains : les réglages qui ont marché
// pour chaque domaine (un deuxième compte du même domaine est immédiat).
// La version 1 (sans comptes IMAP) se relit telle quelle.
//   { "version": 2, "client": "<chiffré, base64>", "outlookClient": "<chiffré, base64>",
//     "accounts": [{ "id": "…", "email": "alex@gmail.com", "name": "Perso",
//       "color": "blue", "service": "gmail", "needsReconnect": false,
//       "signature": { "html": "<b>Alex</b>", "withReplies": true },
//       "refreshToken": "<chiffré, base64>" },
//       { "id": "…", "email": "alex@asousa.eu", "service": "imap", …,
//         "server": { "imap": { "host": "ssl0.ovh.net", "port": 993, "security": "tls" },
//           "smtp": {…}, "username": "alex@asousa.eu", "certificate": null },
//         "password": "<chiffré, base64>" }],
//     "domains": { "asousa.eu": { "imap": {…}, "smtp": {…}, "username": "%EMAILADDRESS%" } } }

import { randomBytes } from 'node:crypto'
import {
  isMailClientValue,
  nextAccountColor,
  type MailAccount,
  type MailAccountId,
  type MailAccountsState,
  type MailServerSettings,
  type MailService
} from '../../shared/mail'
import { addressDomain } from '../../shared/mail-providers'
import {
  cleanSignatureHtml,
  EMPTY_MAIL_SIGNATURE,
  type MailSignature
} from '../../shared/mail-signature'
import {
  accountsFileData,
  MAX_DOMAINS,
  parseAccountsFile,
  type ImapServer,
  type StoredAccount
} from './accounts-file'
import type { SpaceColorId } from '../../shared/space-colors'
import { canEncrypt, decryptSecret, encryptSecret } from '../password-vault'
import { readSettings, writeSettings } from '../settings-file'

const ACCOUNTS_FILE = 'mail-accounts.json'

// Identifiants du client OAuth (Google Cloud, « Application de bureau »).
export interface MailClient {
  clientId: string
  clientSecret: string
}

let client: Buffer | null = null
let outlookClient: Buffer | null = null
let accounts: StoredAccount[] = []
let domains: Record<string, MailServerSettings> = {}
let hasEncryption = true
const listeners: (() => void)[] = []

// À appeler une seule fois au démarrage.
export function loadMailAccounts(): void {
  const data = readSettings(ACCOUNTS_FILE)
  if (!data) return
  const parsed = parseAccountsFile(data)
  client = parsed.client
  outlookClient = parsed.outlookClient
  accounts = parsed.accounts
  domains = parsed.domains
  void canEncrypt().then((isAvailable) => {
    if (isAvailable === hasEncryption) return
    hasEncryption = isAvailable
    notify()
  })
}

function save(): void {
  writeSettings(ACCOUNTS_FILE, accountsFileData({ client, outlookClient, accounts, domains }), true)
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
  return accounts.map(({ id, email, name, color, service, needsReconnect, signature }) => ({
    id,
    email,
    name,
    color,
    service,
    needsReconnect,
    signature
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

// Jeton d'actualisation d'un compte (ou mot de passe d'un compte IMAP),
// déchiffré ; null si illisible.
export async function getRefreshToken(id: MailAccountId): Promise<string | null> {
  const account = accounts.find((other) => other.id === id)
  if (!account) return null
  try {
    return await decryptSecret(account.secret)
  } catch {
    return null
  }
}

// Mot de passe d'un compte IMAP, déchiffré au moment de se connecter ; null
// si illisible. Il ne quitte jamais le main.
export async function getImapPassword(id: MailAccountId): Promise<string | null> {
  const account = accounts.find((other) => other.id === id)
  return account?.service === 'imap' ? getRefreshToken(id) : null
}

// Réglages des serveurs d'un compte IMAP ; null pour un autre compte.
export type { ImapServer }

export function getImapServer(id: MailAccountId): ImapServer | null {
  return accounts.find((other) => other.id === id)?.server ?? null
}

// Nom d'utilisateur gardé comme modèle (%EMAILADDRESS%…), pour servir à
// toutes les adresses du domaine.
function usernameTemplate(username: string, email: string): string {
  const address = email.trim()
  if (username.toLowerCase() === address.toLowerCase()) return '%EMAILADDRESS%'
  const local = address.slice(0, address.lastIndexOf('@'))
  return username === local ? '%EMAILLOCALPART%' : username
}

// Réglages qui ont marché pour le domaine de cette adresse ; null s'il n'y en a pas.
export function knownDomainSettings(email: string): MailServerSettings | null {
  const domain = addressDomain(email)
  const known = domain === '' ? undefined : domains[domain]
  if (!known) return null
  const local = email.trim().slice(0, email.trim().lastIndexOf('@'))
  return {
    imap: known.imap,
    smtp: known.smtp,
    username: known.username
      .replace('%EMAILADDRESS%', email.trim())
      .replace('%EMAILLOCALPART%', local)
  }
}

// Enregistre un compte IMAP dont la connexion vient de réussir : un nouveau
// compte, ou le même (même adresse) avec son nouveau mot de passe et ses
// réglages. Ses réglages servent ensuite à son domaine. null si le système
// ne chiffre pas.
export async function saveImapAccount(
  email: string,
  password: string,
  server: ImapServer
): Promise<MailAccount | null> {
  if (!(await canEncrypt())) {
    hasEncryption = false
    notify()
    return null
  }
  const encrypted = await encryptSecret(password)
  const domain = addressDomain(email)
  if (domain !== '') {
    // Le domaine passe en dernier (le plus récent) ; les plus anciens partent.
    const others = Object.entries(domains).filter(([name]) => name !== domain)
    const settings = {
      imap: server.imap,
      smtp: server.smtp,
      username: usernameTemplate(server.username, email)
    }
    domains = Object.fromEntries([...others, [domain, settings] as const].slice(-MAX_DOMAINS))
  }
  return storeAccount(email, encrypted, 'imap', server)
}

// Nouveau jeton d'actualisation d'un compte : Microsoft en donne un à chaque
// renouvellement (PLU-49). Ignoré si le système ne chiffre plus.
export async function updateRefreshToken(id: MailAccountId, refreshToken: string): Promise<void> {
  const account = accounts.find((other) => other.id === id)
  if (!account || !(await canEncrypt())) return
  account.secret = await encryptSecret(refreshToken)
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
  return storeAccount(email, await encryptSecret(refreshToken), service, null)
}

function storeAccount(
  email: string,
  encrypted: Buffer,
  service: MailService,
  server: ImapServer | null
): MailAccount | null {
  const known = accounts.find(
    (account) => account.service === service && account.email.toLowerCase() === email.toLowerCase()
  )
  if (known) {
    known.secret = encrypted
    known.server = server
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
      signature: EMPTY_MAIL_SIGNATURE,
      secret: encrypted,
      server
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

// Signature d'un compte (PLU-78) : son HTML, nettoyé ici (il vient de la page
// des paramètres ou de Gmail), et si elle s'ajoute aux réponses. Faux si elle
// est trop longue : rien n'est alors changé.
export function setMailSignature(id: MailAccountId, signature: MailSignature): boolean {
  const account = accounts.find((other) => other.id === id)
  const html = cleanSignatureHtml(signature.html)
  if (!account || html === null) return false
  account.signature = { html, withReplies: signature.withReplies }
  save()
  notify()
  return true
}

// Retire un compte (et son mot de passe, pour un compte IMAP) ; renvoie son
// jeton (déchiffré) pour le révoquer chez Google, null s'il n'était pas
// lisible, ou pour un compte IMAP.
export async function removeMailAccount(id: MailAccountId): Promise<string | null> {
  const isImap = accounts.find((account) => account.id === id)?.service === 'imap'
  const token = isImap ? null : await getRefreshToken(id)
  const index = accounts.findIndex((account) => account.id === id)
  if (index === -1) return null
  accounts.splice(index, 1)
  save()
  notify()
  return token
}
