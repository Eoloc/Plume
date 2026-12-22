// Système qui fait tourner Plume, pour les quelques textes et raccourcis qui
// en dépendent. Le preload le connaît (process.platform) et en déduit le style
// des contrôles de la fenêtre.

// Vrai sous macOS.
export const IS_MAC = window.plume.windowControls.systemStyle === 'macos'

// Geste « nouvel onglet » d'un favori, rappelé par son infobulle (PLU-111).
export const NEW_TAB_CLICK_HINT = `${IS_MAC ? '⌘' : 'Ctrl'}+clic : nouvel onglet`

// Vrai si la touche de ce geste est enfoncée : Ctrl sous Windows, Cmd sous
// macOS (où Ctrl+clic est un clic droit).
export function isNewTabClick(event: MouseEvent): boolean {
  return IS_MAC ? event.metaKey : event.ctrlKey
}
