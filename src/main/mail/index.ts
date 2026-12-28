// Plume Mail côté main : les comptes Gmail, Outlook et IMAP
// (src/main/mail/accounts.ts), leur connexion (oauth.ts ; pour IMAP,
// discover.ts et imap.ts), la liste des fils de chaque page plume://mail et
// les messages IPC de cette page. Tout l'accès aux serveurs de mail se fait
// ici : la page ne reçoit que des données (fils, messages), jamais un jeton
// ni un mot de passe enregistré.
// Chaque compte a son fournisseur (providerFor) : gmail.ts, outlook.ts
// (PLU-49) ou imap.ts (PLU-73), qui parlent tous la langue de Gmail.
//
// Comptes IMAP (PLU-73) : la fenêtre « Ajouter un compte mail » de la page
// demande les réglages d'une adresse (discoverFor, mémorisés par domaine),
// puis envoie l'adresse, le mot de passe et les réglages (connectImapFor) :
// le main vérifie IMAP puis SMTP avant d'enregistrer le compte, mot de passe
// chiffré. Un mot de passe n'est jamais envoyé aux serveurs de Google ou de
// Microsoft : ces comptes passent par leur bouton (OAuth).
//
// Jetons : le jeton d'accès de chaque compte (une heure de validité) reste en
// mémoire et se renouvelle seul avec le jeton d'actualisation, enregistré
// chiffré. Si Google refuse ce dernier (invalid_grant : expiré, révoqué), le
// compte affiche « Reconnecter ».
//
// Fraîcheur (PLU-68) : le main regarde lui-même les changements de chaque
// compte, tant que Plume a une fenêtre (hors navigation privée) : toutes les
// 30 s si Plume Mail est affiché, toutes les 60 s sinon, et tout de
// suite quand Plume reprend le focus ou que le réseau revient. Seul
// history.list de Gmail est appelé, depuis le dernier historyId du compte ;
// la liste de chaque page n'est relue que si quelque chose a changé, ou si
// Google ne garde plus cet historyId, puis lui est envoyée
// (mailListChanged), même Plume Mail rangé : le titre « Mail (3) » suit. Après
// une erreur, nouvel essai au bout de 1, 2 puis 5 min ; un compte à
// reconnecter n'est plus interrogé. Parmi les messages ajoutés, les vrais
// nouveaux mails (src/shared/mail-live.ts) font jouer un petit son au cadre
// de la fenêtre, et, si on l'a activée, une notification du système.
//
// Pastille du bouton Apps (PLU-69) : le main garde le nombre de conversations
// non lues de la boîte de réception, tous comptes réunis (le même que le
// titre « Mail (3) »), et l'envoie à l'interface de chaque fenêtre quand il
// change, même Plume Mail jamais ouvert. Il le relit après un regard qui a
// trouvé du nouveau, après un changement de comptes, et peu après une
// modification faite depuis Plume Mail (conversation lue, archivée…).
//
// Conversations (PLU-59) : la liste réunit les fils Gmail d'une même
// conversation (groupThreads, src/shared/mail-list.ts) ; le main garde les
// fils un par un et ne les regroupe qu'à l'envoi de la liste. Rien n'est
// changé chez Gmail.
//
// Par personne (PLU-64) : selon le réglage mailGrouping, la liste réunit
// plutôt tous les fils d'un même ensemble de correspondants (groupByPeople).
// Changer de réglage regroupe les fils déjà gardés, sans relire Gmail.
//
// Conversation ouverte : le main lit tous ses fils en entier, cherche aussi
// dans le compte un fil plus ancien du même objet pas encore chargé dans la
// liste, ou le fil d'origine d'une réponse qui a changé d'objet (par son
// Message-ID, PLU-65), réunit leurs messages et les marque comme lus.
// « Par personne », il ne lit d'abord que les fils les plus récents (une
// vingtaine de messages) ;
// « Messages plus anciens » lit la suite : les autres fils de la ligne, puis
// ceux que la recherche Gmail des mêmes personnes trouve, page par page. Il garde, pour
// la page, la source de chaque pièce (image intégrée, pièce jointe) et les
// en-têtes de chaque message : la page ne peut demander que les pièces des
// messages qu'on lui a remis, et ne répond qu'à eux.
//
// Ranger (archiver, supprimer, lu / non lu, suivre) : la page retire ou
// change le fil tout de suite ; le main fait la modification chez Gmail et
// l'applique aussi à la liste qu'il garde pour la page (fils suivants).
//
// Envoi : le main construit le message (src/main/mail/mime.ts), avec
// l'historique cité ou le message transféré et ses pièces jointes, puis
// attend MAIL_UNDO_DELAY_MS avant de l'envoyer : « Annuler » le retient
// d'ici là. L'attente a lieu ici, pas dans la page : fermer l'onglet ne
// perd pas le message. Brouillons d'un nouveau message : drafts.create puis
// drafts.update chez Gmail ; envoyé, le brouillon est supprimé.
//
// Transferts (PLU-67) : un transfert à d'autres personnes est sa propre
// conversation, même dans le fil Gmail de l'original (src/main/mail/gmail.ts
// découpe le fil). À l'ouverture d'une conversation, le main cherche les
// transferts de ses messages parmi les fils qu'il connaît (même fil Gmail,
// liste chargée, recherche par objet) : la page les signale sous chaque
// message. Si la conversation commence par un transfert, il retrouve
// l'original, par les en-têtes de réponse puis par le bloc « Message
// transféré » (expéditeur, objet, date) : la page l'annonce en tête (carte
// « Mail d'origine »). Alt+← dans la page revient à la conversation
// précédente après avoir suivi un de ces liens ; sinon il garde son rôle
// (page précédente de l'onglet).
//
// Quotas de Gmail (PLU-70) : chaque appel passe par le limiteur de son compte
// (src/main/mail/quota.ts), avec une priorité : ce que demande Alexandre
// (conversation, envoi, rangement, recherche), puis la liste, puis
// l'arrière-plan (surveillance, compteur de non-lus, préchargement). Le
// compteur de non-lus ne relit aucun fil : il réunit ceux déjà gardés en
// mémoire, les autres comptent chacun pour une conversation et sont lus peu à
// peu en arrière-plan. Un regard qui trouve du nouveau ne relit que les fils
// changés (history.list), pas toute la liste.
//
// Sans attendre (PLU-140) : une boîte déjà lue s'affiche à chaque clic depuis le
// cache (src/main/mail/thread-cache.ts, enregistré par cache-store.ts), puis le
// service est relu derrière et la liste corrigée envoyée à la page. Une boîte
// jamais lue se remplit par petits groupes, chaque compte à son rythme. Changer
// de boîte abandonne la lecture de la précédente (Listing.abort). Une boîte
// affichée, les autres se préparent en arrière-plan (prepareBoxes). Le cache
// reste juste : une action y est appliquée aussitôt (startLocally), et un fil
// que le service ne met plus dans la boîte en sort (dropUnlisted).
//
// Mails gardés sur le PC (PLU-141, Gmail) : le contenu des mails lus reste dans la
// base du compte (src/main/mail/mail-store.ts), avec le point de l'historique où elle
// est à jour. Une boîte qu'elle connaît vient d'elle (adoptKeptBox), et seuls les
// changements sont demandés (src/main/mail/mail-sync.ts). Une conversation gardée
// s'affiche tout de suite (keptConversation) ; derrière, un regard sur l'historique
// (verifyConversation) relit ce qui a bougé et l'envoie à la page
// (recheckConversation). Les premiers mails de Principale sont lus d'avance
// (readAhead).
//
// Désabonnement (PLU-79) : le main garde les en-têtes List-Unsubscribe,
// List-Unsubscribe-Post et List-Id de chaque message ouvert et dit à la page
// lesquels permettent de se désabonner (jamais un expéditeur non vérifié ni un
// spam) ; après sa confirmation, il envoie la requête en un clic, le mail de
// désabonnement depuis le compte, ou ouvre la page du site dans un onglet
// (src/main/mail/unsubscribe.ts), note l'issue dans le journal et retient la
// date.
//
// Dossiers (PLU-89) : le main lit les dossiers de chaque compte (libellés de
// Gmail, boîtes IMAP, dossiers Outlook) quand la page les demande, au plus une
// fois par FOLDERS_FRESH_MS sauf si elle insiste (actualiser, dossier créé…).
// Un dossier s'ouvre comme une boîte : ses fils sont demandés au service par
// son libellé. Classer : chez Gmail, ajouter ou retirer des libellés ;
// ailleurs, déplacer les messages du fil (moveThread). La liste gardée pour la
// page suit tout de suite, comme pour archiver.
//
// Principale, Promotions, Réseaux sociaux, Notifications (PLU-136) : les fils de
// la boîte de réception se partagent ces quatre boîtes (MailThread.category).
// Le service en renvoie parfois un peu plus que la boîte demandée : la liste ne
// garde que les siens (rowsOf), et lit la suite si une page n'en a aucun
// (readPages). Gmail : changer de boîte, c'est changer de libellé ; IMAP et
// Outlook : Plume retient la boîte choisie pour l'expéditeur (classifySenders).
//
// Sécurité des messages (PLU-66) : le main dit à la page si le compte a déjà
// écrit à un expéditeur (ses images s'affichent alors, réglage
// « Correspondants » : une recherche Gmail par expéditeur, gardée en
// mémoire), et si une archive zip jointe contient un fichier à risque (il
// lit sa liste de fichiers).

import { app, BrowserWindow, dialog, ipcMain, net, Notification, shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc'
import {
  addressDomain,
  isMailProviderId,
  mailProvider,
  providerOfDomain
} from '../../shared/mail-providers'
import {
  gmailCategoryChange,
  isMailAccountId,
  isMailAddress,
  isMailCategory,
  MAIL_CATEGORIES,
  isMailImapConnectRequest,
  isMailOAuthService,
  isMailConversationRef,
  isMailDraftRef,
  isMailFileRequest,
  isMailFolderRequest,
  isMailListQuery,
  isMailMessageActionRequest,
  isMailMessageRef,
  isMailOutgoing,
  isMailPartRef,
  isMailThreadActionRequest,
  isSignatureEmpty,
  MAIL_UNDO_DELAY_MS,
  MAX_MAIL_ATTACHMENTS_BYTES,
  sanitizeSignatureHtml,
  type MailAccount,
  type MailAccountFolders,
  type MailAccountId,
  type MailBox,
  type MailCategory,
  type MailDiscovery,
  type MailImapConnectRequest,
  type MailOAuthService,
  type MailService,
  type MailComposePrefill,
  type MailConnection,
  type MailConversation,
  type MailConversationChange,
  type MailConversationRef,
  type MailDraftRef,
  type MailErrorKind,
  type MailFileRequest,
  type MailFolderRequest,
  type MailForwardLine,
  type MailList,
  type MailListQuery,
  type MailMessage,
  type MailMessageActionRequest,
  type MailMessageRef,
  type MailOriginCard,
  type MailPart,
  type MailOutgoing,
  type MailPageAction,
  type MailPageCommand,
  type MailPartRef,
  type MailResult,
  type MailSendResult,
  type MailState,
  type MailThread,
  type MailThreadAction,
  type MailThreadActionRequest,
  type MailUnreadCounts,
  type MailUnsubscribeResult,
  type MailUserFolder,
  type UnsubscribeAction,
  unsubscribeAction,
  unsubscribeKey,
  unsubscribeOffer
} from '../../shared/mail'
import {
  parseMailto,
  parseRecipient,
  parseRecipients,
  quoteDate,
  quoteForward,
  quoteReply,
  splitRecipientList,
  type Recipient
} from '../../shared/mail-compose'
import {
  citedOrder,
  forwardedSearch,
  isForwardMessage,
  matchesForwarded,
  parseForwarded,
  plainText,
  threadOfPiece
} from '../../shared/mail-forward'
import {
  applyFiling,
  applyThreadAction,
  categoryConversations,
  displayName,
  emailAddress,
  groupByPeople,
  isForwardSubject,
  groupThreads,
  matchesFolder,
  matchesQuery,
  mergeMessages,
  mergeThreads,
  messageIdsOf,
  normalizeSubject,
  peopleKey,
  peopleSearch,
  unreadByCategory
} from '../../shared/mail-list'
import {
  applyThreadChanges,
  checkDelay,
  MAIL_CHECK_SHOWN_MS,
  mailAlert,
  newMails,
  notificationText,
  receivedMessages,
  trackedFolder,
  type NewMail,
  type TrackedFolder
} from '../../shared/mail-live'
import { hasRiskyEntry, isZipAttachment, zipEntryNames } from '../../shared/mail-safety'
import { lineText, newText, textLines, textToHtml } from '../../shared/mail-text'
import {
  isMailGrouping,
  isMailImageSender,
  MAX_MAIL_IMAGE_SENDERS,
  type MailGrouping,
  type MailRemoteImages
} from '../../shared/settings'
import { ignoreHistoryPrefix } from '../history'
import {
  appPagesOf,
  appWindowFromEvent,
  sendToInterfaces,
  sendToAppPages,
  windowFromEvent
} from '../ipc-guard'
import { getPanels } from '../panels'
import { isPrivateWindow } from '../private-window'
import { getSettings, updateSettings } from '../settings'
import { getTabManager } from '../tabs'
import {
  getMailAccount,
  getMailAccounts,
  getMailAccountsState,
  getMailClient,
  getOutlookClient,
  getImapServer,
  getRefreshToken,
  knownDomainSettings,
  loadMailAccounts,
  onMailAccountsChange,
  removeMailAccount,
  saveImapAccount,
  saveMailAccount,
  setMailSignature,
  setNeedsReconnect,
  updateRefreshToken
} from './accounts'
import { discoverMail, readLocalCertificate, realDiscoverNet } from './discover'
import {
  closeImapConnection,
  createImap,
  forgetImapAccount,
  onImapActivity,
  testImapAccount
} from './imap'
import {
  canKeepMails,
  clearMailCache,
  forgetMailCache,
  mailCacheReady,
  mailCacheSize,
  setupMailCache
} from './cache-store'
import { chooseCategory, chosenCategory, forgetCategoryChoices } from './category-choices'
import { createGmail, forgetGmailAccount } from './gmail'
import {
  AuthorizationCancelled,
  googleServer,
  microsoftServer,
  refreshAccessToken,
  revokeToken,
  startAuthorization,
  type Authorization,
  type OAuthServer
} from './oauth'
import { logMailEvent } from './mail-log'
import { ensureHistoryPoint, forgetHistory, syncChanges, verifyThreads } from './mail-sync'
import { createOutlook, forgetOutlookAccount } from './outlook'
import { setMailtoHandler } from './mailto'
import { buildMime, replyReferences, type MimeAttachment } from './mime'
import {
  failureKind,
  isGone,
  MailFailure,
  UNREAD_PAGE_SIZE,
  type ListOptions,
  type MailProvider,
  type PartSource,
  type ReplyHeaders,
  type ThreadContent,
  type ThreadQuery,
  type UnreadInbox
} from './provider'
import type { MailPriority } from './quota'
import { downloadMailAttachment, openMailLink, openMailTab } from './session'
import {
  beginChange,
  cachedFolder,
  cachedPieces,
  cachedThread,
  changeCachedThreads,
  changedSince,
  endChange,
  hasKeptContents,
  isBoxListed,
  keepImage,
  keepLinks,
  keptBox,
  keptImage,
  keptLinks,
  markBoxRead,
  markOpened,
  oldestListed,
  readMark,
  setAsideThread,
  uncoverBoxes,
  unlistedThreads,
  withPending,
  type LocalChange
} from './thread-cache'
import {
  forgetUnsubscribes,
  postOneClick,
  rememberUnsubscribe,
  unsubscribedAt
} from './unsubscribe'

// Fils demandés à chaque compte par page de la liste.
const PAGE_SIZE = 25
// Gmail renvoie au plus 500 fils par appel ; une liste rechargée en demande
// autant qu'elle en avait chargé, dans cette limite.
const MAX_PAGE_SIZE = 500
// Un jeton d'accès est renouvelé un peu avant son expiration.
const TOKEN_MARGIN_MS = 60 * 1000
// L'onglet de Google montre « Compte connecté » le temps de le lire, puis se ferme.
const CONSENT_CLOSE_DELAY_MS = 1500
// La page de retour reste hors de l'historique un moment après la connexion.
const HISTORY_IGNORE_DELAY_MS = 10 * 1000
// Fils cherchés par objet à l'ouverture d'une conversation (un fil plus
// ancien, pas encore chargé dans la liste).
const LINKED_SEARCH_SIZE = 10
// Recherches d'un fil d'origine par son Message-ID à l'ouverture d'une
// conversation (PLU-65).
const MAX_ORIGIN_SEARCHES = 3
// Messages examinés pour retrouver l'original d'un transfert d'après son bloc
// « Message transféré » (même expéditeur et même objet), PLU-67.
const FORWARDED_SEARCH_SIZE = 5
// Messages cités (In-Reply-To, References) cherchés dans le compte pour
// retrouver l'original d'un transfert.
const MAX_FORWARDED_ID_SEARCHES = 2
// Conversation « Par personne » : messages lus à l'ouverture, puis à chaque
// « Messages plus anciens » (environ : un fil est toujours lu en entier),
// fils lus en même temps, et fils demandés par page à la recherche Gmail,
// avec au plus autant de pages parcourues pour un chargement.
const PEOPLE_PAGE_MESSAGES = 20
const PEOPLE_READ_BATCH = 5
const PEOPLE_SEARCH_SIZE = 25
const PEOPLE_SEARCH_PAGES = 4
// Fils non lus lus en arrière-plan, au plus à la fois, pour les réunir en
// conversations (les identifiants viennent d'UnreadInbox).
const UNREAD_PREFETCH_SIZE = 25
// Pages demandées de plus, au plus, quand une page n'a aucun fil de la boîte
// affichée (PLU-136 : le service en renvoie, Plume les range ailleurs) ; après,
// la suite vient en faisant défiler.
const MAX_EMPTY_PAGES = 4
// Au-delà de ce nombre de fils changés depuis le dernier regard, la liste est
// relue page par page plutôt que fil par fil.
const MAX_REFRESHED_THREADS = 30
// Fils lus en arrière-plan pour préparer chacune des boîtes pas encore ouvertes
// (PLU-140) : dix, soit 410 unités de Gmail.
const PREPARED_THREADS = 10
// Fils relus, au plus, quand une boîte ne contient plus ce que le cache y
// croyait ; les autres sont seulement oubliés.
const MAX_RECHECKED_THREADS = 10
// Au-delà, une image n'est pas envoyée à la page (image intégrée laissée vide,
// pièce jointe sans miniature).
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
// Mails lus d'avance (PLU-141) : parmi les premiers de Principale, les non lus
// d'abord, par petits lots, un moment après le dernier regard sur le compte.
const READ_AHEAD_THREADS = PAGE_SIZE
const READ_AHEAD_BATCH = 10
const READ_AHEAD_DELAY_MS = 5 * 1000
// Images intégrées gardées, au plus, pour chaque conversation.
const MAX_KEPT_IMAGES = 20
// Liens d'une conversation (fils liés, original d'un transfert) cherchés de nouveau
// après ce délai.
const LINKS_FRESH_MS = 24 * 60 * 60 * 1000
// Type d'une image, tel qu'on peut l'écrire dans une adresse data:.
const IMAGE_TYPE = /^image\/[a-z0-9.+-]+$/
// Suite d'une boîte affichée depuis le PC : le service n'en a pas donné de page, elle
// se lit depuis le début.
const FROM_START = ''

// Libellés Gmail de chaque boîte ; un dossier (PLU-89) : le sien. Les quatre de
// la boîte de réception (PLU-136) se distinguent ensuite par leur catégorie.
function boxLabels(box: MailBox): readonly string[] {
  if (typeof box !== 'string') return [box.id]
  switch (box) {
    case 'primary':
    case 'promotions':
    case 'social':
    case 'updates':
      return ['INBOX']
    case 'sent':
      return ['SENT']
    case 'all':
      return []
    case 'trash':
      return ['TRASH']
  }
}

// Ce qu'on demande au service pour une liste. Une recherche depuis l'une des
// quatre boîtes porte sur toute la boîte de réception (PLU-136).
const threadQuery = (
  { folder, unreadOnly, search }: MailListQuery,
  pageToken: string | null,
  pageSize: number
): ThreadQuery => ({
  labelIds: [...boxLabels(folder), ...(unreadOnly ? ['UNREAD'] : [])],
  category: isMailCategory(folder) && search === '' ? folder : null,
  search,
  pageToken,
  pageSize
})

// Libellés ajoutés et retirés par chaque action sur un fil (la corbeille a
// ses propres appels : threads.trash et threads.untrash).
const THREAD_LABELS: Readonly<
  Record<Exclude<MailThreadAction, 'trash' | 'untrash'>, { add: string[]; remove: string[] }>
> = {
  archive: { add: [], remove: ['INBOX'] },
  unarchive: { add: ['INBOX'], remove: [] },
  read: { add: [], remove: ['UNREAD'] },
  unread: { add: ['UNREAD'], remove: [] },
  star: { add: ['STARRED'], remove: [] },
  unstar: { add: [], remove: ['STARRED'] }
}
// Appels menés en même temps pour ranger plusieurs fils.
const ACTION_CONCURRENCY = 5

const accessTokens = new Map<MailAccountId, { token: string; expiresAt: number }>()
const pendingTokens = new Map<MailAccountId, Promise<string>>()

let connection: MailConnection = { isPending: false, error: null, service: 'gmail' }
// Connexion en cours : la page de Google, et l'onglet où elle s'affiche.
let authorization: {
  auth: Authorization
  window: Electron.BrowserWindow
  page: Electron.WebContents | null
} | null = null

// Fils d'un compte chargés pour une page. isChecking : la boîte vient du PC, et l'on
// regarde ce qui a changé depuis (PLU-141).
interface AccountListing {
  accountId: MailAccountId
  threads: MailThread[]
  nextPageToken: string | null
  // Nombre de pages chargées (défilement) : une liste rechargée en relit autant.
  pages: number
  error: MailErrorKind | null
  // D'où viennent ses fils (PLU-140) : « new », la boîte n'a encore jamais été
  // lue en entier ; « cached », du cache, en attendant le service ; « read », du
  // service.
  source: 'new' | 'cached' | 'read'
  // Lecture en cours chez le service.
  reading: Promise<void> | null
  isChecking: boolean
}

// Liste affichée par une page de Plume Mail, et le regroupement de sa
// dernière version envoyée. id : son numéro ; abort : arrête ses lectures quand
// une autre la remplace ; isAnswered : la page a reçu sa première version, les
// suivantes lui sont envoyées (PLU-140).
interface Listing {
  id: number
  query: MailListQuery
  accounts: AccountListing[]
  grouping: MailGrouping
  abort: AbortController
  isAnswered: boolean
}

// Conversation « Par personne » ouverte par une page : ses fils lus (par
// identifiant), ceux qu'on connaît sans les avoir lus (du plus récent au plus
// ancien), et la recherche Gmail des autres (null : plus rien à chercher).
interface PeopleConversation {
  accountId: MailAccountId
  key: string
  contents: Map<string, ThreadContent>
  pending: string[]
  search: string | null
  pageToken: string | null
}

const listings = new WeakMap<Electron.WebContents, Listing>()
let listingCount = 0
let listVersion = 0
const openPeople = new WeakMap<Electron.WebContents, PeopleConversation>()
// Numéro de la dernière conversation ouverte par chaque page : une lecture
// dépassée par une autre ouverture ne remplace pas ce que la page affiche.
const openCounts = new WeakMap<Electron.WebContents, number>()
// Pièces du fil ouvert par chaque page, par « compte/message/partie ».
const openParts = new WeakMap<Electron.WebContents, Map<string, PartSource>>()
// Fil ouvert par chaque page, avec les en-têtes de ses messages et le
// morceau de fil de chacun (PLU-67) : on ne répond qu'à un message de ce fil.
// requested : les fils demandés par la page (sans ceux trouvés par recherche).
interface OpenConversation {
  requested: readonly string[]
  conversation: MailConversation
  replyHeaders: Map<string, ReplyHeaders>
  pieceOf: Map<string, string>
}
const openThreads = new WeakMap<Electron.WebContents, OpenConversation>()
// Pages dont un retour (Alt+←) rouvre la conversation précédente (PLU-67).
const canGoBack = new WeakSet<Electron.WebContents>()
// Pages qui affichent encore leur fil ouvert (openThreads) : un nouveau mail
// de ce fil ne fait pas de son, on le voit arriver (PLU-68).
const shownConversations = new WeakSet<Electron.WebContents>()
// Modifications en cours (lu, archivé…) : le nombre de non lus les attend.
const pendingReads = new Set<Promise<unknown>>()
// Envois qui attendent la fin du délai d'annulation, par identifiant d'envoi.
const pendingSends = new Map<string, { cancel: () => void }>()
// Nom affiché de chaque compte (« Envoyer en tant que » de Gmail).
const senderNames = new Map<MailAccountId, Promise<string>>()
// Pour chaque compte, les expéditeurs à qui il a déjà écrit (vrai) ou non,
// par adresse : oublié à chaque envoi (on vient peut-être de leur écrire).
const knownSenders = new Map<MailAccountId, Map<string, Promise<boolean>>>()
// Fils de la boîte de réception vus depuis le démarrage, par compte et par
// identifiant (PLU-136) : une conversation dont les fils sont dans plusieurs
// boîtes n'apparaît que dans l'une. Tenus à jour par les listes, l'historique
// et les actions de la page ; jamais lus du disque, où ils peuvent dater.
const inboxThreads = new Map<MailAccountId, Map<string, MailThread>>()
// Pages prêtes à recevoir une commande de la palette, et commandes arrivées
// avant (nouveau message d'un lien mailto: qui vient d'ouvrir Plume Mail).
const readyPages = new WeakSet<Electron.WebContents>()
const watchedPages = new WeakSet<Electron.WebContents>()
const queuedActions = new WeakMap<Electron.WebContents, MailPageAction[]>()

// Garde une modification en cours, pour que le nombre de non lus l'attende.
function track<T>(accountId: MailAccountId, promise: Promise<T>): Promise<T> {
  const tracked: Promise<unknown> = promise
    .catch(() => undefined)
    .finally(() => {
      pendingReads.delete(tracked)
      staleUnread.add(accountId)
      scheduleUnreadRefresh()
    })
  pendingReads.add(tracked)
  return promise
}

const partKey = (accountId: MailAccountId, messageId: string, partId: string): string =>
  `${accountId}/${messageId}/${partId}`

function mailState(): MailState {
  return {
    ...getMailAccountsState(),
    connection,
    remoteImages: getSettings().mailRemoteImages,
    imageSenders: getSettings().mailImageSenders,
    grouping: getSettings().mailGrouping
  }
}

function notifyState(): void {
  sendToAppPages('mail', IPC_CHANNELS.mailStateChanged, mailState())
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.mailAccountsStateChanged, getMailAccountsState())
  }
}

function setConnection(next: MailConnection): void {
  connection = next
  notifyState()
}

// Jeton d'accès d'un compte, renouvelé au besoin (un seul renouvellement à
// la fois par compte). forceRefresh : Google vient de refuser celui qu'on a.
async function accessToken(id: MailAccountId, forceRefresh: boolean): Promise<string> {
  const cached = accessTokens.get(id)
  if (!forceRefresh && cached && cached.expiresAt - TOKEN_MARGIN_MS > Date.now()) {
    return cached.token
  }
  let pending = pendingTokens.get(id)
  if (!pending) {
    pending = renewAccessToken(id).finally(() => {
      pendingTokens.delete(id)
    })
    pendingTokens.set(id, pending)
  }
  return pending
}

// Service qui accorde les jetons d'un compte Gmail ou Outlook ; null sans
// identifiants de l'application.
async function oauthServer(service: MailService): Promise<OAuthServer | null> {
  if (service === 'outlook') {
    const clientId = await getOutlookClient()
    return clientId === null ? null : microsoftServer(clientId)
  }
  const client = await getMailClient()
  return client === null ? null : googleServer(client)
}

async function renewAccessToken(id: MailAccountId): Promise<string> {
  if (!net.isOnline()) throw new MailFailure('offline')
  const service = getMailAccount(id)?.service ?? 'gmail'
  const server = await oauthServer(service)
  if (!server) throw new MailFailure(service === 'outlook' ? 'noOutlookClient' : 'noClient')
  const refreshToken = await getRefreshToken(id)
  if (!refreshToken) {
    setNeedsReconnect(id, true)
    throw new MailFailure('reconnect')
  }
  try {
    const tokens = await refreshAccessToken(server, refreshToken)
    accessTokens.set(id, { token: tokens.accessToken, expiresAt: tokens.expiresAt })
    // Microsoft donne un nouveau jeton d'actualisation à chaque fois.
    if (tokens.refreshToken !== null && tokens.refreshToken !== refreshToken) {
      await updateRefreshToken(id, tokens.refreshToken)
    }
    setNeedsReconnect(id, false)
    return tokens.accessToken
  } catch (error) {
    if (failureKind(error) === 'reconnect') setNeedsReconnect(id, true)
    throw error
  }
}

// Gmail, Outlook ou IMAP pour un compte ; priority : qui attend les réponses
// (PLU-70 ; IMAP n'a pas de quotas).
function providerFor(account: MailAccount, priority: MailPriority = 'user'): MailProvider {
  if (account.service === 'imap') return createImap(account.id, account.email)
  const create = account.service === 'outlook' ? createOutlook : createGmail
  return create(account.id, account.email, (force) => accessToken(account.id, force), priority)
}

// Lignes de la liste selon le réglage : par sujet (PLU-59) ou par personne.
function groupForList(threads: readonly MailThread[]): MailThread[] {
  return getSettings().mailGrouping === 'people' ? groupByPeople(threads) : groupThreads(threads)
}

// Retient des fils entiers (tous leurs morceaux) vus chez le service.
function rememberInbox(accountId: MailAccountId, threads: readonly MailThread[]): void {
  const known = inboxThreads.get(accountId) ?? new Map<string, MailThread>()
  forgetInbox(accountId, new Set(threads.map(({ id }) => threadOfPiece(id))))
  for (const thread of threads) if (thread.inInbox && !thread.inTrash) known.set(thread.id, thread)
  inboxThreads.set(accountId, known)
}

function forgetInbox(accountId: MailAccountId, threadIds: ReadonlySet<string>): void {
  const known = inboxThreads.get(accountId)
  for (const id of [...(known?.keys() ?? [])]) {
    if (threadIds.has(threadOfPiece(id))) known?.delete(id)
  }
}

const inboxOf = (accountId: MailAccountId): MailThread[] =>
  withPending([...(inboxThreads.get(accountId)?.values() ?? [])])

// Lignes d'un compte dans la liste. Par personne, chacune des quatre boîtes
// (PLU-136) réunit ses propres fils : une même personne peut y avoir une ligne.
// Les actions en cours comptent déjà (PLU-140).
function rowsOf(query: MailListQuery, { accountId, threads: known }: AccountListing): MailThread[] {
  const { folder, search } = query
  const threads = withPending(known)
  if (isMailCategory(folder) && search === '' && getSettings().mailGrouping !== 'people') {
    return categoryConversations(threads, inboxOf(accountId), folder)
  }
  return groupForList(threads.filter((thread) => matchesQuery(thread, query)))
}

// Liste de la page : les fils de ses comptes qui ont encore leur place dans
// la boîte (un fil archivé ou supprimé entre-temps n'y est plus), réunis en
// conversations.
function toMailList(listing: Listing): MailList {
  const { query, accounts } = listing
  listing.grouping = getSettings().mailGrouping
  const isFirstRead = (item: AccountListing): boolean =>
    item.reading !== null && item.source !== 'read'
  const reading = accounts.filter((item) => isFirstRead(item) || item.isChecking)
  return {
    listing: listing.id,
    version: ++listVersion,
    reading:
      reading.length === 0
        ? null
        : reading.some(({ source }) => source === 'new')
          ? 'fill'
          : 'refresh',
    threads: mergeThreads(
      accounts.map((item) => ({
        threads: rowsOf(query, item),
        // Une page entière venue du cache a sûrement une suite : la liste
        // s'arrête au même endroit que quand le service aura répondu.
        hasMore:
          item.nextPageToken !== null ||
          (item.source === 'cached' && item.threads.length >= PAGE_SIZE),
        ...(item.threads.length > 0 && {
          oldest: Math.min(...item.threads.map(({ date }) => date))
        })
      }))
    ),
    // Tant qu'un service n'a pas répondu, la liste n'est pas finie.
    hasMore: accounts.some(
      (item) => item.error === null && (item.nextPageToken !== null || isFirstRead(item))
    ),
    errors: accounts.flatMap(({ accountId, error }) => (error ? [{ accountId, error }] : []))
  }
}

// Envoie à la page la dernière version de sa liste, si elle l'affiche encore.
function sendList(page: Electron.WebContents, listing: Listing): void {
  if (listings.get(page) !== listing || page.isDestroyed()) return
  page.send(IPC_CHANNELS.mailListChanged, toMailList(listing))
}

// Comptes concernés par une demande : un compte, ou tous ; un dossier
// (PLU-89) : son compte.
function queryAccounts(query: MailListQuery): MailAccount[] {
  const accounts = getMailAccounts()
  const only = typeof query.folder === 'string' ? query.accountId : query.folder.accountId
  return only === null ? accounts : accounts.filter(({ id }) => id === only)
}

// Lit la page suivante d'un compte (token null : la première), et encore la
// suivante tant qu'aucune ligne ne s'ajoute à la liste (PLU-136). Les pages lues
// rejoignent threads ; renvoie de quoi lire la suite, et leur nombre. onProgress
// reçoit tout ce qui est trouvé, au fur et à mesure (PLU-140).
async function readPages(
  provider: MailProvider,
  query: MailListQuery,
  item: AccountListing,
  token: string | null,
  pageSize: number,
  { signal, onProgress }: ListOptions
): Promise<{ threads: MailThread[]; nextPageToken: string | null; pages: number }> {
  let threads = token === null ? [] : item.threads
  const rows = token === null ? 0 : rowsOf(query, item).length
  let nextPageToken = token
  let pages = 0
  do {
    const before = threads
    const known = new Set(before.map(({ id }) => id))
    const add = (found: readonly MailThread[]): MailThread[] => {
      rememberInbox(item.accountId, found)
      return [...before, ...found.filter(({ id }) => !known.has(id))]
    }
    const page = await provider.listThreads(threadQuery(query, nextPageToken, pageSize), {
      ...(signal && { signal }),
      ...(onProgress && {
        onProgress: (found: MailThread[]) => {
          onProgress(add(found))
        }
      })
    })
    threads = add(page.threads)
    nextPageToken = page.nextPageToken
    pages += 1
  } while (
    nextPageToken !== null &&
    pages <= MAX_EMPTY_PAGES &&
    rowsOf(query, { ...item, threads }).length <= rows
  )
  return { threads, nextPageToken, pages }
}

// Ajoute à des fils lus par une liste ceux qui ont changé pendant sa lecture
// (nouveau mail, « Annuler ») : elle ne les connaissait pas encore (PLU-140).
function withRecent(
  query: MailListQuery,
  accountId: MailAccountId,
  { threads, nextPageToken }: { threads: MailThread[]; nextPageToken: string | null },
  since: number
): MailThread[] {
  const folder = trackedFolder(query)
  if (folder === null) return threads
  return applyThreadChanges(threads, changedSince(accountId, since), folder, nextPageToken === null)
}

// Lit les fils d'un compte depuis le début : la première page, ou autant de
// fils que la liste en avait déjà chargé. onProgress : prévenu à chaque groupe
// de fils trouvé, pour une boîte jamais lue (PLU-140). Ne rejette jamais :
// l'erreur est notée dans item. Une seule lecture à la fois par compte et par
// liste.
async function loadAccount(
  listing: Listing,
  item: AccountListing,
  onProgress: (() => void) | null = null
): Promise<void> {
  while (item.reading) await item.reading
  const reading = readAccount(listing, item, onProgress).finally(() => {
    item.reading = null
  })
  item.reading = reading
  await reading
}

// Un compte sans point de l'historique le lit d'abord (ensureHistoryPoint).
// Ensuite, seul un regard sur ses changements (readChanges) le fait avancer, pour
// n'en manquer aucun.
async function readAccount(
  { query, abort: { signal } }: Listing,
  item: AccountListing,
  onProgress: (() => void) | null
): Promise<void> {
  const account = getMailAccount(item.accountId)
  const isLeft = (): boolean => signal.aborted
  if (!account || isLeft()) return
  if (account.needsReconnect) {
    item.error = 'reconnect'
    return
  }
  try {
    const provider = providerFor(account, 'list')
    await ensureHistoryPoint(provider, account.id)
    const wanted = Math.max(1, item.pages)
    const since = readMark()
    const showFound = (found: MailThread[]): void => {
      if (isLeft()) return
      // Ceux déjà affichés (du cache) restent en attendant la fin.
      const ids = new Set(found.map(({ id }) => threadOfPiece(id)))
      item.threads = [...found, ...item.threads.filter(({ id }) => !ids.has(threadOfPiece(id)))]
      onProgress?.()
    }
    const read = await readPages(
      provider,
      query,
      item,
      null,
      Math.min(MAX_PAGE_SIZE, PAGE_SIZE * wanted),
      { signal, ...(onProgress && item.source === 'new' && { onProgress: showFound }) }
    )
    if (isLeft()) return
    const folder = trackedFolder(query)
    if (folder !== null) {
      dropUnlisted(account, folder, read.threads, read.nextPageToken === null, since)
    }
    item.threads = withRecent(query, account.id, read, since)
    item.nextPageToken = read.nextPageToken
    item.pages = Math.min(MAX_PAGE_SIZE / PAGE_SIZE, wanted * read.pages)
    item.error = null
    item.source = 'read'
    if (folder === null) return
    // Le cache contient désormais les fils les plus récents de cette boîte.
    markListed(account, folder, read.threads, read.nextPageToken === null, since)
    if (!isMailCategory(folder)) return
    boxReadsOf(account.id).done.add(folder)
    void prepareBoxes(account, signal)
    scheduleReadAhead(account.id)
  } catch (error) {
    if (!isLeft()) item.error = failureKind(error)
  }
}

// Les mails d'un compte gardés sur le PC se suivent d'un démarrage à l'autre
// (MailProvider.kept) : ses boîtes n'ont plus à être relues.
const isFollowed = (account: MailAccount): boolean => providerFor(account).kept !== undefined

// Une boîte vient d'être lue chez le service (isComplete : en entier).
function markListed(
  account: MailAccount,
  folder: TrackedFolder,
  listed: readonly MailThread[],
  isComplete: boolean,
  since: number
): void {
  const coveredFrom = isFollowed(account) ? oldestListed(listed, isComplete) : null
  markBoxRead(account.id, folder, coveredFrom, since)
}

// Tous les morceaux gardés des fils de cette liste.
const wholeThreads = (accountId: MailAccountId, threads: readonly MailThread[]): MailThread[] =>
  [...new Set(threads.map(({ id }) => threadOfPiece(id)))].flatMap(
    (id) => cachedThread(accountId, id)?.pieces ?? []
  )

// Remplit une liste depuis le PC, si le cache y connaît tous les fils de la boîte
// (keptBox) : le service n'a plus qu'à dire ce qui a changé. pages : ce qu'il faut en
// montrer. Faux : la boîte est à lire chez lui.
function adoptKeptBox(query: MailListQuery, item: AccountListing, pages: number): boolean {
  const account = getMailAccount(item.accountId)
  const folder = trackedFolder(query)
  if (!account || account.needsReconnect || folder === null) return false
  const kept = keptBox(account.id, folder, PAGE_SIZE * pages)
  if (!kept) return false
  rememberInbox(account.id, wholeThreads(account.id, kept.threads))
  item.threads = kept.threads
  item.nextPageToken = kept.isWhole ? null : FROM_START
  item.pages = pages
  item.error = null
  item.source = 'read'
  return true
}

// Sort du cache les fils qu'il croyait dans une boîte et que le service, qui
// vient de la lire, n'y met plus (PLU-140) : archivés, supprimés ou classés
// ailleurs, peut-être pendant que Plume était fermé. Les plus récents sont relus
// en arrière-plan : l'un d'eux peut y être encore (un mail tout juste arrivé que
// la recherche de Gmail ne trouve pas encore), il reprend alors sa place.
function dropUnlisted(
  account: MailAccount,
  folder: TrackedFolder,
  listed: readonly MailThread[],
  isComplete: boolean,
  since: number
): void {
  const gone = unlistedThreads(account.id, folder, listed, isComplete, since)
  if (gone.length === 0) return
  for (const { id } of gone) setAsideThread(account.id, id)
  forgetInbox(account.id, new Set(gone.map(({ id }) => id)))
  // Sans historyId (cache d'une version plus ancienne, PLU-136), le fil n'avait
  // jamais été vérifié : inutile de le relire.
  const ids = gone.filter(({ historyId }) => historyId !== '').map(({ id }) => id)
  if (ids.length === 0) return
  void providerFor(account, 'background')
    .refreshThreads(ids.slice(0, MAX_RECHECKED_THREADS))
    .then((read) => {
      const pieces = [...read.values()].flatMap((threads) => threads ?? [])
      rememberInbox(account.id, pieces)
      if (!pieces.some((piece) => matchesFolder(piece, folder))) return
      for (const page of mailPages()) {
        const listing = listings.get(page)
        const item = listing?.accounts.find(({ accountId }) => accountId === account.id)
        if (!listing || !item || trackedFolder(listing.query) !== folder) continue
        item.threads = applyThreadChanges(item.threads, read, folder, isFullyRead(item))
        if (listing.isAnswered) sendList(page, listing)
      }
    })
    .catch(() => undefined)
}

const mailPages = (): Electron.WebContents[] =>
  BrowserWindow.getAllWindows().flatMap((window) => appPagesOf('mail', window))

// Vrai si le service a donné tous les fils de la boîte.
const isFullyRead = ({ source, nextPageToken }: AccountListing): boolean =>
  source === 'read' && nextPageToken === null

// Boîtes d'un compte lues depuis le démarrage, ou depuis que ses changements
// n'ont pas pu être suivis (done), et nombre de fils à lire dans les autres pour
// les préparer.
interface BoxReads {
  done: Set<MailCategory>
  size: number
  isRunning: boolean
}
const boxReads = new Map<MailAccountId, BoxReads>()

function boxReadsOf(accountId: MailAccountId): BoxReads {
  let reads = boxReads.get(accountId)
  if (!reads) {
    reads = { done: new Set(), size: PREPARED_THREADS, isRunning: false }
    boxReads.set(accountId, reads)
  }
  return reads
}

// Trop de changements pour les suivre un par un, ou historique expiré : ce que le
// cache croit de chaque boîte est à vérifier, sur toute sa première page. La boîte
// affichée est relue par applyChecks, les autres ensuite par prepareBoxes.
function recheckBoxes(accountId: MailAccountId): void {
  boxReads.set(accountId, { done: new Set(), size: PAGE_SIZE, isRunning: false })
}

// Prépare en arrière-plan celles des quatre boîtes pas encore lues (PLU-140),
// l'une après l'autre : un clic les affiche ensuite tout de suite. signal : celui
// de la liste affichée ; changer de boîte arrête la préparation, qui reprend une
// fois la nouvelle affichée. IMAP n'en a pas besoin : ses boîtes viennent déjà de
// son index local.
async function prepareBoxes(account: MailAccount, signal: AbortSignal): Promise<void> {
  const reads = boxReadsOf(account.id)
  if (account.service === 'imap' || reads.isRunning) return
  reads.isRunning = true
  try {
    const provider = providerFor(account, 'background')
    for (const folder of MAIL_CATEGORIES) {
      if (reads.done.has(folder)) continue
      const kept = keptBox(account.id, folder, reads.size)
      if (kept) {
        rememberInbox(account.id, wholeThreads(account.id, kept.threads))
        reads.done.add(folder)
        continue
      }
      const query = { accountId: account.id, folder, unreadOnly: false, search: '' }
      const since = readMark()
      const page = await provider.listThreads(threadQuery(query, null, reads.size), { signal })
      // Compte retiré ou à relire entre-temps.
      if (signal.aborted || boxReads.get(account.id) !== reads) return
      rememberInbox(account.id, page.threads)
      const isComplete = page.nextPageToken === null
      dropUnlisted(account, folder, page.threads, isComplete, since)
      if (isComplete || isFollowed(account)) {
        markListed(account, folder, page.threads, isComplete, since)
      }
      reads.done.add(folder)
    }
  } catch {
    // Abandonnée, ou refusée par le service : elle reprendra à la prochaine liste.
  } finally {
    reads.isRunning = false
  }
}

// Affiche la première page d'une boîte depuis le cache (PLU-70, PLU-140) : ses
// fils les plus récents gardés en mémoire ou enregistrés. Une boîte jamais lue en
// entier montre ceux que l'on connaît déjà, et se remplit ensuite. Rien pour une
// recherche, « Non lus » ou une autre boîte.
function showFromCache(query: MailListQuery, item: AccountListing): void {
  const account = getMailAccount(item.accountId)
  const folder = trackedFolder(query)
  if (!account || account.needsReconnect || folder === null) return
  item.threads = cachedFolder(account.id, folder, PAGE_SIZE)
  if (item.threads.length > 0 && isBoxListed(account.id, folder, PAGE_SIZE)) item.source = 'cached'
}

// Nouvelle liste d'une page. Elle répond dès qu'il y a quelque chose à montrer
// (le cache, ou les premiers fils trouvés), et la suite est envoyée à la page au
// fur et à mesure : un compte lent ne retient pas les autres (PLU-140). Une boîte que
// le cache suit s'affiche telle qu'il la connaît, puis on regarde seulement ce qui a
// changé (PLU-141). La lecture de la liste précédente est abandonnée.
async function listFor(page: Electron.WebContents, query: MailListQuery): Promise<MailList> {
  listings.get(page)?.abort.abort()
  const listing: Listing = {
    id: ++listingCount,
    query,
    accounts: queryAccounts(query).map((account) => ({
      accountId: account.id,
      threads: [],
      nextPageToken: null,
      pages: 0,
      error: null,
      source: 'new',
      reading: null,
      isChecking: false
    })),
    grouping: getSettings().mailGrouping,
    abort: new AbortController(),
    isAnswered: false
  }
  listings.set(page, listing)
  await Promise.all(
    listing.accounts.map(async (item) => {
      await mailCacheReady(item.accountId)
      item.isChecking = adoptKeptBox(query, item, 1)
      if (!item.isChecking) showFromCache(query, item)
    })
  )
  await new Promise<void>((resolve) => {
    const update = (): void => {
      if (listing.isAnswered) sendList(page, listing)
      else if (listing.accounts.some((item) => rowsOf(query, item).length > 0)) resolve()
    }
    const reads = listing.accounts.map(async (item) => {
      const account = getMailAccount(item.accountId)
      if (item.isChecking && account) {
        await checkAccounts([account], page)
        item.isChecking = false
        if (isMailCategory(query.folder)) void prepareBoxes(account, listing.abort.signal)
      } else {
        await loadAccount(listing, item, update)
      }
      update()
    })
    update()
    void Promise.all(reads).then(() => {
      resolve()
    })
  })
  listing.isAnswered = true
  return toMailList(listing)
}

// Fils suivants : la page suivante de chaque compte qui en a encore.
async function moreFor(page: Electron.WebContents): Promise<MailList> {
  const listing = listings.get(page)
  if (!listing) {
    return {
      listing: 0,
      version: ++listVersion,
      reading: null,
      threads: [],
      hasMore: false,
      errors: []
    }
  }
  const { signal } = listing.abort
  await Promise.all(
    listing.accounts.map(async (item) => {
      const account = getMailAccount(item.accountId)
      if (item.reading) await item.reading
      if (!account || item.nextPageToken === null || item.error !== null) return
      // La boîte vient du PC : la suite aussi, tant qu'il la connaît.
      if (item.nextPageToken === FROM_START) {
        if (adoptKeptBox(listing.query, item, item.pages + 1)) return
        item.pages += 1
        await loadAccount(listing, item)
        return
      }
      try {
        const provider = providerFor(account, 'list')
        const token = item.nextPageToken
        const since = readMark()
        const next = await readPages(provider, listing.query, item, token, PAGE_SIZE, { signal })
        item.threads = withRecent(listing.query, account.id, next, since)
        item.nextPageToken = next.nextPageToken
        item.pages += next.pages
      } catch (error) {
        if (!signal.aborted) item.error = failureKind(error)
      }
    })
  )
  return toMailList(listing)
}

// Changements depuis le dernier chargement : la liste relue, ou null si rien
// n'a changé. Les comptes connectés ou retirés depuis comptent comme un
// changement. Le regroupement a changé (par sujet, par personne) : les fils
// gardés sont regroupés tout de suite, sans rien demander à Gmail. Sinon, le
// même regard que la surveillance en continu (checkAccounts) : les autres
// pages reçoivent aussi les changements, et un nouveau mail est signalé.
async function refreshFor(page: Electron.WebContents): Promise<MailList | null> {
  const listing = listings.get(page)
  if (!listing) return null
  if (listing.grouping !== getSettings().mailGrouping) return toMailList(listing)
  const expected = queryAccounts(listing.query).map(({ id }) => id)
  const current = listing.accounts.map(({ accountId }) => accountId)
  if (expected.join() !== current.join()) return listFor(page, listing.query)
  const accounts = listing.accounts.flatMap(({ accountId }) => getMailAccount(accountId) ?? [])
  return (await checkAccounts(accounts, page)) ? toMailList(listing) : null
}

// ----- En direct (PLU-68) -----

// Nouveaux mails lus au plus à chaque regard sur un compte (leurs en-têtes,
// pour la notification) ; au-delà, ils ne sont pas signalés.
const MAX_NEW_MAILS = 10
// Le focus revenu sur Plume ne fait regarder un compte que si son dernier
// regard date d'au moins autant : passer d'une fenêtre à l'autre ne relance rien.
const FOCUS_CHECK_GAP_MS = 10 * 1000
// Hors ligne : le retour du réseau est guetté aussi souvent (net.isOnline,
// sans requête).
const ONLINE_POLL_MS = 5 * 1000
// Messages déjà signalés gardés en mémoire, et notifications affichées
// (gardées pour que leur clic arrive), au plus.
const MAX_SIGNALED = 500
const MAX_NOTIFICATIONS = 20
// Un minuteur part rarement pile à l'heure : un compte à moins d'une seconde
// de son tour est regardé tout de suite, et jamais deux minuteurs de suite à
// moins d'une seconde.
const TIMER_SLACK_MS = 1000
const MIN_WATCH_WAIT_MS = 1000

// Résultat d'un regard sur un compte : faut-il relire sa liste, ses fils
// changés, relus (PLU-70 ; null : sa liste est à relire en entier), et ses
// nouveaux mails.
interface AccountCheck {
  changed: boolean
  threads: Map<string, MailThread[] | null> | null
  mails: NewMail[]
}

// Regards sur un compte : heure du dernier, échecs de suite (le dernier
// parce que Gmail freinait : isRateLimited), et celui en cours.
interface AccountWatch {
  lastAt: number
  failures: number
  isRateLimited: boolean
  pending: Promise<AccountCheck> | null
}

const watches = new Map<MailAccountId, AccountWatch>()
// Messages déjà signalés (« compte/message ») : un message ne l'est qu'une fois.
const signaled = new Set<string>()
const notifications = new Set<Notification>()
let watchTimer: ReturnType<typeof setTimeout> | null = null
let onlineTimer: ReturnType<typeof setInterval> | null = null
let lastSoundAt = 0

function watchOf(id: MailAccountId): AccountWatch {
  let watch = watches.get(id)
  if (!watch) {
    watch = { lastAt: 0, failures: 0, isRateLimited: false, pending: null }
    watches.set(id, watch)
  }
  return watch
}

// Fenêtres de Plume pour lesquelles on surveille : celles qui ont des
// onglets, jamais en navigation privée.
function watchingWindows(): Electron.BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter(
    (window) => !window.isDestroyed() && getTabManager(window) !== null && !isPrivateWindow(window)
  )
}

// Pages de Plume Mail affichées (posées dans la zone des pages) d'une fenêtre
// visible, pas réduite ; focused : seulement dans la fenêtre au premier plan.
function shownMailPages(focused: boolean): Electron.WebContents[] {
  return watchingWindows()
    .filter((window) => window.isVisible() && !window.isMinimized())
    .filter((window) => !focused || window.isFocused())
    .flatMap((window) =>
      appPagesOf('mail', window).filter(
        (page) => (getTabManager(window)?.getShownPageBounds(page) ?? null) !== null
      )
    )
}

// Comptes surveillés : tous ceux qui ne sont pas à reconnecter.
function watchedAccounts(): MailAccount[] {
  return getMailAccounts().filter(({ needsReconnect }) => !needsReconnect)
}

// Comptes déjà regardés depuis le démarrage.
const lookedAt = new Set<MailAccountId>()
// Moment où un compte a envoyé un message, ou a cessé d'être suivi : les liens de ses
// conversations cherchés avant (transferts, fils liés) sont à revoir.
const linksChangedAt = new Map<MailAccountId, number>()

// Applique au cache les changements d'un compte depuis le dernier regard, même s'il
// date d'avant le démarrage (PLU-141, src/main/mail/mail-sync.ts). Les fils changés sont
// relus un par un, s'il n'y en a pas trop ; sinon, ou si le point est trop ancien, la
// liste est relue, et les mails gardés vérifiés. Rien n'est signalé au premier regard :
// seul ce qui arrive pendant que Plume est ouvert compte.
async function readChanges(account: MailAccount): Promise<AccountCheck> {
  await mailCacheReady(account.id)
  const provider = providerFor(account, 'background')
  const { changed, threads, added, isReset } = await syncChanges(
    provider,
    account.id,
    MAX_REFRESHED_THREADS
  )
  const isFirst = !lookedAt.has(account.id)
  lookedAt.add(account.id)
  if (isReset) recheckBoxes(account.id)
  // Au démarrage aussi : la vérification d'avant a pu être coupée.
  if (isReset || isFirst) void verifyThreads(provider, account.id).catch(() => undefined)
  if (isReset || added.some(({ labelIds }) => labelIds.includes('SENT'))) {
    linksChangedAt.set(account.id, Date.now())
  }
  scheduleReadAhead(account.id)
  // Les non lus du compte ne sont relus qu'après un changement (PLU-136).
  if (changed || threads === null) staleUnread.add(account.id)
  if (threads === null) {
    inboxThreads.delete(account.id)
  } else {
    forgetInbox(account.id, new Set(threads.keys()))
    rememberInbox(
      account.id,
      [...threads.values()].flatMap((pieces) => pieces ?? [])
    )
  }
  if (isFirst) return { changed, threads, mails: [] }
  const candidates = receivedMessages(added).slice(-MAX_NEW_MAILS)
  const read = await Promise.all(
    candidates.map(({ id }) => provider.incomingMessage(id).catch(() => null))
  )
  const name = account.name || account.email
  const mails = newMails(
    read.filter((message) => message !== null),
    account.email
  ).map((message) => ({ ...message, accountId: account.id, account: name }))
  return { changed, threads, mails }
}

// Un regard sur un compte, un seul à la fois : un second appel attend celui
// en cours. Les échecs de suite allongent le délai avant le suivant.
function checkAccount(account: MailAccount): Promise<AccountCheck> {
  const watch = watchOf(account.id)
  if (!watch.pending) {
    watch.lastAt = Date.now()
    watch.pending = readChanges(account)
      .then(
        (check) => {
          watch.failures = 0
          watch.isRateLimited = false
          return check
        },
        (error: unknown) => {
          watch.failures += 1
          watch.isRateLimited = failureKind(error) === 'rateLimited'
          throw error
        }
      )
      .finally(() => {
        watch.pending = null
      })
  }
  return watch.pending
}

// Applique à la liste d'une page le regard sur ses comptes : un compte qui a
// changé (ou qui était en erreur) est relu, seulement ses fils changés si
// c'est possible (PLU-70) ; un compte en échec garde ses fils et affiche
// l'erreur. Vrai si la liste a changé.
async function applyChecks(
  listing: Listing,
  results: ReadonlyMap<MailAccountId, AccountCheck | MailErrorKind>
): Promise<boolean> {
  const changes = await Promise.all(
    listing.accounts.map(async (item) => {
      const result = results.get(item.accountId)
      if (result === undefined) return false
      if (typeof result === 'string') {
        const isNew = item.error !== result
        item.error = result
        return isNew
      }
      if (!result.changed && item.error === null) return false
      const { query } = listing
      const folder = trackedFolder(query)
      if (result.threads !== null && folder !== null) {
        if (item.error === null) {
          item.threads = applyThreadChanges(item.threads, result.threads, folder, isFullyRead(item))
          return true
        }
        // Le réseau est revenu, et le cache a tout suivi.
        if (adoptKeptBox(query, item, Math.max(1, item.pages))) return true
      }
      await loadAccount(listing, item)
      return true
    })
  )
  return changes.some(Boolean)
}

// Regarde les changements de ces comptes, relit la liste de chaque page de
// Plume Mail qui les affiche et la lui envoie, même onglet caché (une page
// sans ces comptes relit seulement son nombre de non lus), puis signale les
// nouveaux mails. requester : la page qui a demandé ce regard, et attend sa
// liste en réponse ; renvoie vrai si sa liste a changé.
async function checkAccounts(
  accounts: readonly MailAccount[],
  requester: Electron.WebContents | null
): Promise<boolean> {
  const results = new Map<MailAccountId, AccountCheck | MailErrorKind>()
  await Promise.all(
    accounts
      .filter(({ needsReconnect }) => !needsReconnect)
      .map(async (account) => {
        try {
          results.set(account.id, await checkAccount(account))
        } catch (error) {
          results.set(account.id, failureKind(error))
        }
      })
  )
  const checks = [...results.values()].filter((result) => typeof result !== 'string')
  const anyChanged = checks.some(({ changed }) => changed)
  const pages = mailPages()
  const changedPages = await Promise.all(
    pages.map(async (page) => {
      const listing = listings.get(page)
      const changed = listing !== undefined && (await applyChecks(listing, results))
      if (page === requester) return changed
      if (!page.isDestroyed() && (changed || anyChanged)) {
        page.send(IPC_CHANNELS.mailListChanged, listing && changed ? toMailList(listing) : null)
      }
      return false
    })
  )
  for (const page of pages) {
    const open = openThreads.get(page)
    const result = results.get(open?.conversation.accountId ?? '')
    if (open && typeof result === 'object' && touches(result, open)) void recheckConversation(page)
  }
  // La pastille de la barre suit (PLU-69) : elle est relue après un
  // changement, ou si elle ne l'a encore jamais été.
  if (anyChanged || unread === null) void refreshUnread()
  signalNewMail(checks.flatMap(({ mails }) => mails))
  if ([...results.values()].includes('offline')) watchNetwork()
  return changedPages.some(Boolean)
}

// Vrai si un regard a trouvé un changement dans la conversation ouverte d'une page.
function touches(
  { changed, threads }: AccountCheck,
  { conversation: { threadIds } }: OpenConversation
): boolean {
  return changed && (threads === null || threadIds.some((id) => threads.has(threadOfPiece(id))))
}

// Signale les nouveaux mails d'un regard, chacun une fois : un seul son (le
// cadre de la fenêtre le joue) et, si on l'a activée, une notification. Rien
// pour un mail que la conversation ouverte montre déjà, à l'écran, fenêtre au
// premier plan : il s'y ajoute en bas, on le voit arriver.
function signalNewMail(mails: readonly NewMail[]): void {
  const fresh = mails.filter(({ accountId, id }) => {
    const key = `${accountId}/${id}`
    if (signaled.has(key)) return false
    signaled.add(key)
    return true
  })
  for (const key of [...signaled].slice(0, Math.max(0, signaled.size - MAX_SIGNALED))) {
    signaled.delete(key)
  }
  const windows = watchingWindows()
  if (fresh.length === 0 || windows.length === 0) return
  const onScreen = shownMailPages(true)
    .filter((page) => shownConversations.has(page))
    .flatMap((page) => openThreads.get(page)?.conversation ?? [])
  const unseen = fresh.filter(
    (mail) =>
      !onScreen.some(
        ({ accountId, threadIds }) =>
          accountId === mail.accountId &&
          threadIds.some((id) => threadOfPiece(id) === mail.threadId)
      )
  )
  const settings = getSettings()
  const now = Date.now()
  const alert = mailAlert(
    unseen,
    {
      sound: settings.mailSound,
      newsletterSound: settings.mailNewsletterSound,
      notifications: settings.mailNotifications
    },
    now,
    lastSoundAt
  )
  if (alert.sound) {
    lastSoundAt = now
    const window = windows.find((other) => other.isFocused()) ?? windows[0]
    window?.webContents.send(IPC_CHANNELS.mailNewMailSound, null)
  }
  if (alert.notify.length > 0) showMailNotification(alert.notify)
}

// Notification du système. Muette : le son est celui de Plume, s'il est
// activé. Windows décide de l'afficher (notifications de l'application,
// Assistant de concentration). Un clic met Plume au premier plan et ouvre la
// conversation ; plusieurs mails : Plume Mail, sur la liste.
function showMailNotification(mails: readonly NewMail[]): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({ ...notificationText(mails), silent: true })
  const forget = (): void => {
    notifications.delete(notification)
  }
  notification.on('click', () => {
    forget()
    openNewMail(mails.length === 1 ? (mails[0] ?? null) : null)
  })
  notification.on('close', forget)
  notifications.add(notification)
  for (const old of [...notifications].slice(0, -MAX_NOTIFICATIONS)) notifications.delete(old)
  notification.show()
}

// Clic sur la notification : la fenêtre qui a déjà Plume Mail (ou une autre)
// passe au premier plan, Plume Mail affiché (il sort de son icône), et la
// page ouvre la conversation du mail.
function openNewMail(mail: NewMail | null): void {
  const windows = watchingWindows()
  const window = windows.find((other) => appPagesOf('mail', other).length > 0) ?? windows[0]
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  const page = getTabManager(window)?.showMail() ?? null
  if (page && mail) {
    deliverAction(page, { type: 'openThread', accountId: mail.accountId, threadId: mail.threadId })
  }
}

// Regarde les comptes choisis par pick, puis prévoit le regard suivant.
async function watchNow(
  pick: (watch: AccountWatch, now: number, isShown: boolean) => boolean
): Promise<void> {
  if (watchingWindows().length > 0) {
    const now = Date.now()
    const isShown = shownMailPages(false).length > 0
    const due = watchedAccounts().filter(({ id }) => pick(watchOf(id), now, isShown))
    if (due.length > 0) await checkAccounts(due, null)
  }
  scheduleWatch()
}

// Prochain regard : quand le premier compte arrive à son tour (30 s, 60 s ou
// le délai après une erreur), au plus tard dans 30 s, pour suivre un onglet
// Plume Mail qui vient d'être affiché. Rien sans compte ni fenêtre.
function scheduleWatch(): void {
  if (watchTimer !== null) clearTimeout(watchTimer)
  watchTimer = null
  const accounts = watchedAccounts()
  if (accounts.length === 0 || watchingWindows().length === 0) return
  const now = Date.now()
  const isShown = shownMailPages(false).length > 0
  const wait = Math.min(
    MAIL_CHECK_SHOWN_MS,
    ...accounts.map(({ id }) => {
      const watch = watchOf(id)
      return watch.lastAt + checkDelay(isShown, watch.failures, watch.isRateLimited) - now
    })
  )
  watchTimer = setTimeout(
    () => {
      void watchNow(
        (watch, at, shown) =>
          at - watch.lastAt >=
          checkDelay(shown, watch.failures, watch.isRateLimited) - TIMER_SLACK_MS
      )
    },
    Math.max(MIN_WATCH_WAIT_MS, wait)
  )
}

// Hors ligne (selon le système) : le retour du réseau est guetté, sans
// requête, puis les comptes sont regardés tout de suite. Seul un vrai retour
// relance un regard : une erreur avec le réseau présent suit les délais
// d'attente, sans boucle.
function watchNetwork(): void {
  if (onlineTimer !== null || net.isOnline()) return
  onlineTimer = setInterval(() => {
    if (!net.isOnline()) return
    if (onlineTimer !== null) clearInterval(onlineTimer)
    onlineTimer = null
    void watchNow(() => true)
  }, ONLINE_POLL_MS)
}

// Identifiant de message utilisable dans une recherche Gmail (rfc822msgid:) :
// sans espace, guillemet, parenthèse ni accolade.
const isSearchableMessageId = (id: string): boolean => /^[^\s"(){}<>]+@[^\s"(){}<>]+$/.test(id)

// Fils d'origine d'une conversation (PLU-65) : le premier message d'un de ses
// fils cite (In-Reply-To, References) un Message-ID qu'aucun fil lu ne
// contient, par exemple un fil hors de la liste chargée (recherche,
// « Envoyés »). Il est cherché dans le compte (rfc822msgid:), au plus
// MAX_ORIGIN_SEARCHES fois, en remontant une chaîne de changements d'objet.
// Une recherche qui échoue arrête là, sans erreur (onFailure est prévenu).
async function originThreads(
  provider: MailProvider,
  summaries: readonly MailThread[],
  onFailure: () => void
): Promise<MailThread[]> {
  const found: MailThread[] = []
  const searched = new Set<string>()
  for (let searches = 0; searches < MAX_ORIGIN_SEARCHES; searches++) {
    const all = [...summaries, ...found]
    const known = new Set(all.flatMap(({ messageIds }) => messageIds))
    const missing = all
      .flatMap(({ citedIds }) => citedIds)
      .find((id) => !known.has(id) && !searched.has(id) && isSearchableMessageId(id))
    if (missing === undefined) break
    searched.add(missing)
    try {
      const page = await provider.listThreads({
        labelIds: [],
        category: null,
        search: `rfc822msgid:${missing}`,
        pageToken: null,
        pageSize: 1
      })
      const ids = new Set(all.map(({ id }) => id))
      found.push(...page.threads.filter(({ id }) => !ids.has(id)))
    } catch {
      onFailure()
      break
    }
  }
  return found
}

// Fils du compte à ajouter à une conversation, qui vont avec elle (mêmes
// critères que la liste) sans y être encore : ses fils d'origine cités par
// les en-têtes de réponse (originThreads), et ceux du même objet, par exemple
// un fil plus ancien pas encore chargé dans la liste. Une recherche qui
// échoue n'empêche pas d'ouvrir la conversation. candidates : tous les fils
// trouvés, ceux qui vont avec elle ou non (parmi eux, ses transferts, PLU-67).
async function linkedThreads(
  provider: MailProvider,
  contents: readonly ThreadContent[],
  onFailure: () => void
): Promise<{ ids: string[]; candidates: MailThread[] }> {
  const summaries = contents.map(({ summary }) => summary)
  const [first] = summaries
  const subject = normalizeSubject(first?.subject ?? '')
    .replace(/"/g, ' ')
    .trim()
  if (!first || summaries.some(({ isNewsletter }) => isNewsletter)) {
    return { ids: [], candidates: [] }
  }
  const known = new Set(summaries.map(({ id }) => id))
  const [origins, sameSubject] = await Promise.all([
    originThreads(provider, summaries, onFailure),
    subject === ''
      ? []
      : provider
          .listThreads({
            labelIds: [],
            category: null,
            search: `subject:"${subject}"`,
            pageToken: null,
            pageSize: LINKED_SEARCH_SIZE
          })
          .then(
            ({ threads }) => threads,
            () => {
              onFailure()
              return []
            }
          )
  ])
  const candidates = [...new Map([...origins, ...sameSubject].map((t) => [t.id, t])).values()]
  const groups = groupThreads([
    ...summaries,
    ...candidates.filter(({ id }) => !known.has(id))
  ]).filter(({ threadIds }) => threadIds.some((id) => known.has(id)))
  return {
    ids: [...new Set(groups.flatMap(({ threadIds }) => threadIds))].filter((id) => !known.has(id)),
    candidates
  }
}

// Lit des fils en entier ; ceux qui n'ont pas pu l'être (supprimés
// entre-temps…) sont laissés de côté. Erreur si aucun n'a pu être lu ; isStrict : dès
// que l'un d'eux échoue sans être supprimé. withCopies : ceux que le PC a en entier
// viennent de lui, même pas encore vérifiés (PLU-141).
async function readThreads(
  provider: MailProvider,
  threadIds: readonly string[],
  { isStrict = false, withCopies = false } = {}
): Promise<ThreadContent[]> {
  const results = await Promise.allSettled(
    threadIds.map(async (id) => {
      const copy = withCopies ? provider.kept?.keptThread(id) : null
      return copy?.isComplete ? copy.content : await provider.readThread(id)
    })
  )
  const contents = results.flatMap((result) =>
    result.status === 'fulfilled' ? [result.value] : []
  )
  const failures = results.flatMap((result): unknown[] =>
    result.status === 'rejected' ? [result.reason] : []
  )
  const failure = failures.find((reason) => !isGone(reason)) ?? failures[0]
  if (failures.length > 0 && (contents.length === 0 || (isStrict && !isGone(failure)))) {
    throw failure
  }
  return contents
}

// Messages des fils lus, par date et sans doublon, avec les en-têtes de
// réponse de chacun. Un message dont les en-têtes In-Reply-To ou References
// citent un autre message de la conversation est une réponse (isReply) : s'il
// change d'objet, la page l'annonce (PLU-65).
function mergedMessages(contents: readonly ThreadContent[]): {
  messages: MailMessage[]
  replyHeaders: Map<string, ReplyHeaders>
} {
  const replyHeaders = new Map(contents.flatMap((content) => [...content.replyHeaders]))
  const merged = mergeMessages(
    contents.flatMap(({ conversation }) => conversation.messages),
    ({ id }) => replyHeaders.get(id)?.messageId ?? ''
  )
  const known = new Set(
    merged.flatMap(({ id }) => messageIdsOf(replyHeaders.get(id)?.messageId ?? ''))
  )
  const messages = merged.map((message) => {
    const headers = replyHeaders.get(message.id)
    const cited = messageIdsOf(`${headers?.inReplyTo ?? ''} ${headers?.references ?? ''}`)
    return { ...message, isReply: cited.some((id) => known.has(id)) }
  })
  return { messages, replyHeaders }
}

// Lignes « Tu as transféré ce message à Paul → » (PLU-67) : parmi les
// fils connus (candidates), les transferts qui ne sont pas dans la
// conversation et dont le premier message cite (In-Reply-To, puis
// References) un de ses messages. Une ligne par transfert, dans l'ordre.
function forwardLines(
  account: MailAccount,
  messages: readonly MailMessage[],
  replyHeaders: ReadonlyMap<string, ReplyHeaders>,
  shown: ReadonlySet<string>,
  candidates: readonly MailThread[]
): MailForwardLine[] {
  const own = account.email.toLowerCase()
  const byMessageId = new Map(
    messages.flatMap(({ id }) =>
      messageIdsOf(replyHeaders.get(id)?.messageId ?? '').map((messageId) => [messageId, id])
    )
  )
  const lines = new Map<string, MailForwardLine>()
  for (const candidate of candidates) {
    if (!candidate.isForward || candidate.accountId !== account.id) continue
    if (shown.has(candidate.id) || lines.has(candidate.id)) continue
    const [inReplyTo, ...references] = candidate.citedIds
    const original = [inReplyTo, ...references.reverse()]
      .map((id) => (id === undefined ? undefined : byMessageId.get(id)))
      .find((id) => id !== undefined)
    if (original === undefined) continue
    const forwarder = candidate.firstSender
    lines.set(candidate.id, {
      messageId: original,
      isOwn: forwarder === own,
      by: candidate.senders[0] ?? '',
      to: candidate.forwardTo
        .filter((address) => ![own, forwarder].includes(emailAddress(address)))
        .map(displayName),
      date: candidate.firstDate,
      target: candidate
    })
  }
  return [...lines.values()].sort((a, b) => a.date - b.date)
}

// Deux premières lignes du nouveau texte d'un message (carte « Mail d'origine »).
function excerptOf(message: MailMessage): string {
  const text = message.text.trim() !== '' ? message.text : plainText(message.html)
  return newText(textLines(text))
    .map(lineText)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, 2)
    .join('\n')
}

// Carte « Mail d'origine » (PLU-67) d'une conversation qui commence par un
// transfert ; null sinon. L'original est cherché d'abord par les en-têtes de
// réponse du transfert (dans les autres morceaux de son fil Gmail, puis dans
// le compte : rfc822msgid:), puis par son bloc « Message transféré » (même
// expéditeur, même objet, même date à quelques minutes près). Introuvable
// (transféré par quelqu'un d'autre), la carte reste, sans lien. Une
// recherche qui échoue n'empêche pas d'ouvrir la conversation (onFailure est prévenu).
async function originCard(
  provider: MailProvider,
  contents: readonly ThreadContent[],
  messages: readonly MailMessage[],
  replyHeaders: ReadonlyMap<string, ReplyHeaders>,
  onFailure: () => void
): Promise<MailOriginCard | null> {
  const [first] = messages
  if (!first) return null
  const text = first.text.trim() !== '' ? first.text : plainText(first.html)
  if (!isForwardMessage(first.subject, text)) return null
  const block = parseForwarded(text, isForwardSubject(first.subject))
  const shown = new Set(messages.map(({ id }) => id))
  const headers = replyHeaders.get(first.id)
  const cited = citedOrder(headers?.inReplyTo ?? '', headers?.references ?? '')
  // Les messages des autres morceaux du même fil Gmail, par Message-ID.
  const nearby = new Map<string, { message: MailMessage; thread: MailThread }>()
  for (const content of contents) {
    for (const message of content.others) {
      const thread = content.pieces.find(({ id }) => id === content.pieceOf.get(message.id))
      if (!thread) continue
      for (const id of messageIdsOf(content.replyHeaders.get(message.id)?.messageId ?? '')) {
        nearby.set(id, { message, thread })
      }
    }
  }
  const card = (
    found: { from: string; subject: string; date: number; excerpt: string } | null,
    link: MailOriginCard['link']
  ): MailOriginCard | null => {
    if (!found && !block) return null
    return {
      forwardId: first.id,
      from: found?.from ?? block?.from ?? '',
      subject: found?.subject ?? block?.subject ?? '',
      date: found?.date ?? block?.date ?? 0,
      excerpt: found?.excerpt ?? block?.excerpt.join('\n') ?? '',
      link
    }
  }
  const near = cited.map((id) => nearby.get(id)).find((item) => item !== undefined)
  if (near) {
    return card(
      { ...near.message, excerpt: excerptOf(near.message) },
      { thread: near.thread, messageId: near.message.id }
    )
  }
  try {
    const searchable = cited.filter(isSearchableMessageId).slice(0, MAX_FORWARDED_ID_SEARCHES)
    for (const id of searchable) {
      const [found] = (await provider.findMessages(`rfc822msgid:${id}`, 1)).filter(
        (message) => !shown.has(message.id)
      )
      if (found) {
        return card(
          { ...found, excerpt: found.snippet },
          { thread: found.thread, messageId: found.id }
        )
      }
    }
    const search = block ? forwardedSearch(block) : null
    if (block && search !== null) {
      const found = (await provider.findMessages(search, FORWARDED_SEARCH_SIZE)).find(
        (message) => !shown.has(message.id) && matchesForwarded(block, message)
      )
      if (found) {
        return card(
          { ...found, excerpt: found.snippet },
          { thread: found.thread, messageId: found.id }
        )
      }
    }
  } catch {
    // Hors ligne… : la carte, sans lien.
    onFailure()
  }
  return card(null, null)
}

// Fils connus d'une page pour un compte (liste chargée) : on y cherche les
// transferts des messages d'une conversation.
function listedThreads(page: Electron.WebContents, accountId: MailAccountId): MailThread[] {
  return (listings.get(page)?.accounts ?? [])
    .filter((item) => item.accountId === accountId)
    .flatMap(({ threads }) => threads)
}

// Désabonnement possible de chaque message (PLU-79), d'après ses en-têtes,
// avec la date d'un désabonnement déjà demandé de la même lettre.
function withUnsubscribe(
  accountId: MailAccountId,
  messages: readonly MailMessage[],
  replyHeaders: ReadonlyMap<string, ReplyHeaders>
): MailMessage[] {
  return messages.map((message) => {
    const headers = replyHeaders.get(message.id)
    if (!headers) return message
    const action = unsubscribeAction(headers.listUnsubscribe, headers.listUnsubscribePost)
    const offer = unsubscribeOffer(
      action,
      { isOwn: message.isOwn, isUnverified: message.isUnverified, isSpam: headers.isSpam },
      action ? unsubscribedAt(accountId, unsubscribeKey(headers.listId, message.from)) : null
    )
    return offer ? { ...message, unsubscribe: offer } : message
  })
}

// Conversation remise à la page : les messages de ses fils lus (mergedMessages),
// les transferts de ses messages trouvés parmi les fils connus (les autres
// morceaux de ses fils Gmail, la liste chargée, candidates) et la carte du
// mail d'origine (origin). La page ne peut ensuite demander que leurs pièces,
// et ne répondre qu'à eux.
function showConversation(
  page: Electron.WebContents,
  account: MailAccount,
  requested: readonly string[],
  contents: readonly ThreadContent[],
  hasOlder: boolean,
  candidates: readonly MailThread[] = [],
  origin: MailOriginCard | null = null
): MailConversation {
  const merged = mergedMessages(contents)
  const { replyHeaders } = merged
  const messages = withUnsubscribe(account.id, merged.messages, replyHeaders)
  const shown = new Set(contents.map(({ summary }) => summary.id))
  const conversation: MailConversation = {
    accountId: account.id,
    threadIds: [...contents]
      .sort((a, b) => b.summary.date - a.summary.date)
      .map(({ summary }) => summary.id),
    subject: messages[0]?.subject ?? '',
    messages,
    hasOlder,
    forwards: forwardLines(account, messages, replyHeaders, shown, [
      ...contents.flatMap(({ pieces }) => pieces),
      ...listedThreads(page, account.id),
      ...candidates
    ]),
    origin
  }
  const sources = contents.flatMap((content) => content.sources)
  openParts.set(
    page,
    new Map(
      sources.map((source) => [partKey(account.id, source.messageId, source.part.partId), source])
    )
  )
  const pieceOf = new Map(contents.flatMap((content) => [...content.pieceOf]))
  openThreads.set(page, { requested, conversation, replyHeaders, pieceOf })
  shownConversations.add(page)
  return conversation
}

// Marque des fils (ou des morceaux de fil) comme lus chez Google, sans faire
// attendre la page.
function markThreadsRead(
  page: Electron.WebContents,
  account: MailAccount,
  provider: MailProvider,
  threadIds: readonly string[]
): void {
  for (const threadId of threadIds) {
    const local = startLocally(page, account.id, threadId, (thread) =>
      applyThreadAction(thread, 'read')
    )
    void finishLocally(page, local, () => modifyThread(provider, threadId, 'read')).catch(
      () => undefined
    )
  }
}

// Fils qui viennent d'être lus : ceux qui avaient du non lu sont marqués comme lus.
function markRead(
  page: Electron.WebContents,
  account: MailAccount,
  provider: MailProvider,
  contents: readonly ThreadContent[]
): void {
  const unread = contents.filter(({ unread }) => unread).map(({ summary }) => summary.id)
  markThreadsRead(page, account, provider, unread)
}

// ----- Conversation gardée sur le PC (PLU-141) -----

// Ce qu'une conversation a trouvé ailleurs que dans les fils demandés, gardé avec
// chacun d'eux : les fils liés (ids), les transferts de ses messages (candidates) et
// son original (origin). of : les fils demandés ; at : le moment de la recherche.
interface ConversationLinks {
  of: string[]
  ids: string[]
  candidates: MailThread[]
  origin: MailOriginCard | null
  at: number
}

// Conversation lue : ses fils, et ce qui les accompagne.
interface LoadedConversation {
  contents: ThreadContent[]
  candidates: MailThread[]
  origin: MailOriginCard | null
}

// Liens gardés d'un fil, par morceau (un fil découpé a plusieurs conversations).
const linksOf = (accountId: MailAccountId, id: string): Record<string, ConversationLinks> =>
  (keptLinks(accountId, threadOfPiece(id)) ?? {}) as Record<string, ConversationLinks>

// Liens de ces fils ; null si l'un d'eux ne faisait pas partie de la recherche.
function linksFor(
  accountId: MailAccountId,
  threadIds: readonly string[]
): ConversationLinks | null {
  for (const id of threadIds) {
    const links = linksOf(accountId, id)[id]
    const known = new Set([...(links?.of ?? []), ...(links?.ids ?? [])])
    if (links && threadIds.every((other) => known.has(other))) return links
  }
  return null
}

const areLinksFresh = (accountId: MailAccountId, links: ConversationLinks | null): boolean =>
  links !== null &&
  Date.now() - links.at < LINKS_FRESH_MS &&
  links.at > (linksChangedAt.get(accountId) ?? 0)

// Conversation telle que le PC la garde, sans rien demander au service ; null s'il n'en
// a rien. isComplete : tous les messages des fils demandés y sont.
function keptConversation(
  account: MailAccount,
  provider: MailProvider,
  threadIds: readonly string[]
): (LoadedConversation & { isComplete: boolean }) | null {
  const { kept } = provider
  if (!kept) return null
  const copies = threadIds.map((id) => kept.keptThread(id))
  const contents = copies.flatMap((copy) => (copy ? [copy.content] : []))
  if (contents.length === 0) return null
  const links = linksFor(account.id, threadIds)
  const linked = (links?.ids ?? [])
    .filter((id) => !threadIds.includes(id))
    .flatMap((id) => kept.keptThread(id)?.content ?? [])
  return {
    contents: [...contents, ...linked],
    candidates: links?.candidates ?? [],
    origin: links?.origin ?? null,
    isComplete: copies.every((copy) => copy?.isComplete === true)
  }
}

// Lit une conversation : ses fils (readThreads), les fils liés trouvés par en-têtes de
// réponse ou par objet, et la carte de son original. Ces recherches ne sont refaites
// que si elles ont pu changer ; si l'une échoue, ce qu'on avait trouvé avant reste.
async function loadConversation(
  account: MailAccount,
  provider: MailProvider,
  threadIds: readonly string[],
  isStrict: boolean
): Promise<LoadedConversation> {
  const requested = await readThreads(provider, threadIds, { isStrict })
  const previous = provider.kept ? linksFor(account.id, threadIds) : null
  const readLinked = (ids: readonly string[]): Promise<ThreadContent[]> =>
    ids.length === 0
      ? Promise.resolve([])
      : readThreads(provider, ids, { isStrict }).catch((error: unknown) => {
          if (isStrict && !isGone(error)) throw error
          return []
        })
  if (previous && areLinksFresh(account.id, previous)) {
    const ids = previous.ids.filter((id) => !threadIds.includes(id))
    const { candidates, origin } = previous
    return { contents: [...requested, ...(await readLinked(ids))], candidates, origin }
  }
  const at = Date.now()
  const searches = { isFailed: false }
  const onFailure = (): void => {
    searches.isFailed = true
  }
  const linked = await linkedThreads(provider, requested, onFailure)
  const contents = [...requested, ...(await readLinked(linked.ids))]
  const { messages, replyHeaders } = mergedMessages(contents)
  const origin = await originCard(provider, contents, messages, replyHeaders, onFailure)
  if (searches.isFailed && previous) {
    const known = new Set(contents.map(({ summary }) => summary.id))
    const missing = await readLinked(previous.ids.filter((id) => !known.has(id)))
    return {
      contents: [...contents, ...missing],
      candidates: [...linked.candidates, ...previous.candidates],
      origin: previous.origin ?? origin
    }
  }
  if (!searches.isFailed && provider.kept) {
    const links: ConversationLinks = {
      of: [...threadIds],
      ids: linked.ids,
      candidates: linked.candidates.filter(({ isForward }) => isForward),
      origin,
      at
    }
    for (const id of threadIds) {
      keepLinks(account.id, threadOfPiece(id), { ...linksOf(account.id, id), [id]: links })
    }
  }
  return { contents, candidates: linked.candidates, origin }
}

// Ce qui se voit d'une conversation : deux versions qui le partagent sont les mêmes.
// Le contenu d'un message reçu ne change pas, son identifiant suffit.
const conversationKey = (conversation: MailConversation): string =>
  JSON.stringify([
    [...conversation.threadIds].sort(),
    conversation.messages.map(({ id, isReply, unsubscribe }) => [id, isReply, unsubscribe]),
    conversation.hasOlder,
    conversation.forwards.map(({ messageId, target }) => [messageId, target.id]),
    conversation.origin && [conversation.origin.forwardId, conversation.origin.link?.messageId]
  ])

// Relit la conversation ouverte d'une page, chez le service pour ce qui a changé, et la
// lui envoie si elle n'est plus la même ; null : elle a été supprimée. Une lecture qui
// échoue ne change rien à ce qui est affiché.
async function recheckConversation(page: Electron.WebContents): Promise<void> {
  const open = openThreads.get(page)
  if (!open || !shownConversations.has(page)) return
  const { accountId } = open.conversation
  const account = getMailAccount(accountId)
  if (!account) return
  const count = openCounts.get(page)
  const isCurrent = (): boolean =>
    !page.isDestroyed() &&
    openCounts.get(page) === count &&
    openThreads.get(page) === open &&
    shownConversations.has(page)
  const send = (conversation: MailConversation | null): void => {
    const { threadIds } = open.conversation
    const change: MailConversationChange = { accountId, threadIds, conversation }
    page.send(IPC_CHANNELS.mailConversationChanged, change)
  }
  const provider = providerFor(account)
  const people = openPeople.get(page)
  try {
    let contents: ThreadContent[]
    let next: MailConversation
    if (people) {
      contents = await readThreads(provider, [...people.contents.keys()], { isStrict: true })
      if (!isCurrent()) return
      people.contents = new Map(contents.map((content) => [content.summary.id, content]))
      next = showPeople(page, account, people)
    } else {
      const loaded = await loadConversation(account, provider, open.requested, true)
      if (!isCurrent()) return
      contents = loaded.contents
      const { candidates, origin } = loaded
      next = showConversation(page, account, open.requested, contents, false, candidates, origin)
    }
    markRead(page, account, provider, contents)
    if (conversationKey(next) !== conversationKey(open.conversation)) send(next)
  } catch (error) {
    if (isGone(error) && isCurrent()) send(null)
  }
}

// La conversation affichée vient du PC : on regarde derrière si elle a changé (le
// regard relit celle qu'il trouve changée, checkAccounts), puis on relit ce qu'il ne
// suffit pas à vérifier.
async function verifyConversation(
  page: Electron.WebContents,
  account: MailAccount,
  threadIds: readonly string[],
  isCurrent: () => boolean
): Promise<void> {
  await checkAccounts([account], null)
  if (!isCurrent()) return
  const isUnsure = threadIds.some((id) => !cachedThread(account.id, threadOfPiece(id))?.isChecked)
  const hasLinks =
    openPeople.has(page) || areLinksFresh(account.id, linksFor(account.id, threadIds))
  if (isUnsure || !hasLinks) await recheckConversation(page)
}

// Garde en arrière-plan les images intégrées de ces fils, pour les revoir hors ligne.
async function keepInlineImages(
  account: MailAccount,
  contents: readonly ThreadContent[]
): Promise<void> {
  if (!isFollowed(account) || !(await canKeepMails())) return
  const images = contents
    .flatMap(({ sources }) => sources)
    .filter(
      ({ messageId, part, data }) =>
        data === null && isKeptImage(part) && !keptImage(account.id, messageId, part.partId)
    )
    .slice(0, MAX_KEPT_IMAGES)
  for (const source of images) await readPart(account.id, source, 'background')
}

// Conversation remise à la page : elle compte comme ouverte, et ses non lus sont lus.
function openLoaded(
  page: Electron.WebContents,
  account: MailAccount,
  provider: MailProvider,
  requested: readonly string[],
  { contents, candidates, origin }: LoadedConversation
): MailResult<MailConversation> {
  markRead(page, account, provider, contents)
  for (const { summary } of contents) markOpened(account.id, threadOfPiece(summary.id))
  void keepInlineImages(account, contents).catch(() => undefined)
  const value = showConversation(page, account, requested, contents, false, candidates, origin)
  return { ok: true, value }
}

// Conversation ouverte par une page : les messages de tous ses fils (et des
// fils liés trouvés par en-têtes de réponse ou par objet), par date et sans
// doublon, les transferts de ses messages et, si elle commence par un
// transfert, la carte de son original. S'il restait du non lu, ses fils sont
// marqués comme lus. Déjà gardée sur le PC, elle s'affiche tout de suite, et se
// vérifie derrière (PLU-141).
async function conversationFor(
  page: Electron.WebContents,
  ref: MailConversationRef
): Promise<MailResult<MailConversation>> {
  const count = (openCounts.get(page) ?? 0) + (ref.keepOlder ? 0 : 1)
  openCounts.set(page, count)
  const isCurrent = (): boolean => openCounts.get(page) === count
  if (ref.byPeople) return peopleConversationFor(page, ref, isCurrent)
  const account = getMailAccount(ref.accountId)
  if (!account) return { ok: false, error: 'unknown' }
  const provider = providerFor(account)
  openPeople.delete(page)
  await mailCacheReady(account.id)
  if (!isCurrent()) return { ok: false, error: 'unknown' }
  const kept = keptConversation(account, provider, ref.threadIds)
  if (kept?.isComplete) {
    void verifyConversation(page, account, ref.threadIds, isCurrent).catch(() => undefined)
    return openLoaded(page, account, provider, ref.threadIds, kept)
  }
  try {
    const loaded = await loadConversation(account, provider, ref.threadIds, false)
    if (!isCurrent()) return { ok: false, error: 'unknown' }
    return openLoaded(page, account, provider, ref.threadIds, loaded)
  } catch (error) {
    // Hors ligne : ce que le PC en a, même s'il manque un message.
    if (kept && isCurrent() && !isGone(error)) {
      return openLoaded(page, account, provider, ref.threadIds, kept)
    }
    return { ok: false, error: failureKind(error) }
  }
}

// ----- Mails lus d'avance (PLU-141) -----

// Comptes en attente de lecture, ou en cours ; fils qui n'ont pas pu l'être.
const readAheadTimers = new Map<MailAccountId, ReturnType<typeof setTimeout>>()
const readingAhead = new Set<MailAccountId>()
const unreadable = new Set<string>()

function scheduleReadAhead(accountId: MailAccountId): void {
  if (readAheadTimers.has(accountId) || readingAhead.has(accountId)) return
  readAheadTimers.set(
    accountId,
    setTimeout(() => {
      readAheadTimers.delete(accountId)
      void readAhead(accountId)
    }, READ_AHEAD_DELAY_MS)
  )
}

// Lit d'avance les mails qui ont le plus de chances d'être ouverts, un petit lot à la
// fois, en dernier dans la file du compte : ils s'ouvriront sans attendre. Ni pièce
// jointe, ni image distante.
async function readAhead(accountId: MailAccountId): Promise<void> {
  const account = getMailAccount(accountId)
  if (!account || account.needsReconnect || !isFollowed(account) || !net.isOnline()) return
  if (readingAhead.has(accountId) || !(await canKeepMails())) return
  const listed = cachedFolder(accountId, 'primary', READ_AHEAD_THREADS)
  const ids = [...listed.filter(({ unread }) => unread), ...listed.filter(({ unread }) => !unread)]
    .map(({ id }) => id)
    .filter((id) => !unreadable.has(`${accountId}/${id}`))
  const missing = ids.filter((id) => !hasKeptContents(accountId, threadOfPiece(id)))
  if (missing.length === 0) return
  readingAhead.add(accountId)
  const provider = providerFor(account, 'background')
  try {
    for (const id of missing.slice(0, READ_AHEAD_BATCH)) {
      try {
        await keepInlineImages(account, [await provider.readThread(id)])
        // Lu, mais pas gardé (trop vieux, disque plein) : inutile d'y revenir.
        if (!hasKeptContents(accountId, threadOfPiece(id))) unreadable.add(`${accountId}/${id}`)
      } catch (error) {
        // Hors ligne, ou Gmail freine : plus tard.
        if (failureKind(error) !== 'unknown') return
        unreadable.add(`${accountId}/${id}`)
      }
    }
  } finally {
    readingAhead.delete(accountId)
  }
  if (missing.length > READ_AHEAD_BATCH) scheduleReadAhead(accountId)
}

const hasOlder = (people: PeopleConversation): boolean =>
  people.pending.length > 0 || people.search !== null

// Lit environ PEOPLE_PAGE_MESSAGES messages de plus d'une conversation « Par
// personne », du plus récent au plus ancien : les fils connus pas encore lus,
// puis, quand il n'y en a plus, la page suivante de la recherche Gmail des
// mêmes personnes (seuls ses fils de même clé comptent). Erreur si rien n'a
// pu être lu alors qu'il restait des fils. Ceux que le PC garde viennent de lui
// (PLU-141).
async function readOlder(
  provider: MailProvider,
  people: PeopleConversation
): Promise<ThreadContent[]> {
  const options = { withCopies: true }
  const read: ThreadContent[] = []
  let count = 0
  let searches = 0
  while (count < PEOPLE_PAGE_MESSAGES) {
    if (people.pending.length > 0) {
      const batch = people.pending.splice(0, PEOPLE_READ_BATCH)
      const contents = await readThreads(provider, batch, options).catch((error: unknown) => {
        if (read.length === 0) throw error
        return []
      })
      for (const content of contents) people.contents.set(content.summary.id, content)
      read.push(...contents)
      count += contents.reduce((sum, { conversation }) => sum + conversation.messages.length, 0)
      continue
    }
    if (people.search === null || searches >= PEOPLE_SEARCH_PAGES) break
    searches++
    const result = await provider.listThreads({
      labelIds: [],
      category: null,
      search: people.search,
      pageToken: people.pageToken,
      pageSize: PEOPLE_SEARCH_SIZE
    })
    people.pending.push(
      ...result.threads
        .filter(({ id }) => !people.contents.has(id) && !people.pending.includes(id))
        .filter((thread) => peopleKey(thread) === people.key)
        .map(({ id }) => id)
    )
    people.pageToken = result.nextPageToken
    if (result.nextPageToken === null) people.search = null
  }
  return read
}

// Conversation « Par personne » : les fils les plus récents de la ligne
// d'abord, les autres attendent « Messages plus anciens ». keepOlder (nouveau
// message pendant la lecture) : les fils déjà lus restent, les plus récents
// sont relus.
async function peopleConversationFor(
  page: Electron.WebContents,
  ref: MailConversationRef,
  isCurrent: () => boolean
): Promise<MailResult<MailConversation>> {
  const account = getMailAccount(ref.accountId)
  if (!account) return { ok: false, error: 'unknown' }
  const provider = providerFor(account)
  const previous = ref.keepOlder ? openPeople.get(page) : undefined
  if (!ref.keepOlder) openPeople.delete(page)
  await mailCacheReady(account.id)
  try {
    // Les fils de la ligne, lus du plus récent au plus ancien (sans recherche).
    const row: PeopleConversation = {
      accountId: account.id,
      key: '',
      contents: new Map(),
      pending: [...ref.threadIds],
      search: null,
      pageToken: null
    }
    const fresh = await readOlder(provider, row)
    const [first] = fresh
    if (!first) return { ok: false, error: 'unknown' }
    const key = peopleKey(first.summary)
    const kept = previous?.accountId === account.id && previous.key === key ? previous : null
    // Une autre conversation s'est ouverte entre-temps : celle-ci n'a plus cours.
    if (!isCurrent() || (ref.keepOlder && (!kept || openPeople.get(page) !== kept))) {
      return { ok: false, error: 'unknown' }
    }
    const people: PeopleConversation = kept ?? {
      accountId: account.id,
      key,
      contents: new Map(),
      pending: [],
      search: peopleSearch(key),
      pageToken: null
    }
    for (const content of fresh) people.contents.set(content.summary.id, content)
    // Les fils de la ligne pas encore lus passent avant ceux déjà connus.
    people.pending = [...new Set([...row.pending, ...people.pending])].filter(
      (id) => !people.contents.has(id)
    )
    openPeople.set(page, people)
    markRead(page, account, provider, fresh)
    // Ouvrir la ligne la lit tout entière : ses fils non lus pas encore
    // affichés (plus anciens) sont marqués comme lus aussi, sinon elle
    // redeviendrait non lue à la prochaine actualisation.
    if (!ref.keepOlder) {
      const listed = listings.get(page)?.accounts.flatMap(({ threads }) => threads) ?? []
      const unread = listed.filter(
        (thread) =>
          thread.accountId === account.id && thread.unread && row.pending.includes(thread.id)
      )
      markThreadsRead(
        page,
        account,
        provider,
        unread.map(({ id }) => id)
      )
    }
    for (const { summary } of fresh) markOpened(account.id, threadOfPiece(summary.id))
    void keepInlineImages(account, fresh).catch(() => undefined)
    if (!ref.keepOlder && isFollowed(account)) {
      const ids = fresh.map(({ summary }) => summary.id)
      void verifyConversation(page, account, ids, isCurrent).catch(() => undefined)
    }
    return { ok: true, value: showPeople(page, account, people) }
  } catch (error) {
    return { ok: false, error: failureKind(error) }
  }
}

const showPeople = (
  page: Electron.WebContents,
  account: MailAccount,
  people: PeopleConversation
): MailConversation => {
  const contents = [...people.contents.values()]
  return showConversation(page, account, [...people.contents.keys()], contents, hasOlder(people))
}

// « Messages plus anciens » de la conversation « Par personne » ouverte :
// elle revient tout entière, avec ses messages plus anciens.
async function olderMessagesFor(page: Electron.WebContents): Promise<MailResult<MailConversation>> {
  const people = openPeople.get(page)
  const account = people ? getMailAccount(people.accountId) : undefined
  if (!people || !account) return { ok: false, error: 'unknown' }
  const provider = providerFor(account)
  const count = openCounts.get(page)
  try {
    const older = await readOlder(provider, people)
    if (openPeople.get(page) !== people || openCounts.get(page) !== count) {
      return { ok: false, error: 'unknown' }
    }
    markRead(page, account, provider, older)
    return { ok: true, value: showPeople(page, account, people) }
  } catch (error) {
    return { ok: false, error: failureKind(error) }
  }
}

// Pièce du fil ouvert par la page ; null si elle ne lui a pas été remise.
function partFor(page: Electron.WebContents, ref: MailPartRef): PartSource | null {
  return openParts.get(page)?.get(partKey(ref.accountId, ref.messageId, ref.partId)) ?? null
}

// Image intégrée d'un mail, gardée avec lui (PLU-141) ; jamais une pièce jointe.
const isKeptImage = ({ mimeType, isInline, size }: MailPart): boolean =>
  isInline && IMAGE_TYPE.test(mimeType) && size <= MAX_IMAGE_BYTES

async function readPart(
  accountId: MailAccountId,
  { messageId, part, attachmentId, data }: PartSource,
  priority: MailPriority = 'user'
): Promise<Buffer> {
  if (data !== null) return Buffer.from(data, 'base64url')
  const account = getMailAccount(accountId)
  if (!account || attachmentId === null) throw new MailFailure('unknown')
  const { partId } = part
  const isKept = isKeptImage(part)
  const kept = isKept ? keptImage(accountId, messageId, partId) : null
  if (kept) return kept
  const provider = providerFor(account, priority)
  const bytes = await provider.readAttachment({ messageId, partId, attachmentId })
  if (isKept) keepImage(accountId, messageId, partId, bytes)
  return bytes
}

// Image d'un message en adresse data: (image intégrée, miniature d'une pièce
// jointe) ; null pour une autre pièce, une image trop lourde ou en cas d'erreur.
async function imageFor(page: Electron.WebContents, ref: MailPartRef): Promise<string | null> {
  const source = partFor(page, ref)
  const mimeType = source?.part.mimeType ?? ''
  if (!source || !IMAGE_TYPE.test(mimeType)) return null
  if (source.part.size > MAX_IMAGE_BYTES) return null
  try {
    const bytes = await readPart(ref.accountId, source)
    return `data:${mimeType};base64,${bytes.toString('base64')}`
  } catch {
    return null
  }
}

// Télécharge une pièce jointe : elle passe par le gestionnaire de
// téléchargements de Plume (Ctrl+J), comme un fichier d'un site. Si Google
// ne la donne pas (hors ligne…), rien ne se passe.
async function downloadFor(page: Electron.WebContents, ref: MailPartRef): Promise<void> {
  const source = partFor(page, ref)
  if (!source) return
  try {
    await downloadMailAttachment(source.part.filename, await readPart(ref.accountId, source))
  } catch {
    // Pièce jointe illisible : pas de téléchargement.
  }
}

// Archive zip jointe au fil ouvert : vrai si elle contient un fichier à
// risque (PLU-66). Seule sa liste de fichiers est lue, rien n'est décompressé.
async function riskyArchiveFor(page: Electron.WebContents, ref: MailPartRef): Promise<boolean> {
  const source = partFor(page, ref)
  if (!source || !isZipAttachment(source.part.filename, source.part.mimeType)) return false
  if (source.part.size > MAX_MAIL_ATTACHMENTS_BYTES) return false
  try {
    const names = zipEntryNames(await readPart(ref.accountId, source))
    return names !== null && hasRiskyEntry(names)
  } catch {
    return false
  }
}

// Message du fil ouvert par la page ; undefined s'il ne lui a pas été remis.
function openMessage(page: Electron.WebContents, ref: MailMessageRef): MailMessage | undefined {
  const open = openThreads.get(page)?.conversation
  if (open?.accountId !== ref.accountId) return undefined
  return open.messages.find(({ id }) => id === ref.messageId)
}

// Adresse qu'on peut chercher dans Gmail sans changer la recherche : sans
// espace, guillemet ni accolade.
const SEARCHABLE_ADDRESS = /^[^\s"{}()]+@[^\s"{}()]+$/

// Vrai si le compte a déjà écrit à l'expéditeur de ce message : son adresse
// figure parmi les destinataires d'un message envoyé (une recherche Gmail,
// gardée en mémoire). Ses images s'affichent alors (réglage « Correspondants »).
async function knownSenderFor(page: Electron.WebContents, ref: MailMessageRef): Promise<boolean> {
  const message = openMessage(page, ref)
  const account = getMailAccount(ref.accountId)
  if (!message || !account) return false
  if (message.isOwn) return true
  const address = emailAddress(message.from)
  if (!SEARCHABLE_ADDRESS.test(address)) return false
  const senders = knownSenders.get(account.id) ?? new Map<string, Promise<boolean>>()
  knownSenders.set(account.id, senders)
  let known = senders.get(address)
  if (!known) {
    // Seuls les identifiants comptent : aucun fil n'est relu (PLU-70).
    known = providerFor(account)
      .cachedThreads({
        labelIds: ['SENT'],
        category: null,
        search: `{to:${address} cc:${address} bcc:${address}}`,
        pageToken: null,
        pageSize: 1
      })
      .then(({ listed }) => listed > 0)
    senders.set(address, known)
    // Une erreur (hors ligne…) n'est pas retenue : on redemandera.
    known.catch(() => senders.delete(address))
  }
  return known.catch(() => false)
}

// « Toujours afficher pour cet expéditeur » : l'adresse de l'expéditeur de
// ce message rejoint la liste des réglages.
function allowImageSenderOf(page: Electron.WebContents, ref: MailMessageRef): void {
  const message = openMessage(page, ref)
  const address = message ? emailAddress(message.from) : ''
  if (isMailImageSender(address)) allowImageSender(address)
}

// ----- Se désabonner (PLU-79) -----

// Méthode écrite dans le journal.
const UNSUBSCRIBE_LOG: Readonly<Record<UnsubscribeAction['method'], string>> = {
  oneClick: 'un clic',
  mailto: 'par mail',
  link: 'lien'
}

// Mail de désabonnement, envoyé depuis le compte qui a reçu la lettre ; null
// s'il est parti, sinon l'erreur du service.
async function sendUnsubscribeMail(
  account: MailAccount,
  mail: { to: string; subject: string; body: string }
): Promise<MailErrorKind | null> {
  try {
    const raw = buildMime({
      from: { name: await senderNameOf(account), email: account.email },
      to: [{ name: '', email: mail.to }],
      cc: [],
      bcc: [],
      subject: mail.subject,
      text: mail.body,
      html: textToHtml(mail.body),
      attachments: [],
      inReplyTo: null,
      references: null,
      date: new Date()
    })
    await providerFor(account).send(raw, null)
    return null
  } catch (error) {
    return failureKind(error)
  }
}

// Fait le désabonnement choisi. Le journal note la méthode et l'issue, sans
// adresse ni site.
async function runUnsubscribe(
  page: Electron.WebContents,
  account: MailAccount,
  action: UnsubscribeAction
): Promise<MailUnsubscribeResult> {
  const log = (outcome: string): void => {
    logMailEvent(account.id, 'désabonnement', UNSUBSCRIBE_LOG[action.method], outcome)
  }
  const done: MailUnsubscribeResult = { ok: true, method: action.method, requestedAt: Date.now() }
  if (action.method === 'oneClick') {
    const result = await postOneClick(action.url)
    const status = result.status === null ? '' : ` (${String(result.status)})`
    if (!result.ok) {
      log(`échec : ${result.error}${status}`)
      return { ok: false, error: result.error }
    }
    log(`envoyé${status}`)
    return done
  }
  if (action.method === 'mailto') {
    const failure = await sendUnsubscribeMail(account, action)
    if (failure !== null) {
      log(`échec : ${failure}`)
      return { ok: false, error: failure }
    }
    log('envoyé')
    return done
  }
  if (!openMailTab(page, action.url)) {
    log('échec : page fermée')
    return { ok: false, error: 'unavailable' }
  }
  log('page ouverte')
  return done
}

// Se désabonne de la lettre d'un message du fil ouvert, après la
// confirmation de la page : seulement d'un message qu'on lui a remis avec
// une offre de désabonnement (ni à soi, ni d'un expéditeur non vérifié, ni
// dans les spams). La date est retenue pour cette lettre.
async function unsubscribeFor(
  page: Electron.WebContents,
  ref: MailMessageRef
): Promise<MailUnsubscribeResult> {
  const message = openMessage(page, ref)
  const headers = openThreads.get(page)?.replyHeaders.get(ref.messageId)
  const account = getMailAccount(ref.accountId)
  const action = headers
    ? unsubscribeAction(headers.listUnsubscribe, headers.listUnsubscribePost)
    : null
  if (!message?.unsubscribe || !headers || !account || !action) {
    return { ok: false, error: 'unavailable' }
  }
  const result = await runUnsubscribe(page, account, action)
  if (result.ok) {
    rememberUnsubscribe(
      account.id,
      unsubscribeKey(headers.listId, message.from),
      result.requestedAt
    )
  }
  return result
}

// Comptes dont des fils non lus sont en cours de lecture en arrière-plan, et
// fils déjà lus ainsi (« compte/fil/historyId ») : un fil lu qui ne rejoint
// pas le cache n'est pas relu en boucle tant qu'il ne change pas.
const prefetching = new Set<MailAccountId>()
const prefetched = new Set<string>()
const MAX_PREFETCHED = 5000

// Fils non lus de la boîte de réception de chaque compte, à leur dernière
// lecture, et comptes à relire : seulement ceux dont l'historique a bougé, ou
// que Plume vient de modifier (PLU-136, quatre requêtes chez Gmail).
const unreadInboxes = new Map<MailAccountId, UnreadInbox>()
const staleUnread = new Set<MailAccountId>()

// Lit en arrière-plan, sous le budget du compte, quelques fils non lus de
// Principale pas encore gardés en mémoire, puis recompte : ils rejoignent leur
// conversation, et leur vraie boîte. Ceux des trois autres boîtes, qui ne
// préviennent de rien, comptent chacun pour une conversation jusqu'à ce qu'on
// les ouvre. Après un échec (hors ligne, Gmail qui freine), ils seront
// redemandés à la prochaine lecture.
function prefetchUnread(account: MailAccount, inbox: UnreadInbox): void {
  if (prefetching.has(account.id)) return
  const keys = inbox.missing
    .filter(({ historyId, category }) => historyId !== null && category === 'primary')
    .map(({ id, historyId }) => ({ id, key: `${account.id}/${id}/${historyId ?? ''}` }))
    .filter(({ key }) => !prefetched.has(key))
    .slice(0, UNREAD_PREFETCH_SIZE)
  if (keys.length === 0) return
  if (prefetched.size > MAX_PREFETCHED) prefetched.clear()
  for (const { key } of keys) prefetched.add(key)
  prefetching.add(account.id)
  void providerFor(account, 'background')
    .refreshThreads(keys.map(({ id }) => id))
    .catch(() => {
      for (const { key } of keys) prefetched.delete(key)
      return null
    })
    .then((read) => {
      prefetching.delete(account.id)
      if (read === null) return
      const pieces = [...read.values()].flatMap((threads) => threads ?? [])
      rememberInbox(account.id, pieces)
      // Rien n'a été relu entre-temps : les fils lus prennent la place des manquants.
      if (unreadInboxes.get(account.id) === inbox) {
        unreadInboxes.set(account.id, {
          ...inbox,
          threads: [...inbox.threads, ...pieces],
          missing: inbox.missing.filter(({ id }) => !read.has(id))
        })
      }
      void refreshUnread().then(() => {
        // Les pages ouvertes redemandent leurs nombres.
        for (const window of BrowserWindow.getAllWindows()) {
          for (const page of appPagesOf('mail', window)) {
            if (!page.isDestroyed()) page.send(IPC_CHANNELS.mailListChanged, null)
          }
        }
      })
    })
}

// Conversations non lues des quatre boîtes d'un compte (PLU-136), relues
// seulement s'il a changé ; null si elles n'ont jamais pu être lues.
async function accountUnread(account: MailAccount): Promise<MailUnreadCounts | null> {
  // Au démarrage, les changements d'abord : ils disent s'il faut les relire.
  if (isFollowed(account) && !lookedAt.has(account.id)) {
    await checkAccount(account).catch(() => undefined)
  }
  await mailCacheReady(account.id)
  if (staleUnread.has(account.id) || !unreadInboxes.has(account.id)) {
    staleUnread.delete(account.id)
    try {
      const inbox = await providerFor(account, 'background').unreadInbox()
      unreadInboxes.set(account.id, inbox)
      rememberInbox(account.id, inbox.threads)
    } catch {
      staleUnread.add(account.id)
    }
  }
  const inbox = unreadInboxes.get(account.id)
  if (!inbox) return null
  prefetchUnread(account, inbox)
  return {
    accountId: account.id,
    counts: unreadByCategory(
      inbox,
      inboxOf(account.id),
      getSettings().mailGrouping,
      UNREAD_PAGE_SIZE
    )
  }
}

// Conversations non lues de chaque compte ; null si aucun n'a pu être lu.
async function readUnreadCounts(): Promise<MailUnreadCounts[] | null> {
  await Promise.allSettled([...pendingReads])
  const counts = await Promise.all(watchedAccounts().map(accountUnread))
  const known = counts.filter((count) => count !== null)
  return known.length === 0 ? null : known
}

// ----- Pastille du bouton Apps (PLU-69) -----

// Après une modification (lu, archivé…), la pastille attend la fin d'une
// série de modifications avant de relire le nombre de non lus.
const UNREAD_REFRESH_DELAY_MS = 500

// Dernier nombre connu de conversations non lues de Principale, la seule boîte
// qui prévient (PLU-136), envoyé aux interfaces ; null tant qu'il n'a jamais
// été lu.
let unread: number | null = null
// Lecture en cours, et celle qui la suivra (demandée pendant la première).
let unreadRun: Promise<MailUnreadCounts[] | null> | null = null
let unreadNext: Promise<MailUnreadCounts[] | null> | null = null
let unreadTimer: ReturnType<typeof setTimeout> | null = null
// Comptes surveillés à la dernière lecture déclenchée par un changement de comptes.
let unreadAccounts = ''

// Envoie le nouveau nombre à l'interface de chaque fenêtre, s'il a changé.
// Aucun compte lisible : sans compte surveillé, la pastille disparaît ; sinon
// (hors ligne, Google injoignable), elle garde le dernier nombre connu.
function publishUnread(accounts: readonly MailUnreadCounts[] | null): void {
  const count = accounts?.reduce((sum, { counts }) => sum + counts.primary, 0) ?? null
  const next = count ?? (watchedAccounts().length === 0 ? 0 : unread)
  if (next === null || next === unread) return
  unread = next
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.mailUnreadChanged, next)
  }
}

// Relit les non lus et envoie ceux de Principale aux interfaces. Une seule
// lecture à la fois : une demande pendant la lecture en cours en lance une autre
// juste après (la première a pu commencer avant le changement), une seule pour
// toutes les demandes arrivées entre-temps.
function refreshUnread(): Promise<MailUnreadCounts[] | null> {
  if (unreadRun === null) {
    unreadRun = readUnreadCounts()
      .catch(() => null)
      .then((counts) => {
        publishUnread(counts)
        return counts
      })
      .finally(() => {
        unreadRun = null
      })
    return unreadRun
  }
  unreadNext ??= unreadRun.then(() => {
    unreadNext = null
    return refreshUnread()
  })
  return unreadNext
}

// Relit la pastille un peu après la dernière modification d'une série.
function scheduleUnreadRefresh(): void {
  if (unreadTimer !== null) clearTimeout(unreadTimer)
  unreadTimer = setTimeout(() => {
    unreadTimer = null
    void refreshUnread()
  }, UNREAD_REFRESH_DELAY_MS)
}

// ----- Ranger ses mails -----

// Actions faites dans Plume, appliquées aux fils gardés (PLU-140) : startLocally,
// tout de suite à ce qui s'affiche ; finishLocally fait l'action chez le service
// (work), puis l'inscrit dans le cache, les listes et la boîte de réception une
// fois acceptée ; refusée, rien n'a changé, et l'erreur remonte. Changer de boîte
// et revenir ne fait donc pas réapparaître un mail archivé, même avant la réponse
// du service. change dit ce que devient chacun de ces fils.
function startLocally(
  page: Electron.WebContents,
  accountId: MailAccountId,
  threadId: string,
  change: (thread: MailThread) => MailThread
): LocalChange {
  const local = beginChange(accountId, [threadId], change)
  bringBack(page, accountId, local.threadIds)
  return local
}

async function finishLocally(
  page: Electron.WebContents,
  local: LocalChange,
  work: () => Promise<void>
): Promise<void> {
  const { accountId, threadIds, change } = local
  try {
    await track(accountId, work())
  } catch (error) {
    endChange(local, false)
    throw error
  }
  endChange(local, true)
  const apply = (thread: MailThread): MailThread =>
    thread.accountId === accountId && threadIds.has(thread.id) ? change(thread) : thread
  for (const other of new Set([page, ...mailPages()])) changeListed(other, apply)
  changeInbox(apply)
}

// Un fil remis dans la boîte affichée (« Annuler ») n'est plus dans la liste
// gardée si elle a été relue entre-temps : il y revient, à sa date. Les fils plus
// anciens que les siens viendront avec les pages suivantes.
function bringBack(
  page: Electron.WebContents,
  accountId: MailAccountId,
  threadIds: ReadonlySet<string>
): void {
  const listing = listings.get(page)
  if (!listing || trackedFolder(listing.query) === null) return
  for (const item of listing.accounts) {
    if (item.accountId !== accountId) continue
    const known = new Set(item.threads.map(({ id }) => id))
    const oldest = isFullyRead(item) ? -Infinity : Math.min(...item.threads.map(({ date }) => date))
    item.threads = [
      ...item.threads,
      ...cachedPieces(accountId, threadIds).filter(
        ({ id, date }) => !known.has(id) && date >= oldest
      )
    ]
  }
}

// Change des fils de la liste d'une page.
function changeListed(
  page: Electron.WebContents,
  change: (thread: MailThread) => MailThread
): void {
  for (const item of listings.get(page)?.accounts ?? []) item.threads = item.threads.map(change)
}

// Change des fils vus dans la boîte de réception (PLU-136).
function changeInbox(change: (thread: MailThread) => MailThread): void {
  for (const known of inboxThreads.values()) {
    for (const [id, thread] of known) known.set(id, change(thread))
  }
}

// Range un fil. Un morceau d'un fil découpé (un transfert, ou le fil sans ses
// transferts, PLU-67) : seulement ses messages, l'autre conversation reste
// où elle est.
async function modifyThread(
  provider: MailProvider,
  threadId: string,
  action: MailThreadAction
): Promise<void> {
  const messages = await provider.pieceMessages(threadId)
  if (messages !== null) {
    if (messages.length === 0) return
    if (action === 'trash') {
      await Promise.all(messages.map((id) => provider.trashMessage(id)))
      return
    }
    if (action === 'untrash') {
      await Promise.all(messages.map((id) => provider.untrashMessage(id)))
      return provider.modifyMessagesLabels(messages, ['INBOX'], [])
    }
    const { add, remove } = THREAD_LABELS[action]
    return provider.modifyMessagesLabels(messages, add, remove)
  }
  if (action === 'trash') return provider.trash(threadId)
  if (action === 'untrash') {
    // Sorti de la corbeille, le fil revient dans la boîte de réception.
    await provider.untrash(threadId)
    return provider.modifyLabels(threadId, ['INBOX'], [])
  }
  const { add, remove } = THREAD_LABELS[action]
  return provider.modifyLabels(threadId, add, remove)
}

// Archive, supprime, marque ou suit des fils, quelques-uns à la fois. La
// page les a déjà changés : en cas d'erreur, elle les remet comme avant.
async function modifyThreadsFor(
  page: Electron.WebContents,
  { action, threads }: MailThreadActionRequest
): Promise<MailResult<null>> {
  const errors: MailErrorKind[] = []
  // Toutes sont appliquées d'emblée, même celles qui attendent leur tour.
  const queue = threads.map(({ accountId, threadId }) => ({
    threadId,
    local: startLocally(page, accountId, threadId, (thread) => applyThreadAction(thread, action))
  }))
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { threadId, local } = next
      try {
        await finishLocally(page, local, async () => {
          const account = getMailAccount(local.accountId)
          if (!account) throw new MailFailure('unknown')
          await modifyThread(providerFor(account), threadId, action)
        })
      } catch (failure) {
        errors.push(failureKind(failure))
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(ACTION_CONCURRENCY, threads.length) }, worker))
  const [error] = errors
  return error === undefined ? { ok: true, value: null } : { ok: false, error }
}

// Supprime un message du fil ouvert (ou le sort de la corbeille), ou le
// marque comme non lu.
async function modifyMessageFor(
  page: Electron.WebContents,
  { action, message }: MailMessageActionRequest
): Promise<MailResult<null>> {
  const opened = openThreads.get(page)
  const open = opened?.conversation
  const account = getMailAccount(message.accountId)
  const target =
    open?.accountId === message.accountId
      ? open.messages.find(({ id }) => id === message.messageId)
      : undefined
  if (!account || !target) return { ok: false, error: 'unknown' }
  const provider = providerFor(account)
  try {
    if (action === 'trash') await track(account.id, provider.trashMessage(message.messageId))
    else if (action === 'untrash') {
      await track(account.id, provider.untrashMessage(message.messageId))
    } else {
      // Le morceau de fil du message (un transfert découpé, PLU-67).
      const threadId = opened?.pieceOf.get(target.id) ?? target.threadId
      const local = startLocally(page, account.id, threadId, (thread) =>
        applyThreadAction(thread, 'unread')
      )
      await finishLocally(page, local, () =>
        provider.modifyMessageLabels(message.messageId, ['UNREAD'], [])
      )
    }
    return { ok: true, value: null }
  } catch (error) {
    return { ok: false, error: failureKind(error) }
  }
}

// ----- Dossiers (PLU-89) -----

// Une liste des dossiers plus récente sert encore, sauf si la page insiste.
const FOLDERS_FRESH_MS = 60 * 1000

// Dernière lecture des dossiers de chaque compte (en cours ou finie).
const folderReads = new Map<MailAccountId, { at: number; value: Promise<MailAccountFolders> }>()

async function readFolders(account: MailAccount): Promise<MailAccountFolders> {
  const provider = providerFor(account, 'list')
  try {
    const folders = await provider.listFolders()
    return {
      accountId: account.id,
      labels: provider.multipleFolders,
      folders: folders.map((folder): MailUserFolder => ({
        kind: 'folder',
        accountId: account.id,
        id: folder.id,
        name: folder.path.at(-1) ?? '',
        path: folder.path,
        color: folder.color,
        unread: folder.unread
      })),
      error: null
    }
  } catch (error) {
    return {
      accountId: account.id,
      labels: provider.multipleFolders,
      folders: [],
      error: failureKind(error)
    }
  }
}

// Dossiers de chaque compte (sauf à reconnecter), relus s'ils datent un peu
// ou si force ; une lecture en cours sert à tous.
async function foldersFor(force: boolean): Promise<MailAccountFolders[]> {
  const now = Date.now()
  return Promise.all(
    getMailAccounts()
      .filter(({ needsReconnect }) => !needsReconnect)
      .map((account) => {
        const known = folderReads.get(account.id)
        if (known && (now - known.at < FOLDERS_FRESH_MS || (force && now - known.at < 1000))) {
          return known.value
        }
        const value = readFolders(account)
        folderReads.set(account.id, { at: now, value })
        return value
      })
  )
}

// Boîte retenue pour un expéditeur avant son dernier classement
// (« compte|adresse »), pour « Annuler ».
const previousChoices = new Map<string, MailCategory | null>()

// Met des fils d'un compte IMAP ou Outlook dans l'une des quatre boîtes
// (PLU-136) : Plume retient cette boîte pour leur expéditeur, rien ne change sur
// le serveur. Les autres fils de cet expéditeur suivent, et les pages ouvertes
// reçoivent leur liste. undo : le choix d'avant est remis ; s'il n'y en avait
// aucun, les fils concernés sont relus pour retrouver leur boîte.
async function classifySenders(
  page: Electron.WebContents,
  account: MailAccount,
  provider: MailProvider,
  request: Extract<MailFileRequest, { category: MailCategory }>
): Promise<MailResult<null>> {
  try {
    const senders = new Set<string>()
    const listed = (): MailThread[] => [...listedThreads(page, account.id), ...inboxOf(account.id)]
    for (const id of request.threadIds) {
      const threadId = threadOfPiece(id)
      const thread =
        listed().find((item) => item.id === id) ??
        (await provider.refreshThreads([threadId])).get(threadId)?.find((item) => item.id === id)
      if (!thread || thread.categorySender === '') throw new MailFailure('unknown')
      senders.add(thread.categorySender)
    }
    const boxes = new Map<string, MailCategory | null>()
    for (const sender of senders) {
      const key = `${account.id}|${sender}`
      const before = request.undo ? previousChoices.get(key) : undefined
      const box = before === undefined ? request.category : before
      if (request.undo) previousChoices.delete(key)
      else previousChoices.set(key, chosenCategory(account.id, sender))
      chooseCategory(account.id, sender, box)
      boxes.set(sender, box)
    }
    const isConcerned = (thread: MailThread): boolean =>
      thread.accountId === account.id && boxes.has(thread.categorySender)
    const moved = (thread: MailThread): MailThread =>
      isConcerned(thread)
        ? { ...thread, category: boxes.get(thread.categorySender) ?? request.category }
        : thread
    // Sans choix retenu, la boîte dépend des règles : ces fils sont relus.
    const unsure = new Set(
      listed()
        .filter((thread) => isConcerned(thread) && boxes.get(thread.categorySender) === null)
        .map(({ id }) => threadOfPiece(id))
    )
    const read = await provider.refreshThreads([...unsure].slice(0, MAX_REFRESHED_THREADS))
    const pieces = new Map(
      [...read.values()].flatMap((threads) => threads ?? []).map((piece) => [piece.id, piece])
    )
    const change = (thread: MailThread): MailThread =>
      thread.accountId === account.id ? (pieces.get(thread.id) ?? moved(thread)) : thread
    // Le cache aussi (PLU-140), sinon ces fils reviendraient dans leur ancienne boîte.
    changeCachedThreads(account.id, change)
    changeInbox(change)
    for (const other of new Set([page, ...mailPages()])) {
      const listing = listings.get(other)
      changeListed(other, change)
      if (listing) sendList(other, listing)
    }
    staleUnread.add(account.id)
    scheduleUnreadRefresh()
    return { ok: true, value: null }
  } catch (error) {
    return { ok: false, error: failureKind(error) }
  }
}

// Classe des fils d'un compte, quelques-uns à la fois : libellés chez Gmail,
// déplacement ailleurs. Un morceau d'un fil découpé (un transfert, PLU-67) :
// seulement ses messages. La page les a déjà changés : en cas d'erreur, elle
// les remet comme avant.
async function fileThreadsFor(
  page: Electron.WebContents,
  request: MailFileRequest
): Promise<MailResult<null>> {
  const account = getMailAccount(request.accountId)
  if (!account) return { ok: false, error: 'unknown' }
  const provider = providerFor(account)
  if ('category' in request && !provider.multipleFolders) {
    return classifySenders(page, account, provider, request)
  }
  if (!('move' in request) && !provider.multipleFolders) return { ok: false, error: 'unknown' }
  const errors: MailErrorKind[] = []
  const queue = request.threadIds.map((threadId) => ({
    threadId,
    local: startLocally(page, account.id, threadId, (thread) => applyFiling(thread, request))
  }))
  const fileOne = async (threadId: string): Promise<void> => {
    const messages = await provider.pieceMessages(threadId)
    if (messages !== null && messages.length === 0) return
    if ('move' in request) {
      if (messages !== null) return provider.moveMessages(messages, request.move)
      return provider.moveThread(threadId, request.move)
    }
    // Ses libellés, ou ceux de l'une des quatre boîtes (PLU-136).
    const { add, remove } = 'category' in request ? gmailCategoryChange(request.category) : request
    if (messages !== null) return provider.modifyMessagesLabels(messages, add, remove)
    return provider.modifyLabels(threadId, add, remove)
  }
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { threadId, local } = next
      try {
        await finishLocally(page, local, () => fileOne(threadId))
      } catch (failure) {
        errors.push(failureKind(failure))
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(ACTION_CONCURRENCY, request.threadIds.length) }, worker)
  )
  // Les non lus de chaque dossier ont changé.
  folderReads.delete(account.id)
  const [error] = errors
  return error === undefined ? { ok: true, value: null } : { ok: false, error }
}

// Crée, renomme ou supprime un dossier ; un dossier créé est renvoyé tel que
// la navigation l'affichera.
async function changeFolderFor(
  request: MailFolderRequest
): Promise<MailResult<MailUserFolder | null>> {
  const accountId = request.type === 'create' ? request.accountId : request.folder.accountId
  const account = getMailAccount(accountId)
  if (!account) return { ok: false, error: 'unknown' }
  const provider = providerFor(account)
  try {
    if (request.type === 'rename') {
      await provider.renameFolder(request.folder.id, request.name.trim())
    } else if (request.type === 'delete') {
      await provider.deleteFolder(request.folder.id)
    } else {
      const id = await provider.createFolder(request.name.trim(), request.parentId)
      folderReads.delete(account.id)
      const [read] = await foldersFor(true).then((all) =>
        all.filter((item) => item.accountId === account.id)
      )
      const created = read?.folders.find((folder) => folder.id === id)
      return {
        ok: true,
        value: created ?? {
          kind: 'folder',
          accountId: account.id,
          id,
          name: request.name.trim(),
          path: [request.name.trim()],
          color: null,
          unread: 0
        }
      }
    }
    folderReads.delete(account.id)
    return { ok: true, value: null }
  } catch (error) {
    logMailEvent(account.id, `dossier : ${request.type} refusé (${failureKind(error)})`)
    return { ok: false, error: failureKind(error) }
  }
}

// ----- Écrire et envoyer -----

// Nom affiché du compte dans « De : », lu une fois chez Gmail.
function senderNameOf(account: MailAccount): Promise<string> {
  let name = senderNames.get(account.id)
  if (!name) {
    name = providerFor(account)
      .senderName()
      .catch(() => {
        senderNames.delete(account.id)
        return ''
      })
    senderNames.set(account.id, name)
  }
  return name
}

type Prepared =
  | { ok: true; raw: Buffer; threadId: string | null }
  | { ok: false; error: MailErrorKind | 'invalidRecipients' | 'tooLarge' }

// Adresses d'un champ. Pour un brouillon (lenient), une adresse encore mal
// tapée est laissée de côté ; pour un envoi, elle arrête tout.
function recipientsOf(text: string, lenient: boolean): Recipient[] | null {
  if (!lenient) return parseRecipients(text)
  return splitRecipientList(text).flatMap((part) => {
    const recipient = parseRecipient(part)
    return recipient ? [recipient] : []
  })
}

// Construit le message : destinataires vérifiés, signature, historique cité (réponse)
// ou message transféré et ses pièces jointes (transfert), en-têtes du fil.
// Ne lève jamais d'erreur : elle est renvoyée.
async function prepareMessage(
  page: Electron.WebContents,
  outgoing: MailOutgoing,
  lenient: boolean
): Promise<Prepared> {
  const account = getMailAccount(outgoing.accountId)
  if (!account) return { ok: false, error: 'unknown' }
  const to = recipientsOf(outgoing.to, lenient)
  const cc = recipientsOf(outgoing.cc, lenient)
  const bcc = recipientsOf(outgoing.bcc, lenient)
  if (!to || !cc || !bcc) return { ok: false, error: 'invalidRecipients' }
  if (!lenient && to.length + cc.length + bcc.length === 0) {
    return { ok: false, error: 'invalidRecipients' }
  }
  const { text, html } = outgoing
  let quote: { text: string; html: string } | null = null
  let inReplyTo: string | null = null
  let references: string | null = null
  let threadId: string | null = null
  const attachments: MimeAttachment[] = outgoing.attachments.map(({ name, mimeType, data }) => ({
    filename: name,
    mimeType,
    data: Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  }))
  const { context } = outgoing
  if (context) {
    const open = openThreads.get(page)
    const original = open?.conversation.messages.find(({ id }) => id === context.messageId)
    // La réponse part dans le fil Gmail du message auquel on répond.
    if (
      !open ||
      !original ||
      open.conversation.accountId !== account.id ||
      original.threadId !== context.threadId
    ) {
      return { ok: false, error: 'unknown' }
    }
    const headers = open.replyHeaders.get(original.id)
    inReplyTo = headers?.messageId || null
    references = replyReferences(headers?.references ?? '', headers?.messageId ?? '')
    threadId = context.threadId
    quote =
      context.kind === 'reply'
        ? quoteReply(original, quoteDate(original.date))
        : quoteForward(original, quoteDate(original.date))
    if (context.kind === 'forward') {
      try {
        for (const partId of context.forwardParts) {
          const source = partFor(page, { accountId: account.id, messageId: original.id, partId })
          if (!source) continue
          attachments.push({
            filename: source.part.filename || 'piece-jointe',
            mimeType: source.part.mimeType,
            data: await readPart(account.id, source)
          })
        }
      } catch (error) {
        return { ok: false, error: failureKind(error) }
      }
    }
  }
  const size = attachments.reduce((sum, { data }) => sum + data.byteLength, 0)
  if (size > MAX_MAIL_ATTACHMENTS_BYTES) return { ok: false, error: 'tooLarge' }
  const raw = buildMime({
    from: { name: await senderNameOf(account), email: account.email },
    to,
    cc,
    bcc,
    subject: outgoing.subject,
    text,
    html,
    // Signature (PLU-78) : sous le texte, avant l'historique cité.
    signature: outgoing.signature,
    quote,
    attachments,
    inReplyTo,
    references,
    date: new Date()
  })
  return { ok: true, raw, threadId }
}

// Envoie un message au bout du délai d'annulation. Le message est construit
// pendant ce temps ; « Annuler » (cancelSend) l'arrête avant son départ.
async function sendFor(
  page: Electron.WebContents,
  outgoing: MailOutgoing
): Promise<MailSendResult> {
  const { sendId } = outgoing
  const prepared = prepareMessage(page, outgoing, false).catch((): Prepared => ({
    ok: false,
    error: 'unknown'
  }))
  const isConfirmed = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      pendingSends.delete(sendId)
      resolve(true)
    }, MAIL_UNDO_DELAY_MS)
    pendingSends.set(sendId, {
      cancel: () => {
        clearTimeout(timer)
        pendingSends.delete(sendId)
        resolve(false)
      }
    })
  })
  if (!isConfirmed) return { status: 'cancelled' }
  const message = await prepared
  if (!message.ok) return { status: 'failed', error: message.error }
  const account = getMailAccount(outgoing.accountId)
  if (!account) return { status: 'failed', error: 'unknown' }
  const provider = providerFor(account)
  // Outlook n'accepte pas un message aussi lourd que Gmail (PLU-49).
  if (message.raw.byteLength > provider.maxMessageBytes) {
    return { status: 'failed', error: 'tooLarge' }
  }
  try {
    await provider.send(message.raw, message.threadId)
  } catch (error) {
    // Raison donnée par un serveur SMTP qui refuse le message (PLU-73).
    const reason = error instanceof MailFailure ? error.reason : ''
    return { status: 'failed', error: failureKind(error), ...(reason === '' ? {} : { reason }) }
  }
  // Le brouillon de ce message n'a plus lieu d'être.
  if (outgoing.draftId !== null) void provider.deleteDraft(outgoing.draftId).catch(() => undefined)
  // Ses destinataires sont désormais des correspondants connus.
  knownSenders.delete(account.id)
  return { status: 'sent' }
}

// « Annuler » : vrai si l'envoi a été retenu à temps.
function cancelSend(sendId: string): boolean {
  const pending = pendingSends.get(sendId)
  pending?.cancel()
  return pending !== undefined
}

// Enregistre le brouillon chez Gmail : le met à jour s'il existe encore,
// sinon le crée. Renvoie son identifiant.
async function saveDraftFor(
  page: Electron.WebContents,
  outgoing: MailOutgoing
): Promise<MailResult<string>> {
  const account = getMailAccount(outgoing.accountId)
  const message = await prepareMessage(page, outgoing, true)
  if (!account || !message.ok) return { ok: false, error: 'unknown' }
  const provider = providerFor(account)
  try {
    if (outgoing.draftId !== null) {
      try {
        return {
          ok: true,
          value: await provider.updateDraft(outgoing.draftId, message.raw, message.threadId)
        }
      } catch (error) {
        // Hors ligne : on réessaiera ; brouillon effacé dans Gmail : un nouveau.
        const kind = failureKind(error)
        if (kind === 'offline' || kind === 'reconnect') throw error
      }
    }
    return { ok: true, value: await provider.createDraft(message.raw, message.threadId) }
  } catch (error) {
    return { ok: false, error: failureKind(error) }
  }
}

function deleteDraft({ accountId, draftId }: MailDraftRef): void {
  const account = getMailAccount(accountId)
  if (account)
    void providerFor(account)
      .deleteDraft(draftId)
      .catch(() => undefined)
}

// ----- Commandes de la palette et liens mailto: -----

// Transmet une commande à une page de Plume Mail ; si elle n'est pas encore
// prête (elle vient de s'ouvrir, ou se recharge), elle l'attend.
function deliverAction(page: Electron.WebContents, action: MailPageAction): void {
  if (page.isDestroyed()) return
  if (readyPages.has(page)) {
    page.send(IPC_CHANNELS.mailAction, action)
    return
  }
  queuedActions.set(page, [...(queuedActions.get(page) ?? []), action])
}

// La page vient de demander son état : elle est prête, les commandes
// arrivées avant lui parviennent.
function markReady(page: Electron.WebContents): void {
  readyPages.add(page)
  if (!watchedPages.has(page)) {
    watchedPages.add(page)
    // La page elle-même se recharge. Pas un cadre : celui du vrai mail revient à
    // about:blank quand une conversation se ferme, et la page reste prête.
    page.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (!isMainFrame || isSameDocument) return
      readyPages.delete(page)
      canGoBack.delete(page)
      shownConversations.delete(page)
    })
  }
  const queued = queuedActions.get(page) ?? []
  queuedActions.delete(page)
  for (const action of queued) deliverAction(page, action)
}

// Commande de la palette pour la page de Plume Mail de la fenêtre (archiver,
// répondre…) : la page l'applique au fil choisi.
export function runMailPageCommand(window: Electron.BrowserWindow, command: MailPageCommand): void {
  for (const page of appPagesOf('mail', window)) deliverAction(page, { type: command })
}

// « Page précédente » (Alt+←, Cmd+[ sous macOS) sur une page de Plume Mail :
// après avoir suivi un lien entre un transfert et son original (PLU-67), la
// page rouvre la conversation précédente. Faux s'il n'y en a pas : la
// commande garde alors son rôle habituel.
export function goBackInMail(page: Electron.WebContents): boolean {
  if (!canGoBack.has(page) || !readyPages.has(page)) return false
  deliverAction(page, { type: 'back' })
  return true
}

// Ouvre Plume Mail sur un nouveau message (prérempli par un lien mailto:).
// Faux si Plume Mail ne peut pas s'en charger : fenêtre privée, aucun compte.
export function openMailCompose(
  window: Electron.BrowserWindow,
  prefill: MailComposePrefill | null
): boolean {
  if (isPrivateWindow(window) || getMailAccounts().length === 0) return false
  const page = getTabManager(window)?.showMail() ?? null
  if (!page) return false
  deliverAction(page, { type: 'compose', prefill })
  return true
}

// Ouvre Plume Mail sur l'une des quatre boîtes (PLU-136, palette). Faux en
// fenêtre privée ou sans compte.
export function openMailBox(window: Electron.BrowserWindow, box: MailCategory): boolean {
  if (isPrivateWindow(window) || getMailAccounts().length === 0) return false
  const page = getTabManager(window)?.showMail() ?? null
  if (!page) return false
  deliverAction(page, { type: 'openBox', box })
  return true
}

// Page de Google qui refuse la connexion dans Plume (« Ce navigateur n'est
// peut-être pas sécurisé ») : on passe au navigateur du système.
function isGoogleRejection(address: string): boolean {
  try {
    const url = new URL(address)
    return (
      url.hostname === 'accounts.google.com' &&
      (url.pathname.includes('/rejected') || url.search.includes('disallowed_useragent'))
    )
  } catch {
    return false
  }
}

// Ferme l'onglet de la page de Google, sans le garder parmi les onglets fermés.
function closeConsentPage(window: Electron.BrowserWindow, page: Electron.WebContents | null): void {
  if (!page || page.isDestroyed() || window.isDestroyed()) return
  getTabManager(window)?.closePage(page, false)
}

// Repli : la page de consentement s'ouvre dans le navigateur du système, et
// l'onglet de Plume se ferme. Le serveur de retour attend toujours.
function openConsentInBrowser(): void {
  const current = authorization
  if (!current) return
  void shell.openExternal(current.auth.url)
  const { page } = current
  current.page = null
  closeConsentPage(current.window, page)
}

// Connecte un compte Gmail ou Outlook (ou reconnecte reconnectId, avec son
// service) : la page de consentement de Google ou de Microsoft s'ouvre dans
// un nouvel onglet de l'espace affiché, dans son profil, où l'on est en
// général déjà connecté. Sans identifiants de l'application, Paramètres >
// Mail s'ouvre à la place.
export async function connectMailAccount(
  window: Electron.BrowserWindow,
  reconnectId: MailAccountId | null = null,
  requestedService: MailOAuthService = 'gmail'
): Promise<void> {
  const tabs = getTabManager(window)
  if (!tabs || isPrivateWindow(window)) return
  const reconnected = reconnectId === null ? null : getMailAccount(reconnectId)
  // Compte IMAP : la fenêtre « Ajouter un compte mail » ne redemande que
  // son mot de passe.
  if (reconnected?.service === 'imap') {
    openAddAccount(window, reconnected.id)
    return
  }
  const service =
    reconnected?.service === 'outlook' ? 'outlook' : reconnected ? 'gmail' : requestedService
  const server = await oauthServer(service)
  if (!server) {
    getPanels(window)?.open('settings', null, 'mail')
    setConnection({
      isPending: false,
      error: service === 'outlook' ? 'noOutlookClient' : 'noClient',
      service
    })
    return
  }
  authorization?.auth.cancel()
  const hint = reconnected?.email ?? null
  let auth: Authorization
  try {
    auth = await startAuthorization(server, hint)
  } catch {
    setConnection({ isPending: false, error: 'unknown', service })
    return
  }
  const stopIgnoring = ignoreHistoryPrefix(`${auth.redirectOrigin}/`)
  const page = tabs.openFromApp(auth.url)
  const current: NonNullable<typeof authorization> = { auth, window, page }
  authorization = current
  setConnection({ isPending: true, error: null, service })
  page.on('did-navigate', (_event, url) => {
    if (authorization === current && service === 'gmail' && isGoogleRejection(url)) {
      openConsentInBrowser()
    }
  })
  // Onglet de Google fermé avant la fin : la connexion est abandonnée.
  page.once('destroyed', () => {
    if (authorization === current && current.page === page) auth.cancel()
  })

  try {
    const tokens = await auth.result
    const create = service === 'outlook' ? createOutlook : createGmail
    const { email } = await create('', '', () => Promise.resolve(tokens.accessToken)).getProfile()
    if (email === '' || tokens.refreshToken === null) throw new MailFailure('unknown')
    const account = await saveMailAccount(email, tokens.refreshToken, service)
    if (!account) throw new MailFailure('encryption')
    accessTokens.set(account.id, { token: tokens.accessToken, expiresAt: tokens.expiresAt })
    // Reconnecté : regardé tout de suite, sans attendre la fin du délai
    // laissé par les erreurs d'avant.
    watches.delete(account.id)
    setConnection({ isPending: false, error: null, service })
    // « Compte connecté », puis l'onglet se ferme et Plume Mail s'affiche.
    const shownPage = current.page
    current.page = null
    setTimeout(() => {
      closeConsentPage(window, shownPage)
      if (!window.isDestroyed()) getTabManager(window)?.showMail()
    }, CONSENT_CLOSE_DELAY_MS)
  } catch (error) {
    if (authorization === current || !(error instanceof AuthorizationCancelled)) {
      setConnection({
        isPending: false,
        error: error instanceof AuthorizationCancelled ? null : failureKind(error),
        service
      })
    }
  } finally {
    if (authorization === current) authorization = null
    setTimeout(stopIgnoring, HISTORY_IGNORE_DELAY_MS)
  }
}

// ----- Comptes IMAP (PLU-73) -----

// Ouvre Plume Mail sur la fenêtre « Ajouter un compte mail » (reconnectId :
// reconnecter ce compte, mot de passe seul).
export function openAddAccount(
  window: Electron.BrowserWindow,
  reconnectId: MailAccountId | null = null
): void {
  if (isPrivateWindow(window)) return
  const page = getTabManager(window)?.showMail() ?? null
  if (page) deliverAction(page, { type: 'addAccount', reconnectId })
}

// Recherches de réglages, par domaine, gardées DISCOVERY_TTL_MS.
const DISCOVERY_TTL_MS = 10 * 60 * 1000
const discoveries = new Map<string, { at: number; result: Promise<MailDiscovery> }>()

// Réglages d'une adresse : ceux qui ont déjà marché pour son domaine, sinon
// la recherche (discover.ts). Les fournisseurs à bouton (Google, Microsoft)
// sont toujours reconnus, même pour un domaine connu.
function discoverFor(email: string): Promise<MailDiscovery> {
  const domain = addressDomain(email)
  const byDomain = providerOfDomain(domain)
  const known = knownDomainSettings(email)
  if (known && byDomain?.kind !== 'oauth') {
    const provider = byDomain?.id ?? null
    return Promise.resolve({ kind: 'imap', settings: known, provider })
  }
  const cached = discoveries.get(domain)
  if (cached && Date.now() - cached.at < DISCOVERY_TTL_MS) {
    // Adresse différente du même domaine : le nom d'utilisateur suit.
    return cached.result.then((result) =>
      result.kind === 'imap' && result.settings.username.includes('@')
        ? { ...result, settings: { ...result.settings, username: email.trim() } }
        : result
    )
  }
  const result = discoverMail(
    email,
    realDiscoverNet((url, init) => net.fetch(url, init))
  )
  discoveries.set(domain, { at: Date.now(), result })
  result.catch(() => discoveries.delete(domain))
  return result
}

// Serveurs de Google et de Microsoft : jamais de mot de passe par IMAP.
const OAUTH_HOSTS =
  /(^|\.)(gmail\.com|googlemail\.com|google\.com|outlook\.com|office365\.com|hotmail\.com|live\.com)$/i

// Connecte un compte IMAP : vérifie IMAP puis SMTP avec ce mot de passe, puis
// enregistre le compte (mot de passe chiffré). Reconnecter garde les réglages
// du compte. Rien n'est enregistré si une étape échoue.
async function connectImapFor(
  window: Electron.BrowserWindow,
  request: MailImapConnectRequest
): Promise<MailResult<null>> {
  const email = request.email.trim()
  const reconnected = request.reconnectId === null ? null : getMailAccount(request.reconnectId)
  if (request.reconnectId !== null) {
    if (reconnected?.service !== 'imap' || reconnected.email.toLowerCase() !== email.toLowerCase())
      return { ok: false, error: 'unknown' }
  }
  const saved = reconnected ? getImapServer(reconnected.id) : null
  const settings = saved ?? request.settings
  if (!settings) return { ok: false, error: 'serverNotFound' }
  if (
    providerOfDomain(addressDomain(email))?.kind === 'oauth' ||
    OAUTH_HOSTS.test(settings.imap.host) ||
    OAUTH_HOSTS.test(settings.smtp.host)
  ) {
    return { ok: false, error: 'oauthOnly' }
  }
  if (!net.isOnline() && settings.imap.host !== '127.0.0.1') return { ok: false, error: 'offline' }
  // Proton Mail Bridge, en local : son certificat auto-signé est épinglé au
  // premier ajout (et gardé ensuite).
  let certificate = saved?.certificate ?? null
  if (settings.imap.host === '127.0.0.1' && certificate === null) {
    certificate = (await readLocalCertificate(settings.imap, 'imap'))?.pem ?? null
    if (certificate === null) return { ok: false, error: 'unavailable' }
  }
  const server = {
    imap: settings.imap,
    smtp: settings.smtp,
    username: settings.username.trim(),
    certificate
  }
  try {
    await testImapAccount(server, request.password)
  } catch (error) {
    return { ok: false, error: failureKind(error) }
  }
  const account = await saveImapAccount(email, request.password, server)
  if (!account) return { ok: false, error: 'encryption' }
  // Nouveau mot de passe : la connexion se rouvre avec lui, et le compte est
  // regardé tout de suite.
  closeImapConnection(account.id)
  watches.delete(account.id)
  if (!window.isDestroyed()) getTabManager(window)?.showMail()
  return { ok: true, value: null }
}

// « Reprendre la signature de Gmail » (PLU-78) : la signature de l'adresse
// dans Gmail remplace celle du compte, nettoyée. Gmail seulement : Microsoft
// Graph ne la donne pas. Sans signature dans Gmail, trop longue ou Gmail
// injoignable, une fenêtre le dit et rien ne change.
export async function importGmailSignature(
  window: Electron.BrowserWindow,
  id: MailAccountId
): Promise<void> {
  const account = getMailAccount(id)
  if (!account || account.service !== 'gmail') return
  const read = providerFor(account).signature
  if (!read) return
  let problem: string | null
  try {
    const html = await read()
    problem = isSignatureEmpty(sanitizeSignatureHtml(html))
      ? 'Ce compte n’a pas de signature dans Gmail.'
      : setMailSignature(id, { html, withReplies: account.signature.withReplies })
        ? null
        : 'La signature de Gmail est trop longue pour Plume Mail.'
  } catch {
    // L'échec de l'appel est déjà dans le journal de Plume Mail.
    problem = 'Gmail n’a pas répondu. Réessaie dans un moment.'
  }
  if (problem === null || window.isDestroyed()) return
  await dialog.showMessageBox(window, {
    type: 'info',
    message: 'Signature de Gmail',
    detail: problem,
    buttons: ['OK'],
    noLink: true
  })
}

// Oublie ce que Plume suivait d'un compte (retiré, ou dont le cache est vidé).
function forgetFollowing(id: MailAccountId): void {
  forgetHistory(id)
  lookedAt.delete(id)
  linksChangedAt.delete(id)
  inboxThreads.delete(id)
  unreadInboxes.delete(id)
  boxReads.delete(id)
}

// « Vider le cache » (PLU-141) : efface du PC tous les mails gardés. Rien ne change
// chez les services ; les pages ouvertes relisent leur liste.
export async function clearMailStorage(): Promise<void> {
  const ids = getMailAccounts().map(({ id }) => id)
  await clearMailCache(ids, () => {
    for (const id of ids) {
      forgetFollowing(id)
      forgetImapAccount(id)
    }
    unreadable.clear()
  })
  for (const window of BrowserWindow.getAllWindows()) {
    sendToAppPages('mail', IPC_CHANNELS.mailRefreshRequest, null, window)
  }
  scheduleUnreadRefresh()
}

// Retire un compte après confirmation : son jeton est révoqué chez Google
// (l'accès disparaît de myaccount.google.com/permissions), puis effacé.
// Microsoft n'a pas de révocation pour une application de bureau : le jeton
// est effacé, et l'on dit où retirer l'accès.
export async function removeMailAccountWithConfirm(
  window: Electron.BrowserWindow,
  id: MailAccountId
): Promise<void> {
  const account = getMailAccount(id)
  if (!account) return
  const isOutlook = account.service === 'outlook'
  const isImap = account.service === 'imap'
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: `Retirer le compte ${account.email} de Plume Mail ?`,
    detail: isImap
      ? 'Plume Mail oublie son mot de passe et ce qu’il gardait de la boîte. ' +
        'Tes messages restent sur le serveur de ta messagerie.'
      : isOutlook
        ? 'Plume Mail oublie sa connexion et n’y aura plus accès. Tes messages restent dans Outlook.'
        : 'Plume Mail n’y aura plus accès : l’autorisation est révoquée chez Google. ' +
          'Tes messages restent dans Gmail.',
    buttons: ['Annuler', 'Retirer le compte'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  if (response !== 1) return
  const token = await removeMailAccount(id)
  accessTokens.delete(id)
  forgetFollowing(id)
  watches.delete(id)
  senderNames.delete(id)
  knownSenders.delete(id)
  forgetGmailAccount(id)
  forgetOutlookAccount(id)
  forgetImapAccount(id)
  folderReads.delete(id)
  // Ses mails gardés sur le PC (PLU-70, PLU-141), et l'index d'un compte IMAP.
  void forgetMailCache(id)
  unreadable.clear()
  // Ses désabonnements retenus (PLU-79).
  forgetUnsubscribes(id)
  // Ses expéditeurs rangés à la main (PLU-136).
  forgetCategoryChoices(id)
  if (isImap) return
  if (isOutlook) {
    if (window.isDestroyed()) return
    await dialog.showMessageBox(window, {
      type: 'info',
      message: 'Le compte est retiré de Plume Mail.',
      detail:
        'Pour retirer aussi l’autorisation chez Microsoft : https://account.live.com/consent/Manage ' +
        '(compte personnel) ou https://myapps.microsoft.com (compte professionnel).',
      buttons: ['OK'],
      noLink: true
    })
    return
  }
  const isRevoked = token !== null && (await revokeToken(token))
  if (!isRevoked && !window.isDestroyed()) {
    await dialog.showMessageBox(window, {
      type: 'info',
      message: 'Le compte est retiré de Plume Mail.',
      detail:
        'Google n’a pas pu être prévenu (hors ligne ?). Retire l’accès de Plume Mail depuis ' +
        'https://myaccount.google.com/permissions.',
      buttons: ['OK'],
      noLink: true
    })
  }
}

// Quand afficher les images distantes (PLU-66) : le réglage est mémorisé, et
// chaque page affiche ou masque celles du message ouvert.
export function setMailRemoteImages(value: MailRemoteImages): void {
  updateSettings({ mailRemoteImages: value })
  notifyState()
}

// « Toujours afficher pour cet expéditeur » : son adresse rejoint la liste
// des réglages (les plus anciennes partent au-delà de MAX_MAIL_IMAGE_SENDERS).
function allowImageSender(address: string): void {
  const senders = getSettings().mailImageSenders
  if (senders.includes(address)) return
  updateSettings({ mailImageSenders: [...senders, address].slice(-MAX_MAIL_IMAGE_SENDERS) })
  notifyState()
}

export function forgetMailImageSenders(): void {
  updateSettings({ mailImageSenders: [] })
  notifyState()
}

// Regroupe la liste par sujet ou par personne : le réglage est mémorisé, et
// chaque page regroupe sa liste en recevant le nouvel état.
export function setMailGrouping(grouping: MailGrouping): void {
  updateSettings({ mailGrouping: grouping })
  notifyState()
  // Les mêmes fils font un autre nombre de conversations.
  void refreshUnread()
}

// « Plume Mail : actualiser » : les pages de Plume Mail de la fenêtre rechargent leur
// liste, relue chez le service même si le cache la connaît.
export function requestMailRefresh(window: Electron.BrowserWindow): void {
  for (const { id } of getMailAccounts()) uncoverBoxes(id)
  sendToAppPages('mail', IPC_CHANNELS.mailRefreshRequest, null, window)
}

// Vérifie qu'une demande vient d'une page de Plume Mail ; sinon, erreur.
function checkMailSender(event: Electron.IpcMainInvokeEvent): void {
  if (!appWindowFromEvent('mail', event)) throw new Error('Émetteur IPC non autorisé')
}

// À appeler une seule fois au démarrage, avant la première fenêtre.
export function setupMail(): void {
  loadMailAccounts()
  setupMailCache(getMailAccounts().map(({ id }) => id))
  onMailAccountsChange(() => {
    // Les identifiants de l'application viennent d'être renseignés : l'erreur
    // qui les réclamait n'a plus lieu d'être.
    const state = getMailAccountsState()
    if (
      (connection.error === 'noClient' && state.hasClient) ||
      (connection.error === 'noOutlookClient' && state.hasOutlookClient)
    ) {
      connection = { ...connection, error: null }
    }
    notifyState()
    // Compte ajouté, retiré ou à reconnecter : la surveillance suit (PLU-68),
    // et la pastille de la barre (PLU-69).
    scheduleWatch()
    const accounts = watchedAccounts()
      .map(({ id }) => id)
      .join()
    if (accounts !== unreadAccounts) {
      unreadAccounts = accounts
      void refreshUnread()
    }
  })

  // IMAP (PLU-73) : le serveur annonce un nouveau mail pendant IDLE, le
  // compte est regardé tout de suite (sauf juste après un regard).
  onImapActivity((accountId) => {
    void watchNow(
      (watch, now) =>
        watch === watchOf(accountId) && watch.failures === 0 && now - watch.lastAt >= 2000
    )
  })

  // En direct (PLU-68) : Plume reprend le focus, les comptes sont regardés
  // tout de suite (sauf juste après un regard, ou en attente après une
  // erreur). Une nouvelle fenêtre relance la surveillance, arrêtée sans fenêtre.
  app.on('browser-window-focus', (_event, window) => {
    if (getTabManager(window) === null || isPrivateWindow(window)) return
    void watchNow((watch, now) => watch.failures === 0 && now - watch.lastAt >= FOCUS_CHECK_GAP_MS)
  })
  app.on('browser-window-created', () => {
    // Ses onglets lui sont attachés juste après sa création.
    setImmediate(scheduleWatch)
  })

  // Interfaces (paramètres, palette) : les comptes, sans jeton.
  ipcMain.handle(IPC_CHANNELS.mailAccountsGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return getMailAccountsState()
  })
  // Place des mails gardés sur le PC (PLU-141).
  ipcMain.handle(IPC_CHANNELS.mailCacheSize, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return mailCacheSize(getMailAccounts().map(({ id }) => id))
  })
  // Barre : le dernier nombre de non lus connu, sans rien demander à Gmail.
  ipcMain.handle(IPC_CHANNELS.mailUnreadGet, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return unread
  })

  // Page de Plume Mail seulement.
  ipcMain.handle(IPC_CHANNELS.mailGetState, (event) => {
    checkMailSender(event)
    markReady(event.sender)
    return mailState()
  })
  ipcMain.handle(IPC_CHANNELS.mailList, (event, query: unknown) => {
    checkMailSender(event)
    if (!isMailListQuery(query)) throw new Error('Demande invalide')
    return listFor(event.sender, query)
  })
  ipcMain.handle(IPC_CHANNELS.mailMore, (event) => {
    checkMailSender(event)
    return moreFor(event.sender)
  })
  ipcMain.handle(IPC_CHANNELS.mailRefresh, (event) => {
    checkMailSender(event)
    return refreshFor(event.sender)
  })
  ipcMain.handle(IPC_CHANNELS.mailConversation, (event, ref: unknown) => {
    checkMailSender(event)
    if (!isMailConversationRef(ref)) throw new Error('Demande invalide')
    return conversationFor(event.sender, ref)
  })
  ipcMain.handle(IPC_CHANNELS.mailOlderMessages, (event) => {
    checkMailSender(event)
    return olderMessagesFor(event.sender)
  })
  ipcMain.handle(IPC_CHANNELS.mailImage, (event, ref: unknown) => {
    checkMailSender(event)
    if (!isMailPartRef(ref)) throw new Error('Demande invalide')
    return imageFor(event.sender, ref)
  })
  ipcMain.handle(IPC_CHANNELS.mailRiskyArchive, (event, ref: unknown) => {
    checkMailSender(event)
    if (!isMailPartRef(ref)) throw new Error('Demande invalide')
    return riskyArchiveFor(event.sender, ref)
  })
  ipcMain.handle(IPC_CHANNELS.mailKnownSender, (event, ref: unknown) => {
    checkMailSender(event)
    if (!isMailMessageRef(ref)) throw new Error('Demande invalide')
    return knownSenderFor(event.sender, ref)
  })
  // Nombres du rail et titre « Mail (3) » (Principale, comme la pastille). Une
  // lecture déjà en cours (lancée par le même regard) sert aux deux.
  ipcMain.handle(IPC_CHANNELS.mailUnreadCounts, (event) => {
    checkMailSender(event)
    return unreadRun ?? refreshUnread()
  })
  ipcMain.handle(IPC_CHANNELS.mailModifyThreads, (event, request: unknown) => {
    checkMailSender(event)
    if (!isMailThreadActionRequest(request)) throw new Error('Demande invalide')
    return modifyThreadsFor(event.sender, request)
  })
  ipcMain.handle(IPC_CHANNELS.mailModifyMessage, (event, request: unknown) => {
    checkMailSender(event)
    if (!isMailMessageActionRequest(request)) throw new Error('Demande invalide')
    return modifyMessageFor(event.sender, request)
  })
  ipcMain.handle(IPC_CHANNELS.mailSend, (event, outgoing: unknown) => {
    checkMailSender(event)
    if (!isMailOutgoing(outgoing)) throw new Error('Message invalide')
    return sendFor(event.sender, outgoing)
  })
  ipcMain.handle(IPC_CHANNELS.mailCancelSend, (event, sendId: unknown) => {
    checkMailSender(event)
    return typeof sendId === 'string' && cancelSend(sendId)
  })
  ipcMain.handle(IPC_CHANNELS.mailSaveDraft, (event, outgoing: unknown) => {
    checkMailSender(event)
    if (!isMailOutgoing(outgoing)) throw new Error('Brouillon invalide')
    return saveDraftFor(event.sender, outgoing)
  })
  // Dossiers (PLU-89) : la liste, le classement, et créer, renommer, supprimer.
  ipcMain.handle(IPC_CHANNELS.mailFolders, (event, force: unknown) => {
    checkMailSender(event)
    return foldersFor(force === true)
  })
  ipcMain.handle(IPC_CHANNELS.mailFileThreads, (event, request: unknown) => {
    checkMailSender(event)
    if (!isMailFileRequest(request)) throw new Error('Demande invalide')
    return fileThreadsFor(event.sender, request)
  })
  ipcMain.handle(IPC_CHANNELS.mailChangeFolder, (event, request: unknown) => {
    checkMailSender(event)
    if (!isMailFolderRequest(request)) throw new Error('Demande invalide')
    return changeFolderFor(request)
  })
  // Désabonnement (PLU-79) : seulement d'un message du fil ouvert par cette page.
  ipcMain.handle(IPC_CHANNELS.mailUnsubscribe, (event, ref: unknown) => {
    checkMailSender(event)
    if (!isMailMessageRef(ref)) throw new Error('Demande invalide')
    return unsubscribeFor(event.sender, ref)
  })
  // Messages sans réponse : ceux d'un autre émetteur sont ignorés.
  // Boutons « Se connecter avec Google / Microsoft » de la fenêtre « Ajouter
  // un compte mail ».
  ipcMain.on(IPC_CHANNELS.mailAddAccount, (event, service: unknown) => {
    const window = appWindowFromEvent('mail', event)
    if (window && isMailOAuthService(service)) void connectMailAccount(window, null, service)
  })
  // Comptes IMAP (PLU-73) : réglages d'une adresse, puis connexion.
  ipcMain.handle(IPC_CHANNELS.mailDiscover, (event, email: unknown) => {
    checkMailSender(event)
    if (!isMailAddress(email)) throw new Error('Demande invalide')
    return discoverFor(email)
  })
  ipcMain.handle(IPC_CHANNELS.mailConnectImap, (event, request: unknown) => {
    checkMailSender(event)
    const window = appWindowFromEvent('mail', event)
    if (!window || !isMailImapConnectRequest(request)) throw new Error('Demande invalide')
    return connectImapFor(window, request)
  })
  // Page d'un fournisseur (mot de passe pour app…), dans un onglet de Plume :
  // seulement les adresses de la table des fournisseurs.
  ipcMain.on(IPC_CHANNELS.mailOpenProviderPage, (event, id: unknown) => {
    const window = appWindowFromEvent('mail', event)
    const link = isMailProviderId(id) ? mailProvider(id).link : null
    if (window && link) getTabManager(window)?.openFromApp(link.url)
  })
  ipcMain.on(IPC_CHANNELS.mailReconnect, (event, id: unknown) => {
    const window = appWindowFromEvent('mail', event)
    if (window && isMailAccountId(id)) void connectMailAccount(window, id)
  })
  ipcMain.on(IPC_CHANNELS.mailOpenInBrowser, (event) => {
    if (appWindowFromEvent('mail', event)) openConsentInBrowser()
  })
  ipcMain.on(IPC_CHANNELS.mailDownload, (event, ref: unknown) => {
    if (appWindowFromEvent('mail', event) && isMailPartRef(ref)) void downloadFor(event.sender, ref)
  })
  ipcMain.on(IPC_CHANNELS.mailAllowImageSender, (event, ref: unknown) => {
    if (appWindowFromEvent('mail', event) && isMailMessageRef(ref))
      allowImageSenderOf(event.sender, ref)
  })
  ipcMain.on(IPC_CHANNELS.mailOpenLink, (event, url: unknown) => {
    if (appWindowFromEvent('mail', event) && typeof url === 'string')
      openMailLink(event.sender, url)
  })
  ipcMain.on(IPC_CHANNELS.mailOpenSettings, (event) => {
    const window = appWindowFromEvent('mail', event)
    if (window) getPanels(window)?.open('settings', null, 'mail')
  })
  ipcMain.on(IPC_CHANNELS.mailCanGoBack, (event, value: unknown) => {
    if (!appWindowFromEvent('mail', event) || typeof value !== 'boolean') return
    if (value) canGoBack.add(event.sender)
    else canGoBack.delete(event.sender)
  })
  ipcMain.on(IPC_CHANNELS.mailConversationClosed, (event) => {
    if (appWindowFromEvent('mail', event)) shownConversations.delete(event.sender)
  })
  ipcMain.on(IPC_CHANNELS.mailSetGrouping, (event, grouping: unknown) => {
    if (appWindowFromEvent('mail', event) && isMailGrouping(grouping)) setMailGrouping(grouping)
  })
  ipcMain.on(IPC_CHANNELS.mailDeleteDraft, (event, ref: unknown) => {
    if (appWindowFromEvent('mail', event) && isMailDraftRef(ref)) deleteDraft(ref)
  })

  // Lien mailto: d'une page web ou d'un mail : un nouveau message prérempli.
  setMailtoHandler((window, address) => {
    const prefill = parseMailto(address)
    return prefill !== null && openMailCompose(window, prefill)
  })
}
