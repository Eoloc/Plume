// Lecture aléatoire et répétition dans le mini-lecteur (PLU-103,
// src/shared/media-modes.ts), sans prendre de place : la piste en grand
// garde sa mise en page.
//
// - Pilule au survol : une petite pilule flottante sort de derrière la
//   pochette quand on survole la piste en grand (après HOVER_DELAY_MS, pour
//   ne pas clignoter au passage de la souris) ou qu'elle a le focus clavier
//   (Tab depuis le titre l'ouvre et y entre). Posée par-dessus la barre
//   (position fixed, comme la bulle du volume), au-dessus de la pochette,
//   sinon dessous, sinon à côté (barre horizontale), sans être coupée par le
//   bord de la barre : rien ne bouge dans le lecteur. Elle se replie derrière
//   la pochette LEAVE_DELAY_MS après le départ de la souris, le temps d'y
//   aller. Elle ne montre que les boutons que le site propose ; sans aucun,
//   pas de pilule.
// - Badge : quand l'aléatoire ou la répétition est actif, un petit badge
//   lavande reste dans le coin haut de la pochette (étincelle pour
//   l'aléatoire intelligent, « 1 » pour la répétition d'un titre). Rien quand
//   tout est éteint.
// - Clic : la commande media.shuffle ou media.repeat (le site passe à son
//   état suivant) ; les flèches de l'aléatoire se mélangent, celles de la
//   répétition font un demi-tour doux. Rien de tout cela en mouvements
//   réduits : la pilule apparaît et disparaît en fondu.

import type { TabId } from '../shared/ipc'
import type { MediaTrack } from '../shared/media'
import {
  repeatLabel,
  shuffleLabel,
  type MediaModeKind,
  type MediaRepeat,
  type MediaShuffle
} from '../shared/media-modes'
import { readMotion } from './tab-motion'

// Survol de la piste avant que la pilule ne sorte, départ de la souris
// avant qu'elle ne se replie.
const HOVER_DELAY_MS = 250
const LEAVE_DELAY_MS = 400
// Marge entre la pilule et les bords de la barre.
const EDGE_PX = 6

export interface ModePill {
  // Met à jour les boutons et le badge d'après la piste en grand (null : aucune).
  update: (track: MediaTrack | null) => void
}

type Side = 'up' | 'down' | 'left' | 'right'

// host : la piste en grand, dont le survol fait sortir la pilule ; art : sa
// pochette, d'où elle sort et où se pose le badge ; after : l'élément après
// lequel elle se range (pour l'ordre du clavier) ; run : la commande à
// envoyer au clic.
export function createModePill(
  host: HTMLElement,
  art: HTMLElement,
  after: HTMLElement,
  run: (kind: MediaModeKind, tabId: TabId) => void
): ModePill {
  const pill = document.createElement('div')
  pill.className = 'media-modes'
  pill.setAttribute('role', 'group')
  pill.setAttribute('aria-label', 'Réglages de lecture')
  pill.hidden = true

  const createButton = (kind: MediaModeKind, index: number): HTMLButtonElement => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'media-modes__button'
    button.dataset['mode'] = kind
    button.style.setProperty('--media-modes-index', String(index))
    const icon = document.createElement('span')
    icon.className = 'media-modes__icon'
    icon.setAttribute('aria-hidden', 'true')
    button.append(icon)
    return button
  }
  const buttons: Record<MediaModeKind, HTMLButtonElement> = {
    shuffle: createButton('shuffle', 0),
    repeat: createButton('repeat', 1)
  }
  pill.append(buttons.shuffle, buttons.repeat)
  after.after(pill)

  // Badge de la pochette : une petite icône par mode actif.
  const badge = document.createElement('span')
  badge.className = 'media-modes-badge'
  badge.setAttribute('aria-hidden', 'true')
  badge.hidden = true
  const badgeIcons: Record<MediaModeKind, HTMLElement> = {
    shuffle: document.createElement('span'),
    repeat: document.createElement('span')
  }
  for (const [kind, icon] of Object.entries(badgeIcons)) {
    icon.className = 'media-modes-badge__icon'
    icon.dataset['mode'] = kind
    badge.append(icon)
  }
  art.append(badge)

  let track: MediaTrack | null = null
  let isOpen = false
  let openTimer: number | undefined
  let closeTimer: number | undefined

  const hasModes = (): boolean =>
    track !== null && (track.shuffle !== null || track.repeat !== null)

  // Place la pilule par-dessus la barre : au-dessus de la pochette (son bord
  // bas glissé derrière elle), sinon dessous, sinon à gauche ou à droite du
  // lecteur (barre horizontale, trop basse), sans sortir de la barre.
  const place = (): void => {
    const box = art.getBoundingClientRect()
    const width = pill.offsetWidth
    const height = pill.offsetHeight
    const overlap =
      parseFloat(getComputedStyle(pill).getPropertyValue('--media-modes-overlap')) || 0
    const clampX = (x: number): number =>
      Math.min(Math.max(EDGE_PX, innerWidth - width - EDGE_PX), Math.max(EDGE_PX, x))
    const clampY = (y: number): number =>
      Math.min(Math.max(EDGE_PX, innerHeight - height - EDGE_PX), Math.max(EDGE_PX, y))
    const above = box.top - height + overlap
    const below = box.bottom - overlap
    let side: Side
    let x = clampX(box.left)
    let y: number
    if (above >= EDGE_PX) {
      side = 'up'
      y = above
    } else if (below + height <= innerHeight - EDGE_PX) {
      side = 'down'
      y = below
    } else {
      const player = host.getBoundingClientRect()
      y = clampY(box.top + box.height / 2 - height / 2)
      if (box.left - width - EDGE_PX >= EDGE_PX) {
        side = 'left'
        x = box.left - width - EDGE_PX
      } else {
        side = 'right'
        x = clampX(player.right + EDGE_PX)
      }
    }
    pill.dataset['side'] = side
    pill.style.left = `${String(Math.round(x))}px`
    pill.style.top = `${String(Math.round(y))}px`
  }

  const finishClose = (): void => {
    pill.hidden = true
    pill.classList.remove('is-leaving')
  }

  const open = (): void => {
    window.clearTimeout(openTimer)
    window.clearTimeout(closeTimer)
    if (!hasModes()) return
    if (isOpen && !pill.classList.contains('is-leaving')) return
    isOpen = true
    pill.classList.remove('is-leaving')
    pill.hidden = false
    place()
  }

  const close = (): void => {
    window.clearTimeout(openTimer)
    window.clearTimeout(closeTimer)
    if (!isOpen) return
    isOpen = false
    // Le focus ne reste pas dans une pilule qui part.
    if (pill.contains(document.activeElement)) after.focus()
    const motion = readMotion()
    if (pill.hidden || motion.still) finishClose()
    else pill.classList.add('is-leaving')
  }
  pill.addEventListener('animationend', (event) => {
    if (event.target === pill && event.animationName.startsWith('media-modes-leave')) {
      if (!isOpen) finishClose()
    }
  })

  host.addEventListener('pointerenter', () => {
    window.clearTimeout(closeTimer)
    if (isOpen || !hasModes()) return
    openTimer = window.setTimeout(open, HOVER_DELAY_MS)
  })
  // Le focus clavier dans la piste garde la pilule ouverte (pas celui d'un
  // clic sur le titre).
  const hasKeyboardFocus = (): boolean => host.querySelector(':focus-visible') !== null
  host.addEventListener('pointerleave', () => {
    window.clearTimeout(openTimer)
    if (!isOpen || hasKeyboardFocus()) return
    closeTimer = window.setTimeout(close, LEAVE_DELAY_MS)
  })
  // Au clavier : le focus sur la piste ouvre la pilule, Tab y entre ; elle
  // se replie quand le focus quitte la piste, ou à Échap.
  host.addEventListener('focusin', (event) => {
    if (event.target instanceof Element && event.target.matches(':focus-visible')) open()
  })
  host.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return
    if (host.matches(':hover')) return
    closeTimer = window.setTimeout(close, LEAVE_DELAY_MS)
  })
  pill.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    close()
  })

  // Petit mouvement au clic : les flèches se mélangent (aléatoire) ou font
  // un demi-tour doux (répétition).
  const bounce = (kind: MediaModeKind): void => {
    const motion = readMotion()
    if (motion.reduced || motion.still) return
    const icon = buttons[kind].querySelector('.media-modes__icon')
    if (!icon) return
    for (const animation of icon.getAnimations()) animation.cancel()
    const style = getComputedStyle(pill)
    if (kind === 'shuffle') {
      const offset = style.getPropertyValue('--media-modes-shuffle-offset').trim() || '0px'
      const angle = style.getPropertyValue('--media-modes-shuffle-angle').trim() || '0deg'
      icon.animate(
        [
          { transform: 'none' },
          { transform: `translateX(calc(${offset} * -1)) rotate(calc(${angle} * -1))` },
          { transform: `translateX(${offset}) rotate(${angle})` },
          { transform: 'none' }
        ],
        { duration: motion.moyen, easing: motion.pose }
      )
    } else {
      icon.animate([{ transform: 'rotate(-180deg)' }, { transform: 'none' }], {
        duration: motion.long,
        easing: motion.pose
      })
    }
  }

  pill.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !track) return
    const kind = event.target.closest<HTMLElement>('.media-modes__button')?.dataset['mode']
    if (kind !== 'shuffle' && kind !== 'repeat') return
    bounce(kind)
    run(kind, track.tabId)
  })

  const fillButton = (
    kind: MediaModeKind,
    state: MediaShuffle | MediaRepeat | null,
    label: { state: string; next: string } | null
  ): void => {
    const button = buttons[kind]
    button.hidden = state === null
    if (state === null || !label) return
    button.dataset['state'] = state
    button.setAttribute('aria-pressed', String(state !== 'off'))
    button.setAttribute('aria-label', `${label.state}. ${label.next}`)
    button.title = `${label.state}\n${label.next}`
  }

  const update = (next: MediaTrack | null): void => {
    track = next
    const shuffle = track?.shuffle ?? null
    const repeat = track?.repeat ?? null
    fillButton('shuffle', shuffle, shuffle === null ? null : shuffleLabel(shuffle))
    fillButton('repeat', repeat, repeat === null ? null : repeatLabel(repeat))

    // Badge : seulement les modes actifs.
    const isShuffleOn = shuffle !== null && shuffle !== 'off'
    const isRepeatOn = repeat !== null && repeat !== 'off'
    badgeIcons.shuffle.hidden = !isShuffleOn
    badgeIcons.repeat.hidden = !isRepeatOn
    if (shuffle) badgeIcons.shuffle.dataset['state'] = shuffle
    if (repeat) badgeIcons.repeat.dataset['state'] = repeat
    badge.hidden = !isShuffleOn && !isRepeatOn

    if (!hasModes()) close()
    else if (isOpen) place()
  }

  return { update }
}
