// Page des paramètres : point d'entrée de settings.html, affichée par le main
// dans sa propre vue, au-dessus des pages (Ctrl+,). Elle ne modifie rien
// elle-même : chaque bouton lance une commande du registre, et la page suit
// les réglages que le main lui renvoie.
// Clavier : Tab pour passer d'un réglage à l'autre, ← → pour choisir, Échap pour fermer.
// La section « Général » (settings-general.ts) dit si Plume est le navigateur
// par défaut ; « Définir Plume comme navigateur par défaut » l'ouvre sur elle
// quand il n'y a rien à faire.
// La section « Profils » (settings-profiles.ts) liste les profils et gère
// celui qui est affiché ; « Paramètres des profils » ouvre la page sur elle.
// La section « Autorisations » liste les choix mémorisés de chaque site ;
// ouverte par « Autorisations de ce site », la page montre en tête le site de
// la page affichée, avec toutes ses autorisations. La section « Mots de
// passe » (settings-passwords.ts) gère les comptes enregistrés ; la commande
// « Mots de passe » ouvre la page sur elle. La section « Confidentialité »
// (settings-adblock.ts) règle le bloqueur de publicités ; « Réglages du
// bloqueur de publicités » ouvre la page sur elle. La section « Extensions »
// (settings-extensions.ts) gère les extensions du profil ; la commande
// « Extensions » ouvre la page sur elle. La section « À propos »
// (settings-about.ts) donne les versions de Plume, d'Electron et de Chromium,
// et l'état de la mise à jour de Plume ; la commande « À propos de Plume »
// ouvre la page sur elle. La section « Mail » (settings-mail.ts) gère les
// comptes de Plume Mail et les identifiants de son client OAuth ; la commande
// « Paramètres de Plume Mail » ouvre la page sur elle. La section « Avancé »
// règle la place des outils de développement des pages (F12). La section
// « Raccourcis clavier » (settings-shortcuts.ts) les liste tous, avec les
// gestes ; la commande du même nom (Ctrl+/) ouvre la page sur elle.
// Autour du panneau, le ciel et la plume qui se remplit : settings-sky.ts.

import { ADBLOCK_LEVEL_LABELS } from '../shared/adblock'
import { COMMANDS, isCommandId, type CommandChoice, type CommandId } from '../shared/commands'
import type { PanelRequest } from '../shared/ipc'
import type { DevToolsDock, TabPosition } from '../shared/layout'
import {
  formatSite,
  isPermissionKind,
  isPermissionSetting,
  isSiteOrigin,
  PERMISSION_KINDS,
  PERMISSION_LABELS,
  type PermissionSetting,
  type SitePermissions
} from '../shared/permissions'
import {
  SEARCH_ENGINES,
  type MailGrouping,
  type MailRemoteImages,
  type PaletteEnter,
  type Settings,
  type SleepDelay,
  type ThemeSetting,
  type TidyDelay,
  type WindowControlsSetting
} from '../shared/settings'
import { commandTitle } from './commands'
import { IS_MAC } from './platform'
import { setupAboutSettings } from './settings-about'
import { setupAdblockSettings } from './settings-adblock'
import { setupExtensionSettings } from './settings-extensions'
import { setupGeneralSettings } from './settings-general'
import { setupMailSettings } from './settings-mail'
import { setupPasswordSettings } from './settings-passwords'
import { setupProfileSettings } from './settings-profiles'
import { setupShortcutSettings } from './settings-shortcuts'
import { cancelExit, playExit, setOrigin } from './panel-exit'
import { setupSettingsSky } from './settings-sky'

// Listes de choix affichées dans la page, et le réglage dont chacune dépend.
type SettingsMenu =
  | 'theme'
  | 'windowControlsStyle'
  | 'tabPosition'
  | 'searchEngine'
  | 'sleepDelay'
  | 'tidyDelay'
  | 'adblockLevel'
  | 'devToolsDock'
  | 'mailGrouping'
  | 'mailRemoteImages'
  | 'paletteEnter'

const MENU_SETTINGS = {
  theme: 'theme',
  windowControlsStyle: 'windowControlsStyle',
  tabPosition: 'tabPosition',
  searchEngine: 'searchEngine',
  sleepDelay: 'sleepDelay',
  tidyDelay: 'tidyDelay',
  adblockLevel: 'adblockLevel',
  devToolsDock: 'devToolsDock',
  mailGrouping: 'mailGrouping',
  mailRemoteImages: 'mailRemoteImages',
  paletteEnter: 'paletteEnter'
} as const satisfies Record<SettingsMenu, keyof Settings>

function isSettingsMenu(value: unknown): value is SettingsMenu {
  return typeof value === 'string' && Object.hasOwn(MENU_SETTINGS, value)
}

type SettingsChoice = Extract<CommandChoice, { menu: SettingsMenu }>

function isSettingsChoice(choice: CommandChoice): choice is SettingsChoice {
  return isSettingsMenu(choice.menu)
}

// Réglages affichés par un interrupteur.
type SwitchSetting =
  | 'restoreSession'
  | 'recordHistory'
  | 'askDownloadLocation'
  | 'autoInstallUpdates'
  | 'mailSound'
  | 'mailNewsletterSound'
  | 'mailNotifications'
  | 'mailBarIcon'
  | 'dayOpening'
  | 'trackpadHaptics'
  | 'verifyBeforePasswords'

function isSwitchSetting(value: unknown): value is SwitchSetting {
  return (
    value === 'restoreSession' ||
    value === 'recordHistory' ||
    value === 'askDownloadLocation' ||
    value === 'autoInstallUpdates' ||
    value === 'mailSound' ||
    value === 'mailNewsletterSound' ||
    value === 'mailNotifications' ||
    value === 'mailBarIcon' ||
    value === 'dayOpening' ||
    value === 'trackpadHaptics' ||
    value === 'verifyBeforePasswords'
  )
}

// Dossier de téléchargement affiché quand aucun n'a été choisi.
const DEFAULT_DOWNLOAD_FOLDER_LABEL = `Téléchargements (dossier de ${IS_MAC ? 'macOS' : 'Windows'})`

// Libellés courts des boutons ; le libellé complet de la commande (« Thème
// clair »…) reste dans l'infobulle.
const THEME_LABELS: Readonly<Record<ThemeSetting, string>> = {
  light: 'Clair',
  dark: 'Sombre',
  system: 'Système'
}

const WINDOW_CONTROLS_LABELS: Readonly<Record<WindowControlsSetting, string>> = {
  auto: 'Automatique',
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux'
}

const TAB_POSITION_LABELS: Readonly<Record<TabPosition, string>> = {
  left: 'Gauche',
  right: 'Droite',
  top: 'Haut',
  bottom: 'Bas'
}

const DEVTOOLS_DOCK_LABELS: Readonly<Record<DevToolsDock, string>> = {
  right: 'Droite',
  bottom: 'Bas',
  window: 'Fenêtre'
}

const MAIL_GROUPING_LABELS: Readonly<Record<MailGrouping, string>> = {
  subject: 'Par sujet',
  people: 'Par personne'
}

const MAIL_REMOTE_IMAGES_LABELS: Readonly<Record<MailRemoteImages, string>> = {
  known: 'Correspondants',
  always: 'Toujours',
  ask: 'Demander'
}

// Délais des onglets inactifs (PLU-93) : abrégés, ils tiennent à huit dans
// la ligne ; la palette les donne en toutes lettres.
const SLEEP_DELAY_LABELS: Readonly<Record<SleepDelay, string>> = {
  '1h': '1 h',
  '3h': '3 h',
  '6h': '6 h',
  '12h': '12 h',
  '24h': '24 h',
  '3d': '3 j',
  never: 'Jamais'
}

const TIDY_DELAY_LABELS: Readonly<Record<TidyDelay, string>> = {
  '6h': '6 h',
  '12h': '12 h',
  '24h': '24 h',
  '3d': '3 j',
  '7d': '7 j',
  '14d': '14 j',
  '30d': '30 j',
  never: 'Jamais'
}

const PALETTE_ENTER_LABELS: Readonly<Record<PaletteEnter, string>> = {
  newTab: 'Un nouvel onglet',
  current: 'L’onglet actuel'
}

function choiceLabel(choice: SettingsChoice): string {
  switch (choice.menu) {
    case 'theme':
      return THEME_LABELS[choice.value]
    case 'windowControlsStyle':
      return WINDOW_CONTROLS_LABELS[choice.value]
    case 'tabPosition':
      return TAB_POSITION_LABELS[choice.value]
    case 'searchEngine':
      return SEARCH_ENGINES[choice.value].name
    case 'sleepDelay':
      return SLEEP_DELAY_LABELS[choice.value]
    case 'tidyDelay':
      return TIDY_DELAY_LABELS[choice.value]
    case 'adblockLevel':
      return ADBLOCK_LEVEL_LABELS[choice.value]
    case 'devToolsDock':
      return DEVTOOLS_DOCK_LABELS[choice.value]
    case 'mailGrouping':
      return MAIL_GROUPING_LABELS[choice.value]
    case 'mailRemoteImages':
      return MAIL_REMOTE_IMAGES_LABELS[choice.value]
    case 'paletteEnter':
      return PALETTE_ENTER_LABELS[choice.value]
  }
}

// Choix d'une autorisation, dans l'ordre d'affichage.
const PERMISSION_SETTINGS: readonly PermissionSetting[] = ['ask', 'allow', 'deny']

const PERMISSION_SETTING_LABELS: Readonly<Record<PermissionSetting, string>> = {
  ask: 'Demander',
  allow: 'Autoriser',
  deny: 'Bloquer'
}

const NO_SITES_LABEL =
  'Pas encore de site ici : tes « Toujours autoriser » et « Refuser » viendront s’y ranger.'

// Un site et ses autorisations : son nom, « Tout retirer », puis une ligne par
// autorisation, avec les choix Demander, Autoriser, Bloquer. showAll : toutes
// les autorisations, même sans choix mémorisé (le site de la page affichée).
function renderSite(site: SitePermissions, showAll: boolean): HTMLElement {
  const name = formatSite(site.origin)
  const card = document.createElement('div')
  card.className = 'site-permission'
  card.tabIndex = -1

  const header = document.createElement('div')
  header.className = 'site-permission__header'
  const title = document.createElement('span')
  title.className = 'site-permission__name'
  // Le nom vient d'un site : jamais interprété comme du HTML.
  title.textContent = name
  title.title = site.origin
  header.append(title)
  if (Object.keys(site.decisions).length > 0) {
    const forget = document.createElement('button')
    forget.type = 'button'
    forget.className = 'button button--small'
    forget.dataset['permissionForget'] = site.origin
    forget.textContent = 'Tout retirer'
    forget.title = commandTitle('permissions.forgetSite')
    header.append(forget)
  }
  card.append(header)

  for (const kind of PERMISSION_KINDS) {
    const current = site.decisions[kind] ?? 'ask'
    if (!showAll && current === 'ask') continue
    const row = document.createElement('div')
    row.className = 'site-permission__row'
    const label = document.createElement('span')
    label.className = 'site-permission__label'
    label.textContent = PERMISSION_LABELS[kind]
    const group = document.createElement('div')
    group.className = 'segmented segmented--compact'
    group.setAttribute('role', 'radiogroup')
    group.setAttribute('aria-label', `${PERMISSION_LABELS[kind]} pour ${name}`)
    for (const setting of PERMISSION_SETTINGS) {
      const option = document.createElement('button')
      option.type = 'button'
      option.className = 'segmented__option'
      option.setAttribute('role', 'radio')
      option.dataset['permissionOrigin'] = site.origin
      option.dataset['permissionKind'] = kind
      option.dataset['value'] = setting
      option.textContent = PERMISSION_SETTING_LABELS[setting]
      const isChecked = setting === current
      option.setAttribute('aria-checked', String(isChecked))
      option.tabIndex = isChecked ? 0 : -1
      group.append(option)
    }
    row.append(label, group)
    card.append(row)
  }
  return card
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
  const { commands, settings, permissions, panel: settingsPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#settings')
  const panel = document.querySelector<HTMLElement>('.settings__panel')
  const groups = [...document.querySelectorAll<HTMLElement>('.segmented[data-menu]')]
  const switches = [...document.querySelectorAll<HTMLElement>('.switch[data-setting]')]
  const downloadFolder = document.querySelector<HTMLElement>(
    '[data-folder-setting="downloadFolder"]'
  )
  const sitesList = document.querySelector<HTMLElement>('[data-permissions]')
  if (!root || !panel || !downloadFolder || !sitesList) {
    throw new Error('Éléments des paramètres introuvables')
  }

  for (const group of groups) {
    const menu = group.dataset['menu']
    if (isSettingsMenu(menu)) renderMenu(group, menu)
  }
  // Sous macOS, c'est Cmd+Entrée qui fait l'inverse du réglage (PLU-92).
  const paletteEnterHint = document.querySelector<HTMLElement>('[data-palette-enter-hint]')
  if (IS_MAC && paletteEnterHint) {
    paletteEnterHint.textContent = '⌘ Entrée fait l’inverse. Un onglet vide sert toujours lui-même.'
  }
  // Réglages propres à macOS (retour haptique du pavé tactile, PLU-100).
  for (const setting of document.querySelectorAll<HTMLElement>('[data-mac-only]')) {
    setting.hidden = !IS_MAC
  }
  const generalSettings = setupGeneralSettings(panel)
  const profileSettings = setupProfileSettings(panel)
  const passwordSettings = setupPasswordSettings(panel)
  const adblockSettings = setupAdblockSettings(panel)
  const extensionSettings = setupExtensionSettings(panel)
  const mailSettings = setupMailSettings(panel)
  const shortcutSettings = setupShortcutSettings(panel)
  const aboutSettings = setupAboutSettings(panel)
  const sky = setupSettingsSky(root, panel)
  // Infobulle des interrupteurs et des boutons : le libellé de leur commande.
  for (const control of document.querySelectorAll<HTMLElement>('.switch, .button')) {
    const id = control.dataset['command']
    if (isCommandId(id)) control.title = commandTitle(id)
  }

  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0
  let sitesState: SitePermissions[] = []
  // Site de la page affichée, quand la page a été ouverte pour lui.
  let focusedSite: string | null = null

  // Liste des sites, le site de la page affichée en tête. Le clavier reste
  // sur l'autorisation qu'on vient de changer, malgré la liste recréée.
  const renderSites = (): void => {
    const active = document.activeElement
    const focusedOption =
      active instanceof HTMLElement && sitesList.contains(active)
        ? { origin: active.dataset['permissionOrigin'], kind: active.dataset['permissionKind'] }
        : null

    const focused = focusedSite
    const cards = sitesState
      .filter(({ origin }) => origin !== focused)
      .map((site) => renderSite(site, false))
    if (focused !== null) {
      const site = sitesState.find(({ origin }) => origin === focused) ?? {
        origin: focused,
        decisions: {}
      }
      const card = renderSite(site, true)
      card.classList.add('is-focused')
      cards.unshift(card)
    }
    if (cards.length === 0) {
      const empty = document.createElement('p')
      empty.className = 'setting__hint site-permissions__empty'
      empty.textContent = NO_SITES_LABEL
      cards.push(empty)
    }
    sitesList.replaceChildren(...cards)

    if (focusedOption) {
      const restored = [...sitesList.querySelectorAll<HTMLElement>('[data-permission-kind]')].find(
        (option) =>
          option.dataset['permissionOrigin'] === focusedOption.origin &&
          option.dataset['permissionKind'] === focusedOption.kind &&
          option.tabIndex === 0
      )
      ;(restored ?? panel).focus()
    }
  }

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
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    focusedSite = request.site
    renderSites()
    generalSettings.open(request.section === 'general')
    profileSettings.open(request.section === 'profiles')
    passwordSettings.open(request.section === 'passwords')
    adblockSettings.open(request.section === 'privacy')
    extensionSettings.open(request.section === 'extensions')
    mailSettings.open(request.section === 'mail')
    shortcutSettings.open(request.section === 'shortcuts')
    aboutSettings.open(request.section === 'about')
    const card = sitesList.querySelector<HTMLElement>('.site-permission.is-focused')
    if (request.section !== null) {
      // « Général », « Profils », « Mots de passe », « Confidentialité »,
      // « Extensions », « Mail », « Raccourcis clavier », « À propos » : la section a pris le clavier.
    } else if (card) {
      // « Autorisations de ce site » : la page s'ouvre sur le site, qui prend le clavier.
      card.focus({ preventScroll: true })
      card.scrollIntoView({ block: 'center' })
    } else {
      // Le panneau prend le clavier : Tab mène ensuite au premier réglage.
      panel.scrollTop = 0
      panel.focus()
    }
    // Le titre d'une section porte son nom (« settings-about »…).
    sky.open(
      request.section === null
        ? null
        : panel.querySelector<HTMLElement>(`[aria-labelledby="settings-${request.section}"]`)
    )
    // Il sort du bouton qui l'a ouvert, ou du bord de la barre.
    setOrigin(panel, request.origin)
  }

  // La page repart en s'envolant, puis le main la masque (panel-exit.ts).
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    root.classList.remove('is-open')
    focusedSite = null
    passwordSettings.close()
    const closingId = openId
    sky.close()
    playExit(
      root,
      () => !isOpen,
      () => {
        settingsPanel.close(closingId)
      },
      sky.stop
    )
  }

  // Un clic sur un choix ou sur l'interrupteur lance sa commande.
  panel.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    // Autorisation d'un site, ou « Tout retirer ».
    const option = event.target.closest<HTMLElement>('[data-permission-kind]')
    if (option) {
      const { permissionOrigin: origin, permissionKind: kind, value: setting } = option.dataset
      if (isSiteOrigin(origin) && isPermissionKind(kind) && isPermissionSetting(setting)) {
        commands.run('permissions.set', { origin, kind, setting })
      }
      return
    }
    const forget = event.target.closest<HTMLElement>('[data-permission-forget]')
    const forgottenOrigin = forget?.dataset['permissionForget']
    if (isSiteOrigin(forgottenOrigin)) {
      commands.run('permissions.forgetSite', forgottenOrigin)
      return
    }
    const id = event.target.closest<HTMLElement>('[data-command]')?.dataset['command']
    if (isCommandId(id)) commands.run(id)
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      // Échap annule d'abord une modification de mot de passe en cours.
      if (!passwordSettings.cancelEdit()) close()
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

  // Un clic dans le ciel ferme la page ; sur la plume, il mène à une section.
  root.addEventListener('mousedown', (event) => {
    if (!(event.target instanceof Element) || panel.contains(event.target)) return
    if (!sky.ownsClick(event.target)) close()
  })

  settingsPanel.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })

  settings.onStateChange(render)
  void settings.getState().then(render)

  const onPermissionsChange = (state: SitePermissions[]): void => {
    sitesState = state
    renderSites()
  }
  permissions.onStateChange(onPermissionsChange)
  void permissions.getState().then(onPermissionsChange)
}

setupSettings()
