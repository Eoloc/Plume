// Cases « Épingler ici » et « Ajouter aux favoris » (PLU-91). Pendant le
// glissement d'un onglet, une zone vide de la barre (épinglés, favoris) n'a
// rien à montrer : quand la souris s'en approche, sa case s'ouvre, juste
// avant la zone suivante, pour que l'intention se voie. Posée par-dessus la
// barre (bar.html, tab-bar.css), elle ne pousse rien : les onglets ne
// bougent pas pendant le glissement.

import { listAxis } from './tab-drag'

export type DropCaseName = 'pin' | 'favorite'

function caseOf(bar: HTMLElement, name: DropCaseName): HTMLElement | null {
  return bar.querySelector<HTMLElement>(`[data-drop-case="${name}"]`)
}

// Taille de la case le long de la barre. Fermée, elle reste dans la mise en
// page (invisible) : elle se mesure toujours.
export function dropCaseSize(bar: HTMLElement, name: DropCaseName): number {
  const element = caseOf(bar, name)
  const list = bar.querySelector<HTMLElement>('.tab-list')
  if (!element || !list) return 0
  return listAxis(list) === 'x' ? element.offsetWidth : element.offsetHeight
}

// Ouvre la case, qui finit à `end` le long de la barre (coordonnées de la
// page), en face de la liste des onglets.
export function openDropCase(bar: HTMLElement, name: DropCaseName, end: number): void {
  const element = caseOf(bar, name)
  const list = bar.querySelector<HTMLElement>('.tab-list')
  if (!element || !list) return
  const barRect = bar.getBoundingClientRect()
  if (listAxis(list) === 'x') {
    const listRect = list.getBoundingClientRect()
    const top = listRect.top - barRect.top + (listRect.height - element.offsetHeight) / 2
    element.style.top = `${String(top)}px`
    element.style.left = `${String(end - element.offsetWidth - barRect.left)}px`
  } else {
    // Sa largeur est celle de la liste (tab-bar.css).
    element.style.left = ''
    element.style.top = `${String(end - element.offsetHeight - barRect.top)}px`
  }
  element.classList.add('is-open')
}

export function closeDropCase(bar: HTMLElement, name: DropCaseName): void {
  caseOf(bar, name)?.classList.remove('is-open')
}
