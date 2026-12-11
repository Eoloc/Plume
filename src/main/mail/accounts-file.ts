// Plume Mail : lecture et écriture du fichier des comptes (mail-accounts.json,
// src/main/mail/accounts.ts), en fonctions pures, sans Electron, testées par
// npm test (src/main/mail/accounts-file.test.ts). Les secrets y restent
// chiffrés (Buffer) : ce module ne les déchiffre jamais.
//
// Version 2 (PLU-73) : comptes IMAP (service imap, réglages des serveurs,
// mot de passe chiffré) et réglages par domaine. La version 1 se relit telle
// quelle : un compte sans service est un compte Gmail, et rien n'est perdu.
// Signature (PLU-78) : champ facultatif de chaque compte, en clair
// ({ html, withReplies }) ; sans lui, pas de signature.

import {
  isMailAccountColor,
  isMailAccountId,
  isMailAccountName,
  isMailServerSettings,
  isMailService,
  type MailAccount,
  type MailServerSettings
} from '../../shared/mail-accounts.ts'
import { addressDomain } from '../../shared/mail-providers.ts'
import { parseSignature } from '../../shared/mail-signature.ts'

export const ACCOUNTS_VERSION = 2
// Domaines dont on garde les réglages, au plus.
export const MAX_DOMAINS = 50

// Réglages d'un compte IMAP ; certificate : le certificat épinglé (PEM) de
// Proton Mail Bridge, en local, accepté au premier ajout.
export interface ImapServer extends MailServerSettings {
  certificate: string | null
}

// secret : le jeton d'actualisation (Gmail, Outlook) ou le mot de passe
// (IMAP), chiffré.
export interface StoredAccount extends MailAccount {
  secret: Buffer
  server: ImapServer | null
}

function fromBase64(value: unknown): Buffer | null {
  return typeof value === 'string' && value !== '' ? Buffer.from(value, 'base64') : null
}

// Le fichier vient du disque : un compte invalide (ou en double : même
// identifiant, ou même adresse chez le même service) est ignoré.
export function parseAccounts(data: unknown): StoredAccount[] {
  if (!Array.isArray(data)) return []
  const seen = new Set<string>()
  return data.flatMap((item: unknown): StoredAccount[] => {
    if (typeof item !== 'object' || item === null) return []
    const {
      id,
      email,
      name,
      color,
      service,
      needsReconnect,
      signature,
      refreshToken,
      password,
      server
    } = item as Record<string, unknown>
    const accountService = isMailService(service) ? service : 'gmail'
    const isImap = accountService === 'imap'
    const token = fromBase64(isImap ? password : refreshToken)
    if (!isMailAccountId(id) || typeof email !== 'string' || email === '' || !token) return []
    const imapServer = isImap ? parseServer(server) : null
    if (isImap && !imapServer) return []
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
        signature: parseSignature(signature),
        secret: token,
        server: imapServer
      }
    ]
  })
}

function parseServer(value: unknown): ImapServer | null {
  if (!isMailServerSettings(value)) return null
  const { certificate } = value as unknown as Record<string, unknown>
  return {
    imap: value.imap,
    smtp: value.smtp,
    username: value.username,
    certificate:
      typeof certificate === 'string' && certificate.startsWith('-----BEGIN CERTIFICATE-----')
        ? certificate
        : null
  }
}

function parseDomains(value: unknown): Record<string, MailServerSettings> {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(
        (entry): entry is [string, MailServerSettings] =>
          addressDomain(`x@${entry[0]}`) === entry[0] && isMailServerSettings(entry[1])
      )
      .slice(-MAX_DOMAINS)
  )
}

export interface AccountsFile {
  client: Buffer | null
  outlookClient: Buffer | null
  accounts: StoredAccount[]
  domains: Record<string, MailServerSettings>
}

// Contenu du fichier, vérifié (il vient du disque) ; tout vide pour une
// version inconnue (plus récente que ce Plume).
export function parseAccountsFile(data: Record<string, unknown>): AccountsFile {
  if (data['version'] !== 1 && data['version'] !== ACCOUNTS_VERSION) {
    return { client: null, outlookClient: null, accounts: [], domains: {} }
  }
  return {
    client: fromBase64(data['client']),
    outlookClient: fromBase64(data['outlookClient']),
    accounts: parseAccounts(data['accounts']),
    domains: parseDomains(data['domains'])
  }
}

// Contenu à écrire (version 2) : le jeton d'un compte Gmail ou Outlook sous
// refreshToken, le mot de passe d'un compte IMAP sous password.
export function accountsFileData(file: AccountsFile): Record<string, unknown> {
  return {
    version: ACCOUNTS_VERSION,
    client: file.client?.toString('base64') ?? null,
    outlookClient: file.outlookClient?.toString('base64') ?? null,
    accounts: file.accounts.map(({ secret, server, ...account }) =>
      account.service === 'imap'
        ? { ...account, server, password: secret.toString('base64') }
        : { ...account, refreshToken: secret.toString('base64') }
    ),
    domains: file.domains
  }
}
