// Navigation : boutons précédent / suivant / recharger et barre d'adresse.
// Chaque action est une commande du registre, exécutée par le main sur la page
// de l'onglet actif ; l'état des onglets revient pour mettre l'interface à jour.

import type { TabId, TabsState } from '../shared/ipc'
import { labelButton } from './commands'

export function setupNavigation(container: HTMLElement): void {
  const { commands, tabs } = window.plume

  const form = container.querySelector<HTMLFormElement>('.address-bar')
  const input = container.querySelector<HTMLInputElement>('.address-bar__input')
  const backButton = container.querySelector<HTMLButtonElement>('[data-navigation="back"]')
  const forwardButton = container.querySelector<HTMLButtonElement>('[data-navigation="forward"]')
  const reloadButton = container.querySelector<HTMLButtonElement>('[data-navigation="reload"]')
  if (!form || !input || !backButton || !forwardButton || !reloadButton) {
    throw new Error('Éléments de navigation introuvables')
  }
  labelButton(backButton, 'navigation.back')
  labelButton(forwardButton, 'navigation.forward')
  labelButton(reloadButton, 'navigation.reload')

  // Adresse de la page affichée, et vrai quand l'utilisateur est en train de
  // modifier le champ : on ne remplace alors pas son texte.
  let currentUrl = ''
  let isEditing = false
  let isLoading = false
  let activeTabId: TabId | null = null

  const restoreAddress = (): void => {
    isEditing = false
    input.value = currentUrl
  }

  const render = (state: TabsState): void => {
    const tab = state.tabs.find(({ id }) => id === state.activeTabId)
    const url = tab?.url ?? ''

    // Changement d'onglet : la saisie en cours est abandonnée. Un onglet vide
    // donne la main à la barre d'adresse, prête pour la saisie.
    if (state.activeTabId !== activeTabId) {
      activeTabId = state.activeTabId
      currentUrl = url
      restoreAddress()
      if (tab && url === '') input.focus()
    }

    // Le champ ne change que si l'adresse change : juste après une saisie, il
    // garde le texte tapé jusqu'à ce que la nouvelle page s'affiche.
    if (url !== currentUrl) {
      currentUrl = url
      if (!isEditing) input.value = currentUrl
    }
    isLoading = tab?.isLoading ?? false
    backButton.disabled = !tab?.canGoBack
    forwardButton.disabled = !tab?.canGoForward
    reloadButton.disabled = currentUrl === ''
    // Pendant le chargement, recharger devient arrêter (le CSS change l'icône).
    reloadButton.classList.toggle('is-loading', isLoading)
    labelButton(reloadButton, isLoading ? 'navigation.stop' : 'navigation.reload')
  }

  backButton.addEventListener('click', () => {
    commands.run('navigation.back')
  })
  forwardButton.addEventListener('click', () => {
    commands.run('navigation.forward')
  })
  reloadButton.addEventListener('click', () => {
    commands.run(isLoading ? 'navigation.stop' : 'navigation.reload')
  })

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (input.value.trim() === '') return
    isEditing = false
    commands.run('navigation.go', input.value)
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

  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
