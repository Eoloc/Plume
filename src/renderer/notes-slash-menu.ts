// Notes (PLU-131) : le menu qui s'ouvre en tapant « / » au début d'une ligne.
// Le clavier reste dans le texte : les flèches choisissent, Entrée applique,
// Échap ferme. Ce qu'on tape après « / » filtre le menu.

import { fold } from '../shared/fold'
import type { NoteBlockKind } from '../shared/notes-markdown'
import type { NoteRange } from './notes-editor-model'

const ITEMS: readonly { kind: NoteBlockKind; label: string; mark: string }[] = [
  { kind: 'h2', label: 'Titre', mark: '#' },
  { kind: 'li', label: 'Liste', mark: '-' },
  { kind: 'c', label: 'Cases à cocher', mark: '[ ]' },
  { kind: 'q', label: 'Citation', mark: '>' }
]

export interface SlashMenuOptions {
  root: HTMLElement
  frame: HTMLElement
  queryAt: (range: NoteRange | null) => { line: HTMLElement; text: string } | null
  pick: (kind: NoteBlockKind) => void
}

export interface SlashMenu {
  update: (range: NoteRange | null) => void
  // Vrai si la touche était pour le menu.
  onKey: (event: KeyboardEvent) => boolean
  // Applique le choix en cours ; faux si le menu est fermé.
  pickSelected: () => boolean
}

export function setupSlashMenu({ root, frame, queryAt, pick }: SlashMenuOptions): SlashMenu {
  const menu = document.createElement('div')
  menu.id = 'notes-slash'
  menu.className = 'notes-menu notes-menu--slash'
  menu.setAttribute('role', 'listbox')
  menu.setAttribute('aria-label', 'Mettre en forme la ligne')
  menu.hidden = true
  frame.append(menu)
  let shown: readonly (typeof ITEMS)[number][] = []
  let selected = 0
  let text: string | null = null
  // Texte où Échap a fermé le menu : il ne revient pas avant une autre lettre.
  let dismissed: string | null = null

  const mark = (): void => {
    ;[...menu.children].forEach((item, index) => {
      item.setAttribute('aria-selected', String(index === selected))
    })
    root.setAttribute('aria-activedescendant', `notes-slash-${String(selected)}`)
  }

  const close = (): void => {
    if (menu.hidden) return
    menu.hidden = true
    shown = []
    root.removeAttribute('aria-activedescendant')
    root.removeAttribute('aria-controls')
  }

  const open = (line: HTMLElement, items: typeof shown): void => {
    const isSame = items.length === shown.length && items.every((item, i) => item === shown[i])
    if (!isSame) {
      shown = items
      selected = 0
      menu.replaceChildren(
        ...items.map(({ kind, label, mark: sign }, index) => {
          const item = document.createElement('div')
          item.id = `notes-slash-${String(index)}`
          item.className = 'notes-menu__item'
          item.setAttribute('role', 'option')
          const name = document.createElement('span')
          name.textContent = label
          const hint = document.createElement('span')
          hint.className = 'notes-menu__hint'
          hint.textContent = sign
          item.append(name, hint)
          item.addEventListener('pointerenter', () => {
            selected = index
            mark()
          })
          // Sans prendre le clavier au texte.
          item.addEventListener('mousedown', (event) => {
            event.preventDefault()
            pick(kind)
          })
          return item
        })
      )
    }
    menu.hidden = false
    // Sous la ligne, ou au-dessus s'il n'y a pas la place.
    const space = frame.getBoundingClientRect()
    const box = line.getBoundingClientRect()
    const view = frame.parentElement?.getBoundingClientRect() ?? space
    const isAbove = box.bottom + menu.offsetHeight > view.bottom
    menu.classList.toggle('is-above', isAbove)
    menu.style.left = `${String(box.left - space.left)}px`
    menu.style.top = `${String(
      isAbove ? box.top - space.top - menu.offsetHeight : box.bottom - space.top
    )}px`
    root.setAttribute('aria-controls', menu.id)
    mark()
  }

  return {
    update: (range) => {
      const query = document.activeElement === root ? queryAt(range) : null
      text = query?.text ?? null
      if (text !== dismissed) dismissed = null
      const words = fold(text ?? '')
      const items = ITEMS.filter(({ label }) => fold(label).includes(words))
      if (!query || items.length === 0 || dismissed !== null) close()
      else open(query.line, items)
    },
    onKey: (event) => {
      if (menu.hidden || event.ctrlKey || event.metaKey || event.altKey) return false
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
      if (step !== undefined) {
        selected = (selected + step + shown.length) % shown.length
        mark()
      } else if (event.key === 'Escape') {
        dismissed = text
        close()
      } else if (event.key === 'Tab') {
        const item = shown[selected]
        if (item) pick(item.kind)
      } else return false
      event.preventDefault()
      event.stopPropagation()
      return true
    },
    pickSelected: () => {
      const item = menu.hidden ? undefined : shown[selected]
      if (item) pick(item.kind)
      return item !== undefined
    }
  }
}
