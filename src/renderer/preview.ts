// Voile de l'aperçu d'un lien : point d'entrée de preview.html, affiché par le
// main dans sa propre vue, sur la zone des pages. Il assombrit les pages, fait
// apparaître la carte de l'aperçu, puis prévient le main, qui y pose la page
// du lien. Il ne fait qu'afficher : fermer l'aperçu ou le garder en onglet
// passe par les commandes (preview.close, preview.openInTab).
// - clic à côté de la carte, Échap : fermer ;
// - boutons au-dessus de la carte : ouvrir dans un onglet, fermer.

import { COMMANDS } from '../shared/commands'
import type { Bounds } from '../shared/layout'
import type { PreviewRequest } from '../shared/ipc'
import { labelButton } from './commands'

function setupPreview(): void {
  const { commands, preview } = window.plume

  const root = document.querySelector<HTMLElement>('#preview')
  const card = document.querySelector<HTMLElement>('.preview__card')
  const domain = document.querySelector<HTMLElement>('.preview__domain')
  const openInTabButton = document.querySelector<HTMLButtonElement>('[data-preview="open-in-tab"]')
  const closeButton = document.querySelector<HTMLButtonElement>('[data-preview="close"]')
  if (!root || !card || !domain || !openInTabButton || !closeButton) {
    throw new Error("Éléments de l'aperçu introuvables")
  }
  // Libellés et infobulles tirés du registre de commandes. Échap n'est pas
  // un raccourci du registre (src/shared/commands.ts) : on l'ajoute à la main.
  labelButton(openInTabButton, 'preview.openInTab')
  labelButton(closeButton, 'preview.close')
  closeButton.title = `${COMMANDS['preview.close'].label} (Échap)`

  // Numéro de l'ouverture en cours, rappelé au main.
  let openId = 0
  let isOpen = false

  // La carte et ses boutons se placent d'après l'emplacement envoyé par le
  // main, celui où il pose la page du lien.
  const placeCard = ({ x, y, width, height }: Bounds): void => {
    root.style.setProperty('--card-x', `${String(x)}px`)
    root.style.setProperty('--card-y', `${String(y)}px`)
    root.style.setProperty('--card-width', `${String(width)}px`)
    root.style.setProperty('--card-height', `${String(height)}px`)
  }

  // Fin des apparitions et disparitions en cours (aucune avec les mouvements
  // réduits). L'indicateur de chargement, qui tourne sans fin, n'est pas attendu.
  const animationsFinished = (): Promise<unknown> =>
    Promise.all(
      root
        .getAnimations({ subtree: true })
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished)
    ).catch(() => undefined)

  const open = (request: Extract<PreviewRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    const openingId = openId
    domain.textContent = request.domain
    placeCard(request.card)
    // L'animation d'apparition repart du début. (Lire la taille force le
    // navigateur à prendre en compte le retrait des classes.)
    root.classList.remove('is-open', 'is-entering', 'is-closing')
    root.getBoundingClientRect()
    root.classList.add('is-open', 'is-entering')
    // La carte est apparue : le main peut y poser la page.
    void animationsFinished().then(() => {
      if (isOpen && openId === openingId) preview.revealed(openingId)
    })
  }

  // La page du lien a déjà disparu : le voile s'efface en fondu, puis le main
  // est prévenu et le masque. L'image gardée par la vue masquée est ainsi
  // vide, et l'ancien aperçu ne réapparaît pas à la prochaine ouverture.
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    const closingId = openId
    root.classList.remove('is-entering')
    root.classList.add('is-closing')
    void animationsFinished().then(() => {
      // Rouvert entre-temps : on ne le ferme pas.
      if (isOpen) return
      root.classList.remove('is-open', 'is-closing')
      domain.textContent = ''
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!isOpen) preview.hidden(closingId)
        })
      })
    })
  }

  // Un clic sur le voile, à côté de la carte, ferme l'aperçu.
  root.addEventListener('click', (event) => {
    if (event.target === root && isOpen) commands.run('preview.close')
  })

  // Le voile a le clavier tant que la page n'est pas posée sur la carte.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen) return
    event.preventDefault()
    commands.run('preview.close')
  })

  // Les boutons agissent sans garder le clavier : il va ensuite à la page.
  for (const button of [openInTabButton, closeButton]) {
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
  }
  openInTabButton.addEventListener('click', () => {
    commands.run('preview.openInTab')
  })
  closeButton.addEventListener('click', () => {
    commands.run('preview.close')
  })

  preview.onRequest((request) => {
    switch (request.type) {
      case 'open':
        open(request)
        break
      case 'layout':
        placeCard(request.card)
        break
      case 'close':
        close()
        break
    }
  })
}

setupPreview()
