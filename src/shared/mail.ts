// Plume Mail : types et règles partagés entre le main (src/main/mail/), la
// page plume://mail (src/renderer/mail.ts, son preload src/preload/mail.ts)
// et les interfaces (paramètres, palette).
//
// La page ne reçoit que des données (comptes, fils, messages) : les jetons
// Google et les identifiants du client OAuth ne quittent jamais le main.

import { MAX_CONVERSATION_THREADS } from './mail-list'
import type { MailGrouping, MailRemoteImages } from './settings'
import {
  isMailAccountId,
  type MailAccount,
  type MailAccountId,
  type MailDiscovery,
  type MailImapConnectRequest,
  type MailOAuthService
} from './mail-accounts'
import {
  isMailCategory,
  MAIL_CATEGORIES,
  MAIL_CATEGORY_LABELS,
  type MailCategory
} from './mail-categories'
import type { MailProviderId } from './mail-providers'
import { APP_TITLES } from './apps'
import {
  isMailFolderId,
  isMailFolderName,
  isMailFolderRef,
  type MailAccountFolders,
  type MailFolderRef,
  type MailUserFolder
} from './mail-folders'
import { isSignatureInput } from './mail-signature'
import type { MailUnsubscribeOffer, MailUnsubscribeResult } from './mail-unsubscribe'

export const MAIL_TITLE = APP_TITLES.mail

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

// Adresses qu'un onglet peut afficher : src/shared/tab-url.ts
export * from './tab-url'
// Comptes, services et réglages des serveurs IMAP : src/shared/mail-accounts.ts
// (sans dépendance, pour les tests), repris ici.
export * from './mail-accounts'
// Signature d'un compte (PLU-78) : src/shared/mail-signature.ts
export * from './mail-signature'
// Se désabonner d'une lettre d'information (PLU-79) : src/shared/mail-unsubscribe.ts
export * from './mail-unsubscribe'
// Principale, Promotions, Réseaux sociaux, Notifications (PLU-136) :
// src/shared/mail-categories.ts
export * from './mail-categories'
// Dossiers et libellés de chaque compte (PLU-89) : src/shared/mail-folders.ts
export * from './mail-folders'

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
  // Dossiers (PLU-89) : un dossier porte déjà ce nom ; le nom contient le
  // séparateur des sous-dossiers du compte ; le dossier IMAP contient encore
  // des mails (Plume ne le supprime pas avec eux).
  | 'folderExists'
  | 'folderName'
  | 'folderNotEmpty'
  | 'unknown'

export const MAIL_ERROR_MESSAGES: Readonly<Record<MailErrorKind, string>> = {
  offline:
    'Pas de réseau : voici ce que Plume garde sur ce PC, peut-être pas à jour. ' +
    'Plume Mail vérifie dès qu’il revient.',
  reconnect: 'La connexion de ce compte a expiré ou a été retirée : reconnecte-le.',
  adminPolicy:
    'L’administrateur du domaine bloque Plume Mail. Il doit autoriser l’ID client de ' +
    'l’application (console d’administration > Sécurité > Contrôle des accès aux API).',
  accessDenied:
    'Connexion refusée. Pour un compte professionnel, l’administrateur du domaine doit ' +
    'autoriser l’ID client de l’application (console d’administration > Sécurité > ' +
    'Contrôle des accès aux API).',
  adminConsent:
    'Connexion refusée. Pour un compte professionnel ou scolaire, l’administrateur de ton ' +
    'organisation doit d’abord approuver Plume Mail (Microsoft Entra > Applications ' +
    'd’entreprise > Consentement administrateur) : transmets-lui l’ID d’application.',
  noClient: 'Il manque l’ID client et le code secret : renseigne-les dans Paramètres > Mail.',
  invalidClient:
    'Google ne reconnaît pas l’ID client ou le code secret : vérifie-les dans Paramètres > Mail.',
  noOutlookClient:
    'Il manque l’ID d’application de Microsoft : renseigne-le dans Paramètres > Mail.',
  invalidOutlookClient:
    'Microsoft ne reconnaît pas l’ID d’application : vérifie-le dans Paramètres > Mail, ainsi ' +
    'que l’application dans Microsoft Entra (« Application de bureau », redirection ' +
    'http://localhost, flux de clients publics autorisés).',
  encryption:
    'Le chiffrement du système est indisponible : Plume préfère ne pas garder la connexion en clair.',
  badCredentials: 'L’adresse ou le mot de passe ne correspond pas : vérifie-les, puis réessaie.',
  appPassword:
    'Ce service refuse ton mot de passe habituel : il lui faut un mot de passe pour les apps.',
  serverNotFound:
    'Plume ne trouve pas le serveur de cette messagerie : vérifie son nom dans les Paramètres avancés.',
  insecureServer: 'Ce serveur n’est pas sécurisé : Plume ne s’y connecte pas.',
  badCertificate:
    'Le certificat de sécurité de ce serveur n’est pas valide : Plume ne s’y connecte pas.',
  oauthOnly:
    'Ce serveur n’accepte pas de connexion par mot de passe : Plume ne peut pas s’y connecter.',
  mailboxFull: 'Ta boîte mail est pleine : fais un peu de place pour continuer.',
  sendRefused: 'Le serveur d’envoi refuse ce message.',
  // La liste est relue 30 s après (src/main/mail/index.ts, MAIL_RATE_LIMIT_RETRY_MS).
  rateLimited: 'Le serveur de mail demande une pause : nouvel essai dans 30 s.',
  unavailable: 'Le serveur de mail ne répond pas pour l’instant.',
  refused: 'Le serveur de mail refuse cette demande.',
  folderExists: 'Un dossier porte déjà ce nom à cet endroit.',
  folderName: 'Ce nom contient un caractère que ce compte réserve aux sous-dossiers.',
  folderNotEmpty:
    'Ce dossier contient encore des mails ou des sous-dossiers : vide-le d’abord, puis supprime-le.',
  unknown: 'Le serveur de mail a répondu de travers. Le détail est dans le journal de Plume Mail.'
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
  rateLimited: 'Le serveur de mail demande une pause : réessaie dans 30 s.',
  unavailable: 'Le serveur de mail ne répond pas : réessaie dans un instant.',
  unknown: 'Le serveur de mail a répondu de travers : réessaie dans un instant.'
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
  service: MailOAuthService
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

// Boîtes proposées pour chaque compte (ou toutes réunies) : les quatre qui se
// partagent la boîte de réception (PLU-136), puis les autres.
export type MailFolder = MailCategory | 'sent' | 'all' | 'trash'

export const MAIL_FOLDERS: readonly MailFolder[] = [...MAIL_CATEGORIES, 'sent', 'all', 'trash']

export const MAIL_FOLDER_LABELS: Readonly<Record<MailFolder, string>> = {
  ...MAIL_CATEGORY_LABELS,
  sent: 'Envoyés',
  all: 'Tous les messages',
  trash: 'Corbeille'
}

export function isMailFolder(value: unknown): value is MailFolder {
  return typeof value === 'string' && (MAIL_FOLDERS as readonly string[]).includes(value)
}

// Boîte affichée (PLU-89) : une boîte fixe, ou un dossier d'un compte.
export type MailBox = MailFolder | MailFolderRef

export function sameBox(a: MailBox, b: MailBox): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b
  return a.accountId === b.accountId && a.id === b.id
}

// Recherche avec la syntaxe de Gmail (from:, has:attachment…).
export const MAX_MAIL_SEARCH_LENGTH = 512

// Liste demandée par la page : un compte (null : toutes les boîtes), une
// boîte et une recherche. Un dossier (PLU-89) n'est demandé qu'à son compte,
// même dans « Toutes les boîtes ». unreadOnly : seulement les non lus de cette
// boîte (pastille « Non lus »). Une recherche depuis l'une des quatre boîtes de
// la boîte de réception (PLU-136) porte sur les quatre.
export interface MailListQuery {
  accountId: MailAccountId | null
  folder: MailBox
  unreadOnly: boolean
  search: string
}

export function isMailListQuery(value: unknown): value is MailListQuery {
  if (typeof value !== 'object' || value === null) return false
  const { accountId, folder, unreadOnly, search } = value as Record<string, unknown>
  return (
    (accountId === null || isMailAccountId(accountId)) &&
    (isMailFolder(folder) ||
      (isMailFolderRef(folder) && (accountId === null || folder.accountId === accountId))) &&
    typeof unreadOnly === 'boolean' &&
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
  // Vrai : le dernier message vient du compte lui-même (« Toi : » dans la liste).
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
  // Dossiers du compte où sont ses messages (PLU-89) : libellés de
  // l'utilisateur chez Gmail, dossier IMAP ou Outlook (leurs identifiants).
  folders: string[]
  // Sa boîte parmi les quatre de la boîte de réception (PLU-136) : celle de
  // son dernier message reçu. categorySender : l'adresse (en minuscules) de
  // l'expéditeur de ce message ; categoryDate : sa date (0 : aucun message reçu).
  category: MailCategory
  categorySender: string
  categoryDate: number
}

// Conversations non lues de chacune des quatre boîtes d'un compte (PLU-136).
export interface MailUnreadCounts {
  accountId: MailAccountId
  counts: Record<MailCategory, number>
}

// Liste affichée : les fils de tous les comptes demandés, du plus récent au
// plus ancien. hasMore : d'autres fils restent à charger (défilement).
// errors : comptes dont la liste n'a pas pu être lue.
//
// Une liste peut arriver avant la réponse des services (PLU-140) : reading vaut
// « refresh » si elle vient du cache et qu'on la vérifie, « fill » si elle se
// remplit encore, null une fois tout lu. listing désigne la demande de la page à
// laquelle elle répond, et version augmente à chaque envoi : la page garde la
// plus récente, dans quelque ordre qu'elles arrivent.
export interface MailList {
  listing: number
  version: number
  reading: 'refresh' | 'fill' | null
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
  // Désabonnement possible depuis Plume Mail (PLU-79), calculé par le main
  // (src/main/mail/index.ts) ; null : pas de lettre, ou expéditeur douteux.
  unsubscribe: MailUnsubscribeOffer | null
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
// (PLU-67) : la ligne « Tu as transféré ce message à Paul → » sous ce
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

// ----- Classer dans un dossier (PLU-89) -----

// Classer des fils d'un même compte : chez Gmail, ajouter et retirer des
// libellés (add, remove ; INBOX parmi eux : archiver ou désarchiver) ;
// ailleurs, les déplacer (move : un dossier, ou 'inbox' et 'archive' pour les
// remettre où ils étaient, « Annuler »). Pour tous : les mettre dans l'une des
// quatre boîtes de la boîte de réception (category, PLU-136) ; undo : c'est
// l'annulation d'un tel classement (IMAP et Outlook : le choix retenu avant pour
// l'expéditeur est remis).
export type MailFileRequest =
  | { accountId: MailAccountId; threadIds: string[]; add: string[]; remove: string[] }
  | { accountId: MailAccountId; threadIds: string[]; move: string }
  | { accountId: MailAccountId; threadIds: string[]; category: MailCategory; undo: boolean }

const isFolderIds = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 100 && value.every(isMailFolderId)

export function isMailFileRequest(value: unknown): value is MailFileRequest {
  if (typeof value !== 'object' || value === null) return false
  const request = value as Record<string, unknown>
  const { accountId, threadIds } = request
  const isTarget =
    'move' in request
      ? isMailFolderId(request['move'])
      : 'category' in request
        ? isMailCategory(request['category']) && typeof request['undo'] === 'boolean'
        : isFolderIds(request['add']) &&
          isFolderIds(request['remove']) &&
          request['add'].length + request['remove'].length > 0
  return (
    isMailAccountId(accountId) &&
    Array.isArray(threadIds) &&
    threadIds.length > 0 &&
    threadIds.length <= MAX_MAIL_SELECTION * MAX_CONVERSATION_THREADS &&
    threadIds.every((id) => typeof id === 'string' && PIECE_ID_PATTERN.test(id)) &&
    isTarget
  )
}

// Créer, renommer ou supprimer un dossier. Créer : sous parentId (null : à la
// racine) ; renommer : son nom seul, il reste à sa place.
export type MailFolderRequest =
  | { type: 'create'; accountId: MailAccountId; parentId: string | null; name: string }
  | { type: 'rename'; folder: MailFolderRef; name: string }
  | { type: 'delete'; folder: MailFolderRef }

export function isMailFolderRequest(value: unknown): value is MailFolderRequest {
  if (typeof value !== 'object' || value === null) return false
  const request = value as Record<string, unknown>
  switch (request['type']) {
    case 'create':
      return (
        isMailAccountId(request['accountId']) &&
        (request['parentId'] === null || isMailFolderId(request['parentId'])) &&
        isMailFolderName(request['name'])
      )
    case 'rename':
      return isMailFolderRef(request['folder']) && isMailFolderName(request['name'])
    case 'delete':
      return isMailFolderRef(request['folder'])
    default:
      return false
  }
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
  // Signature ajoutée sous le texte (PLU-78), en HTML : celle du compte, ou
  // modifiée pour ce mail ; null : retirée, ou le compte n'en a pas. Le main
  // la nettoie et la place avant l'historique cité.
  signature: string | null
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
    (item['draftId'] === null || isMailDraftId(item['draftId'])) &&
    (item['signature'] === null || isSignatureInput(item['signature']))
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
  invalidRecipients: 'Une adresse ne tient pas debout : vérifie les destinataires.',
  tooLarge:
    'Le message est trop lourd : 25 Mo au plus avec Gmail, 3 Mo avec Outlook, ou la limite de ton serveur.'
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
// fil choisi (comme les touches E, #, Maj+U, S, R, A, F), se désabonner de
// la lettre d'information ouverte (PLU-79), déplier ou replier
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
  | 'unsubscribe'
  | 'toggleNav'
  // « Classer dans… » (PLU-89) : le sélecteur de dossiers, comme V.
  | 'fileTo'

// back : Alt+← (Cmd+[ sous macOS) dans la page, après avoir suivi un lien
// entre un transfert et son original (PLU-67) : la conversation précédente.
// openThread : un clic sur la notification d'un nouveau mail (PLU-68) ouvre
// sa conversation (threadId : le fil Gmail).
export type MailPageAction =
  | { type: MailPageCommand }
  // Fenêtre « Ajouter un compte mail » (PLU-73) ; reconnectId : reconnecter
  // ce compte IMAP (mot de passe seul).
  | { type: 'addAccount'; reconnectId: MailAccountId | null }
  | { type: 'compose'; prefill: MailComposePrefill | null }
  | { type: 'back' }
  // Ouvre l'une des quatre boîtes de la boîte de réception (PLU-136, palette).
  | { type: 'openBox'; box: MailCategory }
  | { type: 'openThread'; accountId: MailAccountId; threadId: string }

// Nouvelle version de la conversation ouverte (threadIds : ses fils jusque-là) ; null :
// elle a été supprimée ailleurs (PLU-141).
export interface MailConversationChange {
  accountId: MailAccountId
  threadIds: string[]
  conversation: MailConversation | null
}

// Mails gardés sur le PC (PLU-141), tous comptes réunis : octets sur le disque, et
// nombre de conversations.
export interface MailCacheSize {
  bytes: number
  conversations: number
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
  // Conversations non lues de chacune des quatre boîtes, par compte (rail ;
  // Principale : aussi le titre de l'onglet) ; null si rien n'a pu être lu.
  unreadCounts: () => Promise<MailUnreadCounts[] | null>
  // Connecte un compte Gmail ou Outlook (boutons « Se connecter avec… »).
  addAccount: (service: MailOAuthService) => void
  // Comptes IMAP (PLU-73) : les réglages d'une adresse (recherchés par le
  // main), puis la connexion avec le mot de passe (vérifiée avant
  // d'enregistrer le compte).
  discover: (email: string) => Promise<MailDiscovery>
  connectImap: (request: MailImapConnectRequest) => Promise<MailResult<null>>
  // Ouvre dans un onglet la page d'un fournisseur de la table (mot de passe pour app…).
  openProviderPage: (id: MailProviderId) => void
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
  // La conversation ouverte, affichée depuis le PC, a changé chez le service (PLU-141).
  onConversationChange: (listener: (change: MailConversationChange) => void) => () => void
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
  // Se désabonne de la lettre d'information de ce message (PLU-79), après la
  // confirmation de la page ; le main choisit la méthode d'après ses en-têtes.
  unsubscribe: (ref: MailMessageRef) => Promise<MailUnsubscribeResult>
  // Dossiers de chaque compte (PLU-89), relus chez les services ; force :
  // sans attendre (sinon, une lecture récente sert encore).
  folders: (force: boolean) => Promise<MailAccountFolders[]>
  // Classe des fils dans des dossiers (libellés Gmail, ou déplacement).
  fileThreads: (request: MailFileRequest) => Promise<MailResult<null>>
  // Crée (renvoie le nouveau dossier), renomme ou supprime un dossier.
  changeFolder: (request: MailFolderRequest) => Promise<MailResult<MailUserFolder | null>>
}
