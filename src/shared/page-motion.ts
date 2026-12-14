// Mouvement des pages de la vue partagée (PLU-84, docs/DA.md, technique du
// voile) : la former, inverser ses pages, la quitter. Le main
// (src/main/page-motion.ts) capture les pages affichées avant le changement ;
// le voile (src/renderer/page-motion.ts) anime ces captures de leur ancienne
// place à la nouvelle, puis les vraies pages sont posées dessous. Ce module
// décide seulement quelle carte fait quoi.

import type { Bounds } from './layout'
import type { TabId } from './ipc'

// Page affichée, avant ou après le changement, en coordonnées de la fenêtre.
export interface PageFrame {
  id: TabId
  bounds: Bounds
}

// - move : la page change de côté en gardant sa taille (« Inverser les
//   pages ») : sa capture glisse ;
// - resize : la page change de taille (elle rejoint sa moitié, ou s'élargit
//   en quittant la vue partagée) : sa capture reste en place et le cadre qui
//   la découpe passe de l'ancienne place à la nouvelle ;
// - enter : la page n'était pas affichée : elle arrive en glissant depuis le
//   bord de la zone de son côté (ou en fondu, si elle prend la place exacte
//   d'une page qui part) ;
// - leave : la page n'est plus affichée : elle s'efface sur place.
export type PageMotionKind = 'move' | 'resize' | 'enter' | 'leave'

// Carte animée par le voile, en coordonnées du voile (posé sur la zone des
// pages). from : où on la voit au début ; to : où on la voit à la fin.
export interface PageMotionCard {
  id: TabId
  kind: PageMotionKind
  from: Bounds
  to: Bounds
}

function sameBounds(a: Bounds, b: Bounds): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function relative({ x, y, width, height }: Bounds, area: Bounds): Bounds {
  return { x: x - area.x, y: y - area.y, width, height }
}

// Cartes à animer pour passer des pages `before` aux pages `after`, dans la
// zone des pages `area`, de la plus basse à la plus haute : celles qui
// partent dessous, puis les autres, la page qui a le clavier (activeId) au
// dessus. Une page qui ne bouge pas n'a pas de carte : sa vraie vue reste
// affichée. Sans changement, la liste est vide.
export function planPageMotion(
  before: readonly PageFrame[],
  after: readonly PageFrame[],
  area: Bounds,
  activeId: TabId | null
): PageMotionCard[] {
  const leaving: PageMotionCard[] = []
  for (const { id, bounds } of before) {
    if (after.some((frame) => frame.id === id)) continue
    const from = relative(bounds, area)
    leaving.push({ id, kind: 'leave', from, to: from })
  }

  const staying: PageMotionCard[] = []
  for (const { id, bounds } of after) {
    const to = relative(bounds, area)
    const previous = before.find((frame) => frame.id === id)
    if (previous) {
      const from = relative(previous.bounds, area)
      if (sameBounds(from, to)) continue
      const kind = from.width === to.width && from.height === to.height ? 'move' : 'resize'
      staying.push({ id, kind, from, to })
      continue
    }
    // À la place exacte d'une page qui part : un fondu de l'une à l'autre.
    if (leaving.some((card) => sameBounds(card.from, to))) {
      staying.push({ id, kind: 'enter', from: to, to })
      continue
    }
    // Sinon, elle arrive du bord de la zone de son côté.
    const isRight = to.x + to.width / 2 > area.width / 2
    const from = { ...to, x: isRight ? to.x + to.width : to.x - to.width }
    staying.push({ id, kind: 'enter', from, to })
  }
  staying.sort((a, b) => Number(a.id === activeId) - Number(b.id === activeId))
  return [...leaving, ...staying]
}

// « Réduire les animations » : plus aucun déplacement. Les pages sont posées
// tout de suite à leur nouvelle place, et les captures de celles qui ont
// bougé s'effacent par-dessus, à leur ancienne place.
export function fadePageMotion(cards: readonly PageMotionCard[]): PageMotionCard[] {
  return cards
    .filter((card) => card.kind !== 'enter')
    .map((card) => ({ ...card, kind: 'leave', to: card.from }))
}
