// D'où part ce qui apparaît, et où il retourne (PLU-84, docs/DA.md, règle 1) :
// le bouton cliqué, le lien cliqué, ou, au clavier, le bord de la barre.

import type { Bounds, TabPosition } from './layout'

// Point en pixels, dans le même repère que les rectangles d'où il vient.
export interface Point {
  x: number
  y: number
}

export function centerOf({ x, y, width, height }: Bounds): Point {
  return { x: x + width / 2, y: y + height / 2 }
}

// Panneau ouvert au clavier (Ctrl+H, Ctrl+J…) : il sort du bord de la barre
// tourné vers la page, en face du milieu de la page. Barre masquée, c'est le
// bord de la page où elle ressort. page : emplacement des pages dans la fenêtre.
export function barEdgeOrigin(position: TabPosition, page: Bounds): Point {
  const middle = centerOf(page)
  switch (position) {
    case 'right':
      return { x: page.x + page.width, y: middle.y }
    case 'top':
      return { x: middle.x, y: page.y }
    case 'bottom':
      return { x: middle.x, y: page.y + page.height }
    case 'left':
      return { x: page.x, y: middle.y }
  }
}

// Ramène un point dans un rectangle (bord compris) : une carte qui part d'un
// lien ou d'une icône hors de sa zone part du bord le plus proche.
export function clampPoint({ x, y }: Point, area: Bounds): Point {
  return {
    x: Math.min(Math.max(x, area.x), area.x + area.width),
    y: Math.min(Math.max(y, area.y), area.y + area.height)
  }
}
