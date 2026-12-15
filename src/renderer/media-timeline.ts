// Barre de temps du mini-lecteur (PLU-90, media-player.ts) : le temps écoulé,
// une barre de progression et la durée de la piste. Un clic ou un glissement
// sur la barre va à ce moment de la piste (commande media.seek) ; au clavier,
// ← et → reculent ou avancent de 10 s, Début revient au début.
//
// Le main n'envoie la position qu'à ses sauts (lecture, pause, déplacement,
// nouvelle piste) : la barre la fait avancer elle-même, une image par
// rafraîchissement de l'écran, en ne touchant qu'à transform. Pas de barre
// pour un direct ou une piste sans durée connue ; une page qui ne permet pas
// d'aller à un autre moment garde une barre qui avance, sans poignée.

import {
  formatMediaTime,
  MEDIA_SEEK_STEP_S,
  mediaElapsed,
  type MediaPosition,
  type MediaTrack
} from '../shared/media'
import type { TabId } from '../shared/ipc'

// Moment choisi sur la barre : il s'affiche tout de suite, le temps que la
// page s'y rende et que le main le confirme, au plus ce délai.
const OPTIMISTIC_SEEK_MS = 1500
// Écart toléré entre le moment choisi et celui que confirme la page.
const SEEK_TOLERANCE_S = 2

export interface MediaTimeline {
  root: HTMLElement
  // Piste affichée (null : aucune), et si elle joue (choix du clic compris).
  update: (track: MediaTrack | null, isPlaying: boolean) => void
}

export function createMediaTimeline(seek: (tabId: TabId, time: number) => void): MediaTimeline {
  const root = document.createElement('div')
  root.className = 'media-timeline'
  root.hidden = true

  const elapsedText = document.createElement('span')
  elapsedText.className = 'media-timeline__time'
  const durationText = document.createElement('span')
  durationText.className = 'media-timeline__time'

  // La barre : une zone de clic plus haute que le trait qu'on voit.
  const bar = document.createElement('div')
  bar.className = 'media-timeline__bar'
  bar.setAttribute('role', 'slider')
  bar.setAttribute('aria-label', 'Position dans la piste')
  bar.setAttribute('aria-valuemin', '0')
  bar.tabIndex = -1
  const line = document.createElement('span')
  line.className = 'media-timeline__line'
  const fill = document.createElement('span')
  fill.className = 'media-timeline__fill'
  const thumb = document.createElement('span')
  thumb.className = 'media-timeline__thumb'
  line.append(fill)
  bar.append(line, thumb)
  root.append(elapsedText, bar, durationText)

  let track: MediaTrack | null = null
  let isPlaying = false
  // Moment choisi sur la barre, en attendant la confirmation de la page.
  let pending: { tabId: TabId; position: MediaPosition; until: number } | null = null
  // Glissement en cours : le moment visé, pas encore envoyé.
  let dragTime: number | null = null
  let frame: number | null = null
  let shownSecond = -1
  // Largeur de la barre, relue seulement quand elle change.
  let barWidth = 0
  new ResizeObserver(([entry]) => {
    barWidth = entry?.contentRect.width ?? 0
    draw()
  }).observe(bar)

  // Position à afficher : celle du main, sauf moment choisi pas encore confirmé.
  const positionOf = (current: MediaTrack): MediaPosition | null => {
    const position = current.position
    if (pending?.tabId !== current.tabId || Date.now() > pending.until) return position
    if (position && position.at > pending.position.at) {
      const now = Date.now()
      const gap = Math.abs(
        mediaElapsed(position, isPlaying, now) - mediaElapsed(pending.position, isPlaying, now)
      )
      if (gap < SEEK_TOLERANCE_S) {
        pending = null
        return position
      }
    }
    return pending.position
  }

  const draw = (): void => {
    const position = track ? positionOf(track) : null
    if (!position) return
    const elapsed = dragTime ?? mediaElapsed(position, isPlaying, Date.now())
    const ratio = position.duration > 0 ? elapsed / position.duration : 0
    fill.style.transform = `scaleX(${String(ratio)})`
    thumb.style.transform = `translateX(${String(ratio * barWidth)}px)`
    const second = Math.floor(elapsed)
    if (second !== shownSecond) {
      shownSecond = second
      elapsedText.textContent = formatMediaTime(elapsed)
      bar.setAttribute('aria-valuenow', String(second))
      bar.setAttribute('aria-valuetext', formatMediaTime(elapsed))
    }
  }

  // Tant que la piste joue (ou qu'on glisse), la barre avance à chaque image.
  const loop = (): void => {
    draw()
    frame = isPlaying || dragTime !== null ? requestAnimationFrame(loop) : null
  }
  const start = (): void => {
    if (frame === null) frame = requestAnimationFrame(loop)
  }
  const stop = (): void => {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
  }

  const update = (next: MediaTrack | null, playing: boolean): void => {
    track = next
    isPlaying = playing
    const position = next?.position ?? null
    root.hidden = position === null
    if (!next || !position) {
      stop()
      dragTime = null
      return
    }
    root.classList.toggle('is-seekable', next.canSeek)
    bar.tabIndex = next.canSeek ? 0 : -1
    bar.setAttribute('aria-disabled', String(!next.canSeek))
    bar.setAttribute('aria-valuemax', String(Math.floor(position.duration)))
    durationText.textContent = formatMediaTime(position.duration)
    shownSecond = -1
    draw()
    if (isPlaying) start()
    else if (dragTime === null) stop()
  }

  // Va à un moment de la piste affichée, et l'affiche aussitôt.
  const seekTo = (time: number): void => {
    const position = track?.position
    if (!track?.canSeek || !position) return
    const target = Math.min(position.duration, Math.max(0, time))
    const now = Date.now()
    pending = {
      tabId: track.tabId,
      position: { ...position, elapsed: target, at: now },
      until: now + OPTIMISTIC_SEEK_MS
    }
    seek(track.tabId, target)
    shownSecond = -1
    draw()
  }

  // Moment de la piste sous le pointeur.
  const timeAt = (clientX: number): number => {
    const { left, width } = bar.getBoundingClientRect()
    const ratio = width > 0 ? Math.min(1, Math.max(0, (clientX - left) / width)) : 0
    return ratio * (track?.position?.duration ?? 0)
  }

  bar.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !track?.canSeek) return
    event.preventDefault()
    bar.setPointerCapture(event.pointerId)
    root.classList.add('is-dragging')
    dragTime = timeAt(event.clientX)
    shownSecond = -1
    start()
  })
  bar.addEventListener('pointermove', (event) => {
    if (dragTime === null) return
    dragTime = timeAt(event.clientX)
    shownSecond = -1
  })
  const endDrag = (commit: boolean): void => {
    if (dragTime === null) return
    const time = dragTime
    dragTime = null
    root.classList.remove('is-dragging')
    if (commit) seekTo(time)
    shownSecond = -1
    draw()
    if (!isPlaying) stop()
  }
  bar.addEventListener('pointerup', () => {
    endDrag(true)
  })
  bar.addEventListener('pointercancel', () => {
    endDrag(false)
  })
  bar.addEventListener('keydown', (event) => {
    const position = track ? positionOf(track) : null
    if (!position) return
    const elapsed = mediaElapsed(position, isPlaying, Date.now())
    if (event.key === 'ArrowLeft') seekTo(elapsed - MEDIA_SEEK_STEP_S)
    else if (event.key === 'ArrowRight') seekTo(elapsed + MEDIA_SEEK_STEP_S)
    else if (event.key === 'Home') seekTo(0)
    else return
    event.preventDefault()
  })

  return { root, update }
}
