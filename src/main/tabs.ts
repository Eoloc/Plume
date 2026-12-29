// Gestionnaire d'onglets : chaque fenêtre garde la liste ordonnée de ses onglets
// et l'onglet actif. Chaque onglet a sa propre WebContentsView (sa page, son
// historique, son process) ; seule celle de l'onglet actif est visible, à
// l'emplacement que lui donne la barre (src/main/bar.ts). Les commandes du
// registre (src/main/commands.ts) pilotent les onglets et la navigation ;
// les interfaces (fenêtre et palette) reçoivent l'état complet des onglets à
// chaque changement. Au démarrage, les onglets de la session précédente sont
// rouverts (src/main/session-store.ts). Les pages visitées sont enregistrées
// dans l'historique (src/main/history.ts) ; leur icône sert aussi aux favoris
// (src/main/bookmarks.ts). Chaque page s'affiche au zoom mémorisé pour son
// site (src/main/zoom.ts). Les onglets fermés sont gardés, avec leur
// historique, pour pouvoir les rouvrir (Ctrl+Maj+T). Une page qui a obtenu la
// caméra ou le micro (src/main/permissions.ts) le signale dans son état,
// comme une page qui joue du son ; le son d'un onglet se coupe ou se rétablit
// (src/shared/tab-audio.ts).
//
// Les onglets épinglés restent en tête de la liste, dans leur propre zone de
// la barre. Ils ne se ferment pas : Ctrl+W les ramène à leur page d'origine.
//
// Onglets inactifs (PLU-93, src/shared/tab-sleep.ts) : un onglet qu'on n'a
// pas affiché depuis le délai « Mettre en veille les onglets après » est mis
// en veille : sa page est déchargée de la mémoire (son historique est gardé,
// comme celui d'un onglet rouvert au démarrage), il reste à sa place dans la
// barre, grisé, et sa page se recharge dès qu'on l'affiche. Une page qui
// retient son départ (formulaire en cours, beforeunload) ne se met pas en
// veille. Après le délai « Ranger les onglets en veille après », compté
// depuis sa mise en veille, l'onglet est fermé et rangé dans les onglets
// archivés (src/main/archive.ts, comme dans Arc) avec son espace d'origine ;
// la barre propose alors « Annuler » quelques secondes, qui le remet à sa
// place. Les délais se comptent en temps d'usage (src/main/usage-clock.ts) :
// Plume fermé ou PC en veille, rien ne change. Un onglet affiché, épinglé,
// qui joue du son, a une session média, utilise la caméra ou le micro, ou a
// ses outils de développement ouverts, n'est ni mis en veille ni rangé ; un
// espace protégé garde ses onglets (jamais rangés, ou ni l'un ni l'autre).
//
// Dans une fenêtre privée (src/main/private-window.ts), les pages utilisent la
// session privée de la fenêtre, et rien n'est enregistré : ni historique, ni
// icône de favori, ni onglet fermé à rouvrir.
//
// Vue partagée (comme dans Arc) : deux onglets s'affichent côte à côte, chacun
// sa part de la place des pages. Ils s'affichent ensemble dès que l'un des
// deux devient l'onglet actif ; l'onglet actif est celui dont la page a le
// clavier (un clic dans l'autre page la lui donne). Les vues partagées sont
// enregistrées avec la session.
//
// Aperçu d'un lien (src/main/preview.ts, comme « Peek » dans Arc) : un
// Maj+clic sur un lien, ou un lien vers un autre site ouvert depuis un
// onglet épinglé, s'ouvre dans une carte flottante au-dessus des pages, sans
// créer d'onglet. Tant qu'il est ouvert, c'est sa page qui a le clavier et
// sur laquelle agissent la navigation, le zoom et les outils de
// développement. Gardé en onglet, il devient un onglet comme les autres, sa
// page telle quelle.
//
// Profils et espaces (src/main/spaces.ts, comme dans Arc) : chaque espace a
// ses propres onglets (épinglés compris), son onglet actif, ses onglets fermés
// et ses vues partagées. La fenêtre affiche un espace à la fois, et donc son
// profil ; en changer masque les pages de l'un et affiche celles de l'autre,
// sans rien recharger. Pour chaque profil, elle retient le dernier espace
// affiché : revenir au profil le rouvre. Les pages d'un espace utilisent la
// session de son profil (src/main/web-session.ts) ; un espace déplacé vers un
// autre profil rouvre donc ses pages dans la session de celui-ci. Un espace
// supprimé range ses onglets dans les onglets archivés. Une fenêtre privée
// n'a ni profil ni espace : un seul groupe d'onglets, dans sa session privée.
//
// Outils de développement (src/main/devtools.ts) : ceux d'une page
// appartiennent à son onglet. Ancrés, ils prennent une part de la place de
// l'onglet (à droite ou en bas de sa page, y compris dans une vue partagée)
// et ne s'affichent qu'avec lui ; fermer l'onglet les ferme.
//
// Extensions (src/main/extensions.ts) : hors navigation privée, chaque page
// est signalée aux extensions de sa session, ainsi que l'onglet affiché
// (chrome.tabs). Une extension peut à son tour ouvrir, afficher ou fermer un
// onglet ; il s'ouvre dans l'espace affiché du profil de l'extension.
//
// Plume Mail (src/main/mail/, PLU-82) : ce n'est pas un onglet, mais un
// panneau de la fenêtre attaché au bouton Apps de la barre. Sa vue est celle
// d'une page de Plume, pas d'un site : sa propre session, son propre preload
// (src/main/mail/session.ts). Affichée, elle occupe la zone des pages à la
// place des onglets, sans ligne dans la barre d'onglets : elle n'appartient à
// aucun espace, ne s'épingle pas, n'entre ni en vue partagée, ni dans
// l'historique, ni dans les onglets fermés ou archivés. Pendant ce temps,
// aucun onglet n'est actif pour l'interface ; chaque espace garde son onglet
// actif, qui revient quand Mail se range (nouveau clic sur l'icône, onglet
// choisi, lien ouvert depuis Mail…). Une fenêtre n'a qu'une vue Plume Mail,
// créée à la première ouverture puis gardée en vie (conversation et brouillon
// retrouvés), jamais en navigation privée. Elle sort de son icône et y
// rentre en s'animant (src/main/app-panel.ts) ; affichée à la fermeture de
// Plume, elle se rouvre affichée au démarrage. Notes (src/main/notes/,
// PLU-131) est une seconde application, sur le même modèle : une seule
// occupe la zone des pages à la fois, et l'autre garde sa vue, masquée.
//
// Mini-lecteur (src/main/media.ts, PLU-90, comme dans Arc) : la fenêtre
// tient la file de ses onglets en son, tous espaces et profils compris : ce
// qui joue, puis ce qui est en pause, puis ce qui n'a jamais été lancé
// (PLU-97, src/shared/media.ts) ; la barre affiche le premier en grand et
// pilote chacun depuis n'importe quel espace. Un onglet y reste tant que sa
// page a un son pilotable ; il la quitte fermé, à une navigation, ou retiré
// d'un clic sur × (jusqu'à ce qu'il rejoue). Un onglet en réunion (PLU-104)
// y entre aussi, avec son micro, sa caméra et « raccrocher », tant que dure
// la réunion.
//
// Envoi vers un autre espace (PLU-106, src/shared/tab-transfer.ts) : un
// onglet passe d'un espace à l'autre de la fenêtre. Dans le même profil (même
// session), c'est le même onglet, sa page telle quelle : rien ne se recharge,
// une musique continue sans coupure. Vers un autre profil, sa page se rouvre
// dans la session de celui-ci, avec son historique, comme pour un espace
// déplacé. La barre annonce l'envoi quelques secondes (« Y aller »).
//
// D'une fenêtre à l'autre (PLU-137, src/main/tab-windows.ts) : un onglet peut
// passer dans une autre fenêtre normale. C'est le même objet Tab et la même
// WebContentsView, retirée de l'une et posée dans l'autre : rien ne se
// recharge. Ce qui est abonné à la page a été branché par la fenêtre où elle
// est née, et ne l'est jamais une seconde fois : chaque abonnement demande
// donc, au moment d'agir, le gestionnaire de la fenêtre où la page se trouve
// (ownerOf). Dans watch(), createPage() et openDevTools(), `this` ne sert
// jamais dans un écouteur de la page.
//
// Pages d'erreur (src/main/page-errors.ts) : une page qui ne se charge pas,
// qui plante ou ne répond plus affiche la page d'erreur de Plume, posée sur
// elle dans sa propre vue. Tant qu'elle la couvre, la page est masquée ;
// l'onglet garde l'adresse demandée (barre, session), et un onglet planté
// le signale dans son état.

import { join } from 'node:path'
import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { APP_NAME } from '../shared/app'
import {
  IPC_CHANNELS,
  type ClosedTabState,
  type PageDropZone,
  type SplitState,
  type TabId,
  type TabState,
  type KeptNotice,
  type SentNotice,
  type TabsState,
  type TidyNotice
} from '../shared/ipc'
import {
  clampSplitRatio,
  CONTENT_RADIUS,
  dockDevTools,
  SPLIT_DEFAULT_RATIO,
  splitArea,
  type Bounds,
  type DevToolsLayout,
  type PageLayout
} from '../shared/layout'
import { NO_BLOCKED } from '../shared/adblock'
import {
  dismissMedia,
  hasMediaSound,
  isInCall,
  mediaActionFor,
  mediaElapsed,
  mediaPreviousOf,
  mediaSeekTarget,
  nextMediaExpiry,
  promoteMedia,
  siteName,
  updateMediaQueue,
  type MediaCommand,
  type MediaEntry,
  type MediaReport,
  type MediaTabSound,
  type MediaTrack
} from '../shared/media'
import { CALL_ARTIST } from '../shared/media-call'
import type { MediaModeKind } from '../shared/media-modes'
import { clampVolume, stepVolume, TAB_VOLUME_MAX, tabsToMute } from '../shared/tab-audio'
import { isSameSite, isWebUrl, resolveAddress } from '../shared/address'
import type { BookmarkTab } from '../shared/bookmark-tab'
import { isTabUrl } from '../shared/mail'
import {
  sessionKey,
  type ProfileId,
  type ProfileState,
  type SpaceId,
  type SpaceState
} from '../shared/spaces'
import { DEFAULT_ZOOM } from '../shared/zoom'
import { APP_TITLES, appOfUrl, appUrl, type AppId } from '../shared/apps'
import type { ArchivedTabId } from '../shared/archive'
import type { Point } from '../shared/motion-origin'
import type { NoteId } from '../shared/notes'
import type { PageFrame } from '../shared/page-motion'
import {
  attachSideNote,
  canHoldSideNote,
  clampNoteShare,
  noteRatio,
  placeSideNote,
  SIDE_NOTE_SHARE,
  takePageBesideNote,
  type SideNote
} from '../shared/side-note'
import { sleepDelayMs, tabRest, tidyDelayMs, type RestDelays } from '../shared/tab-sleep'
import { transferTabs } from '../shared/tab-transfer'
import { adblockLevelOf, blockedCounts, isAdblockPaused, isAdblockReplaced } from './adblock'
import { archiveTabs, takeArchivedTabs, type ArchiveEntry } from './archive'
import { recordBookmarkFavicon } from './bookmarks'
import {
  DevTools,
  devToolsSize,
  openWindowDevTools,
  setDevToolsSize,
  toggleWindowDevTools,
  type DevToolsPanel
} from './devtools'
import { moveExtensionTab, selectExtensionTab, trackExtensionTab } from './extensions'
import { getPageErrors, hasPageError, watchPageErrors } from './page-errors'
import { setPageWindow, windowOf } from './page-window'
import { faviconOf, type PageFavicon } from './favicons'
import { FullScreen } from './full-screen'
import { recordFavicon, recordTitle, recordVisit } from './history'
import { registerAppPage, sendToInterfaces, windowFromEvent } from './ipc-guard'
import {
  pageCallSince,
  pageMedia,
  sendCallAction,
  sendMediaAction,
  sendMediaMode,
  setPageVolume,
  watchPageMedia
} from './media'
import { localAppPreferences, watchLocalAppView } from './local-app'
import { isMailtoUrl, openMailto } from './mail/mailto'
import { mailPreferences, watchMailView } from './mail/session'
import { isPopup, watchPopups } from './popup-window'
import { getPrivateSession } from './private-window'
import { getSettings } from './settings'
import type { SavedHistory, SavedTabs, SavedWindowTabs } from './session-format'
import {
  getProfile,
  getProfiles,
  getProfileSpaces,
  getSpace,
  getSpaces,
  onSpacesChange,
  profileOfSessionKey,
  spaceSession
} from './spaces'
import { hasShortDelays, usageNow } from './usage-clock'
import { otherNormalWindow } from './windows'
import { profileSession, sessionProfileKey } from './web-session'
import { siteZoom } from './zoom'

const NEW_TAB_TITLE = 'Nouvel onglet'
// Nombre d'onglets fermés qu'on peut rouvrir, comme dans Chrome. Ils ne sont
// gardés qu'en mémoire, le temps que la fenêtre reste ouverte.
const MAX_CLOSED_TABS = 25
// Onglets archivés dont l'espace garde l'identifiant (TabsState.archivedTabIds) :
// de quoi couvrir un « Nettoyer les onglets » d'un coup.
const MAX_ARCHIVED_IDS = 100
// Onglet épinglé : un lien vers un autre site ne s'ouvre en aperçu que si la
// navigation suit de près un clic ou une touche (Entrée, Espace) dans la
// page. Une redirection automatique (connexion à un compte, par exemple)
// reste dans l'onglet.
const GESTURE_DELAY_MS = 1000
// Intervalle entre deux recherches d'onglets à mettre en veille ou à ranger :
// le délai le plus court se compte en heures, une minute de précision suffit.
// Délais raccourcis (développement, src/main/usage-clock.ts) : divisés par
// SHORT_DELAYS_DIVISOR, cherchés toutes les 5 s.
const REST_CHECK_INTERVAL_MS = 60 * 1000
const SHORT_REST_CHECK_INTERVAL_MS = 5 * 1000
const SHORT_DELAYS_DIVISOR = 60
// Durée de la notice « 3 onglets inactifs rangés · Annuler » de la barre.
const TIDY_NOTICE_MS = 10 * 1000
// Durée de la notice « Envoyé vers Travail · Y aller » (PLU-106).
const SENT_NOTICE_MS = 6 * 1000
// Durée de la notice « Cache de exemple.fr vidé » (PLU-115).
const CACHE_NOTICE_MS = 4 * 1000
// Durée de la notice « Gardé dans Notes · Ouvrir » (PLU-133).
const KEPT_NOTICE_MS = 4200

interface Tab {
  id: TabId
  view: WebContentsView
  // Vrai dès qu'une adresse a été demandée. Avant, la vue reste masquée et
  // l'interface montre son état vide.
  hasPage: boolean
  // Vrai dès qu'une page s'est affichée. Une adresse qui ne mène qu'à un
  // fichier à télécharger n'affiche rien : l'onglet reste vide.
  hasShownPage: boolean
  // Icône du site, celle de sa page (src/main/favicons.ts).
  favicon: PageFavicon
  // Onglet depuis lequel celui-ci a été ouvert par un lien : on y revient
  // quand on le ferme.
  openerId: TabId | null
  // Historique rouvert depuis la session précédente, en attente : la page n'est
  // chargée qu'au premier affichage de l'onglet. null ensuite.
  pendingHistory: SavedHistory | null
  // Onglet épinglé : l'adresse de la page où il a été épinglé, où Ctrl+W le
  // ramène. null pour un onglet qui n'est pas épinglé.
  pinnedUrl: string | null
  // Adresse du favori depuis lequel l'onglet a été ouvert, null sinon : un
  // clic sur ce favori y revient (PLU-111, src/shared/bookmark-tab.ts).
  bookmarkUrl: string | null
  // La page a obtenu la caméra, le micro.
  usesCamera: boolean
  usesMicrophone: boolean
  // Dernière fois que l'onglet a été affiché, ou qu'il a cessé de l'être, sur
  // l'horloge d'usage (src/main/usage-clock.ts) : de là part le délai de mise
  // en veille. En heure réelle (Date.now()) pour lastSeenAt, que montre
  // l'infobulle d'un onglet en veille.
  lastActiveAt: number
  lastSeenAt: number
  // Mise en veille, sur l'horloge d'usage : de là part le délai de
  // rangement. null pour un onglet qui n'est pas en veille.
  asleepAt: number | null
  // La page est en train de se décharger (sa page décide si elle le permet).
  isFallingAsleep: boolean
  // Volume de l'onglet, de 0 à 1 (PLU-96) : il suit l'onglet, d'une page à
  // l'autre, et il est enregistré avec lui.
  volume: number
  // Note rapide posée à côté de la page (PLU-134, src/shared/side-note.ts),
  // null sinon. Un onglet en vue partagée n'en a pas.
  sideNote: SideNote | null
  // Outils de développement de la page, null s'ils sont fermés.
  devtools: DevTools | null
}

// Animation du panneau des applications (src/main/app-panel.ts) : la carte sort
// de son départ ou y rentre (animate, sinon d'un coup), et le panneau appelle
// placeApp() au moment de poser ou de retirer la vue de l'application.
export interface AppAnimator {
  open: (app: AppId, page: Electron.WebContents, animate: boolean) => void
  close: (animate: boolean) => void
}

// Animation des pages de la vue partagée (PLU-84, src/main/page-motion.ts).
// Les pages affichées avant le changement (before) sont capturées, puis le
// voile appelle apply : les pages prennent leur nouvelle place, celles de
// `hidden` restant cachées sous les cartes animées, jusqu'à reveal.
export interface PageMotionRun {
  before: PageFrame[]
  after: PageFrame[]
  activeId: TabId | null
  pageOf: (id: TabId) => Electron.WebContents | null
  apply: (hidden: TabId[]) => void
  reveal: () => void
}

export interface PageAnimator {
  start: (run: PageMotionRun) => void
  // Arrête l'animation en cours, s'il y en a une : le voile s'efface.
  cancel: () => void
}

// De quoi rouvrir un onglet fermé ou archivé tel qu'il était.
interface ReopenedTab {
  history: SavedHistory
  favicon: string | null
  volume: number
  bookmarkUrl: string | null
  sideNote: SideNote | null
}

// Onglet fermé, de quoi le rouvrir tel qu'il était.
interface ClosedTab {
  // Identifiant qu'avait l'onglet ; l'onglet rouvert en reçoit un nouveau.
  id: TabId
  // Position de l'onglet parmi les onglets non épinglés au moment de sa fermeture.
  index: number
  history: SavedHistory
  favicon: string | null
  volume: number
  bookmarkUrl: string | null
  sideNote: SideNote | null
}

// Onglets rangés automatiquement d'un coup (PLU-93) : de quoi les remettre à
// leur place (« Annuler »), tant que la barre le propose.
interface TidyBatch {
  id: number
  tabs: {
    archivedId: ArchivedTabId
    spaceId: SpaceId | null
    // Position de l'onglet parmi les onglets non épinglés de son espace.
    index: number
  }[]
  timer: NodeJS.Timeout
}

// Vue partagée : deux onglets affichés côte à côte.
interface Split {
  // Onglet de gauche, puis celui de droite.
  tabIds: SplitState
  // Part de la largeur donnée à la page de gauche (src/shared/layout.ts).
  ratio: number
}

// Onglets d'un espace dans la fenêtre. Une fenêtre privée n'en a qu'un, sans
// espace (spaceId null), dans sa session privée.
interface SpaceTabs {
  spaceId: SpaceId | null
  // Nom de session du profil de l'espace (ProfileState.session) et session
  // de ses pages.
  session: string | null
  webSession: Electron.Session
  tabs: Tab[]
  activeTabId: TabId | null
  // Onglets fermés, du plus ancien au plus récent.
  closedTabs: ClosedTab[]
  // Derniers onglets archivés, du plus ancien au plus récent (TabsState).
  archivedTabIds: TabId[]
  splits: Split[]
}

// Aperçu d'un lien ouvert au-dessus des pages (src/main/preview.ts).
export interface PagePreview {
  page: Electron.WebContents
  // Donne le clavier à l'aperçu : à sa page, ou à son voile tant que la page
  // n'est pas encore affichée.
  focus: () => void
}

interface CreateTabOptions {
  // Adresse à charger tout de suite ; null pour un onglet vide.
  url: string | null
  // Faux pour un onglet ouvert en arrière-plan (Ctrl+clic sur un lien).
  activate: boolean
  openerId: TabId | null
  // Adresse du favori ouvert dans cet onglet (Tab.bookmarkUrl).
  bookmarkUrl?: string
}

// Onglet qui va changer de fenêtre (PLU-137).
export interface MovedTab {
  id: TabId
  title: string
  favicon: string | null
  page: Electron.WebContents
  noteId: NoteId | null
}

// Appelée pour l'interface de la fenêtre (frame), pour chaque nouvelle page
// (celle d'une application : app, ou notes pour Notes), pour chaque page d'erreur posée sur une page
// (interface), puis pour les outils de développement de chaque page à leur
// ouverture : de quoi y brancher les raccourcis clavier. arrival : une page
// venue d'une autre fenêtre (PLU-137), déjà branchée là où elle est née.
type WebContentsListener = (
  webContents: Electron.WebContents,
  kind: 'frame' | 'page' | 'app' | 'notes' | 'interface' | 'devtools' | 'arrival'
) => void

// Interface posée sur une page (la barre de recherche dans la page) qui peut
// prendre le clavier à sa place : renvoie l'interface qui doit le recevoir,
// ou null pour la page elle-même.
type PageFocusTarget = (page: Electron.WebContents) => Electron.WebContents | null

// Compteur global : un identifiant n'est jamais réutilisé, même entre fenêtres.
let nextTabId = 1
let nextTidyBatchId = 1
let nextSentNoticeId = 1

export class TabManager {
  private readonly window: BrowserWindow
  private readonly onWebContents: WebContentsListener
  private readonly isPrivate: boolean
  // Onglets de chaque espace ouvert dans la fenêtre, et ceux de l'espace affiché.
  private readonly groups: SpaceTabs[] = []
  private current: SpaceTabs
  // Dernier espace affiché de chaque profil.
  private readonly activeSpaceByProfile = new Map<ProfileId, SpaceId>()
  private isNotifyScheduled = false
  private readonly stateListeners: (() => void)[] = []
  private readonly spaceListeners: (() => void)[] = []
  // Emplacement des pages dans la fenêtre, fixé par la barre. Les deux pages
  // d'une vue partagée se le partagent.
  private pageBounds: Bounds = { x: 0, y: 0, width: 0, height: 0 }
  private readonly pageBoundsListeners: ((bounds: Bounds, isFinal: boolean) => void)[] = []
  // Plein écran, barre masquée (PLU-126) : les pages touchent les bords de
  // l'écran, coins droits. Fixé par la barre, avec pageBounds.
  private isEdgeToEdge = false
  private readonly fullScreen: FullScreen
  private readonly fullScreenListeners: (() => void)[] = []
  private readonly pointerListeners: ((point: Point) => void)[] = []
  private pageFocusTarget: PageFocusTarget | null = null
  // Note posée à côté d'un onglet, si c'est là qu'était le clavier (PLU-134).
  private sideNoteFocus: ((note: SideNote) => Electron.WebContents | null) | null = null
  // Interface posée par-dessus les pages (la page des paramètres) : tant
  // qu'elle est ouverte, elle reçoit le clavier à la place de la page web.
  private cover: Electron.WebContents | null = null
  // Aperçu d'un lien ouvert au-dessus des pages, et de quoi en ouvrir un.
  private preview: PagePreview | null = null
  private previewOpener: ((url: string) => void) | null = null
  // Dernier clic dans une page, en coordonnées de la fenêtre : l'aperçu
  // d'un lien sort de là (PLU-84).
  private lastPointer: { point: Point; at: number } | null = null
  // Animation des pages de la vue partagée (PLU-84) : l'animateur, les pages
  // d'avant à remplacer une fois capturées (pendingMotion), et les pages
  // posées à leur nouvelle place mais cachées sous le voile.
  private pageAnimator: PageAnimator | null = null
  private pendingMotion: { before: readonly Tab[] } | null = null
  private motionHidden = new Set<TabId>()
  // La page active avait le clavier quand l'animation l'a cachée.
  private motionTookKeyboard = false
  // Vue de chaque application, créée à sa première ouverture puis gardée en vie.
  private readonly appViews = new Map<AppId, WebContentsView>()
  // Application affichée : c'est l'état de référence, que l'interface reçoit
  // aussitôt. La vue elle-même n'est posée (placedApp) qu'une fois la carte
  // de l'animation arrivée sur la zone des pages.
  private shownApp: AppId | null = null
  // Dernier écran d'accueil annoncé au cadre (PageLayout.isEmpty, PLU-86).
  private isLayoutEmpty: boolean | null = null
  private placedApp: AppId | null = null
  private appAnimator: AppAnimator | null = null
  // File du mini-lecteur (PLU-90, PLU-97), dans son ordre d'affichage, et
  // minuteur du prochain onglet sur le départ.
  private mediaQueue: MediaEntry[] = []
  private mediaTimer: NodeJS.Timeout | null = null
  // Derniers onglets rangés automatiquement, tant que la barre propose
  // « Annuler » (PLU-93).
  private tidyBatch: TidyBatch | null = null
  // Dernier onglet envoyé vers un autre espace, tant que la barre l'annonce
  // (PLU-106), et le minuteur qui retire la notice.
  private sentNotice: { notice: SentNotice; timer: NodeJS.Timeout } | null = null
  // Site dont le cache vient d'être vidé, tant que la barre l'annonce (PLU-115).
  private cacheNotice: { site: string; timer: NodeJS.Timeout } | null = null
  private keptNotice: { notice: KeptNotice; timer: NodeJS.Timeout } | null = null
  private keptCount = 0

  constructor(window: BrowserWindow, onWebContents: WebContentsListener) {
    this.window = window
    this.onWebContents = (webContents, kind) => {
      onWebContents(webContents, kind)
      if (kind !== 'arrival') this.watchPointer(webContents)
    }
    this.fullScreen = new FullScreen(window, () => {
      for (const listener of this.fullScreenListeners) listener()
    })
    const privateSession = getPrivateSession(window)
    this.isPrivate = privateSession !== null
    // La fenêtre s'ouvre sur le premier espace ; restore() affiche ensuite
    // celui de la session précédente.
    const [firstSpace] = getSpaces()
    if (privateSession || !firstSpace) {
      this.current = createGroup(null, null, privateSession ?? profileSession(null))
      this.groups.push(this.current)
    } else {
      this.current = this.groupFor(firstSpace)
      this.activeSpaceByProfile.set(firstSpace.profileId, firstSpace.id)
    }
    const stopWatchingSpaces = privateSession
      ? null
      : onSpacesChange(() => {
          this.syncSpaces()
        })

    // Interface de la fenêtre (barre de titre, onglets…).
    onWebContents(window.webContents, 'frame')
    // Elle dessine la carte des pages dès son chargement.
    window.webContents.on('did-finish-load', () => {
      this.sendPageLayout()
    })

    // Les onglets inactifs sont mis en veille, puis rangés, au fil du temps
    // d'usage (sauf en navigation privée).
    const restTimer = this.isPrivate
      ? null
      : setInterval(
          () => {
            this.restInactive()
          },
          hasShortDelays() ? SHORT_REST_CHECK_INTERVAL_MS : REST_CHECK_INTERVAL_MS
        )

    // Les pages ne sont pas détruites avec la fenêtre : on les ferme explicitement.
    window.on('closed', () => {
      if (restTimer) clearInterval(restTimer)
      if (this.tidyBatch) clearTimeout(this.tidyBatch.timer)
      if (this.sentNotice) clearTimeout(this.sentNotice.timer)
      if (this.cacheNotice) clearTimeout(this.cacheNotice.timer)
      if (this.keptNotice) clearTimeout(this.keptNotice.timer)
      if (this.mediaTimer) clearTimeout(this.mediaTimer)
      stopWatchingSpaces?.()
      for (const group of this.groups) {
        for (const tab of group.tabs) {
          tab.devtools?.close()
          tab.view.webContents.close()
        }
        group.tabs.length = 0
      }
      for (const view of this.appViews.values()) view.webContents.close()
    })
  }

  // Gestionnaire de la fenêtre où cette page se trouve en ce moment (PLU-137).
  private ownerOf(webContents: Electron.WebContents): TabManager {
    return getTabManager(windowOf(webContents, this.window)) ?? this
  }

  // Ce qui suit agit sur les onglets de l'espace affiché, sauf mention contraire.
  private get tabs(): Tab[] {
    return this.current.tabs
  }

  private get activeTabId(): TabId | null {
    return this.current.activeTabId
  }

  private set activeTabId(id: TabId | null) {
    this.current.activeTabId = id
  }

  private get closedTabs(): ClosedTab[] {
    return this.current.closedTabs
  }

  private get splits(): Split[] {
    return this.current.splits
  }

  // Session des pages affichées : celle du profil, ou de la fenêtre privée.
  getWebSession(): Electron.Session {
    return this.current.webSession
  }

  // Espace affiché, null dans une fenêtre privée.
  getSpace(): SpaceState | null {
    return this.current.spaceId === null ? null : getSpace(this.current.spaceId)
  }

  // Profil de l'espace affiché, null dans une fenêtre privée.
  getProfile(): ProfileState | null {
    const space = this.getSpace()
    return space ? getProfile(space.profileId) : null
  }

  // Appelée quand la fenêtre affiche un autre espace, ou que celui-ci change
  // (nom, couleur, profil).
  onSpaceChange(listener: () => void): void {
    this.spaceListeners.push(listener)
  }

  // Affiche un autre espace : ses pages remplacent tout de suite celles de
  // l'espace affiché, qui restent ouvertes, masquées. Son onglet actif
  // reprend le clavier.
  switchSpace(id: SpaceId): void {
    const space = getSpace(id)
    if (this.isPrivate || !space || space.id === this.current.spaceId) return
    this.showGroup(this.groupFor(space))
  }

  // Affiche un autre profil, sur le dernier espace qu'on y a affiché.
  switchProfile(id: ProfileId): void {
    const space = this.isPrivate ? null : this.shownSpaceOf(id)
    if (space) this.switchSpace(space.id)
  }

  // Espace à afficher pour un profil : le dernier affiché dans la fenêtre,
  // s'il en fait toujours partie, sinon son premier.
  private shownSpaceOf(profileId: ProfileId): SpaceState | null {
    const remembered = this.activeSpaceByProfile.get(profileId)
    const space = remembered === undefined ? null : getSpace(remembered)
    if (space?.profileId === profileId) return space
    return getProfileSpaces(profileId)[0] ?? null
  }

  // Place les pages. Pendant une animation de la barre (isFinal faux), seules
  // les pages affichées suivent, image par image : redimensionner aussi les
  // pages masquées ralentirait l'animation. Elles sont replacées à la dernière image.
  // isEdgeToEdge : les pages touchent les bords de l'écran, sans coins arrondis.
  setPageBounds(bounds: Bounds, isFinal: boolean, isEdgeToEdge: boolean): void {
    // Une page qui change de place n'attend pas la fin d'une animation de la
    // vue partagée : celle-ci s'arrête, les pages prennent leur vraie place.
    this.finishPageMotion()
    this.pageBounds = bounds
    this.isEdgeToEdge = isEdgeToEdge
    const shown = this.shownTabs()
    for (const tab of this.tabs) {
      if (isFinal || shown.includes(tab)) this.placeTab(tab)
    }
    this.layoutApps(isFinal)
    this.notifyLayout(isFinal)
  }

  // Appelée à chaque déplacement de la page de l'onglet actif, image par image
  // pendant une animation de la barre : de quoi y garder accrochée une
  // interface flottante. En vue partagée, c'est la part de l'onglet actif.
  // isFinal : faux pendant une animation de la barre (voir setPageBounds).
  onPageBoundsChange(listener: (bounds: Bounds, isFinal: boolean) => void): void {
    this.pageBoundsListeners.push(listener)
  }

  // Appelée quand la fenêtre, ou l'une de ses pages, entre en plein écran ou en sort.
  onFullScreenChange(listener: () => void): void {
    this.fullScreenListeners.push(listener)
  }

  // Appelée quand la souris bouge au-dessus d'une page qui touche les bords de
  // l'écran, sans bouton enfoncé ; point en coordonnées de la fenêtre.
  onEdgeToEdgePointer(listener: (point: Point) => void): void {
    this.pointerListeners.push(listener)
  }

  // Suit la souris au-dessus d'une vue posée sur la zone des pages. Rien
  // n'est calculé tant que les pages ne touchent pas les bords de l'écran.
  watchPointer(webContents: Electron.WebContents): void {
    // Un geste en cours (texte sélectionné, curseur d'une vidéo) peut aller
    // jusqu'au bord. L'événement ne dit pas quels boutons sont enfoncés.
    let isPressed = false
    webContents.on('before-mouse-event', (_event, mouse) => {
      if (mouse.type === 'mouseDown') isPressed = true
      if (mouse.type === 'mouseUp' || mouse.type === 'mouseEnter') isPressed = false
      const owner = this.ownerOf(webContents)
      if (!owner.isEdgeToEdge || isPressed || mouse.type !== 'mouseMove') return
      if (owner.window.isDestroyed()) return
      const view = owner.window.contentView.children.find(
        (child) => child instanceof WebContentsView && child.webContents === webContents
      )
      if (!view) return
      const { x, y } = view.getBounds()
      for (const listener of owner.pointerListeners) listener({ x: x + mouse.x, y: y + mouse.y })
    })
  }

  // Vrai si cette page a une vidéo en plein écran qui doit couvrir tout
  // l'écran : barre masquée, devant tout le reste.
  isCovering(page: Electron.WebContents): boolean {
    return this.isEdgeToEdge && this.fullScreen.has(page)
  }

  // Vrai si la page affichée (onglet ou aperçu) couvre tout l'écran.
  isPageCovering(): boolean {
    if (this.preview && this.isCovering(this.preview.page)) return true
    return this.shownTabs().some((tab) => this.isCovering(tab.view.webContents))
  }

  // Rayon des coins des pages.
  get pageRadius(): number {
    return this.isEdgeToEdge ? 0 : CONTENT_RADIUS
  }

  setPageFocusTarget(target: PageFocusTarget): void {
    this.pageFocusTarget = target
  }

  setSideNoteFocus(target: (note: SideNote) => Electron.WebContents | null): void {
    this.sideNoteFocus = target
  }

  // Application affichée : aucun onglet n'est actif pour l'interface.
  getState(): TabsState {
    return {
      tabs: this.tabs.map(getTabState),
      activeTabId: this.shownApp !== null ? null : this.activeTabId,
      closedTabs: this.closedTabs.map(getClosedTabState).reverse(),
      archivedTabIds: [...this.current.archivedTabIds],
      splits: this.splits.map(({ tabIds: [left, right] }) => [left, right]),
      spaceId: this.current.spaceId,
      shownApp: this.shownApp,
      media: this.mediaTracks(),
      tidyNotice: this.tidyNotice(),
      sentNotice: this.sentNotice?.notice ?? null,
      cacheNotice: this.cacheNotice?.site ?? null,
      keptNotice: this.keptNotice?.notice ?? null,
      // Le seul onglet d'une fenêtre n'a pas à en changer pour être seul.
      canTearOff: !this.isPrivate && this.countTabs() > 1,
      hasOtherWindow: !this.isPrivate && otherNormalWindow(this.window) !== null
    }
  }

  // Emplacement des pages affichées, pour la carte que le cadre dessine dessous.
  getPageLayout(): PageLayout {
    const shown = this.shownTabs()
    const devtools = shown.flatMap((tab): DevToolsLayout[] => {
      const docked = this.dockedLayout(tab)
      return docked ? [{ bounds: docked.devtools, dock: docked.dock }] : []
    })
    const [first] = shown
    const isEmpty = !this.isShowingPage()
    // Une vidéo couvre tout l'écran : rien à dessiner d'autre que sa carte.
    if (shown.some((tab) => this.isCovering(tab.view.webContents))) {
      const pages = [this.pageBounds]
      const defaultRatio = SPLIT_DEFAULT_RATIO
      return { pages, slots: pages, activeIndex: null, defaultRatio, devtools: [], isEmpty }
    }
    // Une note à côté de la page : sa carte a sa propre vue (src/main/quick-note).
    if (first?.sideNote) {
      const { side } = first.sideNote
      const { page, note } = placeSideNote(this.pageBounds, first.sideNote)
      const inOrder = (bounds: Bounds): Bounds[] => (side === 0 ? [note, bounds] : [bounds, note])
      return {
        pages: inOrder(this.boundsOf(first)),
        slots: inOrder(page),
        activeIndex: null,
        defaultRatio: noteRatio(side, SIDE_NOTE_SHARE),
        devtools,
        isEmpty
      }
    }
    if (shown.length < 2) {
      return {
        pages: [first ? this.boundsOf(first) : this.pageBounds],
        slots: [this.pageBounds],
        activeIndex: null,
        defaultRatio: SPLIT_DEFAULT_RATIO,
        devtools,
        isEmpty
      }
    }
    return {
      pages: shown.map((tab) => this.boundsOf(tab)),
      slots: shown.map((tab) => this.slotOf(tab)),
      activeIndex: shown.findIndex((tab) => tab.id === this.activeTabId),
      defaultRatio: SPLIT_DEFAULT_RATIO,
      devtools,
      isEmpty
    }
  }

  // Appelée après chaque changement des onglets (au plus une fois par série
  // d'événements), par exemple pour enregistrer la session.
  onStateChange(listener: () => void): void {
    this.stateListeners.push(listener)
  }

  // Onglets de chaque espace, à enregistrer pour les rouvrir au prochain
  // démarrage, l'espace affiché et Plume Mail s'il l'est. Les onglets
  // affichés (ou sur lesquels Plume Mail reviendra) le sont encore à
  // l'instant de l'enregistrement.
  getSession(): SavedWindowTabs {
    const shown = this.selectedTabs()
    const usage = usageNow()
    const now = Date.now()
    return {
      spaces: this.groups.flatMap(({ spaceId, tabs, activeTabId, splits }) => {
        if (spaceId === null || tabs.length === 0) return []
        const indexOf = (id: TabId | null): number => tabs.findIndex((tab) => tab.id === id)
        return [
          {
            spaceId,
            tabs: tabs.map((tab) => {
              const isShown = shown.includes(tab)
              return {
                history: getHistory(tab),
                favicon: tab.favicon.image,
                pinnedUrl: tab.pinnedUrl,
                bookmarkUrl: tab.bookmarkUrl,
                lastActiveAt: isShown ? usage : tab.lastActiveAt,
                asleepAt: tab.asleepAt,
                lastSeenAt: isShown ? now : tab.lastSeenAt,
                volume: tab.volume,
                sideNote: tab.sideNote
              }
            }),
            activeIndex: Math.max(0, indexOf(activeTabId)),
            // Chaque vue partagée désigne ses onglets par leur position dans la liste.
            splits: splits.map(({ tabIds: [left, right], ratio }) => ({
              tabs: [indexOf(left), indexOf(right)],
              ratio
            }))
          }
        ]
      }),
      activeSpaceId: this.current.spaceId ?? getSpaces()[0]?.id ?? 0,
      activeSpaceByProfile: [...this.activeSpaceByProfile].map(([profileId, spaceId]) => ({
        profileId,
        spaceId
      })),
      shownApp: this.shownApp
    }
  }

  // Rouvre les onglets de chaque espace de la session précédente, puis
  // affiche l'espace qui l'était. Seul son onglet actif charge sa page tout de
  // suite ; les autres affichent le titre et l'icône enregistrés et ne
  // chargent la leur qu'une fois affichés : le démarrage reste rapide, quel
  // que soit le nombre d'onglets. Les onglets en veille le restent ; aucun
  // n'est mis en veille ni rangé à cause du temps passé Plume fermé (PLU-93).
  restore(session: SavedWindowTabs): void {
    if (this.isPrivate) return
    for (const saved of session.spaces) {
      const space = getSpace(saved.spaceId)
      if (space) this.restoreTabs(this.groupFor(space), saved)
    }
    for (const { profileId, spaceId } of session.activeSpaceByProfile) {
      if (getSpace(spaceId)?.profileId === profileId) {
        this.activeSpaceByProfile.set(profileId, spaceId)
      }
    }
    const activeSpace = getSpace(session.activeSpaceId)
    const isSpaceChanged = activeSpace !== null && activeSpace.id !== this.current.spaceId
    if (activeSpace) {
      this.current = this.groupFor(activeSpace)
      this.activeSpaceByProfile.set(activeSpace.profileId, activeSpace.id)
    }
    // L'onglet actif s'affiche, avec l'autre onglet de sa vue partagée s'il en a une.
    const active = this.activeTabId
    this.activeTabId = null
    if (active !== null) this.activate(active)
    // Une application était affichée : elle revient affichée, sans animation.
    if (session.shownApp !== null) this.showApp(session.shownApp, false)
    this.scheduleNotify()
    if (isSpaceChanged) for (const listener of this.spaceListeners) listener()
  }

  // Rouvre les onglets d'un espace, sans les afficher.
  private restoreTabs(group: SpaceTabs, saved: SavedTabs): void {
    const restored = saved.tabs.map((savedTab) => {
      const history = savedTab.history
      const tab = this.addTab(this.createPage(group), null, group)
      tab.hasPage = savedTab.history !== null
      tab.pendingHistory = savedTab.history
      tab.favicon.restore(savedTab.favicon, currentUrl(history))
      tab.pinnedUrl = savedTab.pinnedUrl
      tab.bookmarkUrl = savedTab.bookmarkUrl
      tab.sideNote = tab.hasPage ? savedTab.sideNote : null
      tab.lastActiveAt = savedTab.lastActiveAt
      tab.lastSeenAt = savedTab.lastSeenAt
      tab.asleepAt = savedTab.asleepAt
      this.applyVolume(tab, savedTab.volume)
      return tab
    })
    // Les épinglés passent en tête, dans leur ordre (le tri garde l'ordre des égaux).
    group.tabs.sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)))
    // Les vues partagées désignent leurs onglets par leur position dans la session.
    for (const {
      tabs: [left, right],
      ratio
    } of saved.splits) {
      const leftTab = restored[left]
      const rightTab = restored[right]
      if (leftTab?.hasPage && rightTab?.hasPage) {
        group.splits.push({ tabIds: [leftTab.id, rightTab.id], ratio })
        leftTab.sideNote = null
        rightTab.sideNote = null
      }
    }
    // Sessions antérieures : les deux onglets d'une vue partagée n'y sont pas
    // forcément voisins.
    this.joinSplits(group)
    group.activeTabId = (restored[saved.activeIndex] ?? restored[0])?.id ?? null
  }

  // État d'un onglet (adresse, titre, icône) ; par défaut, de l'onglet actif.
  // null si l'onglet n'existe pas (ou, par défaut, si Plume Mail est affiché).
  getTabState(id = this.getActiveTab()?.id): TabState | null {
    const tab = this.tabs.find((other) => other.id === id)
    return tab ? getTabState(tab) : null
  }

  // Onglets de l'espace affiché, de quoi retrouver celui d'un favori
  // (PLU-111). Ceux affichés (ou sur lesquels Plume Mail reviendra) le sont
  // encore à l'instant, et l'onglet actif passe avant l'autre onglet de sa
  // vue partagée.
  getBookmarkTabs(): BookmarkTab<TabId>[] {
    const shown = this.selectedTabs()
    const now = Date.now()
    const lastSeenAt = (tab: Tab): number => {
      if (tab.id === this.activeTabId) return Infinity
      return shown.includes(tab) ? now : tab.lastSeenAt
    }
    return this.tabs.map((tab) => ({
      id: tab.id,
      url: getTabState(tab).url,
      bookmarkUrl: tab.bookmarkUrl,
      lastSeenAt: lastSeenAt(tab)
    }))
  }

  // Lie un onglet au favori qui vient de le retrouver (Tab.bookmarkUrl).
  linkBookmark(id: TabId, bookmarkUrl: string): void {
    const tab = this.tabs.find((other) => other.id === id)
    if (!tab) return
    tab.bookmarkUrl = bookmarkUrl
    this.scheduleNotify()
  }

  // Onglet actif ; null si une application est affichée à la place des onglets.
  getActiveTab(): Tab | null {
    return this.shownApp !== null ? null : this.selectedTab()
  }

  // Onglet actif de l'espace affiché, même caché par Plume Mail : celui qui
  // reviendra quand Plume Mail se rangera.
  private selectedTab(): Tab | null {
    return this.tabs.find((tab) => tab.id === this.activeTabId) ?? null
  }

  // Vrai si une page est affichée : celle de l'onglet actif, ou une application.
  // Sinon (onglet vide, espace sans onglet), la palette attend une adresse.
  isShowingPage(): boolean {
    return this.shownApp !== null || (this.getActiveTab()?.hasPage ?? false)
  }

  // Page de l'onglet actif, sur laquelle agit la navigation.
  getActivePage(): Electron.WebContents | null {
    return this.getActiveTab()?.view.webContents ?? null
  }

  // Crée la vue d'une page web de la fenêtre, masquée et pas encore posée
  // dans la fenêtre : celle d'un onglet, ou celle d'un aperçu, qui pourra
  // devenir un onglet (adopt). Sa page reçoit les raccourcis, le menu du clic
  // droit, le zoom de son site, et ses visites sont enregistrées dans
  // l'historique. Elle prend la session de son espace (par défaut, l'espace affiché).
  createPage(group = this.current): WebContentsView {
    // Les pages web n'ont aucun accès à Node ni au preload de l'interface.
    // Hors navigation privée, elles reçoivent leur propre script, isolé, celui
    // du gestionnaire de mots de passe (src/preload/web.ts).
    // nodeIntegrationInSubFrames charge aussi les scripts des pages dans leurs
    // iframes : le bloqueur y exécute les scriptlets dès le début du document
    // (src/preload/adblock-page.ts). Malgré son nom, il ne donne pas Node aux
    // iframes : la sandbox l'interdit. Chaque script vérifie lui-même s'il
    // doit agir dans une iframe (celui des mots de passe s'y refuse).
    const view = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: true,
        sandbox: true,
        session: group.webSession,
        ...(this.isPrivate ? {} : { preload: join(__dirname, '../preload/web.js') })
      }
    })
    view.setVisible(false)
    const { webContents } = view
    setPageWindow(webContents, this.window)
    this.onWebContents(webContents, 'page')
    this.watchErrors(view, false)
    FullScreen.watch(webContents, () => this.ownerOf(webContents).fullScreen)
    // Un lien « nouvel onglet » d'une fenêtre surgissante ouvre un onglet,
    // à côté de celui de la page qui l'a fait naître.
    watchPopups(
      () => windowOf(webContents, this.window),
      webContents,
      (url) => {
        const owner = this.ownerOf(webContents)
        const opener = owner.allTabs().find((tab) => tab.view.webContents === webContents)
        owner.create({ url, activate: true, openerId: opener?.id ?? null })
      }
    )
    // Nouvelle page : elle prend le zoom mémorisé pour son site.
    webContents.on('did-navigate', () => {
      applyZoom(webContents)
    })
    if (!this.isPrivate) watchHistory(webContents)
    return view
  }

  // Suit les échecs de la page d'une vue (src/main/page-errors.ts) ; ses
  // pages d'erreur reçoivent les raccourcis clavier, comme la page.
  private watchErrors(view: WebContentsView, isApp: boolean): void {
    const page = view.webContents
    watchPageErrors(this.window, view, isApp, (webContents) => {
      this.ownerOf(page).onWebContents(webContents, 'interface')
    })
  }

  // Vue d'une application dans la fenêtre, créée à la première demande : une
  // page de Plume, avec sa session et son preload (src/main/mail/session.ts,
  // src/main/local-app.ts), et pas les scripts, l'historique, les
  // extensions ni le menu du clic droit des pages web. Elle passe sous les
  // autres vues, comme les pages, et se charge aussitôt, masquée : la page est
  // prête quand la carte de l'animation arrive.
  private ensureAppView(app: AppId): WebContentsView {
    const existing = this.appViews.get(app)
    if (existing) return existing
    const view = new WebContentsView({
      webPreferences: app === 'mail' ? mailPreferences() : localAppPreferences(app)
    })
    this.appViews.set(app, view)
    view.setVisible(false)
    view.setBorderRadius(this.pageRadius)
    view.setBounds(this.pageBounds)
    this.window.contentView.addChildView(view, 0)
    const { webContents } = view
    this.onWebContents(webContents, app === 'notes' ? 'notes' : 'app')
    this.watchErrors(view, true)
    registerAppPage(app, this.window, webContents)
    if (app === 'mail') {
      // Un lien vers un site s'ouvre dans un onglet normal.
      watchMailView(
        view,
        (url) => this.openFromApp(url),
        (url) => openMailto(this.window, url)
      )
    } else watchLocalAppView(app, view)
    // Page d'erreur de l'application (plantage) : elle masque la page tant
    // qu'elle la couvre ; « Fermer » range l'application (tab.close).
    getPageErrors(webContents)?.setHost({
      onChange: () => {
        if (this.placedApp === app) view.setVisible(!hasPageError(webContents))
      },
      onActivate: () => undefined,
      leave: 'tab.close',
      radius: () => this.pageRadius
    })
    // Son titre (« Mail (3) ») devient celui de la fenêtre quand elle est affichée.
    webContents.on('page-title-updated', () => {
      if (this.shownApp === app) this.updateWindowTitle()
    })
    webContents.loadURL(appUrl(app)).catch(() => undefined)
    return view
  }

  // Page de l'application affichée, null si ce sont les onglets.
  private appPage(): Electron.WebContents | null {
    if (this.shownApp === null) return null
    return this.appViews.get(this.shownApp)?.webContents ?? null
  }

  // Fournie par le panneau des applications (src/main/app-panel.ts) : anime
  // leur sortie et leur retour.
  setAppAnimator(animator: AppAnimator): void {
    this.appAnimator = animator
  }

  // Application affichée à la place des onglets (même pendant qu'elle sort de
  // son icône), null si ce sont les onglets.
  getShownApp(): AppId | null {
    return this.shownApp
  }

  // Affiche une application à la place des onglets, ou de l'autre
  // application, en la faisant sortir de son icône (animate), ou d'un coup (au
  // démarrage). Jamais dans une fenêtre privée. Renvoie sa page (null dans une
  // fenêtre privée).
  showApp(app: AppId, animate = true): Electron.WebContents | null {
    if (this.isPrivate) return null
    const page = this.ensureAppView(app).webContents
    if (this.shownApp === app) return page
    this.shownApp = app
    if (this.appAnimator) this.appAnimator.open(app, page, animate)
    else this.placeApp(app)
    this.focusActive()
    this.updateWindowTitle()
    this.scheduleNotify()
    return page
  }

  showMail(): Electron.WebContents | null {
    return this.showApp('mail')
  }

  // Range l'application affichée : l'onglet actif de l'espace affiché revient
  // (celui qui l'était avant, ou celui qu'on vient de choisir).
  hideApp(animate = true): void {
    if (this.shownApp === null) return
    this.shownApp = null
    if (this.appAnimator) this.appAnimator.close(animate)
    else this.placeApp(null)
    this.focusActive()
    this.updateWindowTitle()
    this.scheduleNotify()
  }

  // Bulle du bouton Apps, Ctrl+Maj+M, Ctrl+Maj+E : affiche l'application, ou la range.
  toggleApp(app: AppId): void {
    if (this.shownApp === app) this.hideApp()
    else this.showApp(app)
  }

  // Appelée par le panneau quand la carte couvre la zone des pages : pose la
  // vue d'une application et masque les pages des onglets (ou l'autre
  // application), ou l'inverse (null). Sans effet si la demande a changé
  // entre-temps (application rouverte pendant sa fermeture, par exemple).
  placeApp(app: AppId | null): void {
    if (app !== this.shownApp || (app !== null && app === this.placedApp)) return
    const before = this.placedApp
    this.placedApp = app
    const view = app === null ? undefined : this.appViews.get(app)
    if (view) {
      this.layoutApps(false)
      view.setVisible(!hasPageError(view.webContents))
      getPageErrors(view.webContents)?.setShown(true)
    }
    // Retirée après que sa remplaçante est posée : rien ne se voit entre les deux.
    const previous = before === null ? undefined : this.appViews.get(before)
    if (previous) {
      previous.setVisible(false)
      getPageErrors(previous.webContents)?.setShown(false)
    }
    if (view) {
      // Toutes les pages des onglets se cachent, celles qui viennent d'être
      // affichées comme celles d'un espace quitté pendant l'animation.
      for (const tab of this.allTabs()) {
        const { webContents } = tab.view
        const isShown =
          tab.view.getVisible() ||
          hasPageError(webContents) ||
          (tab.devtools?.view.getVisible() ?? false)
        if (!isShown) continue
        markSeen(tab)
        tab.view.setVisible(false)
        getPageErrors(webContents)?.setShown(false)
        if (tab.devtools?.isDocked) tab.devtools.view.setVisible(false)
      }
      this.notifyLayout()
    } else {
      // Les onglets affichés reviennent ; une page restée visible (espace
      // quitté pendant l'ouverture) se cache.
      const shown = this.shownTabs()
      this.show(this.allTabs().filter((tab) => tab.view.getVisible() && !shown.includes(tab)))
    }
  }

  // Une application prend toute la zone des pages ; sa page d'erreur aussi.
  // Celle qui n'est pas affichée ne suit qu'à la fin d'une animation (isFinal).
  private layoutApps(isFinal: boolean): void {
    for (const [app, view] of this.appViews) {
      if (!isFinal && app !== this.placedApp) continue
      view.setBorderRadius(this.pageRadius)
      view.setBounds(this.pageBounds)
      getPageErrors(view.webContents)?.place(this.pageBounds)
    }
  }

  // Ouvre une page pour une application (un lien d'un mail ou d'une note, la
  // page de connexion de Google) dans un nouvel onglet de l'espace affiché (donc dans son
  // profil), à la fin, et l'affiche : l'application se range.
  // Renvoie sa page.
  openFromApp(url: string): Electron.WebContents {
    return this.create({ url, activate: true, openerId: null }).view.webContents
  }

  // Un onglet ouvert par une page rejoint l'espace de celle-ci, même s'il
  // n'est pas affiché : il ne devient alors pas actif.
  create({ url, activate, openerId, bookmarkUrl }: CreateTabOptions): Tab {
    const group = this.groupOfTab(openerId) ?? this.current
    const tab = this.addTab(this.createPage(group), openerId, group)
    tab.bookmarkUrl = bookmarkUrl ?? null
    if (url) this.load(tab, url)
    if (activate && group === this.current) this.activate(tab.id)
    else this.scheduleNotify()
    return tab
  }

  // L'aperçu d'un lien devient un onglet, ouvert juste après celui au-dessus
  // duquel il s'affichait, et actif. Sa page est gardée telle quelle : ni
  // rechargée, ni ramenée en haut, et son historique et son icône suivent.
  adopt(view: WebContentsView, openerId: TabId | null): void {
    const tab = this.addTab(view, openerId, this.current)
    tab.hasPage = true
    tab.hasShownPage = view.webContents.getURL() !== ''
    this.activate(tab.id)
  }

  // Onglet ouvert par une extension (chrome.tabs.create) : dans l'espace
  // affiché s'il est du profil de l'extension (webSession), sinon dans le
  // dernier espace affiché de ce profil (ou son premier). url peut être une
  // page de l'extension (chrome-extension://…). Renvoie la page, null si
  // aucun profil n'a cette session.
  openInSession(
    webSession: Electron.Session,
    url: string | null,
    activate: boolean
  ): Electron.WebContents | null {
    let group = this.current.webSession === webSession ? this.current : undefined
    const key = sessionProfileKey(webSession)
    if (!group && !this.isPrivate && key !== null) {
      const profile = profileOfSessionKey(key)
      const space = profile ? this.shownSpaceOf(profile.id) : null
      if (space) group = this.groupFor(space)
    }
    if (!group) return null
    if (activate && group !== this.current) this.showGroup(group)
    const tab = this.addTab(this.createPage(group), null, group)
    if (url) this.load(tab, url)
    if (activate && group === this.current) this.activate(tab.id)
    else this.scheduleNotify()
    return tab.view.webContents
  }

  // Affiche l'onglet d'une page, au besoin dans son espace (chrome.tabs.update),
  // ou une application pour sa page.
  activatePage(webContents: Electron.WebContents): void {
    for (const [app, view] of this.appViews) {
      if (view.webContents !== webContents) continue
      this.showApp(app)
      return
    }
    const group = this.groups.find(({ tabs }) =>
      tabs.some((tab) => tab.view.webContents === webContents)
    )
    const tab = group?.tabs.find((other) => other.view.webContents === webContents)
    if (!group || !tab) return
    if (group !== this.current) this.showGroup(group)
    this.activate(tab.id)
  }

  // Ferme l'onglet d'une page (chrome.tabs.remove). remember : faux pour ne
  // pas le garder parmi les onglets fermés (page de connexion de Plume Mail).
  closePage(webContents: Electron.WebContents, remember = true): void {
    const tab = this.allTabs().find((other) => other.view.webContents === webContents)
    if (tab) this.close(tab.id, remember)
  }

  // Fournie par l'aperçu (src/main/preview.ts) : ouvre un lien en aperçu.
  setPreviewOpener(open: (url: string) => void): void {
    this.previewOpener = open
  }

  // Point du dernier clic dans une page (en coordonnées de la fenêtre), s'il
  // vient d'avoir lieu : d'où sort l'aperçu du lien cliqué. null sinon (lien
  // suivi au clavier).
  recentPointer(): Point | null {
    const pointer = this.lastPointer
    return pointer && Date.now() - pointer.at <= GESTURE_DELAY_MS ? pointer.point : null
  }

  setPageAnimator(animator: PageAnimator): void {
    this.pageAnimator = animator
  }

  // L'aperçu s'ouvre (preview) ou se ferme (null).
  setPreview(preview: PagePreview | null): void {
    this.preview = preview
  }

  // Page que l'on regarde : celle de l'aperçu s'il est ouvert, sinon
  // l'application affichée, sinon celle de l'onglet actif ; null pour un
  // onglet vide. La navigation, le zoom et les outils de développement
  // agissent sur elle.
  getShownPage(): Electron.WebContents | null {
    if (this.preview) return this.preview.page
    if (this.shownApp !== null) return this.appPage()
    const tab = this.getActiveTab()
    return tab?.hasPage ? tab.view.webContents : null
  }

  // Zone des pages dans la fenêtre, fixée par la barre : en vue partagée,
  // celle des deux pages ensemble.
  getPageArea(): Bounds {
    return this.pageBounds
  }

  // Outils de développement de la page affichée (F12) : ouvre ceux de
  // l'onglet actif, à la place choisie dans les paramètres, ou les ferme.
  // Ceux d'un aperçu ou d'une application s'ouvrent dans une fenêtre à part.
  toggleDevTools(): void {
    const floating = this.floatingPage()
    if (floating) {
      toggleWindowDevTools(floating)
      return
    }
    const tab = this.getActiveTab()
    if (!tab?.hasPage) return
    const page = tab.view.webContents
    if (tab.devtools) {
      tab.devtools.close()
      this.focusActive()
    } else if (page.isDevToolsOpened()) {
      // Outils ouverts par Electron dans une fenêtre, quand la page était un aperçu.
      page.closeDevTools()
    } else {
      this.openDevTools(tab)
    }
  }

  // « Inspecter » (clic droit) : ouvre les outils sur l'élément situé à ce
  // point de la page affichée. L'élément est désigné avant que la page ne
  // rétrécisse pour faire de la place aux outils.
  inspectElement(x: number, y: number): void {
    const floating = this.floatingPage()
    if (floating) {
      openWindowDevTools(floating)
      floating.inspectElement(x, y)
      return
    }
    const tab = this.getActiveTab()
    if (!tab?.hasPage) return
    if (tab.devtools) {
      tab.view.webContents.inspectElement(x, y)
      tab.devtools.focus()
    } else {
      this.openDevTools(tab, (page) => {
        page.inspectElement(x, y)
      })
    }
  }

  // Ouvre les outils de la page affichée (s'ils ne le sont pas) sur la
  // console, ou part à la sélection d'un élément de la page.
  showDevTools(panel: DevToolsPanel): void {
    const floating = this.floatingPage()
    if (floating) {
      openWindowDevTools(floating, panel)
      return
    }
    const tab = this.getActiveTab()
    if (!tab?.hasPage) return
    if (!tab.devtools) this.openDevTools(tab)
    tab.devtools?.show(panel)
  }

  // Page affichée qui n'est pas celle d'un onglet : l'aperçu, ou une application.
  // Ses outils de développement s'ouvrent dans une fenêtre à part.
  private floatingPage(): Electron.WebContents | null {
    if (this.preview) return this.preview.page
    return this.appPage()
  }

  // Raccourci des outils de développement pressé dans les outils eux-mêmes
  // (webContents) : il agit sur leur page, même si son onglet n'est pas
  // l'onglet actif (outils dans une fenêtre à part).
  runInDevTools(webContents: Electron.WebContents, action: 'toggle' | DevToolsPanel): void {
    const tab = this.tabOfDevTools(webContents)
    if (!tab?.devtools) return
    if (action !== 'toggle') {
      tab.devtools.show(action)
      return
    }
    tab.devtools.close()
    if (tab.id === this.activeTabId) this.focusActive()
  }

  // Vrai si ce sont les outils d'une page de la fenêtre, ancrés à côté
  // d'elle ; faux dans une fenêtre à part.
  isDockedDevTools(webContents: Electron.WebContents): boolean {
    return this.tabOfDevTools(webContents)?.devtools?.isDocked ?? false
  }

  // La place des outils a changé dans les paramètres : les outils ouverts
  // de chaque onglet la prennent tout de suite.
  applyDevToolsDock(): void {
    const dock = getSettings().devToolsDock
    const shown = this.shownTabs()
    for (const tab of this.allTabs()) {
      const { devtools } = tab
      if (!devtools) continue
      devtools.setDock(dock)
      if (shown.includes(tab)) {
        this.placeTab(tab)
        devtools.view.setVisible(devtools.isDocked)
      }
    }
    this.notifyLayout()
  }

  // Nouvelle taille des outils ancrés, en tirant l'écart entre la page et
  // ses outils : ceux de l'onglet actif s'il en a, sinon ceux de l'autre
  // page de la vue partagée. Elle est retenue pour toutes les pages.
  resizeDevTools(size: number): void {
    const shown = this.shownTabs()
    const tab =
      shown.find((other) => other.id === this.activeTabId && this.dockedLayout(other)) ??
      shown.find((other) => this.dockedLayout(other))
    const docked = tab && this.dockedLayout(tab)
    if (!tab || !docked) return
    // La taille retenue reste dans les limites de la place de l'onglet.
    const { devtools } = dockDevTools(this.slotOf(tab), docked.dock, size)
    const clamped = docked.dock === 'right' ? devtools.width : devtools.height
    if (!setDevToolsSize(docked.dock, clamped)) return
    for (const other of shown) this.placeTab(other)
    this.notifyLayout()
  }

  // Emplacement dans la fenêtre d'une page affichée (celle de l'onglet actif,
  // l'autre page de sa vue partagée, ou une application une fois posée), null pour
  // une page qui ne l'est pas.
  getShownPageBounds(webContents: Electron.WebContents): Bounds | null {
    for (const [app, view] of this.appViews) {
      if (view.webContents === webContents) return this.placedApp === app ? this.pageBounds : null
    }
    const tab = this.shownTabs().find((other) => other.view.webContents === webContents)
    return tab?.hasPage ? this.boundsOf(tab) : null
  }

  // remember : faux pour un onglet qu'il n'y aurait pas de sens à rouvrir.
  // Un onglet épinglé n'est pas fermé : il revient à sa page d'origine,
  // comme dans Arc. Pour le fermer, on le désépingle d'abord.
  // L'onglet peut appartenir à un espace qui n'est pas affiché (archivage).
  close(id: TabId, remember = true): void {
    const group = this.groupOfTab(id)
    if (!group) return
    const { tabs, splits } = group
    const index = tabs.findIndex((tab) => tab.id === id)
    const tab = tabs[index]
    if (!tab) return
    if (tab.pinnedUrl !== null) {
      if (getTabState(tab).url !== tab.pinnedUrl) this.load(tab, tab.pinnedUrl)
      return
    }
    if (remember) this.rememberClosed(group, tab, index - this.pinnedCount(group))
    tab.devtools?.close()

    // Un onglet fermé quitte sa vue partagée : l'autre onglet reprend toute la
    // place. Derrière Plume Mail, rien ne s'affiche : l'onglet qui prend sa
    // place reviendra quand Mail se rangera.
    const isShown = group === this.current && this.shownApp === null
    const shownBefore = this.shownTabs()
    const split = splits.find(({ tabIds }) => tabIds.includes(tab.id))
    if (split) splits.splice(splits.indexOf(split), 1)
    const partnerId = split?.tabIds.find((id) => id !== tab.id)

    if (tab.id === group.activeTabId) {
      // On revient à l'autre onglet de la vue partagée, sinon à l'onglet
      // d'origine s'il existe encore, sinon à l'onglet qui prend la place de
      // celui qu'on ferme, sinon au précédent. Dans un espace qui n'est pas
      // affiché (ou derrière Plume Mail), il devient seulement son onglet actif.
      const next =
        tabs.find((other) => other.id === partnerId) ??
        tabs.find((other) => other.id === tab.openerId) ??
        tabs[index + 1] ??
        tabs[index - 1]
      group.activeTabId = isShown ? null : (next?.id ?? null)
      if (next && isShown) this.activate(next.id)
    } else if (split && isShown) {
      this.show(shownBefore)
    }

    tabs.splice(index, 1)
    this.destroyPage(tab.view)
    this.updateWindowTitle()
    this.scheduleNotify()
  }

  activate(id: TabId): void {
    this.select(id, true)
  }

  // Affiche l'onglet à droite de l'onglet actif, dans une vue partagée. Les
  // deux onglets doivent afficher une page et ne faire partie d'aucune autre
  // vue partagée. L'onglet actif garde le clavier. Dans la barre, l'autre
  // onglet rejoint l'onglet actif, juste après lui, dans sa zone.
  openSplit(id: TabId): void {
    const active = this.getActiveTab()
    const other = this.tabs.find((tab) => tab.id === id)
    if (!active || !other || other === active) return
    if (!this.canSplit(active) || !this.canSplit(other)) return
    if (!alignPin(other, isPinned(active))) return
    const shownBefore = this.shownTabs()
    const frames = this.shownFrames()
    active.sideNote = null
    other.sideNote = null
    this.splits.push({ tabIds: [active.id, other.id], ratio: SPLIT_DEFAULT_RATIO })
    this.joinSplits(this.current)
    this.showWithMotion(shownBefore, frames)
    this.scheduleNotify()
  }

  // Onglet glissé sur un autre, dans la barre ou sur la page affichée : les
  // deux forment une vue partagée, l'onglet glissé du côté `side` (0 : à
  // gauche, 1 : à droite), et celle-ci s'affiche aussitôt, le clavier à
  // l'onglet glissé. Si l'onglet visé fait déjà partie d'une vue partagée,
  // l'onglet glissé y prend sa place : l'onglet visé reste ouvert, juste
  // après la vue partagée dans la barre. L'onglet glissé quitte d'abord sa vue
  // partagée s'il en a une, et prend la zone de l'onglet visé (épinglé ou non).
  // Si l'onglet visé a une note à côté de sa page (PLU-134), l'onglet glissé
  // remplace la note ou la page, selon le côté où il est lâché. side absent :
  // lâché sur un onglet de la barre.
  mergeSplit(id: TabId, targetId: TabId, side?: 0 | 1): void {
    // Même si rien ne change, l'interface reçoit l'état : c'est à sa
    // réception qu'elle range l'onglet déposé.
    this.scheduleNotify()
    const tab = this.tabs.find((other) => other.id === id)
    const target = this.tabs.find((other) => other.id === targetId)
    if (!tab || !target || !canMerge(tab, target) || !alignPin(tab, isPinned(target))) return
    // La vue partagée s'affiche à la place de l'application.
    const wasAppShown = this.shownApp !== null
    this.hideApp()
    const shownBefore = this.shownTabs()
    const frames = wasAppShown ? [] : this.shownFrames()
    const previous = this.splitOf(tab.id)
    if (previous) this.splits.splice(this.splits.indexOf(previous), 1)
    const split = this.splitOf(target.id)
    const isBesideNote = takePageBesideNote(this.tabs, tab, target, side)
    if (split) {
      this.tabs.splice(this.tabs.indexOf(tab), 1)
      // L'onglet glissé prend la place de l'onglet visé, dans la vue partagée
      // comme dans la barre ; l'onglet visé passe juste après elle.
      split.tabIds[split.tabIds.indexOf(target.id)] = tab.id
      this.tabs.splice(this.tabs.indexOf(target), 1, tab)
      const end = Math.max(
        ...split.tabIds.map((splitId) => this.tabs.findIndex((other) => other.id === splitId))
      )
      this.tabs.splice(end + 1, 0, target)
    } else if (!isBesideNote) {
      // Dans la barre, l'onglet glissé rejoint l'onglet visé, de son côté.
      this.tabs.splice(this.tabs.indexOf(tab), 1)
      this.tabs.splice(this.tabs.indexOf(target) + (side ?? 1), 0, tab)
      const tabIds: SplitState = side === 0 ? [tab.id, target.id] : [target.id, tab.id]
      this.splits.push({ tabIds, ratio: SPLIT_DEFAULT_RATIO })
    }
    this.joinSplits(this.current)
    this.activeTabId = tab.id
    this.showWithMotion(shownBefore, frames)
    this.focusActive()
    this.updateWindowTitle()
  }

  // Zones de la page affichée où lâcher un onglet glissé depuis la barre, en
  // coordonnées de la fenêtre : les deux moitiés de la page, ou chacune des
  // deux pages d'une vue partagée (sans leurs outils de développement
  // ancrés). Aucune si le dépôt serait sans effet : onglet glissé déjà
  // affiché, onglet glissé ou page affichée sans page.
  getDropZones(id: TabId): PageDropZone[] {
    const tab = this.tabs.find((other) => other.id === id)
    const shown = this.shownTabs()
    const [left, right] = shown
    if (!tab || !left || shown.includes(tab)) return []
    if (!shown.every((other) => canMerge(tab, other))) return []
    if (right) {
      return [
        { bounds: this.boundsOf(left), target: left.id, side: 0 },
        { bounds: this.boundsOf(right), target: right.id, side: 1 }
      ]
    }
    if (left.sideNote) {
      const { side } = left.sideNote
      const { note } = placeSideNote(this.pageBounds, left.sideNote)
      return [
        { bounds: this.boundsOf(left), target: left.id, side: side === 0 ? 1 : 0 },
        { bounds: note, target: left.id, side }
      ]
    }
    const { x, y, width, height } = this.boundsOf(left)
    const half = Math.round(width / 2)
    return [
      { bounds: { x, y, width: half, height }, target: left.id, side: 0 },
      { bounds: { x: x + half, y, width: width - half, height }, target: left.id, side: 1 }
    ]
  }

  // Quitte la vue partagée d'un onglet (par défaut, de l'onglet actif) :
  // l'onglet actif reprend toute la place, l'autre onglet reste ouvert.
  closeSplit(id = this.activeTabId): void {
    const split = id === null ? undefined : this.splitOf(id)
    if (!split) return
    const shownBefore = this.shownTabs()
    const frames = this.shownFrames()
    this.splits.splice(this.splits.indexOf(split), 1)
    this.showWithMotion(shownBefore, frames)
    this.scheduleNotify()
  }

  // Inverse les deux pages de la vue partagée d'un onglet (par défaut, de
  // l'onglet actif) : chacune passe de l'autre côté en gardant sa largeur.
  // Les pages sont seulement déplacées, sans recharger ; l'onglet actif et le
  // clavier ne changent pas. Dans la barre, l'onglet de gauche reste juste
  // avant celui de droite.
  swapSplit(id = this.activeTabId): void {
    // Même si rien ne change, l'interface reçoit l'état : c'est à sa
    // réception que les onglets glissés reprennent leur place.
    this.scheduleNotify()
    const split = id === null ? undefined : this.splitOf(id)
    if (!split) return
    const isShown = this.activeSplit() === split
    const shownBefore = this.shownTabs()
    const frames = this.shownFrames()
    const [left, right] = split.tabIds
    split.tabIds = [right, left]
    // Les limites de la part de gauche sont symétriques : 1 - ratio les respecte.
    split.ratio = 1 - split.ratio
    this.joinSplits(this.current)
    // Les deux pages se croisent, chacune vers l'autre côté.
    if (isShown) this.showWithMotion(shownBefore, frames)
  }

  isInSplit(id: TabId): boolean {
    return this.splitOf(id) !== undefined
  }

  // Donne le clavier à la page de gauche (0) ou de droite (1) de la vue
  // partagée affichée.
  focusSplitSide(side: 0 | 1): void {
    const id = this.activeSplit()?.tabIds[side]
    if (id !== undefined) this.activate(id)
  }

  // ----- Note à côté de la page (PLU-134) -----

  // Notes posées à côté des onglets de la fenêtre, tous espaces compris.
  getSideNotes(): { tabId: TabId; note: SideNote; isAsleep: boolean }[] {
    return this.allTabs().flatMap(({ id, sideNote, asleepAt }) =>
      sideNote ? [{ tabId: id, note: sideNote, isAsleep: asleepAt !== null }] : []
    )
  }

  // Note de l'onglet affiché et sa place dans la fenêtre. null derrière une
  // application posée, ou une vidéo en plein écran.
  getShownSideNote(): { tabId: TabId; note: SideNote; bounds: Bounds } | null {
    const tab = this.placedApp === null ? this.selectedTab() : null
    if (!tab?.sideNote || this.isCovering(tab.view.webContents)) return null
    const bounds = placeSideNote(this.pageBounds, tab.sideNote).note
    return { tabId: tab.id, note: tab.sideNote, bounds }
  }

  // Place que prendrait une note de ce côté ; null si la page affichée ne peut
  // pas en recevoir : application, onglet vide, vidéo en plein écran ou
  // fenêtre trop étroite.
  getNoteZone(side: 0 | 1): Bounds | null {
    if (this.isPrivate || !this.getActiveTab()?.hasPage || this.isPageCovering()) return null
    if (!canHoldSideNote(this.pageBounds)) return null
    return placeSideNote(this.pageBounds, { side, share: SIDE_NOTE_SHARE }).note
  }

  // Côté où écrire à côté de la page active sans la déranger : à droite, ou,
  // en vue partagée, à la place de l'autre page.
  getNoteSide(): 0 | 1 {
    return this.activeSplit()?.tabIds[1] === this.activeTabId ? 0 : 1
  }

  // Note de l'onglet qui reviendra quand l'application se rangera.
  getSelectedSideNote(): SideNote | null {
    return this.selectedTab()?.sideNote ?? null
  }

  // Pose une note de ce côté de la page affichée ; faux si elle ne le peut pas.
  // Le clavier reste où il est.
  attachNote(id: NoteId, side: 0 | 1): boolean {
    if (this.getNoteZone(side) === null) return false
    const shownBefore = this.shownTabs()
    const frames = this.shownFrames()
    if (!attachSideNote(this.current, { id, side, share: SIDE_NOTE_SHARE })) return false
    this.showWithMotion(shownBefore, frames)
    this.updateWindowTitle()
    this.scheduleNotify()
    return true
  }

  // La note quitte son onglet : la page reprend toute la place.
  detachNote(id: NoteId): void {
    const tab = this.allTabs().find((other) => other.sideNote?.id === id)
    if (!tab) return
    const shownBefore = this.shownTabs()
    const frames = this.shownFrames()
    tab.sideNote = null
    if (shownBefore.includes(tab)) this.showWithMotion(shownBefore, frames)
    this.scheduleNotify()
  }

  // Nouvelle part de la place de gauche de la vue partagée affichée, en tirant
  // l'écart entre les deux pages, ou entre la page et sa note : rien d'autre
  // ne bouge.
  resizeSplit(ratio: number): void {
    const split = this.activeSplit()
    const note = this.getActiveTab()?.sideNote
    if (!split && !note) return
    // À la poignée, les pages suivent le geste directement.
    this.finishPageMotion()
    if (split) {
      const clamped = clampSplitRatio(ratio)
      if (clamped === split.ratio) return
      split.ratio = clamped
    } else if (note) {
      const share = clampNoteShare(noteRatio(note.side, ratio))
      if (share === note.share) return
      note.share = share
    }
    for (const tab of this.shownTabs()) this.placeTab(tab)
    this.notifyLayout()
    // L'état envoyé aux interfaces ne change pas ; la session, si.
    for (const listener of this.stateListeners) listener()
  }

  // Un lien vers un fichier ouvert dans un nouvel onglet (ou une adresse de
  // fichier saisie dans un nouvel onglet) laisse un onglet vide une fois le
  // téléchargement parti : on le ferme, comme Chrome. Un onglet qui a déjà
  // affiché une page reste ouvert.
  closeIfDownloadOnly(webContents: Electron.WebContents): void {
    const tab = this.allTabs().find((other) => other.view.webContents === webContents)
    if (tab?.hasPage && !tab.hasShownPage && !tab.pendingHistory && !isPinned(tab)) {
      this.close(tab.id, false)
    }
  }

  // Rouvre un onglet fermé (par défaut, le dernier) à la place qu'il occupait,
  // avec son historique : précédent et suivant retrouvent ses pages. Comme
  // au démarrage, la page est rechargée depuis son adresse.
  reopenClosed(id?: TabId): void {
    const position =
      id === undefined
        ? this.closedTabs.length - 1
        : this.closedTabs.findIndex((closed) => closed.id === id)
    const closed = this.closedTabs[position]
    if (!closed) return
    this.closedTabs.splice(position, 1)

    const tab = this.reopen(closed)
    // Les onglets fermés après lui ne sont pas encore revenus : sa position
    // d'origine est la bonne, sauf si la liste a raccourci depuis.
    this.move(tab.id, closed.index, false)
    this.activate(tab.id)
  }

  // Rouvre un onglet archivé, en dernier de la liste, avec son historique,
  // dans son espace d'origine s'il existe encore (la fenêtre l'affiche),
  // sinon dans l'espace affiché.
  openArchived(entry: ArchiveEntry): void {
    if (entry.spaceId !== null) this.switchSpace(entry.spaceId)
    this.activate(this.reopen(entry).id)
  }

  // « Annuler » de la notice des onglets rangés (PLU-93) : chacun revient à
  // sa place, dans son espace (affiché ou non), sans changer l'onglet actif.
  // Ils restent en veille, et leur délai de rangement repart de maintenant.
  undoTidy(id: number): void {
    const batch = this.tidyBatch
    if (!batch || batch.id !== id) return
    this.clearTidyNotice()
    const entries = takeArchivedTabs(batch.tabs.map(({ archivedId }) => archivedId))
    const restored = batch.tabs
      .map((tab, position) => ({ ...tab, entry: entries[position] ?? null }))
      .sort((a, b) => a.index - b.index)
    const usage = usageNow()
    for (const { spaceId, index, entry } of restored) {
      if (!entry) continue
      const space = spaceId === null ? null : getSpace(spaceId)
      const group = space ? this.groupFor(space) : this.current
      const tab = this.reopenIn(group, entry)
      tab.asleepAt = usage
      // Sa place parmi les onglets non épinglés, comme avant son rangement.
      const pinnedCount = this.pinnedCount(group)
      group.tabs.splice(group.tabs.indexOf(tab), 1)
      group.tabs.splice(pinnedCount + Math.min(index, group.tabs.length - pinnedCount), 0, tab)
      this.joinSplits(group)
    }
    this.scheduleNotify()
  }

  // « Nettoyer les onglets » : archive tout de suite les onglets non
  // épinglés, sauf ceux affichés (l'onglet actif et l'autre onglet de sa vue
  // partagée, même cachés par Plume Mail), y compris dans un espace protégé.
  // En navigation privée, rien n'est archivé.
  archiveAll(): void {
    if (this.isPrivate) return
    const shown = this.selectedTabs()
    this.archive(this.tabs.filter((tab) => !isPinned(tab) && !shown.includes(tab)))
  }

  setCover(cover: Electron.WebContents): void {
    this.cover = cover
  }

  // L'interface qui recouvrait les pages est fermée. Si une autre a pris sa
  // place entre-temps (un panneau remplacé par un autre), elle la garde.
  releaseCover(cover: Electron.WebContents): void {
    if (this.cover === cover) this.cover = null
  }

  // Donne le clavier à la page de l'onglet actif (ou à sa barre de recherche,
  // si c'est là qu'il était) ; pour un onglet vide ou sans onglet, à
  // l'interface de la fenêtre. Si une interface recouvre les pages, c'est
  // elle qui le reçoit ; sinon, si un aperçu est ouvert, c'est lui ; sinon,
  // l'application affichée (même pendant son animation).
  focusActive(): void {
    if (this.cover) {
      this.cover.focus()
      return
    }
    if (this.preview) {
      this.preview.focus()
      return
    }
    const app = this.appPage()
    if (app) {
      if (!getPageErrors(app)?.focus()) app.focus()
      return
    }
    const tab = this.getActiveTab()
    if (tab?.hasPage) {
      const page = tab.view.webContents
      // La note posée à côté, la barre de recherche, sinon la page d'erreur
      // posée sur la page.
      const note = tab.sideNote && this.sideNoteFocus?.(tab.sideNote)
      const target = note ?? this.pageFocusTarget?.(page)
      if (target) target.focus()
      else if (this.isWaitingForMotion(tab)) this.keepKeyboard()
      else if (!getPageErrors(page)?.focus()) page.focus()
    } else {
      this.window.webContents.focus()
    }
  }

  // Active l'onglet situé `offset` places plus loin (négatif : en arrière),
  // en repartant de l'autre bout de la liste après le dernier.
  activateRelative(offset: number): void {
    const count = this.tabs.length
    if (count === 0) return
    const index = Math.max(
      0,
      this.tabs.findIndex((tab) => tab.id === this.activeTabId)
    )
    const next = this.tabs[(((index + offset) % count) + count) % count]
    if (next) this.activate(next.id)
  }

  // Déplace un onglet dans la zone des épinglés (pinned vrai) ou dans celle
  // des autres onglets, à la position `index` de cette zone (0 : en haut), par
  // exemple après un glisser-déposer. Une position au-delà de la fin place
  // l'onglet en dernier. L'onglet actif ne change pas. Épingler un onglet
  // retient sa page comme page d'origine ; seule une page web s'épingle.
  // Un onglet d'une vue partagée se déplace avec l'autre onglet de celle-ci,
  // sauf s'il la quitte (leaveSplit) : l'autre onglet reste alors à sa place.
  move(id: TabId, index: number, pinned: boolean, leaveSplit = false): void {
    const tab = this.tabs.find((other) => other.id === id)
    if (!tab) return
    // Même si rien ne change, l'interface reçoit l'état : c'est à sa
    // réception qu'elle range l'onglet déposé.
    this.scheduleNotify()
    const split = leaveSplit ? undefined : this.splitOf(tab.id)
    const moved = split ? this.tabs.filter((other) => split.tabIds.includes(other.id)) : [tab]
    if (pinned && moved.some((other) => !isPinned(other) && !isTabUrl(getTabState(other).url))) {
      return
    }
    if (leaveSplit) this.closeSplit(tab.id)
    for (const other of moved) alignPin(other, pinned)
    for (const other of moved) this.tabs.splice(this.tabs.indexOf(other), 1)
    const pinnedCount = this.pinnedCount()
    const [start, end] = pinned ? [0, pinnedCount] : [pinnedCount, this.tabs.length]
    this.tabs.splice(start + Math.min(index, end - start), 0, ...moved)
    // Une position entre les deux onglets d'une autre vue partagée les séparerait.
    this.joinSplits(this.current)
  }

  // Épingle un onglet (en dernier des épinglés) ou le désépingle (en tête des
  // autres onglets, juste sous la zone des épinglés).
  togglePin(id: TabId): void {
    const tab = this.tabs.find((other) => other.id === id)
    if (!tab) return
    if (isPinned(tab)) this.move(id, 0, false)
    else this.move(id, this.tabs.length, true)
  }

  // Envoie un onglet vers un autre espace de la fenêtre (PLU-106), dans son
  // profil ou dans un autre, sans fenêtre privée. L'onglet arrive en tête des
  // onglets non épinglés de cet espace (en dernier des épinglés s'il l'est),
  // sans en devenir l'onglet actif ; l'espace de départ affiche à sa place
  // l'onglet voisin, comme à sa fermeture. follow : on le suit, la fenêtre
  // passe à son espace et l'affiche ; sinon la barre l'annonce (« Y aller »).
  // withSplit : sa vue partagée part en entier ; sinon il la quitte.
  // Renvoie faux si rien n'a bougé (onglet ou espace inconnu, même espace).
  sendToSpace(id: TabId, spaceId: SpaceId, follow: boolean, withSplit: boolean): boolean {
    if (this.isPrivate) return false
    const from = this.groupOfTab(id)
    const space = getSpace(spaceId)
    if (!from || !space || from.spaceId === space.id) return false
    const to = this.groupFor(space)
    // Pages affichées avant l'envoi : celle de l'onglet envoyé se cache.
    const shownBefore = this.shownTabs()
    const activeBefore = this.activeTabId
    const moved = transferTabs(from, to, id, {
      withSplit,
      follow,
      isPinned,
      openerId: (tab) => tab.openerId
    })
    if (!moved) return false
    // Vers un autre profil : une page ne peut pas changer de session. Comme
    // pour un espace déplacé, une nouvelle page rouvrira son historique (son
    // son coupé et son volume la suivent) ; la lecture en cours s'arrête.
    if (sessionKey(from.session) !== sessionKey(to.session)) {
      for (const tab of moved) {
        tab.devtools?.close()
        const old = tab.view
        this.replacePage(tab, to, getHistory(tab), old.webContents.isAudioMuted())
        this.destroyPage(old)
        this.mediaQueue = this.mediaQueue.filter((entry) => entry.tabId !== tab.id)
      }
    }
    this.joinSplits(to)
    if (follow) {
      this.clearSentNotice()
      this.showGroup(to, shownBefore)
      return true
    }
    // L'espace affiché perd (ou reçoit) un onglet : ses pages affichées
    // changent peut-être, le clavier suit son nouvel onglet actif.
    if ((from === this.current || to === this.current) && this.shownApp === null) {
      this.show(shownBefore)
      if (this.activeTabId !== activeBefore) {
        this.focusActive()
        this.updateWindowTitle()
      }
    }
    this.showSentNotice(id, space)
    return true
  }

  // ----- D'une fenêtre à l'autre (PLU-137, src/main/tab-windows.ts) -----

  // Onglets qui partiraient avec celui-ci : lui seul, ou les deux de sa vue
  // partagée (withSplit). Vide si la fenêtre ne l'a pas.
  tabsMovedWith(id: TabId, withSplit: boolean): MovedTab[] {
    const group = this.groupOfTab(id)
    if (!group) return []
    const split = withSplit && group.splits.find(({ tabIds }) => tabIds.includes(id))
    const tabs = group.tabs.filter((tab) => (split ? split.tabIds.includes(tab.id) : tab.id === id))
    return tabs.map((tab) => {
      const { title, favicon } = getTabState(tab)
      return {
        id: tab.id,
        title,
        favicon,
        page: tab.view.webContents,
        noteId: tab.sideNote?.id ?? null
      }
    })
  }

  // Vrai si une vidéo (ou autre) de cette page est en plein écran.
  isFullScreenPage(page: Electron.WebContents): boolean {
    return this.fullScreen.has(page)
  }

  // Nombre d'onglets de la fenêtre, tous espaces compris.
  countTabs(): number {
    return this.allTabs().length
  }

  // Espace d'un onglet, null s'il n'est pas dans la fenêtre.
  spaceOfTab(id: TabId): SpaceId | null {
    return this.groupOfTab(id)?.spaceId ?? null
  }

  // L'interface reçoit l'état même si rien n'a changé : un onglet lâché qui
  // reste où il est y reprend sa place.
  resendState(): void {
    this.scheduleNotify()
  }

  // Passe un onglet, sa page telle quelle, dans une autre fenêtre normale : en
  // tête de ses onglets non épinglés (en dernier des épinglés s'il l'est) et
  // affiché, dans l'espace qu'elle montre s'il est du même profil, sinon dans
  // le dernier espace affiché de ce profil. Ici, l'onglet voisin prend sa
  // place, comme à sa fermeture. Renvoie faux si rien n'a bougé.
  moveToWindow(id: TabId, target: TabManager, withSplit: boolean): boolean {
    const from = this.groupOfTab(id)
    const to = from && target.groupReceiving(from)
    const shownBefore = target.shownTabs()
    if (!from || !to || !this.transferTo(target, from, to, id, withSplit, true)) return false
    target.showGroup(to, shownBefore)
    // Une application affichée là-bas se range.
    target.hideApp()
    return true
  }

  // Espace où arrivent les onglets de `from`, venus d'une autre fenêtre : une
  // page ne change pas de session, il est donc toujours du même profil.
  private groupReceiving(from: SpaceTabs): SpaceTabs | null {
    if (this.isPrivate || from.spaceId === null) return null
    const isSameProfile = (group: SpaceTabs): boolean =>
      group.spaceId !== null && sessionKey(group.session) === sessionKey(from.session)
    if (isSameProfile(this.current)) return this.current
    const profileId = getSpace(from.spaceId)?.profileId
    const space = profileId === undefined ? null : this.shownSpaceOf(profileId)
    const group = space && this.groupFor(space)
    return group && isSameProfile(group) ? group : null
  }

  // Les pages quittent cette fenêtre, masquées, et sont posées dans l'autre ;
  // c'est à l'appelant de les y afficher.
  private transferTo(
    target: TabManager,
    from: SpaceTabs,
    to: SpaceTabs,
    id: TabId,
    withSplit: boolean,
    follow: boolean
  ): boolean {
    if (target === this || this.isPrivate || target.isPrivate) return false
    this.finishPageMotion()
    target.finishPageMotion()
    const shownBefore = this.shownTabs()
    const activeBefore = from.activeTabId
    const moved = transferTabs(from, to, id, {
      withSplit,
      follow,
      isPinned,
      openerId: (tab) => tab.openerId
    })
    if (!moved) return false
    // Une vue partagée garde actif celui de ses deux onglets qui l'était.
    if (follow && moved.some((tab) => tab.id === activeBefore)) to.activeTabId = activeBefore
    // Les pages parties se cachent, celle qui les remplace s'affiche.
    if (from === this.current && this.shownApp === null) this.show(shownBefore)
    if (moved.some((tab) => tab.id === this.sentNotice?.notice.tabId)) this.clearSentNotice()
    for (const tab of moved) this.handPage(tab, target)
    target.joinSplits(to)
    if (from === this.current && from.activeTabId !== activeBefore) this.focusActive()
    this.updateWindowTitle()
    this.scheduleNotify()
    target.scheduleNotify()
    return true
  }

  // Retire la page d'un onglet de cette fenêtre et la pose dans l'autre, sous
  // ses autres vues : c'est la même WebContentsView, rien ne se recharge.
  private handPage(tab: Tab, target: TabManager): void {
    const { view } = tab
    const page = view.webContents
    this.fullScreen.forget(page)
    // Une page qui n'était pas affichée a pu le rester à l'insu de show() (fin
    // d'une animation) : elle arrive toujours masquée.
    view.setVisible(false)
    getPageErrors(page)?.moveTo(target.window)
    this.window.contentView.removeChildView(view)

    setPageWindow(page, target.window)
    view.setBorderRadius(target.pageRadius)
    view.setBounds(target.pageBounds)
    target.window.contentView.addChildView(view, 0)
    if (tab.devtools) {
      setPageWindow(tab.devtools.webContents, target.window)
      tab.devtools.moveTo(target.window)
    }
    moveExtensionTab(page, this.window, target.window)
    // Sa piste suit dans le mini-lecteur de l'autre fenêtre, sans y être « en
    // grand » d'office : le choix fait ici ne vaut que pour cette fenêtre.
    target.mediaQueue.push(
      ...this.mediaQueue
        .filter((entry) => entry.tabId === tab.id)
        .map((entry) => ({ ...entry, chosenAt: null }))
    )
    this.mediaQueue = this.mediaQueue.filter((entry) => entry.tabId !== tab.id)
    target.onWebContents(page, 'arrival')
  }

  // La fenêtre se ferme alors qu'une autre reste ouverte : rien n'est perdu.
  // Ses onglets épinglés y passent tels quels ; les autres, et ceux déjà
  // fermés ici, rejoignent les onglets fermés du même espace, où Ctrl+Maj+T les
  // rouvre en commençant par le premier.
  handOver(heir: TabManager): void {
    if (this.isPrivate || heir === this) return
    for (const group of [...this.groups]) {
      const space = group.spaceId === null ? null : getSpace(group.spaceId)
      if (!space) continue
      const to = heir.groupFor(space)
      const wasEmpty = to.activeTabId === null
      for (;;) {
        const pinned = group.tabs.find(isPinned)
        if (!pinned || !this.transferTo(heir, group, to, pinned.id, true, false)) break
      }
      // Pas de limite ici : elle ferait perdre des onglets.
      to.closedTabs.push(
        ...group.closedTabs,
        ...group.tabs.flatMap((tab, index) => closedTabOf(tab, index) ?? []).reverse()
      )
      // L'espace affiché là-bas était vide : un onglet épinglé venu d'ici s'y affiche.
      if (wasEmpty && to === heir.current && heir.shownApp === null) heir.show([])
    }
    heir.updateWindowTitle()
    heir.scheduleNotify()
  }

  // Affiche un onglet de la fenêtre, au besoin dans son espace (« Y aller »
  // de la notice d'un onglet envoyé, PLU-106). Plume Mail, s'il est
  // affiché, se range.
  reveal(id: TabId): void {
    const group = this.groupOfTab(id)
    if (!group) return
    this.clearSentNotice()
    if (group !== this.current) {
      group.activeTabId = id
      this.showGroup(group)
    }
    this.activate(id)
  }

  // Le zoom d'un site vient de changer : chaque page chargée reprend celui de
  // son site. Tous les onglets ouverts sur ce site suivent donc, comme dans Chrome.
  applySiteZoom(): void {
    for (const tab of this.allTabs()) {
      if (!tab.pendingHistory) applyZoom(tab.view.webContents)
    }
    if (this.preview) applyZoom(this.preview.page)
    this.scheduleNotify()
  }

  // Vrai si la page est celle d'un onglet de la fenêtre, quel que soit son espace.
  ownsPage(webContents: Electron.WebContents): boolean {
    return this.allTabs().some((tab) => tab.view.webContents === webContents)
  }

  // La page a obtenu (ou n'a plus) la caméra, le micro : l'interface le signale.
  setMediaAccess(webContents: Electron.WebContents, camera: boolean, microphone: boolean): void {
    const tab = this.allTabs().find((other) => other.view.webContents === webContents)
    if (!tab || (tab.usesCamera === camera && tab.usesMicrophone === microphone)) return
    tab.usesCamera = camera
    tab.usesMicrophone = microphone
    this.scheduleNotify()
  }

  // Coupe le son d'un onglet, ou le rétablit, quel que soit son espace. Il
  // reste coupé tant que l'onglet est ouvert, navigation comprise (Chromium
  // l'attache à la page, pas au site), mais n'est pas enregistré avec la
  // session, comme dans Chrome.
  toggleMute(id: TabId): void {
    const tab = this.allTabs().find((other) => other.id === id)
    if (!tab) return
    const page = tab.view.webContents
    page.setAudioMuted(!page.isAudioMuted())
    this.scheduleNotify()
  }

  // Règle le volume d'un onglet (PLU-96), quel que soit son espace : un
  // volume de 0 à 1, ou un pas (delta : +0,05, −0,1…) depuis son volume
  // actuel. Comme sur YouTube, régler le volume d'un onglet coupé rétablit
  // son son. Le volume suit l'onglet, navigation comprise, et il est
  // enregistré avec lui.
  setVolume(id: TabId, change: { volume: number } | { delta: number }): void {
    const tab = this.allTabs().find((other) => other.id === id)
    if (!tab) return
    const page = tab.view.webContents
    const volume =
      'volume' in change ? clampVolume(change.volume) : stepVolume(tab.volume, change.delta)
    if (volume === tab.volume && !page.isAudioMuted()) return
    this.applyVolume(tab, volume)
    if (page.isAudioMuted()) page.setAudioMuted(false)
    this.scheduleNotify()
  }

  // Coupe le son des onglets de la fenêtre qui en jouent, dans tous les
  // espaces, sauf celui-ci (null : tous).
  muteOthers(id: TabId | null): void {
    const ids = tabsToMute(this.audioStates(), id)
    for (const tab of this.allTabs()) {
      if (ids.includes(tab.id)) tab.view.webContents.setAudioMuted(true)
    }
    if (ids.length > 0) this.scheduleNotify()
  }

  // Vrai si un autre onglet de la fenêtre joue du son sans être coupé : le
  // menu de l'onglet propose alors de le faire taire.
  hasOtherAudibleTabs(id: TabId): boolean {
    return tabsToMute(this.audioStates(), id).length > 0
  }

  // Son de chaque onglet de la fenêtre, tous espaces compris.
  private audioStates(): (Pick<TabState, 'isAudible' | 'isMuted'> & { id: TabId })[] {
    return this.allTabs().map((tab) => ({ id: tab.id, ...audioOf(tab) }))
  }

  // Met à jour la file du mini-lecteur d'après le son de chaque onglet, puis
  // prévoit le retrait du prochain onglet en pause.
  private refreshMedia(): void {
    const now = Date.now()
    this.mediaQueue = updateMediaQueue(
      this.mediaQueue,
      this.allTabs().map((tab) => mediaOf(tab).sound),
      now
    )
    if (this.mediaTimer) clearTimeout(this.mediaTimer)
    const delay = nextMediaExpiry(this.mediaQueue, now)
    this.mediaTimer =
      delay === null
        ? null
        : setTimeout(() => {
            this.mediaTimer = null
            this.scheduleNotify()
          }, delay)
  }

  // Pistes du mini-lecteur : celles des onglets de la file, dans son ordre,
  // sauf celles qu'on en a retirées.
  private mediaTracks(): MediaTrack[] {
    return this.mediaQueue.flatMap(({ tabId, heardAt, isDismissed }) => {
      if (isDismissed) return []
      const tab = this.allTabs().find((other) => other.id === tabId)
      const group = this.groupOfTab(tabId)
      return tab && group ? [mediaTrackOf(tab, group.spaceId, heardAt !== null)] : []
    })
  }

  // Retire la piste d'un onglet du mini-lecteur (par défaut, celle qu'il
  // affiche), jusqu'à ce qu'elle rejoue ou que l'onglet change de page
  // (PLU-97). Une piste qui joue reste : on la met d'abord en pause.
  dismissMedia(id?: TabId): void {
    const track = this.getMediaTrack(id)
    // Une réunion reste aussi, tant qu'elle dure (PLU-104).
    if (!track || track.isPlaying || isInCall(track)) return
    this.mediaQueue = dismissMedia(this.mediaQueue, track.tabId)
    this.scheduleNotify()
  }

  // Met la piste d'un onglet de la file en grand dans le lecteur (PLU-105),
  // par défaut la première de la liste, sous celle qu'il affiche. Elle y
  // reste tant qu'aucune autre piste ne se met à jouer.
  promoteMedia(id?: TabId): void {
    const tracks = this.mediaTracks()
    const track = id === undefined ? tracks[1] : tracks.find((other) => other.tabId === id)
    if (!track || track === tracks[0]) return
    this.mediaQueue = promoteMedia(this.mediaQueue, track.tabId, Date.now())
    this.scheduleNotify()
  }

  // Piste d'un onglet de la file, par défaut celle qu'affiche le lecteur ;
  // null si l'onglet n'y est pas.
  getMediaTrack(id?: TabId): MediaTrack | null {
    const tracks = this.mediaTracks()
    return (id === undefined ? tracks[0] : tracks.find((track) => track.tabId === id)) ?? null
  }

  // Commande du mini-lecteur pour un onglet de la file (par défaut, celui
  // qu'il affiche) : lecture ou pause selon son état, piste précédente ou
  // suivante quand la page les propose. Sans piste précédente, précédent
  // revient au début de la piste (PLU-102).
  controlMedia(id: TabId | undefined, command: MediaCommand): void {
    const track = this.getMediaTrack(id)
    const tab = track ? this.allTabs().find((other) => other.id === track.tabId) : undefined
    if (!track || !tab) return
    if (command === 'previous' && track.previousRestarts) {
      this.seekMedia(track.tabId, 'restart')
      return
    }
    const action = mediaActionFor(track, command)
    if (action) sendMediaAction(tab.view.webContents, action)
  }

  // Piste d'une réunion (PLU-104) : celle de l'onglet donné s'il est en
  // réunion, par défaut la première réunion de la file (même quand une
  // musique est en grand) ; null sans réunion.
  getCallTrack(id?: TabId): MediaTrack | null {
    return (
      this.mediaTracks().find(
        (track) => (id === undefined || track.tabId === id) && isInCall(track)
      ) ?? null
    )
  }

  // Coupe ou rétablit le micro ou la caméra d'une réunion, ou la quitte
  // (PLU-104) : le script de sa page appelle le gestionnaire de la page, ou
  // clique le bouton du site, ou coupe la piste lui-même (repli Plume).
  controlCall(id: TabId | undefined, command: 'microphone' | 'camera' | 'hangup'): void {
    const track = this.getCallTrack(id)
    const tab = track ? this.allTabs().find((other) => other.id === track.tabId) : undefined
    if (!track || !tab) return
    if (command === 'hangup') {
      if (track.canHangUp) sendCallAction(tab.view.webContents, 'hangup')
      return
    }
    if (track[command] === null) return
    sendCallAction(
      tab.view.webContents,
      command === 'microphone' ? 'togglemicrophone' : 'togglecamera'
    )
  }

  // Lecture aléatoire ou répétition d'un onglet de la file (par défaut, celui
  // qu'affiche le lecteur), PLU-103 : le script de sa page clique le bouton
  // du site, qui décide du nouvel état. Seulement si le site a ce bouton.
  toggleMediaMode(id: TabId | undefined, kind: MediaModeKind): void {
    const track = this.getMediaTrack(id)
    const tab = track ? this.allTabs().find((other) => other.id === track.tabId) : undefined
    if (!track || !tab || track[kind] === null) return
    sendMediaMode(tab.view.webContents, kind)
  }

  // Va à un moment de la piste d'un onglet de la file (par défaut, celle
  // qu'affiche le lecteur) : un moment précis en secondes (barre de temps),
  // ou le début, 10 s plus tôt, 10 s plus loin. Seulement si la page le permet.
  seekMedia(id: TabId | undefined, target: number | 'restart' | 'backward' | 'forward'): void {
    const track = this.getMediaTrack(id)
    const tab = track ? this.allTabs().find((other) => other.id === track.tabId) : undefined
    const position = track?.position
    if (!track || !tab || !position || !track.canSeek) return
    const time =
      typeof target === 'number'
        ? Math.min(position.duration, Math.max(0, target))
        : mediaSeekTarget(
            target,
            mediaElapsed(position, track.isPlaying, Date.now()),
            position.duration
          )
    sendMediaAction(tab.view.webContents, 'seekto', time)
  }

  // Le compteur du bloqueur de publicités d'une page, ou le niveau du
  // bloqueur d'un site, a changé : l'interface met à jour l'adresse.
  refreshAdblock(): void {
    this.scheduleNotify()
  }

  // Ouvre le texte saisi dans l'onglet actif, ou dans un nouvel onglet s'il
  // n'y en a pas (ou si une application est affichée : l'onglet arrive à la
  // fin de l'espace, et elle se range). plume://mail ouvre Plume Mail.
  go(input: string): void {
    const app = appOfUrl(input.trim())
    if (app !== null) {
      this.showApp(app)
      return
    }
    const url = resolveAddress(input, getSettings().searchEngine)
    if (!url) return
    const tab = this.getActiveTab()
    if (tab) this.load(tab, url)
    else this.create({ url, activate: true, openerId: null })
    // Le clavier passe à la page, comme dans tout navigateur.
    this.getActiveTab()?.view.webContents.focus()
  }

  // Met en veille, puis range, les onglets inactifs de tous les espaces
  // (src/shared/tab-sleep.ts), selon les délais choisis dans les paramètres
  // et la protection de leur espace. Un onglet en veille qui ne doit plus
  // l'être (épinglé, espace protégé entre-temps) redevient actif ; sa page
  // ne se charge qu'à son affichage.
  private restInactive(): void {
    if (this.isPrivate) return
    const { sleepDelay, tidyDelay } = getSettings()
    const divisor = hasShortDelays() ? SHORT_DELAYS_DIVISOR : 1
    const scale = (delay: number | null): number | null => (delay === null ? null : delay / divisor)
    const delays: RestDelays = {
      sleep: scale(sleepDelayMs(sleepDelay)),
      tidy: scale(tidyDelayMs(tidyDelay))
    }
    const usage = usageNow()
    const shown = this.selectedTabs()
    const toTidy: Tab[] = []
    let isChanged = false
    for (const group of this.groups) {
      const protection =
        (group.spaceId === null ? null : getSpace(group.spaceId))?.protection ?? 'normal'
      for (const tab of group.tabs) {
        if (tab.isFallingAsleep) continue
        const page = tab.view.webContents
        const isLoaded = !tab.pendingHistory
        const rest = tabRest(
          {
            usage,
            lastActiveAt: tab.lastActiveAt,
            asleepAt: tab.asleepAt,
            isShown: shown.includes(tab),
            isPinned: isPinned(tab),
            isAudible: audioOf(tab).isAudible,
            // Un son déjà entendu, ou une Media Session ; pas une simple
            // vidéo jamais lancée (PLU-97), qui ne doit pas empêcher la veille.
            hasMedia:
              this.mediaQueue.some(({ tabId, heardAt }) => tabId === tab.id && heardAt !== null) ||
              (isLoaded && hasSessionMedia(pageMedia(page))),
            usesCamera: tab.usesCamera,
            usesMicrophone: tab.usesMicrophone,
            hasDevTools: tab.devtools !== null,
            protection
          },
          delays
        )
        if (rest === 'tidy') {
          toTidy.push(tab)
        } else if (rest === 'asleep' && tab.asleepAt === null) {
          this.sleep(tab, usage)
        } else if (rest === 'awake' && tab.asleepAt !== null) {
          tab.asleepAt = null
          isChanged = true
        }
      }
    }
    this.archive(toTidy, true)
    if (isChanged) this.scheduleNotify()
  }

  // Met un onglet en veille : sa page est déchargée de la mémoire, remplacée
  // par une page vide qui rouvrira son historique à son prochain affichage,
  // comme un onglet rouvert au démarrage. La page est fermée en lui laissant
  // son mot à dire (beforeunload) : une page qui retient son départ (un
  // formulaire en cours) reste chargée, et son délai de mise en veille repart
  // de zéro. Un onglet dont la page n'est pas chargée est seulement marqué.
  private sleep(tab: Tab, usage: number): void {
    const history = tab.pendingHistory ? null : getHistory(tab)
    const group = this.groupOfTab(tab.id)
    if (!history || !group) {
      tab.asleepAt = usage
      this.scheduleNotify()
      return
    }
    const old = tab.view
    const page = old.webContents
    const isMuted = page.isAudioMuted()
    tab.isFallingAsleep = true
    const onRefuse = (): void => {
      tab.isFallingAsleep = false
      tab.lastActiveAt = usageNow()
    }
    page.once('will-prevent-unload', onRefuse)
    page.once('destroyed', () => {
      page.off('will-prevent-unload', onRefuse)
      tab.isFallingAsleep = false
      const owner = this.ownerOf(page)
      const current = owner.groupOfTab(tab.id)
      // Onglet fermé, espace supprimé ou fenêtre fermée entre-temps : rien à remplacer.
      if (owner.window.isDestroyed() || tab.view !== old || !current) return
      owner.replacePage(tab, current, history, isMuted)
      owner.window.contentView.removeChildView(old)
      if (owner.shownTabs().includes(tab)) {
        // Affiché pendant qu'il se déchargeait : sa page se recharge aussitôt.
        owner.show([])
        if (tab.id === owner.activeTabId) owner.focusActive()
      } else {
        tab.asleepAt = usageNow()
      }
      owner.scheduleNotify()
    })
    page.close({ waitForBeforeUnload: true })
  }

  // Range des onglets dans les onglets archivés, avec leur espace, puis les
  // ferme. Un onglet vide n'a rien à garder : il est simplement fermé. Les
  // onglets archivés ne s'ajoutent pas aux onglets fermés (Ctrl+Maj+T) : on
  // les retrouve dans la palette. isAuto : rangement automatique, que la
  // barre propose d'annuler.
  private archive(tabs: readonly Tab[], isAuto = false): void {
    if (tabs.length === 0) return
    const kept = tabs.flatMap((tab) => {
      const history = getHistory(tab)
      const group = this.groupOfTab(tab.id)
      if (!history || !group) return []
      const index = group.tabs.indexOf(tab) - this.pinnedCount(group)
      const entry = {
        history,
        favicon: tab.favicon.image,
        spaceId: group.spaceId,
        volume: tab.volume,
        bookmarkUrl: tab.bookmarkUrl,
        sideNote: tab.sideNote
      }
      return [{ entry, index }]
    })
    const ids = archiveTabs(kept.map(({ entry }) => entry))
    if (isAuto && kept.length > 0) {
      this.showTidyNotice(
        kept.map(({ entry, index }, position) => ({
          archivedId: ids[position] ?? 0,
          spaceId: entry.spaceId,
          index
        }))
      )
    }
    for (const tab of tabs) {
      const group = this.groupOfTab(tab.id)
      if (group) {
        group.archivedTabIds.push(tab.id)
        group.archivedTabIds.splice(0, group.archivedTabIds.length - MAX_ARCHIVED_IDS)
      }
      this.close(tab.id, false)
    }
  }

  // La barre annonce les onglets qu'on vient de ranger, avec « Annuler »,
  // pendant TIDY_NOTICE_MS. D'autres onglets rangés entre-temps s'y ajoutent.
  private showTidyNotice(tabs: TidyBatch['tabs']): void {
    const previous = this.tidyBatch
    if (previous) clearTimeout(previous.timer)
    const id = nextTidyBatchId++
    this.tidyBatch = {
      id,
      tabs: [...(previous?.tabs ?? []), ...tabs],
      timer: setTimeout(() => {
        if (this.tidyBatch?.id === id) this.clearTidyNotice()
      }, TIDY_NOTICE_MS)
    }
    this.scheduleNotify()
  }

  private clearTidyNotice(): void {
    if (!this.tidyBatch) return
    clearTimeout(this.tidyBatch.timer)
    this.tidyBatch = null
    this.scheduleNotify()
  }

  // La barre annonce l'onglet qu'on vient d'envoyer vers un autre espace
  // (PLU-106), pendant SENT_NOTICE_MS. Un nouvel envoi remplace la notice.
  private showSentNotice(tabId: TabId, space: SpaceState): void {
    if (this.sentNotice) clearTimeout(this.sentNotice.timer)
    const id = nextSentNoticeId++
    this.sentNotice = {
      notice: { id, tabId, spaceId: space.id, spaceName: space.name },
      timer: setTimeout(() => {
        if (this.sentNotice?.notice.id === id) this.clearSentNotice()
      }, SENT_NOTICE_MS)
    }
    this.scheduleNotify()
  }

  private clearSentNotice(): void {
    if (!this.sentNotice) return
    clearTimeout(this.sentNotice.timer)
    this.sentNotice = null
    this.scheduleNotify()
  }

  // La barre annonce le site dont on vient de vider le cache (PLU-115),
  // pendant CACHE_NOTICE_MS. Un autre site remplace la notice.
  showCacheNotice(site: string): void {
    if (this.window.isDestroyed()) return
    if (this.cacheNotice) clearTimeout(this.cacheNotice.timer)
    this.cacheNotice = {
      site,
      timer: setTimeout(() => {
        this.cacheNotice = null
        this.scheduleNotify()
      }, CACHE_NOTICE_MS)
    }
    this.scheduleNotify()
  }

  // La barre annonce une note rapide gardée (PLU-133), et le bouton Apps
  // rebondit. Une autre note remplace la notice ; null la retire.
  showKeptNotice(noteId: NoteId | null): void {
    if (this.window.isDestroyed()) return
    if (this.keptNotice) clearTimeout(this.keptNotice.timer)
    this.keptNotice = null
    if (noteId !== null) {
      this.keptCount += 1
      this.keptNotice = {
        notice: { id: this.keptCount, noteId },
        timer: setTimeout(() => {
          this.showKeptNotice(null)
        }, KEPT_NOTICE_MS)
      }
    }
    this.scheduleNotify()
  }

  private tidyNotice(): TidyNotice | null {
    const batch = this.tidyBatch
    return batch ? { id: batch.id, count: batch.tabs.length } : null
  }

  // Nouvel onglet de l'espace affiché, pas encore actif, qui rouvre un
  // historique enregistré, avec son icône et son volume : la page n'est
  // chargée qu'au premier affichage.
  private reopen(saved: ReopenedTab): Tab {
    return this.reopenIn(this.current, saved)
  }

  // De même, en dernier dans un espace, affiché ou non.
  private reopenIn(group: SpaceTabs, saved: ReopenedTab): Tab {
    const { history, favicon, volume, bookmarkUrl, sideNote } = saved
    const tab = this.addTab(this.createPage(group), null, group)
    tab.bookmarkUrl = bookmarkUrl
    tab.sideNote = sideNote
    tab.hasPage = true
    tab.pendingHistory = history
    tab.favicon.restore(favicon, currentUrl(history))
    this.applyVolume(tab, volume)
    this.scheduleNotify()
    return tab
  }

  // Donne son volume à l'onglet et à sa page (PLU-96).
  private applyVolume(tab: Tab, volume: number): void {
    tab.volume = clampVolume(volume)
    setPageVolume(tab.view.webContents, tab.volume)
  }

  // Ajoute un onglet à un espace, pour une page créée par createPage().
  private addTab(view: WebContentsView, openerId: TabId | null, group: SpaceTabs): Tab {
    view.setBorderRadius(this.pageRadius)
    view.setVisible(false)
    view.setBounds(this.pageBounds)
    // Les pages passent sous les autres vues (barre, palette) : la barre peut
    // ainsi flotter au-dessus d'elles. Une vue déjà posée (un aperçu) passe dessous.
    this.window.contentView.addChildView(view, 0)

    const tab: Tab = {
      id: nextTabId++,
      view,
      hasPage: false,
      hasShownPage: false,
      favicon: faviconOf(view.webContents),
      openerId,
      pendingHistory: null,
      pinnedUrl: null,
      bookmarkUrl: null,
      usesCamera: false,
      usesMicrophone: false,
      lastActiveAt: usageNow(),
      lastSeenAt: Date.now(),
      asleepAt: null,
      isFallingAsleep: false,
      volume: TAB_VOLUME_MAX,
      sideNote: null,
      devtools: null
    }
    // Un onglet ouvert par un lien se place juste après celui qui l'a ouvert,
    // ou en tête des onglets non épinglés s'il vient d'un onglet épinglé ;
    // les autres à la fin.
    const { tabs } = group
    const opener = tabs.find((other) => other.id === openerId)
    if (!opener) tabs.push(tab)
    else if (isPinned(opener)) tabs.splice(this.pinnedCount(group), 0, tab)
    else tabs.splice(tabs.indexOf(opener) + 1, 0, tab)
    // Ouvert depuis l'onglet de gauche d'une vue partagée : après les deux.
    this.joinSplits(group)

    this.watch(tab)
    return tab
  }

  // Rend un onglet actif. focus : faux quand sa page vient de prendre le
  // clavier elle-même (clic dans l'autre page d'une vue partagée).
  // L'application affichée se range et laisse place à l'onglet.
  private select(id: TabId, focus: boolean): void {
    const tab = this.tabs.find((other) => other.id === id)
    if (!tab) return
    if (this.shownApp !== null) {
      this.activeTabId = tab.id
      this.hideApp()
      return
    }
    const shownBefore = this.shownTabs()
    this.activeTabId = tab.id
    this.show(shownBefore)
    if (focus) this.focusActive()
    this.updateWindowTitle()
    this.scheduleNotify()
  }

  // Affiche les pages à montrer maintenant, puis masque celles affichées
  // jusque-là (before) qui ne le sont plus : aucune image intermédiaire vide
  // entre les deux. Chaque page prend d'abord son emplacement actuel, qui a pu
  // changer pendant une animation de la barre ou dans une vue partagée.
  private show(before: readonly Tab[], isMotion = false): void {
    // Une autre action pendant une animation de la vue partagée la remplace :
    // les pages qu'elle devait poser le sont d'abord.
    if (!isMotion) this.finishPageMotion()
    const shown = this.shownTabs()
    // Les onglets qui s'affichent, comme ceux qui cessent de l'être, viennent
    // d'être vus : un onglet en veille se réveille, et le délai de mise en
    // veille repart de maintenant.
    for (const tab of [...before, ...shown]) markSeen(tab)
    for (const tab of shown) {
      this.loadPendingHistory(tab)
      this.placeTab(tab)
      // Plantée en arrière-plan, la page se recharge ici ; sinon sa page
      // d'erreur s'affiche avec elle, à sa place.
      getPageErrors(tab.view.webContents)?.setShown(true)
      tab.view.setVisible(isPageVisible(tab) && !this.motionHidden.has(tab.id))
      if (tab.devtools?.isDocked) tab.devtools.view.setVisible(true)
    }
    for (const tab of before) {
      if (shown.includes(tab)) continue
      tab.view.setVisible(false)
      getPageErrors(tab.view.webContents)?.setShown(false)
      if (tab.devtools?.isDocked) tab.devtools.view.setVisible(false)
    }
    const active = this.getActiveTab()
    if (active && !this.isPrivate) selectExtensionTab(active.view.webContents)
    this.notifyLayout()
  }

  // Pages affichées et leur place, avant ou après un changement de la vue
  // partagée (un onglet vide n'a pas de page à animer).
  private shownFrames(): PageFrame[] {
    return this.shownTabs()
      .filter((tab) => tab.hasPage)
      .map((tab) => ({ id: tab.id, bounds: this.boundsOf(tab) }))
  }

  // Comme show, en animant les pages qui changent de place (PLU-84) : elles
  // gardent leur place le temps d'être capturées, puis l'animateur les pose
  // à la nouvelle (apply) sous les cartes du voile, et les montre (reveal).
  // frames : les pages affichées avant le changement, et leur place.
  private showWithMotion(before: readonly Tab[], frames: PageFrame[]): void {
    const animator = this.pageAnimator
    const after = this.shownFrames()
    if (!animator || frames.length === 0 || after.length === 0) {
      this.show(before)
      return
    }
    this.finishPageMotion()
    const pending = { before }
    this.pendingMotion = pending
    animator.start({
      before: frames,
      after,
      activeId: this.activeTabId,
      pageOf: (id) => this.allTabs().find((tab) => tab.id === id)?.view.webContents ?? null,
      apply: (hidden) => {
        if (this.pendingMotion !== pending || this.window.isDestroyed()) return
        this.pendingMotion = null
        this.motionHidden = new Set(hidden)
        const active = this.getActiveTab()
        if (active && hidden.includes(active.id) && active.view.webContents.isFocused()) {
          this.keepKeyboard()
        }
        this.show(pending.before, true)
        // Aucune page cachée : rien ne réapparaîtra plus tard.
        if (hidden.length === 0) this.revealMotionHidden()
      },
      reveal: () => {
        this.revealMotionHidden()
      }
    })
  }

  // Termine d'un coup l'animation de la vue partagée en cours : les pages
  // pas encore posées le sont, celles cachées sous le voile réapparaissent.
  private finishPageMotion(): void {
    if (!this.pendingMotion && this.motionHidden.size === 0) return
    this.pageAnimator?.cancel()
    const pending = this.pendingMotion
    this.pendingMotion = null
    if (pending) this.show(pending.before, true)
    this.revealMotionHidden()
  }

  // Pas encore affichée par l'animation, ou cachée sous ses cartes.
  private isWaitingForMotion(tab: Tab): boolean {
    return this.motionHidden.has(tab.id) || (this.pendingMotion !== null && !tab.view.getVisible())
  }

  // Cachée par l'animation, une page perd le clavier, que Windows donnerait à
  // une autre vue : le cadre le garde, elle le retrouve en réapparaissant.
  private keepKeyboard(): void {
    this.motionTookKeyboard = true
    this.window.webContents.focus()
  }

  private revealMotionHidden(): void {
    const hidden = this.motionHidden
    const tookKeyboard = this.motionTookKeyboard
    this.motionHidden = new Set()
    this.motionTookKeyboard = false
    if (this.window.isDestroyed()) return
    for (const tab of this.shownTabs()) {
      if (hidden.has(tab.id)) tab.view.setVisible(isPageVisible(tab))
    }
    // Sauf si quelqu'un d'autre l'a pris entre-temps (la palette, une note).
    if (tookKeyboard && this.window.webContents.isFocused()) this.focusActive()
  }

  // Onglets affichés : l'onglet actif et, s'il fait partie d'une vue
  // partagée, l'autre onglet de celle-ci, de gauche à droite. Aucun quand
  // Plume Mail est affiché.
  private shownTabs(): Tab[] {
    return this.shownApp !== null ? [] : this.selectedTabs()
  }

  // Les mêmes, même cachés par Plume Mail : ceux qui reviendront.
  private selectedTabs(): Tab[] {
    const active = this.selectedTab()
    if (!active) return []
    const split = this.splitOf(active.id)
    if (!split) return [active]
    return this.tabs
      .filter((tab) => split.tabIds.includes(tab.id))
      .sort((a, b) => split.tabIds.indexOf(a.id) - split.tabIds.indexOf(b.id))
  }

  private splitOf(id: TabId): Split | undefined {
    return this.splits.find((split) => split.tabIds.includes(id))
  }

  private activeSplit(): Split | undefined {
    return this.activeTabId === null ? undefined : this.splitOf(this.activeTabId)
  }

  // Seul un onglet qui affiche une page, hors de toute vue partagée, peut
  // entrer dans une vue partagée.
  private canSplit(tab: Tab): boolean {
    return tab.hasPage && !this.splitOf(tab.id)
  }

  // Les deux onglets d'une vue partagée n'occupent qu'une place dans la
  // barre : celui de droite suit toujours celui de gauche, dans la même zone.
  // Une vue partagée dont les onglets ne peuvent pas partager la zone (une
  // page qui ne s'épingle pas, dans une session ancienne) est défaite.
  private joinSplits(group: SpaceTabs): void {
    const { tabs, splits } = group
    for (const split of [...splits]) {
      const [left, right] = split.tabIds.map((id) => tabs.find((tab) => tab.id === id))
      if (!left || !right || !alignPin(right, isPinned(left))) {
        splits.splice(splits.indexOf(split), 1)
        continue
      }
      tabs.splice(tabs.indexOf(right), 1)
      tabs.splice(tabs.indexOf(left) + 1, 0, right)
    }
  }

  // Emplacement de la page d'un onglet : sa place, moins celle de ses outils
  // de développement s'ils sont ancrés à côté d'elle.
  private boundsOf(tab: Tab): Bounds {
    return this.dockedLayout(tab)?.page ?? this.slotOf(tab)
  }

  // Partage de la place d'un onglet entre sa page et ses outils de
  // développement ancrés ; null si ses outils sont fermés ou dans une fenêtre,
  // ou s'ils sont derrière sa vidéo en plein écran.
  private dockedLayout(
    tab: Tab
  ): { page: Bounds; devtools: Bounds; dock: DevToolsLayout['dock'] } | null {
    const dock = tab.devtools?.dock
    if (dock === undefined || dock === 'window') return null
    if (this.isCovering(tab.view.webContents)) return null
    return { ...dockDevTools(this.slotOf(tab), dock, devToolsSize(dock)), dock }
  }

  // Place la page d'un onglet et, s'ils sont ancrés, ses outils de développement.
  private placeTab(tab: Tab): void {
    const docked = this.dockedLayout(tab)
    const bounds = docked?.page ?? this.slotOf(tab)
    tab.view.setBorderRadius(this.pageRadius)
    tab.view.setBounds(bounds)
    getPageErrors(tab.view.webContents)?.place(bounds)
    if (docked) {
      tab.devtools?.view.setBorderRadius(this.pageRadius)
      tab.devtools?.view.setBounds(docked.devtools)
    }
    if (this.isCovering(tab.view.webContents)) this.raise(tab)
  }

  // Passe la page d'un onglet devant l'autre page de sa vue partagée et devant
  // les outils de développement ancrés, toujours sous la barre et les autres
  // interfaces. L'ordre reste ainsi ensuite : ailleurs, rien ne se recouvre.
  private raise(tab: Tab): void {
    const { contentView } = this.window
    const { children } = contentView
    const others = this.shownTabs().flatMap((other) => [
      other.devtools?.view,
      ...(other === tab ? [] : [other.view, getPageErrors(other.view.webContents)?.overlayView])
    ])
    const top = Math.max(...others.map((view) => (view ? children.indexOf(view) : -1)))
    if (children.indexOf(tab.view) < top) contentView.addChildView(tab.view, top)
  }

  // Ouvre les outils de développement d'un onglet, à la place choisie dans
  // les paramètres. beforeLayout agit sur la page avant qu'elle ne rétrécisse
  // pour leur faire de la place.
  private openDevTools(tab: Tab, beforeLayout?: (page: Electron.WebContents) => void): void {
    const page = tab.view.webContents
    const devtools = new DevTools(page, this.window, getSettings().devToolsDock, () => {
      if (tab.devtools !== devtools) return
      tab.devtools = null
      // La page reprend toute la place de son onglet.
      this.ownerOf(page).updateTabLayout(tab)
    })
    tab.devtools = devtools
    setPageWindow(devtools.webContents, this.window)
    this.onWebContents(devtools.webContents, 'devtools')
    // Un clic dans les outils de l'autre page d'une vue partagée fait de son
    // onglet l'onglet actif, comme un clic dans la page.
    devtools.webContents.on('before-mouse-event', (_event, mouse) => {
      const owner = this.ownerOf(page)
      if (mouse.type !== 'mouseDown' || tab.id === owner.activeTabId) return
      if (owner.shownTabs().includes(tab)) owner.select(tab.id, false)
    })
    beforeLayout?.(page)
    this.updateTabLayout(tab)
  }

  // Les outils d'un onglet s'ouvrent ou se ferment : s'il est affiché, sa
  // page et ses outils sont replacés, et le cadre redessine leurs cartes.
  private updateTabLayout(tab: Tab): void {
    if (this.window.isDestroyed() || !this.shownTabs().includes(tab)) return
    this.placeTab(tab)
    if (tab.devtools?.isDocked) tab.devtools.view.setVisible(true)
    this.notifyLayout()
  }

  private tabOfDevTools(webContents: Electron.WebContents): Tab | undefined {
    return this.allTabs().find((tab) => tab.devtools?.webContents === webContents)
  }

  // Place d'un onglet : toute la place des pages, ou sa part de la vue
  // partagée. L'écart entre les deux pages est celui du cadre autour d'elles,
  // gardé en plein écran. De même à côté d'une note (PLU-134). Une vidéo en
  // plein écran prend toute la place.
  private slotOf(tab: Tab): Bounds {
    if (this.isCovering(tab.view.webContents)) return this.pageBounds
    const split = this.splitOf(tab.id)
    if (split) {
      return splitArea(this.pageBounds, split.ratio)[split.tabIds[0] === tab.id ? 0 : 1]
    }
    return tab.sideNote ? placeSideNote(this.pageBounds, tab.sideNote).page : this.pageBounds
  }

  // Les pages affichées ont bougé, ou l'onglet actif a changé : les
  // interfaces flottantes suivent la page de l'onglet actif, et le cadre
  // redessine la carte des pages.
  private notifyLayout(isFinal = true): void {
    const active = this.getActiveTab()
    const bounds = active ? this.boundsOf(active) : this.pageBounds
    for (const listener of this.pageBoundsListeners) listener(bounds, isFinal)
    this.sendPageLayout()
  }

  private sendPageLayout(): void {
    if (this.window.isDestroyed()) return
    const layout = this.getPageLayout()
    this.isLayoutEmpty = layout.isEmpty
    this.window.webContents.send(IPC_CHANNELS.framePageLayout, layout)
  }

  // plume://mail ou plume://notes demandé dans un onglet affiche
  // l'application, qui n'est pas un onglet.
  private load(tab: Tab, url: string): void {
    const app = appOfUrl(url)
    if (app !== null) {
      this.showApp(app)
      return
    }
    tab.hasPage = true
    tab.pendingHistory = null
    if (this.shownTabs().includes(tab)) tab.view.setVisible(isPageVisible(tab))
    // Un échec (site injoignable, navigation annulée…) rejette la promesse,
    // sans faire planter le main : la page d'erreur de Plume s'affiche
    // (src/main/page-errors.ts).
    tab.view.webContents.loadURL(url).catch(() => undefined)
  }

  // Charge la page d'un onglet rouvert, avec son historique : les boutons
  // précédent et suivant retrouvent les pages visitées avant la fermeture.
  private loadPendingHistory(tab: Tab): void {
    const history = tab.pendingHistory
    if (!history) return
    tab.pendingHistory = null
    // Comme pour load(), un échec affiche la page d'erreur de Plume.
    tab.view.webContents.navigationHistory.restore(history).catch(() => undefined)
  }

  // Suit les événements de la page qui modifient l'état de l'onglet, dans la
  // fenêtre où elle est à ce moment-là (owner).
  private watch(tab: Tab): void {
    const { webContents } = tab.view
    const owner = (): TabManager => this.ownerOf(webContents)
    // Page d'erreur de l'onglet : elle masque sa page tant qu'elle la couvre.
    getPageErrors(webContents)?.setHost({
      onChange: () => {
        const tabs = owner()
        if (tabs.shownTabs().includes(tab)) tab.view.setVisible(isPageVisible(tab))
        if (tab.id === tabs.activeTabId) tabs.updateWindowTitle()
        tabs.scheduleNotify()
      },
      onActivate: () => {
        const tabs = owner()
        if (tab.id !== tabs.activeTabId && tabs.shownTabs().includes(tab))
          tabs.select(tab.id, false)
      },
      leave: 'tab.close',
      radius: () => owner().pageRadius
    })
    if (!this.isPrivate) trackExtensionTab(this.window, webContents)
    const onChange = (): void => {
      const tabs = owner()
      if (tab.id === tabs.activeTabId) tabs.updateWindowTitle()
      tabs.scheduleNotify()
    }
    webContents.on('did-start-loading', onChange)

    // Un clic dans l'autre page d'une vue partagée lui donne le clavier : son
    // onglet devient l'onglet actif, sans lui reprendre le clavier. On suit le
    // clic et non le focus, qu'une page peut recevoir en se chargeant.
    // Moment du dernier clic, ou de la dernière touche Entrée ou Espace, dans
    // la page (voir GESTURE_DELAY_MS).
    let lastGestureAt = 0
    webContents.on('before-mouse-event', (_event, mouse) => {
      if (mouse.type !== 'mouseDown') return
      lastGestureAt = Date.now()
      // Le lien cliqué : l'aperçu qu'il ouvre sortira de là.
      const { x, y } = tab.view.getBounds()
      const tabs = owner()
      tabs.lastPointer = { point: { x: x + mouse.x, y: y + mouse.y }, at: lastGestureAt }
      if (tab.id === tabs.activeTabId) return
      if (tabs.shownTabs().includes(tab)) tabs.select(tab.id, false)
    })
    webContents.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && (input.key === 'Enter' || input.key === ' ')) {
        lastGestureAt = Date.now()
      }
    })
    // Lien d'un onglet épinglé vers un autre site, suivi juste après un geste
    // dans la page : il s'ouvre en aperçu, comme dans Arc, et l'onglet garde sa page.
    const opensPreviewFromPin = (url: string): boolean =>
      isPinned(tab) &&
      Date.now() - lastGestureAt < GESTURE_DELAY_MS &&
      !isSameSite(url, webContents.getURL())

    webContents.on('did-stop-loading', onChange)
    // La page commence ou cesse de jouer du son : la barre affiche ou retire
    // le haut-parleur, et le mini-lecteur la piste (PLU-90), qu'il suit
    // aussi d'après le script de la page. Une nouvelle page quitte le lecteur.
    webContents.on('audio-state-changed', () => {
      owner().scheduleNotify()
    })
    watchPageMedia(webContents, () => {
      owner().scheduleNotify()
    })
    webContents.on('did-navigate', () => {
      const tabs = owner()
      tabs.mediaQueue = tabs.mediaQueue.filter((entry) => entry.tabId !== tab.id)
    })
    // Nouvelle page : son icône a déjà été mise à jour (faviconOf() a posé
    // son écouteur avant celui-ci).
    webContents.on('did-navigate', () => {
      tab.hasShownPage = true
      onChange()
    })
    // Navigation sans rechargement (sites qui changent d'adresse en JavaScript).
    webContents.on('did-navigate-in-page', onChange)
    webContents.on('page-title-updated', onChange)
    tab.favicon.onLoad(onChange)

    // Lien suivi dans la page même : seul celui d'un onglet épinglé vers un
    // autre site part dans un aperçu.
    webContents.on('will-navigate', (event) => {
      // Lien mailto: : un nouveau message dans Plume Mail, s'il a un compte.
      if (isMailtoUrl(event.url) && openMailto(owner().window, event.url)) {
        event.preventDefault()
        return
      }
      const open = owner().previewOpener
      if (!open || event.isSameDocument || !isWebUrl(event.url)) return
      if (!opensPreviewFromPin(event.url)) return
      event.preventDefault()
      open(event.url)
    })

    // Liens « nouvel onglet » et window.open : pas de nouvelle fenêtre, un
    // nouvel onglet à la place, en arrière-plan pour un Ctrl+clic. Seule une
    // fenêtre surgissante (connexion à un compte…) s'ouvre dans sa propre
    // fenêtre, pour garder son lien avec la page (src/main/popup-window.ts).
    // Un Maj+clic, que Chromium demande dans une nouvelle fenêtre (sans
    // dimensions), ouvre un aperçu ; de même pour un lien « nouvel onglet »
    // d'un onglet épinglé vers un autre site.
    webContents.setWindowOpenHandler((details) => {
      const { url, disposition } = details
      if (!isWebUrl(url)) {
        if (isMailtoUrl(url)) openMailto(owner().window, url)
        return { action: 'deny' }
      }
      if (isPopup(details)) return { action: 'allow' }
      const isShiftClick = disposition === 'new-window'
      const isPinnedLink = disposition === 'foreground-tab' && opensPreviewFromPin(url)
      const tabs = owner()
      if (tabs.previewOpener && (isShiftClick || isPinnedLink)) {
        tabs.previewOpener(url)
      } else {
        tabs.create({ url, activate: disposition !== 'background-tab', openerId: tab.id })
      }
      return { action: 'deny' }
    })
  }

  // Le titre de l'onglet actif (ou de Plume Mail, « Mail (3) ») devient
  // celui de la fenêtre (barre des tâches, Alt+Tab), qui se dit privée s'il y a lieu.
  private updateWindowTitle(): void {
    if (this.window.isDestroyed()) return
    const tab = this.getActiveTab()
    const name = windowName(this.isPrivate)
    const title =
      this.shownApp !== null
        ? this.appPage()?.getTitle() || APP_TITLES[this.shownApp]
        : tab?.hasPage
          ? getTabState(tab).title
          : null
    this.window.setTitle(title === null ? name : `${title} — ${name}`)
  }

  // Garde un onglet qu'on ferme pour pouvoir le rouvrir. Un onglet vide (ou
  // qui n'affichait pas une page web) n'a rien à rouvrir. En navigation
  // privée, rien n'est gardé.
  private rememberClosed(group: SpaceTabs, tab: Tab, index: number): void {
    if (this.isPrivate) return
    const closed = closedTabOf(tab, index)
    if (!closed) return
    group.closedTabs.push(closed)
    if (group.closedTabs.length > MAX_CLOSED_TABS) group.closedTabs.shift()
  }

  private pinnedCount(group = this.current): number {
    return group.tabs.filter(isPinned).length
  }

  // Onglets de tous les espaces.
  private allTabs(): Tab[] {
    return this.groups.flatMap((group) => group.tabs)
  }

  // Espace d'un onglet, quel qu'il soit.
  private groupOfTab(id: TabId | null): SpaceTabs | undefined {
    return this.groups.find((group) => group.tabs.some((tab) => tab.id === id))
  }

  // Onglets d'un espace dans la fenêtre, créés à leur première utilisation.
  private groupFor(space: SpaceState): SpaceTabs {
    let group = this.groups.find(({ spaceId }) => spaceId === space.id)
    if (!group) {
      const session = spaceSession(space)
      group = createGroup(space.id, session, profileSession(session))
      this.groups.push(group)
    }
    return group
  }

  // Affiche les onglets d'un autre espace, puis prévient la barre (couleur du
  // cadre). shownBefore : les pages affichées jusque-là, à masquer.
  private showGroup(group: SpaceTabs, shownBefore = this.shownTabs()): void {
    this.current = group
    const space = group.spaceId === null ? null : getSpace(group.spaceId)
    if (space) this.activeSpaceByProfile.set(space.profileId, space.id)
    this.show(shownBefore)
    this.focusActive()
    this.updateWindowTitle()
    this.scheduleNotify()
    for (const listener of this.spaceListeners) listener()
  }

  // Les profils ou les espaces ont changé. Un espace supprimé (seul, ou avec
  // son profil) range ses onglets dans les onglets archivés ; s'il était
  // affiché, la fenêtre passe à un autre espace du même profil, ou au premier
  // profil. Un espace déplacé vers un autre profil rouvre ses pages dans la
  // session de celui-ci.
  private syncSpaces(): void {
    for (const [profileId, spaceId] of [...this.activeSpaceByProfile]) {
      if (getSpace(spaceId)?.profileId !== profileId) this.activeSpaceByProfile.delete(profileId)
    }
    for (const group of [...this.groups]) {
      const space = group.spaceId === null ? null : getSpace(group.spaceId)
      if (!space) {
        this.removeGroup(group)
        continue
      }
      const session = spaceSession(space)
      if (sessionKey(session) !== sessionKey(group.session)) this.changeProfile(group, session)
      else group.session = session
    }
    // Le nom ou la couleur de l'espace affiché (ou de son profil) a pu changer.
    for (const listener of this.spaceListeners) listener()
    // Sa protection aussi (PLU-93) : ses onglets en veille se réveillent tout de suite.
    this.restInactive()
  }

  private removeGroup(group: SpaceTabs): void {
    if (group === this.current) {
      // Le profil de l'espace, s'il existe encore (celui de sa session),
      // sinon le premier profil.
      const profile = profileOfSessionKey(sessionKey(group.session)) ?? getProfiles()[0]
      const next = profile ? this.shownSpaceOf(profile.id) : null
      if (!next) return
      this.showGroup(this.groupFor(next))
    }
    // L'espace n'existe plus : ses onglets se rouvriront dans l'espace affiché.
    archiveTabs(
      group.tabs.flatMap((tab) => {
        const history = getHistory(tab)
        return history
          ? [
              {
                history,
                favicon: tab.favicon.image,
                spaceId: null,
                volume: tab.volume,
                bookmarkUrl: tab.bookmarkUrl,
                sideNote: tab.sideNote
              }
            ]
          : []
      })
    )
    for (const tab of group.tabs) {
      tab.devtools?.close()
      this.destroyPage(tab.view)
    }
    this.groups.splice(this.groups.indexOf(group), 1)
  }

  // Espace déplacé vers un autre profil : une page ne peut pas changer de
  // session, on lui en crée donc une nouvelle, qui rouvre son historique
  // (comme au démarrage, seules les pages affichées se chargent tout de suite).
  private changeProfile(group: SpaceTabs, session: string | null): void {
    group.session = session
    group.webSession = profileSession(session)
    const isShown = group === this.current
    for (const tab of group.tabs) {
      // Les outils de développement de l'ancienne page se ferment avec elle.
      tab.devtools?.close()
      const old = tab.view
      this.replacePage(tab, group, getHistory(tab), old.webContents.isAudioMuted())
      this.destroyPage(old)
    }
    if (isShown) {
      this.show([])
      this.focusActive()
    }
    this.scheduleNotify()
  }

  // Donne à un onglet une nouvelle page, vide, qui rouvrira cet historique à
  // son prochain affichage (comme au démarrage), à la place de l'ancienne, à
  // retirer ensuite de la fenêtre. Le son coupé suit l'onglet (isMuted), son
  // volume aussi.
  private replacePage(
    tab: Tab,
    group: SpaceTabs,
    history: SavedHistory | null,
    isMuted: boolean
  ): void {
    const old = tab.view
    tab.view = this.createPage(group)
    // L'icône reste affichée en attendant celle de la page rouverte.
    const { image } = tab.favicon
    tab.favicon = faviconOf(tab.view.webContents)
    tab.favicon.restore(image, currentUrl(history))
    tab.view.webContents.setAudioMuted(isMuted)
    // Le volume aussi, avant que la nouvelle page ne charge quoi que ce soit.
    setPageVolume(tab.view.webContents, tab.volume)
    tab.view.setBorderRadius(this.pageRadius)
    tab.view.setBounds(old.getBounds())
    this.window.contentView.addChildView(tab.view, 0)
    tab.hasPage = history !== null
    tab.hasShownPage = false
    tab.pendingHistory = history
    tab.usesCamera = false
    tab.usesMicrophone = false
    this.watch(tab)
  }

  private destroyPage(view: WebContentsView): void {
    this.window.contentView.removeChildView(view)
    view.webContents.close()
  }

  // Envoie l'état aux interfaces. Une page déclenche souvent plusieurs événements
  // d'affilée (début de chargement, navigation, titre…) : on les regroupe en un
  // seul message, envoyé juste après.
  private scheduleNotify(): void {
    if (this.isNotifyScheduled) return
    this.isNotifyScheduled = true
    setImmediate(() => {
      this.isNotifyScheduled = false
      if (this.window.isDestroyed()) return
      this.refreshMedia()
      sendToInterfaces(this.window, IPC_CHANNELS.tabsStateChanged, this.getState())
      // Une page apparue ou disparue sans que les pages bougent (dernier
      // onglet fermé, première adresse d'un onglet vide) : le cadre affiche
      // ou cache l'écran d'accueil.
      if (this.isLayoutEmpty !== !this.isShowingPage()) this.sendPageLayout()
      for (const listener of this.stateListeners) listener()
    })
  }
}

function createGroup(
  spaceId: SpaceId | null,
  session: string | null,
  webSession: Electron.Session
): SpaceTabs {
  return {
    spaceId,
    session,
    webSession,
    tabs: [],
    activeTabId: null,
    closedTabs: [],
    archivedTabIds: [],
    splits: []
  }
}

function getTabState(tab: Tab): TabState {
  const { webContents } = tab.view
  // Une extension de blocage remplace le bloqueur intégré dans ce profil :
  // l'adresse ne montre ni son compteur ni son bouclier barré.
  const isReplaced = isAdblockReplaced(webContents.session)
  // Onglet rouvert pas encore affiché : sa page n'est pas chargée, on montre
  // ce qui a été enregistré.
  const pending = tab.pendingHistory
  const entry = pending?.entries[pending.index]
  if (pending && entry) {
    return {
      id: tab.id,
      title: entry.title || entry.url,
      url: entry.url,
      favicon: tab.favicon.image,
      isLoading: false,
      canGoBack: pending.index > 0,
      canGoForward: pending.index < pending.entries.length - 1,
      zoom: siteZoom(entry.url, webContents.session) ?? DEFAULT_ZOOM,
      isPinned: isPinned(tab),
      usesCamera: false,
      usesMicrophone: false,
      ...audioOf(tab),
      blocked: NO_BLOCKED,
      adblockLevel: isReplaced ? null : adblockLevelOf(entry.url),
      adblockPaused: !isReplaced && isAdblockPaused(entry.url),
      isCrashed: false,
      openerId: tab.openerId,
      isAsleep: tab.asleepAt !== null,
      lastSeenAt: tab.lastSeenAt,
      hasNote: tab.sideNote !== null
    }
  }

  const url = webContents.getURL()
  return {
    id: tab.id,
    // getTitle() renvoie l'adresse quand la page n'a pas (encore) de titre.
    title: webContents.getTitle() || NEW_TAB_TITLE,
    url,
    favicon: tab.favicon.image,
    isLoading: webContents.isLoading(),
    canGoBack: webContents.navigationHistory.canGoBack(),
    canGoForward: webContents.navigationHistory.canGoForward(),
    zoom: zoomOf(webContents),
    isPinned: isPinned(tab),
    usesCamera: tab.usesCamera,
    usesMicrophone: tab.usesMicrophone,
    ...audioOf(tab),
    blocked: blockedCounts(webContents),
    adblockLevel: isReplaced ? null : adblockLevelOf(url),
    adblockPaused: !isReplaced && isAdblockPaused(url),
    isCrashed: getPageErrors(webContents)?.isCrashed ?? false,
    openerId: tab.openerId,
    isAsleep: tab.asleepAt !== null,
    lastSeenAt: tab.lastSeenAt,
    hasNote: tab.sideNote !== null
  }
}

// L'onglet vient d'être vu (affiché, ou il cesse de l'être) : il n'est plus
// en veille, et ses délais repartent de maintenant (PLU-93).
function markSeen(tab: Tab): void {
  tab.lastActiveAt = usageNow()
  tab.lastSeenAt = Date.now()
  tab.asleepAt = null
}

// Son d'un onglet : sa page en joue-t-elle, est-il coupé, à quel volume ?
// Un onglet rouvert dont la page n'est pas encore chargée est silencieux,
// mais il a pu être coupé.
function audioOf(tab: Tab): Pick<TabState, 'isAudible' | 'isMuted' | 'volume'> {
  const { webContents } = tab.view
  return {
    isAudible: !tab.pendingHistory && webContents.isCurrentlyAudible(),
    isMuted: webContents.isAudioMuted(),
    volume: tab.volume
  }
}

// La page a une Media Session (piste annoncée ou boutons du lecteur), ou joue.
function hasSessionMedia(report: MediaReport | null): boolean {
  return (
    report !== null &&
    (report.isPlaying === true || report.title !== '' || report.actions.length > 0)
  )
}

// Son d'un onglet pour le mini-lecteur (PLU-90) : ce qu'en dit le script de
// sa page, sinon ce qu'en entend Chromium. Un onglet coupé (ou réglé à 0 %)
// qui joue compte comme entendu : le lecteur reste là pour rétablir son son.
function mediaOf(tab: Tab): { sound: MediaTabSound; report: MediaReport | null } {
  const page = tab.view.webContents
  // Onglet restauré pas encore chargé : pas de page, rien à piloter.
  if (tab.pendingHistory) {
    return {
      sound: { id: tab.id, isPlaying: false, isHeard: false, hasSound: false },
      report: null
    }
  }
  const report = pageMedia(page)
  const isAudible = page.isCurrentlyAudible()
  const isPlaying = report?.isPlaying ?? isAudible
  const inCall = report !== null && isInCall(report)
  return {
    sound: {
      id: tab.id,
      isPlaying,
      isHeard: isAudible || (isPlaying && (page.isAudioMuted() || tab.volume <= 0)),
      hasSound: report !== null && hasMediaSound(report),
      inCall
    },
    report
  }
}

// Piste d'un onglet en son : titre, artiste et pochette de sa Media Session,
// sinon titre de la page, nom du site et icône du site. hasStarted : il a
// joué depuis son entrée dans le lecteur. Une réunion (PLU-104) n'a ni
// lecture, ni flèches, ni barre de temps : son micro, sa caméra et
// « raccrocher » les remplacent, « Réunion en cours » l'artiste.
function mediaTrackOf(tab: Tab, spaceId: SpaceId | null, hasStarted: boolean): MediaTrack {
  const state = getTabState(tab)
  const { sound, report } = mediaOf(tab)
  if (report && sound.inCall) {
    return {
      tabId: tab.id,
      spaceId,
      title: report.title || state.title,
      artist: CALL_ARTIST,
      artwork: report.artwork ?? state.favicon,
      isPlaying: sound.isPlaying,
      hasStarted: true,
      isMuted: state.isMuted,
      volume: state.volume,
      canPlayPause: false,
      canPrevious: false,
      canNext: false,
      previousRestarts: false,
      position: null,
      canSeek: false,
      shuffle: null,
      repeat: null,
      microphone: report.microphone,
      camera: report.camera,
      canHangUp: report.canHangUp,
      fallbackDevices: report.fallbackDevices,
      callSince: pageCallSince(tab.view.webContents)
    }
  }
  const actions = report?.actions ?? []
  const title = report?.title ?? ''
  const artist = report?.artist ?? ''
  const position = report?.position ?? null
  const canSeek = position !== null && (actions.includes('seekto') || (report?.canControl ?? false))
  // Sans piste précédente, précédent revient au début (PLU-102).
  const previous = mediaPreviousOf(actions, canSeek)
  return {
    tabId: tab.id,
    spaceId,
    title: title || state.title,
    artist: artist || siteName(state.url),
    artwork: report?.artwork ?? state.favicon,
    isPlaying: sound.isPlaying,
    hasStarted: hasStarted || sound.isPlaying,
    isMuted: state.isMuted,
    volume: state.volume,
    canPlayPause:
      (report?.canControl ?? false) || actions.includes('play') || actions.includes('pause'),
    canPrevious: previous !== null,
    canNext: actions.includes('nexttrack'),
    previousRestarts: previous === 'restart',
    position,
    canSeek,
    shuffle: report?.shuffle ?? null,
    repeat: report?.repeat ?? null,
    microphone: null,
    camera: null,
    canHangUp: false,
    fallbackDevices: [],
    callSince: null
  }
}

// La page d'un onglet affiché est visible, sauf si la page d'erreur de Plume
// la couvre (src/main/page-errors.ts).
function isPageVisible(tab: Tab): boolean {
  return tab.hasPage && !hasPageError(tab.view.webContents)
}

// Historique : chaque page visitée, puis son titre et son icône une fois
// connus (l'icône sert aussi aux favoris). L'icône est celle de l'onglet
// (src/main/favicons.ts) : une nouvelle page du même site, rechargée ou non,
// reçoit celle de la page précédente. Recharger la page ou passer d'une ancre
// à l'autre (#section) n'est pas une nouvelle visite, ni un échec : Chromium
// ne signale pas sa page d'erreur par did-navigate. Appelée une fois
// par page, hors navigation privée : le suivi continue quand un aperçu
// devient un onglet.
function watchHistory(webContents: Electron.WebContents): void {
  let visitedUrl = ''
  let recordedTitle = ''
  const favicon = faviconOf(webContents)
  const saveFavicon = (url: string): void => {
    if (!favicon.loaded) return
    const { image, source } = favicon.loaded
    recordFavicon(url, image, source)
    recordBookmarkFavicon(url, image, source)
  }
  const visit = (url: string): void => {
    const page = url.split('#')[0] ?? url
    if (page === visitedUrl) return
    visitedUrl = page
    recordedTitle = ''
    recordVisit(url)
    saveFavicon(url)
  }
  // Le titre est relu à la fin du chargement : une page rouverte depuis la
  // session garde son titre enregistré, et Chromium ne signale alors aucun
  // changement de titre. getTitle() renvoie l'adresse si la page n'en a pas.
  // Une page d'erreur a pour titre le nom du site : il n'est pas enregistré.
  const saveTitle = (): void => {
    if (hasPageError(webContents)) return
    const url = webContents.getURL()
    const title = webContents.getTitle()
    if (title === recordedTitle || title === url) return
    recordedTitle = title
    recordTitle(url, title)
  }

  webContents.on('did-stop-loading', saveTitle)
  webContents.on('did-navigate', (_event, url) => {
    visit(url)
  })
  webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame) visit(url)
  })
  webContents.on('page-title-updated', saveTitle)
  // La page qui a annoncé l'icône a pu être quittée pendant le
  // téléchargement, pour une autre du même site : les deux la reçoivent.
  favicon.onLoad((pageUrl) => {
    for (const url of new Set([pageUrl, webContents.getURL()])) saveFavicon(url)
  })
}

// Nom de la fenêtre, à la suite du titre de la page.
export function windowName(isPrivate: boolean): string {
  return isPrivate ? `${APP_NAME} (navigation privée)` : APP_NAME
}

function isPinned(tab: Tab): boolean {
  return tab.pinnedUrl !== null
}

// Vrai si l'onglet glissé (tab) peut former une vue partagée avec l'onglet
// visé (target) : tous deux affichent une page, et l'onglet glissé peut
// rejoindre la zone de l'onglet visé (seule une page web s'épingle).
function canMerge(tab: Tab, target: Tab): boolean {
  if (tab === target || !tab.hasPage || !target.hasPage) return false
  return !isPinned(target) || isPinned(tab) || isTabUrl(getTabState(tab).url)
}

// Épingle ou désépingle un onglet, sans le déplacer. Épingler retient sa page
// comme page d'origine ; renvoie faux pour une page qui ne s'épingle pas
// (seule une page web s'épingle).
function alignPin(tab: Tab, pinned: boolean): boolean {
  if (isPinned(tab) === pinned) return true
  const { url } = getTabState(tab)
  if (pinned && !isTabUrl(url)) return false
  tab.pinnedUrl = pinned ? url : null
  return true
}

// Adresse de la page affichée par un historique enregistré, vide s'il n'y en a pas.
function currentUrl(history: SavedHistory | null): string {
  return history?.entries[history.index]?.url ?? ''
}

// Onglet fermé, de quoi le rouvrir à cette place parmi les onglets non
// épinglés ; null pour un onglet vide.
function closedTabOf(tab: Tab, index: number): ClosedTab | null {
  const history = getHistory(tab)
  return (
    history && {
      id: tab.id,
      index,
      history,
      favicon: tab.favicon.image,
      volume: tab.volume,
      bookmarkUrl: tab.bookmarkUrl,
      sideNote: tab.sideNote
    }
  )
}

function getClosedTabState(closed: ClosedTab): ClosedTabState {
  const entry = closed.history.entries[closed.history.index]
  const url = entry?.url ?? ''
  return { id: closed.id, title: entry?.title || url, url, favicon: closed.favicon }
}

// Zoom actuel d'une page, en pourcentage. Chromium le garde en facteur (1,25).
function zoomOf(webContents: Electron.WebContents): number {
  return Math.round(webContents.getZoomFactor() * 100)
}

// Donne à une page le zoom mémorisé pour son site.
function applyZoom(webContents: Electron.WebContents): void {
  const zoom = siteZoom(webContents.getURL(), webContents.session)
  if (zoom !== null && zoomOf(webContents) !== zoom) webContents.setZoomFactor(zoom / 100)
}

// Historique d'un onglet à enregistrer, null pour un onglet vide. Seules les
// pages web et Plume Mail sont gardées (pas les pages d'erreur internes de
// Chromium, par exemple).
function getHistory(tab: Tab): SavedHistory | null {
  if (tab.pendingHistory) return tab.pendingHistory
  if (!tab.hasPage) return null
  const { navigationHistory } = tab.view.webContents
  const activeIndex = navigationHistory.getActiveIndex()
  const entries: SavedHistory['entries'] = []
  let index = 0
  navigationHistory.getAllEntries().forEach(({ url, title }, position) => {
    if (!isTabUrl(url)) return
    // La page affichée, ou à défaut la dernière page gardée qui la précède.
    if (position <= activeIndex) index = entries.length
    entries.push({ url, title })
  })
  if (entries.length > 0) return { entries, index }
  // Première page encore en cours de chargement : pas encore dans l'historique.
  const url = tab.view.webContents.getURL()
  return isTabUrl(url) ? { entries: [{ url, title: '' }], index: 0 } : null
}

const managers = new WeakMap<Electron.BrowserWindow, TabManager>()

// Gestionnaire d'onglets d'une fenêtre, null si la fenêtre n'en a pas.
export function getTabManager(window: Electron.BrowserWindow): TabManager | null {
  return managers.get(window) ?? null
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerTabs(): void {
  ipcMain.handle(IPC_CHANNELS.tabsGetState, (event) => {
    const window = windowFromEvent(event)
    const manager = window ? getTabManager(window) : null
    if (!manager) throw new Error('Émetteur IPC non autorisé')
    return manager.getState()
  })
}

// Prépare les onglets d'une fenêtre. Elle démarre sans onglet : ceux de la
// session précédente sont rouverts avec restore(), sinon la première adresse
// saisie en ouvre un. onWebContents est appelée pour l'interface de la
// fenêtre puis pour chaque page ouverte.
export function attachTabs(window: BrowserWindow, onWebContents: WebContentsListener): TabManager {
  const manager = new TabManager(window, onWebContents)
  managers.set(window, manager)
  return manager
}
