// Les objectifs de Tâches (PLU-135) : ceux du jour, un anneau et une ligne en
// grand ; ceux de la semaine, avec la barre qui avance quand leurs tâches se
// cochent. Un double clic ou F2 modifie, Suppr supprime, un clic droit propose
// les deux.

import { goalProgress, MAX_TASK_LENGTH, type Goal, type TasksState } from '../shared/tasks'
import { editInPlace, make, makeButton, projectColor, setText } from './tasks-dom'
import type { Row } from './tasks-rows'

export interface GoalRowActions {
  state: () => TasksState
  check: (goal: Goal, ring: HTMLElement) => void
  write: (goal: Goal, text: string) => void
  remove: (goal: Goal) => void
  openMenu: (goal: Goal, event: MouseEvent, from: HTMLElement, edit: () => void) => void
}

// Ce que les deux partagent : modifier, supprimer, le menu.
function wire(
  row: HTMLElement,
  text: HTMLElement,
  className: string,
  goal: () => Goal,
  from: () => HTMLElement,
  actions: GoalRowActions
): void {
  const edit = (): void => {
    const base = goal()
    const options = {
      value: base.text,
      label: 'Texte de l’objectif',
      maxLength: MAX_TASK_LENGTH,
      className
    }
    editInPlace(text, options, (value) => {
      if (value !== null && value !== base.text) actions.write(base, value)
    })
  }
  text.addEventListener('dblclick', edit)
  row.addEventListener('contextmenu', (event) => {
    if (event.target instanceof HTMLInputElement) return
    actions.openMenu(goal(), event, from(), edit)
  })
  row.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement) return
    if (event.key === 'F2') edit()
    else if (event.key === 'Delete') actions.remove(goal())
    else return
    event.preventDefault()
  })
}

function describeRing(ring: HTMLElement, goal: Goal): void {
  ring.setAttribute('aria-pressed', String(goal.isDone))
  const label = goal.isDone ? 'Reprendre l’objectif' : 'Objectif atteint'
  ring.setAttribute('aria-label', `${label}\u00a0: ${goal.text}`)
}

export function createDayGoal(first: Goal, actions: GoalRowActions): Row<Goal> {
  let goal = first
  const ring = makeButton('tasks-goal__ring')
  const words = make('span', 'tasks-strike')
  const text = make('span', 'tasks-goal__text', words)
  const row = make('div', 'tasks-goal', ring, text)
  ring.addEventListener('click', () => {
    actions.check(goal, ring)
  })
  wire(
    row,
    text,
    'tasks-goal__text',
    () => goal,
    () => ring,
    actions
  )
  return {
    element: row,
    update: (next) => {
      goal = next
      row.classList.toggle('is-done', goal.isDone)
      describeRing(ring, goal)
      setText(words, goal.text)
    }
  }
}

export function createWeekGoal(first: Goal, actions: GoalRowActions): Row<Goal> {
  let goal = first
  const text = make('span', 'tasks-aim__text')
  const count = make('span', 'tasks-aim__count')
  // Sans tâche dedans, il se coche lui-même.
  const ring = makeButton('tasks-goal__ring tasks-aim__ring')
  const line = make('div', 'tasks-aim__line', text, count, ring)
  const fill = make('span', 'tasks-aim__fill')
  const bar = make('div', 'tasks-aim__bar', fill)
  bar.setAttribute('role', 'progressbar')
  const row = make('div', 'tasks-aim', line, bar)
  row.tabIndex = 0
  row.dataset['drop'] = `goal:${first.id}`
  ring.addEventListener('click', () => {
    actions.check(goal, ring)
  })
  wire(
    row,
    text,
    '',
    () => goal,
    () => row,
    actions
  )
  return {
    element: row,
    update: (next) => {
      goal = next
      const { projects, tasks } = actions.state()
      const { done, total } = goalProgress(goal, tasks)
      const project = tasks.find(({ goalId }) => goalId === goal.id)?.projectId ?? null
      const part = total === 0 ? done : done / total
      row.classList.toggle('is-done', part === 1)
      row.style.setProperty(
        '--color-project',
        project === null ? 'var(--color-accent)' : projectColor(projects, project)
      )
      setText(text, goal.text)
      const progress = part === 1 ? 'Fait' : `${String(done)} sur ${String(total)}`
      setText(count, total === 0 ? '' : progress)
      ring.hidden = total > 0
      describeRing(ring, goal)
      fill.style.transform = `scaleX(${String(part)})`
      bar.setAttribute('aria-label', goal.text)
      bar.setAttribute('aria-valuenow', String(Math.round(part * 100)))
      bar.setAttribute('aria-valuetext', total === 0 && part === 0 ? 'Pas encore' : progress)
    }
  }
}
