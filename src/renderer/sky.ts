// Le ciel de Plume (PLU-122, docs/DA.md « Le ciel ») : les dessins et les petits
// effets partagés par les écrans de Plume qui en montrent un bout (paramètres,
// première ouverture du jour, petits bonheurs). Tout est dessiné en SVG avec le
// DOM, sans image ni bibliothèque ; couleurs et animations sont dans
// styles/sky.css, durées et teintes dans styles/tokens.css. Aucun de ces objets
// n'a de visage.
//
// Un dessin est décoratif (aria-hidden) et prend la taille que lui donne la
// feuille de style de l'écran. Ceux qui bougent sans cesse (nuage, étoile,
// comète, souffle) le font en CSS : il suffit de ne plus les afficher pour que
// tout s'arrête. Les effets d'un instant (gerbe d'étoiles, brins de duvet) sont
// joués puis retirés ; rien en mouvements réduits.

import { FEATHER_PATHS, FEATHER_VIEW_BOX } from './feather.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'

type Attributes = Readonly<Record<string, string | number>>

function shape(tag: string, attributes: Attributes, ...children: Element[]): SVGElement {
  const element = document.createElementNS(SVG_NS, tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
  element.append(...children)
  return element
}

function drawing(className: string, viewBox: string, ...children: Element[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', className)
  svg.setAttribute('viewBox', viewBox)
  svg.setAttribute('aria-hidden', 'true')
  svg.append(...children)
  return svg
}

// Les dégradés se désignent par leur id, unique dans la page.
let lastId = 0
function uniqueId(name: string): string {
  lastId += 1
  return `sky-${name}-${String(lastId)}`
}

// Rythme propre à un élément qui bouge sans cesse, pour que deux voisins ne
// bougent jamais ensemble : `pace` multiplie la durée de son animation, `phase`
// (0 à 1) dit où il en est au départ (styles/sky.css).
export function setRhythm(element: ElementCSSInlineStyle, pace: number, phase: number): void {
  element.style.setProperty('--rythme', pace.toFixed(3))
  element.style.setProperty('--phase', phase.toFixed(3))
}

// ----- Les dessins -----

// Les tracés exportés servent aussi à l'accueil du matin (PLU-123), qui les
// dessine dans un canvas pour les déformer (day-opening-scene.ts).

// Bosses d'un nuage de 240 × 104.
export const CLOUD_BUMPS = [
  { x: 58, y: 66, r: 34 },
  { x: 104, y: 46, r: 44 },
  { x: 154, y: 56, r: 38 },
  { x: 192, y: 72, r: 28 }
] as const

// Reflets, plus clairs, chacun sur la bosse de même rang.
export const CLOUD_LIGHTS = [
  { x: 56, y: 60, r: 24 },
  { x: 100, y: 38, r: 32 },
  { x: 152, y: 48, r: 26 }
] as const

// Nuage moelleux : chaque bosse gonfle et dégonfle à son rythme (2 à 3 s), son
// reflet avec elle.
export function createCloud(className = ''): SVGSVGElement {
  const rhythms = CLOUD_BUMPS.map(() => ({ pace: 1 + Math.random() / 2, phase: Math.random() }))
  const circle = (part: string, { x, y, r }: { x: number; y: number; r: number }, bump: number) => {
    const element = shape('circle', { class: `cloud__${part} cloud__puff`, cx: x, cy: y, r })
    const center = CLOUD_BUMPS[bump]
    const rhythm = rhythms[bump]
    if (center) element.style.transformOrigin = `${String(center.x)}px ${String(center.y)}px`
    if (rhythm) setRhythm(element, rhythm.pace, rhythm.phase)
    return element
  }
  return drawing(
    `cloud ${className}`,
    '0 0 240 104',
    shape('rect', { class: 'cloud__body', x: 26, y: 62, width: 194, height: 40, rx: 20 }),
    ...CLOUD_BUMPS.map((bump, index) => circle('body', bump, index)),
    ...CLOUD_LIGHTS.map((light, index) => circle('light', light, index))
  )
}

// Étoile centrée, de rayon 10.
export const STAR_PATH =
  'M0-10C1.2-2.6 2.6-1.2 10 0 2.6 1.2 1.2 2.6 0 10-1.2 2.6-2.6 1.2-10 0-2.6-1.2-1.2-2.6 0-10Z'

// Étoile fine à quatre branches ; .is-twinkling la fait scintiller.
export function createStar(className = ''): SVGSVGElement {
  return drawing(`star ${className}`, '-10 -10 20 20', shape('path', { d: STAR_PATH }))
}

// La lune, dans un cadre de 120 × 120 : son disque et ses cratères.
export const MOON_DISC = { x: 60, y: 60, r: 46 } as const
export const MOON_CRATERS = [
  { x: 40, y: 38, r: 6 },
  { x: 58, y: 88, r: 4 },
  { x: 70, y: 52, r: 8 },
  { x: 33, y: 66, r: 4.5 }
] as const

export function createMoon(className = ''): SVGSVGElement {
  return drawing(
    `moon ${className}`,
    '0 0 120 120',
    shape('circle', { class: 'moon__disc', cx: MOON_DISC.x, cy: MOON_DISC.y, r: MOON_DISC.r }),
    shape('path', { class: 'moon__shade', d: 'M60 14a46 46 0 0 1 0 92 60 60 0 0 0 0-92Z' }),
    ...MOON_CRATERS.map(({ x, y, r }) =>
      shape('circle', { class: 'moon__crater', cx: x, cy: y, r })
    )
  )
}

export function createSun(className = ''): SVGSVGElement {
  return drawing(
    `sun ${className}`,
    '0 0 120 120',
    shape('circle', { class: 'sun__halo', cx: 60, cy: 60, r: 56 }),
    shape('circle', { class: 'sun__disc', cx: 60, cy: 60, r: 42 }),
    shape('circle', { class: 'sun__light', cx: 54, cy: 52, r: 26 })
  )
}

// Petite comète, tournée vers la droite : sa tête et sa traîne qui s'efface.
export function createComet(className = ''): SVGSVGElement {
  const id = uniqueId('comet')
  return drawing(
    `comet ${className}`,
    '0 0 120 12',
    shape(
      'linearGradient',
      { id },
      shape('stop', { class: 'comet__tail-start', offset: 0 }),
      shape('stop', { class: 'comet__tail-end', offset: 1 })
    ),
    shape('path', { d: 'M0 6L112 2.8A3.2 3.2 0 0 1 112 9.2Z', fill: `url(#${id})` }),
    shape('circle', { class: 'comet__head', cx: 112, cy: 6, r: 3.6 })
  )
}

// Souffles de vent : un trait qui s'enroule au bout, et un trait simple.
const GUSTS = {
  curl: 'M4 44C44 30 88 38 128 40 164 42 178 20 160 12 144 6 134 22 148 28',
  plain: 'M4 24C44 10 78 40 118 28 144 20 164 18 192 24'
} as const

export function createGust(kind: keyof typeof GUSTS, className = ''): SVGSVGElement {
  // pathLength : les tirets se comptent en part du trait, pas en pixels.
  return drawing(
    `gust ${className}`,
    '0 0 200 56',
    shape('path', { class: 'gust__line', d: GUSTS[kind], pathLength: 1 })
  )
}

// Duvet de 26 de haut, sa racine à l'origine.
export const DOWN_PATH = 'M0 0C-7.5 -6 -8 -17 1.5 -25 9 -17 7 -6 0 0Z'

// Petit duvet, posé sur sa racine (en bas).
export function createDown(className = ''): SVGSVGElement {
  return drawing(`down ${className}`, '-13 -26 26 27', shape('path', { d: DOWN_PATH }))
}

// Moitié gauche du vexille, entre son bord et la nervure : un peu plus sombre.
const VANE_SHADE =
  'M378 112 C 318 122 250 166 220 232 C 204 268 198 300 196 334 L 198 334 C 250 272 312 200 362 138 Z'

// La nervure et la tige d'un seul trait.
const SPINE = `${FEATHER_PATHS.rachis} L 150 396`

// Plume du logo, à remplir : son contour en traits fins, puis deux fois la
// plume en couleur, pâle et pleine, que l'écran découvre (clip-path). Le
// dégradé va de la pointe rose à la hampe violette.
export interface LogoFeather {
  svg: SVGSVGElement
  pale: SVGElement
  full: SVGElement
}

export function createLogoFeather(className = ''): LogoFeather {
  const id = uniqueId('feather')
  const paint = `url(#${id})`
  const colored = (part: string): SVGElement =>
    shape(
      'g',
      { class: `logo-feather__${part}` },
      shape('path', { d: FEATHER_PATHS.vane, fill: paint }),
      shape('path', { class: 'logo-feather__shade', d: VANE_SHADE }),
      shape('path', { class: 'logo-feather__rachis', d: FEATHER_PATHS.rachis }),
      shape('path', { class: 'logo-feather__quill', d: FEATHER_PATHS.quill })
    )
  const pale = colored('pale')
  const full = colored('full')
  const svg = drawing(
    `logo-feather ${className}`,
    FEATHER_VIEW_BOX,
    shape(
      'linearGradient',
      { id, gradientUnits: 'userSpaceOnUse', x1: 378, y1: 112, x2: 198, y2: 334 },
      shape('stop', { class: 'logo-feather__tip', offset: 0 }),
      shape('stop', { class: 'logo-feather__middle', offset: 0.3 }),
      shape('stop', { class: 'logo-feather__base', offset: 1 })
    ),
    shape(
      'g',
      { class: 'logo-feather__outline' },
      shape('path', { d: FEATHER_PATHS.vane }),
      shape('path', { d: SPINE })
    ),
    pale,
    full
  )
  return { svg, pale, full }
}

// ----- Les effets d'un instant -----

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

export function prefersReducedMotion(): boolean {
  return reducedMotion.matches
}

// Durée d'un jeton de tokens.css, en millisecondes.
export function durationToken(name: string): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0
}

function easingToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

// Au-delà, un effet de plus ne se verrait pas (défilement très rapide).
const MAX_FLYING = 30

// Joue un élément dans `layer` puis le retire. `layer` est un calque de l'écran,
// sans effet sur la mise en page ; le vider arrête tout.
function playOnce(
  layer: HTMLElement,
  element: SVGSVGElement,
  { x, y }: { x: string; y: string },
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions
): void {
  element.style.left = x
  element.style.top = y
  layer.append(element)
  const animation = element.animate(keyframes, options)
  animation.onfinish = () => {
    element.remove()
  }
}

const turn = Math.PI * 2

// Gerbe d'étoiles fines, lavande et rose aube, autour d'un point du calque.
export function burstStars(layer: HTMLElement, x: number, y: number, count = 7): void {
  if (prefersReducedMotion() || layer.childElementCount > MAX_FLYING) return
  const duration = durationToken('--duree-gerbe')
  const easing = easingToken('--ease-pose')
  const start = Math.random() * turn
  for (let i = 0; i < count; i += 1) {
    const angle = start + ((i + Math.random() * 0.5) / count) * turn
    const distance = 20 + Math.random() * 12
    const at = (part: number): string =>
      `translate(${String(Math.cos(angle) * distance * part)}px, ${String(Math.sin(angle) * distance * part)}px)`
    playOnce(
      layer,
      createStar(`sky-spark ${i % 2 === 0 ? 'is-accent' : 'is-joy'}`),
      { x: `${String(x)}px`, y: `${String(y)}px` },
      [
        { opacity: 0, transform: `${at(0.3)} scale(0.3)` },
        { opacity: 1, transform: `${at(0.75)} scale(1) rotate(30deg)`, offset: 0.35 },
        { opacity: 0, transform: `${at(1)} scale(0.2) rotate(70deg)` }
      ],
      { duration, easing, fill: 'backwards' }
    )
  }
}

// Brins de duvet qui se détachent d'un point du calque et s'envolent, portés
// par le vent (vers le haut et la droite), ou tout autour (around). x et y :
// parts de la largeur et de la hauteur du calque, de 0 à 1.
export function releaseDown(
  layer: HTMLElement,
  { x, y }: { x: number; y: number },
  count: number,
  around = false
): void {
  if (prefersReducedMotion() || layer.childElementCount > MAX_FLYING) return
  // Sans courbe : les étapes ci-dessous ralentissent déjà, comme un brin porté.
  const duration = durationToken('--duree-envol-duvet')
  for (let i = 0; i < count; i += 1) {
    const spread = (i + Math.random()) / count
    // Angles de l'écran : -90° vers le haut, 0° vers la droite.
    const angle = around ? spread * turn : ((-100 + spread * 95) / 360) * turn
    const distance = around ? 90 + Math.random() * 50 : 44 + Math.random() * 40
    const dx = Math.cos(angle) * distance
    const dy = Math.sin(angle) * distance - 14
    const tilt = (Math.random() - 0.5) * 80
    const step = (part: number, swing: number, scale: number): string =>
      `translate(${String(dx * part)}px, ${String(dy * part)}px) rotate(${String(tilt + swing)}deg) scale(${String(scale)})`
    playOnce(
      layer,
      createDown(`sky-strand ${i % 2 === 0 ? 'is-joy' : 'is-accent'}`),
      { x: `${String(x * 100)}%`, y: `${String(y * 100)}%` },
      [
        { opacity: 0, transform: step(0, 0, 0.5) },
        { opacity: 1, transform: step(0.35, 24, 1), offset: 0.2 },
        { opacity: 0.9, transform: step(0.75, -18, 0.95), offset: 0.6 },
        { opacity: 0, transform: step(1, 20, 0.8) }
      ],
      { duration, fill: 'backwards' }
    )
  }
}
