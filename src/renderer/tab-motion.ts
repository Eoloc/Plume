// Mouvement des onglets de la barre (PLU-83, docs/DA.md) : un onglet qui
// arrive sort de ce qui l'a ouvert et se pose, un onglet qui part s'efface
// (ou s'envole, archivé), les autres glissent à leur nouvelle place, et le
// fond de l'onglet actif glisse d'un onglet à l'autre. tab-bar.ts décide quoi
// animer à chaque nouvel état du main ; ce module sait comment.
//
// Tout passe par l'API Web Animations (element.animate), sur `transform` et
// `opacity` seulement : le GPU les anime sans recalculer la mise en page, même
// avec 40 onglets. Aucune animation ne bloque un clic : un nouvel état pendant
// une animation la remplace, en partant de là où on voit l'élément.
//
// Les durées et les courbes sont lues dans tokens.css : en mouvements réduits
// (prefers-reduced-motion), elles deviennent des fondus de 100 ms, et rien ne
// se déplace plus. Fenêtre réduite (barre cachée), rien n'est animé : une
// animation y attendrait le retour de la fenêtre pour se jouer.

// Nom des animations de déplacement (slideFrom), pour les retrouver.
const SLIDE = 'tab-slide'
// Éléments d'une liste qui arrivent l'un après l'autre : 8 au plus, les
// suivants arrivent avec le 8e (docs/DA.md, --cascade).
const MAX_CASCADE = 8

export interface Point {
  x: number
  y: number
}

// Jetons du mouvement, lus au moment d'animer.
export interface Motion {
  // Mouvements réduits : des fondus seulement.
  reduced: boolean
  // Barre cachée : aucune animation.
  still: boolean
  pose: string
  envol: string
  ressort: string
  court: number
  moyen: number
  long: number
  courtSortie: number
  moyenSortie: number
  cascade: number
  // Taille de départ d'un onglet qui arrive, d'arrivée d'un onglet qui part.
  enterScale: number
  exitScale: number
}

export function readMotion(): Motion {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string): string => style.getPropertyValue(name).trim()
  const number = (name: string): number => parseFloat(value(name)) || 0
  return {
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    still: document.visibilityState === 'hidden',
    pose: value('--ease-pose'),
    envol: value('--ease-envol'),
    ressort: value('--ease-ressort'),
    court: number('--duree-court'),
    moyen: number('--duree-moyen'),
    long: number('--duree-long'),
    courtSortie: number('--duree-court-sortie'),
    moyenSortie: number('--duree-moyen-sortie'),
    cascade: number('--cascade'),
    enterScale: number('--tab-enter-scale') || 1,
    exitScale: number('--tab-exit-scale') || 1
  }
}

// Décalage du index-ième élément d'une liste qui arrive (ou part) en cascade.
export function cascadeDelay(index: number, motion: Motion): number {
  return Math.min(index, MAX_CASCADE - 1) * motion.cascade
}

export function centerOf(rect: DOMRect): Point {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

// Point juste au-delà du bord extérieur de la barre (celui opposé à la page),
// en face de `rect` : d'où revient un onglet rouvert.
export function barEdge(bar: HTMLElement, rect: DOMRect): Point {
  const edge = bar.getBoundingClientRect()
  const { x, y } = centerOf(rect)
  switch (document.documentElement.dataset['position']) {
    case 'right':
      return { x: edge.right + rect.width / 2, y }
    case 'top':
      return { x, y: edge.top - rect.height / 2 }
    case 'bottom':
      return { x, y: edge.bottom + rect.height / 2 }
    default:
      return { x: edge.left - rect.width / 2, y }
  }
}

function cancelAnimations(element: Element): void {
  for (const animation of element.getAnimations()) animation.cancel()
}

// Termine d'un coup les déplacements en cours : avant de mesurer les places
// (au début d'un glisser-déposer), chaque élément doit être à la sienne.
export function finishSlides(elements: Iterable<Element>): void {
  for (const element of elements) {
    for (const animation of element.getAnimations()) {
      if (animation.id === SLIDE) animation.finish()
    }
  }
}

// Les éléments qui ont changé de place glissent de leur ancienne position
// (before, mesurée avant le changement, déplacements en cours compris) à la
// nouvelle (technique FLIP : chacun est d'abord décalé pour paraître ne pas
// avoir bougé, puis le décalage est retiré). Les deux onglets d'une vue
// partagée qui se forme glissent ainsi l'un vers l'autre ; ceux d'une vue
// partagée déplacée suivent simplement son cadre. Un élément lâché après un
// glisser-déposer (.is-dropped) se pose avec un léger rebond. delay : le
// temps de laisser partir les onglets archivés.
export function slideFrom(before: Map<HTMLElement, DOMRect>, motion: Motion, delay = 0): void {
  for (const element of before.keys()) {
    for (const animation of element.getAnimations()) {
      if (animation.id === SLIDE) animation.cancel()
    }
    // Les décalages d'un glisser-déposer s'effacent sans transition.
    element.style.transition = 'none'
    element.style.transform = ''
  }
  // Toutes les mesures d'abord, puis toutes les écritures : une seule mise en page.
  const offsets = new Map(
    Array.from(before, ([element, rect]) => {
      const after = element.getBoundingClientRect()
      return [element, { x: rect.left - after.left, y: rect.top - after.top }]
    })
  )
  for (const [element, offset] of offsets) {
    const isDropped = element.classList.contains('is-dropped')
    element.classList.remove('is-dropped')
    // Un onglet d'une vue partagée glisse déjà avec son cadre.
    const parent = element.parentElement ? offsets.get(element.parentElement) : undefined
    const x = offset.x - (parent?.x ?? 0)
    const y = offset.y - (parent?.y ?? 0)
    const isStill = motion.reduced || motion.still
    if (isStill || !element.isConnected || (Math.abs(x) < 0.5 && Math.abs(y) < 0.5)) {
      continue
    }
    const animation = element.animate(
      [{ transform: `translate(${String(x)}px, ${String(y)}px)` }, { transform: 'none' }],
      {
        duration: motion.moyen,
        easing: isDropped ? motion.ressort : motion.pose,
        delay,
        fill: 'backwards'
      }
    )
    animation.id = SLIDE
  }
  for (const element of before.keys()) element.style.transition = ''
}

// Onglet qui arrive : il part de `from` (le bouton « + », l'onglet qui l'a
// ouvert, le bord de la barre), un peu plus petit, et se pose à sa place.
// Sans point de départ, ou en mouvements réduits, il apparaît en fondu.
export function enter(element: HTMLElement, from: Point | null, motion: Motion, delay = 0): void {
  if (motion.still) return
  let start = 'none'
  if (from && !motion.reduced) {
    const to = centerOf(element.getBoundingClientRect())
    const scale = String(motion.enterScale)
    start = `translate(${String(from.x - to.x)}px, ${String(from.y - to.y)}px) scale(${scale})`
  }
  element.animate(
    [
      { opacity: 0, transform: start },
      { opacity: 1, transform: 'none' }
    ],
    { duration: motion.moyen, easing: motion.pose, delay, fill: 'backwards' }
  )
}

// Onglet (ou vue partagée) qui quitte la barre : il sort du flux de sa zone,
// là où on le voyait (rect), pour que les autres glissent aussitôt à sa place
// (slideFrom), puis s'efface en se repliant. Archivé (archiveIndex : son rang
// parmi les onglets archivés ensemble), il s'envole vers le bas de la zone,
// en cascade. L'élément est retiré à la fin.
export function leave(
  element: HTMLElement,
  rect: DOMRect,
  zone: HTMLElement,
  motion: Motion,
  archiveIndex: number | null
): void {
  if (motion.reduced || motion.still) {
    // Pas de place pour un fondu : les autres onglets prennent la sienne tout de suite.
    element.remove()
    return
  }
  cancelAnimations(element)
  element.classList.add('is-leaving')
  // Son fond d'onglet actif repart déjà vers le nouvel onglet actif.
  element.classList.remove('is-active')
  element.removeAttribute('data-tab-id')
  element.removeAttribute('role')
  element.setAttribute('aria-hidden', 'true')
  // Posé par-dessus la zone, en dernier : les places des autres ne changent pas.
  const origin = zone.getBoundingClientRect()
  element.style.position = 'absolute'
  element.style.left = `${String(rect.left - origin.left - zone.clientLeft + zone.scrollLeft)}px`
  element.style.top = `${String(rect.top - origin.top - zone.clientTop + zone.scrollTop)}px`
  element.style.width = `${String(rect.width)}px`
  element.style.height = `${String(rect.height)}px`
  element.style.transform = ''
  zone.append(element)

  const end =
    archiveIndex === null
      ? `scale(${String(motion.exitScale)})`
      : `translateY(${String(Math.max(rect.height, origin.bottom - rect.top))}px)`
  const animation = element.animate(
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: end }
    ],
    {
      duration: motion.moyenSortie,
      easing: motion.envol,
      delay: archiveIndex === null ? 0 : cascadeDelay(archiveIndex, motion),
      fill: 'both'
    }
  )
  animation.onfinish = () => {
    element.remove()
  }
}

// Temps que mettent `count` onglets archivés ensemble à s'envoler : la liste
// ne se resserre qu'ensuite.
export function archiveDuration(count: number, motion: Motion): number {
  return count === 0 || motion.reduced || motion.still
    ? 0
    : cascadeDelay(count - 1, motion) + motion.moyenSortie
}

// Fond de l'onglet actif (.tab__highlight) : chaque onglet a le sien, un seul
// est visible à la fois. Quand l'onglet actif change, le fond du nouveau part
// de là où l'on voyait l'ancien (from) et glisse jusqu'à lui, en épousant sa
// taille (vue partagée, onglet épinglé de la barre horizontale) : on ne voit
// qu'un fond qui se déplace. Comme il appartient à son onglet, il le suit
// pendant un glisser-déposer ou un réordonnancement.
export function slideHighlight(highlight: HTMLElement, from: DOMRect, motion: Motion): void {
  cancelAnimations(highlight)
  if (motion.still) return
  if (motion.reduced) {
    fadeHighlight(highlight, true, motion)
    return
  }
  const to = highlight.getBoundingClientRect()
  if (to.width === 0 || to.height === 0) return
  const x = String(from.left - to.left)
  const y = String(from.top - to.top)
  const scale = `${String(from.width / to.width)}, ${String(from.height / to.height)}`
  highlight.animate(
    [{ transform: `translate(${x}px, ${y}px) scale(${scale})` }, { transform: 'none' }],
    { duration: motion.long, easing: motion.ressort }
  )
}

// Le fond apparaît (isIn) ou s'efface sur place : pas d'onglet actif avant
// ou après (Plume Mail affiché), ou onglet actif qui arrive avec le sien.
export function fadeHighlight(highlight: HTMLElement, isIn: boolean, motion: Motion): void {
  cancelAnimations(highlight)
  if (motion.still) return
  highlight.animate([{ opacity: isIn ? 0 : 1 }, { opacity: isIn ? 1 : 0 }], {
    duration: isIn ? motion.court : motion.courtSortie,
    easing: isIn ? motion.pose : motion.envol
  })
}

// Onglet qui change de zone (épinglé, désépinglé, déposé dans l'autre zone) :
// la liste, qui défile, couperait l'onglet qui en sort ou y entre. Sa copie
// flottante (ghost, posée sur la barre, tab-drag.ts) vole de `from` à sa
// nouvelle place, pendant que l'onglet y attend caché (.is-landing). Renvoie
// de quoi la poser tout de suite, quand un nouvel état arrive pendant le vol.
export function fly(
  root: HTMLElement,
  ghost: HTMLElement,
  from: DOMRect,
  motion: Motion,
  isDropped: boolean
): () => void {
  const to = root.getBoundingClientRect()
  const land = (): void => {
    ghost.remove()
    root.classList.remove('is-landing')
  }
  if (motion.reduced || motion.still || to.width === 0 || to.height === 0) {
    land()
    return land
  }
  root.classList.add('is-landing')
  ghost.classList.add('tab-ghost--flying')
  ghost.style.width = `${String(to.width)}px`
  ghost.style.height = `${String(to.height)}px`
  const animation = ghost.animate(
    [
      { transform: `translate(${String(from.left)}px, ${String(from.top)}px)` },
      { transform: `translate(${String(to.left)}px, ${String(to.top)}px)` }
    ],
    { duration: motion.moyen, easing: isDropped ? motion.ressort : motion.pose, fill: 'forwards' }
  )
  animation.onfinish = land
  return () => {
    animation.cancel()
    land()
  }
}
