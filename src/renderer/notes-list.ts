// Notes (PLU-131) : la liste, par date. Chaque ligne garde son élément d'une
// mise à jour à l'autre : ce qui change de place glisse jusqu'à la nouvelle, la
// sélection glisse d'une note à l'autre, et le petit ciel n'est dessiné
// qu'une fois.

import {
  hourOf,
  noteGroup,
  noteWhen,
  type NoteFolder,
  type NoteId,
  type NoteSummary
} from '../shared/notes'
import { duration, pose } from './notes-motion'
import { folderColor } from './notes-rail'
import { seedOf, type NoteThumbnails } from './notes-sky'
import { prefersReducedMotion } from './sky'

interface Row {
  element: HTMLButtonElement
  canvas: HTMLCanvasElement
  title: HTMLElement
  line: HTMLElement
  dot: HTMLElement
}

export interface NotesListOptions {
  root: HTMLElement
  // Défile ; les vignettes ne sont dessinées que dedans.
  thumbnails: NoteThumbnails
  onOpen: (id: NoteId) => void
  onMenu: (id: NoteId, event: MouseEvent, from: HTMLElement) => void
  onRemove: (id: NoteId) => void
  onGrab: (id: NoteId, row: HTMLElement, event: PointerEvent) => void
}

export interface NotesListView {
  notes: readonly NoteSummary[]
  folders: readonly NoteFolder[]
  current: NoteId | null
  // Pastille du dossier : inutile dans un dossier.
  isAll: boolean
}

export interface NotesList {
  update: (view: NotesListView) => void
  // Titre en train d'être tapé.
  setTitle: (id: NoteId, title: string) => void
  setHeld: (id: NoteId | null) => void
  rowOf: (id: NoteId) => HTMLElement | null
}

// Au-delà, ce qui change de place ne glisse plus : on ne le verrait pas.
const MAX_GLIDING = 40

export function setupNotesList(options: NotesListOptions): NotesList {
  const { root, thumbnails, onOpen, onMenu, onRemove, onGrab } = options
  const rows = new Map<NoteId, Row>()
  const headings = new Map<string, HTMLElement>()
  const highlight = document.createElement('div')
  highlight.className = 'notes-list__highlight'
  highlight.setAttribute('aria-hidden', 'true')
  root.append(highlight)
  let selected: NoteId | null = null

  const createRow = ({ id, created }: NoteSummary): Row => {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = 'note-row'
    element.dataset['note'] = id
    const thumbnail = document.createElement('span')
    thumbnail.className = 'note-row__sky'
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    thumbnail.append(canvas)
    const text = document.createElement('span')
    text.className = 'note-row__text'
    const title = document.createElement('span')
    title.className = 'note-row__title'
    const line = document.createElement('span')
    line.className = 'note-row__line'
    text.append(title, line)
    const dot = document.createElement('span')
    dot.className = 'note-row__dot'
    element.append(thumbnail, text, dot)
    thumbnails.add(canvas, element, hourOf(created), seedOf(id))
    element.addEventListener('click', () => {
      onOpen(id)
    })
    element.addEventListener('pointerdown', (event) => {
      if (event.button === 0) onGrab(id, element, event)
    })
    // La souris qui tient une note ne choisit pas de texte ni d'image.
    element.addEventListener('dragstart', (event) => {
      event.preventDefault()
    })
    return { element, canvas, title, line, dot }
  }

  root.addEventListener('contextmenu', (event) => {
    const row = (event.target as Element).closest<HTMLElement>('.note-row')
    if (row) onMenu(row.dataset['note'] ?? '', event, row)
    else event.preventDefault()
  })
  root.addEventListener('keydown', (event) => {
    const all = [...root.querySelectorAll<HTMLElement>('.note-row')]
    const index = all.indexOf(document.activeElement as HTMLElement)
    const row = all[index]
    if (!row) return
    if (event.key === 'Delete') {
      event.preventDefault()
      onRemove(row.dataset['note'] ?? '')
      return
    }
    const to = {
      ArrowDown: index + 1,
      ArrowUp: Math.max(0, index - 1),
      Home: 0,
      End: all.length - 1
    }[event.key]
    const next = to === undefined ? undefined : all[to]
    if (to === undefined) return
    event.preventDefault()
    if (!next || next === row) return
    next.focus()
    onOpen(next.dataset['note'] ?? '')
  })

  const setText = (element: HTMLElement, text: string): void => {
    if (element.textContent !== text) element.textContent = text
  }

  const placeHighlight = (isGliding: boolean): void => {
    const row = selected === null ? undefined : rows.get(selected)?.element
    if (!row) {
      highlight.classList.remove('is-shown')
      return
    }
    const isFirst = !highlight.classList.contains('is-shown') || !isGliding
    if (isFirst) highlight.style.transition = 'none'
    highlight.style.transform = `translateY(${String(row.offsetTop)}px)`
    highlight.style.height = `${String(row.offsetHeight)}px`
    highlight.classList.add('is-shown')
    if (isFirst) {
      highlight.getBoundingClientRect()
      highlight.style.transition = ''
    }
  }
  new ResizeObserver(() => {
    placeHighlight(false)
  }).observe(root)

  return {
    update: ({ notes, folders, current, isAll }) => {
      const now = Date.now()
      const folderIndex = new Map(folders.map(({ id }, index) => [id, index]))
      const isFirst = rows.size === 0
      const wanted: HTMLElement[] = []
      const fresh = new Set<HTMLElement>()
      const kept = new Set(notes.map(({ id }) => id))
      const keptHeadings = new Set<string>()
      let group = ''
      for (const note of notes) {
        const name = noteGroup(note.modified, now)
        if (name !== group) {
          group = name
          keptHeadings.add(name)
          let heading = headings.get(name)
          if (!heading) {
            heading = document.createElement('h2')
            heading.className = 'notes-list__group'
            heading.textContent = name
            headings.set(name, heading)
          }
          wanted.push(heading)
        }
        let row = rows.get(note.id)
        if (!row) {
          row = createRow(note)
          rows.set(note.id, row)
          fresh.add(row.element)
        }
        const isCurrent = note.id === current
        row.element.classList.toggle('is-current', isCurrent)
        if (isCurrent) row.element.setAttribute('aria-current', 'true')
        else row.element.removeAttribute('aria-current')
        setText(row.title, note.title === '' ? 'Sans titre' : note.title)
        const excerpt = note.excerpt === '' ? 'Rien d’autre' : note.excerpt
        setText(row.line, `${noteWhen(note.modified, now)} · ${excerpt}`)
        const color = isAll ? folderIndex.get(note.folderId) : undefined
        row.dot.hidden = color === undefined
        if (color !== undefined) row.dot.style.setProperty('--color-folder', folderColor(color))
        wanted.push(row.element)
      }

      const before = [...root.children].filter((element) => element !== highlight)
      const isSameOrder =
        before.length === wanted.length && wanted.every((element, i) => element === before[i])
      const isGliding = !isFirst && !isSameOrder && !prefersReducedMotion()
      // Places d'avant, lues d'un coup.
      const tops = new Map<Element, number>()
      if (isGliding) for (const e of before) tops.set(e, (e as HTMLElement).offsetTop)

      if (!isSameOrder) {
        for (const [id, row] of rows) {
          if (kept.has(id)) continue
          row.element.remove()
          thumbnails.remove(row.canvas)
          rows.delete(id)
        }
        for (const [name, heading] of headings) if (!keptHeadings.has(name)) heading.remove()
        wanted.forEach((element, index) => {
          const there = root.children[index + 1]
          if (there !== element) root.insertBefore(element, there ?? null)
        })
      }
      if (isFirst) root.classList.add('is-arriving')
      if (isGliding) {
        root.classList.remove('is-arriving')
        const view = root.parentElement ?? root
        const seen = wanted
          .filter(
            ({ offsetTop, offsetHeight }) =>
              offsetTop + offsetHeight > view.scrollTop &&
              offsetTop < view.scrollTop + view.clientHeight
          )
          .slice(0, MAX_GLIDING)
          .map((element) => ({ element, top: element.offsetTop, from: tops.get(element) }))
        for (const { element, top, from } of seen) {
          if (from === undefined && fresh.has(element)) {
            element.animate(
              [
                { opacity: 0, transform: 'translateY(-10px)' },
                { opacity: 1, transform: 'none' }
              ],
              { duration: duration('--duree-moyen'), easing: pose() }
            )
          } else if (from !== undefined && Math.abs(from - top) > 1) {
            element.animate(
              [{ transform: `translateY(${String(from - top)}px)` }, { transform: 'none' }],
              { duration: duration('--duree-long'), easing: pose() }
            )
          }
        }
      }
      const isOther = selected !== current
      selected = current
      placeHighlight(!isFirst)
      if (isOther && current !== null) {
        rows.get(current)?.element.scrollIntoView({ block: 'nearest' })
      }
    },
    setTitle: (id, title) => {
      const row = rows.get(id)
      if (row) setText(row.title, title.trim() === '' ? 'Sans titre' : title)
    },
    setHeld: (id) => {
      for (const [key, { element }] of rows) element.classList.toggle('is-held', key === id)
    },
    rowOf: (id) => rows.get(id)?.element ?? null
  }
}
