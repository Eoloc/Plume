// Navigation : boutons précédent / suivant / recharger et barre d'adresse.
// Les actions partent vers le main, qui pilote la page ; l'état de la page
// (adresse, historique, chargement) revient pour mettre l'interface à jour.

import type { NavigationState } from '../shared/ipc'

export function setupNavigation(container: HTMLElement): void {
  const { navigation } = window.plume

  const form = container.querySelector<HTMLFormElement>('.address-bar')
  const input = container.querySelector<HTMLInputElement>('.address-bar__input')
  const backButton = container.querySelector<HTMLButtonElement>('[data-navigation="back"]')
  const forwardButton = container.querySelector<HTMLButtonElement>('[data-navigation="forward"]')
  const reloadButton = container.querySelector<HTMLButtonElement>('[data-navigation="reload"]')
  if (!form || !input || !backButton || !forwardButton || !reloadButton) {
    throw new Error('Éléments de navigation introuvables')
  }

  // Adresse de la page affichée, et vrai quand l'utilisateur est en train de
  // modifier le champ : on ne remplace alors pas son texte.
  let currentUrl = ''
  let isEditing = false
  let isLoading = false

  const restoreAddress = (): void => {
    isEditing = false
    input.value = currentUrl
  }

  const render = (state: NavigationState): void => {
    // Le champ ne change que si l'adresse change : juste après une saisie, il
    // garde le texte tapé jusqu'à ce que la nouvelle page s'affiche.
    if (state.url !== currentUrl) {
      currentUrl = state.url
      if (!isEditing) input.value = currentUrl
    }
    isLoading = state.isLoading
    backButton.disabled = !state.canGoBack
    forwardButton.disabled = !state.canGoForward
    reloadButton.disabled = currentUrl === ''
    // Pendant le chargement, recharger devient arrêter (le CSS change l'icône).
    reloadButton.classList.toggle('is-loading', isLoading)
    const reloadLabel = isLoading ? 'Arrêter' : 'Recharger'
    reloadButton.setAttribute('aria-label', reloadLabel)
    reloadButton.title = reloadLabel
  }

  backButton.addEventListener('click', () => {
    navigation.back()
  })
  forwardButton.addEventListener('click', () => {
    navigation.forward()
  })
  reloadButton.addEventListener('click', () => {
    if (isLoading) navigation.stop()
    else navigation.reload()
  })

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (input.value.trim() === '') return
    isEditing = false
    navigation.go(input.value)
  })

  input.addEventListener('input', () => {
    isEditing = true
  })

  // Un clic dans le champ sélectionne toute l'adresse, prête à être remplacée.
  input.addEventListener('mousedown', (event) => {
    if (document.activeElement === input && document.hasFocus()) return
    event.preventDefault()
    input.focus()
    input.select()
  })
  input.addEventListener('focus', () => {
    input.select()
  })

  // Échap ou clic ailleurs : on abandonne la saisie et on réaffiche l'adresse.
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    restoreAddress()
    input.select()
  })
  input.addEventListener('blur', () => {
    if (isEditing) restoreAddress()
  })

  navigation.onStateChange(render)
  void navigation.getState().then(render)
}
