// Réglages de Plume, enregistrés dans settings.json (src/main/settings.ts) et
// affichés dans la page des paramètres (Ctrl+,). Chaque réglage se modifie par
// une commande du registre : depuis la page des paramètres comme depuis la palette.

import { DEFAULT_ADBLOCK_LEVEL, type AdblockLevel } from './adblock.ts'
import {
  DEFAULT_DEVTOOLS_DOCK,
  DEFAULT_TAB_POSITION,
  type DevToolsDock,
  type TabPosition
} from './layout.ts'

export type SearchEngineId = 'google' | 'duckduckgo' | 'bing' | 'qwant' | 'ecosia'

export interface SearchEngine {
  // Nom affiché dans la palette et les paramètres.
  name: string
  // Adresse de recherche, à compléter par le texte cherché (encodé).
  url: string
}

export const SEARCH_ENGINES: Readonly<Record<SearchEngineId, SearchEngine>> = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  qwant: { name: 'Qwant', url: 'https://www.qwant.com/?q=' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' }
}

export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return typeof value === 'string' && Object.hasOwn(SEARCH_ENGINES, value)
}

// « system » : suivre le thème de Windows ; « light » ou « dark » : thème imposé.
export type ThemeSetting = 'system' | 'light' | 'dark'

export function isThemeSetting(value: unknown): value is ThemeSetting {
  return value === 'system' || value === 'light' || value === 'dark'
}

// Style des contrôles de la fenêtre (Fermer, Réduire, Agrandir), dessinés par
// Plume : boutons plats de Windows 11, pastilles de macOS ou boutons ronds de
// GNOME sous Linux. « auto » : celui du système.
export type WindowControlsStyle = 'windows' | 'macos' | 'linux'
export type WindowControlsSetting = 'auto' | WindowControlsStyle

export function isWindowControlsSetting(value: unknown): value is WindowControlsSetting {
  return value === 'auto' || value === 'windows' || value === 'macos' || value === 'linux'
}

// Style du système, d'après process.platform.
export function systemWindowControlsStyle(platform: string): WindowControlsStyle {
  if (platform === 'darwin') return 'macos'
  if (platform === 'win32') return 'windows'
  return 'linux'
}

// Délai au-delà duquel un onglet non épinglé qu'on n'a pas regardé est
// archivé (comme dans Arc) ; « never » : jamais.
export type ArchiveDelay = '12h' | '24h' | '7d' | 'never'

export function isArchiveDelay(value: unknown): value is ArchiveDelay {
  return value === '12h' || value === '24h' || value === '7d' || value === 'never'
}

// Plume Mail (PLU-64) : une ligne par conversation sur un objet (« subject »,
// PLU-59) ou par personne et groupe de personnes (« people », comme Messenger).
export type MailGrouping = 'subject' | 'people'

export function isMailGrouping(value: unknown): value is MailGrouping {
  return value === 'subject' || value === 'people'
}

// Plume Mail (PLU-66) : quand afficher les images distantes d'un message
// (chargées chez l'expéditeur, qui voit alors l'adresse IP et l'heure
// d'ouverture). « known » : seulement pour les personnes à qui le compte a
// déjà écrit ; « always » : toujours ; « ask » : toujours demander.
export type MailRemoteImages = 'known' | 'always' | 'ask'

export function isMailRemoteImages(value: unknown): value is MailRemoteImages {
  return value === 'known' || value === 'always' || value === 'ask'
}

// Expéditeurs dont les images s'affichent toujours (« Toujours afficher pour
// cet expéditeur ») : au plus autant d'adresses, chacune d'au plus 320 caractères.
export const MAX_MAIL_IMAGE_SENDERS = 1000
export const MAX_MAIL_ADDRESS_LENGTH = 320

export function isMailImageSender(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_MAIL_ADDRESS_LENGTH &&
    /^[^\s@<>]+@[^\s@<>]+$/.test(value) &&
    value === value.toLowerCase()
  )
}

export interface Settings {
  // Moteur utilisé quand le texte saisi dans la palette n'est pas une adresse.
  searchEngine: SearchEngineId
  theme: ThemeSetting
  windowControlsStyle: WindowControlsSetting
  // Bord de la fenêtre où se trouvent les onglets.
  tabPosition: TabPosition
  // Vrai : les onglets de la dernière session sont rouverts au démarrage.
  restoreSession: boolean
  // Vrai : les pages visitées sont enregistrées dans l'historique.
  recordHistory: boolean
  // Dossier où sont enregistrés les téléchargements ; vide : le dossier
  // Téléchargements de Windows.
  downloadFolder: string
  // Vrai : chaque téléchargement demande où enregistrer le fichier.
  askDownloadLocation: boolean
  // Délai d'archivage automatique des onglets inactifs.
  archiveDelay: ArchiveDelay
  // Niveau global du bloqueur de publicités (src/shared/adblock.ts) ; chaque
  // site peut avoir le sien.
  adblockLevel: AdblockLevel
  // Vrai : les mises à jour de Plume sont téléchargées en arrière-plan et
  // installées au redémarrage. Faux : Plume prévient seulement
  // (src/main/updates.ts).
  autoInstallUpdates: boolean
  // Place des outils de développement des pages (F12) : à droite ou en bas
  // de la page, ou dans une fenêtre à part.
  devToolsDock: DevToolsDock
  // Plume Mail : quand afficher les images distantes d'un message.
  mailRemoteImages: MailRemoteImages
  // Plume Mail : adresses (en minuscules) des expéditeurs dont les images
  // s'affichent toujours.
  mailImageSenders: string[]
  // Plume Mail : lignes de la liste par sujet ou par personne.
  mailGrouping: MailGrouping
  // Plume Mail (PLU-68) : un petit son à la réception d'un mail, aussi pour
  // les lettres d'information, et une notification du système.
  mailSound: boolean
  mailNewsletterSound: boolean
  mailNotifications: boolean
  // Plume Mail (PLU-69) : l'icône Mail dans la barre, avec sa pastille de non lus.
  mailBarIcon: boolean
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  searchEngine: 'google',
  theme: 'system',
  windowControlsStyle: 'auto',
  tabPosition: DEFAULT_TAB_POSITION,
  restoreSession: true,
  recordHistory: true,
  downloadFolder: '',
  askDownloadLocation: false,
  archiveDelay: '12h',
  adblockLevel: DEFAULT_ADBLOCK_LEVEL,
  autoInstallUpdates: true,
  devToolsDock: DEFAULT_DEVTOOLS_DOCK,
  mailRemoteImages: 'known',
  mailImageSenders: [],
  mailGrouping: 'subject',
  mailSound: true,
  mailNewsletterSound: false,
  mailNotifications: false,
  mailBarIcon: true
}
