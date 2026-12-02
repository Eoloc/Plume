// Section « Profils » de la page des paramètres (settings.ts), ouverte par
// « Paramètres des profils » (menu du nom du profil, palette) : la liste des
// profils dans l'ordre de la barre, chacun avec ses espaces en dessous ; un
// clic affiche un profil (sur son dernier espace affiché) ou un espace. Les
// boutons (renommer, couleur, nouvel espace, déplacer, supprimer, nouveau
// profil) lancent les commandes du registre, qui agissent sur le profil et
// l'espace affichés. Elle suit l'état du cadre (FrameState) envoyé par le
// main ; une fenêtre privée, sans profils, ne l'affiche pas.

import type { FrameState } from '../shared/ipc'
import { SPACE_COLORS } from '../shared/space-colors'
import { SPACE_SHORTCUT_COUNT, spacesOfProfile } from '../shared/spaces'
import type { CommandId } from '../shared/commands'
import { commandShortcutText, spaceCommand } from './commands'

export interface ProfileSettings {
  // La page s'ouvre ; showSection : sur la section « Profils ».
  open: (showSection: boolean) => void
}

// Ligne d'un profil ou d'un espace : pastille, nom, précision et, à droite,
// « Affiché » ou le raccourci.
function row(
  kind: 'profile' | 'space',
  id: number,
  name: string,
  color: string,
  detail: string,
  aside: string,
  isActive: boolean
): HTMLElement {
  const element = document.createElement('button')
  element.className = `profile-row profile-row--${kind}`
  element.type = 'button'
  element.setAttribute('role', 'listitem')
  element.dataset[kind === 'profile' ? 'profileId' : 'spaceId'] = String(id)
  element.classList.toggle('is-active', isActive)
  element.setAttribute('aria-current', String(isActive))
  element.style.setProperty('--profile-swatch', color)

  const dot = document.createElement('span')
  dot.className = 'profile-row__dot'
  const text = document.createElement('span')
  text.className = 'profile-row__text'
  const title = document.createElement('span')
  title.className = 'profile-row__name'
  title.textContent = name
  text.append(title)
  if (detail !== '') {
    const precision = document.createElement('span')
    precision.className = 'profile-row__detail'
    precision.textContent = detail
    text.append(precision)
  }
  const shortcut = document.createElement('span')
  shortcut.className = 'profile-row__shortcut'
  shortcut.textContent = aside
  element.append(dot, text, shortcut)
  return element
}

export function setupProfileSettings(panel: HTMLElement): ProfileSettings {
  const { commands, frame } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-profiles-section]')
  const list = panel.querySelector<HTMLElement>('[data-profiles]')
  const hint = panel.querySelector<HTMLElement>('[data-profiles-hint]')
  const currentProfile = panel.querySelector<HTMLElement>('[data-profiles-current]')
  const currentSpace = panel.querySelector<HTMLElement>('[data-spaces-current]')
  const button = (id: CommandId): HTMLButtonElement | null =>
    panel.querySelector<HTMLButtonElement>(`[data-profiles-section] [data-command="${id}"]`)
  const deleteProfile = button('profile.delete')
  const deleteSpace = button('space.delete')
  const moveSpace = button('space.moveToProfile')
  if (
    !section ||
    !list ||
    !hint ||
    !currentProfile ||
    !currentSpace ||
    !deleteProfile ||
    !deleteSpace ||
    !moveSpace
  ) {
    throw new Error('Éléments de la section « Profils » introuvables')
  }

  // Le raccourci du premier et du dernier espace joignables au clavier.
  const first = spaceCommand(0)
  const last = spaceCommand(SPACE_SHORTCUT_COUNT - 1)
  hint.textContent =
    'Un profil a ses propres connexions aux sites (cookies, mots de passe, extensions) ; ' +
    'ses espaces rangent ses onglets. On change de profil par son nom en haut de la barre ' +
    '(flèches ‹ ›, glissement à deux doigts sur le nom), et d’espace par un glissement à ' +
    `deux doigts sur les onglets ou ${first ? commandShortcutText(first) : ''} à ` +
    `${last ? commandShortcutText(last) : ''}.`

  const render = (state: FrameState): void => {
    const { profiles, spaces, activeProfileId, activeSpaceId, isPrivate } = state
    section.hidden = isPrivate
    const profile = profiles.find(({ id }) => id === activeProfileId)
    const space = spaces.find(({ id }) => id === activeSpaceId)
    const profileSpaces = spacesOfProfile(spaces, activeProfileId)
    currentProfile.textContent = profile ? `Profil affiché : ${profile.name}` : ''
    currentSpace.textContent = space ? `Espace affiché : ${space.name}` : ''
    // Le dernier profil reste, comme le dernier espace d'un profil.
    deleteProfile.disabled = profiles.length < 2
    deleteSpace.disabled = profileSpaces.length < 2
    moveSpace.disabled = profileSpaces.length < 2 || profiles.length < 2

    list.replaceChildren(
      ...profiles.flatMap((other) => {
        const isShown = other.id === activeProfileId
        const ofProfile = spacesOfProfile(spaces, other.id)
        const count = `${String(ofProfile.length)} espace${ofProfile.length > 1 ? 's' : ''}`
        return [
          row(
            'profile',
            other.id,
            other.name,
            SPACE_COLORS[other.color].swatch,
            `${count} · ses propres connexions`,
            isShown ? 'Affiché' : '',
            isShown
          ),
          ...ofProfile.map((item, position) => {
            const isActive = item.id === activeSpaceId
            // Ctrl+1 à Ctrl+9 : les espaces du profil affiché seulement.
            const command =
              isShown && position < SPACE_SHORTCUT_COUNT ? spaceCommand(position) : null
            return row(
              'space',
              item.id,
              item.name,
              SPACE_COLORS[item.color].swatch,
              '',
              isActive ? 'Affiché' : command ? commandShortcutText(command) : '',
              isActive
            )
          })
        ]
      })
    )
  }

  list.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const target = event.target.closest<HTMLElement>('.profile-row')
    if (!target || target.classList.contains('is-active')) return
    const { profileId, spaceId } = target.dataset
    if (profileId !== undefined) commands.run('profile.activate', Number(profileId))
    else if (spaceId !== undefined) commands.run('space.activate', Number(spaceId))
  })

  frame.onStateChange(render)
  void frame.getState().then(render)

  return {
    open: (showSection) => {
      if (!showSection || section.hidden) return
      section.scrollIntoView({ block: 'start' })
      section.focus({ preventScroll: true })
    }
  }
}
