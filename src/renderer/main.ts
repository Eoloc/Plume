// Point d'entrée de l'interface de la fenêtre (renderer) : le cadre autour de
// la page. La barre (bar.ts) et la palette de commandes (palette.ts) ont
// chacune leur propre page, dans leur propre vue, au-dessus des pages web.
//
// Le cadre suit le main : il place la carte de chaque page là où le main pose
// la page web, et prépare les bandes le long des bords (déplacement de la
// fenêtre, bord qui fait ressortir la barre masquée). En vue partagée, il
// entoure la page qui a le clavier d'un contour, et l'écart entre les deux
// pages devient une poignée : la tirer change la part de chacune. Les outils
// de développement ancrés à côté d'une page ont eux aussi leur carte, et
// l'écart avec leur page se tire de la même façon pour changer leur taille. Au
// changement d'espace, la teinte du cadre passe en fondu à celle du nouvel espace.
// Sans page affichée, la carte montre l'écran d'accueil (welcome.ts, PLU-86).
//
// Plume Mail en direct (PLU-68) : quand un mail arrive, le main demande au
// cadre de la fenêtre au premier plan de jouer un petit son, même si
// l'onglet Plume Mail est caché ou fermé.

import type { FrameState } from '../shared/ipc'
import {
  CONTENT_INSET,
  DEVTOOLS_DEFAULT_HEIGHT,
  DEVTOOLS_DEFAULT_WIDTH,
  SPLIT_DEFAULT_RATIO,
  type Bounds,
  type DevToolsLayout,
  type PageLayout
} from '../shared/layout'
import { tintOf } from '../shared/custom-color'
import { PRIVATE_FRAME_COLOR } from '../shared/space-colors'
import { labelButton } from './commands'
import { followPageCorners } from './page-corners'
import newMailSound from './sounds/new-mail.wav'
import { setupWelcome } from './welcome'

// Volume du son d'un nouveau mail : discret.
const NEW_MAIL_VOLUME = 0.6

function px(value: number): string {
  return `${String(value)}px`
}

function place(element: HTMLElement, bounds: Bounds): void {
  element.style.left = px(bounds.x)
  element.style.top = px(bounds.y)
  element.style.width = px(bounds.width)
  element.style.height = px(bounds.height)
}

// Tirer une poignée : valueAt donne, pour une position de la souris, la valeur
// à envoyer au main (null : rien à envoyer). Une seule demande par image,
// même si la souris envoie plus d'événements. Pendant le geste, le curseur
// reste le même partout et la poignée reste visible.
function watchDrag(
  handle: HTMLElement,
  valueAt: (event: PointerEvent) => number | null,
  send: (value: number) => void
): void {
  let pointerId: number | null = null
  let pending: number | null = null

  const flush = (): void => {
    if (pending !== null) send(pending)
    pending = null
  }

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || valueAt(event) === null) return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    pointerId = event.pointerId
    handle.classList.add('is-dragging')
    const isRows = handle.getAttribute('aria-orientation') === 'horizontal'
    document.body.classList.add(isRows ? 'is-resizing-rows' : 'is-resizing')
  })

  handle.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointerId) return
    const value = valueAt(event)
    if (value === null) return
    const isFirst = pending === null
    pending = value
    if (isFirst) requestAnimationFrame(flush)
  })

  const endDrag = (): void => {
    pointerId = null
    handle.classList.remove('is-dragging')
    document.body.classList.remove('is-resizing', 'is-resizing-rows')
  }
  handle.addEventListener('pointerup', endDrag)
  handle.addEventListener('lostpointercapture', endDrag)
}

function setupFrame(): void {
  const { commands, dayOpening, frame } = window.plume

  const pages = Array.from(document.querySelectorAll<HTMLElement>('.page:not(.page--devtools)'))
  const devtoolsCards = Array.from(document.querySelectorAll<HTMLElement>('.page--devtools'))
  const devtoolsHandles = Array.from(document.querySelectorAll<HTMLElement>('.devtools-handle'))
  const handle = document.querySelector<HTMLElement>('.split-handle:not(.devtools-handle)')
  const drag = document.querySelector<HTMLElement>('.frame__drag')
  const edge = document.querySelector<HTMLElement>('.frame__edge')
  const tint = document.querySelector<HTMLElement>('.frame__tint')
  const welcomeRoot = document.querySelector<HTMLElement>('.welcome')
  if (
    !welcomeRoot ||
    pages.length !== 2 ||
    devtoolsCards.length !== 2 ||
    devtoolsHandles.length !== 2 ||
    !handle ||
    !drag ||
    !edge ||
    !tint
  ) {
    throw new Error('Éléments du cadre introuvables')
  }
  labelButton(handle, 'split.resize')
  const welcome = setupWelcome(welcomeRoot)
  dayOpening.onReveal(welcome.settle)
  for (const devtoolsHandle of devtoolsHandles) labelButton(devtoolsHandle, 'devtools.resize')

  // Place des deux onglets de la vue partagée affichée (gauche, droite),
  // outils de développement compris ; null sans vue partagée.
  let split: [Bounds, Bounds] | null = null
  let defaultRatio = SPLIT_DEFAULT_RATIO
  // Outils de développement ancrés à côté des pages affichées.
  let devtools: DevToolsLayout[] = []

  // Reçu à chaque image pendant les animations de la barre et pendant qu'on
  // tire une poignée : on ne touche qu'aux propriétés de position, sans transition.
  frame.onPageLayout((layout: PageLayout) => {
    pages.forEach((page, index) => {
      const bounds = layout.pages[index]
      page.hidden = bounds === undefined
      if (bounds) place(page, bounds)
      page.classList.add('is-placed')
      page.classList.toggle('is-active', index === layout.activeIndex)
    })
    welcome.show(layout.isEmpty)

    const [left, right] = layout.slots
    split = left && right ? [left, right] : null
    defaultRatio = layout.defaultRatio
    handle.hidden = split === null
    if (left && right) {
      const x = left.x + left.width
      place(handle, { x, y: left.y, width: right.x - x, height: left.height })
    }

    // Outils ancrés : leur carte, et l'écart avec leur page (à gauche des
    // outils ancrés à droite, au-dessus de ceux ancrés en bas).
    devtools = layout.devtools
    devtoolsCards.forEach((card, index) => {
      const tools = devtools[index]
      card.hidden = tools === undefined
      if (tools) place(card, tools.bounds)
      card.classList.add('is-placed')
    })
    devtoolsHandles.forEach((devtoolsHandle, index) => {
      const tools = devtools[index]
      devtoolsHandle.hidden = tools === undefined
      if (!tools) return
      const { x, y, width, height } = tools.bounds
      const isRight = tools.dock === 'right'
      devtoolsHandle.setAttribute('aria-orientation', isRight ? 'vertical' : 'horizontal')
      place(
        devtoolsHandle,
        isRight
          ? { x: x - CONTENT_INSET, y, width: CONTENT_INSET, height }
          : { x, y: y - CONTENT_INSET, width, height: CONTENT_INSET }
      )
    })

    // La bande de déplacement couvre le haut des pages, sans déborder sur la barre.
    const first = layout.slots[0]
    const last = layout.slots.at(-1)
    if (first && last) {
      drag.style.left = px(first.x)
      drag.style.width = px(last.x + last.width - first.x)
    }
  })

  // Tirer la poignée de la vue partagée : la part de la page de gauche suit
  // la souris. Le milieu de l'écart suit la souris ; la place partagée est
  // celle des deux onglets, sans l'écart.
  watchDrag(
    handle,
    (event) => {
      if (!split) return null
      const [left, right] = split
      const gap = right.x - (left.x + left.width)
      const available = left.width + right.width
      if (available <= 0) return null
      const ratio = (event.clientX - left.x - gap / 2) / available
      return Math.min(1, Math.max(0, ratio))
    },
    (ratio) => {
      commands.run('split.resize', ratio)
    }
  )

  // Double-clic sur la poignée : les deux pages reprennent la même largeur, une
  // note à côté de la page (PLU-134) la sienne.
  handle.addEventListener('dblclick', () => {
    commands.run('split.resize', defaultRatio)
  })

  // Tirer l'écart entre une page et ses outils : le milieu de l'écart suit la
  // souris, les outils vont de là jusqu'au bord de la place de leur onglet.
  // Double-clic : les outils reprennent leur taille par défaut.
  devtoolsHandles.forEach((devtoolsHandle, index) => {
    watchDrag(
      devtoolsHandle,
      (event) => {
        const tools = devtools[index]
        if (!tools) return null
        const { x, y, width, height } = tools.bounds
        return tools.dock === 'right'
          ? x + width - event.clientX - CONTENT_INSET / 2
          : y + height - event.clientY - CONTENT_INSET / 2
      },
      (size) => {
        commands.run('devtools.resize', size)
      }
    )
    devtoolsHandle.addEventListener('dblclick', () => {
      const tools = devtools[index]
      if (!tools) return
      const size = tools.dock === 'right' ? DEVTOOLS_DEFAULT_WIDTH : DEVTOOLS_DEFAULT_HEIGHT
      commands.run('devtools.resize', size)
    })
  })

  // Teinte du cadre : la nouvelle couleur prend place dessous, et une copie
  // de l'ancienne s'efface par-dessus (seule l'opacité est animée). La toute
  // première teinte apparaît sans fondu : c'est celle du fond de la fenêtre.
  // Quand la couleur défile (la pastille du cercle de couleurs qu'on déplace,
  // PLU-118), un fondu court remplace celui en cours : les copies ne
  // s'empilent pas.
  let tintColor: string | null = null
  let fading: HTMLElement | null = null
  const paintTint = ({ isPrivate, spaceColor }: FrameState): void => {
    const color = isPrivate ? PRIVATE_FRAME_COLOR : tintOf(spaceColor)
    const key = `${color.light} ${color.dark}`
    if (key === tintColor) return
    if (tintColor !== null) {
      const previous = tint.cloneNode() as HTMLElement
      previous.classList.add('is-fading')
      previous.classList.toggle('is-quick', fading !== null)
      previous.addEventListener('animationend', () => {
        previous.remove()
        if (fading === previous) fading = null
      })
      fading?.remove()
      fading = previous
      tint.after(previous)
    }
    tintColor = key
    tint.style.setProperty('--tint-light', color.light)
    tint.style.setProperty('--tint-dark', color.dark)
  }

  const render = (state: FrameState): void => {
    const { bar } = state
    document.documentElement.classList.toggle('has-mica', state.hasMica)
    // Page de Plume ouverte à la place des pages : plus de page active à cerner.
    document.documentElement.toggleAttribute('data-page-covered', state.isPageCovered)
    paintTint(state)
    // Barre en haut : c'est elle qui sert à déplacer la fenêtre, et le bord du
    // haut fait ressortir la barre masquée. En plein écran sans marge, il n'y
    // a plus de bande au-dessus de la page, ni de fenêtre à déplacer.
    drag.hidden = bar.position === 'top' || state.isEdgeToEdge
    edge.dataset['edge'] = bar.position
    edge.hidden = bar.isDocked || bar.isPeeking
  }

  edge.addEventListener('mouseenter', () => {
    commands.run('bar.peek', true)
  })

  frame.onStateChange(render)
  void frame.getState().then(render)
}

setupFrame()
followPageCorners()

// Son d'un nouveau mail, chargé au premier usage ; joué depuis le début, même
// s'il n'avait pas fini.
let newMailAudio: HTMLAudioElement | null = null
window.plume.mailAccounts.onNewMailSound(() => {
  newMailAudio ??= new Audio(newMailSound)
  newMailAudio.volume = NEW_MAIL_VOLUME
  newMailAudio.currentTime = 0
  void newMailAudio.play().catch(() => undefined)
})
