// Bulle du volume (PLU-96) : à chaque cran de molette sur le haut-parleur
// d'un onglet, une petite bulle apparaît à côté de lui avec une jauge et le
// pourcentage (« 60 % »), mise à jour en direct, puis s'efface
// VOLUME_BUBBLE_MS après le dernier cran. Même bulle quand le volume change
// par la molette sur le lecteur de la barre horizontale, ou ailleurs
// (palette, menu de l'onglet) : sur le haut-parleur de l'onglet s'il est
// visible, sinon sur l'onglet, sinon près du lecteur. Le curseur du lecteur
// de la barre latérale affiche lui-même le niveau : il fait taire la bulle
// (quiet).
//
// Posée par-dessus la barre (position fixed), elle passe au-dessus des
// onglets sans être coupée par le défilement de leur liste. Elle ne prend
// pas la souris, ne crée pas de zone de déplacement de la fenêtre (PLU-95,
// bar.css) et disparaît tout à fait (hidden) une fois effacée. Les lecteurs
// d'écran l'annoncent (role="status").

import type { TabId, TabsState } from '../shared/ipc'
import { formatVolume, stepVolume, volumeIcon, volumeLabel } from '../shared/tab-audio'

// La bulle reste ce délai après le dernier changement.
const VOLUME_BUBBLE_MS = 1200
// Un niveau prévu ici (molette) l'emporte ce délai sur l'état du main, qui
// peut encore annoncer les crans précédents : la jauge ne revient pas en arrière.
const PREDICTION_MS = 600
// Changement venu du curseur du lecteur : pas de bulle pendant ce délai.
const QUIET_MS = 1000
// Écart entre la bulle et ce qu'elle désigne, et marge avec les bords de la barre.
const GAP_PX = 6

interface Level {
  volume: number
  isMuted: boolean
}

export interface VolumeBubble {
  // Un pas de volume demandé à la molette (delta : +0,05, −0,05…), envoyé
  // au main par l'appelant : la bulle montre aussitôt le niveau prévu.
  step: (tabId: TabId, delta: number) => void
  // Le curseur du lecteur règle cet onglet : pas de bulle pour lui.
  quiet: (tabId: TabId) => void
}

export function setupVolumeBubble(bar: HTMLElement): VolumeBubble {
  const { tabs } = window.plume

  const bubble = document.createElement('div')
  bubble.className = 'volume-bubble'
  bubble.setAttribute('role', 'status')
  bubble.hidden = true
  const icon = document.createElement('span')
  icon.className = 'volume-bubble__icon'
  icon.setAttribute('aria-hidden', 'true')
  const gauge = document.createElement('span')
  gauge.className = 'volume-bubble__gauge'
  gauge.setAttribute('aria-hidden', 'true')
  const fill = document.createElement('span')
  fill.className = 'volume-bubble__fill'
  gauge.append(fill)
  const text = document.createElement('span')
  text.className = 'volume-bubble__text'
  // Annonce des lecteurs d'écran, sans l'icône ni la jauge.
  const spoken = document.createElement('span')
  spoken.className = 'volume-bubble__spoken'
  bubble.append(icon, gauge, text, spoken)
  bar.append(bubble)

  // Dernier niveau connu de chaque onglet (état du main, ou prévu ici).
  const levels = new Map<TabId, Level>()
  const predictedUntil = new Map<TabId, number>()
  const quietUntil = new Map<TabId, number>()
  let shownTabId: TabId | null = null
  let timer: number | null = null

  // Ce que désigne la bulle : le haut-parleur de l'onglet, sinon l'onglet,
  // s'il est visible dans la liste ; sinon le lecteur.
  const anchorOf = (tabId: TabId): DOMRect | null => {
    const tab = bar.querySelector<HTMLElement>(`.tab[data-tab-id="${String(tabId)}"]`)
    const speaker = tab?.querySelector<HTMLElement>('.tab__audio')
    for (const element of [speaker, tab]) {
      if (!element) continue
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      // Hors de la partie visible de la liste qui défile.
      const list = element.closest<HTMLElement>('.tab-list, .bar__pinned')
      const view = list?.getBoundingClientRect()
      if (view && (rect.bottom <= view.top || rect.top >= view.bottom)) continue
      if (view && (rect.right <= view.left || rect.left >= view.right)) continue
      return rect
    }
    const player = bar.querySelector<HTMLElement>('.media-player:not([hidden])')
    const rect = player?.getBoundingClientRect()
    return rect && rect.width > 0 ? rect : null
  }

  // Au-dessus de ce qu'elle désigne, sinon dessous, sinon à côté (barre
  // horizontale, trop basse) ; toujours dans la barre.
  const place = (anchor: DOMRect): void => {
    // Taille de mise en page, sans l'échelle d'une apparition en cours.
    const width = bubble.offsetWidth
    const height = bubble.offsetHeight
    const maxX = Math.max(GAP_PX, innerWidth - width - GAP_PX)
    const clampX = (x: number): number => Math.min(maxX, Math.max(GAP_PX, x))
    const centerX = anchor.left + anchor.width / 2 - width / 2
    let x = clampX(centerX)
    let y = anchor.top - height - GAP_PX
    let origin = 'center bottom'
    if (y < GAP_PX) {
      y = anchor.bottom + GAP_PX
      origin = 'center top'
    }
    if (y + height > innerHeight - GAP_PX) {
      // Pas de place au-dessus ni dessous : à droite, sinon à gauche.
      y = Math.max(0, anchor.top + anchor.height / 2 - height / 2)
      const right = anchor.right + GAP_PX
      x = right + width <= innerWidth - GAP_PX ? right : clampX(anchor.left - width - GAP_PX)
      origin = x >= anchor.right ? 'left center' : 'right center'
    }
    // translate et non transform : l'apparition (scale) part de ce point.
    bubble.style.translate = `${String(Math.round(x))}px ${String(Math.round(y))}px`
    bubble.style.setProperty('--volume-bubble-origin', origin)
  }

  const hide = (): void => {
    timer = null
    shownTabId = null
    bubble.classList.add('is-leaving')
  }
  bubble.addEventListener('animationend', (event) => {
    if (event.animationName === 'volume-bubble-leave' && bubble.classList.contains('is-leaving')) {
      bubble.hidden = true
      bubble.classList.remove('is-leaving')
    }
  })

  const show = (tabId: TabId, { volume, isMuted }: Level): void => {
    const anchor = anchorOf(tabId)
    if (!anchor) return
    const level = volumeIcon(isMuted, volume)
    bubble.dataset['level'] = level
    const shown = isMuted ? 0 : volume
    fill.style.transform = `scaleX(${String(shown)})`
    const label = isMuted ? 'Son coupé' : formatVolume(volume)
    if (text.textContent !== label) text.textContent = label
    const announce = isMuted ? `${volumeLabel(volume)}, son coupé` : volumeLabel(volume)
    if (spoken.textContent !== announce) spoken.textContent = announce
    const isEntering = bubble.hidden || bubble.classList.contains('is-leaving')
    bubble.classList.remove('is-leaving')
    bubble.hidden = false
    // Une autre bulle (autre onglet) repart de son déclencheur.
    if (isEntering || shownTabId !== tabId) {
      place(anchor)
      bubble.classList.add('is-entering')
      // Déjà jouée pour la bulle précédente : elle repart du début.
      for (const animation of bubble.getAnimations()) {
        animation.currentTime = 0
        animation.play()
      }
    }
    shownTabId = tabId
    if (timer !== null) window.clearTimeout(timer)
    timer = window.setTimeout(hide, VOLUME_BUBBLE_MS)
  }

  // Changements venus d'ailleurs (palette, menu, autre fenêtre de commande) :
  // le niveau d'un onglet a changé depuis le dernier état.
  const onTabs = (state: TabsState): void => {
    const now = Date.now()
    const next = new Map<TabId, Level>()
    for (const { id, volume, isMuted } of state.tabs) next.set(id, { volume, isMuted })
    for (const { tabId, volume, isMuted } of state.media) next.set(tabId, { volume, isMuted })
    let changed: TabId | null = null
    for (const [id, level] of next) {
      if ((predictedUntil.get(id) ?? 0) > now) continue
      const known = levels.get(id)
      levels.set(id, level)
      if (known && known.volume !== level.volume && (quietUntil.get(id) ?? 0) <= now) {
        changed = id
      }
    }
    if (changed !== null) {
      const level = levels.get(changed)
      if (level) show(changed, level)
    }
  }
  tabs.onStateChange(onTabs)
  void tabs.getState().then(onTabs)

  return {
    step: (tabId, delta) => {
      const known = levels.get(tabId)
      if (!known) return
      // Régler le volume d'un onglet coupé rétablit son son (src/main/tabs.ts).
      const level = { volume: stepVolume(known.volume, delta), isMuted: false }
      levels.set(tabId, level)
      predictedUntil.set(tabId, Date.now() + PREDICTION_MS)
      show(tabId, level)
    },
    quiet: (tabId) => {
      quietUntil.set(tabId, Date.now() + QUIET_MS)
    }
  }
}
