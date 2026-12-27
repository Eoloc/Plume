// Une tâche à l'écran (PLU-135) : sa coche, son texte, et à droite son projet
// (dans la journée) ou son jour (dans un projet). Un double clic ou F2 la
// modifie, Suppr la supprime, un clic droit (ou la touche Menu) montre le reste.

import { MAX_TASK_LENGTH, shownDay, sinceLabel, type Task, type TasksState } from '../shared/tasks'
import { addDays, capitalize, dayLabel, weekdayName } from '../shared/tasks-days'
import { editInPlace, make, makeButton, makeTick, projectColor, setText } from './tasks-dom'
import type { Row } from './tasks-rows'

export interface TaskRowActions {
  state: () => TasksState
  check: (task: Task, button: HTMLElement) => void
  write: (task: Task, text: string) => void
  remove: (task: Task) => void
  postpone: (task: Task) => void
  // Le jour suivant dans la ronde : un jour, aujourd'hui, demain, après-demain.
  turnDay: (task: Task) => void
  openProject: (id: string) => void
  openMenu: (task: Task, event: MouseEvent, from: HTMLElement, edit: () => void) => void
}

export function createTaskRow(
  first: Task,
  actions: TaskRowActions,
  kind: 'day' | 'project'
): Row<Task> {
  let task = first
  const row = make('div', 'task')
  row.setAttribute('role', 'listitem')
  row.draggable = true
  row.dataset['task'] = first.id
  const check = makeButton('task__check', makeTick())
  check.setAttribute('aria-keyshortcuts', 'F2 Delete')
  const words = make('span', 'tasks-strike')
  const text = make('span', 'task__text', words)
  const since = make('span', 'task__since')
  row.append(check, text, since)

  const tomorrow = makeButton('task__tomorrow', 'Demain')
  const sourceName = make('span', 'task__source-name')
  const source = makeButton('task__source', make('span', 'tasks-dot'), sourceName)
  const day = makeButton('task__day')
  if (kind === 'day') row.append(tomorrow, source)
  else row.append(day)

  const edit = (): void => {
    row.draggable = false
    const { text: base } = task
    const label = 'Texte de la tâche'
    editInPlace(text, { value: base, label, maxLength: MAX_TASK_LENGTH }, (value) => {
      row.draggable = true
      if (value !== null && value !== base) actions.write({ ...task, text: base }, value)
    })
  }
  check.addEventListener('click', () => {
    actions.check(task, check)
  })
  text.addEventListener('dblclick', edit)
  tomorrow.addEventListener('click', () => {
    actions.postpone(task)
  })
  source.addEventListener('click', () => {
    actions.openProject(task.projectId)
  })
  day.addEventListener('click', () => {
    actions.turnDay(task)
  })
  row.addEventListener('contextmenu', (event) => {
    if (event.target instanceof HTMLInputElement) return
    actions.openMenu(task, event, check, edit)
  })
  row.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement) return
    if (event.key === 'F2') edit()
    else if (event.key === 'Delete') actions.remove(task)
    else return
    event.preventDefault()
  })

  return {
    element: row,
    update: (next) => {
      task = next
      const { today, projects } = actions.state()
      const project = projects.find(({ id }) => id === task.projectId)
      row.style.setProperty('--color-project', projectColor(projects, task.projectId))
      row.classList.toggle('is-done', task.isDone)
      check.setAttribute('aria-pressed', String(task.isDone))
      check.setAttribute(
        'aria-label',
        `${task.isDone ? 'Remettre à faire' : 'Fait'}\u00a0: ${task.text}`
      )
      setText(words, task.text)
      const label = sinceLabel(task, today, weekdayName)
      setText(since, label)
      since.hidden = label === ''
      tomorrow.hidden = task.isDone || shownDay(task, today) === addDays(today, 1)
      tomorrow.setAttribute('aria-label', `Reporter à demain\u00a0: ${task.text}`)
      setText(sourceName, project?.name ?? 'Sans projet')
      source.disabled = !project
      source.title = project ? `Ouvrir ${project.name}` : ''
      const isToday = task.day !== null && !task.isDone && task.day <= today
      setText(day, capitalize(isToday ? 'aujourd’hui' : dayLabel(task.day, today)))
      day.classList.toggle('is-today', isToday)
      day.title = 'Changer de jour (clic droit\u00a0: choisir une date)'
    }
  }
}
