// Vignette d'un onglet glissé hors de Plume (PLU-137) : point d'entrée de
// tab-ghost.html, dans une petite fenêtre transparente que le main fait suivre
// la souris (src/main/tab-ghost.ts). Elle ne fait qu'afficher.

import type { TabGhostTab } from '../shared/ipc'

function setupTabGhost(): void {
  const { tabGhost } = window.plume
  const root = document.querySelector<HTMLElement>('#torn-tab')
  const template = document.querySelector<HTMLTemplateElement>('#torn-tab-item')
  if (!root || !template) throw new Error('Éléments de la vignette introuvables')

  let isShown = false

  const createItem = ({ title, favicon }: TabGhostTab): Node => {
    const item = template.content.cloneNode(true) as DocumentFragment
    const label = item.querySelector<HTMLElement>('.torn-tab__title')
    const image = item.querySelector<HTMLImageElement>('.torn-tab__favicon')
    const icon = image?.parentElement
    if (label) label.textContent = title
    // L'icône du site n'apparaît qu'une fois chargée ; en attendant, le globe.
    image?.addEventListener('load', () => {
      icon?.classList.add('has-favicon')
    })
    if (image && favicon) image.src = favicon
    return item
  }

  // L'effacement terminé, le main cache la fenêtre : l'image qu'elle garde est
  // vide, et l'ancien onglet ne réapparaît pas au prochain glissement.
  const hide = (showId: number): void => {
    isShown = false
    root.classList.remove('is-shown')
    const fades = root.getAnimations().map((animation) => animation.finished)
    void Promise.all(fades)
      .catch(() => undefined)
      .then(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!isShown) tabGhost.hidden(showId)
          })
        })
      })
  }

  tabGhost.onRequest((request) => {
    if (request.type === 'hide') {
      hide(request.showId)
      return
    }
    isShown = true
    root.replaceChildren(...request.tabs.map(createItem))
    root.classList.add('is-shown')
  })
}

setupTabGhost()
