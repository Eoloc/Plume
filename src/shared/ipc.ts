// Contrats IPC partagés entre le main, le preload et le renderer.
// Chaque canal est déclaré ici une seule fois pour éviter les fautes de frappe.

import type { AboutState } from './about'
import type { DayOpeningScene } from './day-opening'
import type { DefaultBrowserState } from './default-browser'
import type { AdblockLevel, AdblockState, BlockedCounts } from './adblock'
import type { AppId } from './apps'
import type { ArchivedTab } from './archive'
import type { BookmarkId, BookmarksState } from './bookmarks'
import type { ImportSource } from './browser-import'
import type { CommandId, CommandRunArgs, PaletteMenu } from './commands'
import type { Download } from './downloads'
import type { ExtensionsState } from './extensions'
import type { HapticPattern } from './haptics'
import type { HistoryEntry, HistoryList, HistoryListQuery } from './history'
import type { MailAccountsState, MailCacheSize } from './mail'
import type { MediaTrack } from './media'
import type { NoteId } from './notes'
import type { PageErrorView } from './page-errors'
import type { PassedMouse } from './pass-mouse'
import type { AutofillState, PasswordId, PasswordPromptState, PasswordsState } from './passwords'
import type { Bounds, PageLayout, TabPosition } from './layout'
import type { Point } from './motion-origin'
import type { PageMotionCard } from './page-motion'
import type { PermissionPromptState, SitePermissions } from './permissions'
import type { QuickNoteBox, QuickNoteRequest, QuickNoteText } from './quick-note'
import type { QuickShortcutState } from './quick-shortcut'
import type { Settings, WindowControlsStyle } from './settings'
import type { SpellingApi } from './spelling'
import type { CustomColor, TintColor } from './custom-color'
import type { ProfileId, ProfileState, SpaceId, SpaceState } from './spaces'
import type { UpdateState } from './updates'
import type { VerificationState } from './user-verification'

export const IPC_CHANNELS = {
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowGetState: 'window:get-state',
  windowStateChanged: 'window:state-changed',
  // Retour haptique du pavé tactile, macOS seulement (PLU-100).
  hapticsPerform: 'haptics:perform',
  // Doigts posés sur le pavé tactile pour défiler, macOS seulement (PLU-101).
  trackpadScrollBegan: 'trackpad:scroll-began',
  commandsRun: 'commands:run',
  tabsGetState: 'tabs:get-state',
  tabsStateChanged: 'tabs:state-changed',
  // Menu d'une piste du mini-lecteur, ouvert puis fermé (PLU-112).
  tabsMediaMenu: 'tabs:media-menu',
  paletteRequest: 'palette:request',
  paletteClose: 'palette:close',
  paletteHidden: 'palette:hidden',
  frameGetState: 'frame:get-state',
  frameStateChanged: 'frame:state-changed',
  frameApplied: 'frame:applied',
  framePageLayout: 'frame:page-layout',
  frameAppsButton: 'frame:apps-button',
  // Adresse de la barre, d'où descend la palette, et bouton cliqué, d'où
  // sort le panneau qu'il ouvre (PLU-84).
  frameAddress: 'frame:address',
  frameTrigger: 'frame:trigger',
  // Clic dans la barre qui ferme la page de Plume ouverte (PLU-128).
  frameUncover: 'frame:uncover',
  settingsGetState: 'settings:get-state',
  settingsStateChanged: 'settings:state-changed',
  panelRequest: 'panel:request',
  panelClose: 'panel:close',
  historySearch: 'history:search',
  historyList: 'history:list',
  archiveGetState: 'archive:get-state',
  archiveStateChanged: 'archive:state-changed',
  bookmarksGetState: 'bookmarks:get-state',
  bookmarksStateChanged: 'bookmarks:state-changed',
  downloadsGetState: 'downloads:get-state',
  downloadsStateChanged: 'downloads:state-changed',
  findRequest: 'find:request',
  findHidden: 'find:hidden',
  zoomBubbleRequest: 'zoom-bubble:request',
  zoomBubbleHidden: 'zoom-bubble:hidden',
  appsBubbleRequest: 'apps-bubble:request',
  appsBubbleRelease: 'apps-bubble:release',
  appsBubbleMouse: 'apps-bubble:mouse',
  appsBubbleHidden: 'apps-bubble:hidden',
  // Note rapide (PLU-133), et son coin de papier en bas à droite de la page.
  quickNoteRequest: 'quick-note:request',
  quickNoteReady: 'quick-note:ready',
  quickNoteDraft: 'quick-note:draft',
  quickNoteClose: 'quick-note:close',
  quickNoteClosing: 'quick-note:closing',
  quickNoteMove: 'quick-note:move',
  quickNoteDrag: 'quick-note:drag',
  quickNoteDrop: 'quick-note:drop',
  quickNoteDocked: 'quick-note:docked',
  quickNoteUndock: 'quick-note:undock',
  quickNoteLanded: 'quick-note:landed',
  quickNoteHidden: 'quick-note:hidden',
  quickNoteMouse: 'quick-note:mouse',
  quickNoteMouseThrough: 'quick-note:mouse-through',
  quickNoteOpenLink: 'quick-note:open-link',
  // Le correcteur, dans Notes et dans la note rapide (src/shared/spelling.ts).
  spellingChanged: 'spelling:changed',
  spellingConfirmFocus: 'spelling:confirm-focus',
  quickCornerRequest: 'quick-corner:request',
  quickCornerHidden: 'quick-corner:hidden',
  // Son raccourci dans tout l'ordinateur, section « Général » des paramètres.
  quickShortcutGetState: 'quick-shortcut:get-state',
  quickShortcutStateChanged: 'quick-shortcut:state-changed',
  quickShortcutRecord: 'quick-shortcut:record',
  errorPageRequest: 'error-page:request',
  permissionsGetState: 'permissions:get-state',
  permissionsStateChanged: 'permissions:state-changed',
  permissionPromptRequest: 'permission-prompt:request',
  permissionPromptHidden: 'permission-prompt:hidden',
  notesGetState: 'notes:get-state',
  notesStateChanged: 'notes:state-changed',
  notesChooseFolder: 'notes:choose-folder',
  notesRead: 'notes:read',
  notesSearch: 'notes:search',
  notesCreate: 'notes:create',
  notesDraft: 'notes:draft',
  notesDraftTitle: 'notes:draft-title',
  notesCommitTitle: 'notes:commit-title',
  notesSaved: 'notes:saved',
  notesMove: 'notes:move',
  notesRemove: 'notes:remove',
  notesCreateFolder: 'notes:create-folder',
  notesRenameFolder: 'notes:rename-folder',
  notesRemoveFolder: 'notes:remove-folder',
  notesUndo: 'notes:undo',
  notesOpenLink: 'notes:open-link',
  notesRequest: 'notes:request',
  tasksGetState: 'tasks:get-state',
  tasksStateChanged: 'tasks:state-changed',
  tasksChooseFolder: 'tasks:choose-folder',
  tasksAdd: 'tasks:add',
  tasksAddGoal: 'tasks:add-goal',
  tasksEdit: 'tasks:edit',
  tasksRemove: 'tasks:remove',
  tasksCreateProject: 'tasks:create-project',
  tasksRenameProject: 'tasks:rename-project',
  tasksSetPhrase: 'tasks:set-phrase',
  tasksFinishProject: 'tasks:finish-project',
  tasksRemoveProject: 'tasks:remove-project',
  tasksUndo: 'tasks:undo',
  tasksRequest: 'tasks:request',
  // Tâches du jour qui restent, pour la bulle du bouton Apps.
  tasksGetLeft: 'tasks:get-left',
  tasksLeftChanged: 'tasks:left-changed',
  previewRequest: 'preview:request',
  previewRevealed: 'preview:revealed',
  previewCovered: 'preview:covered',
  previewHidden: 'preview:hidden',
  appPanelRequest: 'app-panel:request',
  appPanelCovered: 'app-panel:covered',
  appPanelHidden: 'app-panel:hidden',
  // Voile des pages de la vue partagée qui changent de place (PLU-84).
  pageMotionRequest: 'page-motion:request',
  pageMotionCovered: 'page-motion:covered',
  pageMotionDone: 'page-motion:done',
  pageMotionHidden: 'page-motion:hidden',
  pageDropZones: 'page-drop:zones',
  pageDropHover: 'page-drop:hover',
  pageDropRequest: 'page-drop:request',
  pageDropHidden: 'page-drop:hidden',
  // Onglet glissé hors de sa fenêtre (PLU-137), et la vignette qui le montre.
  tabTearBegin: 'tab-tear:begin',
  tabTearOutside: 'tab-tear:outside',
  tabTearDrop: 'tab-tear:drop',
  tabTearEnd: 'tab-tear:end',
  tabGhostRequest: 'tab-ghost:request',
  tabGhostHidden: 'tab-ghost:hidden',
  // Accueil du matin (PLU-123) : le ciel de la première ouverture du jour.
  dayOpeningGetScene: 'day-opening:get-scene',
  dayOpeningReady: 'day-opening:ready',
  dayOpeningRequest: 'day-opening:request',
  dayOpeningLeaving: 'day-opening:leaving',
  dayOpeningDone: 'day-opening:done',
  // Le ciel s'efface : la barre et le cadre se préparent dessous.
  dayOpeningReveal: 'day-opening:reveal',
  browserImportSources: 'browser-import:sources',
  passwordsGetState: 'passwords:get-state',
  passwordsStateChanged: 'passwords:state-changed',
  passwordsReveal: 'passwords:reveal',
  passwordsCopied: 'passwords:copied',
  passwordsHide: 'passwords:hide',
  userVerificationGetState: 'user-verification:get-state',
  autofillRequest: 'autofill:request',
  autofillDismiss: 'autofill:dismiss',
  autofillHidden: 'autofill:hidden',
  adblockGetState: 'adblock:get-state',
  adblockStateChanged: 'adblock:state-changed',
  extensionsGetState: 'extensions:get-state',
  extensionsStateChanged: 'extensions:state-changed',
  aboutGetState: 'about:get-state',
  aboutStateChanged: 'about:state-changed',
  // Navigateur par défaut (PLU-75), section « Général » des paramètres.
  defaultBrowserGetState: 'default-browser:get-state',
  defaultBrowserStateChanged: 'default-browser:state-changed',
  updatesGetState: 'updates:get-state',
  updatesStateChanged: 'updates:state-changed',
  // La mue (PLU-124) : premier lancement après une mise à jour, avec le numéro
  // de la version installée.
  updatesMolt: 'updates:molt',
  // Comptes de Plume Mail, pour les interfaces (paramètres, palette).
  mailAccountsGetState: 'mail-accounts:get-state',
  mailAccountsStateChanged: 'mail-accounts:state-changed',
  // Place des mails gardés sur le PC (PLU-141).
  mailCacheSize: 'mail-accounts:cache-size',
  // Nouveau mail (PLU-68) : le cadre de la fenêtre joue le son.
  mailNewMailSound: 'mail-accounts:new-mail-sound',
  // Pastille du bouton Apps de la barre (PLU-69) : conversations non lues de
  // Principale (PLU-136), tous comptes réunis.
  mailUnreadGet: 'mail-accounts:get-unread',
  mailUnreadChanged: 'mail-accounts:unread-changed',
  // Page de Plume Mail (plume://mail) : le main n'accepte ces messages que
  // d'elle (src/main/ipc-guard.ts), et elle ne peut en envoyer aucun autre.
  mailGetState: 'mail:get-state',
  mailStateChanged: 'mail:state-changed',
  mailList: 'mail:list',
  mailMore: 'mail:more',
  mailRefresh: 'mail:refresh',
  mailConversation: 'mail:conversation',
  mailOlderMessages: 'mail:older-messages',
  mailCanGoBack: 'mail:can-go-back',
  mailConversationClosed: 'mail:conversation-closed',
  mailSetGrouping: 'mail:set-grouping',
  mailImage: 'mail:image',
  mailDownload: 'mail:download',
  mailRiskyArchive: 'mail:risky-archive',
  mailKnownSender: 'mail:known-sender',
  mailAllowImageSender: 'mail:allow-image-sender',
  mailLinkRequest: 'mail:link-request',
  mailOpenLink: 'mail:open-link',
  mailHoverLink: 'mail:hover-link',
  mailUnreadCounts: 'mail:unread-counts',
  mailAddAccount: 'mail:add-account',
  mailReconnect: 'mail:reconnect',
  mailOpenInBrowser: 'mail:open-in-browser',
  // Comptes IMAP (PLU-73) : réglages d'une adresse, connexion, et page d'un
  // fournisseur (mot de passe pour app…).
  mailDiscover: 'mail:discover',
  mailConnectImap: 'mail:connect-imap',
  mailOpenProviderPage: 'mail:open-provider-page',
  mailOpenSettings: 'mail:open-settings',
  mailRefreshRequest: 'mail:refresh-request',
  // La liste a changé chez Gmail (PLU-68) : la nouvelle liste, ou null si
  // seul le nombre de non lus est à relire (un compte hors de la liste).
  mailListChanged: 'mail:list-changed',
  // La conversation ouverte a changé depuis sa copie gardée sur le PC (PLU-141).
  mailConversationChanged: 'mail:conversation-changed',
  // Commande de la palette pour la page (archiver, répondre, nouveau message…).
  mailAction: 'mail:action',
  mailModifyThreads: 'mail:modify-threads',
  mailModifyMessage: 'mail:modify-message',
  mailSend: 'mail:send',
  mailCancelSend: 'mail:cancel-send',
  mailSaveDraft: 'mail:save-draft',
  mailDeleteDraft: 'mail:delete-draft',
  // Se désabonner d'une lettre d'information (PLU-79).
  mailUnsubscribe: 'mail:unsubscribe',
  // Dossiers de chaque compte (PLU-89) : la liste, le classement, les changements.
  mailFolders: 'mail:folders',
  mailFileThreads: 'mail:file-threads',
  mailChangeFolder: 'mail:change-folder'
} as const

// Longueur maximale acceptée pour une adresse à ouvrir (vérifiée côté main).
export const MAX_ADDRESS_LENGTH = 8192

// Longueur maximale d'une recherche dans l'historique (vérifiée côté main).
export const MAX_HISTORY_QUERY_LENGTH = 2048

// Longueur maximale du texte recherché dans la page (vérifiée côté main).
export const MAX_FIND_TEXT_LENGTH = 1024

// État de la fenêtre dont l'interface a besoin pour dessiner la barre de titre.
export interface WindowState {
  isMaximized: boolean
  isFocused: boolean
  // Faux tant que la fenêtre n'est pas affichée, quand elle est réduite, et
  // pendant que l'accueil du matin la couvre : personne ne voit ses décors
  // (PLU-125), ils s'arrêtent.
  isOnScreen: boolean
}

// Contrôles de la fenêtre exposés au renderer par le preload.
export interface WindowControlsApi {
  // Style des contrôles du système qui fait tourner Plume (process.platform),
  // utilisé quand le réglage windowControlsStyle vaut « auto ».
  systemStyle: WindowControlsStyle
  minimize: () => void
  toggleMaximize: () => void
  close: () => void
  getState: () => Promise<WindowState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: WindowState) => void) => () => void
}

// Retour haptique du pavé tactile (PLU-100, src/shared/haptics.ts), pendant
// un glisser. Ne fait rien hors de macOS, ni quand le réglage est coupé ; le
// main vérifie le motif et limite la cadence.
export interface HapticsApi {
  perform: (pattern: HapticPattern) => void
}

// Pavé tactile sous macOS (PLU-101) : les doigts se posent pour défiler, ce
// qui commence un nouveau glissement à deux doigts (src/renderer/swipe-gesture.ts),
// même si l'inertie du précédent continue. Rien n'arrive ailleurs.
export interface TrackpadApi {
  onScrollBegan: (listener: () => void) => () => void
}

// Commandes du registre (src/shared/commands.ts), exposées au renderer par le
// preload : c'est le seul moyen pour l'interface d'agir sur les onglets et les pages.
export interface CommandsApi {
  // Lance une commande dans la fenêtre de l'interface, par exemple
  // run('tab.new') ou run('navigation.go', 'wikipedia.org').
  run: <Id extends CommandId>(id: Id, ...args: CommandRunArgs<Id>) => void
}

// Identifiant d'un onglet, unique pendant toute la vie de l'application.
export type TabId = number

// État d'un onglet, tel que le main l'envoie à l'interface.
export interface TabState {
  id: TabId
  // Titre de la page ; « Nouvel onglet » tant qu'aucune page n'est ouverte.
  title: string
  // Adresse de la page, vide tant qu'aucune page n'a été ouverte.
  url: string
  // Adresse de l'icône du site (http, https ou data), null si le site n'en a pas.
  favicon: string | null
  isLoading: boolean
  canGoBack: boolean
  canGoForward: boolean
  // Zoom de la page, en pourcentage (100 : taille réelle ; src/shared/zoom.ts).
  zoom: number
  // Vrai pour un onglet épinglé : il est rangé en haut de la barre, dans sa
  // propre zone, et n'est jamais fermé.
  isPinned: boolean
  // Vrai quand la page a obtenu la caméra ou le micro, jusqu'à ce qu'elle
  // change (src/main/permissions.ts) : la barre le signale.
  usesCamera: boolean
  usesMicrophone: boolean
  // Vrai quand la page joue du son, et quand son son est coupé
  // (src/shared/tab-audio.ts) : la barre le signale. Toujours faux pour
  // l'onglet de Plume Mail.
  isAudible: boolean
  isMuted: boolean
  // Volume de l'onglet, de 0 à 1 (PLU-96, src/shared/tab-audio.ts) ; il
  // garde sa valeur quand le son est coupé.
  volume: number
  // Éléments bloqués sur la page par le bloqueur de publicités, par catégorie,
  // depuis son chargement (src/main/adblock.ts).
  blocked: BlockedCounts
  // Niveau du bloqueur pour le site de la page ; null pour une page qui n'est
  // pas un site web (onglet vide, fichier local), ou quand une extension de
  // blocage remplace le bloqueur intégré dans le profil de l'onglet.
  adblockLevel: AdblockLevel | null
  // Vrai si le bloqueur est désactivé pour ce site alors qu'il est actif
  // ailleurs : l'adresse le signale.
  adblockPaused: boolean
  // Vrai quand la page a planté et n'a pas encore été rechargée
  // (src/main/page-errors.ts) : la barre le signale, même en arrière-plan.
  isCrashed: boolean
  // Onglet dont un lien a ouvert celui-ci, null sinon : le nouvel onglet sort
  // de lui dans la barre (PLU-83).
  openerId: TabId | null
  // Onglet en veille (PLU-93, src/shared/tab-sleep.ts) : sa page est
  // déchargée de la mémoire, la barre le grise ; il se recharge à son affichage.
  isAsleep: boolean
  // Dernier affichage de l'onglet, en millisecondes depuis le 1er janvier
  // 1970 (Date.now()) : l'infobulle d'un onglet en veille le rappelle.
  lastSeenAt: number
  // Une note est posée à côté de sa page (PLU-134) : la barre le signale.
  hasNote: boolean
}

// Onglet fermé que la commande « Rouvrir l'onglet fermé » peut rouvrir.
export interface ClosedTabState {
  // Identifiant qu'avait l'onglet ouvert (jamais réutilisé) : il désigne
  // l'onglet fermé à rouvrir (tab.reopenClosed).
  id: TabId
  // Titre et adresse de la page affichée au moment de la fermeture.
  title: string
  url: string
  favicon: string | null
}

// État complet des onglets d'une fenêtre, renvoyé à chaque changement.
export interface TabsState {
  // Onglets dans l'ordre d'affichage : les épinglés d'abord, puis les autres.
  tabs: TabState[]
  // Onglet affiché, null quand aucun onglet n'est ouvert, ou quand Plume Mail
  // est affiché à la place des onglets.
  activeTabId: TabId | null
  // Onglets fermés qu'on peut rouvrir, du plus récemment fermé au plus ancien.
  closedTabs: ClosedTabState[]
  // Derniers onglets archivés de l'espace (« Nettoyer les onglets »,
  // archivage automatique), du plus ancien au plus récent : la barre les
  // fait s'envoler au lieu de les fermer (PLU-83).
  archivedTabIds: TabId[]
  // Vues partagées : chacune affiche deux onglets côte à côte, celui de gauche
  // puis celui de droite. Un onglet fait partie d'une seule vue partagée au plus.
  splits: SplitState[]
  // Espace dont ce sont les onglets (src/shared/spaces.ts) ; null dans une
  // fenêtre privée, qui n'a pas d'espaces.
  spaceId: SpaceId | null
  // Application affichée dans la zone des pages à la place des onglets : Plume
  // Mail (PLU-82, son icône de la barre est à l'état « sélectionné ») ou Notes
  // (PLU-131). null quand ce sont les onglets.
  shownApp: AppId | null
  // Onglets en son de la fenêtre, tous espaces et profils compris, du plus
  // récent au plus ancien : le mini-lecteur de la barre (PLU-90,
  // src/shared/media.ts) affiche le premier. Vide quand rien n'a joué.
  media: MediaTrack[]
  // Onglets inactifs tout juste rangés automatiquement (PLU-93) : la barre
  // l'annonce quelques secondes, avec « Annuler » ; null le reste du temps.
  tidyNotice: TidyNotice | null
  // Onglet tout juste envoyé vers un autre espace (PLU-106) : la barre
  // l'annonce quelques secondes, avec « Y aller » ; null le reste du temps.
  sentNotice: SentNotice | null
  // Site dont le cache vient d'être vidé (PLU-115), « exemple.fr » : la barre
  // l'annonce quelques secondes ; null le reste du temps.
  cacheNotice: string | null
  // Note rapide tout juste arrivée dans le bouton Apps (PLU-133), qui rebondit :
  // la barre l'annonce quelques secondes, avec « Ouvrir » ; null le reste du temps.
  keptNotice: KeptNotice | null
  // La fenêtre a un autre onglet (tous espaces compris) : l'un d'eux peut
  // partir dans une nouvelle fenêtre (PLU-137). Jamais en navigation privée.
  canTearOff: boolean
  // Une autre fenêtre normale est ouverte, où déplacer un onglet.
  hasOtherWindow: boolean
}

// Note rapide gardée : la note à ouvrir (commande notes.show).
export interface KeptNotice {
  id: number
  noteId: NoteId
}

// Onglets rangés d'un coup par la mise en veille (PLU-93) : leur nombre, et
// l'identifiant à passer à la commande archive.undoTidy pour les remettre.
export interface TidyNotice {
  id: number
  count: number
}

// Onglet envoyé vers un autre espace (PLU-106) : l'espace où il est parti
// et son nom, l'onglet à afficher avec « Y aller » (commande tab.reveal).
export interface SentNotice {
  id: number
  tabId: TabId
  spaceId: SpaceId
  spaceName: string
}

// Deux onglets affichés côte à côte (vue partagée), de gauche à droite. Ils
// s'affichent ensemble dès que l'un d'eux devient l'onglet actif.
export type SplitState = [TabId, TabId]

// État des onglets, exposé au renderer par le preload. Pour les modifier,
// l'interface passe par les commandes (tab.new, tab.close…).
// L'état de la page (adresse, historique, chargement) fait partie de celui des onglets.
export interface TabsApi {
  getState: () => Promise<TabsState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: TabsState) => void) => () => void
  // Menu natif d'une piste du mini-lecteur (commande media.menu), ouvert ou
  // refermé : la barre n'en voit rien elle-même (PLU-112).
  onMediaMenu: (listener: (menu: MediaMenuState) => void) => () => void
}

export interface MediaMenuState {
  isOpen: boolean
  // Position de la souris, en coordonnées de la barre : au retour d'un menu
  // natif, la barre ne sait pas si la souris l'a quittée entre-temps.
  cursor: { x: number; y: number }
}

// Contenu de la palette à son ouverture : « search » (Ctrl+K) part d'un champ
// vide, « address » (Ctrl+L) de l'adresse de la page, sélectionnée ;
// « newTab » (Ctrl+T) ouvre l'adresse saisie dans un nouvel onglet. Une liste
// de choix (PaletteMenu) n'affiche que ses commandes. « bookmarkTitle » et
// « bookmarkUrl » partent du nom ou de l'adresse d'un favori (ou du nom d'un
// dossier), à modifier ; « bookmarkFolders » propose les dossiers de favoris à
// ouvrir en entier, « bookmarkPinFolders » ceux du panneau Favoris à ajouter
// à la grille ; « gridSites » montre l'aperçu de « Ranger la grille par site ». « splitWith » n'affiche que les onglets
// qu'on peut afficher à côté de l'onglet actif (vue partagée). « archivedTabs »
// n'affiche que les onglets archivés. « spaces » n'affiche que les espaces
// du profil affiché ; « spaceNew » attend le nom d'un nouvel espace ;
// « spaceName » part du nom de l'espace affiché, à modifier ; « spaceMove »
// propose les profils vers lesquels déplacer l'espace affiché, « tabSpace »
// les espaces vers lesquels envoyer un onglet (PLU-106). De même,
// « profiles », « profileNew » et « profileName » pour les profils.
// « importSources »
// propose les profils des autres navigateurs du PC et ce qu'on peut en importer ;
// « tidySources » ceux dont des favoris sont dans la grille, pour les ranger.
// « sitePasswords » propose les comptes enregistrés du site affiché.
// « extensionInstall » attend l'adresse d'une extension du Chrome Web Store.
// « mailAccounts » propose les comptes de Plume Mail à retirer.
export type PaletteMode =
  | 'search'
  | 'address'
  | 'newTab'
  | 'bookmarkTitle'
  | 'bookmarkUrl'
  | 'bookmarkFolders'
  | 'bookmarkPinFolders'
  | 'gridSites'
  | 'splitWith'
  | 'archivedTabs'
  | 'spaces'
  | 'spaceNew'
  | 'spaceName'
  | 'spaceMove'
  | 'tabSpace'
  | 'profiles'
  | 'profileNew'
  | 'profileName'
  | 'importSources'
  | 'tidySources'
  | 'sitePasswords'
  | 'extensionInstall'
  | 'mailAccounts'
  | PaletteMenu

// Demande du main à la palette. Chaque ouverture porte un numéro, que la palette
// rappelle en se fermant : le main ignore ainsi une fermeture qui arriverait
// après une nouvelle ouverture. bookmarkId : le favori à modifier
// (bookmarkTitle, bookmarkUrl), null pour les autres contenus. address :
// emplacement de l'adresse dans la fenêtre, d'où la palette descend (PLU-84) ;
// null si la barre est masquée : elle apparaît alors au centre.
export type PaletteRequest =
  | {
      type: 'open'
      openId: number
      mode: PaletteMode
      bookmarkId: BookmarkId | null
      address: Bounds | null
    }
  | { type: 'close' }

// Palette de commandes, exposée par le preload. Elle s'affiche dans sa propre
// vue, au-dessus des pages : le main l'ouvre, elle lui dit quand elle se ferme.
export interface PaletteApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: PaletteRequest) => void) => () => void
  // La palette se ferme : le main rend aussitôt le clavier à la page, et
  // la laisse affichée le temps de sa sortie.
  close: (openId: number) => void
  // Sa sortie est finie et son contenu effacé : le main masque sa vue.
  hidden: (openId: number) => void
}

// État de la barre (onglets, navigation, adresse) d'une fenêtre.
export interface BarState {
  position: TabPosition
  // Largeur de la barre latérale (à gauche ou à droite), en pixels.
  width: number
  // Vrai : la barre est affichée à côté de la page. Faux : elle est masquée
  // (Ctrl+S) et ne ressort qu'au survol du bord, par-dessus la page.
  isDocked: boolean
  // Barre masquée, ressortie par-dessus la page.
  isPeeking: boolean
}

// État du cadre de la fenêtre : la barre, les profils et les espaces, et la
// couleur de l'espace affiché.
export interface FrameState {
  bar: BarState
  // Profils dans l'ordre de la barre ; aucun dans une fenêtre privée.
  profiles: ProfileState[]
  // Profil affiché (celui de l'espace affiché), null dans une fenêtre privée.
  activeProfileId: ProfileId | null
  // Espaces de tous les profils, dans l'ordre de la barre (ceux du premier
  // profil, puis du deuxième…), chacun avec son profil ; aucun dans une
  // fenêtre privée.
  spaces: SpaceState[]
  // Espace affiché, null dans une fenêtre privée.
  activeSpaceId: SpaceId | null
  // Couleur du cadre. Pendant l'aperçu d'une couleur (PLU-108), c'est elle, et
  // l'espace ou le profil visé la porte aussi dans les listes ci-dessus.
  spaceColor: TintColor
  // Couleurs enregistrées de l'espace et du profil affichés, hors aperçu : la
  // palette marque ainsi le choix actuel.
  savedColors: { space: TintColor; profile: TintColor }
  // Fenêtre privée : le cadre prend sa propre teinte (PRIVATE_FRAME_COLOR) et
  // l'adresse affiche l'icône de la navigation privée.
  isPrivate: boolean
  // Fond Mica sous Windows 11 (src/main/window-material.ts) : le cadre pose
  // la teinte de l'espace en semi-transparence, par-dessus la matière.
  hasMica: boolean
  // Plein écran, barre masquée (PLU-126) : les pages touchent les bords de
  // l'écran, sans marge ni coins arrondis.
  isEdgeToEdge: boolean
  // Une page de Plume (paramètres, historique, favoris, téléchargements) est
  // ouverte à la place des pages (PLU-128) : un clic dans la barre la ferme.
  isPageCovered: boolean
  // La bulle du bouton Apps est ouverte (PLU-132).
  isAppsOpen: boolean
  // Numéro de l'état, augmenté à chaque changement (voir FrameApi.applied).
  revision: number
}

// Cadre de la fenêtre, exposé par le preload. Pour le modifier, l'interface
// passe par les commandes (bar.toggle, bar.position…).
export interface FrameApi {
  getState: () => Promise<FrameState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: FrameState) => void) => () => void
  // La barre prévient le main qu'elle a appliqué un état (sa disposition est
  // prête) : il attend ce signal avant de la faire apparaître, au démarrage et
  // après un changement de position.
  applied: (revision: number) => void
  // Emplacement des pages web, envoyé à l'interface de la fenêtre pour
  // qu'elle dessine leur carte dessous (y compris pendant les animations).
  onPageLayout: (listener: (layout: PageLayout) => void) => () => void
  // La barre donne l'emplacement de son bouton Apps (en coordonnées de la
  // barre), ou de l'endroit où il serait s'il est masqué : la bulle et les
  // applications en sortent et y rentrent (PLU-82, PLU-132).
  setAppsButton: (bounds: Bounds) => void
  // La barre donne l'emplacement de l'adresse (en coordonnées de la barre),
  // d'où descend la palette (PLU-84).
  setAddress: (bounds: Bounds) => void
  // La barre donne l'emplacement du bouton qu'on vient de cliquer, juste
  // avant la commande qu'il lance : le panneau qu'il ouvre en sort (PLU-84).
  setTrigger: (bounds: Bounds) => void
  // On a cliqué dans la barre pour aller ailleurs : la page de Plume ouverte
  // se ferme (PLU-128). Avant la commande du bouton cliqué, s'il en a une.
  uncover: () => void
}

// Réglages, exposés par le preload. Pour les modifier, l'interface passe par
// les commandes (search.engineGoogle, theme.dark…).
export interface SettingsApi {
  getState: () => Promise<Settings>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: Settings) => void) => () => void
}

// Demande du main à un panneau (paramètres, historique, téléchargements,
// bloqueur de publicités), numérotée comme celles de la palette (voir
// PaletteRequest). site : origine dont la page des paramètres montre les
// autorisations (commande « Autorisations de ce site »), ou site dont le
// panneau du bloqueur montre le niveau, null sinon. section : section des
// paramètres à montrer (commande « Mots de passe »), null sinon. page :
// emplacement de la page dans la fenêtre, auquel le panneau du bloqueur
// s'accroche.
export type PanelRequest =
  | {
      type: 'open'
      openId: number
      site: string | null
      section: SettingsSection | null
      page: Bounds
      // Dossier de la grille à montrer sous sa tuile (panneau du dossier,
      // barre horizontale), et la place de la tuile dans la fenêtre.
      folder: FolderPanelRequest | null
      // Couleur à choisir sur le cercle de couleurs (PLU-118), null pour les
      // autres panneaux.
      wheel: ColorWheelRequest | null
      // Point d'où sort le panneau, et où il retourne (PLU-84) : le bouton
      // qui l'a ouvert, la tuile du dossier, ou, au clavier, le bord de la
      // barre. En coordonnées de la vue du panneau : hors d'elle pour un
      // bouton de la barre, si elle n'occupe que la carte de la page.
      origin: Point
    }
  | { type: 'close' }

export interface FolderPanelRequest {
  id: BookmarkId
  anchor: Bounds
}

// Cercle de couleurs (PLU-118) : l'espace ou le profil à colorer, sa couleur
// enregistrée, celle de l'espace affiché (le cadre de l'aperçu quand on colore
// un profil) et les dernières couleurs personnalisées, la plus récente d'abord.
export interface ColorWheelRequest {
  target: 'space' | 'profile'
  // Identifiant de l'espace ou du profil, selon target.
  id: number
  name: string
  color: TintColor
  frame: TintColor
  recent: CustomColor[]
}

// Section des paramètres qu'une commande peut ouvrir directement.
export type SettingsSection =
  'general' | 'profiles' | 'passwords' | 'privacy' | 'extensions' | 'mail' | 'shortcuts' | 'about'

// Panneau de l'interface (paramètres, historique, téléchargements), exposé par
// le preload. Comme la palette, chaque panneau s'affiche dans sa propre vue,
// au-dessus des pages : le main l'ouvre, il lui dit quand il se ferme.
export interface PanelApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: PanelRequest) => void) => () => void
  // Le panneau est fermé : le main le masque et rend le clavier à la page web.
  close: (openId: number) => void
}

// Historique de navigation, exposé par le preload. Pour le modifier
// (supprimer une page, effacer une période), l'interface passe par les
// commandes (history.deleteEntry, history.clearHour…).
export interface HistoryApi {
  // Pages dont l'adresse ou le titre contient le texte, les plus fréquentes
  // et les plus récentes d'abord : les suggestions de la palette.
  search: (text: string) => Promise<HistoryEntry[]>
  // Portion de la liste de la page historique, de la plus récente à la plus ancienne.
  list: (query: HistoryListQuery) => Promise<HistoryList>
}

// Onglets archivés, exposés par le preload, du plus récemment archivé au plus
// ancien. Pour en rouvrir un, l'interface passe par la commande archive.open.
export interface ArchiveApi {
  getState: () => Promise<ArchivedTab[]>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: ArchivedTab[]) => void) => () => void
}

// Favoris, exposés par le preload : la grille et les dossiers. Pour les
// modifier, l'interface passe par les commandes (bookmark.toggle, bookmark.move…).
export interface BookmarksApi {
  getState: () => Promise<BookmarksState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: BookmarksState) => void) => () => void
}

// Téléchargements, exposés par le preload, du plus récent au plus ancien.
// Pour agir dessus (ouvrir, mettre en pause, annuler…), l'interface passe par
// les commandes (download.open, download.pause…).
export interface DownloadsApi {
  getState: () => Promise<Download[]>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: Download[]) => void) => () => void
}

// Résultat de la recherche dans la page : « active sur total » (« 3 sur 12 »).
// active vaut 0 quand aucun résultat n'est trouvé.
export interface FindResult {
  active: number
  total: number
}

// Demande du main à la barre de recherche dans la page. Comme pour la
// palette, chaque ouverture porte un numéro, que la barre rappelle une fois
// effacée (FindApi.hidden). La barre est propre à chaque onglet : le main
// l'ouvre aussi, sans animation, sur l'onglet affiché qui en avait une, avec
// son texte et son résultat. result : null tant qu'aucune recherche n'a abouti.
export type FindRequest =
  | {
      type: 'open'
      openId: number
      text: string
      result: FindResult | null
      animate: boolean
    }
  | { type: 'result'; result: FindResult | null }
  // Ctrl+F alors que la barre est déjà ouverte : le texte est sélectionné.
  | { type: 'focus' }
  // animate : faux quand la barre disparaît avec son onglet (changement d'onglet).
  | { type: 'close'; animate: boolean }

// Barre de recherche dans la page, exposée par le preload. Elle s'affiche dans
// sa propre vue, au-dessus de la page ; pour chercher, passer au résultat
// suivant ou la fermer, elle passe par les commandes (find.query, find.next…).
export interface FindApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: FindRequest) => void) => () => void
  // La barre est effacée : le main peut masquer sa vue.
  hidden: (openId: number) => void
}

// Demande du main à la bulle du zoom (PLU-116) : apparaître, ou suivre le
// nouveau zoom (en pourcentage) si elle est déjà là ; ou s'effacer aussitôt,
// quand la page affichée n'est plus celle qu'on zoomait. openId change à
// chaque demande : le main ignore l'effacement d'un affichage plus ancien.
export type ZoomBubbleRequest = { type: 'show'; openId: number; zoom: number } | { type: 'hide' }

// Bulle du zoom, exposée par le preload. Elle s'affiche dans sa propre vue,
// au-dessus de la page ; ses boutons passent par les commandes (zoom.in…).
export interface ZoomBubbleApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: ZoomBubbleRequest) => void) => () => void
  // La bulle est effacée : le main peut masquer sa vue.
  hidden: (openId: number) => void
}

// Demande du main à la bulle du bouton Apps (PLU-132) : s'ouvrir depuis
// `origin` (le milieu du bouton, en coordonnées de sa vue), suivre le bouton
// qui a bougé, ou se fermer. isAbove : la barre est en bas, la bulle au-dessus
// du bouton. isKeyboard : ouverte sans la souris, une application est choisie
// d'avance. openId : comme pour la bulle du zoom.
export type AppsBubbleRequest =
  | { type: 'show'; openId: number; origin: Point; isAbove: boolean; isKeyboard: boolean }
  | { type: 'move'; origin: Point }
  | { type: 'hide' }

// Bulle du bouton Apps, exposée par le preload. Elle s'affiche dans sa propre
// vue, au-dessus de la barre et de la page ; c'est le main qui décide quand
// elle se ferme. Elle ouvre les applications par leurs commandes (mail.open…).
export interface AppsBubbleApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: AppsBubbleRequest) => void) => () => void
  // Un clic va afficher une application, la bulle restant ouverte : le
  // clavier peut aller à l'application.
  release: () => void
  // Geste de la souris à côté de la bulle, sur son ombre : le main le rend à
  // ce qu'il y a dessous.
  mouse: (mouse: PassedMouse) => void
  // La bulle est effacée : le main peut masquer sa vue.
  hidden: (openId: number) => void
}

// Note rapide (PLU-133), exposée par le preload. La même page sert dans la vue
// d'une fenêtre de Plume et dans la petite fenêtre posée par-dessus les autres
// logiciels. Le main l'ouvre et la ferme ; elle donne son texte et sa place.
export interface QuickNoteApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: QuickNoteRequest) => void) => () => void
  // Prête : le main peut lui parler.
  ready: () => void
  // Ce qui est écrit, à chaque frappe.
  draft: (text: QuickNoteText) => void
  // Échap, la croix ou « Fermer » : le main répond par une demande « close ».
  close: () => void
  // Réponse à « close » : le texte à garder, avant le pli.
  closing: (text: QuickNoteText) => void
  // Place de la carte dans la fenêtre (ou l'écran), à chaque image d'un
  // mouvement ; rest : là où elle se posera.
  move: (at: QuickNoteBox, rest: Point) => void
  // Tenue par son ciel (PLU-134) : où est la souris dans la fenêtre. Le main
  // montre la place à côté de la page, et répond « near ».
  drag: (pointer: Point) => void
  // Lâchée là ; null : geste interrompu.
  drop: (pointer: Point | null) => void
  // Arrivée à sa place à côté de la page.
  docked: (openId: number) => void
  // Quitter le côté de la page. pointer : la souris qui la tire, dans sa vue ;
  // null pour « Détacher ».
  undock: (pointer: Point | null) => void
  // La note pliée arrive dans le bouton Apps.
  landed: (openId: number) => void
  // Tout est effacé : le main peut masquer sa vue.
  hidden: (openId: number) => void
  // Geste de la souris à côté de la carte, sur son ombre.
  mouse: (mouse: PassedMouse) => void
  // Par-dessus un autre logiciel : la souris est à côté de la carte, elle est
  // pour lui (vrai), ou sur la carte (faux).
  mouseThrough: (isThrough: boolean) => void
  openLink: (url: string) => void
  spelling: SpellingApi
}

// Coin de papier en bas à droite de la page (PLU-133) : le main le fait se
// lever (vrai) ou se reposer (faux).
export interface QuickCornerApi {
  onRequest: (listener: (isRaised: boolean) => void) => () => void
  // Il est reposé : le main peut retirer sa vue.
  hidden: () => void
}

// Raccourci de la note rapide dans tout l'ordinateur (PLU-133), section
// « Général » des paramètres. Pour le changer, l'interface passe par la
// commande notes.setQuickShortcut.
export interface QuickShortcutApi {
  getState: () => Promise<QuickShortcutState>
  onStateChange: (listener: (state: QuickShortcutState) => void) => () => void
  // On va appuyer sur un nouveau raccourci (vrai) : ceux de Plume se taisent.
  record: (isRecording: boolean) => void
}

// Autorisations mémorisées des sites, exposées par le preload (section
// « Autorisations » des paramètres), triées par site. Pour les modifier,
// l'interface passe par les commandes (permissions.set, permissions.forgetSite).
export interface PermissionsApi {
  getState: () => Promise<SitePermissions[]>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: SitePermissions[]) => void) => () => void
}

// État du bloqueur de publicités (listes cochées, sites au niveau
// particulier, mise à jour des listes), exposé par le preload. Pour le
// modifier, l'interface passe par les commandes (adblock.setSite, adblock.setList…).
export interface AdblockApi {
  getState: () => Promise<AdblockState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: AdblockState) => void) => () => void
}

// Extensions du profil de l'espace affiché (section « Extensions » des
// paramètres, bouton et menu des extensions de la barre), exposées par le
// preload. Pour les modifier, l'interface passe par les commandes
// (extensions.setEnabled, extensions.remove…).
export interface ExtensionsApi {
  getState: () => Promise<ExtensionsState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: ExtensionsState) => void) => () => void
}

// Versions de Plume, d'Electron et de Chromium (section « À propos » des
// paramètres), exposées par le preload. getState lance aussi, au plus une fois
// par heure, la comparaison aux versions publiées d'Electron : son résultat
// arrive ensuite par onStateChange.
export interface AboutApi {
  getState: () => Promise<AboutState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: AboutState) => void) => () => void
}

// Plume est-il le navigateur par défaut ? (section « Général » des
// paramètres), exposé par le preload. getState relit l'état ; le main le
// relit aussi quand une fenêtre de Plume revient au premier plan. Pour le
// changer, l'interface passe par la commande defaultBrowser.set.
export interface DefaultBrowserApi {
  getState: () => Promise<DefaultBrowserState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: DefaultBrowserState) => void) => () => void
}

// Mise à jour de Plume (indicateur de la barre, section « À propos » des
// paramètres), exposée par le preload. Pour vérifier ou installer,
// l'interface passe par les commandes (update.check, update.install).
export interface UpdatesApi {
  getState: () => Promise<UpdateState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: UpdateState) => void) => () => void
  // Plume vient de se lancer dans une nouvelle version (PLU-124) : une seule
  // fois par version, fenêtre affichée. version : celle installée.
  onMolt: (listener: (version: string) => void) => () => void
}

// Demande du main à la vue des demandes d'autorisation, numérotée comme
// celles de la barre de recherche (voir FindRequest). La demande affichée est
// celle de l'onglet actif : le main l'ouvre aussi, sans animation, en revenant
// sur un onglet qui en attend une. La même vue affiche, une fois les demandes
// d'autorisation traitées, l'invite « Enregistrer le mot de passe ? »
// (openPassword).
export type PermissionPromptRequest =
  | { type: 'open'; openId: number; prompt: PermissionPromptState; animate: boolean }
  | { type: 'openPassword'; openId: number; prompt: PasswordPromptState; animate: boolean }
  // animate : faux quand la demande disparaît avec son onglet (changement d'onglet).
  | { type: 'close'; animate: boolean }

// Demande d'autorisation, exposée par le preload. Elle s'affiche dans sa propre
// vue, au-dessus de la page ; pour répondre, elle passe par la commande
// permissions.answer (passwords.answer pour l'invite d'un mot de passe).
export interface PermissionPromptApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: PermissionPromptRequest) => void) => () => void
  // La demande est effacée : le main peut masquer sa vue.
  hidden: (openId: number) => void
}

// Demande du main au voile de l'aperçu d'un lien, numérotée comme celles de
// la barre de recherche (voir FindRequest). card : emplacement de la carte de
// l'aperçu dans le voile ; domain : site du lien, affiché le temps que la page
// se charge. Le main envoie le nouvel emplacement de la carte quand la zone
// des pages change (barre animée, fenêtre redimensionnée). origin : point du
// clic sur le lien, en coordonnées du voile, d'où sort la carte et où elle
// retourne (PLU-84) ; null (lien suivi au clavier) : elle apparaît au centre.
// - close : la carte (image : capture de la page, null si elle n'a pas pu
//   être prise) retourne au lien ; le voile répond covered une fois la
//   capture posée sur la carte, et le main retire la page ;
// - expand : « Ouvrir dans un onglet », la carte s'étend jusqu'à couvrir la
//   zone des pages, où le main pose alors l'onglet (covered).
export type PreviewRequest =
  | { type: 'open'; openId: number; domain: string; card: Bounds; origin: Point | null }
  | { type: 'layout'; card: Bounds }
  | { type: 'close'; image: Uint8Array | null; origin: Point | null }
  | { type: 'expand'; image: Uint8Array }

// Voile de l'aperçu d'un lien, exposé par le preload. Il s'affiche dans sa
// propre vue, sur la zone des pages ; la page de l'aperçu est une autre vue,
// posée par le main sur la carte une fois celle-ci apparue. Pour fermer
// l'aperçu ou le garder en onglet, le voile passe par les commandes
// (preview.close, preview.openInTab).
export interface PreviewApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: PreviewRequest) => void) => () => void
  // La carte a fini d'apparaître : le main peut y poser la page.
  revealed: (openId: number) => void
  // Fermeture ou ouverture dans un onglet : la capture de la page est posée
  // sur la carte, le main peut retirer la page (fermeture) ; ou la carte
  // couvre la zone des pages, il peut y poser l'onglet (ouverture).
  covered: (openId: number) => void
  // Le voile est effacé : le main peut masquer sa vue.
  hidden: (openId: number) => void
}

// Demande du main au voile des pages qui changent de place (vue partagée
// formée, inversée ou quittée, PLU-84, src/main/page-motion.ts), numérotée :
// le voile rappelle le numéro de l'animation dont il parle.
// - start : les captures (images, JPEG, dans l'ordre des cartes ; null pour
//   une page qui n'a pas pu être capturée) sont posées à l'ancienne place des
//   pages ; le voile répond covered une fois dessinées ;
// - play : les vraies pages sont posées à leur nouvelle place, cachées ; les
//   cartes y vont, puis le voile répond done ;
// - clear : les vraies pages sont réaffichées sous les cartes, qui
//   s'effacent ; le voile répond hidden ;
// - cancel : tout s'efface d'un coup (une autre action a remplacé l'animation).
export type PageMotionRequest =
  | {
      type: 'start'
      id: number
      cards: PageMotionCard[]
      images: (Uint8Array | null)[]
    }
  | { type: 'play'; id: number }
  | { type: 'clear'; id: number }
  | { type: 'cancel'; id: number }

// Voile des pages qui changent de place, exposé par le preload. Il ne fait
// que dessiner les cartes ; les pages sont posées par le main.
export interface PageMotionApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: PageMotionRequest) => void) => () => void
  covered: (id: number) => void
  done: (id: number) => void
  hidden: (id: number) => void
}

// Demande du main au voile du panneau des applications (PLU-82, PLU-131,
// src/main/app-panel.ts), numérotée : le voile rappelle le numéro de
// l'animation dont il parle.
// - open : la carte de l'application (app) sort de son départ (icon, en
//   coordonnées du voile, posé sur la zone des pages) et grandit jusqu'à
//   couvrir le voile. isFresh : elle part toujours du départ ; sinon, une
//   carte déjà là (fermeture en cours) y repart depuis où elle en est.
//   image : capture JPEG de la page à montrer sur la carte ; null pour garder
//   celle de la même application, ou montrer son fond et son titre s'il n'y en
//   a pas encore (première ouverture).
// - reveal : la page de l'application est posée sous la carte, qui s'efface.
// - close : la carte (image, capture de la page) part de tout le voile et
//   rentre à son départ ; ou, si elle est en train de sortir, y retourne
//   depuis où elle en est (image null).
// - cancel : tout s'efface d'un coup (application posée ou retirée sans animation).
// Avec « Réduire les animations » (Windows), le voile n'anime que l'opacité.
export type AppPanelRequest =
  | {
      type: 'open'
      id: number
      app: AppId
      icon: Bounds
      image: Uint8Array | null
      isFresh: boolean
    }
  | { type: 'reveal'; id: number }
  | { type: 'close'; id: number; app: AppId; icon: Bounds; image: Uint8Array | null }
  | { type: 'cancel'; id: number }

// Voile du panneau des applications, exposé par le preload. Il ne fait que
// dessiner la carte ; les vues sont posées et retirées par le main.
export interface AppPanelApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: AppPanelRequest) => void) => () => void
  // La carte couvre tout le voile (fin d'ouverture, début de fermeture) :
  // le main peut poser ou retirer la vue de l'application dessous.
  covered: (id: number) => void
  // La carte s'est effacée (ou est rentrée à son départ) : le main masque le voile.
  hidden: (id: number) => void
}

// Zone de la page affichée où lâcher un onglet glissé depuis la barre : la
// vue partagée se forme avec l'onglet visé (target), l'onglet glissé du côté
// `side` (0 : à gauche, 1 : à droite) ; en vue partagée, il remplace l'onglet
// visé. bounds : emplacement de la zone, en coordonnées de la barre (comme
// clientX et clientY d'un événement de la souris dans la barre).
export interface PageDropZone {
  bounds: Bounds
  target: TabId
  side: 0 | 1
}

// Souris au-dessus d'une zone (son rang dans la liste renvoyée par
// PageDropApi.zones), en coordonnées de la barre.
export interface PageDropHover {
  zone: number
  x: number
  y: number
}

// Demande du main au voile de dépôt, posé sur la zone des pages, numérotée
// comme celles de la barre de recherche (voir FindRequest). indicator : place
// que prendra l'onglet glissé ; pointer : position de la souris, où suit la
// copie de l'onglet (titre et icône) ; tous deux en coordonnées du voile.
export type PageDropRequest =
  | {
      type: 'show'
      showId: number
      indicator: Bounds
      pointer: { x: number; y: number }
      // null : c'est la note rapide (PLU-134), qui se dessine elle-même.
      tab: { title: string; favicon: string | null } | null
    }
  | { type: 'hide' }

// Glisser un onglet de la barre sur la page affichée, exposé par le preload.
// La barre demande les zones au début du glissement, puis signale celle que
// survole la souris ; le voile de dépôt montre la place que prendra l'onglet.
// Le dépôt passe par la commande split.merge.
export interface PageDropApi {
  // Zones où lâcher cet onglet (aucune si le dépôt serait sans effet). Seule
  // la barre les obtient.
  zones: (id: TabId) => Promise<PageDropZone[]>
  // Zone survolée, null quand la souris n'en survole plus aucune.
  hover: (hover: PageDropHover | null) => void
  // Pour le voile : renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: PageDropRequest) => void) => () => void
  // Le voile est effacé : le main peut masquer sa vue.
  hidden: (showId: number) => void
}

// Glisser un onglet hors de sa fenêtre (PLU-137), exposé par le preload. La
// barre ne sait pas où est la souris une fois dehors : le main la suit, et dit
// seulement si l'onglet est sorti. Seule la barre est écoutée.
export interface TabTearApi {
  // Un onglet (withSplit : le cadre d'une vue partagée, ses deux onglets)
  // commence à être glissé.
  begin: (id: TabId, withSplit: boolean) => void
  // Il sort de la fenêtre, ou y revient ; renvoie de quoi annuler l'abonnement.
  onOutside: (listener: (isOutside: boolean) => void) => () => void
  // Lâché dehors : le main ouvre une fenêtre, ou le passe dans celle qu'il survole.
  drop: () => void
  // Glissement terminé, ou abandonné.
  end: () => void
}

// Ce que montre la vignette : l'onglet glissé, ou les deux d'une vue partagée.
export interface TabGhostTab {
  title: string
  favicon: string | null
}

// Demande du main à la vignette ; showId : numéro de l'affichage, qu'elle
// rappelle une fois effacée.
export type TabGhostRequest =
  { type: 'show'; showId: number; tabs: TabGhostTab[] } | { type: 'hide'; showId: number }

// Vignette d'un onglet glissé hors de Plume, exposée par le preload.
export interface TabGhostApi {
  onRequest: (listener: (request: TabGhostRequest) => void) => () => void
  hidden: (showId: number) => void
}

// Demande du main à la page d'erreur posée sur une page (PLU-74) : afficher
// l'erreur de la page à sa place, ou le bandeau d'une page qui ne répond
// plus, posé en haut de la page.
export type ErrorPageRequest = { type: 'error'; view: PageErrorView } | { type: 'unresponsive' }

// Page d'erreur, exposée par le preload. Elle ne fait qu'afficher : ses
// boutons passent par les commandes (navigation.reload, page.searchAddress…).
export interface ErrorPageApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: ErrorPageRequest) => void) => () => void
}

// Import depuis un autre navigateur, exposé par le preload. Pour importer un
// profil, l'interface passe par la commande import.run.
export interface BrowserImportApi {
  // Profils de Chrome, Edge, Brave et Arc trouvés sur le PC, avec ce qu'ils
  // ont à importer.
  getSources: () => Promise<ImportSource[]>
}

// Mots de passe du profil de l'espace affiché, exposés par le preload (section
// « Mots de passe » des paramètres, palette, icône clé de l'adresse), sans
// les mots de passe eux-mêmes. Pour les modifier, l'interface passe par les
// commandes (passwords.update, passwords.delete…).
export interface PasswordsApi {
  getState: () => Promise<PasswordsState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: PasswordsState) => void) => () => void
  // Mot de passe en clair d'un compte, pour l'afficher : seule la page des
  // paramètres l'obtient (le main refuse toute autre interface). null s'il
  // n'est pas disponible, ou si l'utilisateur ne s'est pas identifié (Windows
  // Hello, Touch ID ; PLU-120).
  reveal: (id: PasswordId) => Promise<string | null>
  // Le mot de passe d'un compte vient d'arriver dans le presse-papiers
  // (commande passwords.copy) : rien n'est envoyé après un refus.
  onCopied: (listener: (id: PasswordId) => void) => () => void
  // Session verrouillée ou ordinateur en veille : masquer les mots de passe affichés.
  onHide: (listener: () => void) => () => void
  // Vérification de l'identité de cet ordinateur (section « Mots de passe »).
  getVerification: () => Promise<VerificationState>
}

// Demande du main à la liste des comptes posée sous un champ de connexion,
// numérotée comme celles de la barre de recherche (voir FindRequest). focus :
// la liste a le clavier (↓ dans le champ), elle choisit son premier compte.
export type AutofillRequest =
  { type: 'open'; openId: number; autofill: AutofillState; focus: boolean } | { type: 'close' }

// Liste des comptes sous un champ de connexion, exposée par le preload. Pour
// remplir le formulaire, elle passe par la commande passwords.autofill.
export interface AutofillApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: AutofillRequest) => void) => () => void
  // Échap dans la liste : le main la ferme et rend le clavier à la page.
  dismiss: (openId: number) => void
  // La liste est effacée : le main peut masquer sa vue.
  hidden: (openId: number) => void
}

// Comptes de Plume Mail (section « Mail » des paramètres, palette), exposés
// par le preload, sans jeton ni identifiant du client. Pour les modifier,
// l'interface passe par les commandes (mail.addAccount, mail.setClient…).
export interface MailAccountsApi {
  getState: () => Promise<MailAccountsState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: MailAccountsState) => void) => () => void
  // Place des mails gardés sur le PC, tous comptes réunis (PLU-141).
  getCacheSize: () => Promise<MailCacheSize>
  // Nouveau mail (PLU-68) : le cadre de la fenêtre joue le son.
  onNewMailSound: (listener: () => void) => () => void
  // Pastille du bouton Apps (PLU-69) : conversations non lues de la boîte de
  // réception, tous comptes réunis ; null tant que le main ne l'a pas lu.
  getUnread: () => Promise<number | null>
  onUnreadChange: (listener: (count: number) => void) => () => void
}

// Demande du main au ciel de l'accueil du matin (PLU-123, src/main/day-opening.ts) :
// - start : la scène se joue ; isLate : la fenêtre est déjà affichée, le ciel
//   arrive en fondu ;
// - finish : elle se termine aussitôt (une touche, un raccourci).
export type DayOpeningRequest = { type: 'start'; isLate: boolean } | { type: 'finish' }

// Accueil du matin, exposé par le preload.
export interface DayOpeningApi {
  // Pour la scène, seule écoutée par le main : ce qu'elle montre, puis où elle
  // en est (dessinée ; commence à s'effacer, vite si on l'a terminée d'un clic
  // ou d'une touche ; effacée, sa vue peut être détruite).
  getScene: () => Promise<DayOpeningScene>
  ready: () => void
  leaving: (isQuick: boolean) => void
  done: () => void
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: DayOpeningRequest) => void) => () => void
  // Pour la barre et le cadre : le ciel s'efface. withCascade : les onglets
  // arrivent en cascade (accueil joué jusqu'au bout).
  onReveal: (listener: (withCascade: boolean) => void) => () => void
}

// API complète disponible dans le renderer sous `window.plume`.
// Tâches du jour qui restent (PLU-135), sur le symbole de Tâches dans la bulle
// du bouton Apps.
export interface TasksLeftApi {
  get: () => Promise<number>
  // Renvoie une fonction qui annule l'abonnement.
  onChange: (listener: (left: number) => void) => () => void
}

export interface PlumeApi {
  windowControls: WindowControlsApi
  haptics: HapticsApi
  trackpad: TrackpadApi
  commands: CommandsApi
  tabs: TabsApi
  palette: PaletteApi
  frame: FrameApi
  settings: SettingsApi
  panel: PanelApi
  history: HistoryApi
  archive: ArchiveApi
  bookmarks: BookmarksApi
  downloads: DownloadsApi
  find: FindApi
  zoomBubble: ZoomBubbleApi
  appsBubble: AppsBubbleApi
  quickNote: QuickNoteApi
  quickCorner: QuickCornerApi
  quickShortcut: QuickShortcutApi
  permissions: PermissionsApi
  permissionPrompt: PermissionPromptApi
  preview: PreviewApi
  appPanel: AppPanelApi
  pageMotion: PageMotionApi
  pageDrop: PageDropApi
  tabTear: TabTearApi
  tabGhost: TabGhostApi
  dayOpening: DayOpeningApi
  errorPage: ErrorPageApi
  browserImport: BrowserImportApi
  passwords: PasswordsApi
  autofill: AutofillApi
  adblock: AdblockApi
  extensions: ExtensionsApi
  about: AboutApi
  defaultBrowser: DefaultBrowserApi
  updates: UpdatesApi
  mailAccounts: MailAccountsApi
  tasksLeft: TasksLeftApi
}
