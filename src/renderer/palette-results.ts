// Résultats de la palette pour un texte saisi : l'adresse à ouvrir, la
// commande que le texte nomme, la recherche web, les favoris (avec leur
// dossier), les onglets ouverts et les commandes du registre, puis le passé
// (onglets fermés, onglets archivés, pages de l'historique), dans l'ordre de
// palette-ranking.ts ; ou, pour
// une liste de choix (position des onglets, couleur de l'espace, thème, moteur
// de recherche, période à effacer de l'historique, délai d'archivage), ses
// seules commandes ; pour « Ouvrir tous les favoris du dossier », les
// dossiers de favoris ; pour « Ajouter le dossier à la grille », ceux du
// panneau Favoris ; pour « Ranger la grille par site », l'aperçu des dossiers
// à créer ; pour « Onglets archivés », les seuls onglets
// archivés ; pour renommer un favori (ou un dossier) ou changer son adresse,
// le nouveau nom ou la nouvelle adresse ; pour
// « Diviser la vue avec… », les onglets à afficher à côté ; pour « Aller à
// l'espace… », les espaces du profil affiché ; pour « Aller au profil… », les
// profils ; pour un nouvel espace ou profil, ou pour le renommer, son nom ;
// pour « Déplacer l'espace vers le profil… », les autres profils ; pour
// « Importer depuis un autre
// navigateur », les profils trouvés et ce qu'on peut en importer ; pour
// « Ranger les favoris importés », ceux dont des favoris sont dans la grille ; pour
// « Mots de passe de ce site », ses comptes à remplir ou à copier. Taper le
// nom d'un site enregistré propose aussi de copier son mot de passe. Ce module
// ne fait que calculer la liste ; palette.ts l'affiche.

import { formatAddress, isWebUrl, resolveAddress, searchUrl } from '../shared/address'
import { appCommand, appOfCommand, appOfUrl } from '../shared/apps'
import type { ArchivedTab } from '../shared/archive'
import {
  bookmarkName,
  countBookmarks,
  formatBookmarkCount,
  formatBookmarkPath,
  isBookmarkFolder,
  type Bookmark,
  type BookmarkEntry,
  type BookmarkNode,
  type FolderEntry,
  type SiteGroup
} from '../shared/bookmarks'
import type { ImportContent, ImportSource } from '../shared/browser-import'
import {
  colorCommands,
  COMMANDS,
  type CommandArgs,
  type CommandChoice,
  type CommandId,
  type PaletteMenu
} from '../shared/commands'
import {
  defaultDownload,
  isActiveDownload,
  type Download,
  type DownloadAction
} from '../shared/downloads'
import {
  extensionIdFromStore,
  MAX_STORE_ADDRESS_LENGTH,
  type ExtensionsState
} from '../shared/extensions'
import { fold } from '../shared/fold'
import type { HistoryEntry } from '../shared/history'
import type { MailAccount, MailAccountsState } from '../shared/mail'
import { pageKey, searchKey } from '../shared/page-key'
import { isPrintableUrl } from '../shared/print'
import {
  passwordsForUrl,
  usernameLabel,
  type PasswordId,
  type PasswordsState,
  type SavedPassword
} from '../shared/passwords'
import { formatSite } from '../shared/permissions'
import type {
  ClosedTabState,
  FrameState,
  PaletteMode,
  SplitState,
  TabId,
  TabState,
  TabsState
} from '../shared/ipc'
import { DEFAULT_SETTINGS, SEARCH_ENGINES, type Settings } from '../shared/settings'
import { isSameColor, tintOf } from '../shared/custom-color'
import { SPACE_COLORS, type SpaceColorId } from '../shared/space-colors'
import {
  MAX_PROFILE_NAME_LENGTH,
  MAX_SPACE_NAME_LENGTH,
  SPACE_SHORTCUT_COUNT,
  spacesOfProfile,
  type ProfileId,
  type ProfileState,
  type SpaceId,
  type SpaceState
} from '../shared/spaces'
import { DEFAULT_ZOOM, nextZoom } from '../shared/zoom'
import { commandShortcutKeys, spaceCommand } from './commands'
import { fuzzyMatch } from './fuzzy'
import { namedColor, searchColors, showsCustomColor } from './palette-colors'
import { MIN_WHOLE_SCORE, namedCommand, rankResults, type FoundResult } from './palette-ranking'
import { IS_MAC } from './platform'
import type { IconName } from './icons'

// Ce que fait un résultat quand on le choisit.
export type PaletteAction =
  | { type: 'command'; id: CommandId }
  | { type: 'tab'; tabId: TabId }
  // Onglet fermé, rouvert à sa place avec son historique.
  | { type: 'closedTab'; tabId: TabId }
  // Onglet archivé, rouvert avec son historique.
  | { type: 'archivedTab'; id: ArchivedTab['id'] }
  // Adresse ou recherche : ouverte dans un nouvel onglet ou dans l'onglet
  // actif, selon les touches et le réglage (palette-target.ts).
  | { type: 'url'; url: string }
  // Favori : son onglet (ou un nouvel onglet), ou son adresse dans l'onglet
  // actif, selon les touches et le réglage (palette-target.ts).
  | { type: 'bookmark'; id: Bookmark['id']; url: string }
  // Nouveau nom ou nouvelle adresse d'un favori (nouveau nom d'un dossier).
  | { type: 'bookmarkUpdate'; update: CommandArgs['bookmark.update'] }
  // Dossier dont tous les favoris s'ouvrent.
  | { type: 'bookmarkFolder'; id: Bookmark['id'] }
  // Dossier du panneau Favoris à ajouter à la grille.
  | { type: 'bookmarkPinFolder'; id: Bookmark['id'] }
  // Site dont les favoris de la grille rejoignent un dossier ; null : tous.
  | { type: 'siteGroup'; domain: string | null }
  // Profil d'un autre navigateur dont les favoris de la grille rejoignent leurs dossiers.
  | { type: 'tidy'; sourceId: string }
  // Espace à afficher, nom d'un nouvel espace, nouveau nom de l'espace
  // affiché, profil vers lequel le déplacer.
  | { type: 'space'; id: SpaceId }
  | { type: 'spaceNew'; name: string }
  | { type: 'spaceName'; name: string }
  | { type: 'spaceMove'; profileId: ProfileId }
  // Espace où envoyer l'onglet (PLU-106).
  | { type: 'tabSpace'; spaceId: SpaceId }
  // Profil à afficher, nom d'un nouveau profil, nouveau nom du profil affiché.
  | { type: 'profile'; id: ProfileId }
  | { type: 'profileNew'; name: string }
  | { type: 'profileName'; name: string }
  // Profil d'un autre navigateur à importer, et ce qu'on en importe.
  | { type: 'import'; run: CommandArgs['import.run'] }
  // Compte enregistré : remplir la page avec lui, ou copier son mot de passe.
  | { type: 'password'; id: PasswordId; action: 'fill' | 'copy' }
  // Adresse d'une extension du Chrome Web Store (ou son identifiant) à installer.
  | { type: 'extensionInstall'; address: string }
  // Compte de Plume Mail à retirer.
  | { type: 'mailAccount'; id: MailAccount['id'] }

export interface PaletteResult {
  action: PaletteAction
  // Icône (icons.ts), remplacée par le favicon s'il y en a un.
  icon: IconName
  // Couleur de l'icône : pastille d'une couleur de l'espace ; null par défaut.
  iconColor: string | null
  favicon: string | null
  title: string
  // Positions des lettres du titre trouvées par la recherche, à surligner.
  matches: readonly number[]
  // Précision affichée après le titre (adresse d'un onglet, moteur de recherche…).
  detail: string
  // Étiquette à droite : touches du raccourci d'une commande, ou type de résultat.
  shortcut: readonly string[]
  badge: string
  // Choix actuel d'une liste (position des onglets, thème…).
  isCurrent: boolean
}

// Changer de profil, connexions d'un profil, nouveau nom (d'un favori ou d'un profil).
const ICON_SPACE_SWITCH = 'arrow-swap'
const ICON_PROFILE = 'person'
const ICON_RENAME = 'rename'
const ICON_IMPORT = 'arrow-import'
// Clé : les mots de passe ; copier.
const ICON_KEY = 'key'
const ICON_COPY = 'copy'
// Pièce de puzzle : les extensions.
const ICON_PUZZLE = 'puzzle-piece'
// Bouclier : le bloqueur de publicités.
const ICON_SHIELD = 'shield'
// Informations : « À propos de Plume ».
const ICON_INFO = 'info'

// Pastille d'une couleur, d'un espace, d'un profil ou d'un compte mail.
const ICON_SWATCH = 'circle-filled'

// Icônes des commandes. TypeScript exige une icône par commande du registre.
const COMMAND_ICONS: Readonly<Record<CommandId, IconName>> = {
  'tab.new': 'add',
  'tab.close': 'dismiss',
  // Annuler : on revient sur la fermeture.
  'tab.reopenClosed': 'arrow-undo',
  'tab.activate': 'open',
  'tab.next': 'chevron-right',
  'tab.previous': 'chevron-left',
  'tab.move': 'arrow-sort',
  'tab.menu': 'more-horizontal',
  // Punaise.
  'tab.togglePin': 'pin',
  // Un document qui part vers la droite : l'onglet change d'espace (PLU-106).
  'tab.moveToSpace': 'document-arrow-right',
  'tab.sendToSpace': 'document-arrow-right',
  'tab.reveal': 'open',
  // Une fenêtre qui s'en va, et deux fenêtres.
  'tab.moveToNewWindow': 'open',
  'tab.moveToOtherWindow': 'square-multiple',
  // Haut-parleur, barré pour couper le son des autres onglets.
  'tab.toggleMute': 'speaker-2',
  'tab.muteOthers': 'speaker-mute',
  // Volume de l'onglet (PLU-96) : haut-parleur à deux ondes, à une onde, et
  // le curseur.
  'tab.volumeUp': 'speaker-2',
  'tab.volumeDown': 'speaker-1',
  'tab.setVolume': 'speaker-2',
  // Mini-lecteur : lecture / pause, précédent, suivant, une croix pour retirer
  // une piste, une note de musique.
  'media.playPause': 'play',
  'media.previous': 'previous',
  'media.next': 'next',
  'media.dismiss': 'dismiss',
  'media.showTab': 'music-note-2',
  // Mettre en grand : la piste choisie et celle en grand échangent leur place.
  'media.promote': 'arrow-swap',
  // Barre de temps : un chronomètre ; revenir au début, reculer, avancer.
  'media.seek': 'timer',
  'media.restart': 'arrow-clockwise',
  'media.seekBackward': 'skip-back-10',
  'media.seekForward': 'skip-forward-30',
  // Lecture aléatoire, répétition (PLU-103), menu du lecteur.
  'media.shuffle': 'arrow-shuffle',
  'media.repeat': 'arrow-repeat-all',
  'media.menu': 'more-horizontal',
  'media.toggleMicrophone': 'mic',
  'media.toggleCamera': 'video',
  'media.hangUp': 'call-end',
  // Onglets inactifs (PLU-93) : une boîte de rangement, un balai, une
  // horloge pour le délai de rangement, une lune pour la mise en veille.
  'archive.list': 'archive',
  'archive.open': 'archive',
  'archive.cleanTabs': 'eraser',
  'archive.delay': 'clock',
  'archive.delay6h': 'clock',
  'archive.delay12h': 'clock',
  'archive.delay24h': 'clock',
  'archive.delay3d': 'clock',
  'archive.delay7d': 'clock',
  'archive.delay14d': 'clock',
  'archive.delay30d': 'clock',
  'archive.delayNever': 'clock',
  'archive.undoTidy': 'arrow-undo',
  'sleep.delay': 'weather-moon',
  'sleep.delay1h': 'weather-moon',
  'sleep.delay3h': 'weather-moon',
  'sleep.delay6h': 'weather-moon',
  'sleep.delay12h': 'weather-moon',
  'sleep.delay24h': 'weather-moon',
  'sleep.delay3d': 'weather-moon',
  'sleep.delayNever': 'weather-moon',
  'tab.openLink': 'open',
  'tab.openNext': 'add',
  // Aperçu d'un lien : un œil ; le garder en onglet, le fermer.
  'preview.open': 'eye',
  'preview.openInTab': 'open',
  'preview.close': 'dismiss',
  // Vue partagée : deux pages, une seule page (la quitter), flèches gauche et droite.
  'split.with': 'split-vertical',
  'split.open': 'split-vertical',
  'split.merge': 'split-vertical',
  'split.close': 'document',
  // Deux flèches opposées : les pages changent de côté.
  'split.swap': 'arrow-swap',
  'split.focusLeft': 'chevron-left',
  'split.focusRight': 'chevron-right',
  'split.resize': 'split-vertical',
  // Œil barré : la navigation privée.
  'window.newPrivate': 'eye-off',
  'navigation.go': 'globe',
  'navigation.back': 'arrow-left',
  'navigation.forward': 'arrow-right',
  'navigation.reload': 'arrow-clockwise',
  'navigation.reloadHard': 'arrow-clockwise',
  'navigation.clearSiteCache': 'eraser',
  'navigation.reloadMenu': 'more-horizontal',
  'navigation.stop': 'dismiss',
  // Boutons de la page d'erreur (absents de la palette) : rechercher,
  // alerte, horloge.
  'page.searchAddress': 'search',
  'page.proceedUnsafe': 'warning',
  'page.waitUnresponsive': 'clock',
  // Code source, outils de développement : console, pointeur (sélectionner
  // un élément), places des outils (à droite, en bas, dans une fenêtre).
  // Imprimante ; document PDF.
  'page.print': 'print',
  'page.savePdf': 'document-pdf',
  'page.viewSource': 'braces',
  'page.inspect': 'wrench-screwdriver',
  'devtools.console': 'window-console',
  'devtools.inspectElement': 'cursor-click',
  'devtools.dock': 'panel-left',
  'devtools.dockRight': 'chevron-right',
  'devtools.dockBottom': 'chevron-down',
  'devtools.dockWindow': 'open',
  'devtools.resize': 'wrench-screwdriver',
  // Recherche dans la page : loupe, flèches, fermer.
  'find.open': 'search',
  'find.next': 'chevron-down',
  'find.previous': 'chevron-up',
  'find.query': 'search',
  'find.close': 'dismiss',
  // Zoom : loupe avec +, loupe avec −, loupe.
  'zoom.in': 'zoom-in',
  'zoom.out': 'zoom-out',
  'zoom.reset': 'zoom-fit',
  'palette.open': 'search',
  'palette.openAddress': 'globe',
  // Entrée dans la palette : un nouvel onglet ou l'onglet actuel (PLU-92).
  'palette.enter': 'globe',
  'palette.enterNewTab': 'add',
  'palette.enterCurrentTab': 'globe',
  'settings.open': 'settings',
  'shortcuts.show': 'keyboard',
  'settings.setFirstName': 'settings',
  'dayOpening.toggle': 'weather-sunny',
  'dayOpening.replay': 'weather-sunny',
  'app.about': ICON_INFO,
  // Flèches qui tournent : chercher ; flèche vers le bas : télécharger et installer.
  'update.check': 'arrow-clockwise',
  'update.install': 'arrow-download',
  'update.notes': 'sparkle',
  'update.menu': 'more-horizontal',
  'update.toggleAutoInstall': 'arrow-sync',
  'theme.toggle': 'weather-sunny',
  'theme.choose': 'paint-brush',
  'theme.light': 'weather-sunny',
  'theme.dark': 'weather-moon',
  'theme.system': 'laptop',
  // Contrôles de la fenêtre : une fenêtre ; l'ordinateur pour le style du
  // système, le carré de Windows, une pastille pleine (macOS), un cercle (GNOME).
  'windowControls.style': 'square-multiple',
  'windowControls.styleAuto': 'laptop',
  'windowControls.styleWindows': 'square',
  'windowControls.styleMacos': 'circle',
  'windowControls.styleLinux': 'circle-filled',
  'search.engine': 'search',
  'search.engineGoogle': 'search',
  'search.engineDuckDuckGo': 'search',
  'search.engineBing': 'search',
  'search.engineQwant': 'search',
  'search.engineEcosia': 'search',
  'search.text': 'search',
  'session.toggleRestore': 'arrow-counterclockwise',
  'trackpad.toggleHaptics': 'cursor-click',
  // Globe : le web, ouvert dans Plume.
  'defaultBrowser.set': 'globe',
  'history.open': 'history',
  'history.clear': 'delete',
  'history.clearHour': 'delete',
  'history.clearToday': 'delete',
  'history.clearAll': 'delete',
  'history.deleteEntry': 'delete',
  'history.toggleRecording': 'history',
  // Favoris : étoile, liste, renommer, lien, supprimer, modifier, menu.
  'bookmark.toggle': 'star',
  'bookmark.list': 'star-line-horizontal-3',
  'bookmark.open': 'star',
  'bookmark.openNewTab': 'star',
  'bookmark.add': 'star',
  'bookmark.move': 'star',
  'bookmark.togglePin': 'pin',
  'bookmark.remove': 'delete',
  'bookmark.rename': 'rename',
  'bookmark.editUrl': 'link',
  'bookmark.update': 'edit',
  'bookmark.menu': 'more-horizontal',
  // Dossiers : nouveau dossier, renommer, supprimer, ouvrir, ranger, vider la grille.
  'bookmark.newFolder': 'folder-add',
  'bookmark.createFolder': 'folder-add',
  'bookmark.renameFolder': 'rename',
  'bookmark.deleteFolder': 'delete',
  'bookmark.openFolder': 'folder-open',
  'bookmark.tidyImported': 'folder',
  'bookmark.tidyFrom': 'folder',
  'bookmark.clearGrid': 'folder',
  'bookmark.newGridFolder': 'folder-add',
  'bookmark.pinFolder': 'pin',
  'bookmark.group': 'folder-add',
  'bookmark.showFolder': 'folder',
  'bookmark.tidyBySite': 'folder',
  'bookmark.groupBySite': 'folder',
  // Import : une flèche qui entre dans un plateau.
  'import.browser': ICON_IMPORT,
  'import.run': ICON_IMPORT,
  // Téléchargements : flèche, fichier, dossier, pause, lecture, annuler,
  // effacer, dossier, enregistrer sous.
  'download.list': 'arrow-download',
  'download.open': 'document-arrow-right',
  'download.showInFolder': 'folder-open',
  'download.pause': 'pause',
  'download.resume': 'play',
  'download.cancel': 'dismiss',
  'download.remove': 'dismiss',
  'download.clearList': 'dismiss',
  'download.openFolder': 'folder',
  'download.chooseFolder': 'folder',
  'download.toggleAsk': 'save-edit',
  // Autorisations : bouclier ; retirer les autorisations d'un site : corbeille.
  'permissions.site': 'key',
  'permissions.answer': 'key',
  'permissions.set': 'key',
  'permissions.forgetSite': 'delete',
  // Bloqueur de publicités : un bouclier ; listes : rétablir, mettre à jour ;
  // réglages : un engrenage.
  'adblock.site': ICON_SHIELD,
  'adblock.toggleSite': ICON_SHIELD,
  'adblock.setSite': ICON_SHIELD,
  'adblock.level': ICON_SHIELD,
  'adblock.levelOff': ICON_SHIELD,
  'adblock.levelStandard': ICON_SHIELD,
  'adblock.levelStrict': ICON_SHIELD,
  'adblock.setList': ICON_SHIELD,
  'adblock.resetLists': 'arrow-counterclockwise',
  'adblock.updateLists': 'arrow-clockwise',
  'adblock.settings': 'settings',
  // Mots de passe : une clé ; importer, exporter, supprimer, copier.
  'passwords.open': ICON_KEY,
  'passwords.keychain': ICON_KEY,
  'passwords.site': ICON_KEY,
  'passwords.fill': ICON_KEY,
  'passwords.autofill': ICON_KEY,
  'passwords.copy': ICON_COPY,
  'passwords.update': ICON_RENAME,
  'passwords.delete': 'delete',
  'passwords.answer': ICON_KEY,
  'passwords.allowSite': ICON_KEY,
  'passwords.import': ICON_IMPORT,
  'passwords.export': 'arrow-upload',
  'passwords.toggleVerification': ICON_KEY,
  'extensions.open': ICON_PUZZLE,
  'extensions.menu': ICON_PUZZLE,
  'extensions.activate': ICON_PUZZLE,
  'extensions.setEnabled': ICON_PUZZLE,
  'extensions.setPinned': 'pin',
  'extensions.options': 'settings',
  'extensions.remove': 'delete',
  'extensions.install': 'add',
  'extensions.installFrom': 'add',
  'extensions.installThis': 'add',
  // Sac de courses : la boutique des extensions.
  'extensions.store': 'shopping-bag',
  'extensions.update': 'arrow-sync',
  'extensions.openLog': 'document',
  'bar.toggle': 'panel-left',
  'bar.resize': 'panel-left',
  'bar.peek': 'panel-left',
  'bar.position': 'grid',
  'bar.positionLeft': 'chevron-left',
  'bar.positionRight': 'chevron-right',
  'bar.positionTop': 'chevron-up',
  'bar.positionBottom': 'chevron-down',
  // Profils : nouveau (une personne et un plus), changer, suivant et
  // précédent (chevrons), renommer, connexions (une personne), réglages, supprimer.
  'space.new': 'person-add',
  'space.create': 'person-add',
  'space.list': ICON_SPACE_SWITCH,
  'space.activate': ICON_SPACE_SWITCH,
  'space.next': 'chevron-right',
  'space.previous': 'chevron-left',
  'space.go1': ICON_SPACE_SWITCH,
  'space.go2': ICON_SPACE_SWITCH,
  'space.go3': ICON_SPACE_SWITCH,
  'space.go4': ICON_SPACE_SWITCH,
  'space.go5': ICON_SPACE_SWITCH,
  'space.go6': ICON_SPACE_SWITCH,
  'space.go7': ICON_SPACE_SWITCH,
  'space.go8': ICON_SPACE_SWITCH,
  'space.go9': ICON_SPACE_SWITCH,
  'space.rename': ICON_RENAME,
  'space.setName': ICON_RENAME,
  'space.moveToProfile': ICON_PROFILE,
  'space.move': ICON_PROFILE,
  'space.delete': 'delete',
  'space.color': 'color',
  'space.previewColor': 'color',
  'space.customColor': 'color',
  'space.setColor': 'color',
  ...colorCommands('space', (): IconName => ICON_SWATCH),
  // Protection de l'espace (PLU-93) : un cadenas.
  'space.protection': 'lock-closed',
  'space.protectionNormal': 'lock-closed',
  'space.protectionNoTidy': 'lock-closed',
  'space.protectionNoSleep': 'lock-closed',
  'space.menu': 'more-horizontal',
  'profile.new': ICON_PROFILE,
  'profile.create': ICON_PROFILE,
  'profile.list': ICON_PROFILE,
  'profile.menu': ICON_PROFILE,
  'profile.activate': ICON_PROFILE,
  'profile.next': ICON_PROFILE,
  'profile.previous': ICON_PROFILE,
  'profile.rename': ICON_RENAME,
  'profile.setName': ICON_RENAME,
  'profile.color': 'color',
  'profile.previewColor': 'color',
  'profile.customColor': 'color',
  'profile.setColor': 'color',
  ...colorCommands('profile', (): IconName => ICON_SWATCH),
  'profile.delete': 'delete',
  'profile.settings': 'settings',
  // Plume Mail : enveloppe, ajouter, se reconnecter, retirer, actualiser, réglages.
  'apps.open': 'grid',
  'notes.open': 'note',
  'notes.new': 'edit',
  'tasks.open': 'checkmark',
  'tasks.new': 'add',
  'notes.chooseFolder': 'folder',
  'notes.quick': 'edit',
  'notes.split': 'split-vertical',
  'notes.detach': 'note',
  'notes.keep': 'edit',
  'notes.show': 'note',
  'notes.setQuickShortcut': 'settings',
  'mail.open': 'mail',
  'mail.openPrimary': 'mail',
  'mail.openPromotions': 'mail',
  'mail.openSocial': 'people',
  'mail.openUpdates': 'alert',
  'mail.connect': 'add',
  'mail.addAccount': 'add',
  'mail.addOutlookAccount': 'add',
  'mail.reconnect': 'arrow-clockwise',
  'mail.removeAccount': 'subtract',
  'mail.renameAccount': ICON_RENAME,
  'mail.colorAccount': 'color',
  'mail.signature': ICON_RENAME,
  'mail.setSignature': ICON_RENAME,
  'mail.importGmailSignature': ICON_RENAME,
  'mail.refresh': 'arrow-clockwise',
  'mail.remoteImages': 'image',
  'mail.remoteImagesKnown': 'image',
  'mail.remoteImagesAlways': 'image',
  'mail.remoteImagesAsk': 'image',
  'mail.forgetImageSenders': 'delete',
  'mail.grouping': 'text-bullet-list-ltr',
  'mail.groupBySubject': 'chat',
  'mail.groupByPeople': 'people',
  // Son : un haut-parleur ; notification : une cloche.
  'mail.toggleSound': 'speaker-2',
  'mail.toggleNewsletterSound': 'speaker-2',
  'mail.toggleNotifications': 'alert',
  // Bouton Apps de la barre : sa grille.
  'mail.toggleBarIcon': 'grid',
  'mail.settings': 'settings',
  // Journal de Plume Mail : un document.
  'mail.openLog': 'document',
  'mail.clearCache': 'delete',
  'mail.setClient': 'settings',
  'mail.setOutlookClient': 'settings',
  // Nouveau message : un crayon ; ranger : archive, corbeille, annuler,
  // enveloppe ouverte, étoile ; répondre, répondre à tous, transférer.
  'mail.compose': 'edit',
  'mail.archive': 'archive',
  'mail.trash': 'delete',
  'mail.restore': 'arrow-undo',
  'mail.toggleRead': 'mail-read',
  'mail.toggleStar': 'star',
  'mail.reply': 'mail-arrow-up',
  'mail.replyAll': 'mail-arrow-double-back',
  'mail.forward': 'mail-arrow-forward',
  // Classer dans un dossier : un dossier.
  'mail.fileTo': 'folder',
  // Se désabonner : un contact bloqué.
  'mail.unsubscribe': 'person-prohibited',
  // Colonne des comptes et des boîtes : un panneau latéral.
  'mail.toggleNav': 'panel-left'
}
const ICON_GLOBE = 'globe'
const ICON_SEARCH = 'search'
// Favori, dossier de favoris, nouvelle adresse.
const ICON_STAR = 'star'
const ICON_FOLDER = 'folder'
const ICON_LINK = 'link'
const ICON_ARCHIVE = 'archive'

// Mots qui font apparaître les onglets fermés : on les cherche avec le titre
// et l'adresse de chacun. « fermé » les propose tous, « fermé wiki » ceux de
// Wikipédia.
const CLOSED_TAB_KEYWORDS = 'fermé récent'
// De même pour les onglets archivés : « archivé » les propose tous.
const ARCHIVED_TAB_KEYWORDS = 'archivé rangé'

// Nombre maximal de résultats : la liste reste courte et rapide à afficher.
const MAX_RESULTS = 50

// « Copier le mot de passe de… » n'apparaît que si le texte saisi se retrouve
// d'un seul tenant dans le site ou l'identifiant.
const COPY_PASSWORD_PREFIX = 'Copier le mot de passe de '

// Commandes qui agissent sur un téléchargement : sans en préciser un, elles
// visent le plus récent qui s'y prête (src/shared/downloads.ts).
const DOWNLOAD_ACTIONS: Partial<Record<CommandId, DownloadAction>> = {
  'download.open': 'open',
  'download.showInFolder': 'showInFolder',
  'download.pause': 'pause',
  'download.resume': 'resume',
  'download.cancel': 'cancel'
}

// Téléchargement sur lequel agirait la commande, null si ce n'en est pas une
// ou si aucun ne s'y prête.
function downloadTarget(id: CommandId, downloads: readonly Download[]): Download | null {
  const action = DOWNLOAD_ACTIONS[id]
  return action ? defaultDownload(action, downloads) : null
}

// Favoris, pour la palette : tous, avec leur dossier, et les dossiers.
export interface BookmarkLists {
  entries: readonly BookmarkEntry[]
  folders: readonly FolderEntry[]
  // Sites de la grille à regrouper (« Ranger la grille par site »).
  siteGroups: readonly SiteGroup[]
}

// Vrai s'il y a un élément après (step 1) ou avant (step -1) celui-ci dans la liste.
function hasNeighbor(
  items: readonly { id: number }[],
  id: number | null | undefined,
  step: 1 | -1
): boolean {
  const index = items.findIndex((item) => item.id === id)
  return index !== -1 && index + step >= 0 && index + step < items.length
}

// Une commande n'est proposée que si elle peut agir maintenant : pas de « Page
// précédente » sans historique, ni de « Fermer l'onglet » sans onglet, ni de
// « Renommer le favori » si la page n'est pas un favori, ni de « Mettre en
// pause le téléchargement » sans téléchargement en cours, ni de « Nettoyer les
// onglets » sans onglet à archiver.
function isAvailable(
  id: CommandId,
  state: TabsState,
  active: TabState | undefined,
  bookmarks: BookmarkLists,
  current: CurrentState
): boolean {
  const { downloads } = current
  if (DOWNLOAD_ACTIONS[id]) return downloadTarget(id, downloads) !== null
  const activeSplit = active === undefined ? undefined : splitOf(state, active.id)
  const isSplit = activeSplit !== undefined
  // Une fenêtre privée n'a ni profils ni espaces, ni donc de couleur à
  // changer, ni Plume Mail, ni Notes, ni Tâches.
  const { frame } = current
  const isPrivateOnly = ['space.', 'profile.', 'apps.', 'mail.', 'notes.', 'tasks.'].some(
    (prefix) => id.startsWith(prefix)
  )
  if (isPrivateOnly && frame?.isPrivate !== false) return false
  const profileSpaces = frame ? shownProfileSpaces(frame) : []
  const profiles = frame?.profiles ?? []
  switch (id) {
    // Accueil du matin : jamais en navigation privée.
    case 'dayOpening.replay':
      return frame?.isPrivate === false
    // Changer d'espace ou en supprimer un : il en faut au moins deux dans le profil.
    case 'space.list':
    case 'space.delete':
      return profileSpaces.length > 1
    // Déplacer l'espace : un autre profil, et un autre espace qui reste dans le sien.
    case 'space.moveToProfile':
      return profileSpaces.length > 1 && profiles.length > 1
    // Espace suivant ou précédent du profil : il y en a un de ce côté.
    case 'space.next':
    case 'space.previous':
      return hasNeighbor(profileSpaces, frame?.activeSpaceId, id === 'space.next' ? 1 : -1)
    // Envoyer l'onglet actif vers un autre espace (PLU-106) : il en faut un,
    // quel que soit son profil, hors navigation privée.
    case 'tab.moveToSpace':
      return frame?.isPrivate === false && active !== undefined && frame.spaces.length > 1
    // Changer l'onglet de fenêtre (PLU-137).
    case 'tab.moveToNewWindow':
      return active !== undefined && state.canTearOff
    case 'tab.moveToOtherWindow':
      return active !== undefined && state.hasOtherWindow
    // Changer de profil ou en supprimer un : il en faut au moins deux.
    case 'profile.list':
    case 'profile.delete':
      return profiles.length > 1
    case 'profile.next':
    case 'profile.previous':
      return hasNeighbor(profiles, frame?.activeProfileId, id === 'profile.next' ? 1 : -1)
    // Nettoyer : un onglet non épinglé et non affiché à archiver, hors
    // navigation privée (rien n'y est archivé).
    case 'archive.cleanTabs':
      return (
        current.frame?.isPrivate === false &&
        state.tabs.some(
          (tab) => !tab.isPinned && tab !== active && !(activeSplit?.includes(tab.id) ?? false)
        )
      )
    // Diviser la vue : l'onglet actif affiche une page, hors d'une vue
    // partagée, et un autre onglet peut s'afficher à côté.
    case 'split.with':
      return (
        !isSplit && active !== undefined && active.url !== '' && splitCandidates(state).length > 0
      )
    // Une note à côté de la page (PLU-134) : une page affichée, qui n'en a pas.
    case 'notes.split':
      return active !== undefined && active.url !== '' && !active.hasNote
    case 'notes.detach':
      return active?.hasNote ?? false
    case 'split.close':
    case 'split.swap':
    case 'split.focusLeft':
    case 'split.focusRight':
      return isSplit
    case 'tab.close':
      return active !== undefined
    case 'tab.reopenClosed':
      return state.closedTabs.length > 0
    // Mini-lecteur : un onglet en son, qui propose ce que fait la commande.
    case 'media.playPause':
      return state.media[0]?.canPlayPause ?? false
    case 'media.previous':
      return state.media[0]?.canPrevious ?? false
    case 'media.next':
      return state.media[0]?.canNext ?? false
    case 'media.showTab':
      return state.media.length > 0
    // Une piste en pause ou jamais lancée : celle qui joue reste.
    case 'media.dismiss':
      return state.media[0] !== undefined && !state.media[0].isPlaying
    // Une piste dans la liste, sous celle en grand (PLU-105).
    case 'media.promote':
      return state.media.length > 1
    // Volume de l'onglet actif (PLU-96) : une page, et de la marge de ce côté
    // (un onglet coupé peut toujours : son son revient).
    case 'tab.volumeUp':
      return active !== undefined && active.url !== '' && (active.isMuted || active.volume < 1)
    case 'tab.volumeDown':
      return active !== undefined && active.url !== '' && (active.isMuted || active.volume > 0)
    case 'media.seek':
    case 'media.restart':
    case 'media.seekBackward':
    case 'media.seekForward':
      return state.media[0]?.canSeek ?? false
    // Réunion (PLU-104) : n'importe quelle piste du lecteur, pas seulement
    // celle en grand.
    case 'media.toggleMicrophone':
      return state.media.some((track) => track.microphone !== null)
    case 'media.toggleCamera':
      return state.media.some((track) => track.camera !== null)
    case 'media.hangUp':
      return state.media.some((track) => track.canHangUp)
    // Le site a ce bouton (PLU-103).
    case 'media.shuffle':
      return (state.media[0]?.shuffle ?? null) !== null
    case 'media.repeat':
      return (state.media[0]?.repeat ?? null) !== null
    case 'tab.next':
    case 'tab.previous':
      return state.tabs.length > 1
    case 'navigation.back':
      return active?.canGoBack ?? false
    case 'navigation.forward':
      return active?.canGoForward ?? false
    case 'navigation.reload':
      return active !== undefined && active.url !== '' && !active.isLoading
    // Même pendant un chargement, comme dans Chrome : il repart sans le cache.
    case 'navigation.reloadHard':
      return active !== undefined && active.url !== ''
    case 'navigation.clearSiteCache':
      return active !== undefined && isWebUrl(active.url)
    case 'navigation.stop':
      return active?.isLoading ?? false
    // Imprimer, enregistrer en PDF : une page web, ni onglet vide ni Plume Mail.
    case 'page.print':
    case 'page.savePdf':
      return active !== undefined && isPrintableUrl(active.url)
    case 'find.open':
    case 'page.inspect':
    case 'devtools.console':
    case 'devtools.inspectElement':
      return active !== undefined && active.url !== ''
    // Toute page ouverte se zoome, dans la limite des paliers.
    case 'zoom.in':
    case 'zoom.out':
      return (
        active !== undefined &&
        active.url !== '' &&
        nextZoom(active.zoom, id === 'zoom.in' ? 1 : -1) !== active.zoom
      )
    case 'zoom.reset':
      return active !== undefined && active.url !== '' && active.zoom !== DEFAULT_ZOOM
    // Seule une page web s'épingle ; un onglet épinglé se désépingle toujours.
    case 'tab.togglePin':
      return active !== undefined && (active.isPinned || isWebUrl(active.url))
    case 'bookmark.toggle':
    case 'permissions.site':
      return active !== undefined && isWebUrl(active.url)
    // Le bloqueur ne concerne que les sites web ; on ne le désactive sur un
    // site que s'il y est actif (ou on l'y réactive).
    case 'adblock.site':
      return active?.adblockLevel != null
    case 'adblock.toggleSite':
      return active?.adblockLevel != null && (active.adblockLevel !== 'off' || active.adblockPaused)
    // Mots de passe : pas en navigation privée ; « de ce site » seulement si
    // le site a des comptes enregistrés, l'export seulement s'il y en a.
    case 'passwords.open':
    case 'passwords.import':
      return current.passwords?.status === 'ready'
    case 'passwords.export':
      return (current.passwords?.entries.length ?? 0) > 0
    case 'passwords.site':
      return passwordsForUrl(current.passwords, active?.url ?? '').length > 0
    // Extensions : pas en navigation privée ; « Installer cette extension »
    // seulement sur la page d'une extension du Chrome Web Store, le menu
    // seulement si une extension a un bouton.
    case 'extensions.open':
    case 'extensions.install':
      return current.extensions?.available === true
    case 'extensions.installThis':
      return (
        current.extensions?.available === true && extensionIdFromStore(active?.url ?? '') !== null
      )
    case 'extensions.menu':
      return (current.extensions?.extensions ?? []).some(
        ({ enabled, action }) => enabled && action !== null
      )
    case 'extensions.update':
      return (current.extensions?.extensions ?? []).some(({ enabled }) => enabled)
    case 'bookmark.rename':
    case 'bookmark.editUrl':
      return (
        active !== undefined &&
        bookmarks.entries.some(({ bookmark }) => bookmark.url === active.url)
      )
    case 'bookmark.openFolder':
      return bookmarks.folders.length > 0
    case 'bookmark.pinFolder':
      return bookmarks.folders.some(({ isPinned }) => !isPinned)
    case 'bookmark.tidyBySite':
      return bookmarks.siteGroups.length > 0
    // Ranger ou vider la grille : il faut des favoris dans la grille.
    case 'bookmark.tidyImported':
    case 'bookmark.clearGrid':
      return bookmarks.entries.some(({ isPinned }) => isPinned)
    case 'download.clearList':
      return downloads.some((download) => !isActiveDownload(download))
    // Application déjà affichée : « Ouvrir Plume Mail » la rangerait (PLU-82).
    case 'mail.open':
    case 'notes.open':
    case 'tasks.open':
      return state.shownApp !== appOfCommand(id)
    // Plume Mail : retirer ou actualiser demande un compte connecté.
    case 'mail.removeAccount':
    case 'mail.refresh':
    case 'mail.compose':
      return (current.mail?.accounts.length ?? 0) > 0
    // Ranger, répondre : seulement quand Plume Mail est affiché, avec un
    // compte (la page applique la commande au fil choisi).
    case 'mail.archive':
    case 'mail.trash':
    case 'mail.restore':
    case 'mail.toggleRead':
    case 'mail.toggleStar':
    case 'mail.reply':
    case 'mail.replyAll':
    case 'mail.forward':
    case 'mail.fileTo':
    case 'mail.unsubscribe':
    case 'mail.toggleNav':
      return state.shownApp === 'mail' && (current.mail?.accounts.length ?? 0) > 0
    default:
      return true
  }
}

// Vue partagée dont l'onglet fait partie, undefined s'il n'en fait partie d'aucune.
function splitOf(state: TabsState, id: TabId): SplitState | undefined {
  return state.splits.find((split) => split.includes(id))
}

// Onglets qu'on peut afficher à côté de l'onglet actif : ceux qui affichent
// une page et ne font partie d'aucune vue partagée.
export function splitCandidates(state: TabsState): TabState[] {
  return state.tabs.filter(
    (tab) => tab.id !== state.activeTabId && tab.url !== '' && !splitOf(state, tab.id)
  )
}

// « Diviser la vue avec… » : ces onglets, dans l'ordre de la barre, ou ceux
// dont le titre ou l'adresse contient le texte saisi.
function buildSplitResults(text: string, state: TabsState): PaletteResult[] {
  const tabs = splitCandidates(state)
  if (text === '') return tabs.map((tab) => tabResult(tab))
  const folded = fold(text)
  return tabs
    .flatMap((tab) => {
      const match = fuzzyMatch(folded, `${tab.title} ${formatAddress(tab.url)}`)
      if (!match) return []
      return [
        { score: match.score, result: tabResult(tab, titleMatches(match.positions, tab.title)) }
      ]
    })
    .sort((a, b) => b.score - a.score)
    .map(({ result }) => result)
}

// Espaces du profil affiché, dans l'ordre de la barre.
export function shownProfileSpaces(frame: FrameState): SpaceState[] {
  return spacesOfProfile(frame.spaces, frame.activeProfileId)
}

function spaceResult(
  space: SpaceState,
  frame: FrameState,
  matches: readonly number[] = []
): PaletteResult {
  const isCurrent = space.id === frame.activeSpaceId
  // Ctrl+1 à Ctrl+9 (⌘1 à ⌘9 sous macOS) pour les neuf premiers espaces du
  // profil affiché ; un espace d'un autre profil rappelle le nom de celui-ci.
  const isShownProfile = space.profileId === frame.activeProfileId
  const position = isShownProfile ? shownProfileSpaces(frame).indexOf(space) : -1
  const command = position >= 0 && position < SPACE_SHORTCUT_COUNT ? spaceCommand(position) : null
  const profile = frame.profiles.find(({ id }) => id === space.profileId)
  return {
    action: { type: 'space', id: space.id },
    // La pastille de sa couleur, comme dans la liste des couleurs.
    icon: ICON_SWATCH,
    iconColor: tintOf(space.color).swatch,
    favicon: null,
    title: space.name,
    matches,
    detail: isShownProfile || !profile ? '' : `Profil ${profile.name}`,
    shortcut: command ? commandShortcutKeys(command) : [],
    badge: isCurrent ? 'Actuel' : 'Espace',
    isCurrent
  }
}

// Espaces où le texte se retrouve dans le nom, avec leur score.
function matchSpaces(
  folded: string,
  frame: FrameState,
  spaces: readonly SpaceState[]
): { result: PaletteResult; score: number }[] {
  return spaces.flatMap((space) => {
    const match = fuzzyMatch(folded, `${space.name} espace`)
    if (!match) return []
    return [
      {
        score: match.score,
        result: spaceResult(space, frame, titleMatches(match.positions, space.name))
      }
    ]
  })
}

// Liste suivie d'une commande (« Nouvel espace », « Nouveau profil ») : sans
// texte, tous ses résultats puis la commande ; sinon, ceux qui contiennent le
// texte et la commande si elle y répond, classés par pertinence.
function withCommand(
  text: string,
  all: () => PaletteResult[],
  scored: (folded: string) => { result: PaletteResult; score: number }[],
  id: CommandId,
  current: CurrentState
): PaletteResult[] {
  if (text === '') return [...all(), commandResult(id, current)]
  const folded = fold(text)
  const results = scored(folded)
  const { label, keywords } = COMMANDS[id]
  const match = fuzzyMatch(folded, [label, ...keywords].join(' '))
  if (match) {
    results.push({
      score: match.score,
      result: commandResult(id, current, titleMatches(match.positions, label))
    })
  }
  return results.sort((a, b) => b.score - a.score).map(({ result }) => result)
}

// « Aller à l'espace… » : les espaces du profil affiché dans l'ordre de la
// barre, ou ceux dont le nom contient le texte saisi, puis « Nouvel espace ».
function buildSpaceResults(text: string, current: CurrentState): PaletteResult[] {
  const { frame } = current
  if (!frame) return []
  const spaces = shownProfileSpaces(frame)
  return withCommand(
    text,
    () => spaces.map((space) => spaceResult(space, frame)),
    (folded) => matchSpaces(folded, frame, spaces),
    'space.new',
    current
  )
}

// Un profil, avec sa pastille et ses espaces.
function profileResult(
  profile: ProfileState,
  frame: FrameState,
  action: PaletteAction,
  matches: readonly number[] = []
): PaletteResult {
  const isCurrent = profile.id === frame.activeProfileId
  const spaces = spacesOfProfile(frame.spaces, profile.id).map(({ name }) => name)
  return {
    action,
    icon: ICON_SWATCH,
    iconColor: tintOf(profile.color).swatch,
    favicon: null,
    title: profile.name,
    matches,
    detail: spaces.join(', '),
    shortcut: [],
    badge: isCurrent ? 'Actuel' : 'Profil',
    isCurrent
  }
}

// Profils où le texte se retrouve dans le nom, avec leur score.
function matchProfiles(
  folded: string,
  frame: FrameState,
  profiles: readonly ProfileState[],
  actionOf: (profile: ProfileState) => PaletteAction
): { result: PaletteResult; score: number }[] {
  return profiles.flatMap((profile) => {
    const match = fuzzyMatch(folded, `${profile.name} profil`)
    if (!match) return []
    const matches = titleMatches(match.positions, profile.name)
    return [
      { score: match.score, result: profileResult(profile, frame, actionOf(profile), matches) }
    ]
  })
}

const showProfileAction = ({ id }: ProfileState): PaletteAction => ({ type: 'profile', id })

// « Aller au profil… » : les profils dans l'ordre de la barre, ou ceux dont
// le nom contient le texte saisi, puis « Nouveau profil ».
function buildProfileResults(text: string, current: CurrentState): PaletteResult[] {
  const { frame } = current
  if (!frame) return []
  return withCommand(
    text,
    () =>
      frame.profiles.map((profile) => profileResult(profile, frame, showProfileAction(profile))),
    (folded) => matchProfiles(folded, frame, frame.profiles, showProfileAction),
    'profile.new',
    current
  )
}

// « Plume Mail : retirer un compte » : les comptes connectés, avec leur couleur.
function buildMailAccountResults(text: string, current: CurrentState): PaletteResult[] {
  const folded = fold(text)
  return (current.mail?.accounts ?? []).flatMap((account) => {
    const match = text === '' ? null : fuzzyMatch(folded, `${account.name} ${account.email}`)
    if (text !== '' && !match) return []
    return [
      {
        action: { type: 'mailAccount', id: account.id } as const,
        icon: ICON_SWATCH,
        iconColor: SPACE_COLORS[account.color].swatch,
        favicon: null,
        title: account.name,
        matches: match ? titleMatches(match.positions, account.name) : [],
        detail: account.email,
        shortcut: [],
        badge: '',
        isCurrent: false
      }
    ]
  })
}

// « Déplacer l'espace vers le profil… » : les autres profils.
function buildSpaceMoveResults(text: string, frame: FrameState | null): PaletteResult[] {
  if (!frame) return []
  const others = frame.profiles.filter(({ id }) => id !== frame.activeProfileId)
  const actionOf = ({ id }: ProfileState): PaletteAction => ({ type: 'spaceMove', profileId: id })
  if (text === '') return others.map((profile) => profileResult(profile, frame, actionOf(profile)))
  return matchProfiles(fold(text), frame, others, actionOf)
    .sort((a, b) => b.score - a.score)
    .map(({ result }) => result)
}

// « Envoyer l'onglet vers l'espace… » (PLU-106) : les autres espaces, ceux du
// profil affiché d'abord (dans l'ordre de la barre), puis ceux des autres
// profils, où la page se rouvre avec leurs connexions ; ou ceux dont le nom
// contient le texte saisi.
function buildTabSpaceResults(text: string, frame: FrameState | null): PaletteResult[] {
  if (!frame) return []
  const profileOrder = frame.profiles.map(({ id }) => id)
  const rank = (space: SpaceState): number =>
    space.profileId === frame.activeProfileId ? -1 : profileOrder.indexOf(space.profileId)
  const spaces = frame.spaces
    .filter(({ id }) => id !== frame.activeSpaceId)
    .map((space, position) => ({ space, position }))
    .sort((a, b) => rank(a.space) - rank(b.space) || a.position - b.position)
    .map(({ space }) => space)
  const toSend = (result: PaletteResult, space: SpaceState): PaletteResult => ({
    ...result,
    action: { type: 'tabSpace', spaceId: space.id },
    detail: result.detail === '' ? '' : `${result.detail} · la page se rouvre avec ses connexions`
  })
  if (text === '') return spaces.map((space) => toSend(spaceResult(space, frame), space))
  const folded = fold(text)
  return spaces
    .flatMap((space) => {
      const match = fuzzyMatch(folded, `${space.name} espace`)
      if (!match) return []
      const matches = titleMatches(match.positions, space.name)
      return [{ score: match.score, result: toSend(spaceResult(space, frame, matches), space) }]
    })
    .sort((a, b) => b.score - a.score)
    .map(({ result }) => result)
}

// Ce que fait le nom saisi, selon la palette : ce qu'il nomme et sa précision.
const NAME_RESULTS = {
  spaceNew: { icon: COMMAND_ICONS['space.new'], detail: 'Créer l’espace dans le profil affiché' },
  spaceName: { icon: ICON_RENAME, detail: 'Nommer l’espace' },
  profileNew: {
    icon: COMMAND_ICONS['profile.new'],
    detail: 'Créer le profil, avec ses propres connexions et un premier espace'
  },
  profileName: { icon: ICON_RENAME, detail: 'Nommer le profil' }
} as const

// « Nouvel espace », « Renommer l'espace », « Nouveau profil » ou « Renommer
// le profil » : un seul résultat, le nom saisi.
function buildNameResults(text: string, mode: keyof typeof NAME_RESULTS): PaletteResult[] {
  const maxLength = mode.startsWith('space') ? MAX_SPACE_NAME_LENGTH : MAX_PROFILE_NAME_LENGTH
  if (text === '' || text.length > maxLength) return []
  const { icon, detail } = NAME_RESULTS[mode]
  return [
    {
      action: { type: mode, name: text },
      icon,
      iconColor: null,
      favicon: null,
      title: text,
      matches: [],
      detail,
      shortcut: [],
      badge: '',
      isCurrent: false
    }
  ]
}

// « Installer une extension » : l'extension de l'adresse saisie (ou de son
// identifiant), puis le Chrome Web Store, pour la chercher.
function buildExtensionInstallResults(text: string, current: CurrentState): PaletteResult[] {
  const store = commandResult('extensions.store', current)
  if (text === '' || text.length > MAX_STORE_ADDRESS_LENGTH) return [store]
  const id = extensionIdFromStore(text)
  return [
    {
      action: { type: 'extensionInstall', address: text },
      icon: COMMAND_ICONS['extensions.installFrom'],
      iconColor: null,
      favicon: null,
      title: id === null ? text : 'Installer l’extension',
      matches: [],
      detail: id === null ? 'Adresse non reconnue : colle celle de la page d’une extension' : id,
      shortcut: [],
      badge: '',
      isCurrent: false
    },
    store
  ]
}

// Ce qu'on importe d'un profil : la fin du titre et l'icône.
const IMPORT_CONTENTS: Readonly<Record<ImportContent, { label: string; icon: IconName }>> = {
  all: { label: 'favoris et historique', icon: ICON_IMPORT },
  bookmarks: { label: 'favoris', icon: ICON_STAR },
  history: { label: 'historique', icon: COMMAND_ICONS['history.open'] }
}

function importTitle(source: ImportSource, content: ImportContent): string {
  return `${source.browserName} : ${IMPORT_CONTENTS[content].label}`
}

function importResult(
  source: ImportSource,
  content: ImportContent,
  matches: readonly number[] = []
): PaletteResult {
  const count = source.newBookmarkCount
  const bookmarks = `${String(count)} ${count > 1 ? 'nouveaux favoris' : 'nouveau favori'}`
  return {
    action: { type: 'import', run: { sourceId: source.id, content } },
    icon: IMPORT_CONTENTS[content].icon,
    iconColor: null,
    favicon: null,
    title: importTitle(source, content),
    matches,
    detail: content === 'history' ? source.profileName : `${source.profileName} · ${bookmarks}`,
    shortcut: [],
    badge: '',
    isCurrent: false
  }
}

// « Importer depuis un autre navigateur » : pour chaque profil trouvé, tout
// importer, ses favoris seulement ou son historique seulement, selon ce qu'il
// a (un profil dont les favoris sont déjà tous dans Plume ne propose que son
// historique). Le texte saisi filtre par navigateur, profil ou contenu.
function buildImportResults(text: string, sources: readonly ImportSource[]): PaletteResult[] {
  const options = sources.flatMap((source) => {
    const contents: ImportContent[] = []
    if (source.newBookmarkCount > 0 && source.hasHistory) contents.push('all')
    if (source.newBookmarkCount > 0) contents.push('bookmarks')
    if (source.hasHistory) contents.push('history')
    return contents.map((content) => ({ source, content }))
  })
  if (text === '') return options.map(({ source, content }) => importResult(source, content))
  const folded = fold(text)
  return options
    .flatMap(({ source, content }) => {
      const title = importTitle(source, content)
      const match = fuzzyMatch(folded, `${title} ${source.profileName}`)
      if (!match) return []
      return [
        {
          score: match.score,
          result: importResult(source, content, titleMatches(match.positions, title))
        }
      ]
    })
    .sort((a, b) => b.score - a.score)
    .map(({ result }) => result)
}

// Profils dont des favoris sont dans la grille de Plume : « Ranger les
// favoris importés » les range dans le dossier « Importés de… » du profil.
export function tidyCandidates(sources: readonly ImportSource[]): ImportSource[] {
  return sources.filter(({ gridBookmarkCount }) => gridBookmarkCount > 0)
}

function tidyResult(source: ImportSource, matches: readonly number[] = []): PaletteResult {
  return {
    action: { type: 'tidy', sourceId: source.id },
    icon: ICON_FOLDER,
    iconColor: null,
    favicon: null,
    title: `${source.browserName} : ranger ${formatBookmarkCount(source.gridBookmarkCount)}`,
    matches,
    detail: `${source.profileName} · dans leurs dossiers, hors de la grille`,
    shortcut: [],
    badge: '',
    isCurrent: false
  }
}

// « Ranger les favoris importés » : un choix par profil, filtré par le texte saisi.
function buildTidyResults(text: string, sources: readonly ImportSource[]): PaletteResult[] {
  const candidates = tidyCandidates(sources)
  if (text === '') return candidates.map((source) => tidyResult(source))
  const folded = fold(text)
  return candidates
    .flatMap((source) => {
      const result = tidyResult(source)
      const match = fuzzyMatch(folded, `${result.title} ${source.profileName}`)
      if (!match) return []
      return [
        {
          score: match.score,
          result: tidyResult(source, titleMatches(match.positions, result.title))
        }
      ]
    })
    .sort((a, b) => b.score - a.score)
    .map(({ result }) => result)
}

function passwordResult(
  entry: SavedPassword,
  action: 'fill' | 'copy',
  title: string,
  matches: readonly number[] = []
): PaletteResult {
  return {
    action: { type: 'password', id: entry.id, action },
    icon: action === 'fill' ? ICON_KEY : ICON_COPY,
    iconColor: null,
    favicon: null,
    title,
    matches,
    detail: usernameLabel(entry.username),
    shortcut: [],
    badge: 'Mot de passe',
    isCurrent: false
  }
}

// « Mots de passe de ce site » : pour chaque compte du site affiché, le
// remplir dans la page ou copier son mot de passe, puis « Mots de passe »
// (les gérer). Sur une page non chiffrée (http), le remplissage le rappelle.
// Le texte saisi filtre par identifiant.
function buildSitePasswordResults(
  text: string,
  state: TabsState,
  current: CurrentState
): PaletteResult[] {
  const active = state.tabs.find(({ id }) => id === state.activeTabId)
  const url = active?.url ?? ''
  const isInsecure = url.startsWith('http:')
  const folded = fold(text)
  const results = passwordsForUrl(current.passwords, url).flatMap((entry) => {
    if (text !== '' && !fuzzyMatch(folded, `${entry.username} ${formatSite(entry.origin)}`)) {
      return []
    }
    const fill = passwordResult(entry, 'fill', `Remplir avec ${usernameLabel(entry.username)}`)
    return [
      isInsecure
        ? { ...fill, detail: 'Page non chiffrée : le mot de passe peut être intercepté' }
        : fill,
      passwordResult(entry, 'copy', 'Copier le mot de passe', [])
    ]
  })
  return [...results, commandResult('passwords.open', current)]
}

// Comptes dont le site ou l'identifiant contient le texte saisi d'un seul
// tenant : « Copier le mot de passe de github.com ».
function matchPasswords(
  folded: string,
  passwords: PasswordsState | null
): { result: PaletteResult; score: number }[] {
  return (passwords?.entries ?? []).flatMap((entry) => {
    const site = formatSite(entry.origin)
    const match = fuzzyMatch(folded, `${site} ${entry.username}`)
    if (!match || match.score < MIN_WHOLE_SCORE) return []
    const matches = titleMatches(match.positions, site).map(
      (position) => position + COPY_PASSWORD_PREFIX.length
    )
    return [
      {
        score: match.score,
        result: passwordResult(entry, 'copy', `${COPY_PASSWORD_PREFIX}${site}`, matches)
      }
    ]
  })
}

export function isMenu(mode: PaletteMode): mode is PaletteMenu {
  return (
    mode === 'tabPosition' ||
    mode === 'spaceColor' ||
    mode === 'profileColor' ||
    mode === 'theme' ||
    mode === 'windowControlsStyle' ||
    mode === 'searchEngine' ||
    mode === 'historyClear' ||
    mode === 'sleepDelay' ||
    mode === 'tidyDelay' ||
    mode === 'spaceProtection' ||
    mode === 'adblockLevel' ||
    mode === 'devToolsDock' ||
    mode === 'mailGrouping' ||
    mode === 'mailRemoteImages' ||
    mode === 'paletteEnter'
  )
}

// Vrai si la palette propose des pages à ouvrir (adresse, recherche, favoris,
// onglets, historique) : Ctrl+K, Ctrl+L et Ctrl+T.
export function suggestsPages(mode: PaletteMode): mode is 'search' | 'address' | 'newTab' {
  return mode === 'search' || mode === 'address' || mode === 'newTab'
}

// Ce qui permet de reconnaître le choix en vigueur d'une liste : l'état du
// cadre (position des onglets, couleur de l'espace) et les réglages (thème,
// moteur de recherche). S'y ajoutent les téléchargements, dont le fichier
// visé s'affiche à côté des commandes qui agissent dessus.
export interface CurrentState {
  frame: FrameState | null
  settings: Settings | null
  downloads: readonly Download[]
  // Mots de passe du profil de l'espace affiché (sans les mots de passe).
  passwords: PasswordsState | null
  // Extensions du profil de l'espace affiché.
  extensions: ExtensionsState | null
  // Comptes de Plume Mail.
  mail: MailAccountsState | null
}

// Vrai si ce choix est celui en vigueur.
function isCurrentChoice(choice: CommandChoice | undefined, current: CurrentState): boolean {
  const { frame, settings } = current
  switch (choice?.menu) {
    case 'tabPosition':
      return choice.value === frame?.bar.position
    case 'spaceColor':
      return isSameColor(choice.value, frame?.savedColors.space ?? null)
    case 'profileColor':
      return isSameColor(choice.value, frame?.savedColors.profile ?? null)
    case 'theme':
      return choice.value === settings?.theme
    case 'windowControlsStyle':
      return choice.value === settings?.windowControlsStyle
    case 'searchEngine':
      return choice.value === settings?.searchEngine
    case 'sleepDelay':
      return choice.value === settings?.sleepDelay
    case 'tidyDelay':
      return choice.value === settings?.tidyDelay
    case 'spaceProtection':
      return choice.value === frame?.spaces.find(({ id }) => id === frame.activeSpaceId)?.protection
    case 'adblockLevel':
      return choice.value === settings?.adblockLevel
    case 'devToolsDock':
      return choice.value === settings?.devToolsDock
    case 'mailGrouping':
      return choice.value === settings?.mailGrouping
    case 'mailRemoteImages':
      return choice.value === settings?.mailRemoteImages
    case 'paletteEnter':
      return choice.value === settings?.paletteEnter
    default:
      return false
  }
}

function commandResult(
  id: CommandId,
  current: CurrentState,
  matches: readonly number[] = []
): PaletteResult {
  const { label, choice } = COMMANDS[id]
  const isCurrent = isCurrentChoice(choice, current)
  return {
    action: { type: 'command', id },
    icon: COMMAND_ICONS[id],
    // Une couleur de l'espace ou du profil s'affiche avec sa pastille.
    iconColor:
      choice?.menu === 'spaceColor' || choice?.menu === 'profileColor'
        ? SPACE_COLORS[choice.value].swatch
        : null,
    favicon: null,
    title: label,
    matches,
    // « Ouvrir le fichier téléchargé » : le nom du fichier qui s'ouvrira.
    detail: downloadTarget(id, current.downloads)?.filename ?? '',
    shortcut: commandShortcutKeys(id),
    badge: isCurrent ? 'Actuelle' : '',
    isCurrent
  }
}

function tabResult(tab: TabState, matches: readonly number[] = []): PaletteResult {
  return {
    action: { type: 'tab', tabId: tab.id },
    icon: ICON_GLOBE,
    iconColor: null,
    favicon: tab.favicon,
    title: tab.title,
    matches,
    detail: formatAddress(tab.url),
    shortcut: [],
    badge: 'Onglet',
    isCurrent: false
  }
}

function closedTabResult(tab: ClosedTabState, matches: readonly number[]): PaletteResult {
  return {
    action: { type: 'closedTab', tabId: tab.id },
    icon: ICON_GLOBE,
    iconColor: null,
    favicon: tab.favicon,
    title: tab.title,
    matches,
    detail: formatAddress(tab.url),
    shortcut: [],
    badge: 'Fermé',
    isCurrent: false
  }
}

// Un onglet archivé montre son espace d'origine (PLU-93), où il se rouvrira,
// avant son adresse : « Musique · music.youtube.com ».
function archivedTabResult(
  tab: ArchivedTab,
  frame: FrameState | null,
  matches: readonly number[] = []
): PaletteResult {
  const space = frame?.spaces.find(({ id }) => id === tab.spaceId)
  const address = formatAddress(tab.url)
  return {
    action: { type: 'archivedTab', id: tab.id },
    icon: ICON_ARCHIVE,
    iconColor: null,
    favicon: tab.favicon,
    title: tab.title,
    matches,
    detail: space ? `${space.name} · ${address}` : address,
    shortcut: [],
    badge: 'Archivé',
    isCurrent: false
  }
}

function historyResult(entry: HistoryEntry, matches: readonly number[]): PaletteResult {
  return {
    action: { type: 'url', url: entry.url },
    icon: ICON_GLOBE,
    iconColor: null,
    favicon: entry.favicon,
    title: entry.title || formatAddress(entry.url),
    matches,
    detail: formatAddress(entry.url),
    shortcut: [],
    badge: 'Historique',
    isCurrent: false
  }
}

// Un favori rangé dans un dossier montre son chemin avant son adresse.
function bookmarkResult(
  { bookmark, path }: BookmarkEntry,
  matches: readonly number[] = []
): PaletteResult {
  const address = formatAddress(bookmark.url)
  return {
    action: { type: 'bookmark', id: bookmark.id, url: bookmark.url },
    icon: ICON_STAR,
    iconColor: null,
    favicon: bookmark.favicon,
    title: bookmarkName(bookmark),
    matches,
    detail: path.length > 0 ? `${formatBookmarkPath(path)} · ${address}` : address,
    shortcut: [],
    badge: 'Favori',
    isCurrent: false
  }
}

// Ne garde que les positions qui tombent dans le titre (les suivantes
// correspondent aux mots-clés ou à l'adresse cherchés avec lui).
function titleMatches(positions: readonly number[], title: string): number[] {
  return positions.filter((position) => position < title.length)
}

// Couleurs de l'espace ou du profil (PLU-108) : une grille de pastilles
// (color-grid.ts), où seul le nom de chaque couleur s'affiche.
export type ColorMenu = 'spaceColor' | 'profileColor'

export function isColorMenu(mode: PaletteMode): mode is ColorMenu {
  return mode === 'spaceColor' || mode === 'profileColor'
}

// Couleur que choisit un résultat ; null pour tout autre résultat.
export function resultColor(result: PaletteResult | undefined): SpaceColorId | null {
  if (result?.action.type !== 'command') return null
  const { choice } = COMMANDS[result.action.id]
  return choice?.menu === 'spaceColor' || choice?.menu === 'profileColor' ? choice.value : null
}

function buildColorResults(text: string, menu: ColorMenu, current: CurrentState): PaletteResult[] {
  const ids =
    menu === 'spaceColor'
      ? colorCommands('space', (color) => color)
      : colorCommands('profile', (color) => color)
  const { colors } = searchColors(text)
  const results = (Object.entries(ids) as [CommandId, SpaceColorId][])
    .filter(([, color]) => colors.includes(color))
    .map(([id, color]) => ({ ...commandResult(id, current), title: SPACE_COLORS[color].name }))
  if (!showsCustomColor(text)) return results
  // « Personnalisée… » (PLU-118) finit la première rangée, celle des neutres.
  const neutrals = colors.filter((color) => SPACE_COLORS[color].family === 'neutral').length
  const id = menu === 'spaceColor' ? 'space.customColor' : 'profile.customColor'
  const saved = current.frame?.savedColors[menu === 'spaceColor' ? 'space' : 'profile']
  return results.toSpliced(neutrals, 0, {
    ...commandResult(id, current),
    title: 'Couleur personnalisée…',
    isCurrent: typeof saved === 'object'
  })
}

// Vrai pour la case « Personnalisée… » de la grille.
export function isCustomColor(result: PaletteResult | undefined): boolean {
  return (
    result?.action.type === 'command' &&
    (result.action.id === 'space.customColor' || result.action.id === 'profile.customColor')
  )
}

// Dans la recherche générale, une couleur par liste au plus, celle que le texte
// nomme : « bleu » propose Bleuet pour l'espace et pour le profil, pas tous les
// bleus. « couleur » n'en propose aucune : « Couleur de l'espace » y répond.
function matchColorCommands(
  folded: string,
  current: CurrentState
): { id: CommandId; result: PaletteResult; score: number }[] {
  const color = namedColor(folded)
  if (color === null) return []
  const ids = [
    colorCommands('space', (value) => value),
    colorCommands('profile', (value) => value)
  ].flatMap((commands) =>
    (Object.entries(commands) as [CommandId, SpaceColorId][])
      .filter(([, value]) => value === color)
      .map(([id]) => id)
  )
  return ids.flatMap((id) => {
    const { label, keywords } = COMMANDS[id]
    const match = fuzzyMatch(folded, [label, ...keywords].join(' '))
    if (!match) return []
    const matches = titleMatches(match.positions, label)
    return [{ id, score: match.score, result: commandResult(id, current, matches) }]
  })
}

// Liste de choix : ses seules commandes, filtrées par le texte saisi.
function buildMenuResults(text: string, menu: PaletteMenu, current: CurrentState): PaletteResult[] {
  const ids = (Object.keys(COMMANDS) as CommandId[]).filter(
    (id) => COMMANDS[id].choice?.menu === menu
  )
  if (text === '') return ids.map((id) => commandResult(id, current))
  const folded = fold(text)
  const scored: { result: PaletteResult; score: number }[] = []
  for (const id of ids) {
    const { label, keywords } = COMMANDS[id]
    const match = fuzzyMatch(folded, [label, ...keywords].join(' '))
    if (match) {
      scored.push({
        score: match.score,
        result: commandResult(id, current, titleMatches(match.positions, label))
      })
    }
  }
  return scored.sort((a, b) => b.score - a.score).map(({ result }) => result)
}

// Favoris dont le nom, l'adresse ou le dossier contient le texte, avec leur
// score. Une adresse gardée deux fois (dans la grille et dans un dossier)
// n'est proposée qu'une fois : celle de la grille, qui vient en premier.
function matchBookmarks(
  folded: string,
  entries: readonly BookmarkEntry[]
): { result: PaletteResult; score: number }[] {
  const seen = new Set<string>()
  return entries.flatMap((entry) => {
    const { bookmark, path } = entry
    if (seen.has(bookmark.url)) return []
    const name = bookmarkName(bookmark)
    const match = fuzzyMatch(folded, `${name} ${formatAddress(bookmark.url)} ${path.join(' ')}`)
    if (!match) return []
    seen.add(bookmark.url)
    return [
      { score: match.score, result: bookmarkResult(entry, titleMatches(match.positions, name)) }
    ]
  })
}

function folderResult(
  { folder, path }: FolderEntry,
  matches: readonly number[] = [],
  isPin = false
): PaletteResult {
  const count = formatBookmarkCount(countBookmarks(folder.children))
  return {
    action: { type: isPin ? 'bookmarkPinFolder' : 'bookmarkFolder', id: folder.id },
    icon: ICON_FOLDER,
    iconColor: null,
    favicon: null,
    title: folder.name,
    matches,
    detail: path.length > 0 ? `${formatBookmarkPath(path)} · ${count}` : count,
    shortcut: [],
    badge: '',
    isCurrent: false
  }
}

// « Ouvrir tous les favoris du dossier » : les dossiers, dans l'ordre, ou
// ceux dont le nom ou le chemin contient le texte saisi. isPin : « Ajouter le
// dossier à la grille », seulement ceux du panneau Favoris.
function buildFolderResults(
  text: string,
  entries: readonly FolderEntry[],
  isPin = false
): PaletteResult[] {
  const folders = isPin ? entries.filter(({ isPinned }) => !isPinned) : entries
  if (text === '') {
    return folders.slice(0, MAX_RESULTS).map((entry) => folderResult(entry, [], isPin))
  }
  const folded = fold(text)
  return folders
    .flatMap((entry) => {
      const match = fuzzyMatch(folded, `${entry.folder.name} ${entry.path.join(' ')}`)
      if (!match) return []
      return [
        {
          score: match.score,
          result: folderResult(entry, titleMatches(match.positions, entry.folder.name), isPin)
        }
      ]
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS)
    .map(({ result }) => result)
}

// « Ranger la grille par site » : l'aperçu, avant de valider. En tête, tout
// ranger d'un coup (combien de dossiers, combien de favoris) ; puis chaque
// dossier à créer, avec ses favoris, qu'on peut aussi ranger seul. Le texte
// saisi filtre les sites.
function buildSiteGroupResults(text: string, groups: readonly SiteGroup[]): PaletteResult[] {
  const folded = fold(text)
  const results = groups.flatMap((group) => {
    const match = text === '' ? null : fuzzyMatch(folded, group.domain)
    if (text !== '' && !match) return []
    const names = group.bookmarks.map(bookmarkName).join(', ')
    const result: PaletteResult = {
      action: { type: 'siteGroup', domain: group.domain },
      icon: ICON_FOLDER,
      iconColor: null,
      favicon: group.bookmarks[0]?.favicon ?? null,
      title: group.domain,
      matches: match ? titleMatches(match.positions, group.domain) : [],
      detail: `${formatBookmarkCount(group.bookmarks.length)} : ${names}`,
      shortcut: [],
      badge: 'Dossier',
      isCurrent: false
    }
    return [result]
  })
  if (text !== '' || groups.length === 0) return results.slice(0, MAX_RESULTS)
  const count = groups.reduce((total, group) => total + group.bookmarks.length, 0)
  const folders = groups.length > 1 ? `${String(groups.length)} dossiers` : 'un dossier'
  const all: PaletteResult = {
    action: { type: 'siteGroup', domain: null },
    icon: ICON_FOLDER,
    iconColor: null,
    favicon: null,
    title: `Tout ranger : ${formatBookmarkCount(count)} dans ${folders}`,
    matches: [],
    detail: `${String(count)} tuiles de la grille deviennent ${String(groups.length)}, rien n’est supprimé`,
    shortcut: [],
    badge: '',
    isCurrent: false
  }
  return [all, ...results].slice(0, MAX_RESULTS)
}

// « Onglets archivés » : du plus récemment archivé au plus ancien, ou ceux dont
// le titre ou l'adresse contient le texte saisi.
function buildArchivedResults(
  text: string,
  archived: readonly ArchivedTab[],
  frame: FrameState | null
): PaletteResult[] {
  if (text === '') {
    return archived.slice(0, MAX_RESULTS).map((tab) => archivedTabResult(tab, frame))
  }
  const folded = fold(text)
  return archived
    .flatMap((tab) => {
      const match = fuzzyMatch(folded, `${tab.title} ${formatAddress(tab.url)}`)
      if (!match) return []
      return [
        {
          score: match.score,
          result: archivedTabResult(tab, frame, titleMatches(match.positions, tab.title))
        }
      ]
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS)
    .map(({ result }) => result)
}

// Renommer un favori ou changer son adresse : un seul résultat, le nouveau nom
// ou la nouvelle adresse. Un nom vide rend au favori le nom du site ; une
// adresse doit en être une (pas de recherche). Un dossier, lui, se renomme
// seulement, et garde toujours un nom.
function buildEditResults(
  text: string,
  mode: 'bookmarkTitle' | 'bookmarkUrl',
  bookmark: BookmarkNode,
  current: CurrentState
): PaletteResult[] {
  if (isBookmarkFolder(bookmark)) {
    if (mode !== 'bookmarkTitle' || text === '') return []
    return [
      {
        action: { type: 'bookmarkUpdate', update: { id: bookmark.id, title: text } },
        icon: ICON_RENAME,
        iconColor: null,
        favicon: null,
        title: text,
        matches: [],
        detail: 'Renommer le dossier',
        shortcut: [],
        badge: '',
        isCurrent: false
      }
    ]
  }
  if (mode === 'bookmarkTitle') {
    return [
      {
        action: { type: 'bookmarkUpdate', update: { id: bookmark.id, title: text } },
        icon: ICON_RENAME,
        iconColor: null,
        favicon: null,
        title: bookmarkName({ ...bookmark, title: text }),
        matches: [],
        detail: text === '' ? 'Reprendre le nom du site' : 'Renommer le favori',
        shortcut: [],
        badge: '',
        isCurrent: false
      }
    ]
  }
  const engine = current.settings?.searchEngine ?? DEFAULT_SETTINGS.searchEngine
  const url = resolveAddress(text, engine)
  if (url === null || url === searchUrl(text, engine) || !isWebUrl(url)) return []
  return [
    {
      action: { type: 'bookmarkUpdate', update: { id: bookmark.id, url } },
      icon: ICON_LINK,
      iconColor: null,
      favicon: null,
      title: formatAddress(url),
      matches: [],
      detail: 'Changer l’adresse du favori',
      shortcut: [],
      badge: '',
      isCurrent: false
    }
  ]
}

// history : pages de l'historique qui contiennent le texte saisi, classées
// par le main. archived : onglets archivés, du plus récent au plus ancien.
// edited : le favori ou le dossier à renommer, ou le favori dont l'adresse
// change (bookmarkTitle, bookmarkUrl). importSources : les profils des autres
// navigateurs (importSources, tidySources).
export function buildResults(
  query: string,
  mode: PaletteMode,
  state: TabsState,
  current: CurrentState,
  history: readonly HistoryEntry[],
  bookmarks: BookmarkLists,
  archived: readonly ArchivedTab[],
  edited: BookmarkNode | null,
  importSources: readonly ImportSource[]
): PaletteResult[] {
  const text = query.trim()
  if (isColorMenu(mode)) return buildColorResults(text, mode, current)
  if (isMenu(mode)) return buildMenuResults(text, mode, current)
  if (mode === 'bookmarkFolders') return buildFolderResults(text, bookmarks.folders)
  if (mode === 'bookmarkPinFolders') return buildFolderResults(text, bookmarks.folders, true)
  if (mode === 'gridSites') return buildSiteGroupResults(text, bookmarks.siteGroups)
  if (mode === 'tidySources') return buildTidyResults(text, importSources)
  if (mode === 'archivedTabs') return buildArchivedResults(text, archived, current.frame)
  if (mode === 'splitWith') return buildSplitResults(text, state)
  if (mode === 'spaces') return buildSpaceResults(text, current)
  if (mode === 'spaceMove') return buildSpaceMoveResults(text, current.frame)
  if (mode === 'tabSpace') return buildTabSpaceResults(text, current.frame)
  if (mode === 'profiles') return buildProfileResults(text, current)
  if (
    mode === 'spaceNew' ||
    mode === 'spaceName' ||
    mode === 'profileNew' ||
    mode === 'profileName'
  ) {
    return buildNameResults(text, mode)
  }
  if (mode === 'importSources') return buildImportResults(text, importSources)
  if (mode === 'sitePasswords') return buildSitePasswordResults(text, state, current)
  if (mode === 'extensionInstall') return buildExtensionInstallResults(text, current)
  if (mode === 'mailAccounts') return buildMailAccountResults(text, current)
  if (!suggestsPages(mode)) return edited ? buildEditResults(text, mode, edited, current) : []

  const active = state.tabs.find(({ id }) => id === state.activeTabId)
  // L'onglet actif n'est pas proposé : on y est déjà.
  const otherTabs = state.tabs.filter((tab) => tab !== active)
  const commandIds = (Object.keys(COMMANDS) as CommandId[]).filter(
    (id) =>
      !COMMANDS[id].hiddenInPalette &&
      (IS_MAC || !COMMANDS[id].macOnly) &&
      isAvailable(id, state, active, bookmarks, current) &&
      // Ouverte par « Nouvel onglet », la palette ne le propose pas une seconde fois.
      !(mode === 'newTab' && id === 'tab.new')
  )

  // Sans texte : les onglets ouverts, puis les commandes. Les choix d'une
  // liste (« Onglets en haut »…) n'y figurent pas : on les trouve dans leur
  // liste, ou en les cherchant.
  if (text === '') {
    return [
      ...otherTabs.map((tab) => tabResult(tab)),
      ...commandIds.filter((id) => !COMMANDS[id].choice).map((id) => commandResult(id, current))
    ].slice(0, MAX_RESULTS)
  }

  // plume://mail, plume://notes : « Ouvrir Plume Mail », « Ouvrir Notes », en
  // tête (rien dans une fenêtre privée).
  const app = appOfUrl(text)
  if (app !== null) {
    const id = appCommand(app)
    return commandIds.includes(id) ? [commandResult(id, current)] : []
  }

  // L'adresse, si le texte en est une, et toujours la recherche web, avec le
  // moteur choisi dans les paramètres.
  const found: FoundResult<PaletteResult>[] = []
  const engine = current.settings?.searchEngine ?? DEFAULT_SETTINGS.searchEngine
  const search = searchUrl(text, engine)
  const address = resolveAddress(text, engine)
  const isAddress = address !== null && address !== search
  if (isAddress) {
    found.push({
      kind: 'address',
      score: 1,
      result: {
        action: { type: 'url', url: address },
        icon: ICON_GLOBE,
        iconColor: null,
        favicon: null,
        title: formatAddress(address),
        matches: [],
        detail: 'Ouvrir l’adresse',
        shortcut: [],
        badge: '',
        isCurrent: false
      }
    })
  }
  found.push({
    kind: 'search',
    score: 1,
    result: {
      action: { type: 'url', url: search },
      icon: ICON_SEARCH,
      iconColor: null,
      favicon: null,
      title: text,
      matches: [],
      detail: `Rechercher sur ${SEARCH_ENGINES[engine].name}`,
      shortcut: [],
      badge: '',
      isCurrent: false
    }
  })

  // Les favoris, sauf celui de la page affichée et celui de l'adresse saisie
  // (déjà proposée).
  const folded = fold(text)
  const shown = bookmarks.entries.filter(
    ({ bookmark }) => bookmark.url !== active?.url && bookmark.url !== address
  )
  for (const { result, score } of matchBookmarks(folded, shown)) {
    found.push({ kind: 'bookmark', score, result })
  }

  // Les onglets par titre et adresse (sauf ceux d'un favori : le favori mène
  // à son onglet), les commandes par libellé et mots-clés. Celle que le texte
  // nomme passe devant la recherche web, sauf si le texte est une adresse
  // (« plume.mail ») : la recherche reste ainsi 1re ou 2e.
  const bookmarkUrls = new Set(bookmarks.entries.map(({ bookmark }) => bookmark.url))
  for (const tab of otherTabs) {
    if (bookmarkUrls.has(tab.url)) continue
    const match = fuzzyMatch(folded, `${tab.title} ${formatAddress(tab.url)}`)
    if (match) {
      found.push({
        kind: 'current',
        score: match.score,
        result: tabResult(tab, titleMatches(match.positions, tab.title))
      })
    }
  }
  const named = isAddress ? null : namedCommand(text, commandIds)
  for (const id of commandIds) {
    const { label, keywords, choice } = COMMANDS[id]
    if (id !== named && choice && isColorMenu(choice.menu)) continue
    const match = fuzzyMatch(folded, [label, ...keywords].join(' '))
    const result = commandResult(id, current, titleMatches(match?.positions ?? [], label))
    if (id === named) found.push({ kind: 'named', score: 1, result })
    else if (match) found.push({ kind: 'current', score: match.score, result })
  }
  for (const { id, score, result } of matchColorCommands(folded, current)) {
    if (id !== named) found.push({ kind: 'current', score, result })
  }

  // Les comptes enregistrés dont on tape le site : copier leur mot de passe.
  for (const { result, score } of matchPasswords(folded, current.passwords)) {
    found.push({ kind: 'current', score, result })
  }

  // Les autres espaces et profils, par leur nom : « lecture » mène à
  // l'espace Lecture, « travail » au profil Travail.
  const { frame } = current
  if (frame) {
    const places = [
      ...matchSpaces(folded, frame, frame.spaces),
      ...matchProfiles(folded, frame, frame.profiles, showProfileAction)
    ]
    for (const { result, score } of places) {
      if (!result.isCurrent) found.push({ kind: 'current', score, result })
    }
  }

  // Le passé : les onglets fermés, du plus récent au plus ancien. Un seul par
  // page (pageKey : une même recherche web n'est proposée qu'une fois).
  const closedKeys = new Set<string>()
  for (const tab of state.closedTabs) {
    const key = pageKey(tab.url)
    if (closedKeys.has(key)) continue
    const match = fuzzyMatch(
      folded,
      `${tab.title} ${formatAddress(tab.url)} ${CLOSED_TAB_KEYWORDS}`
    )
    if (match) {
      closedKeys.add(key)
      found.push({
        kind: 'closedTab',
        score: match.score,
        result: closedTabResult(tab, titleMatches(match.positions, tab.title))
      })
    }
  }

  // Les onglets archivés, du plus récent au plus ancien, sauf ceux dont la
  // page est ouverte ou déjà proposée parmi les onglets fermés.
  const openKeys = new Set(state.tabs.map((tab) => pageKey(tab.url)))
  const archivedKeys = new Set<string>()
  for (const tab of archived) {
    const key = pageKey(tab.url)
    if (openKeys.has(key) || closedKeys.has(key) || archivedKeys.has(key)) continue
    const match = fuzzyMatch(
      folded,
      `${tab.title} ${formatAddress(tab.url)} ${ARCHIVED_TAB_KEYWORDS}`
    )
    if (match) {
      archivedKeys.add(key)
      found.push({
        kind: 'archivedTab',
        score: match.score,
        result: archivedTabResult(tab, current.frame, titleMatches(match.positions, tab.title))
      })
    }
  }

  // Les pages de l'historique qui contiennent le texte, dans l'ordre du main
  // (fréquence et récence), sauf celles déjà proposées (onglet ouvert, fermé ou
  // archivé, favori, adresse ou recherche saisie). Une ancienne recherche reste
  // proposée même depuis sa page de résultats : l'onglet actif, lui, n'est pas
  // dans la liste. Les pages de la frappe précédente où le texte n'est plus qu'éparpillé
  // sont écartées tout de suite : la réponse du main ne les aura pas.
  const hidden = [...otherTabs.map((tab) => tab.url), ...bookmarkUrls]
  if (address !== null) hidden.push(address)
  if (active && searchKey(active.url) === null) hidden.push(active.url)
  const proposed = new Set([...hidden.map(pageKey), ...closedKeys, ...archivedKeys])
  for (const entry of history) {
    if (proposed.has(pageKey(entry.url))) continue
    const title = entry.title || formatAddress(entry.url)
    const match = fuzzyMatch(folded, `${title} ${formatAddress(entry.url)}`)
    if (!match || match.score < MIN_WHOLE_SCORE) continue
    found.push({
      kind: 'history',
      score: 1,
      result: historyResult(entry, titleMatches(match.positions, title))
    })
  }

  return rankResults(found).slice(0, MAX_RESULTS)
}
