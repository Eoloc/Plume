// Glissement à deux doigts sur les onglets, comme dans Arc : dans la barre
// latérale, glisser vers la gauche passe à l'espace suivant du profil
// affiché, vers la droite au précédent ; on ne change jamais de profil ainsi
// (c'est le rôle du nom du profil, profile-switcher.ts). Le pavé tactile
// envoie des événements wheel horizontaux (deltaX) ; le nom de l'espace et
// les onglets (épinglés compris) suivent les doigts, puis, passé un seuil,
// ceux de l'espace voisin arrivent du côté d'où on les a tirés (animation de
// tab-bar.ts) : ils partent de là où les doigts ont laissé les précédents et
// se posent avec un léger rebond (.is-swiped). En deçà, ils reviennent en place.
// Au premier et au dernier espace, ils ne s'écartent que de quelques pixels et
// reviennent dès que les doigts se lèvent, sans attendre la fin de l'inertie
// (PLU-110).
//
// Dans la barre horizontale, le défilement horizontal reste aux onglets
// (tab-bar.ts). Le geste précédent / suivant des pages (src/main/tabs.ts) ne
// passe pas par ici : il reste sur la page.

import type { FrameState } from '../shared/ipc'
import { isVertical as isVerticalPosition } from '../shared/layout'
import { spacesOfProfile, type SpaceId } from '../shared/spaces'
import { createSwipeGesture, edgeOffset, GESTURE_END_MS, SETTLE_MS } from './swipe-gesture'

// Part de la largeur de la barre à parcourir pour changer d'espace.
const COMMIT_RATIO = 0.3
// Au premier ou au dernier espace du profil, il n'y a rien de ce côté : les
// onglets suivent à peine les doigts, et de moins en moins, jusqu'à ce
// décalage maximal en pixels (effet élastique).
const EDGE_RESISTANCE = 0.25
const EDGE_MAX_OFFSET = 40
// Opacité perdue par les onglets tirés jusqu'au seuil.
const FADE_AT_COMMIT = 0.5
// Hauteur d'une ligne, quand la souris compte en lignes plutôt qu'en pixels.
const LINE_HEIGHT = 16

export function setupSpaceSwipe(bar: HTMLElement): void {
  const { commands, frame, tabs, trackpad } = window.plume

  const spaceName = bar.querySelector<HTMLElement>('.bar__space-name')
  const pinnedZone = bar.querySelector<HTMLElement>('.bar__pinned')
  const list = bar.querySelector<HTMLElement>('.tab-list')
  if (!spaceName || !pinnedZone || !list) throw new Error('Onglets de la barre introuvables')
  const zones = [spaceName, pinnedZone, list]

  let isVertical = true
  let spaces: SpaceId[] = []
  let activeSpaceId: SpaceId | null = null
  // Où en est le geste : aucun, les onglets suivent les doigts, ou l'espace a
  // changé et on laisse passer la fin du geste (son inertie).
  const gesture = createSwipeGesture()
  // Distance tirée par les doigts, que paint() montre (null : ils ne tirent pas).
  let distance: number | null = null
  let endTimer: number | null = null
  let settleTimer: number | null = null
  let frameRequest: number | null = null
  // Dernier décalage et opacité peints : d'où partent les onglets du nouvel espace.
  let painted = { offset: 0, opacity: 1 }

  const neighbor = (step: 1 | -1): SpaceId | undefined =>
    activeSpaceId === null ? undefined : spaces[spaces.indexOf(activeSpaceId) + step]

  // Décalage des onglets : ils suivent les doigts (vers la gauche quand on
  // glisse vers la gauche), à peine s'il n'y a pas d'espace de ce côté.
  const isEdge = (pulled: number): boolean => neighbor(pulled > 0 ? 1 : -1) === undefined
  const offsetOf = (pulled: number): number =>
    isEdge(pulled) ? -edgeOffset(pulled, EDGE_RESISTANCE, EDGE_MAX_OFFSET) : -pulled

  const paint = (): void => {
    frameRequest = null
    if (distance === null) return
    const offset = offsetOf(distance)
    const progress = Math.min(1, Math.abs(offset) / (bar.clientWidth * COMMIT_RATIO))
    painted = { offset, opacity: 1 - progress * FADE_AT_COMMIT }
    for (const zone of zones) {
      zone.style.transform = `translateX(${String(offset)}px)`
      zone.style.opacity = String(painted.opacity)
    }
  }

  // Les onglets reprennent leur place : en glissant (geste abandonné), ou tout
  // de suite (nouvel espace affiché : ses onglets ont leur propre animation).
  const release = (animate: boolean): void => {
    for (const zone of zones) {
      zone.classList.toggle('is-swipe-returning', animate)
      if (animate) zone.classList.remove('is-swiped')
      zone.style.transform = ''
      zone.style.opacity = ''
    }
  }
  for (const zone of zones) {
    zone.addEventListener('transitionend', (event) => {
      if (event.target === zone) zone.classList.remove('is-swipe-returning')
    })
  }

  // Les onglets encore décalés que les doigts ne tirent plus reviennent en
  // place : geste abandonné, bord, ou nouvel espace qui ne s'est pas affiché.
  const settle = (): void => {
    if (settleTimer !== null) window.clearTimeout(settleTimer)
    settleTimer = null
    distance = null
    if (zones.some((zone) => zone.style.transform !== '')) release(true)
  }

  // Geste fini : plus aucun événement n'arrive.
  const endGesture = (): void => {
    endTimer = null
    gesture.end()
    settle()
  }

  // Le geste commence sur les onglets ; il continue ensuite même si la
  // souris en sort (sur les favoris, par exemple). Sous macOS, Chromium garde
  // la cible d'un défilement tant que les doigts ne se reposent pas : après
  // un changement d'espace, ce peut être un onglet de l'espace quitté, retiré
  // de la page. Ce qui compte est alors ce qui est sous le pointeur.
  const isOnTabs = (event: WheelEvent): boolean => {
    const target =
      event.target instanceof Node && event.target.isConnected
        ? event.target
        : document.elementFromPoint(event.clientX, event.clientY)
    return target !== null && zones.some((zone) => zone.contains(target))
  }

  bar.addEventListener(
    'wheel',
    (event) => {
      const delta = (value: number): number =>
        event.deltaMode === WheelEvent.DOM_DELTA_LINE ? value * LINE_HEIGHT : value
      const action = gesture.wheel({
        deltaX: delta(event.deltaX),
        deltaY: delta(event.deltaY),
        now: performance.now(),
        canStart: isVertical && spaces.length >= 2 && isOnTabs(event),
        reaches: (pulled) => !isEdge(pulled) && Math.abs(pulled) >= bar.clientWidth * COMMIT_RATIO,
        isEdge
      })
      if (action.type === 'pass') return
      event.preventDefault()
      if (endTimer !== null) window.clearTimeout(endTimer)
      endTimer = window.setTimeout(endGesture, GESTURE_END_MS)
      if (action.type === 'hold') return
      if (action.type === 'release') {
        settle()
        return
      }
      // Filet de sécurité : seuls les doigts qui tirent le repoussent, pas
      // l'inertie qui suit un changement.
      if (settleTimer !== null) window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(settle, SETTLE_MS)
      // Nouveau geste (même pendant la fin du précédent) : les onglets
      // partent de leur place, et suivent les doigts sans transition.
      if (action.started) {
        painted = { offset: 0, opacity: 1 }
        for (const zone of zones) zone.classList.remove('is-swipe-returning')
      }

      if (action.type === 'commit') {
        // Les onglets restent où les doigts les ont menés jusqu'à l'arrivée
        // de ceux du nouvel espace (tabs.onStateChange, plus bas).
        distance = null
        for (const zone of zones) {
          zone.style.setProperty('--space-swipe-offset', `${String(Math.abs(painted.offset))}px`)
          zone.style.setProperty('--space-swipe-opacity', String(painted.opacity))
          zone.classList.add('is-swiped')
        }
        commands.run(action.step === 1 ? 'space.next' : 'space.previous')
        return
      }
      distance = action.distance
      frameRequest ??= requestAnimationFrame(paint)
    },
    { passive: false }
  )

  // Doigts posés sur le pavé tactile (macOS) : un nouveau geste peut
  // commencer, même si l'inertie du précédent n'est pas finie.
  trackpad.onScrollBegan(() => {
    gesture.fingersDown(performance.now())
  })

  // Nouvel espace affiché : ses onglets arrivent avec leur animation
  // (tab-bar.ts), à la place de ceux qu'on a tirés.
  let shownSpaceId: SpaceId | null | undefined
  tabs.onStateChange(({ spaceId }) => {
    if (shownSpaceId !== undefined && spaceId !== shownSpaceId) release(false)
    shownSpaceId = spaceId
  })

  const onFrameChange = (state: FrameState): void => {
    isVertical = isVerticalPosition(state.bar.position)
    spaces = spacesOfProfile(state.spaces, state.activeProfileId).map(({ id }) => id)
    activeSpaceId = state.activeSpaceId
  }
  frame.onStateChange(onFrameChange)
  void frame.getState().then(onFrameChange)
}
