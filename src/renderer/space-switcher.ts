// Espaces du profil affiché, comme dans Arc :
// - en haut des onglets de la barre latérale, le nom de l'espace affiché,
//   discret (il suit les onglets quand on glisse d'un espace à l'autre,
//   space-swipe.ts). La barre horizontale, déjà chargée, ne l'affiche pas :
//   les pastilles et la teinte du cadre y suffisent ;
// - une pastille par espace, de sa couleur, en bas de la barre latérale (à
//   droite des onglets dans la barre horizontale). Celle de l'espace affiché
//   est pleine, les autres s'effacent ; un clic passe à l'espace (Ctrl+1 à
//   Ctrl+9 au clavier), son nom s'affiche au survol. Avec un seul espace
//   dans le profil, pas de pastilles. Un onglet glissé sur la pastille d'un
//   autre espace y part (space-drop-target.ts, PLU-106).
//
// Espace protégé (PLU-93, src/shared/tab-sleep.ts) : un petit cadenas suit
// son nom (atténué : onglets jamais rangés ; net : jamais mis en veille non
// plus), et sa pastille porte un anneau (fin, puis épais). Un clic droit sur le nom ou
// sur une pastille ouvre le menu de l'espace (space.menu), pour le protéger.

import type { FrameState } from '../shared/ipc'
import { SPACE_COLORS } from '../shared/space-colors'
import { SPACE_SHORTCUT_COUNT, spacesOfProfile, type SpaceId } from '../shared/spaces'
import type { SpaceProtection } from '../shared/tab-sleep'
import { spaceCommand, withShortcut } from './commands'

// Ce que dit l'infobulle d'un espace protégé.
const PROTECTION_NOTES: Readonly<Record<SpaceProtection, string | null>> = {
  normal: null,
  noTidy: 'Onglets jamais rangés',
  noSleep: 'Onglets jamais mis en veille ni rangés'
}

function withProtection(name: string, protection: SpaceProtection): string {
  const note = PROTECTION_NOTES[protection]
  return note === null ? name : `${name} · ${note}`
}

export function setupSpaceSwitcher(bar: HTMLElement): void {
  const { commands, frame } = window.plume

  const container = bar.querySelector<HTMLElement>('.bar__spaces')
  const spaceName = bar.querySelector<HTMLElement>('.bar__space-name')
  if (!container || !spaceName) throw new Error('Emplacement des espaces introuvable')

  // Espaces affichés : on ne refait les pastilles que s'ils changent.
  let renderedKey = ''
  let activeSpaceId: SpaceId | null = null

  const render = ({ spaces: allSpaces, activeProfileId, ...state }: FrameState): void => {
    const spaces = spacesOfProfile(allSpaces, activeProfileId)
    const key = JSON.stringify([spaces, state.activeSpaceId])
    if (key === renderedKey) return
    renderedKey = key
    activeSpaceId = state.activeSpaceId
    const active = spaces.find(({ id }) => id === activeSpaceId)
    container.hidden = spaces.length < 2
    spaceName.hidden = active === undefined
    const protection = active?.protection ?? 'normal'
    const sign = document.createElement('span')
    sign.className = 'bar__space-protection'
    sign.setAttribute('aria-hidden', 'true')
    sign.hidden = protection === 'normal'
    sign.dataset['protection'] = protection
    spaceName.replaceChildren(document.createTextNode(active?.name ?? ''), sign)
    spaceName.title = active ? withProtection(active.name, protection) : ''
    container.replaceChildren(
      ...spaces.map((space, position) => {
        const button = document.createElement('button')
        button.className = 'space-dot'
        button.type = 'button'
        button.tabIndex = -1
        button.dataset['spaceId'] = String(space.id)
        button.dataset['protection'] = space.protection
        button.setAttribute('role', 'tab')
        const isActive = space.id === activeSpaceId
        button.classList.toggle('is-active', isActive)
        button.setAttribute('aria-selected', String(isActive))
        const name = withProtection(space.name, space.protection)
        button.setAttribute('aria-label', name)
        const command = position < SPACE_SHORTCUT_COUNT ? spaceCommand(position) : null
        button.title = command ? withShortcut(name, command) : name
        button.style.setProperty('--space-swatch', SPACE_COLORS[space.color].swatch)
        // Nom affiché quand un onglet glissé vise la pastille (PLU-106) :
        // l'infobulle, elle, ne s'affiche pas pendant un glissement.
        const label = document.createElement('span')
        label.className = 'space-dot__name'
        label.setAttribute('aria-hidden', 'true')
        label.textContent = space.name
        button.append(label)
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

  // Clic droit : le menu de l'espace (sa protection), affiché par le main au
  // point du clic.
  const openMenu = (event: MouseEvent, id: SpaceId | null): void => {
    if (id === null) return
    event.preventDefault()
    commands.run('space.menu', {
      id,
      x: Math.round(event.clientX),
      y: Math.round(event.clientY)
    })
  }
  container.addEventListener('contextmenu', (event) => {
    if (!(event.target instanceof Element)) return
    const id = event.target.closest<HTMLElement>('.space-dot')?.dataset['spaceId']
    openMenu(event, id === undefined ? null : Number(id))
  })
  spaceName.addEventListener('contextmenu', (event) => {
    openMenu(event, activeSpaceId)
  })

  frame.onStateChange(render)
  void frame.getState().then(render)
}
