// Panneau du bloqueur de publicités : point d'entrée de adblock.html, affiché
// par le main dans sa propre vue, au-dessus des pages, quand on clique sur le
// compteur de l'adresse (commande « Bloqueur de publicités sur ce site »).
// Il montre le niveau du bloqueur pour le site de la page, les éléments
// bloqués par catégorie et un lien vers les réglages. Si une extension de
// blocage (uBlock Origin Lite…) le remplace dans le profil de l'espace
// affiché, il le dit et son niveau ne se règle plus. Comme les paramètres,
// il ne modifie rien lui-même : chaque bouton lance une commande du registre.
// Clavier : ← → pour changer de niveau, Échap pour fermer.

import {
  ADBLOCK_CATEGORIES,
  ADBLOCK_CATEGORY_LABELS,
  ADBLOCK_LEVEL_LABELS,
  findSiteLevel,
  isAdblockLevel,
  type AdblockLevel,
  type AdblockState
} from '../shared/adblock'
import { isCommandId } from '../shared/commands'
import type { ExtensionsState } from '../shared/extensions'
import type { PanelRequest, TabState, TabsState } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import type { Settings } from '../shared/settings'
import { commandTitle } from './commands'
import { cancelExit, playExit, setOrigin } from './panel-exit'

const LEVELS: readonly AdblockLevel[] = ['off', 'standard', 'strict']

const LEVEL_TITLES: Readonly<Record<AdblockLevel, string>> = {
  off: 'Rien n’est bloqué sur ce site',
  standard: 'Publicités et traqueurs connus',
  strict: 'Ajoute les bandeaux de cookies, pop-ups et widgets sociaux ; peut casser certains sites'
}

function setupAdblockPanel(): void {
  const { commands, tabs, settings, adblock, extensions, panel: adblockPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#adblock')
  const panel = document.querySelector<HTMLElement>('.adblock__panel')
  const siteName = document.querySelector<HTMLElement>('[data-site]')
  const levels = document.querySelector<HTMLElement>('[data-levels]')
  const levelHint = document.querySelector<HTMLElement>('[data-level-hint]')
  const resetButton = document.querySelector<HTMLButtonElement>('[data-reset]')
  const counts = document.querySelector<HTMLElement>('[data-counts]')
  const status = document.querySelector<HTMLElement>('[data-status]')
  const replaced = document.querySelector<HTMLElement>('[data-replaced]')
  if (
    !root ||
    !panel ||
    !siteName ||
    !levels ||
    !levelHint ||
    !resetButton ||
    !counts ||
    !status ||
    !replaced
  ) {
    throw new Error('Éléments du panneau du bloqueur introuvables')
  }

  // Un bouton par niveau.
  const levelButtons = LEVELS.map((level) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'segmented__option'
    button.setAttribute('role', 'radio')
    button.dataset['value'] = level
    button.textContent = ADBLOCK_LEVEL_LABELS[level]
    button.title = LEVEL_TITLES[level]
    return button
  })
  levels.replaceChildren(...levelButtons)
  for (const control of panel.querySelectorAll<HTMLElement>('[data-command]')) {
    const id = control.dataset['command']
    if (isCommandId(id)) control.title = commandTitle(id)
  }

  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0
  // Site affiché par le panneau, tel que le bloqueur le retient (exemple.fr).
  let site: string | null = null
  let tabsState: TabsState | null = null
  let settingsState: Settings | null = null
  let adblockState: AdblockState | null = null
  // Extension de blocage qui remplace le bloqueur dans ce profil, null sinon.
  let replacedBy: string | null = null

  const activeTab = (): TabState | undefined =>
    tabsState?.tabs.find(({ id }) => id === tabsState?.activeTabId)

  // Niveaux particuliers enregistrés, et celui que le site aurait sans le sien.
  const siteLevels = (): Map<string, AdblockLevel> =>
    new Map((adblockState?.sites ?? []).map((entry) => [entry.site, entry.level]))

  const levelWithoutOwn = (): AdblockLevel => {
    const sites = siteLevels()
    if (site !== null) sites.delete(site)
    const global = settingsState?.adblockLevel ?? 'standard'
    return site === null ? global : (findSiteLevel(sites, site) ?? global)
  }

  const render = (): void => {
    const tab = activeTab()
    siteName.textContent = site ?? ''
    // Niveau en vigueur pour la page (le sien, ou le niveau global).
    const current = tab?.adblockLevel ?? levelWithoutOwn()
    for (const button of levelButtons) {
      const isChecked = button.dataset['value'] === current
      button.setAttribute('aria-checked', String(isChecked))
      button.tabIndex = isChecked ? 0 : -1
    }
    replaced.hidden = replacedBy === null
    replaced.textContent =
      replacedBy === null
        ? ''
        : `L'extension « ${replacedBy} » bloque les publicités dans ce profil : le bloqueur intégré s'y retire tant qu'elle est active.`
    for (const button of levelButtons) button.disabled = replacedBy !== null
    const hasOwnLevel = site !== null && siteLevels().has(site)
    const fallback = ADBLOCK_LEVEL_LABELS[levelWithoutOwn()]
    levelHint.textContent = hasOwnLevel ? 'Réglé pour ce site.' : `Niveau global : ${fallback}.`
    resetButton.hidden = !hasOwnLevel
    resetButton.textContent = `Revenir au niveau global (${fallback})`

    const blocked = tab?.blocked
    counts.replaceChildren(
      ...ADBLOCK_CATEGORIES.flatMap((category) => {
        const label = document.createElement('dt')
        label.textContent = ADBLOCK_CATEGORY_LABELS[category]
        const value = document.createElement('dd')
        value.textContent = String(blocked?.[category] ?? 0)
        return [label, value]
      })
    )
    // Pas encore de listes (premier lancement) : on le dit, plutôt qu'un 0
    // qui laisserait croire que rien n'est à bloquer.
    status.textContent =
      adblockState?.updatedAt === null && adblockState.isUpdating
        ? 'Téléchargement des listes…'
        : ''
  }

  // Le panneau s'accroche au coin de la page le plus proche de l'adresse :
  // en haut à gauche (barre à gauche ou en haut), en haut à droite (barre à
  // droite) ou en bas à gauche (barre en bas). Seules ses distances aux bords
  // changent : la page n'est jamais recouverte ailleurs.
  const place = (page: Bounds): void => {
    const position = settingsState?.tabPosition ?? 'left'
    const width = window.innerWidth
    const height = window.innerHeight
    const isRight = position === 'right'
    const isBottom = position === 'bottom'
    panel.classList.toggle('is-right', isRight)
    panel.classList.toggle('is-bottom', isBottom)
    panel.style.setProperty('--anchor-left', `${String(page.x)}px`)
    panel.style.setProperty('--anchor-top', `${String(page.y)}px`)
    panel.style.setProperty('--anchor-right', `${String(width - page.x - page.width)}px`)
    panel.style.setProperty('--anchor-bottom', `${String(height - page.y - page.height)}px`)
  }

  const open = (request: Extract<PanelRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    site = request.site
    place(request.page)
    render()
    // L'animation d'ouverture repart du début, même si le panneau était déjà ouvert.
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    setOrigin(panel, request.origin)
    // Le clavier va au niveau en vigueur : ← → en changent aussitôt.
    const checked = levelButtons.find((button) => button.tabIndex === 0)
    ;(checked ?? panel).focus()
  }

  // Comme les paramètres : le panneau repart vers son coin en s'envolant,
  // puis le main le masque (panel-exit.ts).
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    root.classList.remove('is-open')
    const closingId = openId
    playExit(
      root,
      () => !isOpen,
      () => {
        adblockPanel.close(closingId)
      }
    )
  }

  // Choisir le niveau qu'aurait le site sans réglage particulier revient à
  // retirer ce réglage : le site suit de nouveau le niveau global.
  const chooseLevel = (level: AdblockLevel): void => {
    if (site === null) return
    commands.run('adblock.setSite', { site, level: level === levelWithoutOwn() ? null : level })
  }

  panel.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const value = event.target.closest<HTMLElement>('.segmented__option')?.dataset['value']
    if (isAdblockLevel(value)) {
      chooseLevel(value)
      return
    }
    if (event.target.closest('[data-reset]') && site !== null) {
      commands.run('adblock.setSite', { site, level: null })
      return
    }
    const id = event.target.closest<HTMLElement>('[data-command]')?.dataset['command']
    if (isCommandId(id)) commands.run(id)
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    // ← → (ou ↑ ↓) : niveau précédent ou suivant, aussitôt appliqué.
    const offsets: Readonly<Record<string, number>> = {
      ArrowLeft: -1,
      ArrowUp: -1,
      ArrowRight: 1,
      ArrowDown: 1
    }
    const offset = offsets[event.key]
    const option = document.activeElement
    if (offset === undefined || !(option instanceof HTMLElement)) return
    const index = levelButtons.indexOf(option as HTMLButtonElement)
    if (index === -1) return
    event.preventDefault()
    const next = levelButtons[(index + offset + LEVELS.length) % LEVELS.length]
    next?.focus()
    next?.click()
  })

  // Un clic à côté du panneau le ferme.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !panel.contains(event.target)) close()
  })

  adblockPanel.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })

  const onTabsChange = (state: TabsState): void => {
    tabsState = state
    if (isOpen) render()
  }
  tabs.onStateChange(onTabsChange)
  void tabs.getState().then(onTabsChange)

  const onSettingsChange = (state: Settings): void => {
    settingsState = state
    if (isOpen) render()
  }
  settings.onStateChange(onSettingsChange)
  void settings.getState().then(onSettingsChange)

  const onAdblockChange = (state: AdblockState): void => {
    adblockState = state
    if (isOpen) render()
  }
  adblock.onStateChange(onAdblockChange)
  void adblock.getState().then(onAdblockChange)

  const onExtensionsChange = (state: ExtensionsState): void => {
    replacedBy = state.adblockReplacedBy
    if (isOpen) render()
  }
  extensions.onStateChange(onExtensionsChange)
  void extensions.getState().then(onExtensionsChange)
}

setupAdblockPanel()
