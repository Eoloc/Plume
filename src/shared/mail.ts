// Plume Mail : types et règles partagés entre le main (src/main/mail/), la
// page plume://mail (src/renderer/mail.ts, son preload src/preload/mail.ts)
// et les interfaces (paramètres, palette).
//
// La page ne reçoit que des données (comptes, fils, messages) : les jetons
// Google et les identifiants du client OAuth ne quittent jamais le main.

import { isWebUrl } from './address'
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

// Identifiants du client OAuth (Google Cloud, « Application de bureau »).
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
  // Vrai quand Google a refusé le jeton (expiré, révoqué) : le compte
  // affiche « Reconnecter ».
  needsReconnect: boolean
}

// Comptes et réglages de Plume Mail, pour les interfaces (paramètres,
// palette). hasClient : l'ID client et le code secret sont enregistrés.
// encryption : faux si le système ne peut pas chiffrer (rien n'est alors enregistré).
export interface MailAccountsState {
  hasClient: boolean
  encryption: boolean
  accounts: MailAccount[]
}

// Pourquoi une connexion ou une lecture a échoué :
// - offline : pas de réseau ;
// - reconnect : jeton expiré ou révoqué (invalid_grant) ;
// - adminPolicy : l'administrateur du domaine bloque l'application ;
// - accessDenied : connexion refusée (par l'utilisateur ou l'administrateur) ;
// - noClient : l'ID client et le code secret ne sont pas renseignés ;
// - invalidClient : Google ne reconnaît pas l'ID client ou le code secret ;
// - encryption : le système ne chiffre pas, aucun jeton n'est enregistré ;
// - unknown : autre erreur de Google.
export type MailErrorKind =
  | 'offline'
  | 'reconnect'
  | 'adminPolicy'
  | 'accessDenied'
  | 'noClient'
  | 'invalidClient'
  | 'encryption'
  | 'unknown'

export const MAIL_ERROR_MESSAGES: Readonly<Record<MailErrorKind, string>> = {
  offline: 'Hors ligne : Plume Mail se mettra à jour au retour du réseau.',
  reconnect: 'Google ne reconnaît plus la connexion de ce compte : reconnectez-le.',
  adminPolicy:
    "L'administrateur du domaine bloque Plume Mail. Il doit autoriser l'ID client de " +
    "l'application (console d'administration > Sécurité > Contrôle des accès aux API).",
  accessDenied:
    "Connexion refusée. Pour un compte professionnel, l'administrateur du domaine doit " +
    "autoriser l'ID client de l'application (console d'administration > Sécurité > " +
    'Contrôle des accès aux API).',
  noClient: "Renseignez d'abord l'ID client et le code secret dans Paramètres > Mail.",
  invalidClient:
    "Google ne reconnaît pas l'ID client ou le code secret : vérifiez-les dans Paramètres > Mail.",
  encryption:
    'Le chiffrement du système est indisponible : Plume ne peut pas enregistrer la connexion.',
  unknown: 'Google a répondu par une erreur. Réessayez dans un instant.'
}

// Connexion d'un compte en cours, dans un onglet de Plume (ou dans le
// navigateur du système, en repli) ; error : la dernière a échoué.
export interface MailConnection {
  isPending: boolean
  error: MailErrorKind | null
}

// État complet de Plume Mail, pour sa page.
// askRemoteImages : réglage « Images distantes : demander » (sinon, elles
// s'affichent comme dans Gmail).
export interface MailState extends MailAccountsState {
  connection: MailConnection
  askRemoteImages: boolean
}

// Boîtes proposées pour chaque compte (ou toutes réunies).
export type MailFolder = 'inbox' | 'unread' | 'sent' | 'all'

export const MAIL_FOLDERS: readonly MailFolder[] = ['inbox', 'unread', 'sent', 'all']

export const MAIL_FOLDER_LABELS: Readonly<Record<MailFolder, string>> = {
  inbox: 'Boîte de réception',
  unread: 'Non lus',
  sent: 'Envoyés',
  all: 'Tous les messages'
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

// Un fil de discussion dans la liste.
export interface MailThread {
  accountId: MailAccountId
  id: string
  subject: string
  snippet: string
  // Expéditeurs des messages, du premier au dernier, sans doublon (« moi »
  // pour le compte lui-même), et destinataires du dernier message.
  senders: string[]
  recipients: string[]
  // Date du dernier message (millisecondes depuis 1970).
  date: number
  messageCount: number
  unread: boolean
}

// Liste affichée : les fils de tous les comptes demandés, du plus récent au
// plus ancien. hasMore : d'autres fils restent à charger (défilement).
// errors : comptes dont la liste n'a pas pu être lue.
export interface MailList {
  threads: MailThread[]
  hasMore: boolean
  errors: { accountId: MailAccountId; error: MailErrorKind }[]
}

// Fil à lire, désigné par son compte et son identifiant chez Google.
export interface MailThreadRef {
  accountId: MailAccountId
  threadId: string
}

// Identifiant Gmail d'un fil ou d'un message (lettres et chiffres).
const GMAIL_ID_PATTERN = /^[A-Za-z0-9]{1,64}$/

export function isMailThreadRef(value: unknown): value is MailThreadRef {
  if (typeof value !== 'object' || value === null) return false
  const { accountId, threadId } = value as Record<string, unknown>
  return (
    isMailAccountId(accountId) && typeof threadId === 'string' && GMAIL_ID_PATTERN.test(threadId)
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
  from: string
  to: string
  cc: string
  date: number
  subject: string
  // Vrai : envoyé par le compte lui-même (bulle à droite).
  isOwn: boolean
  text: string
  html: string
  parts: MailPart[]
  // Vrai : le message porte l'en-tête List-Unsubscribe (lettre d'information).
  isNewsletter: boolean
}

// Un fil ouvert, avec tous ses messages, du plus ancien au plus récent.
export interface MailConversation {
  accountId: MailAccountId
  threadId: string
  subject: string
  messages: MailMessage[]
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
    GMAIL_ID_PATTERN.test(messageId) &&
    typeof partId === 'string' &&
    /^[0-9][0-9.]{0,31}$/.test(partId)
  )
}

// Résultat d'une lecture : la donnée, ou l'erreur rencontrée.
export type MailResult<T> = { ok: true; value: T } | { ok: false; error: MailErrorKind }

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
  // Tous les messages d'un fil ; l'ouvrir le marque comme lu.
  conversation: (ref: MailThreadRef) => Promise<MailResult<MailConversation>>
  // Image d'un message (intégrée, ou miniature d'une pièce jointe), en
  // adresse data: ; null si ce n'est pas une image ou si elle est trop lourde.
  image: (ref: MailPartRef) => Promise<string | null>
  // Télécharge une pièce jointe par le gestionnaire de téléchargements (Ctrl+J).
  download: (ref: MailPartRef) => void
  // Nombre de fils non lus dans la boîte de réception, tous comptes réunis
  // (titre de l'onglet) ; null s'il n'a pas pu être lu.
  unreadCount: () => Promise<number | null>
  // Connecte un compte Gmail (ou reconnecte celui-ci).
  addAccount: () => void
  reconnect: (id: MailAccountId) => void
  // Connexion en cours : ouvre la page de Google dans le navigateur du système.
  openInBrowser: () => void
  // Ouvre Paramètres > Mail.
  openSettings: () => void
  // « Plume Mail : actualiser » : la page recharge sa liste.
  onRefreshRequest: (listener: () => void) => () => void
}
