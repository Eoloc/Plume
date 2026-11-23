// Contrats IPC partagés entre le main, le preload et le renderer.
// Chaque canal est déclaré ici une seule fois pour éviter les fautes de frappe.

import type { CommandId, CommandRunArgs } from './commands'

export const IPC_CHANNELS = {
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowGetState: 'window:get-state',
  windowStateChanged: 'window:state-changed',
  commandsRun: 'commands:run',
  tabsGetState: 'tabs:get-state',
  tabsStateChanged: 'tabs:state-changed'
} as const

// Longueur maximale acceptée pour le texte de la barre d'adresse (vérifiée côté main).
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

// API complète disponible dans le renderer sous `window.plume`.
export interface PlumeApi {
  windowControls: WindowControlsApi
  commands: CommandsApi
  tabs: TabsApi
}
