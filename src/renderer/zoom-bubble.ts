// Bulle du zoom (PLU-116) : point d'entrée de zoom-bubble.html, affichée par
// le main dans sa propre vue juste après un changement de zoom. Elle montre
// le pourcentage, mis à jour en direct si les crans s'enchaînent, et ses
// boutons passent par les commandes zoom.*. Elle s'efface ZOOM_BUBBLE_MS
// après le dernier changement ; la souris posée dessus la retient.

import type { ZoomBubbleRequest } from '../shared/ipc'
import { DEFAULT_ZOOM, formatZoom, nextZoom } from '../shared/zoom'
import { commandTitle, labelButton } from './commands'
import { cancelExit, playExit } from './panel-exit'

// La bulle reste ce délai après le dernier changement, ou après le départ de la souris.
const ZOOM_BUBBLE_MS = 1500

function setupZoomBubble(): void {
  const { commands, zoomBubble } = window.plume

  const root = document.querySelector<HTMLElement>('#zoom')
  const bubble = document.querySelector<HTMLElement>('.zoom__bubble')
  const value = document.querySelector<HTMLElement>('.zoom__value')
  const outButton = document.querySelector<HTMLButtonElement>('[data-zoom="out"]')
  const inButton = document.querySelector<HTMLButtonElement>('[data-zoom="in"]')
  const resetButton = document.querySelector<HTMLButtonElement>('.zoom__reset')
  if (!root || !bubble || !value || !outButton || !inButton || !resetButton) {
    throw new Error('Éléments de la bulle du zoom introuvables')
  }
  labelButton(outButton, 'zoom.out')
  labelButton(inButton, 'zoom.in')
  resetButton.title = commandTitle('zoom.reset')

  let isOpen = false
  let isHovered = false
  // Numéro du dernier affichage, rappelé au main une fois la bulle effacée.
  let openId = 0
  let timer: number | null = null

  const cancelTimer = (): void => {
    if (timer !== null) window.clearTimeout(timer)
    timer = null
  }

  const clear = (): void => {
    root.classList.remove('is-open')
  }

  // Effacée (en s'envolant si animate), puis le main est prévenu et masque la vue.
  const close = (animate: boolean): void => {
    cancelTimer()
    isOpen = false
    // La vue masquée ne voit pas partir la souris.
    isHovered = false
    if (!animate) clear()
    playExit(
      root,
      () => !isOpen,
      () => {
        zoomBubble.hidden(openId)
      },
      clear
    )
  }

  const scheduleClose = (): void => {
    cancelTimer()
    if (!isOpen || isHovered) return
    timer = window.setTimeout(() => {
      close(true)
    }, ZOOM_BUBBLE_MS)
  }

  const show = (request: Extract<ZoomBubbleRequest, { type: 'show' }>): void => {
    openId = request.openId
    const { zoom } = request
    value.textContent = formatZoom(zoom)
    outButton.disabled = nextZoom(zoom, -1) === zoom
    inButton.disabled = nextZoom(zoom, 1) === zoom
    resetButton.disabled = zoom === DEFAULT_ZOOM
    isOpen = true
    // Rappelée pendant sa sortie, elle reprend sa place aussitôt.
    cancelExit(root)
    root.classList.add('is-open')
    scheduleClose()
  }

  const onPointerInside = (): void => {
    if (!isOpen || isHovered) return
    isHovered = true
    cancelTimer()
  }
  bubble.addEventListener('mouseenter', onPointerInside)
  bubble.addEventListener('mousemove', onPointerInside)
  bubble.addEventListener('mouseleave', () => {
    isHovered = false
    scheduleClose()
  })

  outButton.addEventListener('click', () => {
    commands.run('zoom.out')
  })
  inButton.addEventListener('click', () => {
    commands.run('zoom.in')
  })
  resetButton.addEventListener('click', () => {
    commands.run('zoom.reset')
  })

  zoomBubble.onRequest((request) => {
    if (request.type === 'show') show(request)
    else close(false)
  })
}

setupZoomBubble()
