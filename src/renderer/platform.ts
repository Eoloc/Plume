// Système qui fait tourner Plume, pour les quelques textes et raccourcis qui
// en dépendent. Le preload le connaît (process.platform) et en déduit le style
// des contrôles de la fenêtre.

// Vrai sous macOS.
export const IS_MAC = window.plume.windowControls.systemStyle === 'macos'
