// Les projets de Tâches (PLU-135) : leur entrée dans la colonne de gauche, et
// leur ligne dans la journée, avec la prochaine tâche.

import { nextTask, type Project, type TasksState } from '../shared/tasks'
import { make, makeButton, projectColor, setText } from './tasks-dom'
import type { Row } from './tasks-rows'

export interface ProjectRowActions {
  state: () => TasksState
  open: (project: Project) => void
  openMenu: (project: Project, event: MouseEvent, from: HTMLElement) => void
}

function wire(button: HTMLElement, project: () => Project, actions: ProjectRowActions): void {
  button.addEventListener('click', () => {
    actions.open(project())
  })
  button.addEventListener('contextmenu', (event) => {
    actions.openMenu(project(), event, button)
  })
}

export function createProjectEntry(
  first: Project,
  actions: ProjectRowActions,
  isCurrent: (project: Project) => boolean
): Row<Project> {
  let project = first
  const name = make('span', 'tasks-entry__name')
  const count = make('span', 'tasks-entry__count')
  const button = makeButton('tasks-entry', make('span', 'tasks-dot'), name, count)
  wire(button, () => project, actions)
  return {
    element: button,
    update: (next) => {
      project = next
      const { projects, tasks } = actions.state()
      const left = tasks.filter(({ projectId, isDone }) => projectId === project.id && !isDone)
      button.style.setProperty('--color-project', projectColor(projects, project.id))
      button.title = project.name
      button.classList.toggle('is-current', isCurrent(project))
      if (project.isFinished) delete button.dataset['drop']
      else button.dataset['drop'] = `project:${project.id}`
      setText(name, project.name)
      setText(count, left.length === 0 ? '' : String(left.length))
    }
  }
}

export function createProjectRow(first: Project, actions: ProjectRowActions): Row<Project> {
  let project = first
  const name = make('span', 'tasks-project__name')
  const next = make('span', 'tasks-project__next')
  const text = make('span', 'tasks-project__text', name, next)
  const button = makeButton('tasks-project', make('span', 'tasks-dot'), text)
  wire(button, () => project, actions)
  return {
    element: button,
    update: (item) => {
      project = item
      const { projects, tasks } = actions.state()
      const task = nextTask(tasks, project.id)
      button.style.setProperty('--color-project', projectColor(projects, project.id))
      setText(name, project.name)
      setText(next, task ? `Ensuite\u00a0: ${lowerFirst(task.text)}` : 'Rien en attente')
    }
  }
}

// « Réserver le train » devient « réserver le train » ; un sigle reste (« TVA »).
function lowerFirst(text: string): string {
  return /^\p{Lu}\p{Lu}/u.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1)
}
