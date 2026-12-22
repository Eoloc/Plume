// Calculs de la plume des paramètres (PLU-122, settings-sky.ts), sans DOM :
// la section en cours, la part de la plume à remplir, où défiler pour
// atteindre une section et où poser le duvet.

import type { Point } from '../shared/motion-origin'

// Mesures du panneau qui défile. tops : haut de chaque section visible, dans
// l'ordre de la page.
export interface ScrollMetrics {
  tops: readonly number[]
  clientHeight: number
  maxScroll: number
}

// Section en cours (son rang) et part déjà parcourue, de 0 à 1.
export interface Progress {
  index: number
  part: number
}

// Repère de la plume (VIEW_BOX, feather.ts) : la pointe, d'où part la couleur,
// et la distance qui la sépare du bout de la tige.
export const FEATHER_TIP: Point = { x: 378, y: 112 }
export const FEATHER_LENGTH = 364

// Marge d'arrondi : scrollTop s'arrête sur un pixel de l'écran, parfois un
// peu avant la valeur demandée.
const ROUNDING = 1

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

// Part du défilement déjà faite, de 0 (tout en haut) à 1 (tout en bas).
function scrolledPart(scrollTop: number, { maxScroll }: ScrollMetrics): number {
  return maxScroll > 0 ? clamp(scrollTop / maxScroll, 0, 1) : 0
}

// Ligne de lecture : elle descend du haut du panneau (en haut de la page)
// jusqu'à son bas (en bas de la page). Sans elle, les dernières sections, trop
// courtes pour monter jusqu'en haut, ne seraient jamais « en cours ».
export function progressAt(scrollTop: number, metrics: ScrollMetrics): Progress {
  const { tops, clientHeight, maxScroll } = metrics
  const line = scrollTop + scrolledPart(scrollTop, metrics) * clientHeight
  const index = Math.max(
    tops.findLastIndex((top) => top <= line),
    0
  )
  const top = tops[index] ?? 0
  const bottom = tops[index + 1] ?? maxScroll + clientHeight
  return { index, part: bottom > top ? clamp((line - top) / (bottom - top), 0, 1) : 1 }
}

// Part de la plume à colorer, de 0 à 1. Une section à peine commencée compte
// déjà pour moitié : la plume se remplit dès les premières.
export function fillFraction({ index, part }: Progress, count: number): number {
  return count > 0 ? clamp((index + Math.max(part, 0.5)) / count, 0, 1) : 0
}

// Défilement qui amène la ligne de lecture sur le haut d'une section.
export function scrollTopTo(index: number, metrics: ScrollMetrics): number {
  const { tops, clientHeight, maxScroll } = metrics
  if (maxScroll <= 0) return 0
  const top = tops[index] ?? 0
  return Math.min(Math.ceil(top / (1 + clientHeight / maxScroll)) + ROUNDING, maxScroll)
}

// Défilement d'une section ouverte par sa commande : son titre le plus haut
// possible, tant que c'est bien elle qui est en cours. Une section courte
// laisserait sinon la suivante passer devant.
export function scrollTopToOpen(index: number, metrics: ScrollMetrics): number {
  const top = Math.min(metrics.tops[index] ?? 0, metrics.maxScroll)
  if (index + 1 >= metrics.tops.length) return top
  const next = scrollTopTo(index + 1, metrics) - 2 * ROUNDING - 1
  return Math.max(Math.min(top, next), scrollTopTo(index, metrics))
}

// Le rachis et la tige, de la pointe au bout, en points rapprochés : la courbe
// « M362 138 C 312 200 250 272 198 334 » puis le trait jusqu'en (150 ; 396).
const SPINE: readonly Point[] = (() => {
  const curve = [
    { x: 362, y: 138 },
    { x: 312, y: 200 },
    { x: 250, y: 272 },
    { x: 198, y: 334 }
  ] as const
  const points: Point[] = [FEATHER_TIP]
  const steps = 40
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    const weights = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t ** 2 * (1 - t), t ** 3] as const
    const along = (axis: 'x' | 'y'): number =>
      weights[0] * curve[0][axis] +
      weights[1] * curve[1][axis] +
      weights[2] * curve[2][axis] +
      weights[3] * curve[3][axis]
    points.push({ x: along('x'), y: along('y') })
  }
  points.push({ x: 150, y: 396 })
  return points
})()

function distanceToTip({ x, y }: Point): number {
  return Math.hypot(x - FEATHER_TIP.x, y - FEATHER_TIP.y)
}

// Point de la nervure à cette distance de la pointe : là où s'arrête la
// couleur (un arc centré sur la pointe), et où se pose le duvet.
export function spinePoint(radius: number): Point {
  let previous = FEATHER_TIP
  for (const point of SPINE) {
    const far = distanceToTip(point)
    if (far >= radius) {
      const near = distanceToTip(previous)
      const part = far > near ? clamp((radius - near) / (far - near), 0, 1) : 1
      return {
        x: previous.x + (point.x - previous.x) * part,
        y: previous.y + (point.y - previous.y) * part
      }
    }
    previous = point
  }
  return previous
}
