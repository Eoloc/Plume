// Navigation : boutons précédent / suivant / recharger et adresse de la page.
// Chaque action est une commande du registre, exécutée par le main sur la page
// de l'onglet actif ; l'état des onglets revient pour mettre l'interface à jour.
// L'adresse n'est pas un champ de saisie : elle n'affiche que le domaine de la
// page, et un clic ouvre la palette (comme Ctrl+L), qui sert de barre d'adresse.

import { formatDomain } from '../shared/address'
import type { TabsState } from '../shared/ipc'
import { commandTitle, labelButton } from './commands'

const EMPTY_ADDRESS = 'Rechercher ou saisir une adresse'

export function setupNavigation(container: HTMLElement): void {
  const { commands, tabs } = window.plume

  const addressButton = container.querySelector<HTMLButtonElement>('.address')
  const addressText = container.querySelector<HTMLElement>('.address__text')
  const backButton = container.querySelector<HTMLButtonElement>('[data-navigation="back"]')
  const forwardButton = container.querySelector<HTMLButtonElement>('[data-navigation="forward"]')
  const reloadButton = container.querySelector<HTMLButtonElement>('[data-navigation="reload"]')
  if (!addressButton || !addressText || !backButton || !forwardButton || !reloadButton) {
    throw new Error('Éléments de navigation introuvables')
  }
  labelButton(backButton, 'navigation.back')
  labelButton(forwardButton, 'navigation.forward')
  labelButton(reloadButton, 'navigation.reload')

  let isLoading = false

  const render = (state: TabsState): void => {
    const tab = state.tabs.find(({ id }) => id === state.activeTabId)
    const url = tab?.url ?? ''

    addressText.textContent = url === '' ? EMPTY_ADDRESS : formatDomain(url)
    addressButton.classList.toggle('is-empty', url === '')
    // Page non chiffrée : un cadenas ouvert le signale à côté du domaine.
    addressButton.classList.toggle('is-insecure', url.startsWith('http:'))
    // L'infobulle donne l'adresse complète, puis l'action du clic.
    const action = commandTitle('palette.openAddress')
    addressButton.title = url === '' ? action : `${url}\n${action}`

    isLoading = tab?.isLoading ?? false
    backButton.disabled = !tab?.canGoBack
    forwardButton.disabled = !tab?.canGoForward
    reloadButton.disabled = url === ''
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
  addressButton.addEventListener('click', () => {
    commands.run('palette.openAddress')
  })

  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
