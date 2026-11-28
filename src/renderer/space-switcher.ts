// Espaces de la barre, comme dans Arc : une pastille par espace, de sa
// couleur, en bas de la barre latérale (à droite des onglets dans la barre
// horizontale). Celle de l'espace affiché est pleine, les autres s'effacent ;
// un clic passe à l'espace (Ctrl+1 à Ctrl+9 au clavier). Avec un seul espace,
// rien ne s'affiche.

import type { FrameState } from '../shared/ipc'
import { SPACE_COLORS } from '../shared/space-colors'
import { SPACE_SHORTCUT_COUNT } from '../shared/spaces'
import { spaceCommand, withShortcut } from './commands'

export function setupSpaceSwitcher(bar: HTMLElement): void {
  const { commands, frame } = window.plume

  const container = bar.querySelector<HTMLElement>('.bar__spaces')
  if (!container) throw new Error('Emplacement des espaces introuvable')

  // Espaces affichés : on ne refait les pastilles que s'ils changent.
  let renderedKey = ''

  const render = ({ spaces, activeSpaceId }: FrameState): void => {
    const key = JSON.stringify([spaces, activeSpaceId])
    if (key === renderedKey) return
    renderedKey = key
    container.hidden = spaces.length < 2
    container.replaceChildren(
      ...spaces.map((space, position) => {
        const button = document.createElement('button')
        button.className = 'space-dot'
        button.type = 'button'
        button.tabIndex = -1
        button.dataset['spaceId'] = String(space.id)
        button.setAttribute('role', 'tab')
        const isActive = space.id === activeSpaceId
        button.classList.toggle('is-active', isActive)
        button.setAttribute('aria-selected', String(isActive))
        button.setAttribute('aria-label', space.name)
        const command = position < SPACE_SHORTCUT_COUNT ? spaceCommand(position) : null
        button.title = command ? withShortcut(space.name, command) : space.name
        button.style.setProperty('--space-swatch', SPACE_COLORS[space.color].swatch)
        return button
      })
    )
  }

  // L'espace s'affiche dès l'appui du bouton, comme un onglet.
  container.addEventListener('mousedown', (event) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return
    const button = event.target.closest<HTMLElement>('.space-dot')
    const id = button?.dataset['spaceId']
    if (id !== undefined && !button?.classList.contains('is-active')) {
      commands.run('space.activate', Number(id))
    }
  })

  frame.onStateChange(render)
  void frame.getState().then(render)
}
