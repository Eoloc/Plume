// Un peu d'air (PLU-124) : les onglets inactifs que Plume vient de ranger
// (PLU-93) quittent la barre dans un petit nuage, que le vent emporte
// (tidyMoment, joy-moments.ts). Les vrais onglets sont déjà partis : le canvas
// en garde le dessin, icône et titre compris, le temps qu'ils s'y fondent.

import { clamp } from './day-opening-math'
import { tidyMoment, type Area, type TidyTab } from './joy-moments'
import type { Joys } from './joys'

// Largeur de barre pour laquelle la maquette est dessinée à l'échelle 1.
const FULL_WIDTH = 240
// Barre horizontale : le nuage tient dans sa hauteur.
const ROW_SCALE = 0.5

export interface LeavingTab {
  root: HTMLElement
  // Place où on le voyait.
  rect: DOMRect
}

// Dessine un onglet autour de l'origine, tel qu'il était dans la barre, sur un
// fond qui en fait un objet.
function tabDrawing({ root, rect }: LeavingTab): TidyTab['draw'] {
  const { width, height } = rect
  const background = getComputedStyle(document.documentElement).getPropertyValue('--color-joy-tab')
  const radius = parseFloat(getComputedStyle(root).borderTopLeftRadius) || 0
  const favicon = root.querySelector<HTMLImageElement>('.tab__favicon')
  const icon = root.querySelector<HTMLElement>('.tab__icon')
  const title = root.querySelector<HTMLElement>('.tab__title')

  // Tout est mesuré maintenant : l'onglet va quitter la page.
  const boxOf = (element: HTMLElement): { x: number; y: number; width: number; height: number } => {
    const box = element.getBoundingClientRect()
    return {
      x: box.left - rect.left - width / 2,
      y: box.top - rect.top - height / 2,
      width: box.width,
      height: box.height
    }
  }
  const hasFavicon = favicon !== null && favicon.complete && favicon.naturalWidth > 0
  const image = hasFavicon
    ? { element: favicon, box: boxOf(favicon), filter: getComputedStyle(favicon).filter }
    : null
  const iconOpacity = icon ? Number(getComputedStyle(icon).opacity) : 1
  const style = title ? getComputedStyle(title) : null
  const text =
    title && style
      ? {
          value: title.textContent,
          box: boxOf(title),
          color: style.color,
          opacity: Number(style.opacity),
          font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        }
      : null

  return (c) => {
    const opacity = c.globalAlpha
    c.fillStyle = background
    c.beginPath()
    c.roundRect(-width / 2, -height / 2, width, height, radius)
    c.fill()
    if (image && image.box.width > 0) {
      const { x, y, width: w, height: h } = image.box
      c.globalAlpha = opacity * iconOpacity
      c.filter = image.filter
      c.drawImage(image.element, x, y, w, h)
      c.filter = 'none'
    }
    if (text && text.box.width > 0) {
      const { x, y, width: w, height: h } = text.box
      c.globalAlpha = opacity * text.opacity
      c.beginPath()
      c.rect(x, y, w, h)
      c.clip()
      c.fillStyle = text.color
      c.font = text.font
      c.textBaseline = 'middle'
      c.fillText(text.value, x, 0)
    }
  }
}

// Emporte ces onglets de la liste ; faux si rien ne joue (aucun n'est visible,
// un autre petit bonheur joue déjà…) : ils partent alors comme d'habitude.
export function carryAway(joys: Joys, list: HTMLElement, leaving: readonly LeavingTab[]): boolean {
  const view = list.getBoundingClientRect()
  const visible = leaving.filter(
    ({ rect }) =>
      rect.width > 0 &&
      rect.bottom > view.top &&
      rect.top < view.bottom &&
      rect.right > view.left &&
      rect.left < view.right
  )
  if (visible.length === 0) return false
  const isRow = document.documentElement.dataset['orientation'] === 'horizontal'
  const tabs = visible.map((tab): TidyTab => {
    const { left, top, width, height } = tab.rect
    return { x: left + width / 2, y: top + height / 2, width, draw: tabDrawing(tab) }
  })
  const bounds: Area = {
    left: Math.min(...visible.map(({ rect }) => rect.left)),
    top: Math.min(...visible.map(({ rect }) => rect.top)),
    right: Math.max(...visible.map(({ rect }) => rect.right)),
    bottom: Math.max(...visible.map(({ rect }) => rect.bottom))
  }
  // La barre, sans l'ombre qui l'entoure quand elle flotte.
  const bar = (list.closest('.bar') ?? list).getBoundingClientRect()
  const k = isRow ? ROW_SCALE : Math.min(1, bar.width / FULL_WIDTH)
  // Le nuage naît au milieu des onglets, entier dans la barre : il va de 26 k
  // au-dessus de son centre à 52 k au-dessous, et prend 90 k de chaque côté.
  const middle = (from: number, to: number): number => (from + to) / 2
  const x = clamp(
    middle(bounds.left, bounds.right),
    Math.min(bar.left + 95 * k, middle(bar.left, bar.right)),
    Math.max(bar.right - 95 * k, middle(bar.left, bar.right))
  )
  const y = isRow
    ? middle(bar.top, bar.bottom) - 13 * k
    : clamp(middle(bounds.top, bounds.bottom), bar.top + 60 * k, bar.bottom - 70 * k)
  return joys.play('tidy', {
    anchor: null,
    box: {
      left: Math.min(bounds.left - 20, x - 130 * k),
      top: Math.min(bounds.top - 20, y - 110 * k),
      right: Math.max(bounds.right + 20, x + 220 * k),
      bottom: Math.max(bounds.bottom + 20, y + 80 * k)
    },
    create: ({ area, palette }) => tidyMoment({ x, y, k, area }, palette, tabs, isRow)
  })
}
