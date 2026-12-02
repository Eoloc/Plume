// Espaces du profil affiché, comme dans Arc :
// - en haut des onglets de la barre latérale, le nom de l'espace affiché,
//   discret (il suit les onglets quand on glisse d'un espace à l'autre,
//   space-swipe.ts). La barre horizontale, déjà chargée, ne l'affiche pas :
//   les pastilles et la teinte du cadre y suffisent ;
// - une pastille par espace, de sa couleur, en bas de la barre latérale (à
//   droite des onglets dans la barre horizontale). Celle de l'espace affiché
//   est pleine, les autres s'effacent ; un clic passe à l'espace (Ctrl+1 à
//   Ctrl+9 au clavier), son nom s'affiche au survol. Avec un seul espace
//   dans le profil, pas de pastilles.

import type { FrameState } from '../shared/ipc'
import { SPACE_COLORS } from '../shared/space-colors'
import { SPACE_SHORTCUT_COUNT, spacesOfProfile } from '../shared/spaces'
import { spaceCommand, withShortcut } from './commands'

export function setupSpaceSwitcher(bar: HTMLElement): void {
  const { commands, frame } = window.plume

  const container = bar.querySelector<HTMLElement>('.bar__spaces')
  const spaceName = bar.querySelector<HTMLElement>('.bar__space-name')
  if (!container || !spaceName) throw new Error('Emplacement des espaces introuvable')

  // Espaces affichés : on ne refait les pastilles que s'ils changent.
  let renderedKey = ''

  const render = ({ spaces: allSpaces, activeProfileId, activeSpaceId }: FrameState): void => {
    const spaces = spacesOfProfile(allSpaces, activeProfileId)
    const key = JSON.stringify([spaces, activeSpaceId])
    if (key === renderedKey) return
    renderedKey = key
    const active = spaces.find(({ id }) => id === activeSpaceId)
    container.hidden = spaces.length < 2
    spaceName.hidden = active === undefined
    spaceName.textContent = active?.name ?? ''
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
