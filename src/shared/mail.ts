// Plume Mail : types et règles partagés entre le main (src/main/mail/), la
// page plume://mail (src/renderer/mail.ts, son preload src/preload/mail.ts)
// et les interfaces (paramètres, palette).
//
// La page ne reçoit que des données (comptes, fils, messages) : les jetons
// Google et les identifiants du client OAuth ne quittent jamais le main.

import { isWebUrl } from './address'
import { MAX_CONVERSATION_THREADS } from './mail-list'
import { isMailHost, type MailProviderId } from './mail-providers'

export { isMailHost }
import type { MailGrouping, MailRemoteImages } from './settings'
import { isSpaceColorId, type SpaceColorId } from './space-colors'

// Adresse de Plume Mail. Le protocole plume: est servi par le main
// (src/main/mail/session.ts), seulement dans la session de Plume Mail.
export const MAIL_SCHEME = 'plume'
export const MAIL_URL = 'plume://mail'
export const MAIL_TITLE = 'Mail'

// Icône de l'onglet : une enveloppe, en image intégrée (une adresse data:
// est acceptée comme icône de site, src/shared/address.ts).
export const MAIL_FAVICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
      '<rect x="1.5" y="3" width="13" height="10" rx="2" fill="#5b8def"/>' +
      '<path d="M2.5 4.5 8 8.5l5.5-4" fill="none" stroke="#fff" stroke-width="1.4" ' +
      'stroke-linecap="round" stroke-linejoin="round"/></svg>'
  )

// Fond de la vue de Plume Mail avant que sa page ne s'affiche, dans chaque
// thème : égal à --color-surface (src/renderer/styles/tokens.css), pour
// qu'aucun flash blanc n'apparaisse en thème sombre.
export const MAIL_BACKGROUND = { light: '#ffffff', dark: '#1e1e23' } as const

// Vrai pour l'adresse de Plume Mail (plume://mail, avec ou sans « / » final).
// Toute autre adresse plume:// est refusée. Node ne sait pas que plume: est
// un protocole standard : son chemin y est vide, quand Chromium y met « / ».
export function isMailUrl(address: string): boolean {
  try {
    const url = new URL(address)
    return (
      url.protocol === `${MAIL_SCHEME}:` &&
      url.host === 'mail' &&
      (url.pathname === '' || url.pathname === '/') &&
      url.search === '' &&
      url.hash === ''
    )
  } catch {
    return false
  }
}

// Adresse qu'un onglet peut afficher, enregistrer avec la session et
// épingler : une page web, ou Plume Mail.
export function isTabUrl(address: string): boolean {
  return isWebUrl(address) || isMailUrl(address)
}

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
}

// Comptes et réglages de Plume Mail, pour les interfaces (paramètres,
// palette). hasClient : l'ID client et le code secret de Google sont
// enregistrés ; hasOutlookClient : l'ID d'application de Microsoft aussi.
// encryption : faux si le système ne peut pas chiffrer (rien n'est alors enregistré).
export interface MailAccountsState {
  hasClient: boolean
  hasOutlookClient: boolean
  encryption: boolean
  accounts: MailAccount[]
}

// Pourquoi une connexion ou une lecture a échoué :
// - offline : pas de réseau ;
// - reconnect : jeton expiré ou révoqué (invalid_grant) ;
// - adminPolicy : l'administrateur du domaine bloque l'application ;
// - accessDenied : connexion refusée (par l'utilisateur ou l'administrateur) ;
// - adminConsent : connexion Microsoft refusée, l'administrateur de
//   l'organisation doit peut-être approuver l'application (PLU-49) ;
// - noClient : l'ID client et le code secret ne sont pas renseignés ;
// - invalidClient : Google ne reconnaît pas l'ID client ou le code secret ;
// - noOutlookClient, invalidOutlookClient : de même pour l'ID d'application
//   de Microsoft ;
// - encryption : le système ne chiffre pas, aucun jeton n'est enregistré ;
// - comptes IMAP (PLU-73) : badCredentials (adresse ou mot de passe
//   refusé), appPassword (refusé chez un fournisseur qui demande un mot de
//   passe pour app), serverNotFound, insecureServer (ni TLS ni STARTTLS),
//   badCertificate, oauthOnly (le serveur ne prend pas de mot de passe),
//   mailboxFull, sendRefused (le serveur SMTP refuse le message) ;
// - unknown : autre erreur de Google.
export type MailErrorKind =
  | 'offline'
  | 'reconnect'
  | 'adminPolicy'
  | 'accessDenied'
  | 'adminConsent'
  | 'noClient'
  | 'invalidClient'
  | 'noOutlookClient'
  | 'invalidOutlookClient'
  | 'encryption'
  | 'badCredentials'
  | 'appPassword'
  | 'serverNotFound'
  | 'insecureServer'
  | 'badCertificate'
  | 'oauthOnly'
  | 'mailboxFull'
  | 'sendRefused'
  // Erreurs de Gmail, classées par src/main/mail/quota.ts (PLU-70) : trop de
  // requêtes (après les nouveaux essais), service indisponible, demande refusée.
  | 'rateLimited'
  | 'unavailable'
  | 'refused'
  | 'unknown'

export const MAIL_ERROR_MESSAGES: Readonly<Record<MailErrorKind, string>> = {
  offline: 'Hors ligne : Plume Mail se mettra à jour au retour du réseau.',
  reconnect: 'La connexion de ce compte a expiré ou a été retirée : reconnectez-le.',
  adminPolicy:
    "L'administrateur du domaine bloque Plume Mail. Il doit autoriser l'ID client de " +
    "l'application (console d'administration > Sécurité > Contrôle des accès aux API).",
  accessDenied:
    "Connexion refusée. Pour un compte professionnel, l'administrateur du domaine doit " +
    "autoriser l'ID client de l'application (console d'administration > Sécurité > " +
    'Contrôle des accès aux API).',
  adminConsent:
    'Connexion refusée. Pour un compte professionnel ou scolaire, l’administrateur de votre ' +
    'organisation doit d’abord approuver Plume Mail (Microsoft Entra > Applications ' +
    'd’entreprise > Consentement administrateur) : transmettez-lui l’ID d’application.',
  noClient: "Renseignez d'abord l'ID client et le code secret dans Paramètres > Mail.",
  invalidClient:
    "Google ne reconnaît pas l'ID client ou le code secret : vérifiez-les dans Paramètres > Mail.",
  noOutlookClient: "Renseignez d'abord l'ID d'application de Microsoft dans Paramètres > Mail.",
  invalidOutlookClient:
    "Microsoft ne reconnaît pas l'ID d'application : vérifiez-le dans Paramètres > Mail, ainsi " +
    "que l'application dans Microsoft Entra (« Application de bureau », redirection " +
    'http://localhost, flux de clients publics autorisés).',
  encryption:
    'Le chiffrement du système est indisponible : Plume ne peut pas enregistrer la connexion.',
  badCredentials: 'Adresse ou mot de passe incorrect.',
  appPassword:
    'Ce service refuse votre mot de passe habituel : il faut un mot de passe pour les apps.',
  serverNotFound:
    'Plume ne trouve pas le serveur de cette messagerie : vérifiez son nom dans les Paramètres avancés.',
  insecureServer: "Ce serveur n'est pas sécurisé : Plume ne s'y connecte pas.",
  badCertificate:
    "Le certificat de sécurité de ce serveur n'est pas valide : Plume ne s'y connecte pas.",
  oauthOnly:
    "Ce serveur n'accepte pas de connexion par mot de passe : Plume ne peut pas s'y connecter.",
  mailboxFull: 'Votre boîte mail est pleine : faites de la place pour continuer.',
  sendRefused: "Le serveur d'envoi refuse ce message.",
  // La liste est relue 30 s après (src/main/mail/index.ts, MAIL_RATE_LIMIT_RETRY_MS).
  rateLimited: 'Le serveur de mail ralentit Plume Mail, nouvel essai dans 30 s.',
  unavailable: 'Le serveur de mail ne répond pas pour le moment.',
  refused: 'Le serveur de mail refuse cette demande.',
  unknown: 'Le serveur de mail a répondu par une erreur.'
}

// Erreurs qui se règlent dans Paramètres > Mail (identifiants de l'application).
export function isMailClientError(kind: MailErrorKind): boolean {
  return (
    kind === 'noClient' ||
    kind === 'invalidClient' ||
    kind === 'noOutlookClient' ||
    kind === 'invalidOutlookClient'
  )
}

// Une action d'Alexandre (ouvrir, envoyer, ranger) n'est jamais refaite plus
// tard : son message le dit autrement que celui de la liste.
const MAIL_ACTION_ERROR_MESSAGES: Partial<Readonly<Record<MailErrorKind, string>>> = {
  rateLimited: 'Le serveur de mail ralentit Plume Mail : réessayez dans 30 s.',
  unavailable: 'Le serveur de mail ne répond pas pour le moment : réessayez dans un instant.',
  unknown: 'Le serveur de mail a répondu par une erreur. Réessayez dans un instant.'
}

export function mailActionErrorMessage(kind: MailErrorKind): string {
  return MAIL_ACTION_ERROR_MESSAGES[kind] ?? MAIL_ERROR_MESSAGES[kind]
}

// Connexion d'un compte en cours, dans un onglet de Plume (ou dans le
// navigateur du système, en repli) ; error : la dernière a échoué ;
// service : celui de la connexion en cours (ou de la dernière).
export interface MailConnection {
  isPending: boolean
  error: MailErrorKind | null
  service: MailService
}

// État complet de Plume Mail, pour sa page.
// remoteImages : quand afficher les images distantes (PLU-66) ;
// imageSenders : adresses des expéditeurs dont elles s'affichent toujours.
// grouping : lignes de la liste par sujet ou par personne (PLU-64).
export interface MailState extends MailAccountsState {
  connection: MailConnection
  remoteImages: MailRemoteImages
  imageSenders: string[]
  grouping: MailGrouping
}

// Boîtes proposées pour chaque compte (ou toutes réunies).
export type MailFolder = 'inbox' | 'unread' | 'sent' | 'all' | 'trash'

export const MAIL_FOLDERS: readonly MailFolder[] = ['inbox', 'unread', 'sent', 'all', 'trash']

export const MAIL_FOLDER_LABELS: Readonly<Record<MailFolder, string>> = {
  inbox: 'Boîte de réception',
  unread: 'Non lus',
  sent: 'Envoyés',
  all: 'Tous les messages',
  trash: 'Corbeille'
}

export function isMailFolder(value: unknown): value is MailFolder {
  return typeof value === 'string' && (MAIL_FOLDERS as readonly string[]).includes(value)
}

// Recherche avec la syntaxe de Gmail (from:, has:attachment…).
export const MAX_MAIL_SEARCH_LENGTH = 512

// Liste demandée par la page : un compte (null : toutes les boîtes), une
// boîte et une recherche.
export interface MailListQuery {
  accountId: MailAccountId | null
  folder: MailFolder
  search: string
}

export function isMailListQuery(value: unknown): value is MailListQuery {
  if (typeof value !== 'object' || value === null) return false
  const { accountId, folder, search } = value as Record<string, unknown>
  return (
    (accountId === null || isMailAccountId(accountId)) &&
    isMailFolder(folder) &&
    typeof search === 'string' &&
    search.length <= MAX_MAIL_SEARCH_LENGTH
  )
}

// Une ligne de la liste : une conversation (PLU-59). Elle réunit un ou
// plusieurs fils Gmail du même compte : une réponse écrite comme un nouveau
// mail (« Re: » sans les en-têtes de réponse) forme chez Gmail un fil à part,
// que Plume range avec les autres (groupThreads, src/shared/mail-list.ts).
// Rien n'est changé chez Gmail.
//
// Un transfert à d'autres personnes (PLU-67) est un morceau à part de son
// fil Gmail, avec les réponses qu'il reçoit (splitThread,
// src/shared/mail-forward.ts) ; son identifiant est « <fil>-<message> ».
// Dans id et threadIds, un identifiant désigne donc un fil Gmail (sans ses
// transferts découpés) ou un tel morceau.
export interface MailThread {
  accountId: MailAccountId
  // Le fil Gmail au premier message le plus ancien : il ne change pas quand
  // une réponse arrive dans un nouveau fil.
  id: string
  // Tous les fils Gmail de la conversation, du plus récent au plus ancien.
  threadIds: string[]
  subject: string
  snippet: string
  // Expéditeurs des messages, du premier au dernier, sans doublon (« moi »
  // pour le compte lui-même), et destinataires du dernier message.
  senders: string[]
  recipients: string[]
  // Dates du dernier et du premier message (millisecondes depuis 1970).
  date: number
  firstDate: number
  messageCount: number
  // Vrai : le dernier message vient du compte lui-même (« Vous : » dans la liste).
  lastIsOwn: boolean
  unread: boolean
  // Suivi (étoile de Gmail), dans la boîte de réception, dans la corbeille.
  starred: boolean
  inInbox: boolean
  inTrash: boolean
  // Adresses complètes (« Jean <jean@x.fr> ») des expéditeurs et des
  // destinataires du dernier message : les suggestions d'adresses en viennent.
  addresses: string[]
  // Adresses e-mail (en minuscules) de tous les expéditeurs et destinataires
  // (À, Cc), sans le compte lui-même : deux fils se regroupent s'ils en partagent une.
  correspondents: string[]
  // Vrai : un message porte l'en-tête List-Unsubscribe (lettre d'information,
  // jamais regroupée).
  isNewsletter: boolean
  // En-têtes de réponse (PLU-65), en minuscules et sans « < > » : les
  // Message-ID de ses messages, et ceux que son premier message cite
  // (In-Reply-To, References). Une réponse qui change d'objet reste ainsi
  // dans la conversation du message auquel elle répond.
  messageIds: string[]
  citedIds: string[]
  // Adresse e-mail (en minuscules) de l'expéditeur de son premier message :
  // celui qui transfère, pour un transfert.
  firstSender: string
  // Vrai : son premier message est un transfert (PLU-67) ; forwardTo : les
  // destinataires (À, Cc, adresses complètes) de ce premier message.
  isForward: boolean
  forwardTo: string[]
}

// Liste affichée : les fils de tous les comptes demandés, du plus récent au
// plus ancien. hasMore : d'autres fils restent à charger (défilement).
// errors : comptes dont la liste n'a pas pu être lue.
export interface MailList {
  threads: MailThread[]
  hasMore: boolean
  errors: { accountId: MailAccountId; error: MailErrorKind }[]
}

// Fil Gmail désigné par son compte et son identifiant chez Google.
export interface MailThreadRef {
  accountId: MailAccountId
  threadId: string
}

// Identifiant Gmail d'un fil ou d'un message (lettres et chiffres).
// Identifiant d'un fil ou d'un message : hexadécimal chez Gmail, base64 chez
// Microsoft Graph, dont les « - » deviennent des « . » (src/main/mail/outlook-format.ts).
const MAIL_ID_PATTERN = /^[A-Za-z0-9_.=+/]{1,256}$/
// Fil de la liste : un fil Gmail ou une conversation Outlook, ou un transfert
// découpé dans un fil (« <fil>-<message> », PLU-67).
const PIECE_ID_PATTERN = /^[A-Za-z0-9_.=+/]{1,256}(?:-[A-Za-z0-9_.=+/]{1,256})?$/

export function isMailThreadRef(value: unknown): value is MailThreadRef {
  if (typeof value !== 'object' || value === null) return false
  const { accountId, threadId } = value as Record<string, unknown>
  return (
    isMailAccountId(accountId) && typeof threadId === 'string' && PIECE_ID_PATTERN.test(threadId)
  )
}

// Conversation à ouvrir : son compte et ses fils Gmail (du plus récent au
// plus ancien). byPeople : une ligne « Par personne » (PLU-64), dont seuls les
// fils les plus récents sont lus d'abord. keepOlder : relecture de la
// conversation déjà ouverte (nouveau message) ; les messages plus anciens
// déjà chargés restent.
export interface MailConversationRef {
  accountId: MailAccountId
  threadIds: string[]
  byPeople: boolean
  keepOlder: boolean
}

export function isMailConversationRef(value: unknown): value is MailConversationRef {
  if (typeof value !== 'object' || value === null) return false
  const { accountId, threadIds, byPeople, keepOlder } = value as Record<string, unknown>
  return (
    isMailAccountId(accountId) &&
    typeof byPeople === 'boolean' &&
    typeof keepOlder === 'boolean' &&
    Array.isArray(threadIds) &&
    threadIds.length > 0 &&
    threadIds.length <= MAX_CONVERSATION_THREADS &&
    threadIds.every((id) => typeof id === 'string' && PIECE_ID_PATTERN.test(id))
  )
}

// Pièce d'un message autre que son texte : une pièce jointe, ou une image
// intégrée au HTML (désignée dans le message par cid:<contentId>).
export interface MailPart {
  // Numéro de la partie dans le message (« 1 », « 0.2 ») : c'est par lui
  // que la page demande la pièce au main.
  partId: string
  filename: string
  mimeType: string
  // Taille en octets.
  size: number
  // Content-ID de la partie, sans « < > » ; null s'il n'y en a pas.
  contentId: string | null
  // Vrai : image intégrée au HTML (cid:), pas une pièce jointe.
  isInline: boolean
}

// Un message d'un fil, tel que la page le reçoit. text : la partie
// text/plain ; html : la partie text/html (vide s'il n'y en a pas). Le HTML
// n'est jamais inséré tel quel dans la page : il passe par
// src/renderer/mail-content.ts (bulle) ou s'affiche dans une iframe isolée.
export interface MailMessage {
  id: string
  // Fil Gmail du message : une réponse y part.
  threadId: string
  from: string
  to: string
  cc: string
  // En-tête Reply-To (vide s'il n'y en a pas) : « Répondre » y écrit.
  replyTo: string
  date: number
  subject: string
  // Vrai : envoyé par le compte lui-même (bulle à droite).
  isOwn: boolean
  text: string
  html: string
  parts: MailPart[]
  // Vrai : le message porte l'en-tête List-Unsubscribe (lettre d'information).
  isNewsletter: boolean
  // Vrai : le message répond à un message plus ancien de la conversation
  // (ses en-têtes In-Reply-To ou References en citent un). S'il change
  // d'objet, la conversation l'annonce : « Jean a changé l'objet » (PLU-65).
  isReply: boolean
  // Vrai : Google n'a pas pu confirmer que le message vient du domaine de
  // son expéditeur (en-tête Authentication-Results, PLU-66). Toujours faux
  // pour un message du compte lui-même.
  isUnverified: boolean
}

// Transfert d'un message de la conversation, devenu sa propre conversation
// (PLU-67) : la ligne « Vous avez transféré ce message à Paul → » sous ce
// message. messageId : le message transféré ; isOwn : transféré par le
// compte, sinon by (nom de qui l'a transféré) ; to : noms des destinataires ;
// target : la conversation du transfert, ouverte d'un clic.
export interface MailForwardLine {
  messageId: string
  isOwn: boolean
  by: string
  to: string[]
  date: number
  target: MailThread
}

// Carte « Mail d'origine », en haut de la conversation d'un transfert
// (PLU-67) : l'expéditeur d'origine (« Jean <jean@x.fr> »), l'objet, la date
// (0 : inconnue) et le début du texte. forwardId : le transfert, dont la
// bulle ne répète pas le bloc « Message transféré ». link : la conversation
// et le message d'origine ; null s'il n'est dans aucune boîte du compte.
export interface MailOriginCard {
  forwardId: string
  from: string
  subject: string
  date: number
  excerpt: string
  link: { thread: MailThread; messageId: string } | null
}

// Une conversation ouverte, avec tous les messages de ses fils, du plus
// ancien au plus récent, sans doublon.
export interface MailConversation {
  accountId: MailAccountId
  // Ses fils Gmail, du plus récent au plus ancien ; parfois plus que ceux de
  // la ligne (un fil plus ancien, pas encore chargé dans la liste).
  threadIds: string[]
  subject: string
  messages: MailMessage[]
  // « Par personne » : d'autres messages, plus anciens, restent à charger
  // (« Messages plus anciens », en haut de la conversation).
  hasOlder: boolean
  // Transferts de ses messages devenus d'autres conversations, et carte du
  // mail d'origine si elle commence par un transfert (PLU-67).
  forwards: MailForwardLine[]
  origin: MailOriginCard | null
}

// Pièce d'un message à demander au main (image intégrée, miniature, téléchargement).
export interface MailPartRef {
  accountId: MailAccountId
  messageId: string
  partId: string
}

export function isMailPartRef(value: unknown): value is MailPartRef {
  if (typeof value !== 'object' || value === null) return false
  const { accountId, messageId, partId } = value as Record<string, unknown>
  return (
    isMailAccountId(accountId) &&
    typeof messageId === 'string' &&
    MAIL_ID_PATTERN.test(messageId) &&
    typeof partId === 'string' &&
    /^[0-9][0-9.]{0,31}$/.test(partId)
  )
}

// Résultat d'une lecture : la donnée, ou l'erreur rencontrée.
export type MailResult<T> = { ok: true; value: T } | { ok: false; error: MailErrorKind }

// ----- Ranger ses mails -----

// Ce qu'on fait d'un fil : archiver (retire INBOX) ou le remettre dans la
// boîte de réception, le mettre à la corbeille ou l'en sortir, le marquer
// comme lu ou non lu, le suivre (étoile) ou non.
export type MailThreadAction =
  'archive' | 'unarchive' | 'trash' | 'untrash' | 'read' | 'unread' | 'star' | 'unstar'

const MAIL_THREAD_ACTIONS: readonly MailThreadAction[] = [
  'archive',
  'unarchive',
  'trash',
  'untrash',
  'read',
  'unread',
  'star',
  'unstar'
]

// Action qui annule une autre (« Annuler » de la notification).
export const MAIL_THREAD_UNDO: Readonly<Record<MailThreadAction, MailThreadAction>> = {
  archive: 'unarchive',
  unarchive: 'archive',
  trash: 'untrash',
  untrash: 'trash',
  read: 'unread',
  unread: 'read',
  star: 'unstar',
  unstar: 'star'
}

// Fils choisis d'un coup (Ctrl+clic, Maj+clic) : au plus autant.
export const MAX_MAIL_SELECTION = 200

// Fils Gmail visés : tous ceux des conversations choisies.
export interface MailThreadActionRequest {
  action: MailThreadAction
  threads: MailThreadRef[]
}

export function isMailThreadActionRequest(value: unknown): value is MailThreadActionRequest {
  if (typeof value !== 'object' || value === null) return false
  const { action, threads } = value as Record<string, unknown>
  return (
    typeof action === 'string' &&
    (MAIL_THREAD_ACTIONS as readonly string[]).includes(action) &&
    Array.isArray(threads) &&
    threads.length > 0 &&
    threads.length <= MAX_MAIL_SELECTION * MAX_CONVERSATION_THREADS &&
    threads.every(isMailThreadRef)
  )
}

// Ce qu'on fait d'un seul message (en-tête du vrai mail) : le mettre à la
// corbeille ou l'en sortir, le marquer comme non lu.
export type MailMessageAction = 'trash' | 'untrash' | 'unread'

export interface MailMessageRef {
  accountId: MailAccountId
  messageId: string
}

export function isMailMessageRef(value: unknown): value is MailMessageRef {
  if (typeof value !== 'object' || value === null) return false
  const { accountId, messageId } = value as Record<string, unknown>
  return (
    isMailAccountId(accountId) && typeof messageId === 'string' && MAIL_ID_PATTERN.test(messageId)
  )
}

export interface MailMessageActionRequest {
  action: MailMessageAction
  message: MailMessageRef
}

export function isMailMessageActionRequest(value: unknown): value is MailMessageActionRequest {
  if (typeof value !== 'object' || value === null) return false
  const { action, message } = value as Record<string, unknown>
  return (
    (action === 'trash' || action === 'untrash' || action === 'unread') && isMailMessageRef(message)
  )
}

// ----- Écrire et envoyer -----

// Le message part au bout de ce délai ; d'ici là, « Annuler » le retient.
export const MAIL_UNDO_DELAY_MS = 5000
// Limite de Gmail pour un message, pièces jointes comprises.
export const MAX_MAIL_ATTACHMENTS_BYTES = 25 * 1024 * 1024
// Longueurs maximales des champs d'un message écrit dans Plume Mail.
export const MAX_MAIL_RECIPIENTS_LENGTH = 4000
export const MAX_MAIL_SUBJECT_LENGTH = 998
export const MAX_MAIL_BODY_LENGTH = 2 * 1024 * 1024
export const MAX_MAIL_ATTACHMENTS = 50
const MAX_ATTACHMENT_NAME_LENGTH = 255

// Pièce jointe ajoutée par l'utilisateur (bouton ou glisser-déposer).
export interface MailAttachmentInput {
  name: string
  mimeType: string
  data: Uint8Array
}

// Réponse ou transfert d'un message du fil ouvert : le main y retrouve le
// message (en-têtes Message-ID et References, texte à citer, pièces jointes
// à transférer). forwardParts : pièces du message transférées avec lui.
export interface MailReplyContext {
  kind: 'reply' | 'forward'
  threadId: string
  messageId: string
  forwardParts: string[]
}

// Message écrit dans Plume Mail, tel que la page le confie au main.
// to, cc, bcc : adresses séparées par des virgules (« Jean <jean@x.fr>, b@y.fr »).
// html : le texte mis en forme (gras, italique, liens, listes) ; text : le
// même en texte brut. L'historique cité (réponse) et le message transféré
// sont ajoutés par le main.
export interface MailOutgoing {
  // Identifiant de l'envoi, tiré par la page : « Annuler » le désigne.
  sendId: string
  accountId: MailAccountId
  to: string
  cc: string
  bcc: string
  subject: string
  text: string
  html: string
  attachments: MailAttachmentInput[]
  context: MailReplyContext | null
  // Brouillon enregistré chez Gmail pour ce message (null : aucun).
  draftId: string | null
}

// Identifiant d'un brouillon chez Gmail (« r-123… ») ou Outlook (base64).
const DRAFT_ID_PATTERN = /^[A-Za-z0-9_.=+/-]{1,256}$/

export function isMailDraftId(value: unknown): value is string {
  return typeof value === 'string' && DRAFT_ID_PATTERN.test(value)
}

export interface MailDraftRef {
  accountId: MailAccountId
  draftId: string
}

export function isMailDraftRef(value: unknown): value is MailDraftRef {
  if (typeof value !== 'object' || value === null) return false
  const { accountId, draftId } = value as Record<string, unknown>
  return isMailAccountId(accountId) && isMailDraftId(draftId)
}

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max

function isAttachmentInput(value: unknown): value is MailAttachmentInput {
  if (typeof value !== 'object' || value === null) return false
  const { name, mimeType, data } = value as Record<string, unknown>
  return (
    isText(name, MAX_ATTACHMENT_NAME_LENGTH) &&
    name.trim() !== '' &&
    typeof mimeType === 'string' &&
    /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mimeType) &&
    data instanceof Uint8Array
  )
}

function isReplyContext(value: unknown): value is MailReplyContext {
  if (typeof value !== 'object' || value === null) return false
  const { kind, threadId, messageId, forwardParts } = value as Record<string, unknown>
  return (
    (kind === 'reply' || kind === 'forward') &&
    typeof threadId === 'string' &&
    MAIL_ID_PATTERN.test(threadId) &&
    typeof messageId === 'string' &&
    MAIL_ID_PATTERN.test(messageId) &&
    Array.isArray(forwardParts) &&
    forwardParts.length <= MAX_MAIL_ATTACHMENTS &&
    forwardParts.every((part) => typeof part === 'string' && /^[0-9][0-9.]{0,31}$/.test(part))
  )
}

// Vérifie un message venu de la page : champs, tailles (25 Mo de pièces
// jointes au plus, comme Gmail).
export function isMailOutgoing(value: unknown): value is MailOutgoing {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Record<string, unknown>
  const { attachments } = item
  return (
    typeof item['sendId'] === 'string' &&
    /^[a-z0-9]{8,32}$/.test(item['sendId']) &&
    isMailAccountId(item['accountId']) &&
    isText(item['to'], MAX_MAIL_RECIPIENTS_LENGTH) &&
    isText(item['cc'], MAX_MAIL_RECIPIENTS_LENGTH) &&
    isText(item['bcc'], MAX_MAIL_RECIPIENTS_LENGTH) &&
    isText(item['subject'], MAX_MAIL_SUBJECT_LENGTH) &&
    isText(item['text'], MAX_MAIL_BODY_LENGTH) &&
    isText(item['html'], MAX_MAIL_BODY_LENGTH) &&
    Array.isArray(attachments) &&
    attachments.length <= MAX_MAIL_ATTACHMENTS &&
    attachments.every(isAttachmentInput) &&
    attachments.reduce((sum: number, { data }: MailAttachmentInput) => sum + data.byteLength, 0) <=
      MAX_MAIL_ATTACHMENTS_BYTES &&
    (item['context'] === null || isReplyContext(item['context'])) &&
    (item['draftId'] === null || isMailDraftId(item['draftId']))
  )
}

// Issue d'un envoi : parti, retenu par « Annuler », ou refusé (adresse
// invalide : invalidRecipients ; trop lourd : tooLarge ; sinon l'erreur du
// service, avec la raison donnée par le serveur SMTP s'il y en a une).
export type MailSendResult =
  | { status: 'sent' }
  | { status: 'cancelled' }
  | {
      status: 'failed'
      error: MailErrorKind | 'invalidRecipients' | 'tooLarge'
      reason?: string
    }

export const MAIL_SEND_ERROR_MESSAGES = {
  invalidRecipients: 'Une adresse est invalide : vérifiez les destinataires.',
  tooLarge:
    'Le message est trop lourd : 25 Mo au plus avec Gmail, 3 Mo avec Outlook, ou la limite de votre serveur.'
} as const

// Nouveau message prérempli (lien mailto:).
export interface MailComposePrefill {
  to: string
  cc: string
  bcc: string
  subject: string
  body: string
}

// Ce que la palette demande à la page de Plume Mail affichée : agir sur le
// fil choisi (comme les touches E, #, Maj+U, S, R, A, F), déplier ou replier
// la colonne des comptes et des boîtes (Ctrl+Maj+B), ou écrire un nouveau
// message (C, lien mailto:).
export type MailPageCommand =
  | 'archive'
  | 'trash'
  | 'restore'
  | 'toggleRead'
  | 'toggleStar'
  | 'reply'
  | 'replyAll'
  | 'forward'
  | 'toggleNav'

// back : Alt+← (Cmd+[ sous macOS) dans la page, après avoir suivi un lien
// entre un transfert et son original (PLU-67) : la conversation précédente.
// openThread : un clic sur la notification d'un nouveau mail (PLU-68) ouvre
// sa conversation (threadId : le fil Gmail).
export type MailPageAction =
  | { type: MailPageCommand }
  | { type: 'compose'; prefill: MailComposePrefill | null }
  | { type: 'back' }
  | { type: 'openThread'; accountId: MailAccountId; threadId: string }

// Couleur proposée pour un nouveau compte : la première que les autres
// comptes n'ont pas encore, en commençant par le bleu.
export function nextAccountColor(used: readonly SpaceColorId[]): SpaceColorId {
  const order: readonly SpaceColorId[] = ['blue', 'green', 'violet', 'rose', 'amber', 'gray']
  return order.find((color) => !used.includes(color)) ?? 'blue'
}

export function isMailAccountColor(value: unknown): value is SpaceColorId {
  return isSpaceColorId(value)
}

// Page de Plume Mail, exposée par son preload (src/preload/mail.ts) sous
// window.plumeMail. C'est tout ce que la page peut demander au main.
export interface MailApi {
  getState: () => Promise<MailState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: MailState) => void) => () => void
  // Première page des fils pour cette demande.
  list: (query: MailListQuery) => Promise<MailList>
  // Fils suivants de la dernière demande (défilement).
  more: () => Promise<MailList>
  // Changements depuis le dernier chargement (history.list de Gmail) : la
  // liste à jour, ou null si rien n'a changé.
  refresh: () => Promise<MailList | null>
  // Tous les messages d'une conversation ; l'ouvrir la marque comme lue.
  conversation: (ref: MailConversationRef) => Promise<MailResult<MailConversation>>
  // « Par personne » : la conversation ouverte avec ses messages plus anciens.
  olderMessages: () => Promise<MailResult<MailConversation>>
  // Vrai : un retour mène à la conversation précédente (lien suivi entre un
  // transfert et son original, PLU-67) ; Alt+← la rouvre alors (action back).
  setCanGoBack: (canGoBack: boolean) => void
  // La conversation ouverte s'est refermée : un nouveau mail de son fil fait
  // de nouveau jouer le son (PLU-68).
  conversationClosed: () => void
  // Regroupe la liste par sujet ou par personne (réglage mémorisé).
  setGrouping: (grouping: MailGrouping) => void
  // Image d'un message (intégrée, ou miniature d'une pièce jointe), en
  // adresse data: ; null si ce n'est pas une image ou si elle est trop lourde.
  image: (ref: MailPartRef) => Promise<string | null>
  // Télécharge une pièce jointe par le gestionnaire de téléchargements (Ctrl+J).
  download: (ref: MailPartRef) => void
  // Vrai si une archive zip jointe contient un fichier à risque (PLU-66).
  isRiskyArchive: (ref: MailPartRef) => Promise<boolean>
  // Vrai si le compte a déjà écrit à l'expéditeur de ce message (ses images
  // s'affichent alors, réglage « Correspondants »).
  isKnownSender: (ref: MailMessageRef) => Promise<boolean>
  // « Toujours afficher pour cet expéditeur » : celui de ce message.
  allowImageSender: (ref: MailMessageRef) => void
  // Un lien (du vrai mail ou d'une bulle) demande à s'ouvrir : la page
  // avertit s'il est trompeur, puis l'ouvre (openLink) ou non.
  onLinkRequest: (listener: (url: string) => void) => () => void
  openLink: (url: string) => void
  // Adresse du lien survolé, vide quand la souris le quitte (comme la barre
  // d'état d'un navigateur).
  onHoverLink: (listener: (url: string) => void) => () => void
  // Nombre de conversations non lues dans la boîte de réception, tous comptes
  // réunis (titre de l'onglet) ; null s'il n'a pas pu être lu.
  unreadCount: () => Promise<number | null>
  // Connecte un compte Gmail ou Outlook ; sans service, la palette propose
  // les deux (PLU-49).
  addAccount: (service?: MailService) => void
  reconnect: (id: MailAccountId) => void
  // Connexion en cours : ouvre la page de Google ou de Microsoft dans le
  // navigateur du système.
  openInBrowser: () => void
  // Ouvre Paramètres > Mail.
  openSettings: () => void
  // « Plume Mail : actualiser » : la page recharge sa liste.
  onRefreshRequest: (listener: () => void) => () => void
  // Changements trouvés par le main chez Gmail (PLU-68), même page cachée :
  // la nouvelle liste, ou null si seul le nombre de non lus est à relire.
  onListChange: (listener: (list: MailList | null) => void) => () => void
  // Commande de la palette (archiver, répondre, nouveau message…) ou lien mailto:.
  onAction: (listener: (action: MailPageAction) => void) => () => void
  // Archiver, supprimer, lu / non lu, suivre : des fils d'un coup.
  modifyThreads: (request: MailThreadActionRequest) => Promise<MailResult<null>>
  // Supprimer un message, ou le marquer comme non lu.
  modifyMessage: (request: MailMessageActionRequest) => Promise<MailResult<null>>
  // Envoie un message au bout de MAIL_UNDO_DELAY_MS, sauf « Annuler » entre-temps.
  send: (outgoing: MailOutgoing) => Promise<MailSendResult>
  // Retient un envoi ; faux s'il est trop tard.
  cancelSend: (sendId: string) => Promise<boolean>
  // Enregistre le brouillon chez Gmail (le crée, ou met à jour outgoing.draftId) ;
  // renvoie son identifiant.
  saveDraft: (outgoing: MailOutgoing) => Promise<MailResult<string>>
  deleteDraft: (ref: MailDraftRef) => void
}
