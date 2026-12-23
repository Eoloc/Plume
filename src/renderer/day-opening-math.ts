// Accueil du matin (PLU-123) : les outils de calcul de sa scène, sans rien
// dessiner. Portés de la maquette validée par Alexandre le 23/12/2026 : ses
// réglages (courbes, ressorts) sont voulus, les garder tels quels.

export type Point = readonly [number, number]

export const TAU = Math.PI * 2

export const clamp = (value: number, min = 0, max = 1): number =>
  Math.min(max, Math.max(min, value))

export const mix = (from: number, to: number, part: number): number => from + (to - from) * part

// De 0 à 1 entre from et to, sans à-coup aux deux bouts.
export function smooth(from: number, to: number, value: number): number {
  const part = clamp((value - from) / (to - from))
  return part * part * (3 - 2 * part)
}

// Cloche : 1 en 0, presque rien au-delà de 2.
export const bell = (value: number): number => Math.exp(-value * value)

// Hasard toujours égal pour un même nombre : la scène se rejoue à l'identique
// (redimensionnement, tests).
export function noise(seed: number): number {
  const value = Math.sin(seed * 127.1 + 3.7) * 43758.5453
  return value - Math.floor(value)
}

// Élément d'une liste dont on sait qu'il existe.
export function item<T>(list: readonly T[], index: number): T {
  const value = list[index]
  if (value === undefined) throw new Error(`Rang ${String(index)} hors de la liste`)
  return value
}

// Ressort amorti : frequency en tours par seconde, damping de 0 (rebondit) à 1
// (se pose).
export class Spring {
  value: number
  speed = 0
  frequency: number
  damping: number

  constructor(value: number, frequency: number, damping: number) {
    this.value = value
    this.frequency = frequency
    this.damping = damping
  }

  step(target: number, dt: number, push = 0): void {
    const pulse = this.frequency * TAU
    this.speed +=
      ((target - this.value) * pulse * pulse - 2 * this.damping * pulse * this.speed + push) * dt
    this.value += this.speed * dt
  }
}

// Points d'un tracé SVG (commandes absolues M, L, C et Z), pour le déformer.
// steps : nombre de points de chaque morceau, dans l'ordre.
export function samplePath(path: string, steps: readonly number[]): Point[] {
  const points: Point[] = []
  let piece = 0
  for (const [, command, values = ''] of path.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const numbers = (values.match(/-?[\d.]+/g) ?? []).map(Number)
    const corners: Point[] = []
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      corners.push([item(numbers, i), item(numbers, i + 1)])
    }
    if (command === 'Z') continue
    if (command === 'M') {
      points.push(item(corners, 0))
      continue
    }
    const start = item(points, points.length - 1)
    const count = item(steps, piece)
    piece += 1
    for (let i = 1; i <= count; i += 1) {
      const t = i / count
      const u = 1 - t
      const along = (axis: 0 | 1): number => {
        if (command === 'L') return mix(start[axis], item(corners, 0)[axis], t)
        return (
          u * u * u * start[axis] +
          3 * u * u * t * item(corners, 0)[axis] +
          3 * u * t * t * item(corners, 1)[axis] +
          t * t * t * item(corners, 2)[axis]
        )
      }
      points.push([along(0), along(1)])
    }
  }
  return points
}
