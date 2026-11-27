// Navigation : boutons précédent / suivant / recharger et adresse de la page.
// Chaque action est une commande du registre, exécutée par le main sur la page
// de l'onglet actif ; l'état des onglets revient pour mettre l'interface à jour.
// L'adresse n'est pas un champ de saisie : elle n'affiche que le domaine de la
// page, et un clic ouvre la palette (comme Ctrl+L), qui sert de barre d'adresse.
// Une page zoomée affiche son zoom au bout de l'adresse ; un clic la remet à 100 %.
// Une page qui utilise la caméra ou le micro le signale au même endroit ; un
// clic ouvre ses autorisations. Une clé discrète signale un site dont des
// mots de passe sont enregistrés ; un clic propose ses comptes dans la palette.

import { formatDomain } from '../shared/address'
import type { TabState, TabsState } from '../shared/ipc'
import { passwordsForUrl, type PasswordsState } from '../shared/passwords'
import { DEFAULT_ZOOM, formatZoom } from '../shared/zoom'
import { commandTitle, labelButton } from './commands'

const EMPTY_ADDRESS = 'Rechercher ou saisir une adresse'

// « Caméra et micro utilisés par ce site », ou null si la page n'utilise ni l'un ni l'autre.
export function mediaUsage(tab: TabState | undefined): string | null {
  if (tab?.usesCamera && tab.usesMicrophone) return 'Caméra et micro utilisés par ce site'
  if (tab?.usesCamera) return 'Caméra utilisée par ce site'
  if (tab?.usesMicrophone) return 'Micro utilisé par ce site'
  return null
}

export function setupNavigation(container: HTMLElement): void {
  const { commands, tabs, passwords } = window.plume

  const address = container.querySelector<HTMLElement>('.address')
  const addressButton = container.querySelector<HTMLButtonElement>('.address__open')
  const addressText = container.querySelector<HTMLElement>('.address__text')
  const zoomButton = container.querySelector<HTMLButtonElement>('.address__zoom')
  const mediaButton = container.querySelector<HTMLButtonElement>('.address__media')
  const passwordsButton = container.querySelector<HTMLButtonElement>('.address__passwords')
  const backButton = container.querySelector<HTMLButtonElement>('[data-navigation="back"]')
  const forwardButton = container.querySelector<HTMLButtonElement>('[data-navigation="forward"]')
  const reloadButton = container.querySelector<HTMLButtonElement>('[data-navigation="reload"]')
  if (
    !address ||
    !addressButton ||
    !addressText ||
    !zoomButton ||
    !mediaButton ||
    !passwordsButton ||
    !backButton ||
    !forwardButton ||
    !reloadButton
  ) {
    throw new Error('Éléments de navigation introuvables')
  }
  labelButton(backButton, 'navigation.back')
  labelButton(forwardButton, 'navigation.forward')
  labelButton(reloadButton, 'navigation.reload')
  labelButton(zoomButton, 'zoom.reset')
  labelButton(passwordsButton, 'passwords.site')

  let isLoading = false
  let tabsState: TabsState | null = null
  let passwordsState: PasswordsState | null = null

  // La clé n'apparaît que si des comptes sont enregistrés pour le site affiché.
  const renderPasswords = (): void => {
    const tab = tabsState?.tabs.find(({ id }) => id === tabsState?.activeTabId)
    passwordsButton.hidden = passwordsForUrl(passwordsState, tab?.url ?? '').length === 0
  }

  const render = (state: TabsState): void => {
    tabsState = state
    renderPasswords()
    const tab = state.tabs.find(({ id }) => id === state.activeTabId)
    const url = tab?.url ?? ''

    addressText.textContent = url === '' ? EMPTY_ADDRESS : formatDomain(url)
    address.classList.toggle('is-empty', url === '')
    // Page non chiffrée : un cadenas ouvert le signale à côté du domaine.
    address.classList.toggle('is-insecure', url.startsWith('http:'))
    // L'infobulle donne l'adresse complète, puis l'action du clic.
    const action = commandTitle('palette.openAddress')
    addressButton.title = url === '' ? action : `${url}\n${action}`

    // Le zoom n'apparaît que s'il n'est pas à 100 % ; l'infobulle donne
    // l'action du clic.
    const zoom = tab?.zoom ?? DEFAULT_ZOOM
    zoomButton.hidden = zoom === DEFAULT_ZOOM
    zoomButton.textContent = formatZoom(zoom)
    zoomButton.title = `Zoom : ${formatZoom(zoom)}\n${commandTitle('zoom.reset')}`

    // L'icône de la caméra si elle est utilisée, sinon celle du micro.
    const usage = mediaUsage(tab)
    mediaButton.hidden = usage === null
    mediaButton.classList.toggle('is-camera', tab?.usesCamera ?? false)
    mediaButton.setAttribute('aria-label', usage ?? '')
    mediaButton.title = usage ? `${usage}\n${commandTitle('permissions.site')}` : ''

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
  mediaButton.addEventListener('click', () => {
    commands.run('permissions.site')
  })
  passwordsButton.addEventListener('click', () => {
    commands.run('passwords.site')
  })
  zoomButton.addEventListener('click', () => {
    commands.run('zoom.reset')
  })

  tabs.onStateChange(render)
  void tabs.getState().then(render)

  const onPasswordsChange = (state: PasswordsState): void => {
    passwordsState = state
    renderPasswords()
  }
  passwords.onStateChange(onPasswordsChange)
  void passwords.getState().then(onPasswordsChange)
}
