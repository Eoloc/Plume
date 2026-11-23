// Contrats IPC partagés entre le main, le preload et le renderer.
// Chaque canal est déclaré ici une seule fois pour éviter les fautes de frappe.

export const IPC_CHANNELS = {
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowGetState: 'window:get-state',
  windowStateChanged: 'window:state-changed',
  navigationGo: 'navigation:go',
  navigationBack: 'navigation:back',
  navigationForward: 'navigation:forward',
  navigationReload: 'navigation:reload',
  navigationStop: 'navigation:stop',
  navigationGetState: 'navigation:get-state',
  navigationStateChanged: 'navigation:state-changed'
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

// État de la page affichée, dont l'interface a besoin pour la barre d'adresse.
export interface NavigationState {
  // Adresse de la page, vide tant qu'aucune page n'a été ouverte.
  url: string
  canGoBack: boolean
  canGoForward: boolean
  isLoading: boolean
}

// Navigation dans la page web, exposée au renderer par le preload.
export interface NavigationApi {
  // Ouvre le texte saisi : une adresse ou, à défaut, une recherche.
  go: (input: string) => void
  back: () => void
  forward: () => void
  reload: () => void
  stop: () => void
  getState: () => Promise<NavigationState>
  // Renvoie une fonction qui annule l'abonnement.
  onStateChange: (listener: (state: NavigationState) => void) => () => void
}

// API complète disponible dans le renderer sous `window.plume`.
export interface PlumeApi {
  windowControls: WindowControlsApi
  navigation: NavigationApi
}
