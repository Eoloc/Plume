// Tests de la note à côté de la page (PLU-134), lancés par npm test : sa place,
// l'onglet qui la reçoit, celui qu'elle remplace, et son retour au démarrage.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { CONTENT_INSET, SPLIT_MIN_WIDTH, splitArea } from './layout.ts'
import {
  attachSideNote,
  canHoldSideNote,
  clampNoteShare,
  edgeAt,
  noteRatio,
  parseSideNote,
  placeSideNote,
  SIDE_NOTE_EDGE,
  SIDE_NOTE_SHARE,
  takePageBesideNote,
  type SideNote
} from './side-note.ts'

const AREA = { x: 240, y: 8, width: 1008, height: 700 }

interface TestTab {
  id: number
  sideNote: SideNote | null
}

const tab = (id: number, sideNote: SideNote | null = null): TestTab => ({ id, sideNote })
const note = (id = 'a', side: 0 | 1 = 1): SideNote => ({ id, side, share: SIDE_NOTE_SHARE })
const idsOf = (tabs: readonly TestTab[]): number[] => tabs.map(({ id }) => id)

describe('place', () => {
  test('42 % à droite, la page à gauche, l’écart du cadre entre les deux', () => {
    const { page, note: place } = placeSideNote(AREA, note())
    assert.deepEqual(page, { ...AREA, width: 580 })
    assert.deepEqual(place, { ...AREA, x: 240 + 580 + CONTENT_INSET, width: 420 })
  })

  test('à gauche, la même taille', () => {
    const { page, note: place } = placeSideNote(AREA, note('a', 0))
    assert.deepEqual(place, { ...AREA, width: 420 })
    assert.deepEqual(page, { ...AREA, x: 240 + 420 + CONTENT_INSET, width: 580 })
  })

  test('une fenêtre rétrécie garde deux places utilisables', () => {
    const { note: place } = placeSideNote({ ...AREA, width: 460 }, { side: 1, share: 0.25 })
    assert.equal(place.width, SPLIT_MIN_WIDTH)
    const [left, right] = splitArea({ ...AREA, width: 108 }, 0.2)
    assert.deepEqual([left.width, right.width], [50, 50])
  })

  test('trop étroite pour deux moitiés : aucune place', () => {
    assert.equal(canHoldSideNote(AREA), true)
    assert.equal(canHoldSideNote({ ...AREA, width: 527 }), false)
  })

  test('la poignée donne la part de gauche, et la note garde la sienne', () => {
    for (const side of [0, 1] as const) {
      assert.ok(Math.abs(noteRatio(side, noteRatio(side, 0.3)) - 0.3) < 1e-9)
    }
    assert.equal(clampNoteShare(0.1), 0.25)
    assert.equal(clampNoteShare(0.9), 0.7)
  })

  test('près d’un bord, et seulement là', () => {
    const at = (x: number): 0 | 1 | null => edgeAt({ x, y: 100 }, AREA)
    assert.equal(at(AREA.x + SIDE_NOTE_EDGE - 1), 0)
    assert.equal(at(AREA.x + SIDE_NOTE_EDGE), null)
    assert.equal(at(AREA.x + AREA.width - SIDE_NOTE_EDGE), null)
    assert.equal(at(AREA.x + AREA.width - SIDE_NOTE_EDGE + 1), 1)
    // Au-delà du bord, la carte y va toujours.
    assert.equal(at(0), 0)
  })
})

describe('formation', () => {
  test('la page affichée reçoit la note', () => {
    const group = { tabs: [tab(1), tab(2)], activeTabId: 2, splits: [] }
    assert.equal(attachSideNote(group, note())?.id, 2)
    assert.deepEqual(group.tabs, [tab(1), tab(2, note())])
  })

  test('sans onglet, rien', () => {
    assert.equal(attachSideNote({ tabs: [], activeTabId: null, splits: [] }, note()), null)
  })

  test('en vue partagée, l’onglet de ce côté redevient normal, sans être fermé', () => {
    const tabIds: [number, number] = [1, 2]
    const group = { tabs: [tab(1), tab(2), tab(3)], activeTabId: 2, splits: [{ tabIds }] }
    assert.equal(attachSideNote(group, note('a', 1))?.id, 1)
    assert.equal(group.activeTabId, 1)
    assert.deepEqual(group.splits, [])
    assert.deepEqual(group.tabs, [tab(1, note()), tab(2), tab(3)])
  })

  test('une autre note prend la place de la première', () => {
    const group = { tabs: [tab(1, note('a', 1))], activeTabId: 1, splits: [] }
    attachSideNote(group, note('b', 0))
    assert.deepEqual(group.tabs, [tab(1, note('b', 0))])
  })
})

describe('onglet glissé sur une page qui a une note', () => {
  test('lâché sur la page, il prend sa place à côté de la note', () => {
    const [dragged, target] = [tab(3), tab(1, note())]
    const tabs = [target, tab(2), dragged]
    assert.equal(takePageBesideNote(tabs, dragged, target, 0), true)
    assert.deepEqual(idsOf(tabs), [3, 1, 2])
    assert.deepEqual(dragged.sideNote, note())
    assert.equal(target.sideNote, null)
  })

  test('lâché sur la note, il la remplace', () => {
    const [dragged, target] = [tab(3), tab(1, note())]
    assert.equal(takePageBesideNote([target, dragged], dragged, target, 1), false)
    assert.deepEqual([dragged.sideNote, target.sideNote], [null, null])
  })

  test('lâché sur l’onglet dans la barre : une vue partagée, sans note', () => {
    const [dragged, target] = [tab(3, note('b')), tab(1, note('a', 0))]
    assert.equal(takePageBesideNote([target, dragged], dragged, target, undefined), false)
    assert.deepEqual([dragged.sideNote, target.sideNote], [null, null])
  })
})

describe('restauration', () => {
  test('la note revient avec son côté et sa part', () => {
    const saved: unknown = JSON.parse(JSON.stringify({ ...note('note-1', 0), share: 0.55 }))
    assert.deepEqual(parseSideNote(saved), { id: 'note-1', side: 0, share: 0.55 })
  })

  test('session d’avant, ou abîmée : pas de note', () => {
    for (const data of [
      undefined,
      null,
      'a',
      { ...note(), id: '../a' },
      { ...note(), side: 2 },
      { ...note(), share: null }
    ]) {
      assert.equal(parseSideNote(data), null)
    }
    assert.equal(parseSideNote({ ...note(), share: 12 })?.share, 0.7)
  })
})
