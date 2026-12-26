// Note à côté de la page (PLU-134) : la note rapide, glissée sur un bord,
// partage la place de l'onglet avec sa page. Elle appartient à l'onglet
// (Tab.sideNote, src/main/tabs.ts), comme son volume : ce n'est pas un onglet,
// et la vue partagée de deux onglets (SplitState) ne la connaît pas. Un onglet
// a donc soit une note, soit un autre onglet à côté de lui, jamais les deux.
//
// Ce module décide de sa place et de qui la laisse à qui. Logique pure, sans
// Electron, testée par side-note.test.ts.

import { CONTENT_INSET, splitArea, type Bounds } from './layout.ts'
import type { Point } from './motion-origin.ts'
import { isNoteId, type NoteId } from './notes.ts'

// Côté de la page : 0 à gauche, 1 à droite.
export type Side = 0 | 1

export interface SideNote {
  id: NoteId
  side: Side
  // Part de la largeur donnée à la note.
  share: number
}

export const SIDE_NOTE_SHARE = 0.42
export const SIDE_NOTE_MIN_SHARE = 0.25
export const SIDE_NOTE_MAX_SHARE = 0.7
// Distance au bord de la page où la note qu'on tire peut s'y poser.
export const SIDE_NOTE_EDGE = 96
// Plus étroites, ni la page ni la note ne seraient utilisables.
const MIN_HALF_WIDTH = 260

export function clampNoteShare(share: number): number {
  return Math.min(SIDE_NOTE_MAX_SHARE, Math.max(SIDE_NOTE_MIN_SHARE, share))
}

// Part de la place de gauche, telle que la donne la poignée de la vue partagée.
// La même formule fait l'aller et le retour.
export function noteRatio(side: Side, share: number): number {
  return side === 0 ? share : 1 - share
}

export function canHoldSideNote({ width }: Bounds): boolean {
  return width - CONTENT_INSET >= 2 * MIN_HALF_WIDTH
}

export function placeSideNote(
  area: Bounds,
  { side, share }: Pick<SideNote, 'side' | 'share'>
): { page: Bounds; note: Bounds } {
  const [left, right] = splitArea(area, noteRatio(side, share))
  return side === 0 ? { page: right, note: left } : { page: left, note: right }
}

// Bord près duquel est la souris, null au milieu de la page.
export function edgeAt({ x }: Point, area: Bounds): Side | null {
  if (x < area.x + SIDE_NOTE_EDGE) return 0
  return x > area.x + area.width - SIDE_NOTE_EDGE ? 1 : null
}

// Le fichier de session et l'archive viennent du disque : une note illisible
// est oubliée ici, elle reste dans Notes.
export function parseSideNote(data: unknown): SideNote | null {
  if (typeof data !== 'object' || data === null) return null
  const { id, side, share } = data as Record<string, unknown>
  if (!isNoteId(id) || (side !== 0 && side !== 1)) return null
  if (typeof share !== 'number' || !Number.isFinite(share)) return null
  return { id, side, share: clampNoteShare(share) }
}

// ----- Qui est à côté de qui -----

interface NoteTab {
  id: number
  sideNote: SideNote | null
}

interface NoteGroup<Tab extends NoteTab> {
  tabs: Tab[]
  activeTabId: number | null
  splits: { tabIds: [number, number] }[]
}

// Pose une note à côté de la page affichée. En vue partagée, elle prend la
// place de l'onglet de ce côté, qui redevient un onglet normal : jamais de
// troisième colonne. Renvoie l'onglet qui la reçoit, null sans onglet.
export function attachSideNote<Tab extends NoteTab>(
  group: NoteGroup<Tab>,
  note: SideNote
): Tab | null {
  const split = group.splits.find(({ tabIds }) => tabIds.some((id) => id === group.activeTabId))
  const id = split ? split.tabIds[note.side === 0 ? 1 : 0] : group.activeTabId
  const tab = group.tabs.find((other) => other.id === id)
  if (!tab) return null
  if (split) group.splits.splice(group.splits.indexOf(split), 1)
  tab.sideNote = note
  group.activeTabId = tab.id
  return tab
}

// Onglet glissé sur la page affichée (target), du côté `side`. Faux s'il
// forme une vue partagée avec elle : aucun des deux n'a plus de note. Vrai s'il
// a été lâché sur la page elle-même, à côté de sa note : il prend sa place, et
// garde la note. side absent : lâché dans la barre, pas sur la page.
export function takePageBesideNote<Tab extends NoteTab>(
  tabs: Tab[],
  tab: Tab,
  target: Tab,
  side: Side | undefined
): boolean {
  const note = target.sideNote
  tab.sideNote = null
  target.sideNote = null
  if (!note || side === undefined || side === note.side) return false
  tab.sideNote = note
  // Dans la barre, l'onglet remplacé reste ouvert, juste après.
  tabs.splice(tabs.indexOf(tab), 1)
  tabs.splice(tabs.indexOf(target), 0, tab)
  return true
}
