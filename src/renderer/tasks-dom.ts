// Tâches (PLU-135) : de quoi fabriquer la page, et modifier un texte sur
// place. Un texte n'est jamais inséré comme du HTML.

import type { Project, ProjectId } from '../shared/tasks'

export function make<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag)
  element.className = className
  element.append(...children)
  return element
}

export function makeButton(className: string, ...children: (Node | string)[]): HTMLButtonElement {
  const button = make('button', className, ...children)
  button.type = 'button'
  return button
}

const SVG_NS = 'http://www.w3.org/2000/svg'

// La coche, qui se dessine (tasks.css).
export function makeTick(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 12 12')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', 'M2.5 6.4l2.4 2.4 4.7-5.2')
  svg.append(path)
  return svg
}

export function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text
}

// Teinte d'un projet, celle d'un texte discret sans projet.
export function projectColor(projects: readonly Project[], id: ProjectId | null): string {
  const project = projects.find((item) => item.id === id)
  return project ? `var(--color-notes-folder-${String(project.color)})` : 'var(--color-notes-muted)'
}

export interface EditOptions {
  value: string
  label: string
  maxLength: number
  placeholder?: string
  className?: string
}

// Remplace un élément par un champ, le temps de l'écrire. Entrée et quitter le
// champ gardent, Échap abandonne (null). Le clavier revient ensuite d'où il venait.
export function editInPlace(
  target: HTMLElement,
  { value, label, maxLength, placeholder = '', className = '' }: EditOptions,
  done: (text: string | null) => void
): void {
  if (target.nextElementSibling?.matches('.tasks-field')) return
  const field = document.createElement('input')
  field.type = 'text'
  field.className = `tasks-field ${className}`.trim()
  field.value = value
  field.maxLength = maxLength
  field.placeholder = placeholder
  field.autocomplete = 'off'
  field.setAttribute('aria-label', label)
  const origin = document.activeElement
  const wasHidden = target.hidden
  target.hidden = true
  target.after(field)
  field.focus()
  field.select()

  let isOver = false
  const end = (text: string | null, isKeyboard: boolean): void => {
    if (isOver) return
    isOver = true
    field.remove()
    target.hidden = wasHidden
    if (isKeyboard && origin instanceof HTMLElement && origin.isConnected) {
      origin.focus({ preventScroll: true })
    }
    done(text === null || text.trim() === '' ? null : text.trim())
  }
  field.addEventListener('keydown', (event) => {
    // Une lettre accentuée ou un idéogramme en cours de composition.
    if (event.isComposing) return
    if (event.key === 'Enter') end(field.value, true)
    else if (event.key === 'Escape') end(null, true)
    else return
    event.preventDefault()
    event.stopPropagation()
  })
  field.addEventListener('blur', () => {
    end(field.value, false)
  })
}
