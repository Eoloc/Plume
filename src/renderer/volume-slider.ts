// Curseur de volume du mini-lecteur (PLU-96, media-player.ts), à côté du
// haut-parleur : un trait fin, rempli jusqu'au volume de l'onglet, avec sa
// poignée. Glisser règle le volume en direct, un clic sur le trait va à ce
// niveau, la molette et les flèches du clavier montent ou baissent de 5 %,
// Début et Fin vont à 0 et 100 %. Le son coupé grise le trait sans le vider :
// le curseur garde sa position, et le bouger rétablit le son (comme sur
// YouTube ; c'est le main qui le rétablit, src/main/tabs.ts).
//
// Comme la barre de temps (media-timeline.ts), il ne touche qu'à transform,
// et garde le niveau choisi le temps que le main le confirme.

import type { TabId } from '../shared/ipc'
import { clampVolume, stepVolume, TAB_VOLUME_STEP, volumeLabel } from '../shared/tab-audio'

// Niveau choisi au curseur : il s'affiche tout de suite, le temps que le main
// le confirme, au plus ce délai.
const OPTIMISTIC_MS = 1000
// Défilement (pavé tactile, molette fine) cumulé qui fait un cran de molette,
// en pixels ; un vrai cran de molette en donne au moins autant d'un coup.
const WHEEL_NOTCH_PX = 50

// Crans de molette d'un événement wheel : +1 vers le haut (plus fort), −1
// vers le bas. Une molette donne un cran par événement ; un pavé tactile,
// qui envoie de petits pas, en donne un tous les WHEEL_NOTCH_PX cumulés.
export function createWheelSteps(): (event: WheelEvent) => number {
  let total = 0
  return (event) => {
    const delta =
      event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * WHEEL_NOTCH_PX
    if (delta === 0) return 0
    if (Math.abs(delta) >= WHEEL_NOTCH_PX) {
      total = 0
      return delta < 0 ? 1 : -1
    }
    // Changement de sens : on repart de zéro.
    if (Math.sign(delta) !== Math.sign(total)) total = 0
    total += delta
    if (Math.abs(total) < WHEEL_NOTCH_PX) return 0
    const steps = Math.trunc(total / WHEEL_NOTCH_PX)
    total -= steps * WHEEL_NOTCH_PX
    return -steps
  }
}

export interface VolumeSlider {
  root: HTMLElement
  // Onglet de la piste affichée (null : aucune), son volume et son son coupé.
  update: (tabId: TabId | null, volume: number, isMuted: boolean) => void
}

// change : nouveau volume choisi pour l'onglet, à envoyer au main.
export function createVolumeSlider(change: (tabId: TabId, volume: number) => void): VolumeSlider {
  // La zone de clic, plus haute que le trait qu'on voit.
  const root = document.createElement('div')
  root.className = 'media-volume'
  root.setAttribute('role', 'slider')
  root.setAttribute('aria-label', 'Volume de l’onglet')
  root.setAttribute('aria-valuemin', '0')
  root.setAttribute('aria-valuemax', '100')
  root.tabIndex = 0
  const line = document.createElement('span')
  line.className = 'media-volume__line'
  const fill = document.createElement('span')
  fill.className = 'media-volume__fill'
  const thumb = document.createElement('span')
  thumb.className = 'media-volume__thumb'
  line.append(fill)
  root.append(line, thumb)

  let tabId: TabId | null = null
  let volume = 1
  let isMuted = false
  // Niveau choisi, en attendant la confirmation du main.
  let pending: { tabId: TabId; volume: number; until: number } | null = null
  // Glissement en cours : rien d'autre ne déplace la poignée.
  let isDragging = false
  // Envoi au main, une fois par image au plus pendant un glissement.
  let frame: number | null = null
  let sentVolume: number | null = null
  // Largeur du trait, relue seulement quand elle change.
  let width = 0

  const shownVolume = (): number =>
    pending?.tabId === tabId && Date.now() <= pending.until ? pending.volume : volume

  const draw = (): void => {
    const shown = shownVolume()
    fill.style.transform = `scaleX(${String(shown)})`
    thumb.style.transform = `translateX(${String(shown * width)}px)`
    root.classList.toggle('is-muted', isMuted && !pending)
    root.setAttribute('aria-valuenow', String(Math.round(shown * 100)))
    const text = volumeLabel(shown)
    root.setAttribute('aria-valuetext', isMuted && !pending ? `${text}, son coupé` : text)
  }

  new ResizeObserver(([entry]) => {
    width = entry?.contentRect.width ?? 0
    draw()
  }).observe(root)

  const flush = (): void => {
    frame = null
    if (tabId === null || pending === null || pending.volume === sentVolume) return
    sentVolume = pending.volume
    change(tabId, pending.volume)
  }

  // Choisit un niveau : affiché aussitôt, envoyé à la prochaine image.
  const choose = (next: number): void => {
    if (tabId === null) return
    pending = { tabId, volume: clampVolume(next), until: Date.now() + OPTIMISTIC_MS }
    draw()
    frame ??= requestAnimationFrame(flush)
  }

  const update = (nextTabId: TabId | null, nextVolume: number, nextMuted: boolean): void => {
    if (nextTabId !== tabId) {
      pending = null
      sentVolume = null
    }
    tabId = nextTabId
    volume = nextVolume
    isMuted = nextMuted
    // Le main a confirmé le niveau choisi (et rétabli le son).
    if (!isDragging && pending?.volume === volume && !isMuted) pending = null
    draw()
  }

  // Niveau sous le pointeur.
  const volumeAt = (clientX: number): number => {
    const { left, width: barWidth } = line.getBoundingClientRect()
    return barWidth > 0 ? (clientX - left) / barWidth : 0
  }

  root.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || tabId === null) return
    event.preventDefault()
    root.setPointerCapture(event.pointerId)
    isDragging = true
    root.classList.add('is-dragging')
    choose(volumeAt(event.clientX))
  })
  root.addEventListener('pointermove', (event) => {
    if (isDragging) choose(volumeAt(event.clientX))
  })
  const endDrag = (): void => {
    if (!isDragging) return
    isDragging = false
    root.classList.remove('is-dragging')
    if (pending) pending.until = Date.now() + OPTIMISTIC_MS
  }
  root.addEventListener('pointerup', endDrag)
  root.addEventListener('pointercancel', endDrag)

  root.addEventListener('keydown', (event) => {
    const current = shownVolume()
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      choose(stepVolume(current, TAB_VOLUME_STEP))
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      choose(stepVolume(current, -TAB_VOLUME_STEP))
    } else if (event.key === 'Home') {
      choose(0)
    } else if (event.key === 'End') {
      choose(1)
    } else {
      return
    }
    event.preventDefault()
  })

  const wheelSteps = createWheelSteps()
  root.addEventListener(
    'wheel',
    (event) => {
      if (tabId === null) return
      event.preventDefault()
      const steps = wheelSteps(event)
      if (steps !== 0) choose(stepVolume(shownVolume(), steps * TAB_VOLUME_STEP))
    },
    { passive: false }
  )

  return { root, update }
}
