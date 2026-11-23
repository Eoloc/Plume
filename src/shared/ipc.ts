// Contrats IPC partagés entre le main, le preload et le renderer.
// Chaque canal est déclaré ici une seule fois pour éviter les fautes de frappe.

export const IPC_CHANNELS = {
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowGetState: 'window:get-state',
  windowStateChanged: 'window:state-changed'
} as const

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

// API complète disponible dans le renderer sous `window.plume`.
export interface PlumeApi {
  windowControls: WindowControlsApi
}
