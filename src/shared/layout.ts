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

// Feux tricolores natifs de macOS (Fermer, Réduire, Plein écran) : position
// du coin haut gauche du premier, dans la fenêtre. Ils prennent exactement la
// place des pastilles de Plume dans l'en-tête de la barre, à gauche ou en
// haut : 20 pixels d'un feu à l'autre (--window-control-macos-width), centrés
// à 22 pixels du haut, comme les boutons de la barre (CONTENT_INSET plus la
// moitié de --control-size, ou la moitié de TOPBAR_HEIGHT). Un feu mesure
// 14 × 16 pixels.
export const TRAFFIC_LIGHTS_POSITION = { x: 11, y: 14 }

// Marge entre la page web et les bords de la fenêtre (--content-inset). Elle
// laisse aussi aux bords de la fenêtre leur rôle de poignée de redimensionnement.
export const CONTENT_INSET = 8

// Rayon des coins de la page web (--content-radius).
export const CONTENT_RADIUS = 8

// Vue partagée : deux pages côte à côte, séparées par l'écart du cadre
// (CONTENT_INSET), qu'on tire pour changer leur part. La part de la page de
// gauche reste entre SPLIT_MIN_RATIO et SPLIT_MAX_RATIO, et chaque page garde
// au moins SPLIT_MIN_WIDTH pixels si la fenêtre le permet.
export const SPLIT_DEFAULT_RATIO = 0.5
export const SPLIT_MIN_RATIO = 0.15
export const SPLIT_MAX_RATIO = 0.85
export const SPLIT_MIN_WIDTH = 200

export function clampSplitRatio(ratio: number): number {
  return Math.min(SPLIT_MAX_RATIO, Math.max(SPLIT_MIN_RATIO, ratio))
}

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
// en bas (--permission-prompt-shadow-size). L'invite « Enregistrer le mot de
// passe ? » s'affiche dans la même carte.
export const PERMISSION_PROMPT_WIDTH = 440
export const PERMISSION_PROMPT_HEIGHT = 112
export const PERMISSION_PROMPT_GAP = 8
export const PERMISSION_PROMPT_SHADOW_SIZE = 24

// Liste des comptes d'un site, posée sous le champ identifiant ou mot de
// passe où l'on a cliqué (au-dessus s'il n'y a pas la place). Elle prend la
// largeur du champ, entre AUTOFILL_MIN_WIDTH et AUTOFILL_MAX_WIDTH, à
// AUTOFILL_GAP du champ ; une ligne mesure AUTOFILL_ROW_HEIGHT
// (--autofill-row-height), la carte a AUTOFILL_PADDING de marge intérieure
// (--autofill-padding) et défile au-delà de AUTOFILL_MAX_ACCOUNTS comptes. Sa
// vue l'entoure de la place de son ombre (--autofill-shadow-size).
export const AUTOFILL_MIN_WIDTH = 280
export const AUTOFILL_MAX_WIDTH = 420
export const AUTOFILL_GAP = 4
export const AUTOFILL_ROW_HEIGHT = 36
export const AUTOFILL_PADDING = 4
export const AUTOFILL_MAX_ACCOUNTS = 5
export const AUTOFILL_SHADOW_SIZE = 16

// Aperçu d'un lien : la page s'affiche dans une carte flottante, centrée dans
// la zone des pages, sur un voile qui les assombrit. Au-dessus de la carte,
// PREVIEW_TOP_MARGIN laisse la place à ses boutons ; sur les côtés et en bas,
// l'écart vaut PREVIEW_MARGIN (un seizième de la zone dans une petite
// fenêtre). La carte ne dépasse pas PREVIEW_MAX_WIDTH de large. Son rayon
// (PREVIEW_RADIUS) doit rester égal à --radius-panel.
export const PREVIEW_MARGIN = 40
export const PREVIEW_TOP_MARGIN = 44
export const PREVIEW_MAX_WIDTH = 1200
export const PREVIEW_RADIUS = 12

// Emplacement de la carte de l'aperçu dans la zone des pages (area), relatif
// au coin haut gauche de cette zone.
export function previewCard(area: Bounds): Bounds {
  const side = Math.max(
    Math.min(PREVIEW_MARGIN, Math.round(area.width / 16)),
    Math.round((area.width - PREVIEW_MAX_WIDTH) / 2)
  )
  const bottom = Math.min(PREVIEW_MARGIN, Math.round(area.height / 16))
  return {
    x: side,
    y: PREVIEW_TOP_MARGIN,
    width: Math.max(0, area.width - 2 * side),
    height: Math.max(0, area.height - PREVIEW_TOP_MARGIN - bottom)
  }
}

// Rectangle en pixels, relatif au coin haut gauche de la fenêtre.
export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

// Emplacement des pages affichées, envoyé à l'interface de la fenêtre pour
// qu'elle dessine leur carte dessous (y compris pendant les animations).
export interface PageLayout {
  // Une seule page, ou deux côte à côte en vue partagée, de gauche à droite.
  pages: Bounds[]
  // Vue partagée : position dans pages de celle de l'onglet actif, qui a le
  // clavier ; null pour une seule page.
  activeIndex: number | null
}

// Popup d'une extension (src/main/extensions.ts) : elle s'ouvre au coin de la
// page le plus proche de l'adresse, là où s'ouvre le menu des extensions,
// au même écart des bords de la page (--adblock-panel-gap).
export const EXTENSION_POPUP_GAP = 8
