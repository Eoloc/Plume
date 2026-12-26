// Rend un geste de la souris à la vue d'en dessous (PLU-132, PLU-133) : une vue
// flottante le reçoit sur son ombre, qui n'est pas à elle.

import { WebContentsView, type BrowserWindow } from 'electron'
import { contains } from '../shared/apps-bubble'
import type { Point } from '../shared/motion-origin'
import type { PassedMouse } from '../shared/pass-mouse'

// Vue la plus haute sous ce point de la fenêtre, sans compter celles données.
export function viewUnder(
  window: BrowserWindow,
  point: Point,
  except: readonly WebContentsView[]
): WebContentsView | null {
  const views = window.contentView.children.filter(
    (child): child is WebContentsView => child instanceof WebContentsView && !except.includes(child)
  )
  return views.findLast((view) => view.getVisible() && contains(view.getBounds(), point)) ?? null
}

// point : là où est la souris dans la fenêtre.
export function passMouseTo(view: WebContentsView | null, mouse: PassedMouse, point: Point): void {
  if (!view || view.webContents.isDestroyed()) return
  const bounds = view.getBounds()
  const { button, clickCount, modifiers } = mouse
  const at = { x: Math.round(point.x - bounds.x), y: Math.round(point.y - bounds.y) }
  if (mouse.type === 'wheel') {
    // Electron compte le défilement dans l'autre sens que le DOM.
    view.webContents.sendInputEvent({
      type: 'mouseWheel',
      ...at,
      deltaX: -mouse.deltaX,
      deltaY: -mouse.deltaY,
      hasPreciseScrollingDeltas: true,
      canScroll: true,
      modifiers
    })
    return
  }
  const type = { down: 'mouseDown', move: 'mouseMove', up: 'mouseUp' } as const
  const held = `${button}buttondown` as const
  view.webContents.sendInputEvent({
    type: type[mouse.type],
    ...at,
    button,
    clickCount,
    modifiers: mouse.type === 'up' ? modifiers : [...modifiers, held]
  })
}
