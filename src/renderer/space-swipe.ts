// Glissement à deux doigts sur les onglets, comme dans Arc : dans la barre
// latérale, glisser vers la gauche passe au profil suivant, vers la droite au
// précédent. Le pavé tactile envoie des événements wheel horizontaux
// (deltaX) ; les onglets (épinglés compris) suivent les doigts, puis, passé
// un seuil, ceux du profil voisin arrivent du côté d'où on les a tirés
// (animation de tab-bar.ts). En deçà, ils reviennent en place.
//
// Dans la barre horizontale, le défilement horizontal reste aux onglets
// (tab-bar.ts). Le geste précédent / suivant des pages (src/main/tabs.ts) ne
// passe pas par ici : il reste sur la page.

import type { FrameState } from '../shared/ipc'
import { isVertical as isVerticalPosition } from '../shared/layout'
import type { SpaceId } from '../shared/spaces'

// Part de la largeur de la barre à parcourir pour changer de profil.
const COMMIT_RATIO = 0.3
// Sans nouvel événement pendant ce délai, les doigts ont quitté le pavé
// tactile (ou l'inertie s'est arrêtée) : le geste est fini.
const GESTURE_END_MS = 140
// Au premier ou au dernier profil, les onglets ne suivent les doigts qu'à
// moitié (effet élastique) : il n'y a rien de ce côté.
const EDGE_RESISTANCE = 0.25
// Opacité perdue par les onglets tirés jusqu'au seuil.
const FADE_AT_COMMIT = 0.5
// Hauteur d'une ligne, quand la souris compte en lignes plutôt qu'en pixels.
const LINE_HEIGHT = 16

// État du geste : aucun ; les onglets suivent les doigts ; ou le profil a
// changé, et on attend la fin du geste (l'inertie continue d'envoyer des
// événements, qui ne doivent pas en changer une deuxième fois).
type Gesture = { type: 'idle' } | { type: 'tracking'; distance: number } | { type: 'done' }

export function setupSpaceSwipe(bar: HTMLElement): void {
  const { commands, frame, tabs } = window.plume

  const pinnedZone = bar.querySelector<HTMLElement>('.bar__pinned')
  const list = bar.querySelector<HTMLElement>('.tab-list')
  if (!pinnedZone || !list) throw new Error('Onglets de la barre introuvables')
  const zones = [pinnedZone, list]

  let isVertical = true
  let spaces: SpaceId[] = []
  let activeSpaceId: SpaceId | null = null
  let gesture: Gesture = { type: 'idle' }
  let endTimer: number | null = null
  let frameRequest: number | null = null

  const neighbor = (step: 1 | -1): SpaceId | undefined =>
    activeSpaceId === null ? undefined : spaces[spaces.indexOf(activeSpaceId) + step]

  // Décalage des onglets : ils suivent les doigts (vers la gauche quand on
  // glisse vers la gauche), à moitié s'il n'y a pas de profil de ce côté.
  const offsetOf = (distance: number): number => {
    const hasNeighbor = neighbor(distance > 0 ? 1 : -1) !== undefined
    return -distance * (hasNeighbor ? 1 : EDGE_RESISTANCE)
  }

  const paint = (): void => {
    frameRequest = null
    if (gesture.type !== 'tracking') return
    const offset = offsetOf(gesture.distance)
    const progress = Math.min(1, Math.abs(offset) / (bar.clientWidth * COMMIT_RATIO))
    for (const zone of zones) {
      zone.style.transform = `translateX(${String(offset)}px)`
      zone.style.opacity = String(1 - progress * FADE_AT_COMMIT)
    }
  }

  // Les onglets reprennent leur place : en glissant (geste abandonné), ou tout
  // de suite (nouveau profil affiché : ses onglets ont leur propre animation).
  const release = (animate: boolean): void => {
    for (const zone of zones) {
      zone.classList.toggle('is-swipe-returning', animate)
      zone.style.transform = ''
      zone.style.opacity = ''
    }
  }
  for (const zone of zones) {
    zone.addEventListener('transitionend', (event) => {
      if (event.target === zone) zone.classList.remove('is-swipe-returning')
    })
  }

  // Geste fini : les onglets tirés sans changer de profil reviennent en
  // place (de même si le nouveau profil ne s'est pas affiché).
  const endGesture = (): void => {
    endTimer = null
    if (gesture.type === 'tracking' || zones.some((zone) => zone.style.transform !== '')) {
      release(true)
    }
    gesture = { type: 'idle' }
  }

  // Le geste commence sur les onglets ; il continue ensuite même si la
  // souris en sort (sur les favoris, par exemple).
  const isOnTabs = (target: EventTarget | null): boolean =>
    target instanceof Node && zones.some((zone) => zone.contains(target))

  bar.addEventListener(
    'wheel',
    (event) => {
      if (gesture.type === 'idle') {
        // Un défilement vertical reste un défilement : seul un geste d'abord
        // horizontal change de profil.
        if (
          !isVertical ||
          spaces.length < 2 ||
          !isOnTabs(event.target) ||
          Math.abs(event.deltaX) <= Math.abs(event.deltaY)
        ) {
          return
        }
        gesture = { type: 'tracking', distance: 0 }
      }
      event.preventDefault()
      if (endTimer !== null) window.clearTimeout(endTimer)
      endTimer = window.setTimeout(endGesture, GESTURE_END_MS)
      if (gesture.type !== 'tracking') return

      const delta =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaX * LINE_HEIGHT : event.deltaX
      gesture.distance += delta
      const step = gesture.distance > 0 ? 1 : -1
      if (
        neighbor(step) !== undefined &&
        Math.abs(gesture.distance) >= bar.clientWidth * COMMIT_RATIO
      ) {
        // Les onglets restent où les doigts les ont menés jusqu'à l'arrivée
        // de ceux du nouveau profil (tabs.onStateChange, plus bas).
        gesture = { type: 'done' }
        commands.run(step === 1 ? 'space.next' : 'space.previous')
        return
      }
      frameRequest ??= requestAnimationFrame(paint)
    },
    { passive: false }
  )

  // Nouveau profil affiché : ses onglets arrivent avec leur animation
  // (tab-bar.ts), à la place de ceux qu'on a tirés.
  let shownSpaceId: SpaceId | null | undefined
  tabs.onStateChange(({ spaceId }) => {
    if (shownSpaceId !== undefined && spaceId !== shownSpaceId) release(false)
    shownSpaceId = spaceId
  })

  const onFrameChange = (state: FrameState): void => {
    isVertical = isVerticalPosition(state.bar.position)
    spaces = state.spaces.map(({ id }) => id)
    activeSpaceId = state.activeSpaceId
  }
  frame.onStateChange(onFrameChange)
  void frame.getState().then(onFrameChange)
}
