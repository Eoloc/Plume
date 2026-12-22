// Disposition de la barre, d'après l'état du cadre envoyé par le main :
// position (gauche, droite, haut, bas), largeur, barre affichée ou flottante,
// couleur de l'espace, fenêtre privée. Le main place et anime la vue de la barre ; ici, on
// adapte son contenu. S'y ajoutent deux gestes : tirer le bord de la barre
// latérale pour la redimensionner, et quitter la barre ressortie au survol
// pour qu'elle se range.

import type { FrameState } from '../shared/ipc'
import { BAR_PEEK_HIDE_DELAY_MS, isVertical, SIDEBAR_DEFAULT_WIDTH } from '../shared/layout'
import { DUREE_MOYEN } from '../shared/motion'
import { tintOf } from '../shared/custom-color'
import { PRIVATE_FRAME_COLOR } from '../shared/space-colors'

interface Resize {
  pointerId: number
  // Position horizontale de départ sur l'écran : elle ne bouge pas quand la
  // vue de la barre change de taille, contrairement à la position dans la vue.
  startX: number
  startWidth: number
  // 1 si tirer vers la droite élargit la barre (barre à gauche), -1 sinon.
  direction: number
}

export function setupBarLayout(bar: HTMLElement): void {
  const { commands, frame } = window.plume
  const root = document.documentElement

  const handle = bar.querySelector<HTMLElement>('.bar__resize')
  if (!handle) throw new Error('Poignée de la barre introuvable')

  let state: FrameState | null = null

  // Barre ressortie au survol du bord : elle se range peu après que la souris
  // l'a quittée, ou si la souris n'y entre jamais.
  let hideTimer: number | null = null
  let isPointerInside = false

  const cancelHide = (): void => {
    if (hideTimer !== null) window.clearTimeout(hideTimer)
    hideTimer = null
  }

  const scheduleHide = (delay: number): void => {
    cancelHide()
    hideTimer = window.setTimeout(() => {
      hideTimer = null
      if (!isPointerInside && state?.bar.isPeeking) commands.run('bar.peek', false)
    }, delay)
  }

  const startPeek = (): void => {
    isPointerInside = false
    scheduleHide(DUREE_MOYEN + BAR_PEEK_HIDE_DELAY_MS)
  }

  const onPointerInside = (): void => {
    isPointerInside = true
    cancelHide()
  }
  bar.addEventListener('mouseenter', onPointerInside)
  bar.addEventListener('mousemove', onPointerInside)
  bar.addEventListener('mouseleave', () => {
    isPointerInside = false
    if (state?.bar.isPeeking) scheduleHide(BAR_PEEK_HIDE_DELAY_MS)
  })

  const apply = (next: FrameState): void => {
    const wasPeeking = state?.bar.isPeeking ?? false
    state = next
    const { position, width, isDocked, isPeeking } = next.bar
    root.dataset['position'] = position
    root.dataset['orientation'] = isVertical(position) ? 'vertical' : 'horizontal'
    root.toggleAttribute('data-docked', isDocked)
    root.toggleAttribute('data-floating', !isDocked)
    root.style.setProperty('--sidebar-width', `${String(width)}px`)
    // Fenêtre privée : le CSS affiche l'icône de la navigation privée au bout de l'adresse.
    root.toggleAttribute('data-private', next.isPrivate)
    // Teinte du cadre, dans les deux thèmes : light-dark() choisit selon le
    // thème affiché. Une fenêtre privée a sa propre teinte.
    const color = next.isPrivate ? PRIVATE_FRAME_COLOR : tintOf(next.spaceColor)
    root.style.setProperty('--color-frame', `light-dark(${color.light}, ${color.dark})`)

    if (isPeeking && !wasPeeking) startPeek()
    if (!isPeeking) cancelHide()

    // Lire une dimension force le navigateur à appliquer la nouvelle mise en
    // page tout de suite ; le main peut alors faire apparaître la barre.
    bar.getBoundingClientRect()
    frame.applied(next.revision)
  }

  // Redimensionnement de la barre latérale : le main ajuste la largeur (dans
  // ses limites), replace la page et renvoie le nouvel état. Une seule demande
  // par image, même si la souris envoie plus d'événements.
  let resize: Resize | null = null
  let pendingWidth: number | null = null

  const sendWidth = (): void => {
    if (pendingWidth !== null) commands.run('bar.resize', pendingWidth)
    pendingWidth = null
  }

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !state) return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    resize = {
      pointerId: event.pointerId,
      startX: event.screenX,
      startWidth: state.bar.width,
      direction: state.bar.position === 'left' ? 1 : -1
    }
    document.body.classList.add('is-resizing')
  })

  handle.addEventListener('pointermove', (event) => {
    if (resize?.pointerId !== event.pointerId) return
    const isFirst = pendingWidth === null
    pendingWidth = resize.startWidth + resize.direction * (event.screenX - resize.startX)
    if (isFirst) requestAnimationFrame(sendWidth)
  })

  const endResize = (): void => {
    resize = null
    document.body.classList.remove('is-resizing')
  }
  handle.addEventListener('pointerup', endResize)
  handle.addEventListener('lostpointercapture', endResize)

  // Double-clic sur le bord : largeur par défaut.
  handle.addEventListener('dblclick', () => {
    commands.run('bar.resize', SIDEBAR_DEFAULT_WIDTH)
  })

  frame.onStateChange(apply)
  void frame.getState().then(apply)
}
