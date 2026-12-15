// Ce que veut dire la position de la souris pendant le glissement d'un
// onglet (PLU-91) : le ranger ailleurs dans sa liste, former une vue partagée
// avec l'onglet survolé, ou le confier à une autre zone de la barre (favoris,
// épinglés). Fonctions pures, sans DOM : tab-drag.ts et tab-bar.ts leur
// passent des mesures (en pixels, le long de la barre), les tests aussi.
//
// Ranger d'abord, partager sur intention : glisser à travers la liste
// réordonne toujours. La vue partagée ne se propose que si la souris
// s'attarde, presque immobile, au milieu d'un onglet. Les zones sont
// calculées sur la mise en page affichée, celle où les onglets se sont déjà
// écartés : ce qui est sous la souris est ce qui est testé.

// Part de la taille d'une place, depuis chacun de ses bords, hors de son
// milieu. Au milieu d'un onglet, s'attarder forme une vue partagée.
export const SPLIT_EDGE = 0.25
// Temps (ms) pendant lequel la souris doit rester presque immobile pour
// proposer une vue partagée, et distance (px) qu'elle peut parcourir sans
// annuler l'attente.
export const DWELL_DELAY = 450
export const DWELL_TOLERANCE = 6

// Vrai si `position`, le long de la liste, tombe au milieu d'une place qui
// commence à `start` et mesure `size`, loin de ses bords.
export function isOverMiddle(position: number, start: number, size: number): boolean {
  return position >= start + size * SPLIT_EDGE && position <= start + size * (1 - SPLIT_EDGE)
}

// Une place de la liste autre que celle saisie : début et taille dans la
// liste resserrée (sans la place saisie), et si l'on peut former une vue
// partagée avec elle (un onglet seul qui affiche une page, et un onglet
// saisi qui le peut aussi).
export interface DropSlot {
  start: number
  size: number
  canSplit: boolean
}

// Liste vue par l'onglet saisi : les autres places, la place qu'il libère
// en s'écartant (sa taille et l'espacement), et l'endroit où cette place
// est ouverte (nombre de places avant elle).
export interface DropLayout {
  slots: readonly DropSlot[]
  shift: number
  index: number
}

export type DropIntent =
  // Lâché, l'onglet irait à cette place (comptée en places de la liste resserrée).
  | { kind: 'move'; index: number }
  // Lâché, il formerait une vue partagée avec cette place.
  | { kind: 'split'; target: number }

// Début affiché d'une place : celles qui suivent la place ouverte sont
// décalées de sa taille.
export function shownStart(layout: DropLayout, slot: number): number {
  const start = layout.slots[slot]?.start ?? 0
  return slot >= layout.index ? start + layout.shift : start
}

// Ce que vaut la souris à `pointer` (le long de la liste, dans ses
// coordonnées). isDwelling : elle s'est attardée (trackDwell).
//
// Une place est dépassée quand la souris sort de son milieu du côté opposé
// à la place ouverte : le milieu reste libre pour s'y attarder. Une place
// avec laquelle on ne peut pas former de vue partagée (une vue partagée, un
// onglet vide) est dépassée dès sa moitié. Au-dessus de la première place,
// la souris vaut la première position ; après la dernière, la dernière.
export function dropIntent(pointer: number, layout: DropLayout, isDwelling: boolean): DropIntent {
  const { slots, index } = layout
  if (isDwelling) {
    const target = slots.findIndex(
      (slot, k) => slot.canSplit && isOverMiddle(pointer, shownStart(layout, k), slot.size)
    )
    if (target !== -1) return { kind: 'split', target }
  }
  // Les seuils croissent le long de la liste : le nombre de places dépassées
  // est la nouvelle place, et le décalage qui en découle ne la change pas.
  let next = 0
  slots.forEach((slot, k) => {
    const edge = slot.canSplit ? SPLIT_EDGE : 0.5
    const depth = k < index ? edge : 1 - edge
    if (pointer > shownStart(layout, k) + slot.size * depth) next = k + 1
  })
  return { kind: 'move', index: next }
}

// Attente de la souris : l'endroit où elle s'est arrêtée et depuis quand.
export interface Dwell {
  x: number
  y: number
  since: number
}

// La souris a bougé : l'attente continue tant qu'elle reste près de là où
// elle a commencé, sinon elle recommence ici.
export function trackDwell(dwell: Dwell | null, x: number, y: number, now: number): Dwell {
  if (dwell && Math.hypot(x - dwell.x, y - dwell.y) <= DWELL_TOLERANCE) return dwell
  return { x, y, since: now }
}

// Temps (ms) qu'il reste à attendre ; 0 : la souris s'est attardée.
export function dwellRemaining(dwell: Dwell | null, now: number): number {
  return dwell ? Math.max(0, dwell.since + DWELL_DELAY - now) : DWELL_DELAY
}

// Zones de la barre, de haut en bas (ou de gauche à droite) : favoris,
// épinglés, puis la liste des onglets.
export type BarZone = 'favorites' | 'pinned' | 'list'

// Mesures de la barre, le long de son axe.
export interface BarMeasures {
  // Début de la liste des onglets et du séparateur qui la précède.
  listStart: number
  separatorStart: number
  // Début de la zone des épinglés ; null si elle est vide.
  pinnedStart: number | null
  // Demi-hauteur d'un onglet : la bande, avant le premier onglet d'une
  // zone, qui appartient encore à cette zone.
  reach: number
  // Taille de la case « Épingler ici » qui ouvre une zone des épinglés vide.
  caseSize: number
}

// Où commencent la liste et la zone des épinglés : chacune garde, avant son
// premier onglet, une bande d'au moins une demi-hauteur d'onglet (séparateur
// compris pour la liste), qui vaut sa première position. Vide, la zone des
// épinglés occupe la taille de sa case, juste avant la liste. Ce qui précède
// les épinglés revient aux favoris.
export function barZones(measures: BarMeasures): { list: number; pinned: number } {
  const { listStart, separatorStart, pinnedStart, reach, caseSize } = measures
  const list = Math.min(separatorStart, listStart - reach)
  const pinned = pinnedStart === null ? list - caseSize : Math.min(list, pinnedStart - reach)
  return { list, pinned }
}

export function barZoneAt(pointer: number, zones: { list: number; pinned: number }): BarZone {
  if (pointer >= zones.list) return 'list'
  return pointer >= zones.pinned ? 'pinned' : 'favorites'
}
