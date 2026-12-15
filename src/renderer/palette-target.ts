// Où part une adresse, une recherche ou un favori choisi dans la palette
// (PLU-92) : dans un nouvel onglet ou dans l'onglet actif. Fonction pure,
// sans DOM : palette.ts lui passe le contenu de la palette, les touches
// pressées et l'état de l'onglet actif, les tests aussi.
//
// Ctrl+K et Ctrl+L se comportent pareil : Entrée suit le réglage « Entrée
// dans la barre d'adresse ouvre » (un nouvel onglet par défaut), Ctrl+Entrée
// (Cmd+Entrée sous macOS) fait l'inverse, et Alt+Entrée ouvre toujours un
// nouvel onglet (l'ancien raccourci, gardé pour les habitudes). Ctrl+T ouvre
// toujours un nouvel onglet. Deux exceptions évitent les onglets inutiles :
// un onglet actif qui n'affiche aucune page (onglet vide, écran d'accueil)
// sert lui-même, et l'adresse déjà affichée (Ctrl+L puis Entrée) se recharge
// dans son onglet.

// Les mêmes valeurs que le réglage (PaletteEnter, src/shared/settings.ts).
export type OpenTarget = 'newTab' | 'current'

export interface OpenContext {
  // Contenu de la palette : Ctrl+K, Ctrl+L ou Ctrl+T.
  mode: 'search' | 'address' | 'newTab'
  // Réglage « Entrée dans la barre d'adresse ouvre ».
  setting: OpenTarget
  // Ctrl (Cmd sous macOS) et Alt, pressés avec Entrée ou le clic.
  primaryKey: boolean
  altKey: boolean
  // Vrai si l'onglet actif affiche une page (ou si Plume Mail est affiché) ;
  // faux pour un onglet vide ou l'écran d'accueil, sans onglet actif.
  hasPage: boolean
  // Vrai si l'adresse choisie est déjà celle de l'onglet actif.
  isSameAddress: boolean
}

export function openTarget({
  mode,
  setting,
  primaryKey,
  altKey,
  hasPage,
  isSameAddress
}: OpenContext): OpenTarget {
  if (mode === 'newTab') return 'newTab'
  if (!hasPage) return 'current'
  // Alt+Entrée est une demande explicite : même la page affichée s'ouvre à côté.
  if (altKey) return 'newTab'
  if (isSameAddress) return 'current'
  if (!primaryKey) return setting
  return setting === 'newTab' ? 'current' : 'newTab'
}
