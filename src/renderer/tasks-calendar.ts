// Choisir une date (PLU-135), au-delà de la semaine affichée : un petit mois,
// à la souris ou au clavier (flèches, Page haut et bas, Entrée, Échap).

import { addDays, dayTitle, monthLabel, weekdayIndex, weekOf, type Day } from '../shared/tasks-days'
import { weekDays } from '../shared/tasks'
import { createIcon } from './icons'
import { make, makeButton, setText } from './tasks-dom'

export interface Calendar {
  open: (from: HTMLElement, day: Day | null, today: Day, pick: (day: Day | null) => void) => void
}

const EDGE = 8
const WEEKS = 6

const monthOf = (day: Day): string => day.slice(0, 7)

// Même jour, un mois plus loin (le 31 devient le 30, ou le 28).
function addMonth(day: Day, count: 1 | -1): Day {
  const first = addDays(`${monthOf(day)}-01`, count === 1 ? 31 : -1)
  const start = `${monthOf(first)}-01`
  const wanted = addDays(start, Number(day.slice(8)) - 1)
  return monthOf(wanted) === monthOf(start) ? wanted : addDays(`${monthOf(wanted)}-01`, -1)
}

export function setupCalendar(): Calendar {
  const box = make('div', 'tasks-calendar')
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-label', 'Choisir une date')
  box.hidden = true
  const month = make('span', '')
  month.setAttribute('aria-live', 'polite')
  const before = makeButton('tasks-plus', createIcon('chevron-left'))
  before.title = 'Mois d’avant'
  const after = makeButton('tasks-plus', createIcon('chevron-right'))
  after.title = 'Mois d’après'
  const tools = make('span', 'tasks-heading__tools', before, after)
  const grid = make('div', 'tasks-calendar__days')
  for (const name of ['lu', 'ma', 'me', 'je', 've', 'sa', 'di']) {
    const label = make('span', 'tasks-calendar__name', name)
    label.setAttribute('aria-hidden', 'true')
    grid.append(label)
  }
  const cells = Array.from({ length: WEEKS * 7 }, () => makeButton('tasks-calendar__day'))
  grid.append(...cells)
  const none = makeButton('notes-link', 'Un jour, sans date')
  box.append(
    make('div', 'tasks-calendar__head', month, tools),
    grid,
    make('div', 'tasks-calendar__foot', none)
  )
  document.body.append(box)

  let origin: HTMLElement | null = null
  let onPick: ((day: Day | null) => void) | null = null
  let today: Day = '2026-01-01'
  let chosen: Day | null = null
  // Jour où est le clavier : son mois est affiché.
  let current: Day = today

  const close = (isFocusBack: boolean): void => {
    if (box.hidden || box.classList.contains('is-leaving')) return
    onPick = null
    if (isFocusBack && origin?.isConnected) origin.focus({ preventScroll: true })
    box.classList.add('is-leaving')
    box.inert = true
    void Promise.allSettled(box.getAnimations().map(({ finished }) => finished)).then(() => {
      if (box.classList.contains('is-leaving')) box.hidden = true
      box.classList.remove('is-leaving')
      box.inert = false
    })
  }
  const pick = (day: Day | null): void => {
    const run = onPick
    close(true)
    run?.(day)
  }

  const draw = (): void => {
    setText(month, monthLabel(current))
    const days = Array.from({ length: WEEKS }, (_, i) =>
      weekDays(addDays(weekOf(`${monthOf(current)}-01`), i * 7))
    ).flat()
    cells.forEach((cell, i) => {
      const day = days[i] ?? current
      cell.dataset['day'] = day
      setText(cell, String(Number(day.slice(8))))
      cell.setAttribute('aria-label', dayTitle(day, today))
      cell.disabled = day < today
      cell.tabIndex = day === current ? 0 : -1
      cell.classList.toggle('is-outside', monthOf(day) !== monthOf(current))
      cell.classList.toggle('is-today', day === today)
      cell.classList.toggle('is-current', day === chosen)
      if (day === chosen) cell.setAttribute('aria-current', 'date')
      else cell.removeAttribute('aria-current')
    })
    before.disabled = monthOf(current) <= monthOf(today)
  }
  const go = (day: Day, isFocused = true): void => {
    current = day < today ? today : day
    draw()
    if (isFocused) cells.find((cell) => cell.dataset['day'] === current)?.focus()
  }

  for (const cell of cells) {
    cell.addEventListener('click', () => {
      pick(cell.dataset['day'] ?? null)
    })
  }
  none.addEventListener('click', () => {
    pick(null)
  })
  before.addEventListener('click', () => {
    go(addMonth(current, -1), false)
  })
  after.addEventListener('click', () => {
    go(addMonth(current, 1), false)
  })
  box.addEventListener('keydown', (event) => {
    const isInGrid =
      event.target instanceof HTMLElement && event.target.dataset['day'] !== undefined
    const steps: Record<string, Day> = {
      ArrowLeft: addDays(current, -1),
      ArrowRight: addDays(current, 1),
      ArrowUp: addDays(current, -7),
      ArrowDown: addDays(current, 7),
      Home: addDays(current, -weekdayIndex(current)),
      End: addDays(current, 6 - weekdayIndex(current)),
      PageUp: addMonth(current, -1),
      PageDown: addMonth(current, 1)
    }
    const target = isInGrid ? steps[event.key] : undefined
    if (target !== undefined) go(target)
    else if (event.key === 'Escape') close(true)
    else if (event.key === 'Tab') {
      // Le clavier reste dans le calendrier tant qu'il est ouvert.
      const all = [...box.querySelectorAll<HTMLElement>('button:not(:disabled)')].filter(
        ({ tabIndex }) => tabIndex === 0
      )
      const index = all.indexOf(document.activeElement as HTMLElement)
      all.at((index + (event.shiftKey ? -1 : 1)) % all.length)?.focus()
    } else return
    event.preventDefault()
    event.stopPropagation()
  })
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!box.contains(event.target as Node)) close(false)
    },
    true
  )
  for (const type of ['blur', 'resize']) {
    window.addEventListener(type, () => {
      close(false)
    })
  }

  return {
    open: (from, day, now, run) => {
      box.classList.remove('is-leaving')
      box.inert = false
      origin = from
      onPick = run
      today = now
      chosen = day
      current = day === null || day < now ? now : day
      draw()
      box.hidden = false
      const place = from.getBoundingClientRect()
      const left = Math.min(place.left, window.innerWidth - box.offsetWidth - EDGE)
      const below = place.bottom + 6
      const isAbove = below + box.offsetHeight + EDGE > window.innerHeight
      const top = isAbove ? place.top - box.offsetHeight - 6 : below
      box.style.left = `${String(Math.max(EDGE, left))}px`
      box.style.top = `${String(Math.max(EDGE, top))}px`
      box.style.transformOrigin = `${String(place.left - left)}px ${isAbove ? '100%' : '0'}`
      go(current)
    }
  }
}
