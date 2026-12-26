// La semaine de Tâches (PLU-135) : sept jours, avec un point par tâche à faire.
// Un clic montre le jour ; une tâche lâchée dessus y va. Les flèches
// d'à côté tournent la semaine, qui glisse de leur côté.

import { shownDay, weekDays, type Task, type TasksState } from '../shared/tasks'
import { dayTitle, weekdayName, weekLabel, type Day } from '../shared/tasks-days'
import { duration, pose, token } from './notes-motion'
import { make, makeButton, projectColor, setText } from './tasks-dom'

const MAX_DOTS = 4

export interface TasksWeek {
  update: (monday: Day, current: Day, state: TasksState, tasks: readonly Task[]) => void
}

export function setupTasksWeek(
  list: HTMLElement,
  name: HTMLElement,
  openDay: (day: Day) => void
): TasksWeek {
  const cells = Array.from({ length: 7 }, () => {
    const label = make('span', 'tasks-weekday__name')
    const number = make('span', 'tasks-weekday__number')
    const dots = make('span', 'tasks-weekday__dots')
    const button = makeButton('tasks-weekday', label, number, dots)
    button.addEventListener('click', () => {
      openDay(button.dataset['day'] ?? '')
    })
    return { button, label, number, dots }
  })
  list.append(...cells.map(({ button }) => button))
  // Les flèches du clavier vont d'un jour à l'autre.
  list.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    const index = cells.findIndex(({ button }) => button === document.activeElement)
    if (step === undefined || index === -1) return
    cells[index + step]?.button.focus()
    event.preventDefault()
  })
  let shown: Day | null = null

  return {
    update: (monday, current, state, tasks) => {
      const { today, projects } = state
      weekDays(monday).forEach((day, i) => {
        const cell = cells[i]
        if (!cell) return
        const { button, label, number, dots } = cell
        const left = tasks.filter((task) => !task.isDone && shownDay(task, today) === day)
        button.dataset['day'] = day
        // Rien ne se pose sur un jour passé.
        if (day < today) delete button.dataset['drop']
        else button.dataset['drop'] = `day:${day}`
        button.classList.toggle('is-current', day === current)
        button.classList.toggle('is-today', day === today)
        if (day === current) button.setAttribute('aria-current', 'date')
        else button.removeAttribute('aria-current')
        const count = left.length === 0 ? '' : `, ${String(left.length)} à faire`
        button.setAttribute('aria-label', `${dayTitle(day, today)}${count}`)
        setText(label, weekdayName(day).slice(0, 3))
        setText(number, String(Number(day.slice(8))))
        dots.replaceChildren(
          ...left.slice(0, MAX_DOTS).map((task) => {
            const dot = make('span', 'tasks-dot')
            dot.style.setProperty('--color-project', projectColor(projects, task.projectId))
            return dot
          })
        )
      })
      setText(name, weekLabel(monday, today))
      name.title = monday <= today && today < (weekDays(monday)[6] ?? '') ? '' : 'Cette semaine'
      if (shown !== null && shown !== monday) {
        const side = shown < monday ? '' : '-'
        list.animate(
          [
            { opacity: 0, transform: `translateX(${side}${token('--tasks-week-turn-offset')})` },
            { opacity: 1, transform: 'none' }
          ],
          { duration: duration('--duree-moyen'), easing: pose() }
        )
      }
      shown = monday
    }
  }
}
