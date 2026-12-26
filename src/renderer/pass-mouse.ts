// Vue flottante (bulle du bouton Apps, note rapide) : ce qui tombe à côté d'elle,
// sur son ombre, va à ce qu'il y a dessous. La page donne le geste au main, qui
// le rend (src/shared/pass-mouse.ts).

import type { PassedMouse } from '../shared/pass-mouse'

const BUTTONS = ['left', 'middle', 'right'] as const

export function passMouseAround(
  isOutside: (event: Event) => boolean,
  send: (mouse: PassedMouse) => void
): void {
  // Appui commencé à côté : la suite du geste aussi est rendue.
  let isPassing = false
  const pass = (type: PassedMouse['type'], event: MouseEvent, wheel?: WheelEvent): void => {
    const modifiers: PassedMouse['modifiers'] = []
    if (event.shiftKey) modifiers.push('shift')
    if (event.ctrlKey) modifiers.push('control')
    if (event.altKey) modifiers.push('alt')
    if (event.metaKey) modifiers.push('meta')
    send({
      type,
      x: event.clientX,
      y: event.clientY,
      button: BUTTONS[event.button] ?? 'left',
      clickCount: event.detail,
      deltaX: wheel?.deltaX ?? 0,
      deltaY: wheel?.deltaY ?? 0,
      modifiers
    })
  }
  document.addEventListener('mousedown', (event) => {
    if (!isOutside(event) || BUTTONS[event.button] === undefined) return
    // Ni sélection, ni changement de focus dans la vue.
    event.preventDefault()
    isPassing = true
    pass('down', event)
  })
  document.addEventListener('mousemove', (event) => {
    if (isPassing) pass('move', event)
  })
  document.addEventListener('mouseup', (event) => {
    if (!isPassing) return
    isPassing = false
    pass('up', event)
  })
  document.addEventListener('wheel', (event) => {
    if (isOutside(event)) pass('wheel', event, event)
  })
}
