// Section « Confidentialité » de la page des paramètres (settings.ts) : le
// bloqueur de publicités. Le niveau global est une liste de choix comme les
// autres (remplie par settings.ts) ; ce fichier remplit le reste :
// - les sites qui ont leur propre niveau (réglé depuis le panneau du bloqueur),
//   modifiables ou à retirer ;
// - l'option avancée : les listes de filtres de chaque niveau, à cocher ou
//   décocher, et l'état de leur mise à jour.
// Toute modification passe par les commandes du registre.

import {
  ADBLOCK_LEVEL_LABELS,
  BLOCKING_LEVELS,
  FILTER_LIST_IDS,
  FILTER_LISTS,
  isAdblockLevel,
  isAdblockSite,
  isBlockingLevel,
  isFilterListId,
  type AdblockLevel,
  type AdblockSite,
  type AdblockState
} from '../shared/adblock'
import { commandTitle } from './commands'

const LEVELS: readonly AdblockLevel[] = ['off', 'standard', 'strict']

const NO_SITES_LABEL =
  'Pas encore de site ici : le bouclier de l’adresse règle le niveau du site affiché.'

const DAY_FORMAT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' })
const TIME_FORMAT = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

// « Mises à jour le 27 novembre à 14:05 », ou l'état du téléchargement.
function statusLabel(state: AdblockState): string {
  if (state.isUpdating) return 'Mise à jour des listes…'
  const updated =
    state.updatedAt === null
      ? 'Pas encore téléchargées.'
      : `Mises à jour le ${DAY_FORMAT.format(state.updatedAt)} à ${TIME_FORMAT.format(state.updatedAt)}.`
  return state.hasFailed ? `${updated} La dernière mise à jour n’a pas abouti (réseau ?).` : updated
}

// Un site et son niveau : son nom, « Retirer », puis Désactivé, Standard, Strict.
function renderSite({ site, level }: AdblockSite): HTMLElement {
  const card = document.createElement('div')
  card.className = 'site-permission'
  card.setAttribute('role', 'listitem')

  const header = document.createElement('div')
  header.className = 'site-permission__header'
  const name = document.createElement('span')
  name.className = 'site-permission__name'
  // Le nom vient d'un site : jamais interprété comme du HTML.
  name.textContent = site
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'button button--small'
  remove.dataset['adblockForget'] = site
  remove.textContent = 'Retirer'
  remove.title = 'Le site suit de nouveau le niveau global'
  header.append(name, remove)

  const row = document.createElement('div')
  row.className = 'site-permission__row'
  const label = document.createElement('span')
  label.className = 'site-permission__label'
  label.textContent = 'Niveau'
  const group = document.createElement('div')
  group.className = 'segmented segmented--compact'
  group.setAttribute('role', 'radiogroup')
  group.setAttribute('aria-label', `Niveau du bloqueur pour ${site}`)
  for (const option of LEVELS) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'segmented__option'
    button.setAttribute('role', 'radio')
    button.dataset['adblockSite'] = site
    button.dataset['value'] = option
    button.textContent = ADBLOCK_LEVEL_LABELS[option]
    const isChecked = option === level
    button.setAttribute('aria-checked', String(isChecked))
    button.tabIndex = isChecked ? 0 : -1
    group.append(button)
  }
  row.append(label, group)
  card.append(header, row)
  return card
}

// Tableau des listes : une ligne par liste (nom, description), et
// une case par niveau.
function renderLists(table: HTMLElement): void {
  const header = document.createElement('div')
  header.className = 'adblock-lists__row adblock-lists__row--header'
  header.setAttribute('role', 'row')
  const nameHeader = document.createElement('span')
  nameHeader.setAttribute('role', 'columnheader')
  nameHeader.textContent = 'Liste'
  header.append(nameHeader)
  for (const level of BLOCKING_LEVELS) {
    const cell = document.createElement('span')
    cell.setAttribute('role', 'columnheader')
    cell.className = 'adblock-lists__level'
    cell.textContent = ADBLOCK_LEVEL_LABELS[level]
    header.append(cell)
  }

  const rows = FILTER_LIST_IDS.map((id) => {
    const info = FILTER_LISTS[id]
    const row = document.createElement('div')
    row.className = 'adblock-lists__row'
    row.setAttribute('role', 'row')
    const text = document.createElement('span')
    text.className = 'adblock-lists__text'
    text.setAttribute('role', 'cell')
    const name = document.createElement('span')
    name.className = 'adblock-lists__name'
    name.textContent = info.name
    const description = document.createElement('span')
    description.className = 'setting__hint'
    description.textContent = info.description
    text.append(name, description)
    row.append(text)
    for (const level of BLOCKING_LEVELS) {
      const cell = document.createElement('span')
      cell.className = 'adblock-lists__level'
      cell.setAttribute('role', 'cell')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.className = 'adblock-lists__check'
      box.dataset['adblockList'] = id
      box.dataset['adblockLevel'] = level
      box.setAttribute('aria-label', `${info.name} dans le niveau ${ADBLOCK_LEVEL_LABELS[level]}`)
      cell.append(box)
      row.append(cell)
    }
    return row
  })
  table.replaceChildren(header, ...rows)
}

export interface AdblockSettings {
  // La page s'ouvre ; showSection : sur la section « Confidentialité ».
  open: (showSection: boolean) => void
}

export function setupAdblockSettings(panel: HTMLElement): AdblockSettings {
  const { commands, adblock } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-privacy-section]')
  const sitesList = panel.querySelector<HTMLElement>('[data-adblock-sites]')
  const table = panel.querySelector<HTMLElement>('[data-adblock-lists-table]')
  const status = panel.querySelector<HTMLElement>('[data-adblock-status]')
  if (!section || !sitesList || !table || !status) {
    throw new Error('Éléments du bloqueur de publicités introuvables')
  }
  renderLists(table)
  for (const button of section.querySelectorAll<HTMLElement>('[data-command]')) {
    const id = button.dataset['command']
    if (id === 'adblock.updateLists' || id === 'adblock.resetLists') {
      button.title = commandTitle(id)
    }
  }
  const boxes = [...table.querySelectorAll<HTMLInputElement>('.adblock-lists__check')]

  // Le clavier reste sur le choix qu'on vient de changer, malgré la liste recréée.
  const renderSites = (sites: readonly AdblockSite[]): void => {
    const active = document.activeElement
    const focusedSite =
      active instanceof HTMLElement && sitesList.contains(active)
        ? active.dataset['adblockSite']
        : undefined
    if (sites.length === 0) {
      const empty = document.createElement('p')
      empty.className = 'setting__hint site-permissions__empty'
      empty.textContent = NO_SITES_LABEL
      sitesList.replaceChildren(empty)
    } else {
      sitesList.replaceChildren(...sites.map(renderSite))
    }
    if (focusedSite !== undefined) {
      const restored = [...sitesList.querySelectorAll<HTMLElement>('[data-adblock-site]')].find(
        (option) => option.dataset['adblockSite'] === focusedSite && option.tabIndex === 0
      )
      ;(restored ?? panel).focus()
    }
  }

  const render = (state: AdblockState): void => {
    renderSites(state.sites)
    for (const box of boxes) {
      const { adblockList: list, adblockLevel: level } = box.dataset
      box.checked =
        isBlockingLevel(level) && isFilterListId(list) && state.lists[level].includes(list)
    }
    status.textContent = statusLabel(state)
  }

  sitesList.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const option = event.target.closest<HTMLElement>('[data-adblock-site]')
    if (option) {
      const { adblockSite: site, value: level } = option.dataset
      if (isAdblockSite(site) && isAdblockLevel(level)) {
        commands.run('adblock.setSite', { site, level })
      }
      return
    }
    const site =
      event.target.closest<HTMLElement>('[data-adblock-forget]')?.dataset['adblockForget']
    if (isAdblockSite(site)) commands.run('adblock.setSite', { site, level: null })
  })

  table.addEventListener('change', (event) => {
    if (!(event.target instanceof HTMLInputElement)) return
    const { adblockList: list, adblockLevel: level } = event.target.dataset
    if (isBlockingLevel(level) && isFilterListId(list)) {
      commands.run('adblock.setList', { level, list, enabled: event.target.checked })
    }
  })

  adblock.onStateChange(render)
  void adblock.getState().then(render)

  return {
    open: (showSection) => {
      if (!showSection) return
      section.scrollIntoView({ block: 'start' })
      section.focus({ preventScroll: true })
    }
  }
}
