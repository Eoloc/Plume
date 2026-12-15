// Menu des extensions : point d'entrée de extensions.html, affiché par le main
// dans sa propre vue, au-dessus des pages, quand on clique sur le bouton
// Extensions de la barre (commande « Menu des extensions »). Il liste les
// extensions du profil qui ont un bouton : un clic ouvre leur popup,
// l'épingle garde leur icône dans la barre. Comme le panneau du bloqueur, il
// ne modifie rien lui-même : chaque bouton lance une commande du registre.
// Clavier : ↑ ↓ pour passer d'une extension à l'autre, Entrée pour l'ouvrir,
// Échap pour fermer.

import { isCommandId } from '../shared/commands'
import { MAX_PINNED_EXTENSIONS, type ExtensionsState } from '../shared/extensions'
import type { PanelRequest } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import type { Settings } from '../shared/settings'
import { commandTitle } from './commands'
import { actionExtensions, renderExtensionIcon } from './extension-buttons'
import { cancelExit, playExit, setOrigin } from './panel-exit'

function setupExtensionsMenu(): void {
  const { commands, settings, extensions, panel: menuPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#extensions')
  const panel = document.querySelector<HTMLElement>('.extensions__panel')
  const profileName = document.querySelector<HTMLElement>('[data-profile]')
  const list = document.querySelector<HTMLElement>('[data-list]')
  const empty = document.querySelector<HTMLElement>('[data-empty]')
  if (!root || !panel || !profileName || !list || !empty) {
    throw new Error('Éléments du menu des extensions introuvables')
  }
  for (const control of panel.querySelectorAll<HTMLElement>('[data-command]')) {
    const id = control.dataset['command']
    if (isCommandId(id)) control.title = commandTitle(id)
  }

  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0
  let settingsState: Settings | null = null
  let extensionsState: ExtensionsState | null = null

  const render = (): void => {
    const state = extensionsState
    profileName.textContent =
      state?.profile === null || state?.profile === undefined ? '' : `Profil « ${state.profile} »`
    const shown = actionExtensions(state)
    const pinnedCount = shown.filter(({ pinned }) => pinned).length
    const focusedId = document.activeElement?.closest<HTMLElement>('[data-id]')?.dataset['id']

    list.replaceChildren(
      ...shown.map((extension) => {
        const row = document.createElement('li')
        row.className = 'extensions__row'
        row.dataset['id'] = extension.id

        const open = document.createElement('button')
        open.type = 'button'
        open.className = 'extensions__open'
        open.dataset['action'] = 'open'
        const icon = document.createElement('span')
        icon.className = 'extension-icon'
        renderExtensionIcon(icon, extension, true)
        const name = document.createElement('span')
        name.className = 'extensions__name'
        name.textContent = extension.action?.title ?? extension.name
        open.append(icon, name)
        open.title = extension.name

        const pin = document.createElement('button')
        pin.type = 'button'
        pin.className = 'extensions__pin'
        pin.dataset['action'] = 'pin'
        pin.setAttribute('aria-pressed', String(extension.pinned))
        // Au plus MAX_PINNED_EXTENSIONS icônes dans la barre : elle reste épurée.
        pin.disabled = !extension.pinned && pinnedCount >= MAX_PINNED_EXTENSIONS
        const pinLabel = extension.pinned ? 'Retirer de la barre' : 'Épingler dans la barre'
        pin.title = pinLabel
        pin.setAttribute('aria-label', `${pinLabel} : ${extension.name}`)

        row.append(open, pin)
        return row
      })
    )
    // Le clavier reste sur la même extension quand la liste est redessinée.
    if (focusedId !== undefined) {
      list.querySelector<HTMLElement>(`[data-id="${focusedId}"] .extensions__open`)?.focus()
    }

    empty.hidden = shown.length > 0
    empty.textContent =
      state?.available === false
        ? 'Les extensions ne fonctionnent pas en navigation privée.'
        : (state?.extensions.length ?? 0) > 0
          ? 'Tes extensions actives n’ont pas de bouton dans ce profil.'
          : 'Pas encore d’extension dans ce profil : ajoute-en depuis le Chrome Web Store.'
  }

  // Comme le panneau du bloqueur : accroché au coin de la page le plus
  // proche de l'adresse.
  const place = (page: Bounds): void => {
    const position = settingsState?.tabPosition ?? 'left'
    panel.classList.toggle('is-right', position === 'right')
    panel.classList.toggle('is-bottom', position === 'bottom')
    panel.style.setProperty('--anchor-left', `${String(page.x)}px`)
    panel.style.setProperty('--anchor-top', `${String(page.y)}px`)
    panel.style.setProperty(
      '--anchor-right',
      `${String(window.innerWidth - page.x - page.width)}px`
    )
    panel.style.setProperty(
      '--anchor-bottom',
      `${String(window.innerHeight - page.y - page.height)}px`
    )
  }

  const open = (request: Extract<PanelRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    place(request.page)
    render()
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    setOrigin(panel, request.origin)
    // Le clavier va à la première extension.
    ;(list.querySelector<HTMLElement>('.extensions__open') ?? panel).focus()
  }

  // Comme le panneau du bloqueur : le menu repart vers son coin en
  // s'envolant, puis le main le masque (panel-exit.ts).
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    root.classList.remove('is-open')
    const closingId = openId
    playExit(
      root,
      () => !isOpen,
      () => {
        menuPanel.close(closingId)
      }
    )
  }

  panel.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const command = event.target.closest<HTMLElement>('[data-command]')?.dataset['command']
    if (isCommandId(command)) {
      commands.run(command)
      return
    }
    const control = event.target.closest<HTMLElement>('[data-action]')
    const id = control?.closest<HTMLElement>('[data-id]')?.dataset['id']
    const extension = extensionsState?.extensions.find((other) => other.id === id)
    if (!control || !extension) return
    // La popup s'ouvre à la place du menu, que le main ferme.
    if (control.dataset['action'] === 'open') commands.run('extensions.activate', extension.id)
    else commands.run('extensions.setPinned', { id: extension.id, pinned: !extension.pinned })
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = [...list.querySelectorAll<HTMLElement>('.extensions__open')]
    if (rows.length === 0) return
    event.preventDefault()
    const current = rows.findIndex((row) => row === document.activeElement)
    const offset = event.key === 'ArrowDown' ? 1 : -1
    rows[(current + offset + rows.length) % rows.length]?.focus()
  })

  // Un clic à côté du menu le ferme.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !panel.contains(event.target)) close()
  })

  menuPanel.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })

  const onSettingsChange = (state: Settings): void => {
    settingsState = state
  }
  settings.onStateChange(onSettingsChange)
  void settings.getState().then(onSettingsChange)

  const onExtensionsChange = (state: ExtensionsState): void => {
    extensionsState = state
    if (isOpen) render()
  }
  extensions.onStateChange(onExtensionsChange)
  void extensions.getState().then(onExtensionsChange)
}

setupExtensionsMenu()
