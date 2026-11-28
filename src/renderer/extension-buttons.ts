// Boutons des extensions dans la barre, au bout de l'adresse, comme les
// icônes d'extension à droite de la barre d'adresse de Chrome, mais
// regroupées : un seul bouton « Extensions » ouvre leur menu (extensions.html),
// où l'on en épingle quelques-unes. Les épinglées s'affichent à côté, avec
// leur badge. Rien n'apparaît tant qu'aucune extension activée du profil n'a
// de bouton. Un clic sur une icône ouvre la popup de l'extension, au coin de
// la page (comme son menu).

import {
  MAX_PINNED_EXTENSIONS,
  type ExtensionInfo,
  type ExtensionsState
} from '../shared/extensions'
import { labelButton } from './commands'

// Au-delà, le badge est coupé : il doit tenir sous l'icône.
const MAX_BADGE_LENGTH = 4

// Icône d'une extension (ou sa première lettre, si elle n'en a pas) et son badge.
export function renderExtensionIcon(
  element: HTMLElement,
  extension: ExtensionInfo,
  showBadge: boolean
): void {
  const icon = extension.action?.icon ?? extension.icon
  const image = element.querySelector('img') ?? document.createElement('img')
  image.alt = ''
  image.draggable = false
  if (icon) {
    if (image.getAttribute('src') !== icon) image.src = icon
    if (!image.isConnected) element.prepend(image)
    element.querySelector('.extension-icon__letter')?.remove()
  } else {
    image.remove()
    const letter =
      element.querySelector<HTMLElement>('.extension-icon__letter') ??
      element.appendChild(document.createElement('span'))
    letter.className = 'extension-icon__letter'
    letter.textContent = extension.name.charAt(0).toUpperCase()
  }

  const text = showBadge ? (extension.action?.badgeText ?? '').slice(0, MAX_BADGE_LENGTH) : ''
  let badge = element.querySelector<HTMLElement>('.extension-icon__badge')
  if (text === '') {
    badge?.remove()
    return
  }
  badge ??= element.appendChild(document.createElement('span'))
  badge.className = 'extension-icon__badge'
  badge.textContent = text
  const color = extension.action?.badgeColor ?? null
  if (color) badge.style.setProperty('--badge-color', color)
  else badge.style.removeProperty('--badge-color')
}

// Extensions qui ont un bouton, activées : celles du menu.
export function actionExtensions(state: ExtensionsState | null): ExtensionInfo[] {
  return (state?.extensions ?? []).filter(({ enabled, action }) => enabled && action !== null)
}

export function setupExtensionButtons(bar: HTMLElement): void {
  const { commands, extensions } = window.plume

  const group = bar.querySelector<HTMLElement>('.address__extensions')
  const pinnedList = bar.querySelector<HTMLElement>('.address__pinned-extensions')
  const menuButton = bar.querySelector<HTMLButtonElement>('.address__extensions-menu')
  if (!group || !pinnedList || !menuButton) throw new Error('Boutons des extensions introuvables')
  labelButton(menuButton, 'extensions.menu')

  // Un bouton par extension épinglée, gardé d'un état à l'autre : son icône
  // ne se recharge pas à chaque changement de badge.
  const buttons = new Map<string, HTMLButtonElement>()

  const render = (state: ExtensionsState): void => {
    const shown = actionExtensions(state)
    group.hidden = shown.length === 0
    const pinned = shown.filter(({ pinned }) => pinned).slice(0, MAX_PINNED_EXTENSIONS)
    for (const [id, button] of buttons) {
      if (!pinned.some((extension) => extension.id === id)) {
        button.remove()
        buttons.delete(id)
      }
    }
    pinned.forEach((extension, index) => {
      let button = buttons.get(extension.id)
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        button.className = 'address__extension extension-icon'
        button.dataset['extension'] = extension.id
        buttons.set(extension.id, button)
      }
      if (pinnedList.children[index] !== button)
        pinnedList.insertBefore(button, pinnedList.children[index] ?? null)
      renderExtensionIcon(button, extension, true)
      const title = extension.action?.title ?? extension.name
      button.setAttribute('aria-label', title)
      button.title = title
    })
  }

  pinnedList.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const id = event.target.closest<HTMLElement>('[data-extension]')?.dataset['extension']
    if (id) commands.run('extensions.activate', id)
  })
  menuButton.addEventListener('click', () => {
    commands.run('extensions.menu')
  })

  extensions.onStateChange(render)
  void extensions.getState().then(render)
}
