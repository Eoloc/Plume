// Section « Extensions » de la page des paramètres (settings.ts) : les
// extensions du profil de l'espace affiché, une carte chacune, avec de quoi
// l'activer ou la désactiver, ouvrir ses options, voir ses autorisations et
// la supprimer. Les boutons « Chrome Web Store » et « Installer… » lancent
// leur commande comme les autres boutons de la page. Toute modification
// passe par les commandes du registre.

import { isExtensionId, type ExtensionInfo, type ExtensionsState } from '../shared/extensions'
import { renderExtensionIcon } from './extension-buttons'

// « 2 extensions dans le profil « Travail » ».
function summaryLabel(state: ExtensionsState): string {
  if (!state.available) return 'Les extensions ne fonctionnent pas en navigation privée.'
  const count = state.extensions.length
  const where = state.profile === null ? 'le profil commun' : `le profil « ${state.profile} »`
  if (count === 0) return `Aucune extension dans ${where}.`
  return `${String(count)} extension${count > 1 ? 's' : ''} dans ${where}.`
}

function renderExtension(extension: ExtensionInfo): HTMLElement {
  const card = document.createElement('div')
  card.className = 'extension-card'
  card.classList.toggle('is-disabled', !extension.enabled)
  card.setAttribute('role', 'listitem')
  card.dataset['extensionId'] = extension.id

  const header = document.createElement('div')
  header.className = 'extension-card__header'
  const icon = document.createElement('span')
  icon.className = 'extension-icon extension-card__icon'
  renderExtensionIcon(icon, extension, false)
  const text = document.createElement('div')
  text.className = 'setting__text'
  const name = document.createElement('span')
  name.className = 'setting__label'
  // Le nom et la description viennent de l'extension : jamais interprétés comme du HTML.
  name.textContent = extension.name
  const hint = document.createElement('span')
  hint.className = 'setting__hint'
  hint.textContent = [`Version ${extension.version}`, extension.description]
    .filter((part) => part !== '')
    .join(' · ')
  text.append(name, hint)
  if (extension.blocksContent && extension.enabled) {
    const blocker = document.createElement('span')
    blocker.className = 'setting__hint'
    blocker.textContent = 'Remplace le bloqueur de publicités intégré dans ce profil.'
    text.append(blocker)
  }
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'switch'
  toggle.setAttribute('role', 'switch')
  toggle.setAttribute('aria-checked', String(extension.enabled))
  toggle.setAttribute('aria-label', `Activer ${extension.name}`)
  toggle.title = extension.enabled ? 'Désactiver' : 'Activer'
  toggle.dataset['extensionAction'] = 'toggle'
  header.append(icon, text, toggle)

  // Autorisations, repliées : ce que l'extension peut faire, en clair.
  const permissions = document.createElement('details')
  permissions.className = 'extension-card__permissions'
  const summary = document.createElement('summary')
  summary.className = 'extension-card__summary'
  summary.textContent =
    extension.permissions.length === 0
      ? 'Aucune autorisation particulière'
      : `Autorisations (${String(extension.permissions.length)})`
  permissions.append(summary)
  if (extension.permissions.length > 0) {
    const list = document.createElement('ul')
    list.className = 'extension-card__permission-list'
    for (const permission of extension.permissions) {
      const item = document.createElement('li')
      item.textContent = permission
      list.append(item)
    }
    permissions.append(list)
  } else {
    permissions.classList.add('is-empty')
  }

  const actions = document.createElement('div')
  actions.className = 'setting__actions'
  if (extension.hasOptions) {
    const options = document.createElement('button')
    options.type = 'button'
    options.className = 'button button--small'
    options.textContent = 'Options'
    options.disabled = !extension.enabled
    options.title = extension.enabled
      ? "Ouvre les options de l'extension dans un nouvel onglet"
      : "Activez l'extension pour ouvrir ses options"
    options.dataset['extensionAction'] = 'options'
    actions.append(options)
  }
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'button button--small button--danger'
  remove.textContent = 'Supprimer'
  remove.title = 'Retire l’extension de ce profil, après confirmation'
  remove.dataset['extensionAction'] = 'remove'
  actions.append(remove)

  card.append(header, permissions, actions)
  return card
}

export interface ExtensionSettings {
  // La page s'ouvre ; showSection : sur la section « Extensions ».
  open: (showSection: boolean) => void
}

export function setupExtensionSettings(panel: HTMLElement): ExtensionSettings {
  const { commands, extensions } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-extensions-section]')
  const summary = panel.querySelector<HTMLElement>('[data-extensions-summary]')
  const list = panel.querySelector<HTMLElement>('[data-extensions-list]')
  // Dans la section « Confidentialité » : l'extension qui remplace le bloqueur intégré.
  const adblockNotice = panel.querySelector<HTMLElement>('[data-adblock-replaced]')
  if (!section || !summary || !list || !adblockNotice) {
    throw new Error('Éléments des extensions introuvables')
  }

  let state: ExtensionsState | null = null

  const render = (next: ExtensionsState): void => {
    state = next
    summary.textContent = summaryLabel(next)
    adblockNotice.hidden = next.adblockReplacedBy === null
    adblockNotice.textContent =
      next.adblockReplacedBy === null
        ? ''
        : `L'extension « ${next.adblockReplacedBy} » bloque les publicités dans ce profil : le bloqueur intégré s'y retire tant qu'elle est active.`
    for (const button of section.querySelectorAll<HTMLButtonElement>('[data-command]')) {
      button.disabled = !next.available
    }
    // Le clavier reste sur le même contrôle, malgré la liste recréée.
    const active = document.activeElement
    const focused =
      active instanceof HTMLElement && list.contains(active)
        ? {
            id: active.closest<HTMLElement>('[data-extension-id]')?.dataset['extensionId'],
            action: active.dataset['extensionAction']
          }
        : null
    list.replaceChildren(...next.extensions.map(renderExtension))
    if (focused?.id !== undefined && focused.action !== undefined) {
      const restored = list.querySelector<HTMLElement>(
        `[data-extension-id="${focused.id}"] [data-extension-action="${focused.action}"]`
      )
      ;(restored ?? panel).focus()
    }
  }

  list.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const control = event.target.closest<HTMLElement>('[data-extension-action]')
    const id = control?.closest<HTMLElement>('[data-extension-id]')?.dataset['extensionId']
    const extension = state?.extensions.find((other) => other.id === id)
    if (!control || !extension || !isExtensionId(id)) return
    switch (control.dataset['extensionAction']) {
      case 'toggle':
        commands.run('extensions.setEnabled', { id, enabled: !extension.enabled })
        break
      case 'options':
        commands.run('extensions.options', id)
        break
      case 'remove':
        commands.run('extensions.remove', id)
        break
    }
  })

  extensions.onStateChange(render)
  void extensions.getState().then(render)

  return {
    open: (showSection) => {
      if (!showSection) return
      section.scrollIntoView({ block: 'start' })
      section.focus({ preventScroll: true })
    }
  }
}
