// Une vue flottante (bulle du bouton Apps, note rapide) reçoit tous les clics de
// son rectangle, même là où elle est transparente : sur son ombre, par exemple.
// Un tel geste est pour ce qu'il y a dessous, et le main le lui rend
// (src/main/pass-mouse.ts). Sans Electron, testé par pass-mouse.test.ts.

// En coordonnées de la vue.
export interface PassedMouse {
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

export function isPassedMouse(data: unknown): data is PassedMouse {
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
