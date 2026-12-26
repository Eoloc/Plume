// Voile de dépôt : point d'entrée de page-drop.html, affiché par le main dans
// sa propre vue, sur la zone des pages, pendant qu'on glisse un onglet de la
// barre au-dessus d'elles. Il ne fait qu'afficher : la barre suit la souris,
// le main place l'indicateur et la copie de l'onglet, et le dépôt passe par
// la commande split.merge. La note rapide tenue près d'un bord (PLU-134) y
// montre aussi sa place, en lavande.

import type { PageDropRequest } from '../shared/ipc'
import { followPageCorners } from './page-corners'

function px(value: number): string {
  return `${String(value)}px`
}

function setupPageDrop(): void {
  const { pageDrop } = window.plume

  const root = document.querySelector<HTMLElement>('#page-drop')
  const ghost = document.querySelector<HTMLElement>('.page-drop__ghost')
  const favicon = document.querySelector<HTMLImageElement>('.page-drop__favicon')
  const title = document.querySelector<HTMLElement>('.page-drop__title')
  if (!root || !ghost || !favicon || !title) {
    throw new Error('Éléments du voile de dépôt introuvables')
  }

  // Numéro de l'affichage en cours, rappelé au main.
  let showId = 0
  let isShown = false
  let faviconUrl: string | null = null

  // L'icône du site n'apparaît qu'une fois chargée : en cas d'erreur, l'icône
  // par défaut reste affichée au lieu d'une image cassée.
  favicon.addEventListener('load', () => {
    ghost.classList.add('has-favicon')
  })

  const show = (request: Extract<PageDropRequest, { type: 'show' }>): void => {
    const { indicator, pointer, tab } = request
    root.style.setProperty('--indicator-x', px(indicator.x))
    root.style.setProperty('--indicator-y', px(indicator.y))
    root.style.setProperty('--indicator-width', px(indicator.width))
    root.style.setProperty('--indicator-height', px(indicator.height))
    root.style.setProperty('--pointer-x', px(pointer.x))
    root.style.setProperty('--pointer-y', px(pointer.y))
    // La note rapide (PLU-134) est déjà sous la souris, dans sa propre vue.
    root.classList.toggle('is-note', tab === null)
    if (tab && title.textContent !== tab.title) title.textContent = tab.title
    if (tab && tab.favicon !== faviconUrl) {
      faviconUrl = tab.favicon
      ghost.classList.remove('has-favicon')
      if (tab.favicon) favicon.src = tab.favicon
      else favicon.removeAttribute('src')
    }
    showId = request.showId
    if (isShown) return
    isShown = true
    // L'indicateur apparaît d'abord à sa place, en fondu ; ensuite seulement,
    // il glisse d'une zone à l'autre. (Lire la taille force le navigateur à
    // prendre en compte sa place avant que le glissement ne soit activé.)
    root.classList.remove('is-sliding')
    root.getBoundingClientRect()
    root.classList.add('is-shown', 'is-sliding')
  }

  // L'indicateur s'efface en fondu, puis le main est prévenu et masque le
  // voile. L'image gardée par la vue masquée est ainsi vide, et l'ancien
  // indicateur ne réapparaît pas au prochain glissement.
  const hide = (): void => {
    if (!isShown) return
    isShown = false
    const hidingId = showId
    root.classList.remove('is-shown')
    const fades = root.getAnimations({ subtree: true }).map((animation) => animation.finished)
    void Promise.all(fades)
      .catch(() => undefined)
      .then(() => {
        // Réaffiché entre-temps : on ne le masque pas.
        if (isShown) return
        root.classList.remove('is-sliding')
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!isShown) pageDrop.hidden(hidingId)
          })
        })
      })
  }

  pageDrop.onRequest((request) => {
    if (request.type === 'show') show(request)
    else hide()
  })
}

setupPageDrop()
followPageCorners()
