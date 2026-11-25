// Point d'entrée de l'interface de la fenêtre (renderer) : le cadre autour de
// la page. La barre (bar.ts) et la palette de commandes (palette.ts) ont
// chacune leur propre page, dans leur propre vue, au-dessus des pages web.
//
// Le cadre suit le main : il place la carte de chaque page là où le main pose
// la page web, et prépare les bandes le long des bords (déplacement de la
// fenêtre, bord qui fait ressortir la barre masquée). En vue partagée, il
// entoure la page qui a le clavier d'un contour, et l'écart entre les deux
// pages devient une poignée : la tirer change la part de chacune.

import type { FrameState } from '../shared/ipc'
import { SPLIT_DEFAULT_RATIO, type Bounds, type PageLayout } from '../shared/layout'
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
  if (pages.length !== 2 || !handle || !drag || !edge) {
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

  const render = ({ bar }: FrameState): void => {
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
