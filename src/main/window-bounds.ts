// Calcul de l'emplacement d'une fenêtre de Plume à son ouverture, d'après
// celui qu'elle avait à la fermeture (window-state.json, src/main/window-state.ts)
// et les écrans branchés maintenant. Fonctions pures, sans Electron : elles se
// testent seules (window-bounds.test.ts, npm test).
//
// Toutes les coordonnées sont celles d'Electron (pixels indépendants de la
// mise à l'échelle, origine en haut à gauche de l'écran principal) : un écran
// placé à gauche ou au-dessus du principal a des coordonnées négatives.

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

// Un écran branché : sa zone de travail (l'écran moins la barre des tâches de
// Windows, ou la barre des menus et le Dock de macOS).
export interface DisplayArea {
  id: number
  workArea: Rect
  isPrimary: boolean
}

// Emplacement à donner à une fenêtre : ses bornes normales (celles de la
// fenêtre non agrandie, où la ramène le bouton Restaurer) et si elle s'ouvre
// agrandie.
export interface WindowPlacement {
  bounds: Rect
  isMaximized: boolean
}

// État enregistré à la fermeture : l'emplacement, et l'écran où se trouvait
// la fenêtre (son identifiant et sa zone de travail d'alors).
export interface SavedWindowState extends WindowPlacement {
  display: { id: number; workArea: Rect }
}

// Version du format de window-state.json : un fichier d'un autre format est ignoré.
export const WINDOW_STATE_VERSION = 1
// Taille d'une fenêtre au premier lancement, et taille minimale (celle
// donnée à la création de la fenêtre, src/main/index.ts).
export const DEFAULT_WINDOW_SIZE = { width: 1200, height: 800 }
export const MIN_WINDOW_SIZE = { width: 480, height: 320 }
// Une fenêtre reste utilisable tant qu'au moins cette part de son bord haut
// est dans la zone de travail d'un écran : de quoi la saisir pour la déplacer.
const GRAB_SIZE = { width: 100, height: 50 }
// Décalage d'une nouvelle fenêtre par rapport à celle déjà ouverte (en
// cascade, comme Chrome), pour ne pas la recouvrir exactement.
const CASCADE_OFFSET = 30

// Le fichier vient du disque : on vérifie chaque valeur avant de s'en servir.
// null si le contenu n'est pas un état valable (autre format, valeur
// manquante, taille nulle…).
export function parseWindowState(data: unknown): SavedWindowState | null {
  if (!isRecord(data) || data['version'] !== WINDOW_STATE_VERSION) return null
  const bounds = parseRect(data['bounds'])
  const display = data['display']
  if (!bounds || typeof data['isMaximized'] !== 'boolean' || !isRecord(display)) return null
  const displayId = display['id']
  const workArea = parseRect(display['workArea'])
  if (typeof displayId !== 'number' || !Number.isFinite(displayId) || !workArea) return null
  return { bounds, isMaximized: data['isMaximized'], display: { id: displayId, workArea } }
}

// Contenu de window-state.json pour un état.
export function serializeWindowState(state: SavedWindowState): object {
  return { version: WINDOW_STATE_VERSION, ...state }
}

// Premier lancement : taille par défaut, centrée sur l'écran principal (et
// réduite si elle n'y tient pas).
export function defaultPlacement(displays: readonly DisplayArea[]): WindowPlacement {
  const area = primaryDisplay(displays)?.workArea
  const size = DEFAULT_WINDOW_SIZE
  if (!area) return { bounds: { x: 0, y: 0, ...size }, isMaximized: false }
  return { bounds: centerIn(size, area), isMaximized: false }
}

// Emplacement de la fenêtre à sa réouverture : celui enregistré, tant que son
// écran est toujours là et que la fenêtre reste assez visible pour être
// saisie. Sinon, elle est recentrée sur l'écran le plus proche (ou le
// principal), réduite si besoin, et reste agrandie si elle l'était.
export function restorePlacement(
  saved: SavedWindowState | null,
  displays: readonly DisplayArea[]
): WindowPlacement {
  if (!saved) return defaultPlacement(displays)
  const { bounds, isMaximized } = saved
  // L'écran enregistré, retrouvé par son identifiant, ou par sa zone de
  // travail si Windows lui en a donné un autre.
  const savedDisplay = displays.find(
    ({ id, workArea }) => id === saved.display.id || isSameRect(workArea, saved.display.workArea)
  )
  if (savedDisplay && isGrabbable(bounds, displays)) {
    const area = savedDisplay.workArea
    // Agrandie, la fenêtre l'est sur l'écran qui contient ses bornes normales :
    // si elles sont sur un autre écran que celui où elle était agrandie, elles
    // y sont ramenées, au centre.
    if (isMaximized && matchingDisplay(bounds, displays) !== savedDisplay) {
      return { bounds: centerIn(bounds, area), isMaximized }
    }
    // Résolution ou mise à l'échelle changée depuis : la fenêtre est ramenée
    // dans la zone de travail si elle en dépasse. Sinon, rien ne bouge : une
    // fenêtre laissée à cheval sur deux écrans, ou en partie hors de l'écran,
    // revient telle quelle.
    if (!isSameRect(area, saved.display.workArea)) {
      return { bounds: clampInto(bounds, area), isMaximized }
    }
    return { bounds, isMaximized }
  }
  // Écran débranché, ou fenêtre hors de portée : repli sur l'écran qui
  // recouvre le plus la fenêtre, sinon sur l'écran principal.
  const fallback = matchingDisplay(bounds, displays) ?? primaryDisplay(displays)
  if (!fallback) return { bounds, isMaximized }
  return { bounds: centerIn(bounds, fallback.workArea), isMaximized }
}

// Emplacement d'une nouvelle fenêtre ouverte alors qu'une autre l'est déjà :
// même taille et même état, décalée en diagonale. Si elle sort ainsi de la
// zone de travail, elle repart de son coin haut gauche.
export function cascadePlacement(
  from: WindowPlacement,
  displays: readonly DisplayArea[]
): WindowPlacement {
  const area = (matchingDisplay(from.bounds, displays) ?? primaryDisplay(displays))?.workArea
  const bounds = {
    ...from.bounds,
    x: from.bounds.x + CASCADE_OFFSET,
    y: from.bounds.y + CASCADE_OFFSET
  }
  if (!area) return { bounds, isMaximized: from.isMaximized }
  const size = fitSize(bounds, area)
  const fits =
    bounds.x >= area.x &&
    bounds.y >= area.y &&
    bounds.x + size.width <= area.x + area.width &&
    bounds.y + size.height <= area.y + area.height
  return {
    bounds: fits ? { ...bounds, ...size } : { x: area.x, y: area.y, ...size },
    isMaximized: from.isMaximized
  }
}

// Point d'une fenêtre, depuis son coin haut gauche, et la taille qu'elle avait.
export interface Offset {
  x: number
  y: number
  width: number
  height: number
}

// Nouvelle fenêtre pour un onglet lâché au point `cursor` (PLU-137) : de la
// taille `size`, posée pour que la souris y soit au même endroit que dans la
// fenêtre d'où il vient (en proportion, si celle-ci était agrandie), puis
// ramenée juste assez pour tenir dans la zone de travail de l'écran.
export function tornWindowBounds(
  cursor: { x: number; y: number },
  grab: Offset,
  size: { width: number; height: number },
  area: Rect
): Rect {
  const { width, height } = fitSize(size, area)
  const share = (position: number, total: number): number =>
    total > 0 ? Math.min(1, Math.max(0, position / total)) : 0
  return clampInto(
    {
      x: Math.round(cursor.x - share(grab.x, grab.width) * width),
      y: Math.round(cursor.y - share(grab.y, grab.height) * height),
      width,
      height
    },
    area
  )
}

// Vrai si le point est hors du rectangle, à plus de `margin` de ses bords.
export function isOutside(point: { x: number; y: number }, rect: Rect, margin: number): boolean {
  return (
    point.x < rect.x - margin ||
    point.y < rect.y - margin ||
    point.x >= rect.x + rect.width + margin ||
    point.y >= rect.y + rect.height + margin
  )
}

// Écran qui recouvre la plus grande part du rectangle (comme
// screen.getDisplayMatching), undefined s'il n'en touche aucun.
export function matchingDisplay(
  rect: Rect,
  displays: readonly DisplayArea[]
): DisplayArea | undefined {
  let best: DisplayArea | undefined
  let bestArea = 0
  for (const display of displays) {
    const overlap = intersection(rect, display.workArea)
    const area = overlap ? overlap.width * overlap.height : 0
    if (area > bestArea) {
      best = display
      bestArea = area
    }
  }
  return best
}

function primaryDisplay(displays: readonly DisplayArea[]): DisplayArea | undefined {
  return displays.find(({ isPrimary }) => isPrimary) ?? displays[0]
}

// Vrai si une part suffisante du bord haut de la fenêtre est dans la zone de
// travail d'un écran.
function isGrabbable(bounds: Rect, displays: readonly DisplayArea[]): boolean {
  const top = { ...bounds, height: Math.min(GRAB_SIZE.height, bounds.height) }
  return displays.some(({ workArea }) => {
    const overlap = intersection(top, workArea)
    return (
      overlap !== null &&
      overlap.width >= Math.min(GRAB_SIZE.width, bounds.width) &&
      overlap.height >= top.height
    )
  })
}

// Taille ramenée à la zone de travail, sans descendre sous la taille minimale.
function fitSize(
  size: { width: number; height: number },
  area: Rect
): {
  width: number
  height: number
} {
  return {
    width: Math.max(Math.min(size.width, area.width), MIN_WINDOW_SIZE.width),
    height: Math.max(Math.min(size.height, area.height), MIN_WINDOW_SIZE.height)
  }
}

// Rectangle de cette taille (réduite si besoin) centré dans la zone.
function centerIn(size: { width: number; height: number }, area: Rect): Rect {
  const { width, height } = fitSize(size, area)
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height
  }
}

// Rectangle réduit si besoin, puis déplacé juste assez pour tenir dans la zone.
function clampInto(bounds: Rect, area: Rect): Rect {
  const { width, height } = fitSize(bounds, area)
  return {
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
    width,
    height
  }
}

function intersection(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const width = Math.min(a.x + a.width, b.x + b.width) - x
  const height = Math.min(a.y + a.height, b.y + b.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

function isSameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

// Rectangle aux valeurs entières finies et à la taille positive.
function parseRect(data: unknown): Rect | null {
  if (!isRecord(data)) return null
  const { x, y, width, height } = data
  if (![x, y, width, height].every((value) => Number.isSafeInteger(value))) return null
  const rect = { x, y, width, height } as Rect
  return rect.width > 0 && rect.height > 0 ? rect : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
