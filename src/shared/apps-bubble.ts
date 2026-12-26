// Bulle du bouton Apps (PLU-132) : sa place, la zone qui la garde ouverte et
// ce qu'elle rend à la page. Logique pure, sans Electron, testée par
// apps-bubble.test.ts ; le main s'en sert (src/main/apps-bubble.ts).

import type { Bounds, TabPosition } from './layout'
import type { Point } from './motion-origin'

// Taille de la bulle, sans son ombre, et place de l'ombre autour d'elle dans
// sa vue : égales aux jetons --apps-* de tokens.css (le test le vérifie). La
// largeur suit le nombre d'applications : 226 px pour trois, comme la maquette.
export const APPS_BUBBLE_HEIGHT = 117
export const APPS_BUBBLE_SHADOW = { top: 32, side: 48, bottom: 64 } as const
const PADDING = 9
const TILE_WIDTH = 200 / 3
const TILE_GAP = 4

// Écart avec le bouton, et avec les bords de la fenêtre.
const BUTTON_GAP = 4
const WINDOW_MARGIN = 7

// Le bouton et la bulle forment une seule zone, élargie de cette marge ; un
// écart de main plus court que ce délai ne ferme rien.
export const APPS_ZONE_MARGIN = 12
export const APPS_LEAVE_DELAY_MS = 220

export function appsBubbleWidth(count: number): number {
  return 2 * PADDING + Math.round(count * TILE_WIDTH) + (count - 1) * TILE_GAP
}

// La bulle s'ouvre sous le bouton, ou au-dessus quand la barre est en bas ;
// elle s'aligne sur le bord droit du bouton et reste entière dans la fenêtre.
export function placeAppsBubble(
  button: Bounds,
  position: TabPosition,
  window: { width: number; height: number },
  count: number
): { card: Bounds; isAbove: boolean } {
  const width = appsBubbleWidth(count)
  const height = APPS_BUBBLE_HEIGHT
  const isAbove = position === 'bottom'
  const clamp = (value: number, size: number, limit: number): number =>
    Math.round(Math.max(WINDOW_MARGIN, Math.min(value, limit - WINDOW_MARGIN - size)))
  const y = isAbove ? button.y - BUTTON_GAP - height : button.y + button.height + BUTTON_GAP
  return {
    card: {
      x: clamp(button.x + button.width - width, width, window.width),
      y: clamp(y, height, window.height),
      width,
      height
    },
    isAbove
  }
}

// Vue de la bulle : elle, et la place de son ombre.
export function withShadow({ x, y, width, height }: Bounds): Bounds {
  const { top, side, bottom } = APPS_BUBBLE_SHADOW
  return { x: x - side, y: y - top, width: width + 2 * side, height: height + top + bottom }
}

export function contains({ x, y, width, height }: Bounds, point: Point, margin = 0): boolean {
  return (
    point.x >= x - margin &&
    point.x < x + width + margin &&
    point.y >= y - margin &&
    point.y < y + height + margin
  )
}

export function isInAppsZone(point: Point, button: Bounds, card: Bounds): boolean {
  return contains(button, point, APPS_ZONE_MARGIN) || contains(card, point, APPS_ZONE_MARGIN)
}

// La souris et la zone : y est-elle déjà entrée, et depuis quand en est-elle
// sortie (null : elle y est, ou n'y est jamais entrée).
export interface AppsPresence {
  hasEntered: boolean
  leftAt: number | null
}

export const NEVER_ENTERED: AppsPresence = { hasEntered: false, leftAt: null }

export function nextPresence(
  { hasEntered, leftAt }: AppsPresence,
  isInside: boolean,
  now: number
): AppsPresence {
  if (isInside) return { hasEntered: true, leftAt: null }
  return { hasEntered, leftAt: hasEntered ? (leftAt ?? now) : null }
}

export function hasLeftZone({ leftAt }: AppsPresence, now: number): boolean {
  return leftAt !== null && now - leftAt >= APPS_LEAVE_DELAY_MS
}

// Geste de la souris reçu par la vue de la bulle à côté de celle-ci (sur son
// ombre) : il est pour ce qu'il y a dessous, le main le lui rend. En
// coordonnées de la vue.
export interface AppsBubbleMouse {
  type: 'down' | 'move' | 'up' | 'wheel'
  x: number
  y: number
  button: 'left' | 'middle' | 'right'
  clickCount: number
  // Défilement de la molette, dans le sens du DOM (positif vers le bas).
  deltaX: number
  deltaY: number
  modifiers: ('shift' | 'control' | 'alt' | 'meta')[]
}

const MOUSE_TYPES: readonly unknown[] = ['down', 'move', 'up', 'wheel']
const MOUSE_BUTTONS: readonly unknown[] = ['left', 'middle', 'right']
const MODIFIERS: readonly unknown[] = ['shift', 'control', 'alt', 'meta']
const MAX_MOUSE_VALUE = 100000

export function isAppsBubbleMouse(data: unknown): data is AppsBubbleMouse {
  if (typeof data !== 'object' || data === null) return false
  const { type, x, y, button, clickCount, deltaX, deltaY, modifiers } = data as Record<
    string,
    unknown
  >
  const isNumber = (value: unknown): boolean =>
    typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_MOUSE_VALUE
  return (
    MOUSE_TYPES.includes(type) &&
    MOUSE_BUTTONS.includes(button) &&
    [x, y, clickCount, deltaX, deltaY].every(isNumber) &&
    Array.isArray(modifiers) &&
    modifiers.length <= MODIFIERS.length &&
    modifiers.every((modifier) => MODIFIERS.includes(modifier))
  )
}
