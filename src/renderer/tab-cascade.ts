// Arrivée des onglets en cascade quand le ciel de l'accueil du matin
// s'écarte (PLU-123) : ceux qu'on voit dans la barre viennent l'un après
// l'autre de son bord extérieur, le temps du départ du ciel. Rien d'autre ne
// bouge, et un onglet qui arrive se clique déjà. Mouvements réduits : un fondu.

import { enter, readMotion, type Point } from './tab-motion'

// Comme pour les autres cascades (docs/DA.md) : les onglets suivants arrivent
// avec le 8e.
const MAX_CASCADE = 8

function startPoint(rect: DOMRect, offset: number): Point {
  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2
  switch (document.documentElement.dataset['position']) {
    case 'right':
      return { x: x + offset, y }
    case 'top':
      return { x, y: y - offset }
    case 'bottom':
      return { x, y: y + offset }
    default:
      return { x: x - offset, y }
  }
}

export function setupTabCascade(bar: HTMLElement): void {
  window.plume.dayOpening.onReveal((withCascade) => {
    if (!withCascade) return
    const motion = readMotion()
    const style = getComputedStyle(document.documentElement)
    const token = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0
    const area = bar.getBoundingClientRect()
    // Toutes les mesures d'abord. Une longue liste peut être défilée : seuls
    // les onglets visibles comptent.
    const tabs = [...bar.querySelectorAll<HTMLElement>('.tab[data-tab-id]')]
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(
        ({ rect }) =>
          rect.width > 0 &&
          rect.bottom > area.top &&
          rect.top < area.bottom &&
          rect.right > area.left &&
          rect.left < area.right
      )
    // Le ciel commence à s'effacer avant que le premier n'arrive.
    const delay = motion.reduced ? 0 : token('--delai-accueil-onglets')
    const step = motion.reduced ? 0 : token('--cascade-accueil')
    const slow = {
      ...motion,
      moyen: motion.reduced ? motion.moyen : token('--duree-accueil-onglet')
    }
    const offset = token('--glisse-long')
    tabs.forEach(({ element, rect }, index) => {
      const rank = Math.min(index, MAX_CASCADE - 1)
      enter(element, startPoint(rect, offset), slow, delay + rank * step)
    })
  })
}
