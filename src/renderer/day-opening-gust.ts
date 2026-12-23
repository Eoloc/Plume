// Accueil du matin (PLU-123) : les souffles de vent. Un souffle n'est jamais une
// ligne qui se déplace : c'est un ruban qui se déroule le long d'une ligne
// d'air, s'affine aux deux bouts, s'enroule et se résorbe. Porté de la
// maquette : garder ses réglages.

import { clamp, item, mix, smooth, TAU, type Point } from './day-opening-math.ts'
import { css, type Palette } from './day-opening-palette.ts'

export interface Gust {
  // Départ et durée, en secondes.
  at: number
  lasts: number
  path: readonly Point[]
  hasCurl: boolean
  // Nombre de filets (STRANDS), et leur épaisseur.
  strands: number
  power: number
  // Derrière le nuage et la plume, entre les deux, ou devant tout.
  place: 'behind' | 'over' | 'front'
}

// Points d'une ligne d'air, à intervalles réguliers.
const PATH_STEPS = 150

// Ligne d'air : elle passe par ces points, puis fait une boucle qui se resserre
// (curl : son rayon, et son sens, 1 ou -1).
export function airline(
  points: readonly Point[],
  curl: { r: number; direction: number } | null = null
): Point[] {
  const out: [number, number][] = []
  const last = item(points, points.length - 1)
  const p = [item(points, 0), ...points, last]
  for (let i = 1; i < p.length - 2; i += 1) {
    const [a, b, c, d] = [item(p, i - 1), item(p, i), item(p, i + 1), item(p, i + 2)]
    for (let j = 0; j < 18; j += 1) {
      const t = j / 18
      const along = (axis: 0 | 1): number =>
        0.5 *
        (2 * b[axis] +
          (c[axis] - a[axis]) * t +
          (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t +
          (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t * t * t)
      out.push([along(0), along(1)])
    }
  }
  out.push([last[0], last[1]])
  if (curl) {
    let [x, y] = last
    const [px, py] = item(out, out.length - 2)
    let angle = Math.atan2(y - py, x - px)
    const turns = 1.55
    const n = 64
    for (let i = 0; i < n; i += 1) {
      const u = i / n
      const r = curl.r * mix(1, 0.16, u ** 0.8)
      const da = (curl.direction * turns * TAU) / n
      // La courbure arrive en douceur : pas de cassure au début de la boucle.
      angle += da * smooth(0, 0.16, u)
      x += Math.cos(angle) * r * Math.abs(da)
      y += Math.sin(angle) * r * Math.abs(da)
      out.push([x, y])
    }
  }
  return evenly(out)
}

// Pas réguliers : le trait avance à vitesse constante sur la ligne.
function evenly(points: readonly Point[]): Point[] {
  const sums = [0]
  for (let i = 1; i < points.length; i += 1) {
    const a = item(points, i - 1)
    const b = item(points, i)
    sums.push(item(sums, i - 1) + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const total = item(sums, sums.length - 1)
  const even: Point[] = []
  for (let i = 0, j = 1; i <= PATH_STEPS; i += 1) {
    const s = (total * i) / PATH_STEPS
    while (j < points.length - 1 && item(sums, j) < s) j += 1
    const before = item(sums, j - 1)
    const t = clamp((s - before) / (item(sums, j) - before || 1))
    const a = item(points, j - 1)
    const b = item(points, j)
    even.push([mix(a[0], b[0], t), mix(a[1], b[1], t)])
  }
  return even
}

// Filets d'un souffle : ils partent ensemble, chacun avec son écart, son
// retard et la part de la ligne qu'il parcourt.
const STRANDS = [
  { gap: 0, late: 0, thick: 1, alpha: 1, from: 0, to: 1 },
  { gap: 9, late: 0.07, thick: 0.6, alpha: 0.62, from: 0.06, to: 0.8 },
  { gap: -8, late: 0.12, thick: 0.45, alpha: 0.5, from: 0.16, to: 0.66 },
  { gap: 17, late: 0.17, thick: 0.35, alpha: 0.36, from: 0.24, to: 0.6 }
] as const

// Points de chaque bord d'un filet.
const EDGE_STEPS = 72

export function drawGust(
  c: CanvasRenderingContext2D,
  gust: Gust,
  t: number,
  k: number,
  wind: Palette['wind']
): void {
  const progress = (t - gust.at) / gust.lasts
  if (progress <= 0 || progress >= 1.2) return
  const n = gust.path.length - 1
  for (const strand of STRANDS.slice(0, gust.strands)) {
    const q = progress - strand.late
    if (q <= 0) continue
    // La tête file, la queue la rattrape : le trait naît, s'allonge, puis se résorbe.
    const head = mix(strand.from, strand.to, 1 - (1 - clamp(q / 0.72)) ** 2.1)
    const tail = mix(strand.from, strand.to, smooth(0.2, 1, q) ** 1.15)
    if (head - tail < 0.004) continue
    const left: Point[] = []
    const right: Point[] = []
    for (let i = 0; i <= EDGE_STEPS; i += 1) {
      const u = i / EDGE_STEPS
      const s = mix(tail, head, u) * n
      const j = Math.min(n - 1, Math.floor(s))
      const a = item(gust.path, j)
      const b = item(gust.path, j + 1)
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const length = Math.hypot(dx, dy) || 1
      const nx = -dy / length
      const ny = dx / length
      const along = s / n
      const loose = gust.hasCurl ? 1 - smooth(0.55, 0.78, along) : 1
      const wave = Math.sin(along * 9 - t * 3.2 + strand.gap) * 3.4 * k * loose
      const off = strand.gap * k * (0.45 + 0.75 * Math.sin(along * 3 + 0.4)) * loose + wave
      const x = mix(a[0], b[0], s - j) + nx * off
      const y = mix(a[1], b[1], s - j) + ny * off
      const w = 1.75 * k * strand.thick * Math.sin(Math.PI * u ** 0.72) ** 0.85 * gust.power
      left.push([x + nx * w, y + ny * w])
      right.unshift([x - nx * w, y - ny * w])
    }
    c.beginPath()
    for (const point of [...left, ...right]) c.lineTo(...point)
    c.closePath()
    const fade = smooth(0, 0.1, q) * (1 - smooth(0.8, 1.02, q))
    c.fillStyle = css(wind, wind.alpha * strand.alpha * fade)
    c.fill()
  }
}
