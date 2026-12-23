// Accueil du matin (PLU-123) : la plume du logo, souple. Ce n'est pas un dessin
// qu'on déplace : sa hampe plie, elle tourne sur elle-même, ses barbes
// frémissent au vent. Portée de la maquette : garder ses réglages.

import {
  bell,
  clamp,
  item,
  mix,
  noise,
  samplePath,
  Spring,
  type Point
} from './day-opening-math.ts'
import { css, type Palette } from './day-opening-palette.ts'
import { FEATHER_PATHS } from './feather.ts'

// Le contour exact du logo est exprimé le long de la hampe : s de 0 (le bout du
// tuyau) à 1 (la pointe), d l'écart de part et d'autre. Plier la hampe plie
// donc toute la plume.
const OUTLINE = samplePath(FEATHER_PATHS.vane, [22, 14, 4, 4, 16, 4, 6, 20])
const QUILL = samplePath(FEATHER_PATHS.quill, [6]).reverse()
const RACHIS = samplePath(FEATHER_PATHS.rachis, [22]).reverse()
const BASE = item(QUILL, 0)
const TIP = item(OUTLINE, 0)
const LENGTH = Math.hypot(TIP[0] - BASE[0], TIP[1] - BASE[1])
const AXIS: Point = [(TIP[0] - BASE[0]) / LENGTH, (TIP[1] - BASE[1]) / LENGTH]

function toShaft([x, y]: Point): Point {
  const dx = x - BASE[0]
  const dy = y - BASE[1]
  return [(dx * AXIS[0] + dy * AXIS[1]) / LENGTH, (dy * AXIS[0] - dx * AXIS[1]) / LENGTH]
}

const VANE = OUTLINE.map(toShaft)
const SHAFT = [...QUILL, ...RACHIS.slice(1)].map(toShaft)
// Le bord tourné vers l'astre : de la pointe au bas du vexille.
const LIT_EDGE = VANE.slice(0, 36)

// Écart de la hampe, légèrement courbe, à la hauteur s.
function shaftAt(s: number): number {
  let i = 1
  while (i < SHAFT.length - 1 && item(SHAFT, i)[0] < s) i += 1
  const a = item(SHAFT, i - 1)
  const b = item(SHAFT, i)
  return mix(a[1], b[1], clamp((s - a[0]) / (b[0] - a[0])))
}

// Largeur de la plume d'un côté (side : -1 ou 1) à la hauteur s : le bord le
// plus loin.
function edgeAt(s: number, side: number): number {
  let best = 0
  VANE.forEach((a, i) => {
    const b = item(VANE, (i + 1) % VANE.length)
    if ((a[0] - s) * (b[0] - s) > 0 || a[0] === b[0]) return
    const d = mix(a[1], b[1], (s - a[0]) / (b[0] - a[0]))
    if (d * side > best * side) best = d
  })
  return best
}

// Barbes : elles partent de la hampe et filent vers la pointe, jusqu'au bord.
interface Barb {
  start: Point
  middle: Point
  end: Point
  isLight: boolean
}
const BARBS: Barb[] = []
for (const side of [-1, 1]) {
  for (let i = 0; i < 34; i += 1) {
    const s = 0.235 + (i / 34) * 0.69 + noise(i + side * 7) * 0.008
    const end = Math.min(0.985, s + 0.075)
    const edge = edgeAt(end, side)
    if (edge * side <= shaftAt(end) * side + 0.012) continue
    BARBS.push({
      start: [s, shaftAt(s)],
      middle: [mix(s, end, 0.45), mix(shaftAt(s), edge, 0.55)],
      end: [end, edge],
      isLight: noise(i * 3 + side) > 0.5
    })
  }
}

// Reflet, au milieu d'une des deux moitiés.
const SHEEN: Point[] = []
for (let s = 0.25; s <= 0.97; s += 0.04) SHEEN.push([s, mix(shaftAt(s), edgeAt(s, 1), 0.5)])

const SEGMENTS = 48

export class Feather {
  readonly size: number
  x = 0
  y = 0
  // Direction de la hampe, en son milieu.
  readonly angle = new Spring(-0.6, 1.25, 0.5)
  // Courbure, d'un bout à l'autre.
  readonly bend = new Spring(-0.4, 1.5, 0.3)
  // Rotation autour de la hampe.
  readonly roll = new Spring(0.2, 0.9, 0.55)
  flutter = 0
  phase = 0
  // Part du tuyau enfouie dans le nuage.
  sunk = 0
  // Colonne vertébrale : place et direction, du tuyau à la pointe.
  private spine: [number, number, number][] = []
  private wide: Point = [1, 1]

  constructor(size: number) {
    this.size = size
  }

  // On avance le long de la hampe en tournant avec elle. À appeler après
  // chaque changement, avant at() et draw().
  build(): void {
    const spine: [number, number, number][] = []
    const step = this.size / SEGMENTS
    let x = 0
    let y = 0
    let middle: Point = [0, 0]
    for (let i = 0; i <= SEGMENTS; i += 1) {
      const s = i / SEGMENTS
      const k = s - 0.5
      const wave = this.flutter * Math.sin(this.phase - s * 7.5) * (0.25 + s * s)
      const a = this.angle.value + this.bend.value * (k + k * Math.abs(k) * 0.9) + wave
      if (i > 0) {
        x += Math.cos(a) * step
        y += Math.sin(a) * step
      }
      spine.push([x, y, a])
      if (i === SEGMENTS / 2) middle = [x, y]
    }
    for (const point of spine) {
      point[0] += this.x - middle[0]
      point[1] += this.y - middle[1]
    }
    this.spine = spine
    // Vue de trois quarts : les deux moitiés ne se présentent pas pareil.
    this.wide = [
      Math.max(0.3, Math.cos(this.roll.value - 0.35)),
      Math.max(0.24, Math.cos(this.roll.value + 0.42))
    ]
  }

  // Place à l'écran d'un point de la plume.
  at(s: number, d: number): Point {
    const place = clamp(s) * SEGMENTS
    const i = Math.min(SEGMENTS - 1, Math.floor(place))
    const t = place - i
    const p = item(this.spine, i)
    const q = item(this.spine, i + 1)
    const a = mix(p[2], q[2], t)
    const w = d * this.size * this.wide[d < 0 ? 0 : 1]
    // Les barbes au vent plient un peu plus que la hampe.
    const lag = this.flutter * 0.6 * Math.sin(this.phase * 1.3 - s * 11) * Math.abs(d) * this.size
    return [
      mix(p[0], q[0], t) - Math.sin(a) * w + Math.cos(a) * lag,
      mix(p[1], q[1], t) + Math.cos(a) * w + Math.sin(a) * lag
    ]
  }

  outline(c: CanvasRenderingContext2D): void {
    c.beginPath()
    this.trace(c, VANE)
    c.closePath()
  }

  // isSmall : à la taille d'une icône (petits bonheurs, PLU-124), ni duvet ni
  // barbes, qui brouilleraient le dessin ; le mouvement est le même.
  draw(c: CanvasRenderingContext2D, palette: Palette, isSmall = false): void {
    const z = this.size
    const { featherSheen: sheen } = palette
    c.save()
    c.lineCap = 'round'
    c.lineJoin = 'round'

    // Duvet, à la base : quelques brins fins qui bougent les premiers.
    c.lineWidth = z * 0.0055
    for (let i = 0; i < (isSmall ? 0 : 9); i += 1) {
      const side = i % 2 ? 1 : -1
      const s = 0.165 + i * 0.011
      const sway = Math.sin(this.phase * 0.9 + i * 1.7) * (0.012 + this.flutter * 0.16)
      const length = 0.022 + noise(i + 40) * 0.018
      this.curve(
        c,
        [s, shaftAt(s)],
        [s + length * 0.35, side * length * 0.75 + sway],
        [s + length * (0.5 + noise(i) * 0.6), side * length + sway * 2.4]
      )
      c.strokeStyle = i % 3 ? css(palette.down, 0.55) : css(palette.featherTip, 0.6)
      c.stroke()
    }

    const paint = c.createLinearGradient(...this.at(1, 0), ...this.at(0.22, 0))
    paint.addColorStop(0, css(palette.featherTip))
    paint.addColorStop(0.3, css(palette.featherMiddle))
    paint.addColorStop(1, css(palette.featherBase))
    this.outline(c)
    c.fillStyle = paint
    c.fill()

    c.save()
    this.outline(c)
    c.clip()
    // Volume : la moitié du dessous dans l'ombre, un reflet le long de l'autre.
    c.beginPath()
    this.trace(c, SHAFT)
    for (let s = 1; s >= 0.15; s -= 0.05) c.lineTo(...this.at(s, -0.3))
    c.closePath()
    c.fillStyle = css(palette.featherShade, 0.06 + 0.07 * clamp(this.roll.value))
    c.fill()
    c.beginPath()
    this.trace(c, SHEEN)
    c.strokeStyle = css(sheen, 0.16 + 0.12 * Math.cos(this.roll.value * 2 + 0.4))
    c.lineWidth = z * 0.035
    c.filter = `blur(${(z * 0.014).toFixed(1)}px)`
    c.stroke()
    c.filter = 'none'
    // Barbes, à peine visibles : elles donnent la matière sans changer la silhouette.
    c.lineWidth = z * 0.0042
    for (const { start, middle, end, isLight } of isSmall ? [] : BARBS) {
      this.curve(c, start, middle, end)
      c.strokeStyle = isLight ? css(sheen, 0.15) : css(palette.featherBarb)
      c.stroke()
    }
    c.restore()

    // Liseré de lumière sur le bord tourné vers l'astre.
    c.beginPath()
    this.trace(c, LIT_EDGE)
    c.strokeStyle = css(sheen, 0.32)
    c.lineWidth = z * 0.006
    c.stroke()

    // La hampe, d'épaisseur qui diminue jusqu'à la pointe.
    const left: Point[] = []
    const right: Point[] = []
    for (let s = this.sunk; s <= 0.955; s += 0.035) {
      const d = shaftAt(s)
      const half = mix(0.0135, 0.0035, clamp((s - 0.05) / 0.9))
      left.push(this.at(s, d - half / this.wide[0]))
      right.unshift(this.at(s, d + half / this.wide[1]))
    }
    c.beginPath()
    for (const point of [...left, ...right]) c.lineTo(...point)
    c.closePath()
    const stem = c.createLinearGradient(...this.at(0, 0), ...this.at(0.42, 0))
    stem.addColorStop(0, css(palette.featherQuill))
    stem.addColorStop(1, css(sheen, 0.88))
    c.fillStyle = stem
    c.fill()
    c.restore()
  }

  // Ombre de la plume sur ce qu'elle survole : large et pâle de loin, nette au
  // contact. gap : distance qui l'en sépare, à l'échelle 1 ; k : l'échelle ;
  // opacity : ce qu'il en reste au départ.
  drawShadow(
    c: CanvasRenderingContext2D,
    palette: Palette,
    { gap, k, opacity }: { gap: number; k: number; opacity: number }
  ): void {
    c.filter = `blur(${((3.5 + gap * 0.14) * k).toFixed(1)}px)`
    c.globalAlpha = bell(gap / 62) * 0.42 * opacity
    c.translate(-7 * k, (15 + gap * 0.5) * k)
    this.outline(c)
    c.fillStyle = css(palette.shadow)
    c.fill()
  }

  private trace(c: CanvasRenderingContext2D, points: readonly Point[]): void {
    for (const [s, d] of points) c.lineTo(...this.at(s, d))
  }

  private curve(c: CanvasRenderingContext2D, from: Point, through: Point, to: Point): void {
    c.beginPath()
    c.moveTo(...this.at(...from))
    c.quadraticCurveTo(...this.at(...through), ...this.at(...to))
  }
}
