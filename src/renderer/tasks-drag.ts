// Glisser une tâche (PLU-135) sur un jour, un projet ou un objectif de la
// semaine. Chaque endroit où la poser porte data-drop : « day:2026-12-26 »
// (« day: » pour un jour, sans date), « project:… », « goal:… ». S'attarder sur
// une flèche de la semaine (data-turn) la tourne, sans lâcher la tâche.

import type { TaskId } from '../shared/tasks'

const TURN_DELAY_MS = 600

export type DropTarget =
  | { kind: 'day'; day: string | null }
  | { kind: 'project'; id: string }
  | { kind: 'goal'; id: string }

export function readDropTarget(value: string | undefined): DropTarget | null {
  const [, kind, id] = /^(day|project|goal):(.*)$/.exec(value ?? '') ?? []
  if (kind === undefined || id === undefined) return null
  if (kind === 'day') return { kind, day: id === '' ? null : id }
  return id === '' ? null : { kind: kind as 'project' | 'goal', id }
}

export function setupTasksDrag(drop: (id: TaskId, target: DropTarget) => void): void {
  let held: { id: TaskId; row: HTMLElement } | null = null
  let over: HTMLElement | null = null
  let turning: { button: HTMLElement; timer: ReturnType<typeof setInterval> } | null = null

  const aim = (element: HTMLElement | null): void => {
    if (element === over) return
    over?.classList.remove('is-target')
    over = element
    over?.classList.add('is-target')
  }
  const turn = (button: HTMLElement | null): void => {
    if (button === (turning?.button ?? null)) return
    if (turning) clearInterval(turning.timer)
    turning = button && {
      button,
      timer: setInterval(() => {
        button.click()
      }, TURN_DELAY_MS)
    }
  }
  const end = (): void => {
    held?.row.classList.remove('is-held')
    held = null
    aim(null)
    turn(null)
  }
  const under = (event: DragEvent, selector: string): HTMLElement | null =>
    event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null

  document.addEventListener('dragstart', (event) => {
    const row = under(event, '[data-task]')
    const id = row?.dataset['task']
    if (!row || id === undefined || !event.dataTransfer) {
      event.preventDefault()
      return
    }
    held = { id, row }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', row.querySelector('.task__text')?.textContent ?? '')
    // L'image sous la souris est prise avant que la ligne ne s'efface.
    requestAnimationFrame(() => {
      held?.row.classList.add('is-held')
    })
  })
  document.addEventListener('dragover', (event) => {
    if (!held) return
    const target = under(event, '[data-drop]')
    aim(target)
    turn(under(event, '[data-turn]'))
    if (!target || !event.dataTransfer) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  })
  document.addEventListener('drop', (event) => {
    if (!held) return
    const target = readDropTarget(under(event, '[data-drop]')?.dataset['drop'])
    const { id } = held
    event.preventDefault()
    end()
    if (target) drop(id, target)
  })
  document.addEventListener('dragend', end)
  // La souris sort de la page.
  document.addEventListener('dragleave', (event) => {
    if (event.relatedTarget === null) {
      aim(null)
      turn(null)
    }
  })
}
