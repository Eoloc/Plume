// Les pastilles des espaces (space-switcher.ts), vues comme une cible du
// glisser-déposer des onglets (tab-drag.ts, PLU-106), comme dans Arc :
// - survolée par un onglet glissé, la pastille d'un autre espace grossit, prend
//   un halo de sa couleur et montre le nom de l'espace ; la copie flottante de
//   l'onglet se réduit en petite pastille (.tab-ghost--space, tab-bar.css) ;
// - lâché dessus, l'onglet part dans cet espace et la fenêtre reste où elle
//   est (Maj enfoncée : elle le suit). La copie file vers la pastille et s'y
//   fond, la pastille l'« avale » avec un petit rebond et un bref halo ;
// - en s'y attardant (SPACE_DWELL_DELAY), la fenêtre passe à cet espace avec
//   l'onglet, et le glissement continue dans sa liste (tab-bar.ts).
// La pastille de l'espace affiché n'est pas une cible. Le cadre entier d'une
// vue partagée part avec ses deux onglets ; un onglet saisi seul la quitte.
//
// Sous macOS, le pavé tactile fait un petit « clic » (PLU-100) quand une
// pastille devient la cible, et au dépôt.

import type { TabId } from '../shared/ipc'
import type { SpaceId } from '../shared/spaces'
import { haptic } from './haptics'
import { centerOf, readMotion } from './tab-motion'
import type { TabDropTarget } from './tab-drag'

// Marge (px) autour d'une pastille où la souris la vise encore.
const DOT_SLACK = 4
// Temps (ms) à s'attarder sur une pastille, presque immobile, pour passer à
// son espace sans lâcher l'onglet. Un peu plus long que pour proposer une vue
// partagée (tab-drop-intent.ts) : changer d'espace est un geste plus fort.
export const SPACE_DWELL_DELAY = 600
// Taille de la copie qui disparaît dans la pastille, de la pastille qui
// rebondit en l'avalant, et du halo qui s'en échappe.
const SWALLOW_SCALE = 0.2
const BOUNCE_SCALE = 1.3
const HALO_SCALE = 3.4

export interface SpaceDropActions {
  // L'onglet lâché sur une pastille part dans son espace ; follow : Maj
  // était enfoncée, on le suit. withSplit : le cadre d'une vue partagée.
  send: (id: TabId, spaceId: SpaceId, follow: boolean, withSplit: boolean) => void
  // La souris s'est attardée sur une pastille : la fenêtre passe à son espace
  // avec l'onglet, le glissement continue.
  dwell: (id: TabId, spaceId: SpaceId, withSplit: boolean) => void
}

function spaceIdOf(dot: HTMLElement): SpaceId {
  return Number(dot.dataset['spaceId'])
}

// La copie flottante file vers la pastille en rétrécissant, puis s'y fond ;
// la pastille rebondit et lâche un bref halo de sa couleur. En mouvements
// réduits, des fondus seulement.
function swallow(ghost: HTMLElement, dot: HTMLElement): void {
  const motion = readMotion()
  if (motion.still) {
    ghost.remove()
    return
  }
  const target = centerOf(dot.getBoundingClientRect())
  const size = ghost.getBoundingClientRect()
  const to = `translate(${String(target.x - size.width / 2)}px, ${String(target.y - size.height / 2)}px) scale(${String(SWALLOW_SCALE)})`
  const flight = ghost.animate(
    motion.reduced
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { transform: ghost.style.transform, opacity: 1 },
          { transform: to, opacity: 0 }
        ],
    { duration: motion.court, easing: motion.envol, fill: 'forwards' }
  )
  flight.onfinish = () => {
    ghost.remove()
  }
  const arrival = { delay: motion.reduced ? 0 : motion.court }
  if (!motion.reduced) {
    dot.animate([{ transform: `scale(${String(BOUNCE_SCALE)})` }, { transform: 'none' }], {
      ...arrival,
      duration: motion.moyen,
      easing: motion.ressort
    })
  }
  dot.animate(
    [
      { opacity: 0.5, transform: 'scale(1)' },
      { opacity: 0, transform: `scale(${String(motion.reduced ? 1 : HALO_SCALE)})` }
    ],
    { ...arrival, duration: motion.long, easing: motion.pose, pseudoElement: '::after' }
  )
}

export function createSpaceDropTarget(bar: HTMLElement, actions: SpaceDropActions): TabDropTarget {
  const container = bar.querySelector<HTMLElement>('.bar__spaces')
  if (!container) throw new Error('Pastilles des espaces introuvables')

  // Onglet glissé (et s'il s'agit du cadre d'une vue partagée), pastille
  // survolée, attente sur celle-ci.
  let dragged: { id: TabId; isGroup: boolean } | null = null
  let over: HTMLElement | null = null
  let dwellTimer: number | null = null
  // Maj enfoncée : au dépôt, on suit l'onglet.
  let isShift = false
  // Espace affiché, d'après l'état des onglets : sa pastille n'est pas une
  // cible, même avant que les pastilles ne soient redessinées.
  let shownSpaceId: SpaceId | null = null

  const trackShift = (event: KeyboardEvent | PointerEvent): void => {
    isShift = event.shiftKey
  }
  window.addEventListener('keydown', trackShift, true)
  window.addEventListener('keyup', trackShift, true)
  window.addEventListener('pointermove', trackShift, true)
  window.plume.tabs.onStateChange(({ spaceId }) => {
    shownSpaceId = spaceId
  })

  // Pastille d'un autre espace sous la souris (coordonnées dans la page).
  const dotAt = (x: number, y: number): HTMLElement | null => {
    if (container.hidden) return null
    const dots = Array.from(container.querySelectorAll<HTMLElement>('.space-dot:not(.is-active)'))
    return (
      dots.find((dot) => {
        if (spaceIdOf(dot) === shownSpaceId) return false
        const rect = dot.getBoundingClientRect()
        return (
          x >= rect.left - DOT_SLACK &&
          x <= rect.right + DOT_SLACK &&
          y >= rect.top - DOT_SLACK &&
          y <= rect.bottom + DOT_SLACK
        )
      }) ?? null
    )
  }

  const stopDwell = (): void => {
    if (dwellTimer !== null) window.clearTimeout(dwellTimer)
    dwellTimer = null
  }

  // Nouvelle pastille survolée (null : aucune). L'attente repart de zéro.
  const setOver = (dot: HTMLElement | null): void => {
    if (dot === over) return
    over?.classList.remove('is-drop-target')
    stopDwell()
    over = dot
    if (!dot) return
    dot.classList.add('is-drop-target')
    haptic('levelChange')
    dwellTimer = window.setTimeout(() => {
      dwellTimer = null
      // Les pastilles ont pu être redessinées entre-temps.
      if (over !== dot || !dot.isConnected || !dragged) return
      actions.dwell(dragged.id, spaceIdOf(dot), dragged.isGroup)
    }, SPACE_DWELL_DELAY)
  }

  const target: TabDropTarget = {
    ghostClass: 'tab-ghost--space',
    begin: (id, _canSplit, isGroup) => {
      dragged = { id, isGroup }
    },
    hover: (x, y) => {
      const dot = dotAt(x, y)
      setOver(dot)
      return dot !== null
    },
    leave: () => {
      setOver(null)
    },
    drop: (id, ghost) => {
      const dot = over
      const withSplit = dragged?.isGroup ?? false
      target.leave()
      if (!dot?.isConnected) return false
      actions.send(id, spaceIdOf(dot), isShift, withSplit)
      haptic('generic')
      swallow(ghost, dot)
      return true
    }
  }
  return target
}
