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

// Partage une zone entre deux places côte à côte, séparées par l'écart du
// cadre. ratio : part de celle de gauche. Chacune garde au moins
// SPLIT_MIN_WIDTH pixels, si la zone le permet.
export function splitArea({ x, y, width, height }: Bounds, ratio: number): [Bounds, Bounds] {
  const available = Math.max(0, width - CONTENT_INSET)
  const min = Math.min(SPLIT_MIN_WIDTH, available / 2)
  const left = Math.round(Math.min(available - min, Math.max(min, available * ratio)))
  return [
    { x, y, width: left, height },
    { x: x + left + CONTENT_INSET, y, width: available - left, height }
  ]
}

// Outils de développement d'une page (F12) : ancrés à droite ou en bas de la
// page de leur onglet, séparés d'elle par l'écart du cadre (CONTENT_INSET)
// qu'on tire pour changer leur taille, ou dans une fenêtre à part. En vue
// partagée, ils prennent sur la part de leur onglet.
export type DevToolsDock = 'right' | 'bottom' | 'window'

export const DEVTOOLS_DOCKS: readonly DevToolsDock[] = ['right', 'bottom', 'window']

export const DEFAULT_DEVTOOLS_DOCK: DevToolsDock = 'right'

export function isDevToolsDock(value: unknown): value is DevToolsDock {
  return DEVTOOLS_DOCKS.includes(value as DevToolsDock)
}

// Taille des outils ancrés, en pixels : largeur à droite, hauteur en bas.
// Les outils gardent au moins DEVTOOLS_MIN_SIZE pixels et la page au moins
// DEVTOOLS_PAGE_MIN_SIZE, si la place le permet.
export const DEVTOOLS_DEFAULT_WIDTH = 480
export const DEVTOOLS_DEFAULT_HEIGHT = 320
export const DEVTOOLS_MIN_SIZE = 200
export const DEVTOOLS_PAGE_MIN_SIZE = 200
// Limite d'une taille enregistrée (un écran très large), avant toute fenêtre.
export const DEVTOOLS_MAX_SIZE = 4000

// Partage la place d'un onglet (slot) entre sa page et ses outils ancrés,
// qui prennent `size` pixels à droite ou en bas, dans les limites ci-dessus.
export function dockDevTools(
  slot: Bounds,
  dock: Exclude<DevToolsDock, 'window'>,
  size: number
): { page: Bounds; devtools: Bounds } {
  const { x, y, width, height } = slot
  const available = Math.max(0, (dock === 'right' ? width : height) - CONTENT_INSET)
  const min = Math.min(DEVTOOLS_MIN_SIZE, available / 2)
  const max = Math.max(min, available - Math.min(DEVTOOLS_PAGE_MIN_SIZE, available / 2))
  const tools = Math.round(Math.min(max, Math.max(min, size)))
  const page = available - tools
  return dock === 'right'
    ? {
        page: { x, y, width: page, height },
        devtools: { x: x + page + CONTENT_INSET, y, width: tools, height }
      }
    : {
        page: { x, y, width, height: page },
        devtools: { x, y: y + page + CONTENT_INSET, width, height: tools }
      }
}

// Place ajoutée à la barre quand elle flotte au-dessus de la page, pour que
// son ombre (--shadow-bar-floating) ne soit pas coupée.
export const BAR_SHADOW_SIZE = 24

// Barre ressortie au survol du bord : délai avant qu'elle ne se range quand la
// souris la quitte (un écart d'un instant ne la fait pas disparaître).
export const BAR_PEEK_HIDE_DELAY_MS = 350

// Plein écran, barre masquée (PLU-126) : la page touche les bords de l'écran,
// et c'est au-dessus d'elle que la souris fait ressortir la barre, à moins de
// BAR_EDGE_SIZE pixels du bord. Bande plus fine que la marge habituelle : elle
// est prise sur la page (sa barre de défilement, par exemple).
export const BAR_EDGE_SIZE = 4

// Vrai si ce point de la fenêtre est sur le bord où se range la barre.
export function isAtBarEdge(
  position: TabPosition,
  point: { x: number; y: number },
  window: { width: number; height: number }
): boolean {
  switch (position) {
    case 'left':
      return point.x < BAR_EDGE_SIZE
    case 'right':
      return point.x >= window.width - BAR_EDGE_SIZE
    case 'top':
      return point.y < BAR_EDGE_SIZE
    case 'bottom':
      return point.y >= window.height - BAR_EDGE_SIZE
  }
}

// Barre de recherche dans la page, posée en haut à droite de la page
// (--find-bar-width, --find-bar-height). Sa vue l'entoure d'un écart avec les
// bords de la page, en haut et à droite (--find-bar-gap), et de la place de
// son ombre (--shadow-find-bar), à gauche et en bas (--find-bar-shadow-size).
export const FIND_BAR_WIDTH = 340
export const FIND_BAR_HEIGHT = 40
export const FIND_BAR_GAP = 8
export const FIND_BAR_SHADOW_SIZE = 12

// Bulle du zoom (PLU-116), au même coin de la page que la barre de recherche
// (sous elle quand elle est ouverte) : --zoom-bubble-width,
// --zoom-bubble-height. Sa vue l'entoure du même écart (--zoom-bubble-gap)
// et de la place de son ombre (--zoom-bubble-shadow-size).
export const ZOOM_BUBBLE_WIDTH = 236
export const ZOOM_BUBBLE_HEIGHT = 40
export const ZOOM_BUBBLE_GAP = 8
export const ZOOM_BUBBLE_SHADOW_SIZE = 12

// Bandeau d'une page qui ne répond plus, posé en haut au centre de la page
// (--unresponsive-banner-width, --unresponsive-banner-height). Comme la
// barre de recherche, sa vue l'entoure d'un écart avec le haut de la page
// (--unresponsive-banner-gap) et de la place de son ombre, sur les côtés et
// en bas (--unresponsive-banner-shadow-size).
export const UNRESPONSIVE_BANNER_WIDTH = 400
export const UNRESPONSIVE_BANNER_HEIGHT = 40
export const UNRESPONSIVE_BANNER_GAP = 8
export const UNRESPONSIVE_BANNER_SHADOW_SIZE = 12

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
  // Place de chacune de ces pages avec ses outils de développement ancrés
  // (la même que la page sans eux) : c'est elle que partage la vue partagée.
  slots: Bounds[]
  // Vue partagée : position dans pages de celle de l'onglet actif, qui a le
  // clavier ; null pour une seule page.
  activeIndex: number | null
  // Part de la place de gauche que rend un double-clic sur l'écart.
  defaultRatio: number
  // Outils de développement ancrés à côté d'une page affichée (au plus un
  // par page), avec le bord où ils se trouvent.
  devtools: DevToolsLayout[]
  // Aucune page affichée (espace sans onglet, onglet vide) : la carte montre
  // l'écran d'accueil (PLU-86).
  isEmpty: boolean
}

export interface DevToolsLayout {
  bounds: Bounds
  dock: Exclude<DevToolsDock, 'window'>
}

// Fenêtre de la vignette d'un onglet glissé hors de Plume (PLU-137,
// src/main/tab-ghost.ts) : la largeur d'un onglet de la barre, et la place de
// son ombre tout autour (src/renderer/styles/tab-ghost.css).
export const TAB_GHOST_WIDTH = 272
export const TAB_GHOST_HEIGHT = 96

// Popup d'une extension (src/main/extensions.ts) : elle s'ouvre au coin de la
// page le plus proche de l'adresse, là où s'ouvre le menu des extensions,
// au même écart des bords de la page (--adblock-panel-gap).
export const EXTENSION_POPUP_GAP = 8
