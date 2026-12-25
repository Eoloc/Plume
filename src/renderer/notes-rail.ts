// Notes (PLU-131) : la colonne des dossiers. Chaque dossier est dessiné : il
// s'entrouvre au survol, reste ouvert quand on est dedans, et avale la note
// qu'on y lâche. Un nouveau nom se tape sur place.

import {
  MAX_FOLDER_NAME_LENGTH,
  type NoteFolder,
  type NoteFolderId,
  type NoteSummary
} from '../shared/notes'

const SVG_NS = 'http://www.w3.org/2000/svg'
// Teintes des dossiers (--color-notes-folder-0 à 3), chacun la sienne.
const FOLDER_COLORS = 4

const FOLDER_BACK =
  'M3 8V6.5A3 3 0 0 1 6 3.5h5.2a3 3 0 0 1 2.1.9L15.5 6.5H26a3 3 0 0 1 3 3V21a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z'
const FOLDER_FRONT = 'M3 13.5a3 3 0 0 1 3-3h20a3 3 0 0 1 3 3V21a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z'

function svgPart(tag: string, attributes: Readonly<Record<string, string | number>>): SVGElement {
  const element = document.createElementNS(SVG_NS, tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
  return element
}

// Un dossier et ses deux feuilles, ou la pile de « Toutes les notes ».
function createFolderDrawing(isPile: boolean): HTMLElement {
  const drawing = document.createElement('span')
  drawing.className = isPile ? 'notes-pile' : 'notes-drawn-folder'
  drawing.setAttribute('aria-hidden', 'true')
  const svg = svgPart('svg', { viewBox: '0 0 32 28' })
  const sheet = (part: string, x: number, y: number, height: number): SVGElement =>
    svgPart('rect', { class: `notes-sheet notes-sheet--${part}`, x, y, width: 17, height, rx: 2 })
  if (isPile) {
    for (const part of ['left', 'right', 'top']) {
      svg.append(
        svgPart('rect', {
          class: `notes-pile__sheet notes-pile__sheet--${part}`,
          x: 9,
          y: 4,
          width: 15,
          height: 19,
          rx: 2.5
        })
      )
    }
  } else {
    svg.append(
      svgPart('path', { class: 'notes-drawn-folder__back', d: FOLDER_BACK }),
      sheet('left', 7, 7, 14),
      sheet('right', 8, 8.5, 13),
      svgPart('path', { class: 'notes-drawn-folder__front', d: FOLDER_FRONT })
    )
  }
  drawing.append(svg)
  return drawing
}

export const folderColor = (index: number): string =>
  `var(--color-notes-folder-${String(index % FOLDER_COLORS)})`

export interface NotesRailOptions {
  root: HTMLElement
  // null : toutes les notes.
  onOpen: (id: NoteFolderId | null) => void
  // Clic droit : sur un dossier, ou à côté (null).
  onMenu: (folder: NoteFolder | null, event: MouseEvent, from: HTMLElement) => void
}

export interface NotesRail {
  update: (
    folders: readonly NoteFolder[],
    notes: readonly NoteSummary[],
    current: NoteFolderId | null
  ) => void
  // Ligne d'un dossier, et son dessin : là où tombe une note.
  rowOf: (id: NoteFolderId) => HTMLElement | null
  // Dossier que la souris survole, pendant qu'on tient une note.
  setTarget: (id: NoteFolderId | null) => void
  gulp: (id: NoteFolderId) => void
  // Tape le nom d'un nouveau dossier, ou renomme celui-ci. null : abandon.
  askName: (folder: NoteFolder | null) => Promise<string | null>
}

export function setupNotesRail({ root, onOpen, onMenu }: NotesRailOptions): NotesRail {
  const rows = new Map<string, HTMLButtonElement>()
  // Clé de « Toutes les notes » : aucun dossier n'a cet identifiant.
  const ALL = '*'
  let folders: readonly NoteFolder[] = []

  const createRow = (key: string): HTMLButtonElement => {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'notes-folder'
    if (key !== ALL) row.dataset['folder'] = key
    const label = document.createElement('span')
    label.className = 'notes-folder__name'
    const count = document.createElement('span')
    count.className = 'notes-folder__count'
    row.append(createFolderDrawing(key === ALL), label, count)
    row.addEventListener('click', () => {
      onOpen(key === ALL ? null : key)
    })
    return row
  }

  root.addEventListener('contextmenu', (event) => {
    const target = event.target as HTMLElement
    // Le nom qu'on tape garde le menu du système.
    if (target.closest('input')) return
    const row = target.closest<HTMLElement>('.notes-folder')
    onMenu(folders.find(({ id }) => id === row?.dataset['folder']) ?? null, event, row ?? root)
  })
  root.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    const all = [...root.querySelectorAll<HTMLElement>('.notes-folder')]
    const index = all.indexOf(document.activeElement as HTMLElement)
    if (step === undefined || index === -1) return
    event.preventDefault()
    all[index + step]?.focus()
  })

  const setText = (row: HTMLElement, name: string, count: number): void => {
    const [, label, counter] = row.children
    if (label && label.textContent !== name) label.textContent = name
    if (counter) counter.textContent = String(count)
    row.title = name
    row.setAttribute('aria-label', `${name}, ${String(count)} note${count > 1 ? 's' : ''}`)
  }

  return {
    update: (nextFolders, notes, current) => {
      folders = nextFolders
      const counts = new Map<string, number>()
      for (const { folderId } of notes) counts.set(folderId, (counts.get(folderId) ?? 0) + 1)
      const wanted = [
        { key: ALL, name: 'Toutes les notes', count: notes.length },
        ...folders.map(({ id, name }) => ({ key: id, name, count: counts.get(id) ?? 0 }))
      ]
      const keys = new Set(wanted.map(({ key }) => key))
      for (const [key, row] of rows) {
        if (keys.has(key)) continue
        row.remove()
        rows.delete(key)
      }
      wanted.forEach(({ key, name, count }, index) => {
        const row = rows.get(key) ?? createRow(key)
        rows.set(key, row)
        setText(row, name, count)
        if (key !== ALL) row.style.setProperty('--color-folder', folderColor(index - 1))
        const isCurrent = key === (current ?? ALL)
        row.classList.toggle('is-current', isCurrent)
        if (isCurrent) row.setAttribute('aria-current', 'true')
        else row.removeAttribute('aria-current')
        const there = root.children[index]
        if (there !== row) root.insertBefore(row, there ?? null)
      })
    },
    rowOf: (id) => rows.get(id) ?? null,
    setTarget: (id) => {
      for (const [key, row] of rows) row.classList.toggle('is-target', key === id)
    },
    gulp: (id) => {
      const row = rows.get(id)
      if (!row) return
      row.classList.remove('is-gulping')
      // Rejoue l'animation si elle n'est pas finie.
      row.getBoundingClientRect()
      row.classList.add('is-gulping')
      row.addEventListener(
        'animationend',
        () => {
          row.classList.remove('is-gulping')
        },
        { once: true }
      )
    },
    askName: (folder) =>
      new Promise((resolve) => {
        const row = folder ? rows.get(folder.id) : null
        const field = document.createElement('div')
        field.className = 'notes-folder notes-folder--naming'
        const input = document.createElement('input')
        input.className = 'notes-folder__input'
        input.maxLength = MAX_FOLDER_NAME_LENGTH
        input.value = folder?.name ?? ''
        input.placeholder = 'Nom du dossier'
        input.setAttribute('aria-label', 'Nom du dossier')
        input.spellcheck = false
        field.append(createFolderDrawing(false), input)
        const index = folder ? folders.indexOf(folder) : folders.length
        field.style.setProperty('--color-folder', folderColor(index))
        if (row) {
          row.after(field)
          row.hidden = true
        } else root.append(field)
        input.focus()
        input.select()
        let isDone = false
        const finish = (name: string | null): void => {
          if (isDone) return
          isDone = true
          if (row) row.hidden = false
          const hadFocus = field.contains(document.activeElement)
          field.remove()
          if (hadFocus) (row ?? rows.get(ALL))?.focus()
          const text = name?.trim() ?? ''
          resolve(text === '' || text === folder?.name ? null : text)
        }
        input.addEventListener('keydown', (event) => {
          event.stopPropagation()
          if (event.key === 'Enter') finish(input.value)
          else if (event.key === 'Escape') finish(null)
        })
        input.addEventListener('blur', () => {
          finish(input.value)
        })
      })
  }
}
