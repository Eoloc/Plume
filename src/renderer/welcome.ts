// Écran d'accueil (PLU-86) : quand aucune page n'est affichée dans l'espace
// (aucun onglet, ou un onglet vide), la carte de la page montre une plume qui
// se pose sur un nuage, une salutation selon l'heure, en Instrument Serif, avec
// le prénom choisi dans les paramètres, et le raccourci de la palette. Rien
// d'autre. La salutation change à l'heure pile.
//
// Le ciel (PLU-125) est la scène de l'accueil du matin, qui reste : une brise
// passe de temps en temps. Il suit le thème. Petite carte : la plume dessinée
// en SVG, au-dessus de la salutation, et seulement les nuages du bas ; plus
// petite encore, aucun décor.

import { greeting, msUntilNextHour } from '../shared/greeting'
import type { Settings } from '../shared/settings'
import { commandShortcutKeys } from './commands'
import type { TextBox } from './day-opening-cloud'
import { readPalette } from './day-opening-palette'
import { createScene, sceneFrame } from './day-opening-scene'
import { createErrorSky } from './error-sky'
import { createFeather } from './feather'
import { cardSpace, setupStage, textBox } from './sky-stage'

// Tout est posé : la plume, les nuages, les premiers souffles.
const REST_S = 4.6
// Au-delà, la scène ne fait qu'attendre sa première brise : refaite à une autre
// taille, elle reprend là, sans rejouer des heures de vent.
const REJOIN_S = 6

interface WelcomeLayout {
  width: number
  height: number
  isSmall: boolean
  texts: TextBox[]
}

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
  const hint = root.querySelector<HTMLElement>('.welcome__hint')
  const canvas = root.querySelector<HTMLCanvasElement>('.welcome__sky')
  if (!title || !keys || !hint || !canvas)
    throw new Error("Éléments de l'écran d'accueil introuvables")

  canvas.after(createFeather('welcome__feather'))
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

  const finishAnimations = (): void => {
    for (const animation of root.getAnimations({ subtree: true })) animation.finish()
  }

  // Première mise en page depuis l'apparition : les animations d'entrée jouent.
  let isEntering = false
  const measure = (isNight: boolean): WelcomeLayout | null => {
    const { clientWidth: width, clientHeight: height } = root
    const space = cardSpace(width, height)
    const isInSky = space === 'full'
    const wasInSky = root.classList.contains('is-in-sky')
    root.classList.toggle('is-in-sky', isInSky)
    canvas.dataset['ciel'] = isNight ? 'nuit' : 'aube'
    if (isInSky) {
      // Les textes sont posés sur le ciel : ils en prennent les teintes.
      root.dataset['ciel'] = canvas.dataset['ciel']
      delete canvas.dataset['fond']
      const { k, nestY } = sceneFrame(width, height, true)
      root.style.setProperty('--echelle', k.toFixed(4))
      root.style.setProperty('--nid', `${nestY.toFixed(1)}px`)
    } else {
      delete root.dataset['ciel']
      canvas.dataset['fond'] = 'page'
    }
    // La plume réapparue dans une carte rétrécie est déjà posée.
    if (!isEntering && wasInSky !== isInSky) finishAnimations()
    isEntering = false
    if (space === 'none') return null
    return {
      width,
      height,
      isSmall: !isInSky,
      texts: [title, hint].map((element) => textBox(element, root))
    }
  }

  const stage = setupStage<WelcomeLayout>({
    canvas,
    watched: [title, hint],
    measure,
    restTime: REST_S,
    windowControls: window.plume.windowControls,
    build: ({ width, height, isSmall, texts }, { ratio, isNight, isStill, time }) => {
      const palette = readPalette(canvas, isNight)
      const card = { palette, width, height, ratio, isStill }
      if (isSmall) {
        return createErrorSky(canvas, {
          ...card,
          kind: 'other',
          isSmall,
          spot: [0, height],
          texts,
          time
        })
      }
      const scene = createScene(canvas, { ...card, home: { texts } })
      scene.advance(Math.min(time, REJOIN_S) - scene.time)
      return scene
    }
  })

  return {
    show: (isShown) => {
      if (root.hidden !== isShown) return
      // Réafficher l'élément rejoue ses animations d'entrée (styles/frame.css).
      root.hidden = !isShown
      render()
      isEntering = isShown
      if (isShown) stage.play()
      else stage.clear()
    },
    settle: () => {
      finishAnimations()
      stage.settle()
    }
  }
}
