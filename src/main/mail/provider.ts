// Fournisseur de messagerie : ce que Plume Mail demande à un service (Gmail,
// src/main/mail/gmail.ts ; Outlook, src/main/mail/outlook.ts, PLU-49). Le
// reste de Plume Mail (comptes, liste, page) ne dépend que de cette interface,
// écrite dans la langue de Gmail (libellés, fils, historique) : Outlook s'y
// traduit lui-même.

import type {
  MailCategory,
  MailConversation,
  MailErrorKind,
  MailMessage,
  MailPart,
  MailThread
} from '../../shared/mail'
import type { AddedMessage, IncomingMessage } from '../../shared/mail-live'

// Échec d'un appel, avec sa raison (affichée par la page).
export class MailFailure extends Error {
  readonly kind: MailErrorKind
  // Raison donnée par le serveur, à montrer telle quelle (envoi refusé par un
  // serveur SMTP, PLU-73).
  reason = ''
  // Vrai : ce qu'on demandait a été supprimé chez le service (PLU-141).
  isGone = false

  constructor(kind: MailErrorKind, detail = '') {
    super(detail === '' ? kind : `${kind} : ${detail}`)
    this.kind = kind
  }
}

// Le fil n'existe plus chez le service.
export function goneFailure(threadId: string): MailFailure {
  const failure = new MailFailure('unknown', `supprimé : fil ${threadId}`)
  failure.isGone = true
  return failure
}

export const isGone = (error: unknown): boolean => error instanceof MailFailure && error.isGone

export function failureKind(error: unknown): MailErrorKind {
  return error instanceof MailFailure ? error.kind : 'unknown'
}

// Fils d'une page de la liste, et de quoi demander la suivante (null : c'était la dernière).
export interface ThreadPage {
  threads: MailThread[]
  nextPageToken: string | null
}

// Boîte demandée : libellés (INBOX, UNREAD, SENT ; aucun pour tous les
// messages) et recherche avec la syntaxe du service. category : l'une des quatre
// boîtes de la boîte de réception (PLU-136 ; null : toutes) ; le service peut en
// renvoyer un peu plus, la liste ne garde ensuite que les fils de cette boîte.
export interface ThreadQuery {
  labelIds: readonly string[]
  category: MailCategory | null
  search: string
  pageToken: string | null
  pageSize: number
}

// Lecture d'une liste qui peut durer (PLU-140) : signal l'abandonne (on a changé
// de boîte), onProgress reçoit les fils déjà trouvés pendant que les autres
// arrivent, à chaque fois tous ensemble. Un service qui répond d'un coup les ignore.
export interface ListOptions {
  signal?: AbortSignal
  onProgress?: (threads: MailThread[]) => void
}

// Pièce jointe d'un message, désignée par le service. partId : sa place dans le
// message, pour la retrouver si le service ne reconnaît plus attachmentId.
export interface AttachmentRef {
  messageId: string
  partId: string
  attachmentId: string
}

// Pièce d'un message ouvert, avec de quoi la lire chez le service : son
// contenu s'il est déjà arrivé avec le message (data, en base64url), sinon
// l'identifiant de la pièce jointe (attachmentId).
export interface PartSource {
  messageId: string
  part: MailPart
  attachmentId: string | null
  data: string | null
}

// En-têtes d'un message gardés par le main : de quoi y répondre dans le même
// fil et, pour une lettre d'information, s'en désabonner (PLU-79).
export interface ReplyHeaders {
  // Message-ID (« <…@mail.gmail.com> »), In-Reply-To et References du message.
  messageId: string
  inReplyTo: string
  references: string
  // List-Unsubscribe, List-Unsubscribe-Post et List-Id (vides s'ils manquent).
  listUnsubscribe: string
  listUnsubscribePost: string
  listId: string
  // Vrai : le message est dans les spams (libellé SPAM, courrier indésirable).
  isSpam: boolean
}

// Fil ouvert (un fil Gmail, ou un transfert découpé dans un fil, PLU-67) :
// ses messages pour la page, son résumé (comme dans la liste, pour le
// regrouper avec d'autres fils), s'il restait du non lu, la source de chaque
// pièce, que la page désigne par messageId et partId, et les en-têtes de
// réponse de chaque message (par son identifiant, autres morceaux compris).
// pieces : les résumés de tous les morceaux de son fil Gmail ; others : les
// messages des autres morceaux ; pieceOf : le morceau de chaque message.
export interface ThreadContent {
  conversation: MailConversation
  summary: MailThread
  unread: boolean
  sources: PartSource[]
  replyHeaders: Map<string, ReplyHeaders>
  pieces: MailThread[]
  others: MailMessage[]
  pieceOf: Map<string, string>
}

// Fil gardé sur le PC (PLU-141) ; isComplete : tous ses messages y sont.
export interface KeptContent {
  content: ThreadContent
  isComplete: boolean
}

// Message trouvé par une recherche (findMessages) : ses en-têtes, son
// extrait et le morceau de fil qui le contient.
export interface FoundMessage {
  id: string
  from: string
  subject: string
  date: number
  snippet: string
  thread: MailThread
}

// Changements depuis un point de l'historique du compte : changed vrai si
// quelque chose a bougé (nouveau message, lu, archivé…), avec les messages
// ajoutés (PLU-68) et les fils qui ont changé (PLU-70 ; null : trop de
// changements pour les connaître tous). tooOld : le point est trop ancien, il
// faut tout recharger.
export type HistoryChanges =
  | { changed: boolean; historyId: string; added: AddedMessage[]; threadIds: string[] | null }
  | { tooOld: true }

// Fils non lus demandés pour chaque boîte par le compteur ; au-delà, « 99+ ».
export const UNREAD_PAGE_SIZE = 100

// Fils non lus de la boîte de réception, sans les relire (PLU-70) : threads, les
// résumés de ceux déjà gardés en mémoire et inchangés ; missing, les autres,
// avec la boîte où on les a trouvés et l'historyId donné par la liste (null :
// inutile de le lire) ; overflow, les boîtes qui en ont plus que
// UNREAD_PAGE_SIZE (PLU-136).
export interface UnreadInbox {
  threads: MailThread[]
  missing: { id: string; historyId: string | null; category: MailCategory }[]
  overflow: MailCategory[]
}

// Fils d'une page de la liste déjà gardés en mémoire, inchangés depuis
// (leurs résumés), et ceux qu'il faudrait relire (missing, avec l'historyId
// donné par la liste) ; listed : le nombre de fils de la page.
export interface CachedPage {
  threads: MailThread[]
  missing: { id: string; historyId: string }[]
  listed: number
}

// Dossier d'un compte (PLU-89) : son identifiant (aussi son libellé, dans la
// langue de Gmail), son chemin, sa couleur (Gmail) et ses non lus (null : inconnu).
export interface ProviderFolder {
  id: string
  path: string[]
  color: string | null
  unread: number | null
}

export interface MailProvider {
  // Adresse du compte et point actuel de son historique.
  getProfile: () => Promise<{ email: string; historyId: string }>
  listThreads: (query: ThreadQuery, options?: ListOptions) => Promise<ThreadPage>
  // Une page de la liste sans relire ses fils : seulement ceux déjà gardés
  // en mémoire (PLU-70).
  cachedThreads: (query: ThreadQuery) => Promise<CachedPage>
  // Relit des fils (leurs résumés), par identifiant de fil ; null : le fil
  // n'existe plus.
  refreshThreads: (threadIds: readonly string[]) => Promise<Map<string, MailThread[] | null>>
  // Tous les messages d'un fil (ou d'un morceau de fil), avec leur texte,
  // leur HTML et leurs pièces.
  // Celui dont le contenu est gardé sur le PC, vérifié depuis le dernier regard sur
  // l'historique, en vient. Supprimé : goneFailure.
  readThread: (threadId: string) => Promise<ThreadContent>
  // Contenu des mails gardé sur le PC (PLU-141), pour un service dont l'historique
  // permet de le suivre d'un démarrage à l'autre (Gmail ; absent ailleurs) :
  // - keptThread : le fil tel qu'il est gardé, sans rien demander au service ;
  // - threadVersions : la version de chaque fil du compte, par grandes pages, pour
  //   vérifier d'un coup ceux qui sont gardés.
  kept?: {
    keptThread: (threadId: string) => KeptContent | null
    threadVersions: (pageToken: string | null) => Promise<{
      threads: { id: string; historyId: string }[]
      nextPageToken: string | null
    }>
  }
  // Messages d'un morceau de fil, pour le ranger seul ; null : le fil n'est
  // pas découpé, on range le fil entier.
  pieceMessages: (threadId: string) => Promise<string[] | null>
  // Messages trouvés par une recherche, au plus max.
  findMessages: (search: string, max: number) => Promise<FoundMessage[]>
  readAttachment: (ref: AttachmentRef) => Promise<Buffer>
  // Nom affiché de l'adresse d'envoi (réglages « Envoyer en tant que » de
  // Gmail) ; vide s'il n'y en a pas.
  senderName: () => Promise<string>
  // Signature de l'adresse d'envoi, en HTML (Gmail seulement, réglages
  // « Envoyer en tant que » ; vide s'il n'y en a pas). Absente : le service
  // ne la donne pas (Microsoft Graph, IMAP).
  signature?: () => Promise<string>
  // Taille maximale d'un message à envoyer (RFC 2822, pièces jointes comprises).
  maxMessageBytes: number
  // Envoie un message déjà mis en forme (RFC 2822), dans un fil s'il y a lieu.
  send: (raw: Buffer, threadId: string | null) => Promise<void>
  // Brouillons : création (renvoie son identifiant), mise à jour (renvoie son
  // identifiant, qui peut changer : Outlook le remplace), suppression.
  createDraft: (raw: Buffer, threadId: string | null) => Promise<string>
  updateDraft: (draftId: string, raw: Buffer, threadId: string | null) => Promise<string>
  deleteDraft: (draftId: string) => Promise<void>
  modifyLabels: (
    threadId: string,
    add: readonly string[],
    remove: readonly string[]
  ) => Promise<void>
  trash: (threadId: string) => Promise<void>
  untrash: (threadId: string) => Promise<void>
  // Un seul message : libellés, corbeille.
  modifyMessageLabels: (
    messageId: string,
    add: readonly string[],
    remove: readonly string[]
  ) => Promise<void>
  // Plusieurs messages d'un coup : libellés.
  modifyMessagesLabels: (
    messageIds: readonly string[],
    add: readonly string[],
    remove: readonly string[]
  ) => Promise<void>
  trashMessage: (messageId: string) => Promise<void>
  untrashMessage: (messageId: string) => Promise<void>
  // Fils non lus de la boîte de réception, pour compter ceux de chaque boîte.
  unreadInbox: () => Promise<UnreadInbox>
  changesSince: (historyId: string) => Promise<HistoryChanges>
  // En-têtes et libellés actuels d'un message ajouté (nouveau mail, PLU-68) ;
  // null s'il n'existe plus.
  incomingMessage: (messageId: string) => Promise<IncomingMessage | null>
  // ----- Dossiers (PLU-89) -----
  // Vrai : un fil peut être dans plusieurs dossiers (libellés de Gmail) et on
  // le classe par modifyLabels ; faux : un dossier est un endroit, on y
  // déplace les messages (moveThread, moveMessages).
  multipleFolders: boolean
  listFolders: () => Promise<ProviderFolder[]>
  // Crée un dossier sous parentId (null : à la racine) ; renvoie son identifiant.
  createFolder: (name: string, parentId: string | null) => Promise<string>
  // Renomme un dossier sans le déplacer ; renvoie son nouvel identifiant (IMAP
  // le désigne par son chemin).
  renameFolder: (id: string, name: string) => Promise<string>
  deleteFolder: (id: string) => Promise<void>
  // Déplace les messages d'un fil, ou ces messages (un morceau de fil, PLU-67),
  // vers un dossier ('inbox' : la boîte de réception ; 'archive' : archivés,
  // pour « Annuler »). Les messages envoyés,
  // à la corbeille ou en brouillon restent où ils sont.
  moveThread: (threadId: string, target: string) => Promise<void>
  moveMessages: (messageIds: readonly string[], target: string) => Promise<void>
}
