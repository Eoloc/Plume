// La plume factrice (PLU-88) : l'attente de Plume Mail, à la place d'un
// « Chargement… ». La plume de l'icône (feather.ts) écrit le mail qui arrive.
//
// - Grande scène (« scene ») : premier chargement de la liste, au milieu de
//   la liste vide. Une petite feuille se pose, la plume y écrit trois lignes
//   ondulées puis s'envole ; la feuille se plie en enveloppe (cachet en cœur
//   rose aube), qui file dans la boîte aux lettres, qui rebondit. Dessous,
//   une phrase qui change de temps en temps.
// - Version d'une ligne (« mini ») : la plume écrit une ligne ondulée, à côté
//   d'un texte court (bas de la liste, conversation, ajout d'un compte).
//
// La scène est décorative (aria-hidden) ; la phrase est dans un élément
// role="status". Animations par l'API Web Animations, sur `transform` et
// `opacity`, plus `clip-path` pour les lignes qui se dessinent sous la plume
// (docs/DA.md, règle 3). Les courbes des jetons (--ease-*) ne passent pas
// dans les images clés d'une feuille de style (Chromium y ignore var()) :
// elles sont lues dans tokens.css au moment d'animer. Les déplacements sont
// en unités de la scène (cqw, cqh : centièmes de sa largeur et de sa
// hauteur), pour que la chorégraphie suive la taille de la scène. En
// mouvements réduits, rien ne bouge (la feuille déjà écrite, la plume
// posée) : seuls la scène et le texte apparaissent et s'effacent en fondu.
//
// Le minuteur (mail-loader-timer.ts) décide quand la montrer : jamais pour un
// chargement de moins de 250 ms, et une fois montrée, au moins 600 ms.

import { createFeather } from './feather'
import { createLoaderTimer, type LoaderTimer } from './mail-loader-timer'
import { readMotion } from './tab-motion'

const SVG_NS = 'http://www.w3.org/2000/svg'

export type MailLoaderSize = 'scene' | 'mini'

// Phrases de la grande scène, dans l'ordre : la suivante remplace la
// précédente tous les deux tours, la dernière reste.
export const SCENE_PHRASES: readonly string[] = [
  'Je vais chercher tes mails…',
  'Le facteur arrive…',
  'Presque là…'
]

// Tours de boucle avant de passer à la phrase suivante.
const TURNS_PER_PHRASE = 2

interface Shape {
  className: string
  d: string
  strokeWidth?: number
}

function drawing(className: string, viewBox: string, shapes: readonly Shape[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', className)
  svg.setAttribute('viewBox', viewBox)
  svg.setAttribute('aria-hidden', 'true')
  for (const { className: part, d, strokeWidth } of shapes) {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('class', part)
    path.setAttribute('d', d)
    if (strokeWidth !== undefined) path.setAttribute('stroke-width', String(strokeWidth))
    svg.append(path)
  }
  return svg
}

function block(className: string, ...children: Element[]): HTMLElement {
  const element = document.createElement('div')
  element.className = className
  element.append(...children)
  return element
}

// Une ligne d'écriture ondulée de `width` unités sur 6 de haut, dans un bloc
// que l'animation dévoile de gauche à droite, au rythme de la plume.
function writtenLine(className: string, width: number): HTMLElement {
  const waves = Math.max(1, Math.round((width - 2) / 6))
  const step = (width - 2) / waves
  const x = (position: number): string => String(Math.round((1 + step * position) * 100) / 100)
  let d = `M1 3 C ${x(0.25)} 0.8 ${x(0.75)} 0.8 ${x(1)} 3`
  for (let wave = 1; wave < waves; wave++) {
    d += ` S ${x(wave + 0.75)} ${wave % 2 === 1 ? '5.2' : '0.8'} ${x(wave + 1)} 3`
  }
  return block(
    `mail-loader__line ${className}`,
    drawing('mail-loader__ink', `0 0 ${String(width)} 6`, [
      { className: 'mail-loader__stroke', d, strokeWidth: 1.6 }
    ])
  )
}

// La petite feuille où la plume écrit.
const sheet = (): SVGSVGElement =>
  drawing('mail-loader__paper-sheet', '0 0 40 48', [
    {
      className: 'mail-loader__paper',
      d: 'M6 1.5 H 34 A 4.5 4.5 0 0 1 38.5 6 V 42 A 4.5 4.5 0 0 1 34 46.5 H 6 A 4.5 4.5 0 0 1 1.5 42 V 6 A 4.5 4.5 0 0 1 6 1.5 Z',
      strokeWidth: 1.6
    }
  ])

// La petite enveloppe, avec un cœur rose aube en guise de cachet.
const envelope = (): SVGSVGElement =>
  drawing('mail-loader__envelope', '0 0 24 18', [
    {
      className: 'mail-loader__paper',
      d: 'M5 1.5 H 19 A 3.5 3.5 0 0 1 22.5 5 V 13 A 3.5 3.5 0 0 1 19 16.5 H 5 A 3.5 3.5 0 0 1 1.5 13 V 5 A 3.5 3.5 0 0 1 5 1.5 Z',
      strokeWidth: 1.6
    },
    { className: 'mail-loader__flap', d: 'M3.5 4 Q 12 11.5 20.5 4', strokeWidth: 1.6 },
    {
      className: 'mail-loader__seal',
      d: 'M12 14 C 9.7 12.5 8.8 11.4 8.8 10.2 C 8.8 9.3 9.5 8.6 10.4 8.6 C 11.1 8.6 11.6 9 12 9.5 C 12.4 9 12.9 8.6 13.6 8.6 C 14.5 8.6 15.2 9.3 15.2 10.2 C 15.2 11.4 14.3 12.5 12 14 Z'
    }
  ])

// La boîte aux lettres, vue de trois quarts sur son pied : le flanc, la
// façade en arche et son ouverture, le petit drapeau levé.
const mailbox = (): SVGSVGElement =>
  drawing('mail-loader__box', '0 0 48 40', [
    { className: 'mail-loader__post', d: 'M26 31 V 38', strokeWidth: 4 },
    {
      className: 'mail-loader__flag',
      d: 'M40 24 V 6 H 46 A 2.5 2.5 0 0 1 46 11 H 40',
      strokeWidth: 2
    },
    {
      className: 'mail-loader__side',
      d: 'M17 6 H 36 C 40.5 6 43 9.5 43 15 V 31 H 17 Z',
      strokeWidth: 2.5
    },
    {
      className: 'mail-loader__side',
      d: 'M5 31 V 17 C 5 10.5 10.5 6 17 6 C 23.5 6 29 10.5 29 17 V 31 Z',
      strokeWidth: 2.5
    },
    {
      className: 'mail-loader__opening',
      d: 'M10 31 V 19 C 10 14.5 13 11.5 17 11.5 C 21 11.5 24 14.5 24 19 V 31 Z'
    }
  ])

// Chorégraphies, une par élément : décalage (0 à 1) dans la boucle, et la
// courbe du morceau qui part de cette image (--ease-continu sinon). Les
// courbes sont des noms de jetons, remplacés par leur valeur au moment
// d'animer.
type Ease = 'pose' | 'envol' | 'ressort' | 'continu'
type Step = Keyframe & { offset: number; ease?: Ease }

// Ligne cachée (rien d'écrit) et ligne écrite.
const BLANK = 'inset(0 100% 0 0)'
const WRITTEN = 'inset(0 0% 0 0)'

// Ligne écrite entre deux instants de la boucle.
const writing = (from: number, to: number): Step[] => [
  { offset: 0, clipPath: BLANK },
  { offset: from, clipPath: BLANK },
  { offset: to, clipPath: WRITTEN },
  { offset: 1, clipPath: WRITTEN }
]

// La plume écrit une ligne : de son début (x, y) à sa fin, en ondulant un
// peu (elle penche d'un côté, puis de l'autre). Décalages en cqw / cqh.
function stroke(from: number, to: number, y: number, length: number): Step[] {
  const at = (part: number): number => from + (to - from) * part
  return [
    { offset: from, transform: `translate(0, ${String(y)}cqh) rotate(0deg)` },
    {
      offset: at(0.4),
      transform: `translate(${String(length * 0.4)}cqw, ${String(y - 1)}cqh) rotate(-5deg)`
    },
    {
      offset: at(0.75),
      transform: `translate(${String(length * 0.75)}cqw, ${String(y + 0.5)}cqh) rotate(3deg)`
    },
    {
      offset: to,
      transform: `translate(${String(length)}cqw, ${String(y)}cqh) rotate(0deg)`,
      ease: 'pose'
    }
  ]
}

// Plume hors de la feuille, en haut à droite : d'où elle arrive, où elle
// repart.
const PEN_AWAY = 'translate(28cqw, -20cqh) rotate(12deg)'
// Enveloppe déposée : entrée dans l'ouverture de la boîte, aplatie, invisible.
const POSTED = 'translateY(44cqh) scale(0.5, 0)'

type ScenePart = 'pen' | 'sheet' | 'line1' | 'line2' | 'line3' | 'envelope' | 'box'

const SCENE_STEPS: Readonly<Record<ScenePart, readonly Step[]>> = {
  // La plume arrive d'en haut à droite, écrit trois lignes (retour à la
  // ligne en douceur), puis s'envole (départ lent, puis ça file).
  pen: [
    { offset: 0, transform: PEN_AWAY, opacity: 0, ease: 'pose' },
    { offset: 0.08, transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
    ...stroke(0.08, 0.22, 0, 13.75),
    ...stroke(0.25, 0.39, 7.5, 13.75),
    ...stroke(0.42, 0.51, 15, 8.75).map((step, index, steps) =>
      index === steps.length - 1 ? { ...step, ease: 'envol' as const } : step
    ),
    { offset: 0.54, opacity: 1 },
    { offset: 0.62, transform: PEN_AWAY, opacity: 0 },
    { offset: 1, transform: PEN_AWAY, opacity: 0 }
  ],
  // Les lignes se dessinent sous la pointe de la plume.
  line1: writing(0.08, 0.22),
  line2: writing(0.25, 0.39),
  line3: writing(0.42, 0.51),
  // La feuille se pose, puis se plie (elle rapetisse et s'efface) quand
  // l'enveloppe apparaît à sa place.
  sheet: [
    { offset: 0, transform: 'scale(0.92)', opacity: 0, ease: 'pose' },
    { offset: 0.06, transform: 'none', opacity: 1 },
    { offset: 0.52, transform: 'none', opacity: 1, ease: 'envol' },
    { offset: 0.6, transform: 'scale(0.7, 0.3)', opacity: 0 },
    { offset: 1, transform: 'scale(0.7, 0.3)', opacity: 0 }
  ],
  // L'enveloppe naît de la feuille pliée, puis file dans l'ouverture de la
  // boîte.
  envelope: [
    { offset: 0, transform: 'scale(0.6)', opacity: 0 },
    { offset: 0.52, transform: 'scale(0.6)', opacity: 0, ease: 'pose' },
    { offset: 0.6, transform: 'none', opacity: 1 },
    { offset: 0.66, transform: 'none', opacity: 1, ease: 'envol' },
    { offset: 0.76, transform: 'translateY(36cqh) scale(0.7)', opacity: 1, ease: 'envol' },
    { offset: 0.82, transform: POSTED, opacity: 0 },
    { offset: 1, transform: POSTED, opacity: 0 }
  ],
  // La boîte s'écrase un peu en recevant l'enveloppe, et rebondit.
  box: [
    { offset: 0, transform: 'none' },
    { offset: 0.8, transform: 'none', ease: 'pose' },
    { offset: 0.84, transform: 'scale(1.06, 0.92)', ease: 'ressort' },
    { offset: 1, transform: 'none' }
  ]
}

const MINI_STEPS: Readonly<Record<'pen' | 'line1', readonly Step[]>> = {
  // La plume descend se poser au début de la ligne, l'écrit en ondulant,
  // puis s'envole en haut à droite.
  pen: [
    { offset: 0, transform: 'translate(0, -30cqh) rotate(8deg)', opacity: 0, ease: 'pose' },
    { offset: 0.1, transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
    { offset: 0.25, transform: 'translate(18cqw, -6cqh) rotate(-6deg)' },
    { offset: 0.4, transform: 'translate(36cqw, 4cqh) rotate(4deg)' },
    { offset: 0.55, transform: 'translate(54cqw, -6cqh) rotate(-6deg)' },
    { offset: 0.68, transform: 'translate(72cqw, 0) rotate(0deg)', ease: 'envol' },
    { offset: 0.72, opacity: 1 },
    { offset: 0.85, transform: 'translate(88cqw, -40cqh) rotate(12deg)', opacity: 0 },
    { offset: 1, transform: 'translate(0, -30cqh) rotate(8deg)', opacity: 0 }
  ],
  // La ligne se dessine sous la plume, puis s'efface avant la suivante.
  line1: [
    { offset: 0, clipPath: BLANK, opacity: 1 },
    { offset: 0.1, clipPath: BLANK },
    { offset: 0.68, clipPath: WRITTEN },
    { offset: 0.75, opacity: 1 },
    { offset: 0.92, clipPath: WRITTEN, opacity: 0 },
    { offset: 1, clipPath: WRITTEN, opacity: 0 }
  ]
}

export interface MailLoader {
  // À placer dans la page ; caché tant que le minuteur ne le montre pas.
  element: HTMLElement
  // Un chargement commence : la plume apparaîtra s'il dure.
  start: () => void
  // Le chargement est fini : se résout quand le contenu peut s'afficher
  // (true si la plume était visible ; elle s'efface alors en fondu).
  finish: () => Promise<boolean>
  // Chargement abandonné : la plume s'efface tout de suite.
  cancel: () => void
}

// text : la phrase de la version d'une ligne (sans texte, la scène seule,
// à côté d'un statut écrit ailleurs). La grande scène a ses propres phrases.
export function createMailLoader(size: MailLoaderSize, text?: string): MailLoader {
  const root = document.createElement('div')
  root.className = `mail-loader mail-loader--${size}`
  root.hidden = true

  // Éléments animés, par nom de leur chorégraphie. Dans l'ordre du dessin :
  // la boîte, la feuille et ses lignes, l'enveloppe, la plume par-dessus.
  const parts = new Map<string, Element>()
  const add = (name: string, element: Element): Element => {
    parts.set(name, element)
    return element
  }
  const stage = block('mail-loader__stage')
  stage.setAttribute('aria-hidden', 'true')
  if (size === 'scene') {
    stage.append(
      add('box', mailbox()),
      add(
        'sheet',
        block(
          'mail-loader__sheet',
          sheet(),
          add('line1', writtenLine('mail-loader__line--1', 24)),
          add('line2', writtenLine('mail-loader__line--2', 24)),
          add('line3', writtenLine('mail-loader__line--3', 16))
        )
      ),
      add('envelope', envelope())
    )
  } else {
    stage.append(add('line1', writtenLine('mail-loader__line--1', 29)))
  }
  stage.append(add('pen', block('mail-loader__pen', createFeather('mail-loader__feather'))))
  root.append(stage)

  const phrases = size === 'scene' ? SCENE_PHRASES : text !== undefined ? [text] : []
  const label = document.createElement('p')
  label.className = 'mail-loader__text'
  label.setAttribute('role', 'status')
  if (phrases.length > 0) root.append(label)

  let loops: Animation[] = []
  let fade: Animation | null = null
  let phraseTimer: number | null = null

  const stopLoops = (): void => {
    for (const loop of loops) loop.cancel()
    loops = []
    if (phraseTimer !== null) window.clearInterval(phraseTimer)
    phraseTimer = null
  }

  const show = (): void => {
    const motion = readMotion()
    const style = getComputedStyle(document.documentElement)
    const duration = parseFloat(style.getPropertyValue('--duree-facteur')) || 0
    const easings: Record<Ease, string> = {
      pose: motion.pose,
      envol: motion.envol,
      ressort: motion.ressort,
      continu: style.getPropertyValue('--ease-continu').trim()
    }
    fade?.cancel()
    fade = null
    stopLoops()
    root.hidden = false
    let phrase = 0
    label.textContent = phrases[0] ?? ''
    if (phrases.length > 1) {
      phraseTimer = window.setInterval(() => {
        if (phrase >= phrases.length - 1) return
        phrase += 1
        label.textContent = phrases[phrase] ?? ''
        label.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: motion.moyen,
          easing: motion.pose
        })
      }, duration * TURNS_PER_PHRASE)
    }
    root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motion.moyen, easing: motion.pose })
    // Mouvements réduits : la feuille reste écrite, la plume posée.
    if (motion.reduced || duration === 0) return
    const steps: Readonly<Record<string, readonly Step[]>> =
      size === 'scene' ? SCENE_STEPS : MINI_STEPS
    for (const [name, target] of parts) {
      const choreography = steps[name]
      if (!choreography) continue
      loops.push(
        target.animate(
          choreography.map(({ ease, ...frame }) => ({
            ...frame,
            easing: easings[ease ?? 'continu']
          })),
          { duration, iterations: Infinity }
        )
      )
    }
  }

  const hide = (): void => {
    const motion = readMotion()
    fade?.cancel()
    fade = root.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: motion.moyenSortie,
      easing: motion.envol,
      fill: 'forwards'
    })
    const current = fade
    current.onfinish = () => {
      if (fade !== current) return
      fade = null
      current.cancel()
      root.hidden = true
      label.textContent = ''
      stopLoops()
    }
  }

  const timer: LoaderTimer = createLoaderTimer(show, hide)
  return {
    element: root,
    start: timer.start,
    finish: timer.finish,
    cancel: timer.cancel
  }
}
