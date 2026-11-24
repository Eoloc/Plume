// Contrats IPC partagés entre le main, le preload et le renderer.
// Chaque canal est déclaré ici une seule fois pour éviter les fautes de frappe.

import type { CommandId, CommandRunArgs, PaletteMenu } from './commands'
import type { Bounds, TabPosition } from './layout'
import type { Settings } from './settings'
import type { SpaceColorId } from './space-colors'

export const IPC_CHANNELS = {
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowGetState: 'window:get-state',
  windowStateChanged: 'window:state-changed',
  commandsRun: 'commands:run',
  tabsGetState: 'tabs:get-state',
  tabsStateChanged: 'tabs:state-changed',
  paletteRequest: 'palette:request',
  paletteClose: 'palette:close',
  frameGetState: 'frame:get-state',
  frameStateChanged: 'frame:state-changed',
  frameApplied: 'frame:applied',
  framePageBounds: 'frame:page-bounds',
  settingsGetState: 'settings:get-state',
  settingsStateChanged: 'settings:state-changed',
  settingsPanelRequest: 'settings-panel:request',
  settingsPanelClose: 'settings-panel:close'
} as const

// Longueur maximale acceptée pour une adresse à ouvrir (vérifiée côté main).
export const MAX_ADDRESS_LENGTH = 8192

// État de la fenêtre dont l'interface a besoin pour dessiner la barre de titre.
export interface WindowState {
  isMaximized: boolean
  isFocused: boolean
}

// Contrôles de la fenêtre exposés au renderer par le preload.
export interface WindowControlsApi {
  minimize: () => void
  toggleMaximize: () => void
  close: () => void
  getState: () => Promise<WindowState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: WindowState) => void) => () => void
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
}

// État complet des onglets d'une fenêtre, renvoyé à chaque changement.
export interface TabsState {
  // Onglets dans l'ordre d'affichage.
  tabs: TabState[]
  // Onglet affiché, null quand aucun onglet n'est ouvert.
  activeTabId: TabId | null
}

// État des onglets, exposé au renderer par le preload. Pour les modifier,
// l'interface passe par les commandes (tab.new, tab.close…).
// L'état de la page (adresse, historique, chargement) fait partie de celui des onglets.
export interface TabsApi {
  getState: () => Promise<TabsState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: TabsState) => void) => () => void
}

// Contenu de la palette à son ouverture : « search » (Ctrl+K) part d'un champ
// vide, « address » (Ctrl+L) de l'adresse de la page, sélectionnée ;
// « newTab » (Ctrl+T) ouvre l'adresse saisie dans un nouvel onglet. Une liste
// de choix (PaletteMenu) n'affiche que ses commandes.
export type PaletteMode = 'search' | 'address' | 'newTab' | PaletteMenu

// Demande du main à la palette. Chaque ouverture porte un numéro, que la palette
// rappelle en se fermant : le main ignore ainsi une fermeture qui arriverait
// après une nouvelle ouverture.
export type PaletteRequest = { type: 'open'; openId: number; mode: PaletteMode } | { type: 'close' }

// Palette de commandes, exposée par le preload. Elle s'affiche dans sa propre
// vue, au-dessus des pages : le main l'ouvre, elle lui dit quand elle se ferme.
export interface PaletteApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: PaletteRequest) => void) => () => void
  // La palette est fermée : le main la masque et rend le clavier à la page.
  close: (openId: number) => void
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

// État du cadre de la fenêtre : la barre et la couleur de l'espace.
export interface FrameState {
  bar: BarState
  spaceColor: SpaceColorId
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
  // Emplacement de la page web, envoyé à l'interface de la fenêtre pour
  // qu'elle dessine la carte de la page dessous (y compris pendant les animations).
  onPageBounds: (listener: (bounds: Bounds) => void) => () => void
}

// Réglages, exposés par le preload. Pour les modifier, l'interface passe par
// les commandes (search.engineGoogle, theme.dark…).
export interface SettingsApi {
  getState: () => Promise<Settings>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: Settings) => void) => () => void
}

// Demande du main à la page des paramètres, numérotée comme celles de la
// palette (voir PaletteRequest).
export type SettingsPanelRequest = { type: 'open'; openId: number } | { type: 'close' }

// Page des paramètres, exposée par le preload. Comme la palette, elle
// s'affiche dans sa propre vue, au-dessus des pages : le main l'ouvre, elle
// lui dit quand elle se ferme.
export interface SettingsPanelApi {
  // Renvoie une fonction qui annule l'abonnement.
  onRequest: (listener: (request: SettingsPanelRequest) => void) => () => void
  // La page est fermée : le main la masque et rend le clavier à la page web.
  close: (openId: number) => void
}

// API complète disponible dans le renderer sous `window.plume`.
export interface PlumeApi {
  windowControls: WindowControlsApi
  commands: CommandsApi
  tabs: TabsApi
  palette: PaletteApi
  frame: FrameApi
  settings: SettingsApi
  settingsPanel: SettingsPanelApi
}
