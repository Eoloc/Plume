// Point d'entrée de l'interface de la fenêtre (renderer) : le cadre autour de
// la page. La barre (bar.ts) et la palette de commandes (palette.ts) ont
// chacune leur propre page, dans leur propre vue, au-dessus des pages web.
//
// Le cadre suit le main : il place la carte de la page là où le main pose la
// page web, et prépare les bandes le long des bords (déplacement de la
// fenêtre, bord qui fait ressortir la barre masquée).

import type { FrameState } from '../shared/ipc'
import type { Bounds } from '../shared/layout'

function px(value: number): string {
  return `${String(value)}px`
}

function setupFrame(): void {
  const { commands, frame } = window.plume

  const page = document.querySelector<HTMLElement>('.page')
  const drag = document.querySelector<HTMLElement>('.frame__drag')
  const edge = document.querySelector<HTMLElement>('.frame__edge')
  if (!page || !drag || !edge) throw new Error('Éléments du cadre introuvables')

  // Reçu à chaque image pendant les animations de la barre : on ne touche
  // qu'aux propriétés de position, sans transition.
  frame.onPageBounds((bounds: Bounds) => {
    page.style.left = px(bounds.x)
    page.style.top = px(bounds.y)
    page.style.width = px(bounds.width)
    page.style.height = px(bounds.height)
    page.classList.add('is-placed')
    // La bande de déplacement couvre le haut de la page, sans déborder sur la barre.
    drag.style.left = px(bounds.x)
    drag.style.width = px(bounds.width)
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
