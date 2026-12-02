// Profil affiché, façon Dia : sa pastille et son nom en haut de la barre (à
// côté des contrôles de la fenêtre dans la barre horizontale). Le profil est
// un espace dans le code (src/shared/spaces.ts) : ses onglets, sa couleur et
// ses connexions. Si ses connexions portent un autre nom que lui (partagées
// avec un autre profil), ce nom suit, plus discret ; les connexions communes
// (celles des profils créés avant PLU-43) ne sont rappelées qu'en infobulle.
//
// Un clic sur le nom ouvre le menu des profils (commande space.menu, menu
// natif affiché juste en dessous) ; les flèches ‹ › de part et d'autre, au
// survol, passent au profil précédent ou suivant. Rien ne s'affiche dans une
// fenêtre privée, qui n'a pas de profils.

import type { FrameState } from '../shared/ipc'
import { SPACE_COLORS } from '../shared/space-colors'
import { isSameProfile } from '../shared/spaces'
import { commandTitle, labelButton } from './commands'

export function setupProfileSwitcher(bar: HTMLElement): void {
  const { commands, frame } = window.plume

  const root = bar.querySelector<HTMLElement>('.profile')
  const nameButton = root?.querySelector<HTMLButtonElement>('.profile__name')
  const label = root?.querySelector<HTMLElement>('.profile__label')
  const connections = root?.querySelector<HTMLElement>('.profile__connections')
  const previous = root?.querySelector<HTMLButtonElement>('[data-step="previous"]')
  const next = root?.querySelector<HTMLButtonElement>('[data-step="next"]')
  if (!root || !nameButton || !label || !connections || !previous || !next) {
    throw new Error('Éléments du profil introuvables')
  }
  root.setAttribute('aria-label', 'Profil')
  labelButton(previous, 'space.previous')
  labelButton(next, 'space.next')

  const render = ({ spaces, activeSpaceId }: FrameState): void => {
    const index = spaces.findIndex(({ id }) => id === activeSpaceId)
    const space = spaces[index]
    root.hidden = space === undefined
    if (!space) return
    root.style.setProperty('--profile-swatch', SPACE_COLORS[space.color].swatch)
    label.textContent = space.name
    // Connexions d'un autre nom que le profil (celles d'un autre profil).
    const other =
      space.profile === null || isSameProfile(space.profile, space.name) ? '' : space.profile
    connections.textContent = other
    connections.hidden = other === ''
    const detail =
      space.profile === null
        ? 'connexions communes'
        : other === ''
          ? 'connexions séparées'
          : `connexions de ${other}`
    nameButton.setAttribute('aria-label', `${space.name}, ${commandTitle('space.menu')}`)
    nameButton.title = `${space.name} · ${detail}\n${commandTitle('space.menu')}`
    // Les flèches n'existent qu'avec plusieurs profils, et seulement du côté
    // où il y en a un autre.
    root.classList.toggle('has-several', spaces.length > 1)
    previous.disabled = index === 0
    next.disabled = index === spaces.length - 1
  }

  // Le menu s'ouvre juste sous le nom, aligné sur lui.
  nameButton.addEventListener('click', () => {
    const rect = nameButton.getBoundingClientRect()
    commands.run('space.menu', { x: rect.left, y: rect.bottom })
  })
  previous.addEventListener('click', () => {
    commands.run('space.previous')
  })
  next.addEventListener('click', () => {
    commands.run('space.next')
  })

  frame.onStateChange(render)
  void frame.getState().then(render)
}
