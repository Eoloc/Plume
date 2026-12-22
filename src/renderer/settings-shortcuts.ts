// Sections « Raccourcis clavier » et « Gestes » de la page des paramètres
// (settings.ts, PLU-117) : tous les raccourcis du registre des commandes, par
// thème, avec une recherche par nom ou par touche, puis les gestes à la souris
// et au pavé tactile. La liste vient de shortcut-list.ts, écrite pour le
// système où tourne Plume.

import { IS_MAC } from './platform'
import { gestures, searchShortcuts, shortcutGroups, type ShortcutRow } from './shortcut-list'

function span(className: string, text: string): HTMLSpanElement {
  const element = document.createElement('span')
  element.className = className
  element.textContent = text
  return element
}

function keyElement(key: string): HTMLElement {
  const kbd = document.createElement('kbd')
  kbd.textContent = key
  return kbd
}

// Une ligne : ce que fait le raccourci ou le geste, puis ses touches.
function renderLine(label: string, keys: Node[]): HTMLElement {
  const line = document.createElement('div')
  line.className = 'shortcuts__row'
  line.setAttribute('role', 'listitem')
  const shown = document.createElement('span')
  shown.className = 'shortcuts__keys'
  shown.append(...keys)
  line.append(span('shortcuts__label', label), shown)
  return line
}

// Plusieurs raccourcis pour une commande : « Ctrl R ou F5 ».
function renderRow({ label, shortcuts }: ShortcutRow): HTMLElement {
  return renderLine(
    label,
    shortcuts.flatMap((keys, index) => [
      ...(index > 0 ? [span('shortcuts__text', 'ou')] : []),
      ...keys.map(keyElement)
    ])
  )
}

export interface ShortcutSettings {
  // La page s'ouvre ; showSection : sur la section « Raccourcis clavier ».
  open: (showSection: boolean) => void
}

export function setupShortcutSettings(panel: HTMLElement): ShortcutSettings {
  const section = panel.querySelector<HTMLElement>('[data-shortcuts-section]')
  const search = panel.querySelector<HTMLInputElement>('[data-shortcuts-search]')
  const list = panel.querySelector<HTMLElement>('[data-shortcuts-list]')
  const empty = panel.querySelector<HTMLElement>('[data-shortcuts-empty]')
  const gestureList = panel.querySelector<HTMLElement>('[data-gestures]')
  if (!section || !search || !list || !empty || !gestureList) {
    throw new Error('Éléments des raccourcis clavier introuvables')
  }

  const groups = shortcutGroups(IS_MAC)

  const render = (): void => {
    const found = searchShortcuts(groups, search.value)
    list.replaceChildren(
      ...found.map(({ title, rows }) => {
        const group = document.createElement('div')
        const heading = document.createElement('h3')
        heading.className = 'shortcuts__title'
        heading.textContent = title
        const lines = document.createElement('div')
        lines.setAttribute('role', 'list')
        lines.setAttribute('aria-label', title)
        lines.append(...rows.map(renderRow))
        group.append(heading, lines)
        return group
      })
    )
    empty.textContent = found.length === 0 ? `Rien ne correspond à « ${search.value.trim()} ».` : ''
  }
  search.addEventListener('input', render)

  gestureList.replaceChildren(
    ...gestures(IS_MAC).map(({ label, key, gesture }) =>
      renderLine(label, [
        ...(key === undefined ? [] : [keyElement(key)]),
        span('shortcuts__text', gesture)
      ])
    )
  )

  return {
    open: (showSection) => {
      // La recherche d'une ouverture précédente ne cache rien.
      search.value = ''
      render()
      if (!showSection) return
      section.scrollIntoView({ block: 'start' })
      // Taper filtre aussitôt la liste.
      search.focus({ preventScroll: true })
    }
  }
}
