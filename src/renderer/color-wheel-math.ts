// Cercle de couleurs (PLU-118), partie calcul : où une couleur se pose sur le
// disque, comment les pastilles s'écartent, et le ressort qui les fait bouger.
// color-wheel-scene.ts les dessine.
//
// Les points sont mesurés depuis le centre du disque, dont le rayon vaut
// toujours WHEEL_RADIUS : le dessin est agrandi ou réduit ensuite, d'un bloc.

import { customColor, type CustomColor } from '../shared/custom-color.ts'
import type { Point } from '../shared/motion-origin'

export const WHEEL_RADIUS = 160
// Rayon de la pastille qu'on déplace, et de celles des couleurs prêtes.
export const HANDLE_RADIUS = 18
export const PELLET_RADIUS = 10

// Écart gardé entre deux couleurs prêtes au repos, et entre l'une d'elles et
// la pastille qui passe.
const PELLET_GAP = 3
const HANDLE_GAP = 5
// Distance où la pastille lâchée s'aimante à une couleur prête.
const SNAP_DISTANCE = 15
// Passages de la répartition (spreadPoints) : au-delà, plus rien ne bouge.
const SPREAD_PASSES = 100

// Le rouge (0°) est en haut, et les teintes tournent dans le sens des
// aiguilles d'une montre.
export function colorToPoint({ hue, intensity }: CustomColor): Point {
  const angle = (hue * Math.PI) / 180
  const distance = intensity * WHEEL_RADIUS
  return { x: Math.sin(angle) * distance, y: -Math.cos(angle) * distance }
}

// Couleur sous un point ; hors du disque, celle du bord. Au centre exact,
// toutes les teintes se valent : 0°.
export function pointToColor({ x, y }: Point): CustomColor {
  const angle = x === 0 && y === 0 ? 0 : Math.atan2(x, -y)
  return customColor((angle * 180) / Math.PI, Math.hypot(x, y) / WHEEL_RADIUS)
}

// Ramène un point dans un disque.
export function clampToDisc({ x, y }: Point, radius = WHEEL_RADIUS): Point {
  const distance = Math.hypot(x, y)
  return distance <= radius ? { x, y } : { x: (x / distance) * radius, y: (y / distance) * radius }
}

// Places des couleurs prêtes : chacune au plus près de sa vraie place, sans
// en toucher une autre (les bleus et les orangés se superposeraient) ni
// dépasser du disque. Toujours le même résultat pour les mêmes couleurs.
export function spreadPoints(points: readonly Point[]): Point[] {
  const edge = WHEEL_RADIUS - PELLET_RADIUS - PELLET_GAP
  const minimum = 2 * PELLET_RADIUS + PELLET_GAP
  const placed = points.map((point) => clampToDisc(point, edge))
  for (let pass = 0; pass < SPREAD_PASSES; pass++) {
    placed.forEach((a, index) => {
      for (const b of placed.slice(index + 1)) {
        const x = b.x - a.x
        const y = b.y - a.y
        const distance = Math.hypot(x, y)
        if (distance >= minimum) continue
        const push = (minimum - distance) / 2
        // Deux points confondus s'écartent à l'horizontale.
        const unit = distance === 0 ? { x: 1, y: 0 } : { x: x / distance, y: y / distance }
        a.x -= unit.x * push
        a.y -= unit.y * push
        b.x += unit.x * push
        b.y += unit.y * push
      }
    })
    for (const point of placed) Object.assign(point, clampToDisc(point, edge))
  }
  return placed
}

// Couleur prête à laquelle s'aimante la pastille lâchée ici ; -1 si aucune
// n'est assez proche.
export function snapIndex(point: Point, homes: readonly Point[]): number {
  let nearest = -1
  let smallest = SNAP_DISTANCE
  homes.forEach((home, index) => {
    const distance = Math.hypot(home.x - point.x, home.y - point.y)
    if (distance > smallest) return
    nearest = index
    smallest = distance
  })
  return nearest
}

// Direction où une couleur prête a le plus de place, si la pastille se pose
// exactement sur elle : loin des autres couleurs, et dans le disque.
const SIDES = 24

export function freeSide(home: Point, homes: readonly Point[]): Point {
  const reach = HANDLE_RADIUS + PELLET_RADIUS + HANDLE_GAP
  let best = { x: 0, y: 1 }
  let widest = -Infinity
  for (let index = 0; index < SIDES; index++) {
    const angle = (index / SIDES) * Math.PI * 2
    const side = { x: Math.cos(angle), y: Math.sin(angle) }
    const x = home.x + side.x * reach
    const y = home.y + side.y * reach
    const toEdge = WHEEL_RADIUS - Math.hypot(x, y)
    const room = Math.min(
      toEdge * 2,
      ...homes
        .filter((other) => other !== home)
        .map((other) => Math.hypot(other.x - x, other.y - y))
    )
    if (room <= widest) continue
    best = side
    widest = room
  }
  return best
}

// Place d'une couleur prête quand la pastille est en `handle` : elle s'écarte
// juste assez pour la laisser passer. Juste dessous, elle part du côté `side`
// (freeSide).
export function stepAside(home: Point, handle: Point, side: Point): Point {
  const reach = HANDLE_RADIUS + PELLET_RADIUS + HANDLE_GAP
  const x = home.x - handle.x
  const y = home.y - handle.y
  const distance = Math.hypot(x, y)
  if (distance >= reach) return home
  const unit = distance < 1 ? side : { x: x / distance, y: y / distance }
  return { x: handle.x + unit.x * reach, y: handle.y + unit.y * reach }
}

export interface Spring {
  value: number
  velocity: number
}

// Un ressort : raideur (plus elle est grande, plus il va vite) et
// amortissement (plus il est faible, plus il rebondit).
export interface SpringShape {
  stiffness: number
  damping: number
}

// Pas de calcul, en secondes : assez court pour que le ressort reste stable
// après une image en retard.
const SPRING_STEP = 1 / 240

// Fait avancer le ressort vers sa cible, de `seconds`.
export function stepSpring(
  spring: Spring,
  target: number,
  { stiffness, damping }: SpringShape,
  seconds: number
): void {
  for (let left = seconds; left > 0; left -= SPRING_STEP) {
    const step = Math.min(left, SPRING_STEP)
    spring.velocity += (stiffness * (target - spring.value) - damping * spring.velocity) * step
    spring.value += spring.velocity * step
  }
}

// Une flèche du clavier : gauche et droite tournent, haut et bas vont vers le
// bord et vers le centre ; avec Maj, d'un plus grand pas. null : autre touche.
const HUE_STEP = 3
const INTENSITY_STEP = 0.03
const LARGE_STEP = 5

export function moveByKey(
  { hue, intensity }: CustomColor,
  key: string,
  isLarge: boolean
): CustomColor | null {
  const steps = isLarge ? LARGE_STEP : 1
  switch (key) {
    case 'ArrowLeft':
      return customColor(hue - HUE_STEP * steps, intensity)
    case 'ArrowRight':
      return customColor(hue + HUE_STEP * steps, intensity)
    case 'ArrowUp':
      return customColor(hue, intensity + INTENSITY_STEP * steps)
    case 'ArrowDown':
      return customColor(hue, intensity - INTENSITY_STEP * steps)
    default:
      return null
  }
}

// « Teinte 210°, intensité 60 % », pour l'écran et les lecteurs d'écran.
export function describeColor({ hue, intensity }: CustomColor): string {
  return `Teinte ${String(hue)}°, intensité ${String(Math.round(intensity * 100))} %`
}
