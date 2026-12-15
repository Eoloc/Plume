// La plume factrice (PLU-88) : l'attente de Plume Mail, à la place d'un
// « Chargement… ». La plume de l'icône (feather.ts) part chercher les mails
// sur Internet, en haut à droite, revient en planant avec une petite
// enveloppe, la dépose dans une boîte aux lettres arrondie qui rebondit, puis
// repart : une boucle.
//
// - Grande scène (« scene ») : premier chargement de la liste, au milieu de
//   la liste vide, avec une phrase dessous qui change de temps en temps.
// - Version d'une ligne (« mini ») : la plume qui ramène son enveloppe, à
//   côté d'un texte court (bas de la liste, conversation, ajout d'un compte).
//
// La scène est décorative (aria-hidden) ; la phrase est dans un élément
// role="status". Animations par l'API Web Animations, sur `transform` et
// `opacity` seulement : les courbes des jetons (--ease-*) ne passent pas dans
// les images clés d'une feuille de style (Chromium y ignore var()), elles sont
// donc lues dans tokens.css au moment d'animer. Les déplacements sont en
// unités de la scène (cqw, cqh : centièmes de sa largeur et de sa hauteur),
// pour que la même chorégraphie tienne à toutes les tailles. En mouvements
// réduits, plume et enveloppe restent immobiles : seuls la scène et le texte
// apparaissent et s'effacent en fondu.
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
type Ease = 'pose' | 'envol' | 'ressort' | 'balancement' | 'continu'
type Step = Keyframe & { offset: number; ease?: Ease }

// Enveloppe déposée : entrée dans l'ouverture de la boîte, aplatie, invisible.
const POSTED = 'translateY(24cqh) scale(0.5, 0)'

const SCENE_STEPS: Readonly<Record<'courier' | 'envelope' | 'box', readonly Step[]>> = {
  // La plume s'envole en haut à droite (départ lent, puis ça file), sort du
  // cadre, revient en planant d'un côté puis de l'autre, se pose au-dessus
  // de la boîte, et se soulève un peu une fois l'enveloppe déposée.
  courier: [
    { offset: 0, transform: 'translate(0, -3cqh) rotate(0deg)', opacity: 1, ease: 'envol' },
    { offset: 0.14, opacity: 1 },
    { offset: 0.26, transform: 'translate(46cqw, -46cqh) rotate(16deg)', opacity: 0 },
    {
      offset: 0.36,
      transform: 'translate(40cqw, -44cqh) rotate(-8deg)',
      opacity: 0,
      ease: 'balancement'
    },
    {
      offset: 0.48,
      transform: 'translate(20cqw, -24cqh) rotate(-12deg)',
      opacity: 1,
      ease: 'balancement'
    },
    { offset: 0.6, transform: 'translate(-7cqw, -9cqh) rotate(9deg)', ease: 'pose' },
    { offset: 0.72, transform: 'translate(0, 0) rotate(0deg)' },
    { offset: 0.86, transform: 'translate(0, 0) rotate(0deg)', ease: 'pose' },
    { offset: 1, transform: 'translate(0, -3cqh) rotate(0deg)', opacity: 1 }
  ],
  // Invisible pendant l'aller (elle est déjà dans la boîte), accrochée au
  // retour, puis glissée dans l'ouverture de la boîte.
  envelope: [
    { offset: 0, transform: POSTED, opacity: 0 },
    { offset: 0.3, transform: POSTED, opacity: 0 },
    { offset: 0.31, transform: 'none', opacity: 1 },
    { offset: 0.74, transform: 'none', ease: 'envol' },
    { offset: 0.82, transform: 'translateY(18cqh) scale(0.7, 0.7)', opacity: 1, ease: 'envol' },
    { offset: 0.9, transform: POSTED, opacity: 0 },
    { offset: 1, transform: POSTED, opacity: 0 }
  ],
  // La boîte s'écrase un peu en recevant l'enveloppe, et rebondit.
  box: [
    { offset: 0, transform: 'none' },
    { offset: 0.84, transform: 'none', ease: 'pose' },
    { offset: 0.88, transform: 'scale(1.06, 0.92)', ease: 'ressort' },
    { offset: 1, transform: 'none' }
  ]
}

const MINI_STEPS: Readonly<Record<'courier' | 'envelope', readonly Step[]>> = {
  // Elle arrive d'en haut à droite en se balançant, se pose, repart en bas à
  // gauche.
  courier: [
    {
      offset: 0,
      transform: 'translate(60cqw, -40cqh) rotate(14deg)',
      opacity: 0,
      ease: 'balancement'
    },
    {
      offset: 0.3,
      transform: 'translate(-12cqw, -8cqh) rotate(-10deg)',
      opacity: 1,
      ease: 'balancement'
    },
    { offset: 0.55, transform: 'translate(0, 0) rotate(0deg)' },
    { offset: 0.82, transform: 'translate(0, 0) rotate(0deg)', opacity: 1, ease: 'envol' },
    { offset: 1, transform: 'translate(-50cqw, 10cqh) rotate(-8deg)', opacity: 0 }
  ],
  // L'enveloppe touche terre avec un petit rebond.
  envelope: [
    { offset: 0, transform: 'none' },
    { offset: 0.52, transform: 'none', ease: 'pose' },
    { offset: 0.6, transform: 'translateY(8cqh)', ease: 'ressort' },
    { offset: 0.74, transform: 'none' },
    { offset: 1, transform: 'none' }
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

  const stage = document.createElement('div')
  stage.className = 'mail-loader__stage'
  stage.setAttribute('aria-hidden', 'true')
  const courier = document.createElement('div')
  courier.className = 'mail-loader__courier'
  const letter = envelope()
  courier.append(createFeather('mail-loader__feather'), letter)
  const box = size === 'scene' ? mailbox() : null
  // La plume passe devant la boîte : l'enveloppe rapetisse dans son ouverture.
  if (box) stage.append(box)
  stage.append(courier)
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
      balancement: style.getPropertyValue('--ease-balancement').trim(),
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
    // Mouvements réduits : la plume reste posée, l'enveloppe au bout.
    if (motion.reduced || duration === 0) return
    const play = (target: Element, steps: readonly Step[]): Animation =>
      target.animate(
        steps.map(({ ease, ...frame }) => ({ ...frame, easing: easings[ease ?? 'continu'] })),
        { duration, iterations: Infinity }
      )
    const steps = size === 'scene' ? SCENE_STEPS : MINI_STEPS
    loops = [play(courier, steps.courier), play(letter, steps.envelope)]
    if (box) loops.push(play(box, SCENE_STEPS.box))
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
