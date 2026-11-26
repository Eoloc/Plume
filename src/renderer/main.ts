// Point d'entrée de l'interface de la fenêtre (renderer) : le cadre autour de
// la page. La barre (bar.ts) et la palette de commandes (palette.ts) ont
// chacune leur propre page, dans leur propre vue, au-dessus des pages web.
//
// Le cadre suit le main : il place la carte de chaque page là où le main pose
// la page web, et prépare les bandes le long des bords (déplacement de la
// fenêtre, bord qui fait ressortir la barre masquée). En vue partagée, il
// entoure la page qui a le clavier d'un contour, et l'écart entre les deux
// pages devient une poignée : la tirer change la part de chacune. Au
// changement d'espace, la teinte du cadre passe en fondu à celle du nouvel espace.

import type { FrameState } from '../shared/ipc'
import { SPLIT_DEFAULT_RATIO, type Bounds, type PageLayout } from '../shared/layout'
import { PRIVATE_FRAME_COLOR, SPACE_COLORS } from '../shared/space-colors'
import { labelButton } from './commands'

function px(value: number): string {
  return `${String(value)}px`
}

function place(element: HTMLElement, bounds: Bounds): void {
  element.style.left = px(bounds.x)
  element.style.top = px(bounds.y)
  element.style.width = px(bounds.width)
  element.style.height = px(bounds.height)
}

function setupFrame(): void {
  const { commands, frame } = window.plume

  const pages = Array.from(document.querySelectorAll<HTMLElement>('.page'))
  const handle = document.querySelector<HTMLElement>('.split-handle')
  const drag = document.querySelector<HTMLElement>('.frame__drag')
  const edge = document.querySelector<HTMLElement>('.frame__edge')
  const tint = document.querySelector<HTMLElement>('.frame__tint')
  if (pages.length !== 2 || !handle || !drag || !edge || !tint) {
    throw new Error('Éléments du cadre introuvables')
  }
  labelButton(handle, 'split.resize')

  // Pages de la vue partagée affichée (gauche, droite), null sans vue partagée.
  let split: [Bounds, Bounds] | null = null

  // Reçu à chaque image pendant les animations de la barre et pendant qu'on
  // tire la poignée : on ne touche qu'aux propriétés de position, sans transition.
  frame.onPageLayout((layout: PageLayout) => {
    pages.forEach((page, index) => {
      const bounds = layout.pages[index]
      page.hidden = bounds === undefined
      if (bounds) place(page, bounds)
      page.classList.add('is-placed')
      page.classList.toggle('is-active', index === layout.activeIndex)
    })

    const [left, right] = layout.pages
    split = left && right ? [left, right] : null
    handle.hidden = split === null
    if (left && right) {
      const x = left.x + left.width
      place(handle, { x, y: left.y, width: right.x - x, height: left.height })
    }

    // La bande de déplacement couvre le haut des pages, sans déborder sur la barre.
    const first = layout.pages[0]
    const last = layout.pages.at(-1)
    if (first && last) {
      drag.style.left = px(first.x)
      drag.style.width = px(last.x + last.width - first.x)
    }
  })

  // Tirer la poignée : la part de la page de gauche suit la souris. Une seule
  // demande au main par image, même si la souris envoie plus d'événements.
  let pointerId: number | null = null
  let pendingRatio: number | null = null

  const sendRatio = (): void => {
    if (pendingRatio !== null) commands.run('split.resize', pendingRatio)
    pendingRatio = null
  }

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !split) return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    pointerId = event.pointerId
    document.body.classList.add('is-resizing')
  })

  handle.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointerId || !split) return
    const [left, right] = split
    // Le milieu de l'écart suit la souris ; la place des pages est celle des
    // deux pages, sans l'écart.
    const gap = right.x - (left.x + left.width)
    const available = left.width + right.width
    if (available <= 0) return
    const ratio = (event.clientX - left.x - gap / 2) / available
    const isFirst = pendingRatio === null
    pendingRatio = Math.min(1, Math.max(0, ratio))
    if (isFirst) requestAnimationFrame(sendRatio)
  })

  const endResize = (): void => {
    pointerId = null
    document.body.classList.remove('is-resizing')
  }
  handle.addEventListener('pointerup', endResize)
  handle.addEventListener('lostpointercapture', endResize)

  // Double-clic sur la poignée : les deux pages reprennent la même largeur.
  handle.addEventListener('dblclick', () => {
    commands.run('split.resize', SPLIT_DEFAULT_RATIO)
  })

  // Teinte du cadre : la nouvelle couleur prend place dessous, et une copie
  // de l'ancienne s'efface par-dessus (seule l'opacité est animée). La toute
  // première teinte apparaît sans fondu : c'est celle du fond de la fenêtre.
  let tintColor: string | null = null
  const paintTint = ({ isPrivate, spaceColor }: FrameState): void => {
    const color = isPrivate ? PRIVATE_FRAME_COLOR : SPACE_COLORS[spaceColor]
    const key = `${color.light} ${color.dark}`
    if (key === tintColor) return
    if (tintColor !== null) {
      const previous = tint.cloneNode() as HTMLElement
      previous.classList.add('is-fading')
      previous.addEventListener('animationend', () => {
        previous.remove()
      })
      tint.after(previous)
    }
    tintColor = key
    tint.style.setProperty('--tint-light', color.light)
    tint.style.setProperty('--tint-dark', color.dark)
  }

  const render = (state: FrameState): void => {
    const { bar } = state
    paintTint(state)
    // Barre en haut : c'est elle qui sert à déplacer la fenêtre, et le bord du
    // haut fait ressortir la barre masquée.
    drag.hidden = bar.position === 'top'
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
