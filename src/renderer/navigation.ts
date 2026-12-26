// Navigation : boutons précédent / suivant / recharger et adresse de la page.
// Chaque action est une commande du registre, exécutée par le main sur la page
// de l'onglet actif ; l'état des onglets revient pour mettre l'interface à jour.
// L'adresse n'est pas un champ de saisie : elle n'affiche que le domaine de la
// page, et un clic ouvre la palette (comme Ctrl+L), qui sert de barre d'adresse.
// Une page zoomée affiche son zoom au bout de l'adresse (loupe et pourcentage) ;
// un clic la remet à 100 %. La bulle du zoom (zoom-bubble.ts) apparaît, elle, au
// moment du changement.
// Une page qui utilise la caméra ou le micro le signale au même endroit ; un
// clic ouvre ses autorisations. Une clé discrète signale un site dont des
// mots de passe sont enregistrés ; un clic propose ses comptes dans la palette.
// Un bouclier donne le nombre d'éléments bloqués sur la page par le bloqueur
// de publicités (barré si le bloqueur est désactivé pour ce site) ; un clic
// ouvre son panneau.
// Plume Mail affiché (PLU-82) : l'adresse montre « Plume Mail », Précédent et
// Suivant sont désactivés, Actualiser lance « Plume Mail : actualiser ».
// Un clic droit sur Actualiser propose de recharger sans le cache (PLU-115).

import type { AppId } from '../shared/apps'
import { blockedTotal } from '../shared/adblock'
import { formatDomain } from '../shared/address'
import { COMMANDS } from '../shared/commands'
import type { TabState, TabsState } from '../shared/ipc'
import { passwordsForUrl, type PasswordsState } from '../shared/passwords'
import { DEFAULT_ZOOM, formatZoom, zoomLabel } from '../shared/zoom'
import { commandTitle, labelButton } from './commands'

const EMPTY_ADDRESS = 'Rechercher ou saisir une adresse'
// Une application ouverte écrit son nom à la place de l'adresse.
const APP_ADDRESSES: Readonly<Record<AppId, string>> = {
  mail: 'Plume Mail',
  notes: 'Notes',
  tasks: 'Tâches'
}
// Au-delà, le compteur du bloqueur affiche « 99+ » (le nombre exact reste dans l'infobulle).
const MAX_SHOWN_BLOCKED = 99

// « 12 éléments bloqués sur cette page ».
function blockedLabel(total: number): string {
  return total === 1
    ? '1 élément bloqué sur cette page'
    : `${String(total)} éléments bloqués sur cette page`
}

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
  const zoomValue = container.querySelector<HTMLElement>('.address__zoom-value')
  const mediaButton = container.querySelector<HTMLButtonElement>('.address__media')
  const passwordsButton = container.querySelector<HTMLButtonElement>('.address__passwords')
  const adblockButton = container.querySelector<HTMLButtonElement>('.address__adblock')
  const adblockCount = container.querySelector<HTMLElement>('.address__adblock-count')
  const backButton = container.querySelector<HTMLButtonElement>('[data-navigation="back"]')
  const forwardButton = container.querySelector<HTMLButtonElement>('[data-navigation="forward"]')
  const reloadButton = container.querySelector<HTMLButtonElement>('[data-navigation="reload"]')
  if (
    !address ||
    !addressButton ||
    !addressText ||
    !zoomButton ||
    !zoomValue ||
    !mediaButton ||
    !passwordsButton ||
    !adblockButton ||
    !adblockCount ||
    !backButton ||
    !forwardButton ||
    !reloadButton
  ) {
    throw new Error('Éléments de navigation introuvables')
  }
  labelButton(backButton, 'navigation.back')
  labelButton(forwardButton, 'navigation.forward')
  labelButton(reloadButton, 'navigation.reload')
  labelButton(passwordsButton, 'passwords.site')

  let isLoading = false
  let isMail = false
  let tabsState: TabsState | null = null
  let passwordsState: PasswordsState | null = null

  // Commande du bouton Actualiser : arrêter pendant un chargement, et
  // actualiser Plume Mail quand il est affiché.
  const reloadCommand = (): 'mail.refresh' | 'navigation.stop' | 'navigation.reload' =>
    isMail ? 'mail.refresh' : isLoading ? 'navigation.stop' : 'navigation.reload'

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
    isMail = state.shownApp === 'mail'

    const appName = state.shownApp && APP_ADDRESSES[state.shownApp]
    addressText.textContent = appName ?? (url === '' ? EMPTY_ADDRESS : formatDomain(url))
    address.classList.toggle('is-empty', url === '' && appName === null)
    // Page non chiffrée : un cadenas ouvert le signale à côté du domaine.
    address.classList.toggle('is-insecure', url.startsWith('http:'))
    // L'infobulle donne l'adresse complète, puis l'action du clic.
    const action = commandTitle('palette.openAddress')
    addressButton.title = url === '' ? action : `${url}\n${action}`

    // Le zoom n'apparaît que s'il n'est pas à 100 % ; l'infobulle donne
    // l'action du clic.
    const zoom = tab?.zoom ?? DEFAULT_ZOOM
    zoomButton.hidden = zoom === DEFAULT_ZOOM
    address.classList.toggle('is-zoomed', !zoomButton.hidden)
    // Loupe avec + pour une page agrandie, avec − pour une page réduite.
    zoomButton.classList.toggle('is-out', zoom < DEFAULT_ZOOM)
    zoomValue.textContent = formatZoom(zoom)
    zoomButton.setAttribute('aria-label', `${zoomLabel(zoom)}. ${COMMANDS['zoom.reset'].label}`)
    zoomButton.title = `${zoomLabel(zoom)}\n${commandTitle('zoom.reset')}`

    // Le bouclier n'apparaît que si le bloqueur a bloqué quelque chose sur la
    // page, ou s'il est désactivé pour ce site (barré, sans nombre).
    const blocked = tab ? blockedTotal(tab.blocked) : 0
    const isPaused = tab?.adblockPaused ?? false
    adblockButton.hidden = !isPaused && blocked === 0
    adblockButton.classList.toggle('is-paused', isPaused)
    adblockCount.textContent = isPaused
      ? ''
      : blocked > MAX_SHOWN_BLOCKED
        ? `${String(MAX_SHOWN_BLOCKED)}+`
        : String(blocked)
    const adblockState = isPaused ? 'Bloqueur désactivé sur ce site' : blockedLabel(blocked)
    adblockButton.setAttribute('aria-label', adblockState)
    adblockButton.title = `${adblockState}\n${commandTitle('adblock.site')}`

    // L'icône de la caméra si elle est utilisée, sinon celle du micro.
    const usage = mediaUsage(tab)
    mediaButton.hidden = usage === null
    mediaButton.classList.toggle('is-camera', tab?.usesCamera ?? false)
    mediaButton.setAttribute('aria-label', usage ?? '')
    mediaButton.title = usage ? `${usage}\n${commandTitle('permissions.site')}` : ''

    isLoading = tab?.isLoading ?? false
    backButton.disabled = !tab?.canGoBack
    forwardButton.disabled = !tab?.canGoForward
    reloadButton.disabled = url === '' && !isMail
    // Pendant le chargement, recharger devient arrêter (le CSS change l'icône).
    reloadButton.classList.toggle('is-loading', isLoading)
    labelButton(reloadButton, reloadCommand())
  }

  backButton.addEventListener('click', () => {
    commands.run('navigation.back')
  })
  forwardButton.addEventListener('click', () => {
    commands.run('navigation.forward')
  })
  reloadButton.addEventListener('click', () => {
    commands.run(reloadCommand())
  })
  // Menu natif, affiché par le main.
  reloadButton.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    commands.run('navigation.reloadMenu')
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
  adblockButton.addEventListener('click', () => {
    commands.run('adblock.site')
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
