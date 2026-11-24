// Page des paramètres : point d'entrée de settings.html, affichée par le main
// dans sa propre vue, au-dessus des pages (Ctrl+,). Elle ne modifie rien
// elle-même : chaque bouton lance une commande du registre, et la page suit
// les réglages que le main lui renvoie.
// Clavier : Tab pour passer d'un réglage à l'autre, ← → pour choisir, Échap pour fermer.

import { COMMANDS, isCommandId, type CommandChoice, type CommandId } from '../shared/commands'
import type { PanelRequest } from '../shared/ipc'
import type { TabPosition } from '../shared/layout'
import { SEARCH_ENGINES, type Settings, type ThemeSetting } from '../shared/settings'
import { commandTitle } from './commands'

// Listes de choix affichées dans la page, et le réglage dont chacune dépend.
type SettingsMenu = 'theme' | 'tabPosition' | 'searchEngine'

const MENU_SETTINGS = {
  theme: 'theme',
  tabPosition: 'tabPosition',
  searchEngine: 'searchEngine'
} as const satisfies Record<SettingsMenu, keyof Settings>

function isSettingsMenu(value: unknown): value is SettingsMenu {
  return typeof value === 'string' && Object.hasOwn(MENU_SETTINGS, value)
}

type SettingsChoice = Extract<CommandChoice, { menu: SettingsMenu }>

function isSettingsChoice(choice: CommandChoice): choice is SettingsChoice {
  return isSettingsMenu(choice.menu)
}

// Réglages affichés par un interrupteur.
type SwitchSetting = 'restoreSession' | 'recordHistory' | 'askDownloadLocation'

function isSwitchSetting(value: unknown): value is SwitchSetting {
  return value === 'restoreSession' || value === 'recordHistory' || value === 'askDownloadLocation'
}

// Dossier de téléchargement affiché quand aucun n'a été choisi.
const DEFAULT_DOWNLOAD_FOLDER_LABEL = 'Téléchargements (dossier de Windows)'

// Libellés courts des boutons ; le libellé complet de la commande (« Thème
// clair »…) reste dans l'infobulle.
const THEME_LABELS: Readonly<Record<ThemeSetting, string>> = {
  light: 'Clair',
  dark: 'Sombre',
  system: 'Système'
}

const TAB_POSITION_LABELS: Readonly<Record<TabPosition, string>> = {
  left: 'Gauche',
  right: 'Droite',
  top: 'Haut',
  bottom: 'Bas'
}

function choiceLabel(choice: SettingsChoice): string {
  switch (choice.menu) {
    case 'theme':
      return THEME_LABELS[choice.value]
    case 'tabPosition':
      return TAB_POSITION_LABELS[choice.value]
    case 'searchEngine':
      return SEARCH_ENGINES[choice.value].name
  }
}

// Remplit une liste de choix avec les commandes du registre qui en font partie.
function renderMenu(group: HTMLElement, menu: SettingsMenu): void {
  const buttons = (Object.keys(COMMANDS) as CommandId[]).flatMap((id) => {
    const { choice } = COMMANDS[id]
    if (!choice || !isSettingsChoice(choice) || choice.menu !== menu) return []
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'segmented__option'
    button.setAttribute('role', 'radio')
    button.dataset['command'] = id
    button.dataset['value'] = choice.value
    button.textContent = choiceLabel(choice)
    // Infobulle : le libellé complet de la commande.
    button.title = commandTitle(id)
    return [button]
  })
  group.replaceChildren(...buttons)
}

function setupSettings(): void {
  const { commands, settings, panel: settingsPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#settings')
  const panel = document.querySelector<HTMLElement>('.settings__panel')
  const groups = [...document.querySelectorAll<HTMLElement>('.segmented[data-menu]')]
  const switches = [...document.querySelectorAll<HTMLElement>('.switch[data-setting]')]
  const downloadFolder = document.querySelector<HTMLElement>(
    '[data-folder-setting="downloadFolder"]'
  )
  if (!root || !panel || !downloadFolder) throw new Error('Éléments des paramètres introuvables')

  for (const group of groups) {
    const menu = group.dataset['menu']
    if (isSettingsMenu(menu)) renderMenu(group, menu)
  }
  // Infobulle des interrupteurs et des boutons : le libellé de leur commande.
  for (const control of document.querySelectorAll<HTMLElement>('.switch, .button')) {
    const id = control.dataset['command']
    if (isCommandId(id)) control.title = commandTitle(id)
  }

  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0

  // Le choix en vigueur de chaque liste est coché. Seul lui reçoit le focus
  // avec Tab : les flèches passent ensuite d'un choix à l'autre.
  const render = (state: Settings): void => {
    for (const group of groups) {
      const menu = group.dataset['menu']
      if (!isSettingsMenu(menu)) continue
      const current = state[MENU_SETTINGS[menu]]
      for (const option of group.querySelectorAll<HTMLElement>('.segmented__option')) {
        const isChecked = option.dataset['value'] === current
        option.setAttribute('aria-checked', String(isChecked))
        option.tabIndex = isChecked ? 0 : -1
      }
    }
    for (const toggle of switches) {
      const setting = toggle.dataset['setting']
      if (isSwitchSetting(setting)) toggle.setAttribute('aria-checked', String(state[setting]))
    }
    // Un long chemin est coupé : il reste entier dans l'infobulle.
    const folder = state.downloadFolder || DEFAULT_DOWNLOAD_FOLDER_LABEL
    downloadFolder.textContent = folder
    downloadFolder.title = folder
  }

  const open = (request: Extract<PanelRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    // L'animation d'ouverture repart du début, même si la page était déjà ouverte.
    // (Lire la taille force le navigateur à prendre en compte le retrait de la classe.)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    // Le panneau prend le clavier : Tab mène ensuite au premier réglage.
    panel.focus()
  }

  // Comme la palette : la page s'efface tout de suite, et le main n'est
  // prévenu (et ne la masque) qu'après deux images, pour que la vue masquée
  // ne garde pas d'image du panneau.
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    root.classList.remove('is-open')
    const closingId = openId
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        // Rouverte entre-temps : on ne la ferme pas.
        if (!isOpen) settingsPanel.close(closingId)
      })
    })
  }

  // Un clic sur un choix ou sur l'interrupteur lance sa commande.
  panel.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const id = event.target.closest<HTMLElement>('[data-command]')?.dataset['command']
    if (isCommandId(id)) commands.run(id)
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    // ← → (ou ↑ ↓) dans une liste : choix précédent ou suivant, aussitôt appliqué.
    const offsets: Readonly<Record<string, number>> = {
      ArrowLeft: -1,
      ArrowUp: -1,
      ArrowRight: 1,
      ArrowDown: 1
    }
    const offset = offsets[event.key]
    const option = document.activeElement
    if (offset === undefined || !(option instanceof HTMLElement)) return
    const group = option.closest<HTMLElement>('.segmented')
    if (!group) return
    event.preventDefault()
    const options = [...group.querySelectorAll<HTMLElement>('.segmented__option')]
    const count = options.length
    const next = options[(options.indexOf(option) + offset + count) % count]
    next?.focus()
    next?.click()
  })

  // Un clic à côté du panneau ferme la page.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !panel.contains(event.target)) close()
  })

  settingsPanel.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })

  settings.onStateChange(render)
  void settings.getState().then(render)
}

setupSettings()
