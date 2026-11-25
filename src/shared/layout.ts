// Mise en page de la fenêtre : la barre (onglets, navigation, adresse) se place
// sur l'un des quatre bords, la page web occupe le reste, en carte aux coins
// arrondis posée sur le cadre teinté de la fenêtre. Le main se sert de ces
// valeurs pour placer la barre et la page ; celles qui ont un équivalent dans
// tokens.css doivent rester égales à leur variable (indiquée en commentaire).

// Bord de la fenêtre où se trouvent les onglets.
export type TabPosition = 'left' | 'right' | 'top' | 'bottom'

export const TAB_POSITIONS: readonly TabPosition[] = ['left', 'right', 'top', 'bottom']

export const DEFAULT_TAB_POSITION: TabPosition = 'left'

export function isTabPosition(value: unknown): value is TabPosition {
  return TAB_POSITIONS.includes(value as TabPosition)
}

// À gauche ou à droite : barre latérale verticale ; en haut ou en bas : barre horizontale.
export function isVertical(position: TabPosition): boolean {
  return position === 'left' || position === 'right'
}

// Largeur de la barre latérale, réglable en tirant son bord.
export const SIDEBAR_DEFAULT_WIDTH = 240
export const SIDEBAR_MIN_WIDTH = 220
export const SIDEBAR_MAX_WIDTH = 420

// Hauteur de la barre horizontale (--topbar-height).
export const TOPBAR_HEIGHT = 44

// Marge entre la page web et les bords de la fenêtre (--content-inset). Elle
// laisse aussi aux bords de la fenêtre leur rôle de poignée de redimensionnement.
export const CONTENT_INSET = 8

// Rayon des coins de la page web (--content-radius).
export const CONTENT_RADIUS = 8

// Place ajoutée à la barre quand elle flotte au-dessus de la page, pour que
// son ombre (--shadow-bar-floating) ne soit pas coupée.
export const BAR_SHADOW_SIZE = 24

// Durée de l'apparition et de la disparition de la barre (Ctrl+S, survol du
// bord, changement de position). Le main anime lui-même la barre et la page.
export const BAR_ANIMATION_MS = 220

// Barre ressortie au survol du bord : délai avant qu'elle ne se range quand la
// souris la quitte (un écart d'un instant ne la fait pas disparaître).
export const BAR_PEEK_HIDE_DELAY_MS = 350

// Barre de recherche dans la page, posée en haut à droite de la page
// (--find-bar-width, --find-bar-height). Sa vue l'entoure d'un écart avec les
// bords de la page, en haut et à droite (--find-bar-gap), et de la place de
// son ombre (--shadow-find-bar), à gauche et en bas (--find-bar-shadow-size).
export const FIND_BAR_WIDTH = 340
export const FIND_BAR_HEIGHT = 40
export const FIND_BAR_GAP = 8
export const FIND_BAR_SHADOW_SIZE = 12

// Demande d'autorisation d'un site, posée en haut à gauche de la page
// (--permission-prompt-width, --permission-prompt-height). Comme la barre de
// recherche, sa vue l'entoure d'un écart avec les bords de la page, en haut et
// à gauche (--permission-prompt-gap), et de la place de son ombre, à droite et
// en bas (--permission-prompt-shadow-size).
export const PERMISSION_PROMPT_WIDTH = 400
export const PERMISSION_PROMPT_HEIGHT = 112
export const PERMISSION_PROMPT_GAP = 8
export const PERMISSION_PROMPT_SHADOW_SIZE = 24

// Rectangle en pixels, relatif au coin haut gauche de la fenêtre.
export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}
