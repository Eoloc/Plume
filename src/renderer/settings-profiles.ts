// Section « Profils » de la page des paramètres (settings.ts), ouverte par
// « Paramètres des profils » (menu du nom du profil, palette) : la liste des
// profils (les espaces du code), dans l'ordre de la barre, avec leur couleur
// et leurs connexions ; un clic en affiche un. Les boutons (renommer,
// couleur, connexions, supprimer, nouveau profil) lancent les commandes du
// registre, qui agissent sur le profil affiché. Elle suit l'état du cadre
// (FrameState) envoyé par le main ; une fenêtre privée, sans profils, ne
// l'affiche pas.

import type { FrameState } from '../shared/ipc'
import { SPACE_COLORS } from '../shared/space-colors'
import { isSameProfile, SPACE_SHORTCUT_COUNT, type SpaceState } from '../shared/spaces'
import { commandShortcutText, spaceCommand } from './commands'

// Connexions d'un profil, en clair.
function connectionsText({ name, profile }: SpaceState): string {
  if (profile === null) return 'Connexions communes de Plume'
  if (isSameProfile(profile, name)) return 'Connexions séparées : cookies et comptes à lui'
  return `Connexions de ${profile}`
}

export interface ProfileSettings {
  // La page s'ouvre ; showSection : sur la section « Profils ».
  open: (showSection: boolean) => void
}

export function setupProfileSettings(panel: HTMLElement): ProfileSettings {
  const { commands, frame } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-profiles-section]')
  const list = panel.querySelector<HTMLElement>('[data-profiles]')
  const hint = panel.querySelector<HTMLElement>('[data-profiles-hint]')
  const current = panel.querySelector<HTMLElement>('[data-profiles-current]')
  const connections = panel.querySelector<HTMLElement>('[data-profiles-connections]')
  const deleteButton = panel.querySelector<HTMLButtonElement>('[data-command="space.delete"]')
  if (!section || !list || !hint || !current || !connections || !deleteButton) {
    throw new Error('Éléments de la section « Profils » introuvables')
  }

  // Le raccourci du premier et du dernier profil joignables au clavier.
  const first = spaceCommand(0)
  const last = spaceCommand(SPACE_SHORTCUT_COUNT - 1)
  hint.textContent =
    'Chacun a ses onglets, sa couleur et ses connexions aux sites. On passe de l’un à ' +
    'l’autre par son nom en haut de la barre, les flèches ‹ ›, un glissement à deux doigts ' +
    `sur les onglets ou ${first ? commandShortcutText(first) : ''} à ` +
    `${last ? commandShortcutText(last) : ''}.`

  const render = ({ spaces, activeSpaceId, isPrivate }: FrameState): void => {
    section.hidden = isPrivate
    const active = spaces.find(({ id }) => id === activeSpaceId)
    current.textContent = active ? `Profil affiché : ${active.name}` : ''
    connections.textContent = active ? connectionsText(active) : ''
    // Le dernier profil reste : on ne peut pas le supprimer.
    deleteButton.disabled = spaces.length < 2

    list.replaceChildren(
      ...spaces.map((space, position) => {
        const isActive = space.id === activeSpaceId
        const row = document.createElement('button')
        row.className = 'profile-row'
        row.type = 'button'
        row.setAttribute('role', 'listitem')
        row.dataset['spaceId'] = String(space.id)
        row.classList.toggle('is-active', isActive)
        row.setAttribute('aria-current', String(isActive))
        row.style.setProperty('--profile-swatch', SPACE_COLORS[space.color].swatch)

        const dot = document.createElement('span')
        dot.className = 'profile-row__dot'
        const text = document.createElement('span')
        text.className = 'profile-row__text'
        const name = document.createElement('span')
        name.className = 'profile-row__name'
        name.textContent = space.name
        const detail = document.createElement('span')
        detail.className = 'profile-row__detail'
        detail.textContent = connectionsText(space)
        text.append(name, detail)

        const shortcut = document.createElement('span')
        shortcut.className = 'profile-row__shortcut'
        const command = position < SPACE_SHORTCUT_COUNT ? spaceCommand(position) : null
        shortcut.textContent = isActive ? 'Affiché' : command ? commandShortcutText(command) : ''
        row.append(dot, text, shortcut)
        return row
      })
    )
  }

  list.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const row = event.target.closest<HTMLElement>('.profile-row')
    const id = row?.dataset['spaceId']
    if (id !== undefined && !row?.classList.contains('is-active')) {
      commands.run('space.activate', Number(id))
    }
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
