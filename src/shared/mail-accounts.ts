// Plume Mail : comptes, services et réglages des serveurs IMAP (PLU-73),
// partagés entre le main, la page plume://mail et les interfaces. Sans
// dépendance (ou presque) : le main les teste sous Node (npm test). Repris
// par src/shared/mail.ts.

import { isMailHost, type MailProviderId } from './mail-providers.ts'
import type { MailSignature } from './mail-signature.ts'
import { isSpaceColorId, type SpaceColorId } from './space-colors.ts'

export { isMailHost }

// Identifiant d'un compte, tiré au hasard par le main à sa connexion.
export type MailAccountId = string

export function isMailAccountId(value: unknown): value is MailAccountId {
  return typeof value === 'string' && /^[a-f0-9]{16}$/.test(value)
}

// Nom court d'un compte (« Perso », « Pro »).
export const MAX_MAIL_ACCOUNT_NAME_LENGTH = 30

export function isMailAccountName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    value.trim().length <= MAX_MAIL_ACCOUNT_NAME_LENGTH
  )
}

// Service d'un compte : Gmail (API de Gmail), Outlook (Outlook.com et
// Microsoft 365, par Microsoft Graph, PLU-49) ou toute autre adresse, par
// IMAP et SMTP avec son mot de passe (PLU-73).
export type MailService = 'gmail' | 'outlook' | 'imap'

export function isMailService(value: unknown): value is MailService {
  return value === 'gmail' || value === 'outlook' || value === 'imap'
}

// Services connectés par leur bouton (« Se connecter avec Google »…).
export type MailOAuthService = Exclude<MailService, 'imap'>

export function isMailOAuthService(value: unknown): value is MailOAuthService {
  return value === 'gmail' || value === 'outlook'
}

export const MAIL_SERVICE_NAMES: Readonly<Record<MailService, string>> = {
  gmail: 'Gmail',
  outlook: 'Outlook',
  imap: 'IMAP'
}

// ----- Comptes IMAP (PLU-73) -----

// Chiffrement d'une connexion : TLS dès le départ (SSL/TLS, ports 993 et
// 465), ou STARTTLS (ports 143 et 587). Jamais sans chiffrement.
export type MailSecurity = 'tls' | 'starttls'

export function isMailSecurity(value: unknown): value is MailSecurity {
  return value === 'tls' || value === 'starttls'
}

export interface MailServer {
  host: string
  port: number
  security: MailSecurity
}

// Réglages d'un compte IMAP : serveurs de réception (IMAP) et d'envoi
// (SMTP), et nom d'utilisateur (l'adresse, le plus souvent). Pas des
// secrets : le mot de passe est à part, chiffré.
export interface MailServerSettings {
  imap: MailServer
  smtp: MailServer
  username: string
}

export const MAX_MAIL_PASSWORD_LENGTH = 1024
export const MAX_MAIL_USERNAME_LENGTH = 320
export const MAX_MAIL_ADDRESS_LENGTH = 320

export function isMailServer(value: unknown): value is MailServer {
  if (typeof value !== 'object' || value === null) return false
  const { host, port, security } = value as Record<string, unknown>
  return (
    isMailHost(host) &&
    typeof port === 'number' &&
    Number.isInteger(port) &&
    port > 0 &&
    port < 65536 &&
    isMailSecurity(security)
  )
}

export function isMailServerSettings(value: unknown): value is MailServerSettings {
  if (typeof value !== 'object' || value === null) return false
  const { imap, smtp, username } = value as Record<string, unknown>
  return (
    isMailServer(imap) &&
    isMailServer(smtp) &&
    typeof username === 'string' &&
    username.trim() !== '' &&
    username.length <= MAX_MAIL_USERNAME_LENGTH &&
    !/[\r\n]/.test(username)
  )
}

// Adresse mail simple (quelque chose@domaine.tld).
export function isMailAddress(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_MAIL_ADDRESS_LENGTH &&
    /^[^\s@"<>,;]+@[^\s@"<>,;]+\.[^\s@"<>,;]+$/.test(value.trim())
  )
}

// Réglages trouvés pour une adresse (src/main/mail/discover.ts) :
// - oauth : Google ou Microsoft, connexion par leur bouton ;
// - imap : les serveurs, et le fournisseur s'il demande une étape (provider,
//   src/shared/mail-providers.ts) ;
// - notFound : rien trouvé (reason none), ou seulement des serveurs sans
//   chiffrement (insecure), ou qui n'acceptent pas de mot de passe (oauthOnly).
export type MailDiscovery =
  | { kind: 'oauth'; service: MailOAuthService }
  | { kind: 'imap'; settings: MailServerSettings; provider: MailProviderId | null }
  | {
      kind: 'notFound'
      reason: 'none' | 'insecure' | 'oauthOnly'
      provider: MailProviderId | null
    }

// Connexion d'un compte IMAP depuis la fenêtre « Ajouter un compte mail ».
// settings : ceux des Paramètres avancés (remplis par la recherche) ; null
// pour reconnecter un compte (reconnectId), qui garde les siens.
export interface MailImapConnectRequest {
  email: string
  password: string
  settings: MailServerSettings | null
  reconnectId: MailAccountId | null
}

export function isMailImapConnectRequest(value: unknown): value is MailImapConnectRequest {
  if (typeof value !== 'object' || value === null) return false
  const { email, password, settings, reconnectId } = value as Record<string, unknown>
  return (
    isMailAddress(email) &&
    typeof password === 'string' &&
    password !== '' &&
    password.length <= MAX_MAIL_PASSWORD_LENGTH &&
    (settings === null || isMailServerSettings(settings)) &&
    (reconnectId === null || isMailAccountId(reconnectId)) &&
    (settings !== null || reconnectId !== null)
  )
}

// Identifiants du client OAuth (Google Cloud, « Application de bureau »), et
// ID d'application de Microsoft Entra (Outlook).
export const MAX_MAIL_CLIENT_LENGTH = 512

export function isMailClientValue(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    value.length <= MAX_MAIL_CLIENT_LENGTH &&
    !/\s/.test(value.trim())
  )
}

// Compte connecté, tel que la page et les paramètres le voient.
export interface MailAccount {
  id: MailAccountId
  email: string
  name: string
  color: SpaceColorId
  service: MailService
  // Vrai quand Google ou Microsoft a refusé le jeton (expiré, révoqué) : le
  // compte affiche « Reconnecter ».
  needsReconnect: boolean
  // Signature ajoutée aux mails envoyés (PLU-78) ; HTML vide : aucune.
  signature: MailSignature
}

// Couleur proposée pour un nouveau compte : la première que les autres
// comptes n'ont pas encore, en commençant par le bleu.
export function nextAccountColor(used: readonly SpaceColorId[]): SpaceColorId {
  const order: readonly SpaceColorId[] = ['blue', 'green', 'violet', 'rose', 'amber', 'gray']
  return order.find((color) => !used.includes(color)) ?? 'blue'
}

export function isMailAccountColor(value: unknown): value is SpaceColorId {
  return isSpaceColorId(value)
}
