// Registre des commandes : toute action de Plume est une commande, déclarée ici
// une seule fois avec son libellé, ses mots-clés et ses raccourcis. L'interface
// lit ce registre pour ses infobulles et la palette ; le main y associe
// l'action de chaque commande (src/main/commands.ts) et intercepte ses raccourcis.
// Ajouter une fonctionnalité = ajouter une commande ici, puis son action côté main.

import type { AdblockLevel, BlockingLevel, FilterListId } from './adblock'
import type { ArchivedTabId } from './archive'
import type { BookmarkId, BookmarkParent } from './bookmarks'
import type { Bounds } from './layout'
import type { ImportContent } from './browser-import'
import type { DownloadId } from './downloads'
import type { ExtensionId } from './extensions'
import type { PasswordId, PasswordPromptAnswer } from './passwords'
import type { HistoryClearPeriod, HistoryEntryId } from './history'
import type { MailAccountId } from './mail'
import type { TabId } from './ipc'
import type { NoteId } from './notes'
import type { Passage } from './quick-note'
import type { DevToolsDock, TabPosition } from './layout'
import type {
  PermissionAnswer,
  PermissionKind,
  PermissionRequestId,
  PermissionSetting
} from './permissions'
import type {
  MailGrouping,
  MailRemoteImages,
  PaletteEnter,
  SearchEngineId,
  SleepDelay,
  ThemeSetting,
  TidyDelay,
  WindowControlsSetting
} from './settings'
import type { Shortcut } from './shortcuts'
import type { TintColor } from './custom-color'
import { SPACE_COLOR_IDS, SPACE_COLORS, type SpaceColorId } from './space-colors.ts'
import type { ProfileId, SpaceId } from './spaces'
import type { SpaceProtection } from './tab-sleep'
import type { TabSendArg } from './tab-transfer'

// Commandes qui choisissent une couleur, une par teinte de la liste
// (src/shared/space-colors.ts) : space.colorBlue, profile.colorNight…
export type SpaceColorCommand = `space.color${Capitalize<SpaceColorId>}`
export type ProfileColorCommand = `profile.color${Capitalize<SpaceColorId>}`

// Argument attendu par chaque commande ; undefined : aucun ou facultatif.
// Ce sont aussi les identifiants des commandes.
export interface CommandArgs extends Record<SpaceColorCommand | ProfileColorCommand, undefined> {
  // Adresse à ouvrir dans le nouvel onglet ; sans adresse, la palette s'ouvre
  // pour la saisir (comme dans Arc : pas de page blanche).
  'tab.new': string | undefined
  // Onglet à fermer ; par défaut, l'onglet actif.
  'tab.close': TabId | undefined
  // Onglet fermé à rouvrir ; par défaut, le dernier fermé.
  'tab.reopenClosed': TabId | undefined
  'tab.activate': TabId
  'tab.next': undefined
  'tab.previous': undefined
  // Onglet à déplacer, la zone où il va (pinned : les onglets épinglés, sinon
  // les autres) et sa nouvelle position dans cette zone (0 : en haut), comptée
  // en onglets. Un onglet d'une vue partagée se déplace avec l'autre onglet
  // de celle-ci, sauf s'il la quitte (leaveSplit).
  'tab.move': { id: TabId; index: number; pinned: boolean; leaveSplit?: boolean }
  // Menu du clic droit sur un onglet de la barre.
  'tab.menu': TabId
  // Onglet à épingler, ou à désépingler s'il l'est déjà ; par défaut, l'onglet actif.
  'tab.togglePin': TabId | undefined
  // Envoyer un onglet vers un autre espace (PLU-106). Ouvre la palette sur
  // les espaces où l'envoyer ; par défaut, l'onglet actif.
  'tab.moveToSpace': TabId | undefined
  // Onglet à envoyer (par défaut, celui de la palette, sinon l'onglet actif)
  // et l'espace où il va (src/shared/tab-transfer.ts). go : on le suit,
  // la fenêtre passe à cet espace ; split : la vue partagée de l'onglet part
  // en entier, sinon il la quitte.
  'tab.sendToSpace': TabSendArg
  // Affiche un onglet de la fenêtre, dans son espace (« Y aller » de la
  // notice d'un onglet envoyé).
  'tab.reveal': TabId
  // Onglet à passer dans une nouvelle fenêtre, ou dans l'autre fenêtre normale
  // (PLU-137) ; par défaut, l'onglet actif. Il quitte sa vue partagée.
  'tab.moveToNewWindow': TabId | undefined
  'tab.moveToOtherWindow': TabId | undefined
  // Onglet dont couper ou rétablir le son ; par défaut, l'onglet actif.
  'tab.toggleMute': TabId | undefined
  // Coupe le son des autres onglets qui en jouent ; par défaut, de tous sauf l'onglet actif.
  'tab.muteOthers': TabId | undefined
  // Volume d'un onglet (PLU-96) ; par défaut, l'onglet actif. Monter ou
  // baisser le son de 10 %, ou le régler (curseur du mini-lecteur, molette
  // sur un haut-parleur) : un volume de 0 à 1, ou un pas (delta, de −1 à 1).
  // Régler le volume d'un onglet coupé rétablit son son.
  'tab.volumeUp': TabId | undefined
  'tab.volumeDown': TabId | undefined
  'tab.setVolume': { id?: TabId; volume: number } | { id?: TabId; delta: number }
  // Mini-lecteur de la barre (PLU-90) : lecture ou pause, piste précédente ou
  // suivante d'un onglet en son, et affichage de cet onglet (dans son espace).
  // Par défaut, l'onglet qu'affiche le lecteur.
  'media.playPause': TabId | undefined
  'media.previous': TabId | undefined
  'media.next': TabId | undefined
  'media.showTab': TabId | undefined
  // Retire une piste du mini-lecteur (PLU-97) jusqu'à ce qu'elle rejoue ou
  // que l'onglet change de page. Par défaut, celle qu'il affiche en grand.
  'media.dismiss': TabId | undefined
  // Met une piste de la liste du mini-lecteur en grand, à la place de celle
  // qu'il affiche (PLU-105). Par défaut, la première de la liste.
  'media.promote': TabId | undefined
  // Barre de temps du mini-lecteur : moment où aller dans la piste d'un
  // onglet (par défaut, celle qu'il affiche), en secondes.
  'media.seek': { id?: TabId; time: number }
  // Revenir au début de la piste, reculer ou avancer de 10 s.
  'media.restart': undefined
  'media.seekBackward': undefined
  'media.seekForward': undefined
  // Lecture aléatoire et répétition du site (PLU-103) : le lecteur clique le
  // bouton du site, qui passe à son état suivant. Par défaut, l'onglet
  // qu'affiche le lecteur.
  'media.shuffle': TabId | undefined
  'media.repeat': TabId | undefined
  // Menu du mini-lecteur (clic droit sur une piste), affiché par le main.
  'media.menu': TabId | undefined
  // Réunion (PLU-104) : couper ou rétablir le micro, la caméra, quitter la
  // réunion. Par défaut, la première réunion du lecteur.
  'media.toggleMicrophone': TabId | undefined
  'media.toggleCamera': TabId | undefined
  'media.hangUp': TabId | undefined
  // Ouvre la palette sur les onglets archivés.
  'archive.list': undefined
  // Onglet archivé à rouvrir, avec son historique.
  'archive.open': ArchivedTabId
  // Archive tout de suite les onglets non épinglés, sauf l'onglet actif (et
  // l'autre onglet de sa vue partagée).
  'archive.cleanTabs': undefined
  // Onglets inactifs (PLU-93, src/shared/tab-sleep.ts). Ouvre la palette sur
  // les délais de rangement des onglets en veille, comptés depuis leur mise
  // en veille.
  'archive.delay': undefined
  'archive.delay6h': undefined
  'archive.delay12h': undefined
  'archive.delay24h': undefined
  'archive.delay3d': undefined
  'archive.delay7d': undefined
  'archive.delay14d': undefined
  'archive.delay30d': undefined
  'archive.delayNever': undefined
  // « Annuler » de la notice des onglets tout juste rangés (TidyNotice.id) :
  // ils reviennent à leur place, dans leur espace.
  'archive.undoTidy': number
  // Ouvre la palette sur les délais de mise en veille des onglets inactifs.
  'sleep.delay': undefined
  'sleep.delay1h': undefined
  'sleep.delay3h': undefined
  'sleep.delay6h': undefined
  'sleep.delay12h': undefined
  'sleep.delay24h': undefined
  'sleep.delay3d': undefined
  'sleep.delayNever': undefined
  // Lien à ouvrir dans un nouvel onglet en arrière-plan, juste après l'onglet
  // actif, comme un Ctrl+clic (menu du clic droit).
  'tab.openLink': string
  // Adresse ou recherche à ouvrir dans un nouvel onglet affiché, juste après
  // l'onglet actif, auquel Ctrl+W ramène (palette, PLU-92).
  'tab.openNext': string
  // Lien à ouvrir en aperçu, dans une carte flottante au-dessus de la page,
  // sans créer d'onglet (comme « Peek » dans Arc) : Maj+clic, menu du clic droit.
  'preview.open': string
  // L'aperçu devient un onglet normal, sans recharger sa page.
  'preview.openInTab': undefined
  // Ferme l'aperçu (Échap, clic à côté).
  'preview.close': undefined
  // Ouvre la palette sur les onglets à afficher à côté de l'onglet actif.
  'split.with': undefined
  // Onglet à afficher à droite de l'onglet actif (vue partagée).
  'split.open': TabId
  // Onglet (id) glissé sur un autre (target), dans la barre ou sur la page
  // affichée : vue partagée avec l'onglet glissé du côté `side` (0 : à
  // gauche, 1 : à droite, par défaut). Si l'onglet visé fait déjà partie
  // d'une vue partagée, l'onglet glissé prend sa place.
  'split.merge': { id: TabId; target: TabId; side?: 0 | 1 }
  // Quitte la vue partagée d'un onglet (par défaut, de l'onglet actif) :
  // l'onglet actif reprend toute la place.
  'split.close': TabId | undefined
  // Inverse les deux pages de la vue partagée d'un onglet (par défaut, de
  // l'onglet actif) : celle de gauche passe à droite, chacune garde sa largeur.
  'split.swap': TabId | undefined
  // Donne le clavier à la page de gauche ou de droite de la vue partagée.
  'split.focusLeft': undefined
  'split.focusRight': undefined
  // Nouvelle part de la page de gauche, entre 0 et 1 (en tirant l'écart
  // entre les deux pages) ; le main la ramène entre ses limites.
  'split.resize': number
  // Ouvre une fenêtre privée : rien n'y est enregistré, et ses cookies, son
  // cache et le stockage des sites sont effacés à sa fermeture.
  'window.newPrivate': undefined
  // Texte saisi : une adresse ou, à défaut, une recherche.
  'navigation.go': string
  'navigation.back': undefined
  'navigation.forward': undefined
  'navigation.reload': undefined
  // Recharge la page en redemandant tous ses fichiers au serveur (PLU-115) ;
  // la seconde vide d'abord le cache du site, sans toucher à ses cookies.
  'navigation.reloadHard': undefined
  'navigation.clearSiteCache': undefined
  // Menu du clic droit sur le bouton Actualiser de la barre.
  'navigation.reloadMenu': undefined
  'navigation.stop': undefined
  // Page d'erreur de la page affichée (PLU-74) : « Rechercher « exemple.fr » »
  // pour un site introuvable, « Continuer vers ce site (dangereux) » pour un
  // certificat invalide (cet hôte et ce certificat, jusqu'à la fermeture de
  // Plume), « Attendre » pour une page qui ne répond plus.
  'page.searchAddress': undefined
  'page.proceedUnsafe': undefined
  'page.waitUnresponsive': undefined
  // Ouvre le code source de la page dans un nouvel onglet.
  'page.viewSource': undefined
  // Imprime la page affichée (boîte d'impression du système), ou l'enregistre
  // en PDF (boîte « Enregistrer sous », PLU-76). Seulement sur une page web :
  // ni onglet vide, ni Plume Mail.
  'page.print': undefined
  'page.savePdf': undefined
  // Ouvre ou ferme les outils de développement de la page ; avec un point de
  // la page (« Inspecter » au clic droit), les ouvre sur l'élément situé là.
  'page.inspect': { x: number; y: number } | undefined
  // Ouvre les outils de développement de la page sur la console, ou y passe
  // s'ils sont déjà ouverts.
  'devtools.console': undefined
  // Ouvre les outils de développement de la page et part à la sélection
  // d'un élément de la page (clic sur l'élément à inspecter).
  'devtools.inspectElement': undefined
  // Ouvre la palette sur les places des outils de développement.
  'devtools.dock': undefined
  'devtools.dockRight': undefined
  'devtools.dockBottom': undefined
  'devtools.dockWindow': undefined
  // Nouvelle taille des outils ancrés, en pixels (en tirant l'écart entre la
  // page et les outils) ; le main la ramène entre ses limites.
  'devtools.resize': number
  // Ouvre la barre de recherche dans la page de l'onglet actif, ou y redonne
  // le clavier si elle est déjà ouverte.
  'find.open': undefined
  // Résultat suivant ou précédent ; sans barre ouverte, l'ouvre.
  'find.next': undefined
  'find.previous': undefined
  // Texte saisi dans la barre de recherche : la recherche repart du début.
  'find.query': string
  // Ferme la barre de recherche de l'onglet actif et retire le surlignage.
  'find.close': undefined
  // Zoom de la page de l'onglet actif, par paliers (src/shared/zoom.ts), ou
  // retour à 100 %. Il est mémorisé pour le site de la page.
  'zoom.in': undefined
  'zoom.out': undefined
  'zoom.reset': undefined
  // Ouvre la palette, ou la ferme si elle est déjà ouverte.
  'palette.open': undefined
  // Ouvre la palette avec l'adresse de la page, prête à être modifiée.
  'palette.openAddress': undefined
  // Ce qu'ouvre Entrée sur une adresse ou une recherche (PLU-92) : la liste
  // des choix, puis un nouvel onglet ou l'onglet actuel.
  'palette.enter': undefined
  'palette.enterNewTab': undefined
  'palette.enterCurrentTab': undefined
  // Ouvre la page des paramètres, ou la ferme si elle est déjà ouverte.
  'settings.open': undefined
  'shortcuts.show': undefined
  // Prénom de la salutation de l'écran d'accueil (PLU-86, Paramètres >
  // Général) ; vide : aucun prénom.
  'settings.setFirstName': string
  // Accueil du matin (PLU-123, src/shared/day-opening.ts) : l'active ou le
  // coupe, ou le rejoue tout de suite.
  'dayOpening.toggle': undefined
  'dayOpening.replay': undefined
  // Ouvre les paramètres sur la section « À propos » : versions de Plume,
  // d'Electron et de Chromium.
  'app.about': undefined
  // Vérifie tout de suite si une nouvelle version de Plume est publiée, et
  // ouvre la section « À propos » pour en voir le résultat.
  'update.check': undefined
  // Mise à jour annoncée par la barre : redémarre Plume sur la mise à jour
  // prête, ou la télécharge (réglage « seulement prévenir ») ; sous macOS,
  // ouvre sa release dans un onglet, pour la télécharger à la main.
  'update.install': undefined
  // Notes d'une version, sur GitHub, dans un onglet : celle installée
  // (PLU-124), ou celle à venir (« upcoming », PLU-127), sans l'installer.
  'update.notes': 'upcoming' | undefined
  // Menu du clic droit sur la mise à jour annoncée par la barre (PLU-127).
  'update.menu': undefined
  // Active ou désactive l'installation automatique des mises à jour.
  'update.toggleAutoInstall': undefined
  // Passe du thème clair au sombre, ou l'inverse.
  'theme.toggle': undefined
  // Ouvre la palette sur les thèmes.
  'theme.choose': undefined
  'theme.light': undefined
  'theme.dark': undefined
  // Revient au thème de Windows.
  'theme.system': undefined
  // Ouvre la palette sur les styles des contrôles de la fenêtre.
  'windowControls.style': undefined
  // Style du système, ou style imposé (pour comparer depuis un autre système).
  'windowControls.styleAuto': undefined
  'windowControls.styleWindows': undefined
  'windowControls.styleMacos': undefined
  'windowControls.styleLinux': undefined
  // Ouvre la palette sur les moteurs de recherche.
  'search.engine': undefined
  'search.engineGoogle': undefined
  'search.engineDuckDuckGo': undefined
  'search.engineBing': undefined
  'search.engineQwant': undefined
  'search.engineEcosia': undefined
  // Texte à rechercher avec le moteur choisi, dans un nouvel onglet (menu du
  // clic droit sur une sélection) : même s'il ressemble à une adresse.
  'search.text': string
  // Active ou désactive la réouverture des onglets au démarrage.
  'session.toggleRestore': undefined
  // Active ou désactive le retour haptique du pavé tactile pendant un
  // glisser (PLU-100, macOS seulement).
  'trackpad.toggleHaptics': undefined
  // Fait de Plume le navigateur par défaut (PLU-75) : ouvre la page de Plume
  // dans les Paramètres de Windows, ou pose la question de macOS. Déjà par
  // défaut, ou hors version installée : ouvre la section « Général » des
  // paramètres, qui le dit.
  'defaultBrowser.set': undefined
  // Ouvre la page historique, ou la ferme si elle est déjà ouverte.
  'history.open': undefined
  // Ouvre la palette sur les périodes à effacer.
  'history.clear': undefined
  'history.clearHour': undefined
  'history.clearToday': undefined
  'history.clearAll': undefined
  // Page à retirer de l'historique (toutes ses visites).
  'history.deleteEntry': HistoryEntryId
  // Active ou désactive l'enregistrement des pages visitées.
  'history.toggleRecording': undefined
  // Ajoute la page de l'onglet actif aux favoris, ou l'en retire si elle y est déjà.
  'bookmark.toggle': undefined
  // Ouvre le panneau Favoris (grille et dossiers), ou le ferme s'il est déjà ouvert.
  'bookmark.list': undefined
  // Favori à ouvrir : son onglet s'il est déjà ouvert, sinon un nouvel onglet.
  'bookmark.open': BookmarkId
  // Favori à ouvrir dans un nouvel onglet, même s'il en a déjà un (PLU-111).
  'bookmark.openNewTab': BookmarkId
  // Onglet glissé dans la grille des favoris, et sa position dans la grille
  // ou, s'il est lâché sur un dossier de la grille, dans ce dossier (folder).
  'bookmark.add': { tabId: TabId; index: number; folder?: BookmarkId }
  // Favori ou dossier à déplacer, la liste où il va (la grille, la racine ou
  // un dossier) et sa nouvelle position dans cette liste (0 : en premier).
  'bookmark.move': { id: BookmarkId; parent: BookmarkParent; index: number }
  // Favori ou dossier à épingler dans la grille, ou à en retirer (il reste
  // dans les favoris).
  'bookmark.togglePin': BookmarkId
  // Favori à retirer, à renommer ou dont l'adresse change ; par défaut, celui
  // de la page affichée. Renommer et changer l'adresse ouvrent la palette, qui
  // envoie ensuite bookmark.update.
  'bookmark.remove': BookmarkId | undefined
  'bookmark.rename': BookmarkId | undefined
  'bookmark.editUrl': BookmarkId | undefined
  // Nouveau nom ou nouvelle adresse d'un favori.
  'bookmark.update': { id: BookmarkId; title: string } | { id: BookmarkId; url: string }
  // Menu du clic droit sur un favori ou un dossier.
  'bookmark.menu': BookmarkId
  // Crée un dossier à la racine des favoris et ouvre la palette pour le nommer.
  'bookmark.newFolder': undefined
  // Crée un dossier dans ce dossier (null : à la racine, 'grid' : dans la
  // grille), sans le nommer : le panneau Favoris le renomme sur place.
  'bookmark.createFolder': BookmarkParent
  // Crée un dossier à la fin de la grille et ouvre la palette pour le nommer.
  'bookmark.newGridFolder': undefined
  // Dossier du panneau à ajouter à la grille ; sans dossier, la palette
  // propose de le choisir.
  'bookmark.pinFolder': BookmarkId | undefined
  // Favori (id) lâché au milieu d'un autre (target) : un dossier les réunit.
  'bookmark.group': { id: BookmarkId; target: BookmarkId }
  // Dossier de la grille à montrer sous sa tuile (barre horizontale), et la
  // place de la tuile dans la vue de la barre.
  'bookmark.showFolder': { id: BookmarkId; anchor: Bounds }
  // Ouvre la palette sur l'aperçu du rangement de la grille par site.
  'bookmark.tidyBySite': undefined
  // Site (domaine) dont les favoris de la grille rejoignent un dossier ; null : tous.
  'bookmark.groupBySite': string | null
  // Dossier à renommer (dans la palette) ou à supprimer avec son contenu.
  'bookmark.renameFolder': BookmarkId
  'bookmark.deleteFolder': BookmarkId
  // Dossier dont les favoris s'ouvrent dans de nouveaux onglets ; sans
  // dossier, la palette propose de le choisir.
  'bookmark.openFolder': BookmarkId | undefined
  // Ouvre la palette sur les navigateurs dont des favoris sont dans la
  // grille, pour les ranger dans leurs dossiers.
  'bookmark.tidyImported': undefined
  // Profil d'un autre navigateur (identifiant donné par le main) dont les
  // favoris de la grille rejoignent leurs dossiers.
  'bookmark.tidyFrom': string
  // Range tous les favoris de la grille dans un dossier, après confirmation.
  'bookmark.clearGrid': undefined
  // Ouvre la palette sur les profils des autres navigateurs du PC (Chrome,
  // Edge, Brave, Arc) et ce qu'on peut en importer.
  'import.browser': undefined
  // Profil à importer (identifiant donné par le main) et ce qu'on en importe.
  'import.run': { sourceId: string; content: ImportContent }
  // Ouvre la page des téléchargements, ou la ferme si elle est déjà ouverte.
  'download.list': undefined
  // Téléchargement visé ; par défaut (depuis la palette), le plus récent sur
  // lequel l'action est possible (src/shared/downloads.ts).
  'download.open': DownloadId | undefined
  'download.showInFolder': DownloadId | undefined
  'download.pause': DownloadId | undefined
  'download.resume': DownloadId | undefined
  'download.cancel': DownloadId | undefined
  // Téléchargement terminé à retirer de la liste (le fichier reste sur le disque).
  'download.remove': DownloadId
  // Retire de la liste tous les téléchargements terminés.
  'download.clearList': undefined
  // Ouvre le dossier de téléchargement dans l'Explorateur.
  'download.openFolder': undefined
  // Choisit le dossier de téléchargement (fenêtre de Windows).
  'download.chooseFolder': undefined
  // Active ou désactive « Toujours demander où enregistrer ».
  'download.toggleAsk': undefined
  // Ouvre les paramètres sur les autorisations du site de la page affichée.
  'permissions.site': undefined
  // Réponse à la demande d'autorisation affichée au-dessus de la page.
  'permissions.answer': { id: PermissionRequestId; answer: PermissionAnswer }
  // Change une autorisation d'un site (« ask » : oublier le choix mémorisé).
  'permissions.set': { origin: string; kind: PermissionKind; setting: PermissionSetting }
  // Oublie tous les choix mémorisés d'un site.
  'permissions.forgetSite': string
  // Ouvre le panneau du bloqueur de publicités sur le site de la page
  // affichée (clic sur le compteur de l'adresse).
  'adblock.site': undefined
  // Désactive le bloqueur sur le site de la page affichée ou, s'il l'est
  // déjà, lui rend le niveau global. La page se recharge.
  'adblock.toggleSite': undefined
  // Niveau particulier d'un site ; null : le site suit de nouveau le niveau
  // global. La page affichée se recharge si elle est sur ce site.
  'adblock.setSite': { site: string; level: AdblockLevel | null }
  // Ouvre la palette sur les niveaux du bloqueur.
  'adblock.level': undefined
  // Niveau global du bloqueur ; la page affichée se recharge.
  'adblock.levelOff': undefined
  'adblock.levelStandard': undefined
  'adblock.levelStrict': undefined
  // Coche ou décoche une liste de filtres d'un niveau.
  'adblock.setList': { level: BlockingLevel; list: FilterListId; enabled: boolean }
  // Remet les listes de chaque niveau comme au premier lancement.
  'adblock.resetLists': undefined
  // Télécharge tout de suite la dernière version des listes.
  'adblock.updateLists': undefined
  // Ouvre les paramètres sur la section « Confidentialité ».
  'adblock.settings': undefined
  // Ouvre les paramètres sur la section « Mots de passe ».
  'passwords.open': undefined
  // macOS : ouvre la même section, où est expliqué le remplissage depuis le
  // trousseau (menu du clic droit, src/main/context-menu.ts).
  'passwords.keychain': undefined
  // Ouvre la palette sur les comptes enregistrés du site affiché.
  'passwords.site': undefined
  // Remplit la page affichée avec ce compte de son site.
  'passwords.fill': PasswordId
  // Choix dans la liste posée sous un champ de connexion : un compte, ou null
  // pour le mot de passe fort proposé.
  'passwords.autofill': { id: number; choice: PasswordId | null }
  // Copie le mot de passe d'un compte (effacé du presse-papiers après 30 s).
  'passwords.copy': PasswordId
  // Nouvel identifiant et nouveau mot de passe d'un compte.
  'passwords.update': { id: PasswordId; username: string; password: string }
  'passwords.delete': PasswordId
  // Réponse à l'invite « Enregistrer le mot de passe ? ».
  'passwords.answer': { id: number; answer: PasswordPromptAnswer }
  // Retire un site de « Jamais pour ce site » : Plume proposera de nouveau
  // d'enregistrer ses mots de passe.
  'passwords.allowSite': string
  // Importe un fichier CSV exporté depuis Chrome, Brave ou Edge, ou exporte
  // les comptes au même format (après confirmation : le fichier est en clair).
  'passwords.import': undefined
  'passwords.export': undefined
  // Demander Windows Hello ou Touch ID avant de montrer un mot de passe (PLU-120).
  'passwords.toggleVerification': undefined
  // Ouvre les paramètres sur la section « Extensions ».
  'extensions.open': undefined
  // Ouvre le menu des extensions (bouton Extensions de la barre) : leurs
  // boutons d'action, à ouvrir ou à épingler dans la barre.
  'extensions.menu': undefined
  // Bouton d'action d'une extension (menu, icône épinglée) : ouvre sa popup,
  // ou lui signale le clic si elle n'en a pas.
  'extensions.activate': ExtensionId
  // Active ou désactive une extension du profil ; l'état est enregistré.
  'extensions.setEnabled': { id: ExtensionId; enabled: boolean }
  // Épingle l'icône d'une extension dans la barre, ou l'en retire.
  'extensions.setPinned': { id: ExtensionId; pinned: boolean }
  // Ouvre la page d'options d'une extension dans un nouvel onglet.
  'extensions.options': ExtensionId
  // Supprime une extension du profil, après confirmation.
  'extensions.remove': ExtensionId
  // Ouvre la palette pour saisir l'adresse d'une extension du Chrome Web Store.
  'extensions.install': undefined
  // Adresse d'une extension du store, ou son identifiant : elle est
  // téléchargée, puis installée après confirmation.
  'extensions.installFrom': string
  // Installe l'extension dont la page du store est affichée.
  'extensions.installThis': undefined
  // Ouvre le Chrome Web Store dans un nouvel onglet.
  'extensions.store': undefined
  // Cherche tout de suite les mises à jour des extensions du profil.
  'extensions.update': undefined
  // Ouvre le journal des installations d'extensions (store, palette, mises
  // à jour, PLU-107) dans l'éditeur de texte du système.
  'extensions.openLog': undefined
  // Masque la barre (onglets, navigation, adresse) ou la réaffiche.
  'bar.toggle': undefined
  // Nouvelle largeur de la barre latérale, en pixels (en tirant son bord).
  'bar.resize': number
  // Barre masquée : vrai la fait ressortir par-dessus la page (survol du
  // bord de la fenêtre), faux la range.
  'bar.peek': boolean
  // Ouvre la palette sur les positions des onglets.
  'bar.position': undefined
  'bar.positionLeft': undefined
  'bar.positionRight': undefined
  'bar.positionTop': undefined
  'bar.positionBottom': undefined
  // Espaces (src/shared/spaces.ts), comme dans Arc : des groupes d'onglets
  // du profil affiché.
  // Ouvre la palette pour nommer un nouvel espace, qui envoie ensuite space.create.
  'space.new': undefined
  // Nom du nouvel espace : il est créé dans le profil affiché et s'affiche,
  // puis la palette propose sa couleur.
  'space.create': string
  // Ouvre la palette sur les espaces du profil affiché.
  'space.list': undefined
  // Espace à afficher (au besoin, avec son profil).
  'space.activate': SpaceId
  // Espace suivant ou précédent du profil affiché, dans l'ordre de la barre
  // (glissement à deux doigts sur les onglets).
  'space.next': undefined
  'space.previous': undefined
  // Affiche le premier espace du profil, le deuxième… (Ctrl+1 à Ctrl+9).
  'space.go1': undefined
  'space.go2': undefined
  'space.go3': undefined
  'space.go4': undefined
  'space.go5': undefined
  'space.go6': undefined
  'space.go7': undefined
  'space.go8': undefined
  'space.go9': undefined
  // Ouvre la palette pour renommer l'espace affiché, qui envoie ensuite space.setName.
  'space.rename': undefined
  // Nouveau nom de l'espace affiché.
  'space.setName': string
  // Ouvre la palette sur les autres profils, vers lesquels déplacer l'espace affiché.
  'space.moveToProfile': undefined
  // Profil vers lequel déplacer l'espace affiché : il y passe en dernier, et
  // ses pages se rouvrent dans la session de ce profil.
  'space.move': ProfileId
  // Supprime l'espace affiché ; ses onglets rejoignent les onglets archivés.
  'space.delete': undefined
  // Ouvre la palette sur les couleurs de l'espace affiché (teinte du cadre) ;
  // chacune a sa commande (SpaceColorCommand).
  'space.color': undefined
  // Aperçu d'une couleur de l'espace affiché, dans cette fenêtre, sans rien
  // enregistrer (PLU-108) ; null : l'aperçu s'arrête.
  'space.previewColor': TintColor | null
  // Cercle de couleurs (PLU-118) : l'ouvre sur l'espace affiché, puis
  // enregistre la couleur choisie, personnalisée ou prête, pour cet espace.
  'space.customColor': undefined
  'space.setColor': { id: SpaceId; color: TintColor }
  // Onglets inactifs (PLU-93) : ouvre la palette sur la protection de
  // l'espace affiché.
  'space.protection': undefined
  // Protection d'un espace, par défaut de l'espace affiché : réglages
  // généraux, onglets jamais rangés, ou ni mis en veille ni rangés.
  'space.protectionNormal': SpaceId | undefined
  'space.protectionNoTidy': SpaceId | undefined
  'space.protectionNoSleep': SpaceId | undefined
  // Menu du clic droit sur un espace (sa pastille, son nom), au point donné
  // dans la vue de la barre.
  'space.menu': { id: SpaceId; x: number; y: number }
  // Profils (src/shared/spaces.ts) : une personne, ses comptes et ses
  // connexions ; chacun contient un ou plusieurs espaces.
  // Ouvre la palette pour nommer un nouveau profil, qui envoie ensuite profile.create.
  'profile.new': undefined
  // Nom du nouveau profil : il est créé avec ses propres connexions et un
  // premier espace, s'affiche, puis la palette propose sa couleur.
  'profile.create': string
  // Ouvre la palette sur les profils.
  'profile.list': undefined
  // Ouvre le menu des profils : à ce point de la barre (sous le nom du profil
  // affiché, en pixels dans la vue de la barre), ou sous la souris.
  'profile.menu': { x: number; y: number } | undefined
  // Profil à afficher, sur le dernier espace qu'on y a affiché.
  'profile.activate': ProfileId
  // Profil suivant ou précédent dans l'ordre de la barre (flèches ‹ › et
  // glissement à deux doigts sur le nom du profil).
  'profile.next': undefined
  'profile.previous': undefined
  // Ouvre la palette pour renommer le profil affiché, qui envoie ensuite profile.setName.
  'profile.rename': undefined
  // Nouveau nom du profil affiché (sa session ne change pas).
  'profile.setName': string
  // Ouvre la palette sur les couleurs du profil affiché (sa pastille) ;
  // chacune a sa commande (ProfileColorCommand).
  'profile.color': undefined
  // Aperçu d'une couleur du profil affiché, comme space.previewColor.
  'profile.previewColor': TintColor | null
  // Cercle de couleurs du profil affiché, comme pour l'espace.
  'profile.customColor': undefined
  'profile.setColor': { id: ProfileId; color: TintColor }
  // Supprime le profil affiché, après confirmation : ses espaces (leurs
  // onglets rejoignent les onglets archivés) et ses données de connexion.
  'profile.delete': undefined
  // Ouvre les paramètres sur la section « Profils ».
  'profile.settings': undefined
  // Bulle du bouton Apps (PLU-132) : l'ouvre, ou la ferme si elle l'est déjà.
  // Pas en navigation privée.
  'apps.open': undefined
  // Notes (src/main/notes/, PLU-131) : affiche Notes, ou la range si elle
  // l'est déjà. Pas en navigation privée.
  'notes.open': undefined
  // Affiche Notes sur une note neuve.
  'notes.new': undefined
  // Tâches (src/main/tasks/, PLU-135) : affiche Tâches, ou la range si elle
  // l'est déjà. Pas en navigation privée.
  'tasks.open': undefined
  // Affiche Tâches, le clavier dans la ligne d'ajout.
  'tasks.new': undefined
  // Dossier des fichiers de Notes et de Tâches (paramètres), un par ordinateur.
  'notes.chooseFolder': undefined
  // Note rapide (PLU-133) : ouvre la petite carte, ou la referme et la garde.
  // 'apps' : elle sort du bouton Apps. Pas en navigation privée.
  'notes.quick': 'apps' | undefined
  // Note à côté de la page (PLU-134) : la note rapide ouverte s'y pose, sinon
  // une note neuve s'y ouvre ; puis la détache, elle flotte de nouveau.
  'notes.split': undefined
  'notes.detach': undefined
  // Garde ce passage d'une page dans une note rapide, avec le lien de la page.
  'notes.keep': Passage
  // Affiche Notes sur cette note (« Gardé dans Notes · Ouvrir »).
  'notes.show': NoteId
  // Raccourci de la note rapide dans tout l'ordinateur ; '' le coupe.
  'notes.setQuickShortcut': string
  // Plume Mail (src/main/mail/) : ouvre l'onglet plume://mail, ou affiche
  // celui de la fenêtre s'il existe déjà. Pas en navigation privée.
  'mail.open': undefined
  // L'une des quatre boîtes de la boîte de réception (PLU-136), tous comptes réunis.
  'mail.openPrimary': undefined
  'mail.openPromotions': undefined
  'mail.openSocial': undefined
  'mail.openUpdates': undefined
  // Ajouter un compte : la palette propose Gmail ou Outlook (PLU-49).
  'mail.connect': undefined
  // Connecte un compte Gmail : la page de consentement de Google s'ouvre
  // dans un nouvel onglet. Sans identifiants du client, ouvre Paramètres > Mail.
  'mail.addAccount': undefined
  // De même pour un compte Outlook.com ou Microsoft 365, avec Microsoft (PLU-49).
  'mail.addOutlookAccount': undefined
  // Reconnecte un compte dont Google ou Microsoft a refusé le jeton.
  'mail.reconnect': MailAccountId
  // Retire un compte, après confirmation (son jeton est révoqué chez Google) ;
  // sans compte précisé, la palette propose de le choisir.
  'mail.removeAccount': MailAccountId | undefined
  // Nom court et couleur d'un compte (paramètres).
  'mail.renameAccount': { id: MailAccountId; name: string }
  'mail.colorAccount': { id: MailAccountId; color: SpaceColorId }
  // Signature des comptes (PLU-78) : ouvre Paramètres > Mail, où chaque
  // compte a la sienne ; l'enregistre (HTML nettoyé par le main, et si elle
  // s'ajoute aux réponses et transferts) ; la reprend de Gmail.
  'mail.signature': undefined
  'mail.setSignature': { id: MailAccountId; html: string; withReplies: boolean }
  'mail.importGmailSignature': MailAccountId
  // Recharge les fils affichés par Plume Mail.
  'mail.refresh': undefined
  // Images distantes des messages (PLU-66) : la palette propose les trois
  // choix ; pour les personnes à qui le compte a déjà écrit (par défaut),
  // toujours, ou toujours demander.
  'mail.remoteImages': undefined
  'mail.remoteImagesKnown': undefined
  'mail.remoteImagesAlways': undefined
  'mail.remoteImagesAsk': undefined
  // Oublie les expéditeurs dont les images s'affichent toujours.
  'mail.forgetImageSenders': undefined
  // Lignes de la liste de Plume Mail (PLU-64) : la palette propose les deux
  // choix ; par sujet (une ligne par conversation sur un objet) ou par
  // personne (une ligne par correspondant ou groupe, comme Messenger).
  'mail.grouping': undefined
  'mail.groupBySubject': undefined
  'mail.groupByPeople': undefined
  // Nouveau mail (PLU-68) : son à la réception (activé par défaut), son aussi
  // pour les lettres d'information (désactivé), notification du système
  // (désactivée).
  'mail.toggleSound': undefined
  'mail.toggleNewsletterSound': undefined
  'mail.toggleNotifications': undefined
  // Bouton Apps dans la barre (PLU-132), avec la pastille des mails non lus :
  // affiché par défaut. L'identifiant date de l'icône Mail (PLU-69).
  'mail.toggleBarIcon': undefined
  // Ouvre les paramètres sur la section « Mail ».
  'mail.settings': undefined
  // Ouvre le journal de Plume Mail (erreurs de Google et nouveaux essais,
  // PLU-70) dans l'éditeur de texte du système.
  'mail.openLog': undefined
  // Efface les mails gardés sur le PC (PLU-141) ; rien ne change chez les services.
  'mail.clearCache': undefined
  // ID client et code secret du client OAuth (Google Cloud), enregistrés chiffrés.
  'mail.setClient': { clientId: string; clientSecret: string }
  // ID d'application de Microsoft Entra (Outlook, PLU-49), enregistré chiffré.
  'mail.setOutlookClient': { clientId: string }
  // Nouveau message : ouvre Plume Mail (ou l'affiche) sur un message vide.
  'mail.compose': undefined
  // Commandes de la page de Plume Mail affichée, sur le fil choisi (ou les
  // fils sélectionnés) : comme les touches E, #, Maj+U, S, R, A et F de la
  // page. Proposées seulement quand l'onglet Plume Mail est affiché.
  'mail.archive': undefined
  'mail.trash': undefined
  'mail.restore': undefined
  'mail.toggleRead': undefined
  'mail.toggleStar': undefined
  'mail.reply': undefined
  'mail.replyAll': undefined
  'mail.forward': undefined
  // Classer le fil choisi dans un dossier (PLU-89) : le sélecteur de
  // dossiers de la page, comme V.
  'mail.fileTo': undefined
  // Se désabonner de la lettre d'information ouverte (PLU-79), après confirmation.
  'mail.unsubscribe': undefined
  // Déplie ou replie la colonne des comptes et des boîtes de la page de
  // Plume Mail affichée (rail étroit par défaut, PLU-61), comme Ctrl+Maj+B
  // dans la page.
  'mail.toggleNav': undefined
}

export type CommandId = keyof CommandArgs

// Arguments à passer pour lancer une commande : rien si elle n'en attend pas,
// et une erreur de compilation si on oublie un argument obligatoire.
export type CommandRunArgs<Id extends CommandId> = undefined extends CommandArgs[Id]
  ? [arg?: CommandArgs[Id]]
  : [arg: CommandArgs[Id]]

// Listes de choix que la palette peut afficher : une commande « menu » (comme
// « Position des onglets ») ouvre la palette sur les commandes de sa liste.
export type PaletteMenu =
  | 'tabPosition'
  | 'spaceColor'
  | 'profileColor'
  | 'theme'
  | 'windowControlsStyle'
  | 'searchEngine'
  | 'historyClear'
  | 'sleepDelay'
  | 'tidyDelay'
  | 'spaceProtection'
  | 'adblockLevel'
  | 'devToolsDock'
  | 'mailGrouping'
  | 'mailRemoteImages'
  | 'paletteEnter'

// Commande qui fait partie d'une liste de choix, avec la valeur qu'elle choisit :
// la palette s'en sert pour marquer le choix actuel.
export type CommandChoice =
  | { menu: 'tabPosition'; value: TabPosition }
  | { menu: 'spaceColor'; value: SpaceColorId }
  | { menu: 'profileColor'; value: SpaceColorId }
  | { menu: 'theme'; value: ThemeSetting }
  | { menu: 'windowControlsStyle'; value: WindowControlsSetting }
  | { menu: 'searchEngine'; value: SearchEngineId }
  | { menu: 'historyClear'; value: HistoryClearPeriod }
  | { menu: 'sleepDelay'; value: SleepDelay }
  | { menu: 'tidyDelay'; value: TidyDelay }
  | { menu: 'spaceProtection'; value: SpaceProtection }
  | { menu: 'adblockLevel'; value: AdblockLevel }
  | { menu: 'devToolsDock'; value: DevToolsDock }
  | { menu: 'mailGrouping'; value: MailGrouping }
  | { menu: 'mailRemoteImages'; value: MailRemoteImages }
  | { menu: 'paletteEnter'; value: PaletteEnter }

export interface CommandInfo {
  // Nom affiché à l'utilisateur (infobulles, palette).
  label: string
  // Noms courants de la commande, en plus de son libellé (« maj » pour
  // « Rechercher les mises à jour »). Taper l'un d'eux dans la palette la place
  // avant la recherche web (src/renderer/palette-ranking.ts) : seulement ce
  // qu'on tape pour l'ouvrir, jamais un mot qu'on chercherait sur le web.
  names?: readonly string[]
  // Autres mots qui permettront de trouver la commande dans la palette.
  keywords: readonly string[]
  // Raccourcis clavier ; le premier est celui qu'on affiche.
  // Seules les commandes sans argument obligatoire peuvent en avoir.
  shortcuts: readonly Shortcut[]
  // Raccourcis sous macOS, à la place des précédents, quand ceux-ci y sont
  // déjà pris par le système (Cmd+H masque l'application, Option+flèche
  // déplace le curseur d'un mot). Ceux de Safari et de Chrome sur Mac.
  macShortcuts?: readonly Shortcut[]
  // Vrai si maintenir le raccourci répète la commande (Ctrl+Tab fait défiler
  // les onglets) ; sinon elle n'agit qu'une fois (Ctrl+W ne ferme qu'un onglet).
  repeatable?: boolean
  // Vrai si la commande n'est pas proposée telle quelle dans la palette : elle
  // attend un argument (la palette la propose alors sous une autre forme, comme
  // un onglet ou une adresse) ou n'a pas de sens depuis la palette elle-même.
  hiddenInPalette?: boolean
  // Vrai si la commande n'a de sens que sous macOS : ailleurs, ni la palette
  // ni les paramètres ne la montrent.
  macOnly?: boolean
  // Choix d'une liste de la palette. Sans texte saisi, la palette ne le montre
  // que dans sa liste ; une recherche le trouve partout.
  choice?: CommandChoice
}

// Une entrée par couleur de la liste, sous le nom de sa commande :
// colorCommands('space', …) donne space.colorGray, space.colorSlate… Le main
// (ses actions) et la palette (ses icônes) s'en servent aussi.
export function colorCommands<Scope extends 'space' | 'profile', Value>(
  scope: Scope,
  valueOf: (color: SpaceColorId) => Value
): Record<`${Scope}.color${Capitalize<SpaceColorId>}`, Value> {
  return Object.fromEntries(
    SPACE_COLOR_IDS.map((color) => [
      `${scope}.color${color.charAt(0).toUpperCase()}${color.slice(1)}`,
      valueOf(color)
    ])
  ) as Record<`${Scope}.color${Capitalize<SpaceColorId>}`, Value>
}

// Nom courant d'une couleur (« bleu » pour Bleuet), puis ses autres mots.
function colorKeywords(color: SpaceColorId): string[] {
  const { common, keywords } = SPACE_COLORS[color]
  return common === undefined ? [...keywords] : [common, ...keywords]
}

export const COMMANDS: Readonly<Record<CommandId, CommandInfo>> = {
  'tab.new': {
    label: 'Nouvel onglet',
    keywords: ['ouvrir', 'créer', 'ajouter', 'tab', 'adresse', 'recherche'],
    shortcuts: ['CmdOrCtrl+T']
  },
  'tab.close': {
    label: 'Fermer l’onglet',
    keywords: ['supprimer', 'quitter', 'tab'],
    shortcuts: ['CmdOrCtrl+W']
  },
  // Chaque Ctrl+Maj+T rouvre l'onglet fermé juste avant : on remonte ainsi
  // les fermetures une à une. Maintenir la touche n'en rouvre qu'un.
  'tab.reopenClosed': {
    label: 'Rouvrir l’onglet fermé',
    keywords: ['fermé', 'récent', 'restaurer', 'annuler', 'dernier', 'tab'],
    shortcuts: ['CmdOrCtrl+Shift+T']
  },
  'tab.activate': {
    label: 'Aller à l’onglet',
    keywords: ['changer', 'afficher', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'tab.next': {
    label: 'Onglet suivant',
    keywords: ['changer', 'basculer', 'tab'],
    shortcuts: ['Ctrl+Tab', 'Ctrl+PageDown'],
    repeatable: true
  },
  'tab.previous': {
    label: 'Onglet précédent',
    keywords: ['changer', 'basculer', 'tab'],
    shortcuts: ['Ctrl+Shift+Tab', 'Ctrl+PageUp'],
    repeatable: true
  },
  'tab.move': {
    label: 'Déplacer l’onglet',
    keywords: ['réordonner', 'glisser', 'ranger', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'tab.menu': {
    label: 'Menu de l’onglet',
    keywords: ['onglet', 'clic droit', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Comme dans Arc : l'onglet épinglé passe en haut de la barre, survit au
  // redémarrage et n'est pas fermé par Ctrl+W.
  'tab.togglePin': {
    label: 'Épingler / Désépingler l’onglet',
    keywords: ['épingle', 'fixer', 'garder', 'retirer', 'tab'],
    shortcuts: []
  },
  // Comme dans Arc : l'onglet change d'espace, sa page telle quelle.
  'tab.moveToSpace': {
    label: 'Envoyer l’onglet vers l’espace…',
    keywords: ['espace', 'déplacer', 'envoyer', 'ranger', 'transférer', 'space', 'tab'],
    shortcuts: []
  },
  'tab.sendToSpace': {
    label: 'Envoyer vers l’espace',
    keywords: ['espace', 'déplacer', 'envoyer', 'space', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'tab.reveal': {
    label: 'Y aller',
    keywords: ['espace', 'onglet', 'afficher', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Le glisser hors de Plume, sans la souris (PLU-137).
  'tab.moveToNewWindow': {
    label: 'Déplacer l’onglet dans une nouvelle fenêtre',
    names: ['nouvelle fenêtre'],
    keywords: ['fenêtre', 'détacher', 'sortir', 'séparer', 'écran', 'window', 'tab'],
    shortcuts: []
  },
  'tab.moveToOtherWindow': {
    label: 'Déplacer l’onglet dans l’autre fenêtre',
    names: ['autre fenêtre'],
    keywords: ['fenêtre', 'rejoindre', 'remettre', 'réunir', 'écran', 'window', 'tab'],
    shortcuts: []
  },
  // Comme dans Firefox : Ctrl+M. Sous macOS, Cmd+M réduit la fenêtre : pas de
  // raccourci, la commande reste dans la palette, le menu de l'onglet et la barre.
  'tab.toggleMute': {
    label: 'Couper / Rétablir le son de l’onglet',
    keywords: ['son', 'muet', 'silence', 'audio', 'volume', 'bruit', 'haut-parleur', 'tab'],
    shortcuts: ['CmdOrCtrl+M'],
    macShortcuts: []
  },
  'tab.muteOthers': {
    label: 'Couper le son des autres onglets',
    keywords: ['son', 'muet', 'silence', 'audio', 'volume', 'bruit', 'tous', 'tab'],
    shortcuts: []
  },
  // Volume de l'onglet (PLU-96), par pas de 10 % : sans raccourci, les
  // touches de volume du clavier réglant déjà celui de Windows.
  'tab.volumeUp': {
    label: 'Monter le son de l’onglet',
    keywords: ['son', 'volume', 'audio', 'plus', 'fort', 'augmenter', 'monter', 'tab'],
    shortcuts: []
  },
  'tab.volumeDown': {
    label: 'Baisser le son de l’onglet',
    keywords: ['son', 'volume', 'audio', 'moins', 'doux', 'diminuer', 'baisser', 'tab'],
    shortcuts: []
  },
  'tab.setVolume': {
    label: 'Régler le volume de l’onglet',
    keywords: ['son', 'volume', 'audio', 'curseur', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Mini-lecteur (PLU-90) : la palette les propose dès qu'un onglet joue du
  // son, quel que soit son espace. Les touches multimédia du clavier sont
  // gérées par Chromium lui-même (voir README).
  'media.playPause': {
    label: 'Lecture / pause',
    keywords: ['musique', 'son', 'vidéo', 'lecteur', 'jouer', 'reprendre', 'pause', 'play'],
    shortcuts: []
  },
  'media.previous': {
    label: 'Piste précédente',
    keywords: ['musique', 'lecteur', 'morceau', 'chanson', 'vidéo', 'avant', 'previous'],
    shortcuts: []
  },
  'media.next': {
    label: 'Piste suivante',
    keywords: ['musique', 'lecteur', 'morceau', 'chanson', 'vidéo', 'après', 'passer', 'next'],
    shortcuts: []
  },
  'media.showTab': {
    label: 'Aller à l’onglet qui joue',
    keywords: ['musique', 'son', 'lecteur', 'audio', 'vidéo', 'afficher', 'onglet', 'tab'],
    shortcuts: []
  },
  'media.dismiss': {
    label: 'Retirer la piste du lecteur',
    keywords: ['musique', 'son', 'lecteur', 'vidéo', 'enlever', 'masquer', 'fermer', 'retirer'],
    shortcuts: []
  },
  'media.promote': {
    label: 'Mettre ce son en grand dans le lecteur',
    keywords: ['lecteur', 'son', 'musique', 'principal', 'piste', 'grand', 'vidéo'],
    shortcuts: []
  },
  'media.seek': {
    label: 'Aller à ce moment de la piste',
    keywords: ['lecteur', 'temps', 'position', 'barre'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'media.restart': {
    label: 'Revenir au début de la piste',
    keywords: ['musique', 'vidéo', 'lecteur', 'recommencer', 'début', 'zéro', 'rejouer'],
    shortcuts: []
  },
  'media.seekBackward': {
    label: 'Reculer de 10 secondes',
    keywords: ['musique', 'vidéo', 'lecteur', 'retour', 'arrière', 'temps', 'rewind'],
    shortcuts: []
  },
  'media.seekForward': {
    label: 'Avancer de 10 secondes',
    keywords: ['musique', 'vidéo', 'lecteur', 'avance', 'avant', 'temps', 'forward'],
    shortcuts: []
  },
  'media.shuffle': {
    label: 'Lecture aléatoire',
    keywords: ['musique', 'lecteur', 'aléatoire', 'mélanger', 'hasard', 'intelligente', 'shuffle'],
    shortcuts: []
  },
  'media.repeat': {
    label: 'Répétition',
    keywords: ['musique', 'lecteur', 'répéter', 'boucle', 'titre', 'playlist', 'repeat', 'loop'],
    shortcuts: []
  },
  'media.menu': {
    label: 'Menu du lecteur',
    keywords: ['lecteur', 'musique', 'clic droit'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Réunion (PLU-104) : les raccourcis de Teams (Ctrl+Maj+M, Ctrl+Maj+O),
  // avec Alt en plus, Plume prenant déjà les deux premiers (Plume Mail,
  // favoris). Quitter la réunion n'a pas de raccourci : pas de départ par
  // erreur.
  'media.toggleMicrophone': {
    label: 'Couper / rétablir le micro de la réunion',
    keywords: ['réunion', 'appel', 'visio', 'micro', 'microphone', 'muet', 'son', 'mute', 'teams'],
    shortcuts: ['CmdOrCtrl+Shift+Alt+M']
  },
  'media.toggleCamera': {
    label: 'Couper / rétablir la caméra de la réunion',
    keywords: ['réunion', 'appel', 'visio', 'caméra', 'vidéo', 'webcam', 'image', 'camera'],
    shortcuts: ['CmdOrCtrl+Shift+Alt+O']
  },
  'media.hangUp': {
    label: 'Quitter la réunion',
    keywords: ['réunion', 'appel', 'visio', 'raccrocher', 'partir', 'terminer', 'hang up'],
    shortcuts: []
  },
  // Archivage des onglets, comme dans Arc : la barre reste propre toute seule.
  'archive.list': {
    label: 'Onglets archivés',
    keywords: ['archive', 'archiver', 'rangés', 'anciens', 'inactifs', 'retrouver', 'tab'],
    shortcuts: []
  },
  'archive.open': {
    label: 'Rouvrir l’onglet archivé',
    keywords: ['archive', 'restaurer', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'archive.cleanTabs': {
    label: 'Nettoyer les onglets',
    keywords: ['archiver', 'ranger', 'fermer', 'tout', 'vider', 'barre', 'propre', 'tab'],
    shortcuts: []
  },
  // Onglets inactifs (PLU-93) : d'abord mis en veille (page déchargée de la
  // mémoire, onglet grisé), puis rangés bien plus tard. Délais en temps
  // d'usage : Plume fermé ou PC éteint, ils ne comptent pas.
  // Onglets inactifs (PLU-93) : d'abord mis en veille (page déchargée de la
  // mémoire, onglet grisé), puis rangés bien plus tard. Délais en temps
  // d'usage : Plume fermé ou PC éteint, ils ne comptent pas.
  'archive.delay': {
    label: 'Rangement des onglets en veille',
    keywords: ['délai', 'inactifs', 'archiver', 'archivage', 'nettoyer', 'jours', 'paramètres'],
    shortcuts: []
  },
  'archive.delay6h': {
    label: 'Ranger les onglets en veille après 6 heures',
    keywords: ['archivage', 'archiver', 'délai', 'inactifs'],
    shortcuts: [],
    choice: { menu: 'tidyDelay', value: '6h' }
  },
  'archive.delay12h': {
    label: 'Ranger les onglets en veille après 12 heures',
    keywords: ['archivage', 'archiver', 'délai', 'inactifs'],
    shortcuts: [],
    choice: { menu: 'tidyDelay', value: '12h' }
  },
  'archive.delay24h': {
    label: 'Ranger les onglets en veille après 24 heures',
    keywords: ['archivage', 'archiver', 'délai', 'inactifs', 'jour'],
    shortcuts: [],
    choice: { menu: 'tidyDelay', value: '24h' }
  },
  'archive.delay3d': {
    label: 'Ranger les onglets en veille après 3 jours',
    keywords: ['archivage', 'archiver', 'délai', 'inactifs'],
    shortcuts: [],
    choice: { menu: 'tidyDelay', value: '3d' }
  },
  'archive.delay7d': {
    label: 'Ranger les onglets en veille après 7 jours',
    keywords: ['archivage', 'archiver', 'délai', 'inactifs', 'semaine'],
    shortcuts: [],
    choice: { menu: 'tidyDelay', value: '7d' }
  },
  'archive.delay14d': {
    label: 'Ranger les onglets en veille après 14 jours',
    keywords: ['archivage', 'archiver', 'délai', 'inactifs', 'semaines'],
    shortcuts: [],
    choice: { menu: 'tidyDelay', value: '14d' }
  },
  'archive.delay30d': {
    label: 'Ranger les onglets en veille après 30 jours',
    keywords: ['archivage', 'archiver', 'délai', 'inactifs', 'mois'],
    shortcuts: [],
    choice: { menu: 'tidyDelay', value: '30d' }
  },
  'archive.delayNever': {
    label: 'Ne jamais ranger les onglets',
    keywords: ['archivage', 'archiver', 'délai', 'désactiver', 'jamais'],
    shortcuts: [],
    choice: { menu: 'tidyDelay', value: 'never' }
  },
  'archive.undoTidy': {
    label: 'Remettre les onglets rangés',
    keywords: ['annuler', 'archive', 'restaurer', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'sleep.delay': {
    label: 'Mise en veille des onglets inactifs',
    keywords: ['veille', 'inactifs', 'mémoire', 'décharger', 'délai', 'heures', 'paramètres'],
    shortcuts: []
  },
  'sleep.delay1h': {
    label: 'Mettre en veille les onglets après 1 heure',
    keywords: ['veille', 'délai', 'inactifs', 'mémoire'],
    shortcuts: [],
    choice: { menu: 'sleepDelay', value: '1h' }
  },
  'sleep.delay3h': {
    label: 'Mettre en veille les onglets après 3 heures',
    keywords: ['veille', 'délai', 'inactifs', 'mémoire'],
    shortcuts: [],
    choice: { menu: 'sleepDelay', value: '3h' }
  },
  'sleep.delay6h': {
    label: 'Mettre en veille les onglets après 6 heures',
    keywords: ['veille', 'délai', 'inactifs', 'mémoire'],
    shortcuts: [],
    choice: { menu: 'sleepDelay', value: '6h' }
  },
  'sleep.delay12h': {
    label: 'Mettre en veille les onglets après 12 heures',
    keywords: ['veille', 'délai', 'inactifs', 'mémoire'],
    shortcuts: [],
    choice: { menu: 'sleepDelay', value: '12h' }
  },
  'sleep.delay24h': {
    label: 'Mettre en veille les onglets après 24 heures',
    keywords: ['veille', 'délai', 'inactifs', 'mémoire', 'jour'],
    shortcuts: [],
    choice: { menu: 'sleepDelay', value: '24h' }
  },
  'sleep.delay3d': {
    label: 'Mettre en veille les onglets après 3 jours',
    keywords: ['veille', 'délai', 'inactifs', 'mémoire'],
    shortcuts: [],
    choice: { menu: 'sleepDelay', value: '3d' }
  },
  'sleep.delayNever': {
    label: 'Ne jamais mettre en veille les onglets',
    keywords: ['veille', 'délai', 'désactiver', 'jamais', 'mémoire'],
    shortcuts: [],
    choice: { menu: 'sleepDelay', value: 'never' }
  },
  'tab.openLink': {
    label: 'Ouvrir le lien dans un nouvel onglet',
    keywords: ['lien', 'arrière-plan', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'tab.openNext': {
    label: 'Ouvrir dans un nouvel onglet',
    keywords: ['adresse', 'recherche', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Aperçu d'un lien, comme « Peek » dans Arc. Échap le ferme : cette touche
  // n'est pas un raccourci du registre, que toute interface intercepterait
  // (la palette, la recherche s'en servent déjà) ; seul l'aperçu y réagit.
  'preview.open': {
    label: 'Aperçu du lien',
    keywords: ['peek', 'lien', 'flottant', "coup d'œil"],
    shortcuts: [],
    hiddenInPalette: true
  },
  'preview.openInTab': {
    label: 'Ouvrir l’aperçu dans un onglet',
    keywords: ['peek', 'aperçu', 'lien', 'garder', 'agrandir', 'tab'],
    shortcuts: []
  },
  'preview.close': {
    label: 'Fermer l’aperçu',
    keywords: ['peek', 'aperçu', 'lien'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Vue partagée, comme dans Arc : deux onglets côte à côte dans la fenêtre.
  'split.with': {
    label: 'Diviser la vue avec…',
    keywords: [
      'vue partagée',
      'split',
      'côte à côte',
      'écran partagé',
      'deux onglets',
      'panneau',
      'tab'
    ],
    shortcuts: []
  },
  'split.open': {
    label: 'Diviser la vue avec l’onglet',
    keywords: ['vue partagée', 'split', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Comme dans Arc : un onglet glissé sur un autre dans la barre, ou sur la page.
  'split.merge': {
    label: 'Diviser la vue avec l’onglet glissé',
    keywords: ['vue partagée', 'split', 'glisser', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'split.close': {
    label: 'Quitter la vue partagée',
    keywords: ['fermer', 'split', 'côte à côte', 'écran partagé', 'panneau', 'tab'],
    shortcuts: []
  },
  // Comme glisser un onglet de la vue partagée de l'autre côté de son cadre.
  'split.swap': {
    label: 'Inverser les pages de la vue partagée',
    keywords: ['échanger', 'permuter', 'gauche', 'droite', 'côté', 'vue partagée', 'split'],
    shortcuts: []
  },
  'split.focusLeft': {
    label: 'Panneau de gauche',
    keywords: ['vue partagée', 'split', 'aller', 'changer', 'basculer', 'page'],
    shortcuts: ['CmdOrCtrl+Alt+ArrowLeft']
  },
  'split.focusRight': {
    label: 'Panneau de droite',
    keywords: ['vue partagée', 'split', 'aller', 'changer', 'basculer', 'page'],
    shortcuts: ['CmdOrCtrl+Alt+ArrowRight']
  },
  'split.resize': {
    label: 'Redimensionner la vue partagée',
    keywords: ['largeur', 'taille', 'séparateur'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'window.newPrivate': {
    label: 'Nouvelle fenêtre privée',
    names: ['fenêtre privée', 'navigation privée'],
    keywords: [
      'navigation privée',
      'incognito',
      'inprivate',
      'anonyme',
      'confidentialité',
      'cookies',
      'historique'
    ],
    shortcuts: ['CmdOrCtrl+Shift+N']
  },
  'navigation.go': {
    label: 'Ouvrir une adresse ou rechercher',
    keywords: ['aller', 'naviguer', 'url', 'recherche', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'navigation.back': {
    label: 'Page précédente',
    keywords: ['retour', 'arrière', 'historique'],
    shortcuts: ['Alt+ArrowLeft'],
    macShortcuts: ['CmdOrCtrl+[']
  },
  'navigation.forward': {
    label: 'Page suivante',
    keywords: ['avancer', 'avant', 'historique'],
    shortcuts: ['Alt+ArrowRight'],
    macShortcuts: ['CmdOrCtrl+]']
  },
  'navigation.reload': {
    label: 'Recharger la page',
    keywords: ['actualiser', 'rafraîchir'],
    shortcuts: ['CmdOrCtrl+R', 'F5']
  },
  // Les raccourcis de Chrome. Sous macOS, Ctrl+F5 appartient au système (il
  // donne le clavier à la barre d'outils de la fenêtre).
  'navigation.reloadHard': {
    label: 'Recharger sans le cache',
    keywords: ['actualiser', 'rafraîchir', 'forcer', 'cache', 'vider', 'hard reload', 'page'],
    shortcuts: ['CmdOrCtrl+Shift+R', 'Ctrl+F5', 'Shift+F5'],
    macShortcuts: ['CmdOrCtrl+Shift+R', 'Shift+F5']
  },
  'navigation.clearSiteCache': {
    label: 'Vider le cache du site et recharger',
    keywords: ['actualiser', 'effacer', 'forcer', 'nettoyer', 'hard reload', 'page'],
    shortcuts: []
  },
  'navigation.reloadMenu': {
    label: 'Menu du bouton Actualiser',
    keywords: ['recharger', 'cache', 'clic droit'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'navigation.stop': {
    label: 'Arrêter le chargement',
    keywords: ['stop', 'annuler'],
    shortcuts: []
  },
  // Boutons de la page d'erreur : ils n'agissent que sur la page qu'elle
  // couvre. Continuer malgré un certificat invalide reste volontairement
  // hors de la palette : on ne le fait qu'en connaissance de cause, depuis
  // les détails de la page d'erreur.
  'page.searchAddress': {
    label: 'Rechercher l’adresse introuvable',
    keywords: ['erreur', 'introuvable', 'recherche'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'page.proceedUnsafe': {
    label: 'Continuer vers ce site (dangereux)',
    keywords: ['certificat', 'erreur', 'non sécurisé'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'page.waitUnresponsive': {
    label: 'Attendre que la page réponde',
    keywords: ['erreur', 'bloquée', 'figée'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'page.viewSource': {
    label: 'Afficher le code source',
    keywords: ['source', 'html', 'développeur', 'page'],
    shortcuts: ['CmdOrCtrl+U']
  },
  // Comme dans Chrome, Ctrl+P (Cmd+P sous macOS) imprime ; Electron n'a pas
  // l'aperçu de Chrome : c'est la boîte d'impression du système qui s'ouvre.
  // Sous Windows, l'imprimante « Microsoft Print to PDF » y enregistre aussi
  // un PDF.
  'page.print': {
    label: 'Imprimer…',
    names: ['imprimer'],
    keywords: ['impression', 'imprimante', 'papier', 'pdf', 'page'],
    shortcuts: ['CmdOrCtrl+P']
  },
  'page.savePdf': {
    label: 'Enregistrer la page en PDF…',
    keywords: ['pdf', 'exporter', 'sauvegarder', 'fichier', 'imprimer', 'document', 'page'],
    shortcuts: []
  },
  // Outils de développement, comme dans Chrome : F12 et Ctrl+Maj+I les
  // ouvrent ou les ferment, Ctrl+Maj+J sur la console, Ctrl+Maj+C pour
  // désigner un élément de la page. Sous macOS, Cmd remplace Ctrl.
  'page.inspect': {
    label: 'Outils de développement',
    names: ['devtools'],
    keywords: ['inspecter', 'devtools', 'console', 'développeur', 'élément', 'page'],
    shortcuts: ['F12', 'CmdOrCtrl+Shift+I']
  },
  'devtools.console': {
    label: 'Console JavaScript',
    keywords: ['outils de développement', 'devtools', 'développeur', 'javascript', 'page'],
    shortcuts: ['CmdOrCtrl+Shift+J']
  },
  'devtools.inspectElement': {
    label: 'Inspecter un élément de la page',
    keywords: ['outils de développement', 'devtools', 'sélectionner', 'développeur', 'html'],
    shortcuts: ['CmdOrCtrl+Shift+C']
  },
  'devtools.dock': {
    label: 'Position des outils de développement',
    keywords: ['devtools', 'ancrer', 'droite', 'bas', 'fenêtre', 'développeur'],
    shortcuts: []
  },
  'devtools.dockRight': {
    label: 'Outils de développement à droite',
    keywords: ['devtools', 'ancrer', 'position', 'côté', 'développeur'],
    shortcuts: [],
    choice: { menu: 'devToolsDock', value: 'right' }
  },
  'devtools.dockBottom': {
    label: 'Outils de développement en bas',
    keywords: ['devtools', 'ancrer', 'position', 'dessous', 'développeur'],
    shortcuts: [],
    choice: { menu: 'devToolsDock', value: 'bottom' }
  },
  'devtools.dockWindow': {
    label: 'Outils de développement dans une fenêtre',
    keywords: ['devtools', 'détacher', 'séparée', 'position', 'développeur'],
    shortcuts: [],
    choice: { menu: 'devToolsDock', value: 'window' }
  },
  'devtools.resize': {
    label: 'Redimensionner les outils de développement',
    keywords: ['largeur', 'hauteur', 'taille', 'séparateur', 'devtools'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'find.open': {
    label: 'Rechercher dans la page',
    keywords: ['chercher', 'trouver', 'texte', 'mot', 'occurrence', 'page'],
    shortcuts: ['CmdOrCtrl+F']
  },
  // Suivant, précédent et fermer agissent sur la barre de recherche : ils
  // n'ont pas de sens depuis la palette, qui la recouvrirait.
  'find.next': {
    label: 'Résultat suivant',
    keywords: ['rechercher', 'trouver', 'page'],
    shortcuts: ['F3'],
    repeatable: true,
    hiddenInPalette: true
  },
  'find.previous': {
    label: 'Résultat précédent',
    keywords: ['rechercher', 'trouver', 'page'],
    shortcuts: ['Shift+F3'],
    repeatable: true,
    hiddenInPalette: true
  },
  'find.query': {
    label: 'Rechercher le texte dans la page',
    keywords: ['rechercher', 'trouver', 'page'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'find.close': {
    label: 'Fermer la recherche',
    keywords: ['rechercher', 'trouver', 'page'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Ctrl+= est la touche « = + » sans Maj ; Ctrl+Plus, le + du pavé numérique ;
  // Ctrl+Maj+Plus, la même touche « = + » avec Maj. Ctrl+molette passe aussi
  // par ces commandes (src/main/commands.ts).
  'zoom.in': {
    label: 'Zoom avant',
    keywords: ['zoomer', 'agrandir', 'grossir', 'plus grand', 'taille', 'texte', 'page'],
    shortcuts: ['CmdOrCtrl+=', 'CmdOrCtrl+Plus', 'CmdOrCtrl+Shift+Plus'],
    repeatable: true
  },
  'zoom.out': {
    label: 'Zoom arrière',
    keywords: ['dézoomer', 'réduire', 'rapetisser', 'plus petit', 'taille', 'texte', 'page'],
    shortcuts: ['CmdOrCtrl+-'],
    repeatable: true
  },
  'zoom.reset': {
    label: 'Taille réelle',
    keywords: ['zoom', '100 %', 'normal', 'réinitialiser', 'défaut', 'taille', 'page'],
    shortcuts: ['CmdOrCtrl+0']
  },
  'palette.open': {
    label: 'Palette de commandes',
    keywords: ['rechercher', 'commande', 'aller'],
    shortcuts: ['CmdOrCtrl+K'],
    hiddenInPalette: true
  },
  'palette.openAddress': {
    label: 'Modifier l’adresse',
    keywords: ['url', 'barre', 'adresse'],
    shortcuts: ['CmdOrCtrl+L'],
    hiddenInPalette: true
  },
  'palette.enter': {
    label: 'Entrée dans la barre d’adresse ouvre…',
    keywords: ['nouvel onglet', 'onglet actuel', 'remplacer', 'recherche', 'adresse', 'paramètres'],
    shortcuts: []
  },
  'palette.enterNewTab': {
    label: 'Entrée ouvre un nouvel onglet',
    keywords: ['barre', 'adresse', 'recherche', 'palette'],
    shortcuts: [],
    choice: { menu: 'paletteEnter', value: 'newTab' }
  },
  'palette.enterCurrentTab': {
    label: 'Entrée ouvre dans l’onglet actuel',
    keywords: ['barre', 'adresse', 'recherche', 'palette', 'remplacer'],
    shortcuts: [],
    choice: { menu: 'paletteEnter', value: 'current' }
  },
  'settings.open': {
    label: 'Ouvrir les paramètres',
    names: ['paramètres', 'réglages', 'préférences', 'options', 'configuration'],
    keywords: ['réglages', 'préférences', 'options', 'configuration'],
    shortcuts: ['CmdOrCtrl+,']
  },
  // Paramètres, section « Raccourcis clavier » (PLU-117). Sur un clavier
  // AZERTY, « / » s'écrit avec Maj : Ctrl+/ y est donc Ctrl+Maj+/.
  'shortcuts.show': {
    label: 'Raccourcis clavier',
    names: ['raccourcis'],
    keywords: ['raccourcis', 'touches', 'clavier', 'aide', 'shortcuts', 'gestes'],
    shortcuts: ['CmdOrCtrl+/', 'CmdOrCtrl+Shift+/']
  },
  'settings.setFirstName': {
    label: 'Changer de prénom',
    keywords: ['prénom', 'nom', 'accueil', 'salutation', 'bonjour'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'dayOpening.toggle': {
    label: 'Activer / désactiver l’accueil du matin',
    keywords: ['animation', 'ouverture', 'jour', 'ciel', 'nuages', 'plume', 'démarrage', 'bonjour'],
    shortcuts: []
  },
  'dayOpening.replay': {
    label: 'Rejouer l’accueil du matin',
    keywords: ['animation', 'ouverture', 'jour', 'ciel', 'nuages', 'plume', 'revoir', 'bonjour'],
    shortcuts: []
  },
  'app.about': {
    label: 'À propos de Plume',
    names: ['à propos'],
    keywords: [
      'version',
      'electron',
      'chromium',
      'chrome',
      'mise à jour',
      'sécurité',
      'informations'
    ],
    shortcuts: []
  },
  'update.check': {
    label: 'Rechercher les mises à jour',
    names: ['mise à jour', 'mises à jour', 'maj'],
    keywords: ['mise à jour', 'version', 'nouvelle', 'installer', 'plume', 'sécurité'],
    shortcuts: []
  },
  'update.install': {
    label: 'Installer la mise à jour de Plume',
    keywords: ['mise à jour', 'redémarrer', 'relancer', 'nouvelle version', 'télécharger'],
    shortcuts: []
  },
  'update.notes': {
    label: 'Voir ce qui change dans cette version',
    keywords: ['nouveautés', 'notes', 'version', 'mise à jour', 'mue', 'changements'],
    shortcuts: []
  },
  'update.menu': {
    label: 'Menu de la mise à jour',
    keywords: ['mise à jour', 'clic droit'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'update.toggleAutoInstall': {
    label: 'Activer / désactiver l’installation automatique des mises à jour',
    keywords: ['mise à jour', 'automatique', 'prévenir', 'paramètres'],
    shortcuts: []
  },
  'theme.toggle': {
    label: 'Changer de thème',
    keywords: ['clair', 'sombre', 'apparence', 'mode', 'nuit', 'jour'],
    shortcuts: []
  },
  'theme.choose': {
    label: 'Choisir le thème',
    names: ['thème'],
    keywords: ['clair', 'sombre', 'système', 'apparence', 'mode'],
    shortcuts: []
  },
  'theme.light': {
    label: 'Thème clair',
    names: ['mode clair'],
    keywords: ['apparence', 'mode', 'jour'],
    shortcuts: [],
    choice: { menu: 'theme', value: 'light' }
  },
  'theme.dark': {
    label: 'Thème sombre',
    names: ['mode sombre'],
    keywords: ['apparence', 'mode', 'nuit'],
    shortcuts: [],
    choice: { menu: 'theme', value: 'dark' }
  },
  'theme.system': {
    label: 'Thème du système',
    keywords: ['windows', 'automatique', 'apparence', 'clair', 'sombre', 'mode'],
    shortcuts: [],
    choice: { menu: 'theme', value: 'system' }
  },
  'windowControls.style': {
    label: 'Style des contrôles de fenêtre',
    keywords: ['boutons', 'fermer', 'réduire', 'agrandir', 'windows', 'mac', 'linux', 'apparence'],
    shortcuts: []
  },
  'windowControls.styleAuto': {
    label: 'Contrôles de fenêtre du système',
    keywords: ['style', 'boutons', 'automatique', 'apparence'],
    shortcuts: [],
    choice: { menu: 'windowControlsStyle', value: 'auto' }
  },
  'windowControls.styleWindows': {
    label: 'Contrôles de fenêtre Windows',
    keywords: ['style', 'boutons', 'windows 11', 'apparence'],
    shortcuts: [],
    choice: { menu: 'windowControlsStyle', value: 'windows' }
  },
  'windowControls.styleMacos': {
    label: 'Contrôles de fenêtre macOS',
    keywords: ['style', 'boutons', 'mac', 'pastilles', 'feux', 'apparence'],
    shortcuts: [],
    choice: { menu: 'windowControlsStyle', value: 'macos' }
  },
  'windowControls.styleLinux': {
    label: 'Contrôles de fenêtre Linux',
    keywords: ['style', 'boutons', 'gnome', 'adwaita', 'apparence'],
    shortcuts: [],
    choice: { menu: 'windowControlsStyle', value: 'linux' }
  },
  'search.engine': {
    label: 'Moteur de recherche',
    keywords: ['google', 'duckduckgo', 'bing', 'qwant', 'ecosia', 'changer'],
    shortcuts: []
  },
  'search.engineGoogle': {
    label: 'Rechercher avec Google',
    keywords: ['moteur'],
    shortcuts: [],
    choice: { menu: 'searchEngine', value: 'google' }
  },
  'search.engineDuckDuckGo': {
    label: 'Rechercher avec DuckDuckGo',
    keywords: ['moteur', 'ddg', 'vie privée'],
    shortcuts: [],
    choice: { menu: 'searchEngine', value: 'duckduckgo' }
  },
  'search.engineBing': {
    label: 'Rechercher avec Bing',
    keywords: ['moteur', 'microsoft'],
    shortcuts: [],
    choice: { menu: 'searchEngine', value: 'bing' }
  },
  'search.engineQwant': {
    label: 'Rechercher avec Qwant',
    keywords: ['moteur', 'français', 'vie privée'],
    shortcuts: [],
    choice: { menu: 'searchEngine', value: 'qwant' }
  },
  'search.engineEcosia': {
    label: 'Rechercher avec Ecosia',
    keywords: ['moteur', 'arbres', 'écologie'],
    shortcuts: [],
    choice: { menu: 'searchEngine', value: 'ecosia' }
  },
  'search.text': {
    label: 'Rechercher la sélection',
    keywords: ['moteur', 'texte', 'sélection'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'session.toggleRestore': {
    label: 'Activer / désactiver la restauration de session',
    keywords: ['démarrage', 'rouvrir', 'onglets', 'paramètres'],
    shortcuts: []
  },
  'trackpad.toggleHaptics': {
    label: 'Activer / désactiver le retour haptique du pavé tactile',
    keywords: ['trackpad', 'vibration', 'clic', 'glisser', 'onglets', 'force touch', 'paramètres'],
    shortcuts: [],
    macOnly: true
  },
  'defaultBrowser.set': {
    label: 'Définir Plume comme navigateur par défaut',
    names: ['navigateur par défaut'],
    keywords: [
      'navigateur',
      'défaut',
      'principal',
      'liens',
      'ouvrir',
      'windows',
      'applications par défaut',
      'paramètres'
    ],
    shortcuts: []
  },
  'history.open': {
    label: 'Afficher l’historique',
    names: ['historique'],
    keywords: ['pages', 'visitées', 'récentes', 'sites', 'journal'],
    shortcuts: ['CmdOrCtrl+H'],
    macShortcuts: ['CmdOrCtrl+Y']
  },
  'history.clear': {
    label: 'Effacer l’historique',
    names: ['vider l’historique', 'supprimer l’historique'],
    keywords: ['supprimer', 'vider', 'nettoyer', 'pages', 'visitées', 'confidentialité'],
    shortcuts: []
  },
  'history.clearHour': {
    label: 'Effacer la dernière heure',
    keywords: ['historique', 'supprimer', 'vider', 'récent'],
    shortcuts: [],
    choice: { menu: 'historyClear', value: 'hour' }
  },
  'history.clearToday': {
    label: 'Effacer l’historique d’aujourd’hui',
    keywords: ['supprimer', 'vider', 'journée', 'jour'],
    shortcuts: [],
    choice: { menu: 'historyClear', value: 'today' }
  },
  'history.clearAll': {
    label: 'Effacer tout l’historique',
    keywords: ['supprimer', 'vider', 'tout', 'complet'],
    shortcuts: [],
    choice: { menu: 'historyClear', value: 'all' }
  },
  'history.deleteEntry': {
    label: 'Retirer de l’historique',
    keywords: ['supprimer', 'page'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'history.toggleRecording': {
    label: 'Activer / désactiver l’historique',
    keywords: ['enregistrer', 'pages', 'visitées', 'confidentialité', 'paramètres'],
    shortcuts: []
  },
  'bookmark.toggle': {
    label: 'Ajouter aux favoris / Retirer des favoris',
    keywords: ['favori', 'marque-page', 'signet', 'étoile', 'enregistrer', 'page'],
    shortcuts: ['CmdOrCtrl+D']
  },
  'bookmark.list': {
    label: 'Afficher les favoris',
    names: ['favoris', 'marque-pages', 'signets'],
    keywords: ['favori', 'marque-page', 'signet', 'sites', 'liste', 'dossiers', 'gérer'],
    shortcuts: ['CmdOrCtrl+Shift+O']
  },
  'bookmark.open': {
    label: 'Ouvrir le favori',
    keywords: ['favori', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.openNewTab': {
    label: 'Ouvrir le favori dans un nouvel onglet',
    keywords: ['favori', 'site', 'onglet'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.add': {
    label: 'Ajouter l’onglet aux favoris',
    keywords: ['favori', 'glisser'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.move': {
    label: 'Déplacer le favori',
    keywords: ['favori', 'réordonner', 'glisser'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.togglePin': {
    label: 'Épingler dans la grille / Retirer de la grille',
    keywords: ['favori', 'grille', 'barre', 'épingler'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.remove': {
    label: 'Retirer des favoris',
    keywords: ['favori', 'supprimer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.rename': {
    label: 'Renommer le favori',
    keywords: ['favori', 'nom', 'titre', 'modifier'],
    shortcuts: []
  },
  'bookmark.editUrl': {
    label: 'Changer l’adresse du favori',
    keywords: ['favori', 'url', 'lien', 'modifier'],
    shortcuts: []
  },
  'bookmark.update': {
    label: 'Modifier le favori',
    keywords: ['favori'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.menu': {
    label: 'Menu du favori',
    keywords: ['favori', 'clic droit'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.newFolder': {
    label: 'Nouveau dossier de favoris',
    keywords: ['favori', 'dossier', 'créer', 'ranger', 'organiser'],
    shortcuts: []
  },
  'bookmark.createFolder': {
    label: 'Nouveau dossier',
    keywords: ['favori', 'dossier', 'créer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.newGridFolder': {
    label: 'Nouveau dossier dans la grille',
    keywords: ['favori', 'dossier', 'grille', 'barre', 'créer', 'ranger', 'organiser'],
    shortcuts: []
  },
  'bookmark.pinFolder': {
    label: 'Ajouter le dossier à la grille',
    keywords: ['favori', 'dossier', 'grille', 'barre', 'épingler'],
    shortcuts: []
  },
  'bookmark.group': {
    label: 'Réunir les favoris dans un dossier',
    keywords: ['favori', 'dossier', 'glisser'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.showFolder': {
    label: 'Afficher le dossier',
    keywords: ['favori', 'dossier', 'grille'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.tidyBySite': {
    label: 'Ranger la grille par site',
    keywords: [
      'favori',
      'grille',
      'dossier',
      'site',
      'domaine',
      'regrouper',
      'trier',
      'désencombrer'
    ],
    shortcuts: []
  },
  'bookmark.groupBySite': {
    label: 'Regrouper les favoris du site',
    keywords: ['favori', 'grille', 'dossier', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.renameFolder': {
    label: 'Renommer le dossier',
    keywords: ['favori', 'dossier', 'nom', 'modifier'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.deleteFolder': {
    label: 'Supprimer le dossier',
    keywords: ['favori', 'dossier', 'supprimer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.openFolder': {
    label: 'Ouvrir tous les favoris du dossier',
    keywords: ['favori', 'dossier', 'onglets', 'tout ouvrir'],
    shortcuts: []
  },
  'bookmark.tidyImported': {
    label: 'Ranger les favoris importés',
    keywords: ['favori', 'grille', 'dossier', 'importer', 'brave', 'chrome', 'edge', 'trier'],
    shortcuts: []
  },
  'bookmark.tidyFrom': {
    label: 'Ranger les favoris du navigateur',
    keywords: ['favori', 'grille', 'dossier'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bookmark.clearGrid': {
    label: 'Vider la grille des favoris',
    keywords: ['favori', 'grille', 'barre', 'ranger', 'dossier', 'désencombrer'],
    shortcuts: []
  },
  'import.browser': {
    label: 'Importer depuis un autre navigateur',
    keywords: [
      'importer',
      'favoris',
      'historique',
      'chrome',
      'edge',
      'brave',
      'arc',
      'migrer',
      'récupérer',
      'marque-pages'
    ],
    shortcuts: []
  },
  'import.run': {
    label: 'Importer le profil',
    keywords: ['importer', 'navigateur'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'download.list': {
    label: 'Afficher les téléchargements',
    names: ['téléchargements'],
    keywords: ['téléchargement', 'fichiers', 'reçus', 'liste', 'download'],
    shortcuts: ['CmdOrCtrl+J']
  },
  'download.open': {
    label: 'Ouvrir le fichier téléchargé',
    keywords: ['téléchargement', 'lancer', 'fichier', 'dernier'],
    shortcuts: []
  },
  'download.showInFolder': {
    label: 'Afficher le téléchargement dans le dossier',
    keywords: ['téléchargement', 'explorateur', 'fichier', 'emplacement', 'dernier'],
    shortcuts: []
  },
  'download.pause': {
    label: 'Mettre en pause le téléchargement',
    keywords: ['téléchargement', 'suspendre', 'arrêter'],
    shortcuts: []
  },
  'download.resume': {
    label: 'Reprendre le téléchargement',
    keywords: ['téléchargement', 'continuer', 'relancer', 'pause'],
    shortcuts: []
  },
  'download.cancel': {
    label: 'Annuler le téléchargement',
    keywords: ['téléchargement', 'arrêter', 'stop', 'supprimer'],
    shortcuts: []
  },
  'download.remove': {
    label: 'Retirer de la liste',
    keywords: ['téléchargement', 'supprimer', 'effacer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'download.clearList': {
    label: 'Effacer la liste des téléchargements',
    keywords: ['téléchargement', 'vider', 'nettoyer', 'supprimer'],
    shortcuts: []
  },
  'download.openFolder': {
    label: 'Ouvrir le dossier des téléchargements',
    keywords: ['téléchargement', 'explorateur', 'fichiers'],
    shortcuts: []
  },
  'download.chooseFolder': {
    label: 'Choisir le dossier de téléchargement',
    keywords: ['téléchargement', 'emplacement', 'enregistrer', 'paramètres', 'changer'],
    shortcuts: []
  },
  'download.toggleAsk': {
    label: 'Activer / désactiver « Toujours demander où enregistrer »',
    keywords: ['téléchargement', 'emplacement', 'dossier', 'enregistrer sous', 'paramètres'],
    shortcuts: []
  },
  'permissions.site': {
    label: 'Autorisations de ce site',
    keywords: [
      'permissions',
      'caméra',
      'micro',
      'position',
      'notifications',
      'presse-papiers',
      'bloquer',
      'site',
      'paramètres'
    ],
    shortcuts: []
  },
  // Les trois suivantes agissent sur une demande ou un site précis : elles
  // partent de la demande affichée et de la page des paramètres.
  'permissions.answer': {
    label: 'Répondre à la demande d’autorisation',
    keywords: ['autoriser', 'refuser', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'permissions.set': {
    label: 'Changer l’autorisation',
    keywords: ['autoriser', 'bloquer', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'permissions.forgetSite': {
    label: 'Retirer les autorisations du site',
    keywords: ['oublier', 'réinitialiser', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Bloqueur de publicités et de traqueurs intégré, comme dans Brave ou Dia.
  'adblock.site': {
    label: 'Bloqueur de publicités sur ce site',
    keywords: [
      'adblock',
      'publicités',
      'pubs',
      'traqueurs',
      'bloqués',
      'bouclier',
      'shields',
      'confidentialité',
      'site'
    ],
    shortcuts: []
  },
  'adblock.toggleSite': {
    label: 'Désactiver / Réactiver le bloqueur sur ce site',
    keywords: [
      'adblock',
      'publicités',
      'pubs',
      'traqueurs',
      'autoriser',
      'exception',
      'liste blanche',
      'bouclier',
      'site'
    ],
    shortcuts: []
  },
  'adblock.setSite': {
    label: 'Niveau du bloqueur pour le site',
    keywords: ['adblock', 'publicités', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'adblock.level': {
    label: 'Niveau du bloqueur de publicités',
    keywords: [
      'adblock',
      'publicités',
      'pubs',
      'traqueurs',
      'cookies',
      'nuisances',
      'strict',
      'standard',
      'confidentialité',
      'paramètres'
    ],
    shortcuts: []
  },
  'adblock.levelOff': {
    label: 'Désactiver le bloqueur de publicités',
    keywords: ['adblock', 'publicités', 'niveau', 'aucun', 'arrêter'],
    shortcuts: [],
    choice: { menu: 'adblockLevel', value: 'off' }
  },
  'adblock.levelStandard': {
    label: 'Bloqueur de publicités : Standard',
    keywords: ['adblock', 'publicités', 'traqueurs', 'niveau', 'normal', 'activer'],
    shortcuts: [],
    choice: { menu: 'adblockLevel', value: 'standard' }
  },
  'adblock.levelStrict': {
    label: 'Bloqueur de publicités : Strict',
    keywords: [
      'adblock',
      'publicités',
      'traqueurs',
      'cookies',
      'bandeaux',
      'pop-ups',
      'nuisances',
      'niveau'
    ],
    shortcuts: [],
    choice: { menu: 'adblockLevel', value: 'strict' }
  },
  'adblock.setList': {
    label: 'Cocher / décocher une liste de filtres',
    keywords: ['adblock', 'listes', 'filtres'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'adblock.resetLists': {
    label: 'Rétablir les listes de filtres par défaut',
    keywords: ['adblock', 'publicités', 'listes', 'filtres', 'réinitialiser'],
    shortcuts: []
  },
  'adblock.updateLists': {
    label: 'Mettre à jour les listes de filtres',
    keywords: ['adblock', 'publicités', 'listes', 'filtres', 'télécharger', 'actualiser'],
    shortcuts: []
  },
  'adblock.settings': {
    label: 'Réglages du bloqueur de publicités',
    names: ['bloqueur de publicités', 'bloqueur de pub'],
    keywords: [
      'adblock',
      'publicités',
      'traqueurs',
      'listes',
      'filtres',
      'confidentialité',
      'paramètres'
    ],
    shortcuts: []
  },
  // Gestionnaire de mots de passe, comme celui de Chrome ou de Brave.
  'passwords.open': {
    label: 'Mots de passe',
    names: ['mot de passe'],
    keywords: [
      'identifiants',
      'connexion',
      'comptes',
      'coffre',
      'gestionnaire',
      'enregistrés',
      'password',
      'paramètres'
    ],
    shortcuts: []
  },
  'passwords.keychain': {
    label: 'Utiliser le trousseau iCloud',
    keywords: [
      'mots de passe',
      'trousseau',
      'icloud',
      'apple',
      'keychain',
      'identifiants',
      'remplir',
      'connexion'
    ],
    shortcuts: [],
    macOnly: true
  },
  'passwords.site': {
    label: 'Mots de passe de ce site',
    keywords: ['remplir', 'identifiant', 'connexion', 'compte', 'clé', 'password', 'site'],
    shortcuts: []
  },
  'passwords.fill': {
    label: 'Remplir avec ce compte',
    keywords: ['mot de passe', 'identifiant', 'connexion'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'passwords.autofill': {
    label: 'Remplir le formulaire de connexion',
    keywords: ['mot de passe', 'identifiant', 'connexion'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'passwords.copy': {
    label: 'Copier le mot de passe',
    keywords: ['presse-papiers', 'identifiant', 'compte'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'passwords.update': {
    label: 'Modifier le mot de passe',
    keywords: ['identifiant', 'compte'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'passwords.delete': {
    label: 'Supprimer le mot de passe',
    keywords: ['retirer', 'identifiant', 'compte'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'passwords.answer': {
    label: 'Répondre à l’invite d’enregistrement',
    keywords: ['mot de passe', 'enregistrer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'passwords.allowSite': {
    label: 'Proposer de nouveau d’enregistrer',
    keywords: ['mot de passe', 'jamais', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'passwords.import': {
    label: 'Importer des mots de passe (CSV)',
    keywords: ['mots de passe', 'chrome', 'brave', 'edge', 'csv', 'identifiants', 'migrer'],
    shortcuts: []
  },
  'passwords.export': {
    label: 'Exporter les mots de passe (CSV)',
    keywords: ['mots de passe', 'csv', 'sauvegarde', 'identifiants', 'clair'],
    shortcuts: []
  },
  'passwords.toggleVerification': {
    label: 'Activer / désactiver la vérification avant d’afficher un mot de passe',
    keywords: [
      'windows hello',
      'touch id',
      'empreinte',
      'visage',
      'code pin',
      'sécurité',
      'protéger',
      'copier',
      'exporter',
      'paramètres'
    ],
    shortcuts: []
  },
  // Extensions du Chrome Web Store, par profil, comme dans Chrome ou Arc.
  'extensions.open': {
    label: 'Extensions',
    keywords: [
      'modules',
      'add-ons',
      'plugins',
      'chrome web store',
      'gérer',
      'activer',
      'désactiver',
      'supprimer',
      'paramètres'
    ],
    shortcuts: []
  },
  'extensions.menu': {
    label: 'Menu des extensions',
    keywords: ['extensions', 'boutons', 'popup', 'épingler', 'barre', 'modules'],
    shortcuts: []
  },
  'extensions.activate': {
    label: 'Ouvrir l’extension',
    keywords: ['extension', 'popup', 'bouton'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'extensions.setEnabled': {
    label: 'Activer / désactiver une extension',
    keywords: ['extension', 'activer', 'désactiver'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'extensions.setPinned': {
    label: 'Épingler / désépingler une extension',
    keywords: ['extension', 'épingler', 'barre'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'extensions.options': {
    label: 'Options de l’extension',
    keywords: ['extension', 'réglages', 'préférences'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'extensions.remove': {
    label: 'Supprimer l’extension',
    keywords: ['extension', 'désinstaller', 'retirer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'extensions.install': {
    label: 'Installer une extension',
    keywords: [
      'ajouter',
      'chrome web store',
      'store',
      'module',
      'add-on',
      'plugin',
      'adresse',
      'extensions'
    ],
    shortcuts: []
  },
  'extensions.installFrom': {
    label: 'Installer l’extension',
    keywords: ['extension', 'ajouter'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'extensions.installThis': {
    label: 'Installer cette extension',
    keywords: ['ajouter', 'chrome web store', 'store', 'module', 'add-on', 'extensions'],
    shortcuts: []
  },
  'extensions.store': {
    label: 'Chrome Web Store',
    keywords: ['extensions', 'boutique', 'magasin', 'ajouter', 'modules', 'store'],
    shortcuts: []
  },
  'extensions.update': {
    label: 'Mettre à jour les extensions',
    keywords: ['extensions', 'version', 'actualiser', 'télécharger'],
    shortcuts: []
  },
  'extensions.openLog': {
    label: 'Ouvrir le journal des extensions',
    keywords: [
      'extensions',
      'journal',
      'log',
      'erreurs',
      'installation',
      'chrome web store',
      'diagnostic'
    ],
    shortcuts: []
  },
  'bar.toggle': {
    label: 'Afficher / masquer la barre',
    keywords: ['latérale', 'sidebar', 'onglets', 'cacher', 'plein écran', 'focus'],
    shortcuts: ['CmdOrCtrl+S']
  },
  'bar.resize': {
    label: 'Redimensionner la barre latérale',
    keywords: ['largeur', 'taille'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bar.peek': {
    label: 'Faire ressortir la barre',
    keywords: ['survol', 'bord'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'bar.position': {
    label: 'Position des onglets',
    keywords: ['barre', 'disposition', 'gauche', 'droite', 'haut', 'bas', 'déplacer'],
    shortcuts: []
  },
  'bar.positionLeft': {
    label: 'Onglets à gauche',
    keywords: ['position', 'barre', 'latérale', 'disposition'],
    shortcuts: [],
    choice: { menu: 'tabPosition', value: 'left' }
  },
  'bar.positionRight': {
    label: 'Onglets à droite',
    keywords: ['position', 'barre', 'latérale', 'disposition'],
    shortcuts: [],
    choice: { menu: 'tabPosition', value: 'right' }
  },
  'bar.positionTop': {
    label: 'Onglets en haut',
    keywords: ['position', 'barre', 'horizontale', 'disposition', 'dessus'],
    shortcuts: [],
    choice: { menu: 'tabPosition', value: 'top' }
  },
  'bar.positionBottom': {
    label: 'Onglets en bas',
    keywords: ['position', 'barre', 'horizontale', 'disposition', 'dessous'],
    shortcuts: [],
    choice: { menu: 'tabPosition', value: 'bottom' }
  },
  // Espaces, comme dans Arc : des groupes d'onglets (épinglés compris) du
  // profil affiché, chacun avec sa couleur. Ctrl+1 à Ctrl+9 passent de l'un à
  // l'autre ; « Aller à l'espace… » les affiche avec leur raccourci.
  'space.new': {
    label: 'Nouvel espace',
    keywords: ['créer', 'ajouter', 'groupe', 'onglets', 'dossier', 'workspace', 'space'],
    shortcuts: []
  },
  'space.create': {
    label: 'Créer l’espace',
    keywords: ['espace', 'nom'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'space.list': {
    label: 'Aller à l’espace…',
    keywords: ['changer', 'basculer', 'espaces', 'workspace', 'space'],
    shortcuts: []
  },
  'space.activate': {
    label: 'Aller à l’espace',
    keywords: ['espace', 'changer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Ctrl+Alt+← et → (comme dans Arc) sont déjà pris par les panneaux de la
  // vue partagée : on y ajoute Maj.
  'space.next': {
    label: 'Espace suivant',
    keywords: ['changer', 'basculer', 'droite', 'workspace', 'space'],
    shortcuts: ['CmdOrCtrl+Shift+Alt+ArrowRight']
  },
  'space.previous': {
    label: 'Espace précédent',
    keywords: ['changer', 'basculer', 'gauche', 'workspace', 'space'],
    shortcuts: ['CmdOrCtrl+Shift+Alt+ArrowLeft']
  },
  'space.go1': {
    label: 'Aller à l’espace 1',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+1'],
    hiddenInPalette: true
  },
  'space.go2': {
    label: 'Aller à l’espace 2',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+2'],
    hiddenInPalette: true
  },
  'space.go3': {
    label: 'Aller à l’espace 3',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+3'],
    hiddenInPalette: true
  },
  'space.go4': {
    label: 'Aller à l’espace 4',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+4'],
    hiddenInPalette: true
  },
  'space.go5': {
    label: 'Aller à l’espace 5',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+5'],
    hiddenInPalette: true
  },
  'space.go6': {
    label: 'Aller à l’espace 6',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+6'],
    hiddenInPalette: true
  },
  'space.go7': {
    label: 'Aller à l’espace 7',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+7'],
    hiddenInPalette: true
  },
  'space.go8': {
    label: 'Aller à l’espace 8',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+8'],
    hiddenInPalette: true
  },
  'space.go9': {
    label: 'Aller à l’espace 9',
    keywords: ['espace', 'changer', 'basculer'],
    shortcuts: ['CmdOrCtrl+9'],
    hiddenInPalette: true
  },
  'space.rename': {
    label: 'Renommer l’espace',
    keywords: ['nom', 'modifier', 'space'],
    shortcuts: []
  },
  'space.setName': {
    label: 'Nommer l’espace',
    keywords: ['espace', 'nom'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'space.moveToProfile': {
    label: 'Déplacer l’espace vers le profil…',
    keywords: ['profil', 'transférer', 'ranger', 'connexions', 'space'],
    shortcuts: []
  },
  'space.move': {
    label: 'Déplacer l’espace',
    keywords: ['espace', 'profil'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'space.delete': {
    label: 'Supprimer l’espace',
    keywords: ['retirer', 'fermer', 'space'],
    shortcuts: []
  },
  'space.color': {
    label: 'Couleur de l’espace',
    keywords: ['teinte', 'changer', 'cadre', 'fenêtre', 'apparence', 'thème'],
    shortcuts: []
  },
  'space.previewColor': {
    label: 'Aperçu de la couleur de l’espace',
    keywords: ['espace', 'couleur'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'space.customColor': {
    label: 'Couleur personnalisée de l’espace…',
    keywords: ['cercle', 'roue', 'pastille', 'teinte', 'créer', 'nuance', 'cadre', 'apparence'],
    shortcuts: []
  },
  'space.setColor': {
    label: 'Choisir la couleur de l’espace',
    keywords: ['espace', 'couleur'],
    shortcuts: [],
    hiddenInPalette: true
  },
  ...colorCommands('space', (color): CommandInfo => ({
    label: `Couleur de l’espace : ${SPACE_COLORS[color].name.toLowerCase()}`,
    keywords: ['teinte', ...colorKeywords(color)],
    shortcuts: [],
    choice: { menu: 'spaceColor', value: color }
  })),
  // Espace protégé (PLU-93) : un espace « musique » garde ses pages vivantes.
  'space.protection': {
    label: 'Protection de l’espace',
    keywords: ['protéger', 'garder', 'veille', 'ranger', 'archiver', 'inactifs', 'musique'],
    shortcuts: []
  },
  'space.protectionNormal': {
    label: 'Espace normal : veille et rangement selon les paramètres',
    keywords: ['protection', 'espace', 'veille', 'ranger', 'défaut'],
    shortcuts: [],
    choice: { menu: 'spaceProtection', value: 'normal' }
  },
  'space.protectionNoTidy': {
    label: 'Ne jamais ranger les onglets de cet espace',
    keywords: ['protection', 'protéger', 'espace', 'archiver', 'garder', 'fermer'],
    shortcuts: [],
    choice: { menu: 'spaceProtection', value: 'noTidy' }
  },
  'space.protectionNoSleep': {
    label: 'Ne jamais mettre en veille les onglets de cet espace',
    keywords: ['protection', 'protéger', 'espace', 'veille', 'musique', 'vivant', 'garder'],
    shortcuts: [],
    choice: { menu: 'spaceProtection', value: 'noSleep' }
  },
  'space.menu': {
    label: 'Menu de l’espace',
    keywords: ['espace', 'clic droit'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Profils, comme dans Arc : une personne, ses comptes et ses connexions
  // aux sites (cookies, mots de passe, extensions). Chacun contient ses
  // espaces ; son nom est en haut de la barre.
  'profile.new': {
    label: 'Nouveau profil',
    keywords: ['créer', 'ajouter', 'compte', 'personne', 'connexions', 'profile'],
    shortcuts: []
  },
  'profile.create': {
    label: 'Créer le profil',
    keywords: ['profil', 'nom'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'profile.list': {
    label: 'Aller au profil…',
    keywords: ['changer', 'basculer', 'profils', 'compte', 'personne', 'profile'],
    shortcuts: []
  },
  'profile.menu': {
    label: 'Menu des profils',
    keywords: ['profil', 'changer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'profile.activate': {
    label: 'Aller au profil',
    keywords: ['profil', 'changer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Ctrl+Maj+Alt+↑ et ↓ : libres dans le registre, à côté de ← et → des espaces.
  'profile.next': {
    label: 'Profil suivant',
    keywords: ['changer', 'basculer', 'bas', 'compte', 'profile'],
    shortcuts: ['CmdOrCtrl+Shift+Alt+ArrowDown']
  },
  'profile.previous': {
    label: 'Profil précédent',
    keywords: ['changer', 'basculer', 'haut', 'compte', 'profile'],
    shortcuts: ['CmdOrCtrl+Shift+Alt+ArrowUp']
  },
  'profile.rename': {
    label: 'Renommer le profil',
    keywords: ['nom', 'modifier', 'profile'],
    shortcuts: []
  },
  'profile.setName': {
    label: 'Nommer le profil',
    keywords: ['profil', 'nom'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'profile.color': {
    label: 'Couleur du profil',
    keywords: ['teinte', 'changer', 'pastille', 'profile'],
    shortcuts: []
  },
  'profile.previewColor': {
    label: 'Aperçu de la couleur du profil',
    keywords: ['profil', 'couleur'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'profile.customColor': {
    label: 'Couleur personnalisée du profil…',
    keywords: ['cercle', 'roue', 'pastille', 'teinte', 'créer', 'nuance', 'profile'],
    shortcuts: []
  },
  'profile.setColor': {
    label: 'Choisir la couleur du profil',
    keywords: ['profil', 'couleur'],
    shortcuts: [],
    hiddenInPalette: true
  },
  ...colorCommands('profile', (color): CommandInfo => ({
    label: `Couleur du profil : ${SPACE_COLORS[color].name.toLowerCase()}`,
    keywords: ['teinte', 'pastille', ...colorKeywords(color)],
    shortcuts: [],
    choice: { menu: 'profileColor', value: color }
  })),
  'profile.delete': {
    label: 'Supprimer le profil',
    keywords: ['retirer', 'effacer', 'compte', 'connexions', 'profile'],
    shortcuts: []
  },
  'profile.settings': {
    label: 'Paramètres des profils',
    keywords: ['profils', 'espaces', 'réglages', 'options', 'gérer', 'connexions'],
    shortcuts: []
  },
  'apps.open': {
    label: 'Ouvrir les applications',
    names: ['apps', 'applications'],
    keywords: ['menu', 'bulle', 'grille', 'plume'],
    shortcuts: []
  },
  // Les noms (« notes », « note », « nouvelle note ») passeront par les noms
  // des commandes quand la palette les connaîtra (PLU-130).
  'notes.open': {
    label: 'Ouvrir Notes',
    names: ['notes'],
    keywords: ['notes', 'note', 'écrire', 'bloc-notes', 'carnet', 'mémo', 'markdown'],
    shortcuts: ['CmdOrCtrl+Shift+E']
  },
  'notes.new': {
    label: 'Nouvelle note',
    keywords: ['nouvelle note', 'notes', 'écrire', 'créer', 'ajouter', 'mémo'],
    shortcuts: []
  },
  'tasks.open': {
    label: 'Ouvrir Tâches',
    names: ['tâches', 'to-do', 'todo', 'to do list'],
    keywords: ['tâches', 'liste', 'à faire', 'objectifs', 'projets', 'semaine', 'rappels'],
    shortcuts: ['CmdOrCtrl+Shift+K']
  },
  'tasks.new': {
    label: 'Nouvelle tâche',
    keywords: ['nouvelle tâche', 'tâches', 'à faire', 'ajouter', 'créer', 'to-do'],
    shortcuts: []
  },
  'notes.chooseFolder': {
    label: 'Choisir le dossier de Notes et de Tâches',
    keywords: [
      'notes',
      'tâches',
      'emplacement',
      'onedrive',
      'icloud',
      'fichiers',
      'paramètres',
      'changer'
    ],
    shortcuts: []
  },
  'notes.quick': {
    label: 'Note rapide',
    names: ['note rapide'],
    keywords: ['note', 'notes', 'rapide', 'écrire', 'idée', 'mémo', 'noter', 'pense-bête'],
    shortcuts: ['CmdOrCtrl+E']
  },
  'notes.split': {
    label: 'Écrire une note à côté de la page',
    names: ['note à côté'],
    keywords: [
      'note',
      'notes',
      'à côté',
      'vue partagée',
      'split',
      'côte à côte',
      'écrire',
      'noter'
    ],
    shortcuts: []
  },
  'notes.detach': {
    label: 'Détacher la note de la page',
    keywords: ['note', 'notes', 'détacher', 'flotter', 'vue partagée', 'séparer'],
    shortcuts: []
  },
  'notes.keep': {
    label: 'Garder dans une note',
    keywords: [],
    shortcuts: [],
    hiddenInPalette: true
  },
  'notes.show': {
    label: 'Ouvrir la note',
    keywords: [],
    shortcuts: [],
    hiddenInPalette: true
  },
  'notes.setQuickShortcut': {
    label: 'Changer le raccourci de la note rapide',
    keywords: [],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Cmd+Maj+M sous macOS n'est pas pris par le système.
  'mail.open': {
    label: 'Ouvrir Plume Mail',
    names: ['mail', 'mails', 'plume mail'],
    keywords: ['mail', 'e-mail', 'courriel', 'gmail', 'messagerie', 'boîte', 'réception'],
    shortcuts: ['CmdOrCtrl+Shift+M']
  },
  // Les quatre boîtes (PLU-136) : « promotions » ou « notifications » seuls se
  // cherchent sur le web, d'où « mail … ».
  'mail.openPrimary': {
    label: 'Plume Mail : Principale',
    names: ['mail principale', 'mails principale', 'boîte principale', 'boîte de réception'],
    keywords: ['mail', 'gmail', 'boîte', 'réception', 'principale', 'inbox'],
    shortcuts: []
  },
  'mail.openPromotions': {
    label: 'Plume Mail : Promotions',
    names: ['mail promotions', 'mails promotions', 'mail promos'],
    keywords: ['mail', 'gmail', 'boîte', 'promotions', 'newsletters', 'publicités'],
    shortcuts: []
  },
  'mail.openSocial': {
    label: 'Plume Mail : Réseaux sociaux',
    names: ['mail réseaux sociaux', 'mails réseaux sociaux'],
    keywords: ['mail', 'gmail', 'boîte', 'réseaux', 'sociaux', 'facebook', 'linkedin'],
    shortcuts: []
  },
  'mail.openUpdates': {
    label: 'Plume Mail : Notifications',
    names: ['mail notifications', 'mails notifications'],
    keywords: ['mail', 'gmail', 'boîte', 'notifications', 'automatiques', 'no-reply'],
    shortcuts: []
  },
  // Fenêtre « Ajouter un compte mail » (PLU-73) : n'importe quelle adresse,
  // avec son mot de passe, ou les boutons Google et Microsoft.
  'mail.connect': {
    label: 'Plume Mail : ajouter un compte',
    keywords: [
      'mail',
      'connecter',
      'compte',
      'boîte',
      'adresse',
      'imap',
      'icloud',
      'yahoo',
      'orange',
      'free',
      'sfr',
      'ovh',
      'proton',
      'gmail',
      'outlook'
    ],
    shortcuts: []
  },
  'mail.addAccount': {
    label: 'Plume Mail : se connecter avec Google',
    keywords: ['mail', 'gmail', 'connecter', 'compte', 'google', 'boîte'],
    shortcuts: []
  },
  'mail.addOutlookAccount': {
    label: 'Plume Mail : se connecter avec Microsoft (Outlook, Microsoft 365)',
    keywords: [
      'mail',
      'outlook',
      'hotmail',
      'live',
      'microsoft',
      '365',
      'office',
      'exchange',
      'connecter',
      'compte',
      'boîte'
    ],
    shortcuts: []
  },
  'mail.reconnect': {
    label: 'Plume Mail : reconnecter le compte',
    keywords: ['mail', 'gmail', 'connexion', 'compte'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'mail.removeAccount': {
    label: 'Plume Mail : retirer un compte',
    keywords: ['mail', 'gmail', 'supprimer', 'déconnecter', 'compte', 'révoquer'],
    shortcuts: []
  },
  'mail.renameAccount': {
    label: 'Plume Mail : renommer le compte',
    keywords: ['mail', 'nom'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'mail.colorAccount': {
    label: 'Plume Mail : couleur du compte',
    keywords: ['mail', 'couleur'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'mail.signature': {
    label: 'Plume Mail : signature',
    keywords: ['mail', 'signature', 'compte', 'paramètres', 'réglages', 'gmail', 'outlook'],
    shortcuts: []
  },
  'mail.setSignature': {
    label: 'Plume Mail : enregistrer la signature',
    keywords: ['mail', 'signature'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'mail.importGmailSignature': {
    label: 'Plume Mail : reprendre la signature de Gmail',
    keywords: ['mail', 'signature', 'gmail', 'importer'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'mail.refresh': {
    label: 'Plume Mail : actualiser',
    keywords: ['mail', 'gmail', 'recharger', 'nouveaux', 'messages', 'relever'],
    shortcuts: []
  },
  'mail.remoteImages': {
    label: 'Plume Mail : images distantes…',
    keywords: ['mail', 'images', 'distantes', 'suivi', 'pixels', 'confidentialité', 'bloquer'],
    shortcuts: []
  },
  'mail.remoteImagesKnown': {
    label: 'Plume Mail : afficher les images des personnes à qui j’ai déjà écrit',
    keywords: ['mail', 'images', 'distantes', 'correspondants', 'connus', 'confidentialité'],
    shortcuts: [],
    choice: { menu: 'mailRemoteImages', value: 'known' }
  },
  'mail.remoteImagesAlways': {
    label: 'Plume Mail : toujours afficher les images',
    keywords: ['mail', 'images', 'distantes', 'afficher'],
    shortcuts: [],
    choice: { menu: 'mailRemoteImages', value: 'always' }
  },
  'mail.remoteImagesAsk': {
    label: 'Plume Mail : toujours demander avant d’afficher les images',
    keywords: ['mail', 'images', 'distantes', 'suivi', 'pixels', 'confidentialité', 'bloquer'],
    shortcuts: [],
    choice: { menu: 'mailRemoteImages', value: 'ask' }
  },
  'mail.forgetImageSenders': {
    label: 'Plume Mail : oublier les expéditeurs dont les images s’affichent toujours',
    keywords: ['mail', 'images', 'expéditeurs', 'autorisés', 'confidentialité'],
    shortcuts: []
  },
  'mail.grouping': {
    label: 'Plume Mail : regrouper par sujet / par personne',
    keywords: ['mail', 'regrouper', 'conversations', 'sujet', 'objet', 'personne', 'messenger'],
    shortcuts: []
  },
  'mail.groupBySubject': {
    label: 'Plume Mail : regrouper par sujet',
    keywords: ['mail', 'conversations', 'objet', 'fil', 'liste'],
    shortcuts: [],
    choice: { menu: 'mailGrouping', value: 'subject' }
  },
  'mail.groupByPeople': {
    label: 'Plume Mail : regrouper par personne',
    keywords: ['mail', 'conversations', 'correspondant', 'groupe', 'messenger', 'liste'],
    shortcuts: [],
    choice: { menu: 'mailGrouping', value: 'people' }
  },
  'mail.toggleSound': {
    label: 'Plume Mail : activer / désactiver le son à la réception d’un mail',
    keywords: ['mail', 'son', 'sonore', 'nouveau', 'alerte', 'silence', 'muet', 'réception'],
    shortcuts: []
  },
  'mail.toggleNewsletterSound': {
    label: 'Plume Mail : activer / désactiver le son pour les lettres d’information',
    keywords: ['mail', 'son', 'newsletter', 'lettres', 'information', 'publicité'],
    shortcuts: []
  },
  'mail.toggleNotifications': {
    label: 'Plume Mail : activer / désactiver la notification Windows à la réception',
    keywords: ['mail', 'notification', 'windows', 'alerte', 'nouveau', 'réception', 'bannière'],
    shortcuts: []
  },
  'mail.toggleBarIcon': {
    label: 'Afficher / masquer le bouton Apps',
    keywords: [
      'apps',
      'applications',
      'mail',
      'notes',
      'icône',
      'barre',
      'pastille',
      'non lus',
      'bouton',
      'gmail',
      'cacher'
    ],
    shortcuts: []
  },
  'mail.settings': {
    label: 'Paramètres de Plume Mail',
    keywords: ['mail', 'gmail', 'comptes', 'id client', 'oauth', 'réglages', 'options'],
    shortcuts: []
  },
  'mail.openLog': {
    label: 'Ouvrir le journal de Plume Mail',
    keywords: ['mail', 'gmail', 'journal', 'log', 'erreurs', 'quota', 'diagnostic'],
    shortcuts: []
  },
  'mail.clearCache': {
    label: 'Plume Mail : vider le cache',
    keywords: ['mail', 'gmail', 'cache', 'effacer', 'disque', 'place', 'hors ligne'],
    shortcuts: []
  },
  'mail.setClient': {
    label: 'Plume Mail : identifiants du client OAuth',
    keywords: ['mail', 'oauth', 'client'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'mail.setOutlookClient': {
    label: 'Plume Mail : ID d’application Microsoft',
    keywords: ['mail', 'outlook', 'microsoft', 'entra', 'application'],
    shortcuts: [],
    hiddenInPalette: true
  },
  // Les touches simples (C, E, #…) ne valent que dans la page de Plume Mail :
  // elles ne sont pas des raccourcis de Plume, qui les prendraient partout.
  'mail.compose': {
    label: 'Plume Mail : nouveau message',
    keywords: ['mail', 'écrire', 'rédiger', 'envoyer', 'courriel', 'e-mail', 'message', 'C'],
    shortcuts: []
  },
  'mail.archive': {
    label: 'Mail : archiver',
    keywords: ['mail', 'ranger', 'conversation', 'boîte', 'E'],
    shortcuts: []
  },
  'mail.trash': {
    label: 'Mail : supprimer',
    keywords: ['mail', 'corbeille', 'effacer', 'conversation', '#'],
    shortcuts: []
  },
  'mail.restore': {
    label: 'Mail : restaurer (sortir de la corbeille)',
    keywords: ['mail', 'corbeille', 'récupérer', 'annuler'],
    shortcuts: []
  },
  'mail.toggleRead': {
    label: 'Mail : marquer comme lu / non lu',
    keywords: ['mail', 'lu', 'non lu', 'nouveau', 'Maj+U'],
    shortcuts: []
  },
  'mail.toggleStar': {
    label: 'Mail : suivre / ne plus suivre',
    keywords: ['mail', 'étoile', 'suivi', 'important', 'favori', 'S'],
    shortcuts: []
  },
  'mail.reply': {
    label: 'Mail : répondre',
    keywords: ['mail', 'réponse', 'écrire', 'R'],
    shortcuts: []
  },
  'mail.replyAll': {
    label: 'Mail : répondre à tous',
    keywords: ['mail', 'réponse', 'tous', 'A'],
    shortcuts: []
  },
  'mail.forward': {
    label: 'Mail : transférer',
    keywords: ['mail', 'faire suivre', 'envoyer', 'F'],
    shortcuts: []
  },
  'mail.fileTo': {
    label: 'Mail : classer dans un dossier…',
    keywords: ['mail', 'dossier', 'libellé', 'label', 'classer', 'déplacer', 'ranger', 'V'],
    shortcuts: []
  },
  'mail.unsubscribe': {
    label: 'Mail : se désabonner de cette newsletter',
    keywords: [
      'mail',
      'désabonner',
      'désinscrire',
      'newsletter',
      'lettre',
      'information',
      'publicité',
      'unsubscribe'
    ],
    shortcuts: []
  },
  // Ctrl+Maj+B ne vaut que dans la page : un raccourci de Plume le
  // prendrait aussi aux pages web.
  'mail.toggleNav': {
    label: 'Mail : déplier / replier les comptes et les boîtes',
    keywords: ['mail', 'rail', 'colonne', 'comptes', 'boîtes', 'dossiers', 'Ctrl+Maj+B'],
    shortcuts: []
  }
}

// Raccourcis d'une commande sur le système qui fait tourner Plume.
export function commandShortcuts(id: CommandId, isMac: boolean): readonly Shortcut[] {
  const { shortcuts, macShortcuts } = COMMANDS[id]
  return isMac && macShortcuts ? macShortcuts : shortcuts
}

export function isCommandId(value: unknown): value is CommandId {
  return typeof value === 'string' && Object.hasOwn(COMMANDS, value)
}
