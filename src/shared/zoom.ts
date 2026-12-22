// Zoom des pages, en pourcentage de la taille réelle (100). Il change par
// paliers, les mêmes que dans Chrome, et se mémorise par site (src/main/zoom.ts).

export const ZOOM_LEVELS: readonly number[] = [
  25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500
]

// Taille réelle.
export const DEFAULT_ZOOM = 100

export function isZoomLevel(value: unknown): value is number {
  return typeof value === 'number' && ZOOM_LEVELS.includes(value)
}

// Palier suivant (direction 1) ou précédent (-1) ; le zoom actuel s'il est
// déjà au bout. Un zoom entre deux paliers passe au plus proche dans la direction.
export function nextZoom(zoom: number, direction: 1 | -1): number {
  const levels = direction === 1 ? ZOOM_LEVELS : [...ZOOM_LEVELS].reverse()
  return levels.find((level) => (level - zoom) * direction > 0) ?? zoom
}

// « 125 % », avec l'espace insécable fine qui précède % en français.
export function formatZoom(zoom: number): string {
  return `${String(zoom)}\u202f%`
}

// « Zoom : 125 % » : infobulles du badge de l'adresse et de l'onglet.
export function zoomLabel(zoom: number): string {
  return `Zoom\u00a0: ${formatZoom(zoom)}`
}
