// Ce dont sortent la palette et les panneaux (PLU-84, docs/DA.md, règle 1) :
// la barre donne au main l'emplacement de son adresse, d'où descend la
// palette, et celui du bouton qu'on vient de cliquer, juste avant la
// commande qu'il lance : le panneau qu'elle ouvre (téléchargements,
// bloqueur, extensions, autorisations du site…) en sort et y retourne.

import type { Bounds } from '../shared/layout'

function toBounds({ x, y, width, height }: DOMRect): Bounds {
  return { x, y, width, height }
}

export function setupBarAnchors(container: HTMLElement): void {
  const { frame } = window.plume

  const address = container.querySelector<HTMLElement>('.address')
  if (!address) throw new Error('Adresse de la barre introuvable')

  // Après un changement de disposition, une fois la mise en page faite.
  const sendAddress = (): void => {
    requestAnimationFrame(() => {
      frame.setAddress(toBounds(address.getBoundingClientRect()))
    })
  }
  const observer = new ResizeObserver(sendAddress)
  observer.observe(container)
  observer.observe(address)
  frame.onStateChange(sendAddress)

  // En phase de capture : avant le gestionnaire du bouton, qui lance la
  // commande. Les deux messages arrivent au main dans cet ordre.
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return
      const button = event.target.closest('button, [role="button"], [role="tab"]')
      if (button) frame.setTrigger(toBounds(button.getBoundingClientRect()))
    },
    true
  )
}
