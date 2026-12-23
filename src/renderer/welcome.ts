// Écran d'accueil (PLU-86) : quand aucune page n'est affichée dans l'espace
// (aucun onglet, ou un onglet vide), la carte de la page montre une plume qui
// se pose doucement au centre, une salutation selon l'heure, en Instrument
// Serif, avec le prénom choisi dans les paramètres, et le raccourci de la
// palette. Rien d'autre. La salutation change à l'heure pile.

import { greeting, msUntilNextHour } from '../shared/greeting'
import type { Settings } from '../shared/settings'
import { commandShortcutKeys } from './commands'
import { createFeather } from './feather'

export interface Welcome {
  // Affiche ou cache l'écran d'accueil ; à chaque apparition, la plume se pose.
  show: (isShown: boolean) => void
  // Tout est déjà en place : la plume est posée. Après l'accueil du matin, où
  // l'on vient d'en voir une se poser (PLU-123).
  settle: () => void
}

export function setupWelcome(root: HTMLElement): Welcome {
  const { settings } = window.plume
  const title = root.querySelector<HTMLElement>('.welcome__greeting')
  const keys = root.querySelector<HTMLElement>('.welcome__keys')
  if (!title || !keys) throw new Error("Éléments de l'écran d'accueil introuvables")

  root.prepend(createFeather('welcome__feather'))
  keys.replaceChildren(
    ...commandShortcutKeys('palette.open').map((key) => {
      const kbd = document.createElement('kbd')
      kbd.textContent = key
      return kbd
    })
  )

  let firstName = ''
  let timer: ReturnType<typeof setTimeout> | null = null

  // Salutation de l'heure, puis de nouveau à l'heure pile tant que l'écran est affiché.
  const render = (): void => {
    const now = new Date()
    title.textContent = greeting(now.getHours(), firstName)
    if (timer !== null) clearTimeout(timer)
    timer = root.hidden ? null : setTimeout(render, msUntilNextHour(now))
  }

  const onSettings = (state: Settings): void => {
    if (state.firstName === firstName) return
    firstName = state.firstName
    render()
  }
  void settings.getState().then(onSettings)
  settings.onStateChange(onSettings)

  return {
    show: (isShown) => {
      if (root.hidden !== isShown) return
      // Réafficher l'élément rejoue ses animations d'entrée (styles/frame.css).
      root.hidden = !isShown
      render()
    },
    settle: () => {
      for (const animation of root.getAnimations({ subtree: true })) animation.finish()
    }
  }
}
