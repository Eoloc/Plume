// Couleur personnalisée d'un espace ou d'un profil (PLU-118) : un point du
// cercle de couleurs (src/renderer/color-wheel.ts), donné par sa teinte
// (l'angle) et son intensité (la distance au centre). Elle s'enregistre telle
// quelle dans spaces.json, à la place de l'identifiant d'une couleur prête :
//   "color": { "hue": 210, "intensity": 0.6 }
//
// Ce point donne la pastille ; le cadre de la fenêtre en est dérivé. Dans
// chaque thème, tous les cadres ont la même clarté et une couleur plafonnée,
// comme les couleurs prêtes : aucun point du cercle ne donne un cadre criard,
// ni un texte illisible (custom-color.test.ts le vérifie).
//
// Les calculs passent par OKLab, un espace où un même écart se voit autant
// quelle que soit la couleur : les dégradés y restent réguliers.

import {
  DEFAULT_SPACE_COLOR,
  isSpaceColorId,
  SPACE_COLORS,
  type SpaceColor,
  type SpaceColorId
} from './space-colors.ts'

export interface CustomColor {
  // Teinte, en degrés entiers : de 0 à 359.
  hue: number
  // De 0 (gris doux, au centre) à 1 (couleur vive, au bord), au centième.
  intensity: number
}

// Couleur d'un espace ou d'un profil : une de la liste, ou personnalisée.
export type TintColor = SpaceColorId | CustomColor

// Ce que l'interface affiche d'une couleur, prête ou personnalisée.
export type Tint = Readonly<Pick<SpaceColor, 'name' | 'light' | 'dark' | 'swatch'>>

const CUSTOM_COLOR_NAME = 'Couleur personnalisée'

// Dernières couleurs personnalisées proposées sous le cercle.
export const MAX_RECENT_COLORS = 6

// Clarté des cadres (L* de la CIE, de 0 à 100, liée au contraste du texte) et
// part de couleur au plus (chroma OKLab), dans chaque thème.
const FRAME_LIGHT = { lightness: 93, chroma: 0.042 }
const FRAME_DARK = { lightness: 11.5, chroma: 0.05 }

// Centre du cercle : un blanc à peine violet, comme les gris de Plume.
const CENTER = '#f4f3f8'

type Triple = readonly [number, number, number]

function toLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function fromLinear(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
}

function linearToLab([red, green, blue]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

function labToLinear([lightness, a, b]: Triple): Triple {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ]
}

export function hexToLab(color: string): Triple {
  const channel = (start: number): number =>
    toLinear(parseInt(color.slice(start, start + 2), 16) / 255)
  return linearToLab([channel(1), channel(3), channel(5)])
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

function linearToHex(color: Triple): string {
  const channel = (value: number): string =>
    Math.round(fromLinear(clamp(value)) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${color.map(channel).join('')}`
}

// Couleur la plus vive d'une teinte (celle de Photoshop : saturation et
// luminosité au plus haut).
function computePure(hue: number): Triple {
  const channel = (offset: number): number => {
    const k = (offset + hue / 60) % 6
    return toLinear(1 - clamp(Math.min(k, 4 - k)))
  }
  return linearToLab([channel(5), channel(3), channel(1)])
}

const CENTER_LAB = hexToLab(CENTER)
const PURE: readonly Triple[] = Array.from({ length: 360 }, (_, hue) => computePure(hue))

// Bord du cercle : chaque teinte est la moyenne de ses voisines, de moins en
// moins comptées avec la distance. Les teintes pures dessineraient six arêtes
// du centre au bord (le jaune, le cyan, le magenta…) ; fondues, elles donnent
// un dégradé continu. En degrés : largeur du fondu, et sa portée.
const BLEND_WIDTH = 13
const BLEND_REACH = 36

function computeEdge(hue: number): Triple {
  const sum: [number, number, number] = [0, 0, 0]
  let total = 0
  for (let offset = -BLEND_REACH; offset <= BLEND_REACH; offset++) {
    const weight = Math.exp(-((offset / BLEND_WIDTH) ** 2) / 2)
    const pure = PURE[(hue + offset + 360) % 360] ?? CENTER_LAB
    total += weight
    sum[0] += pure[0] * weight
    sum[1] += pure[1] * weight
    sum[2] += pure[2] * weight
  }
  return [sum[0] / total, sum[1] / total, sum[2] / total]
}

const EDGES: readonly Triple[] = Array.from({ length: 360 }, (_, hue) => computeEdge(hue))

// Point du cercle, en couleur OKLab : la teinte peut être fractionnaire.
export function wheelLab(hue: number, intensity: number): Triple {
  const turn = ((hue % 360) + 360) % 360
  const index = Math.floor(turn)
  const part = turn - index
  const from = EDGES[index] ?? CENTER_LAB
  const to = EDGES[(index + 1) % 360] ?? from
  const mix = (channel: 0 | 1 | 2): number => {
    const edge = from[channel] + (to[channel] - from[channel]) * part
    return CENTER_LAB[channel] + (edge - CENTER_LAB[channel]) * intensity
  }
  return [mix(0), mix(1), mix(2)]
}

// La même, en sRVB : trois nombres de 0 à 1 (dessin du disque), dim étant la
// part de clarté gardée (thème sombre).
export function wheelRgb(hue: number, intensity: number, dim = 1): Triple {
  const [lightness, a, b] = wheelLab(hue, intensity)
  const [red, green, blue] = labToLinear([lightness * dim, a * dim, b * dim])
  return [fromLinear(clamp(red)), fromLinear(clamp(green)), fromLinear(clamp(blue))]
}

// Cadre d'une teinte OKLab (son angle) et d'une intensité : la clarté est
// imposée, et la couleur réduite si l'écran ne peut pas l'afficher.
function frameHex(
  angle: number,
  intensity: number,
  { lightness, chroma }: typeof FRAME_LIGHT
): string {
  const luminance = ((lightness + 16) / 116) ** 3
  for (let part = 1; ; part -= 0.05) {
    const reach = chroma * intensity * Math.max(0, part)
    const a = reach * Math.cos(angle)
    const b = reach * Math.sin(angle)
    // Clarté OKLab qui donne cette luminance, par dichotomie.
    let low = 0
    let high = 1.1
    for (let step = 0; step < 24; step++) {
      const middle = (low + high) / 2
      const [red, green, blue] = labToLinear([middle, a, b])
      if (0.2126 * red + 0.7152 * green + 0.0722 * blue < luminance) low = middle
      else high = middle
    }
    const color = labToLinear([high, a, b])
    if (part <= 0 || color.every((value) => value >= -0.0005 && value <= 1.0005)) {
      return linearToHex(color)
    }
  }
}

function computeTint({ hue, intensity }: CustomColor): Tint {
  const [, a, b] = wheelLab(hue, 1)
  const angle = Math.atan2(b, a)
  return {
    name: CUSTOM_COLOR_NAME,
    light: frameHex(angle, intensity, FRAME_LIGHT),
    dark: frameHex(angle, intensity, FRAME_DARK),
    swatch: linearToHex(labToLinear(wheelLab(hue, intensity)))
  }
}

// Couleurs déjà calculées. Un long glissement en traverse beaucoup : la
// mémoire repart de zéro au-delà d'un certain nombre.
const MAX_CACHED_TINTS = 500
const cache = new Map<string, Tint>()

// Cadres et pastille d'une couleur, prête ou personnalisée.
export function tintOf(color: TintColor): Tint {
  if (typeof color === 'string') return SPACE_COLORS[color]
  const key = `${String(color.hue)}/${String(color.intensity)}`
  const cached = cache.get(key)
  if (cached) return cached
  if (cache.size >= MAX_CACHED_TINTS) cache.clear()
  const tint = computeTint(color)
  cache.set(key, tint)
  return tint
}

// Couleur personnalisée aux valeurs arrondies, telle qu'on l'enregistre.
export function customColor(hue: number, intensity: number): CustomColor {
  return {
    hue: ((Math.round(hue) % 360) + 360) % 360,
    intensity: Math.round(clamp(intensity) * 100) / 100
  }
}

// Valeur venue du disque ou de l'interface : null si ce n'est pas une couleur
// personnalisée.
export function parseCustomColor(value: unknown): CustomColor | null {
  if (typeof value !== 'object' || value === null) return null
  const { hue, intensity } = value as Record<string, unknown>
  if (typeof hue !== 'number' || !(hue >= 0 && hue <= 360)) return null
  if (typeof intensity !== 'number' || !(intensity >= 0 && intensity <= 1)) return null
  return customColor(hue, intensity)
}

export function isTintColor(value: unknown): value is TintColor {
  return isSpaceColorId(value) || parseCustomColor(value) !== null
}

// Couleur lue sur le disque : inconnue ou invalide, elle devient grise.
export function parseTintColor(value: unknown): TintColor {
  return isSpaceColorId(value) ? value : (parseCustomColor(value) ?? DEFAULT_SPACE_COLOR)
}

export function isSameColor(a: TintColor | null, b: TintColor | null): boolean {
  if (a === null || b === null || typeof a === 'string' || typeof b === 'string') return a === b
  return a.hue === b.hue && a.intensity === b.intensity
}

// Dernières couleurs personnalisées lues sur le disque, sans doublon.
export function parseRecentColors(value: unknown): CustomColor[] {
  if (!Array.isArray(value)) return []
  return value.reduceRight<CustomColor[]>((colors, item: unknown) => {
    const color = parseCustomColor(item)
    return color ? addRecentColor(colors, color) : colors
  }, [])
}

// La couleur passe en premier ; la plus ancienne sort de la liste.
export function addRecentColor(colors: readonly CustomColor[], color: CustomColor): CustomColor[] {
  return [color, ...colors.filter((other) => !isSameColor(other, color))].slice(
    0,
    MAX_RECENT_COLORS
  )
}

// Place d'une couleur sur le cercle. Une couleur prête va au point de même
// teinte et de même force ; plus sombre ou plus pâle que le cercle à cet
// endroit, elle y garde sa propre pastille.
export function wheelPlace(color: TintColor): CustomColor {
  if (typeof color !== 'string') return color
  const [, a, b] = hexToLab(SPACE_COLORS[color].swatch)
  const angle = Math.atan2(b, a)
  let hue = 0
  let smallest = Infinity
  EDGES.forEach(([, edgeA, edgeB], index) => {
    const gap = Math.abs(Math.atan2(edgeB, edgeA) - angle)
    const distance = Math.min(gap, 2 * Math.PI - gap)
    if (distance >= smallest) return
    smallest = distance
    hue = index
  })
  const [, edgeA, edgeB] = EDGES[hue] ?? CENTER_LAB
  return customColor(hue, Math.hypot(a, b) / Math.hypot(edgeA, edgeB))
}
