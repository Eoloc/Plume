// Profil affiché, comme dans Arc et Dia : sa pastille et son nom en haut de la
// barre (à côté des contrôles de la fenêtre dans la barre horizontale). Un
// profil est une personne et ses connexions aux sites ; il contient les
// espaces (src/shared/spaces.ts).
//
// Un clic sur le nom ouvre le menu des profils (commande profile.menu, menu
// natif affiché juste en dessous) ; les flèches ‹ › de part et d'autre, au
// survol, passent au profil précédent ou suivant. Un glissement horizontal à
// deux doigts, la souris sur le nom, fait de même : vers la gauche, le profil
// suivant ; vers la droite, le précédent (comme les espaces sur les onglets,
// space-swipe.ts). À chaque changement de profil, le nom arrive du côté du
// nouveau profil. Rien ne s'affiche dans une fenêtre privée, qui n'a pas de
// profils.

import type { FrameState } from '../shared/ipc'
import { SPACE_COLORS } from '../shared/space-colors'
import type { ProfileId } from '../shared/spaces'
import { commandTitle, labelButton } from './commands'
import { createSwipeGesture, edgeOffset, GESTURE_END_MS, SETTLE_MS } from './swipe-gesture'

// Distance à parcourir sur le nom pour changer de profil, en pixels.
const SWIPE_DISTANCE = 48
// Part du geste que le nom suit, et décalage maximal.
const SWIPE_FOLLOW = 0.25
const SWIPE_MAX_OFFSET = 12
// Hauteur d'une ligne, quand la souris compte en lignes plutôt qu'en pixels.
const LINE_HEIGHT = 16

export function setupProfileSwitcher(bar: HTMLElement): void {
  const { commands, frame, trackpad } = window.plume

  const root = bar.querySelector<HTMLElement>('.profile')
  const nameButton = root?.querySelector<HTMLButtonElement>('.profile__name')
  const label = root?.querySelector<HTMLElement>('.profile__label')
  const previous = root?.querySelector<HTMLButtonElement>('[data-step="previous"]')
  const next = root?.querySelector<HTMLButtonElement>('[data-step="next"]')
  if (!root || !nameButton || !label || !previous || !next) {
    throw new Error('Éléments du profil introuvables')
  }
  root.setAttribute('aria-label', 'Profil')
  labelButton(previous, 'profile.previous')
  labelButton(next, 'profile.next')

  let profiles: ProfileId[] = []
  let activeProfileId: ProfileId | null = null
  const gesture = createSwipeGesture()
  let endTimer: number | null = null
  let settleTimer: number | null = null

  const neighbor = (step: 1 | -1): ProfileId | undefined =>
    activeProfileId === null ? undefined : profiles[profiles.indexOf(activeProfileId) + step]
  const isEdge = (distance: number): boolean => neighbor(distance > 0 ? 1 : -1) === undefined

  // Le nom du nouveau profil arrive du côté où il se trouve dans la liste
  // (animation profile-enter de bar.css).
  const enter = (direction: 1 | -1): void => {
    nameButton.style.setProperty('--profile-enter-direction', String(direction))
    nameButton.classList.remove('is-entering')
    // Lire la taille relance l'animation, même si la précédente n'est pas finie.
    nameButton.getBoundingClientRect()
    nameButton.classList.add('is-entering')
  }
  nameButton.addEventListener('animationend', () => {
    nameButton.classList.remove('is-entering')
  })

  const render = (state: FrameState): void => {
    const index = state.profiles.findIndex(({ id }) => id === state.activeProfileId)
    const profile = state.profiles[index]
    const ids = state.profiles.map(({ id }) => id)
    const before = activeProfileId === null ? -1 : profiles.indexOf(activeProfileId)
    const isSwitch =
      activeProfileId !== null && profile !== undefined && profile.id !== activeProfileId
    profiles = ids
    activeProfileId = profile?.id ?? null
    root.hidden = profile === undefined
    if (!profile) return
    root.style.setProperty('--profile-swatch', SPACE_COLORS[profile.color].swatch)
    label.textContent = profile.name
    nameButton.setAttribute('aria-label', `${profile.name}, ${commandTitle('profile.menu')}`)
    nameButton.title = `Profil ${profile.name}\n${commandTitle('profile.menu')}`
    // Les flèches n'existent qu'avec plusieurs profils, et seulement du côté
    // où il y en a un autre.
    root.classList.toggle('has-several', ids.length > 1)
    previous.disabled = index === 0
    next.disabled = index === ids.length - 1
    if (isSwitch) {
      nameButton.style.transform = ''
      enter(before !== -1 && index < before ? -1 : 1)
    }
  }

  // Le menu s'ouvre juste sous le nom, aligné sur lui.
  nameButton.addEventListener('click', () => {
    const rect = nameButton.getBoundingClientRect()
    commands.run('profile.menu', { x: rect.left, y: rect.bottom })
  })
  previous.addEventListener('click', () => {
    commands.run('profile.previous')
  })
  next.addEventListener('click', () => {
    commands.run('profile.next')
  })

  // Le nom que les doigts ne tirent plus revient en place : geste abandonné,
  // premier ou dernier profil, ou nouveau profil qui ne s'est pas affiché.
  const settle = (): void => {
    if (settleTimer !== null) window.clearTimeout(settleTimer)
    settleTimer = null
    nameButton.style.transform = ''
  }

  // Geste fini : plus aucun événement n'arrive.
  const endGesture = (): void => {
    endTimer = null
    gesture.end()
    settle()
  }

  root.addEventListener(
    'wheel',
    (event) => {
      const delta = (value: number): number =>
        event.deltaMode === WheelEvent.DOM_DELTA_LINE ? value * LINE_HEIGHT : value
      const action = gesture.wheel({
        deltaX: delta(event.deltaX),
        deltaY: delta(event.deltaY),
        now: performance.now(),
        canStart: profiles.length >= 2,
        reaches: (distance) => !isEdge(distance) && Math.abs(distance) >= SWIPE_DISTANCE,
        isEdge
      })
      if (action.type === 'pass') return
      event.preventDefault()
      if (endTimer !== null) window.clearTimeout(endTimer)
      endTimer = window.setTimeout(endGesture, GESTURE_END_MS)

      // Un seul changement par geste : l'inertie qui suit est ignorée
      // (swipe-gesture.ts).
      if (action.type === 'hold') return
      if (action.type === 'release') {
        settle()
        return
      }
      // Filet de sécurité, comme space-swipe.ts.
      if (settleTimer !== null) window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(settle, SETTLE_MS)
      if (action.type === 'commit') {
        commands.run(action.step === 1 ? 'profile.next' : 'profile.previous')
        return
      }
      // Le nom suit un peu les doigts, à peine s'il n'y a pas de profil de ce côté.
      const offset = isEdge(action.distance)
        ? -edgeOffset(action.distance, SWIPE_FOLLOW / 2, SWIPE_MAX_OFFSET)
        : Math.max(-SWIPE_MAX_OFFSET, Math.min(SWIPE_MAX_OFFSET, -action.distance * SWIPE_FOLLOW))
      nameButton.style.transform = `translateX(${String(offset)}px)`
    },
    { passive: false }
  )

  // Doigts posés sur le pavé tactile (macOS) : un nouveau geste peut
  // commencer, même si l'inertie du précédent n'est pas finie.
  trackpad.onScrollBegan(() => {
    gesture.fingersDown(performance.now())
  })

  frame.onStateChange(render)
  void frame.getState().then(render)
}
