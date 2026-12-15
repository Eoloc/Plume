// Tests de tab-drop-intent.ts (ce que vaut la souris pendant le glissement
// d'un onglet : le ranger, former une vue partagée, l'épingler), lancés par
// npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  barZoneAt,
  barZones,
  DWELL_DELAY,
  dropIntent,
  dwellRemaining,
  trackDwell,
  type DropIntent,
  type DropLayout,
  type DropSlot
} from './tab-drop-intent.ts'

// Taille d'un onglet de la barre latérale et espacement de la liste (tokens.css).
const TAB = 32
const GAP = 2

// Place telle que mesurée au départ : début, taille, vue partagée possible.
interface Measured {
  size: number
  canSplit: boolean
}

function tabs(count: number, size = TAB): Measured[] {
  return Array.from({ length: count }, () => ({ size, canSplit: true }))
}

// Ce que tab-drag.ts passe à dropIntent quand la place `from` est saisie :
// les autres places dans la liste resserrée (sans elle).
function layoutOf(measured: readonly Measured[], from: number, gap = GAP): DropLayout {
  let start = 0
  const starts = measured.map(({ size }) => {
    const current = start
    start += size + gap
    return current
  })
  const shift = (measured[from]?.size ?? 0) + gap
  const slots: DropSlot[] = measured.flatMap((slot, index) =>
    index === from ? [] : [{ ...slot, start: (starts[index] ?? 0) - (index > from ? shift : 0) }]
  )
  return { slots, shift, index: from }
}

// Milieu de la place `index` (comptée avec la place saisie) au départ.
function middleOf(measured: readonly Measured[], index: number, gap = GAP): number {
  const before = measured.slice(0, index).reduce((sum, { size }) => sum + size + gap, 0)
  return before + (measured[index]?.size ?? 0) / 2
}

// La souris passe par `pointers`, comme tab-drag.ts le voit : la place
// ouverte suit chaque déplacement, sauf quand une vue partagée est proposée.
// isDwelling(pointer) : la souris s'est attardée à cet endroit.
function glide(
  layout: DropLayout,
  pointers: readonly number[],
  isDwelling: (pointer: number) => boolean = () => false
): { intents: DropIntent[]; layout: DropLayout } {
  let current = layout
  const intents = pointers.map((pointer) => {
    const intent = dropIntent(pointer, current, isDwelling(pointer))
    if (intent.kind === 'move') current = { ...current, index: intent.index }
    return intent
  })
  return { intents, layout: current }
}

// Positions de `from` à `to`, par pas de `step` pixels.
function path(from: number, to: number, step = 3): number[] {
  const count = Math.ceil(Math.abs(to - from) / step)
  return Array.from({ length: count + 1 }, (_, k) => from + ((to - from) * k) / count)
}

describe('dropIntent', () => {
  test('onglet 5 → position 1 en une traite, sans vue partagée proposée', () => {
    const measured = tabs(10)
    const start = middleOf(measured, 4)
    const { intents } = glide(layoutOf(measured, 4), path(start, -4))
    assert.ok(intents.every(({ kind }) => kind === 'move'))
    assert.deepEqual(intents[intents.length - 1], { kind: 'move', index: 0 })
  })

  test('un seul déplacement vif jusqu’en haut suffit aussi', () => {
    const measured = tabs(10)
    assert.deepEqual(dropIntent(2, layoutOf(measured, 6), false), { kind: 'move', index: 0 })
  })

  test('s’attarder 450 ms au milieu de l’onglet 3 propose la vue partagée', () => {
    const measured = tabs(10)
    const target = middleOf(measured, 2)
    const { layout } = glide(layoutOf(measured, 4), path(middleOf(measured, 4), target))
    // En chemin, l'onglet 4 s'est écarté ; l'onglet 3, sous la souris, est resté.
    assert.equal(layout.index, 3)
    assert.deepEqual(dropIntent(target, layout, true), { kind: 'split', target: 2 })
    // Sans attente, l'onglet irait entre 3 et 4.
    assert.deepEqual(dropIntent(target, layout, false), { kind: 'move', index: 3 })
  })

  test('vue partagée proposée : les onglets écartés le restent', () => {
    const measured = tabs(10)
    const target = middleOf(measured, 2)
    const { layout } = glide(layoutOf(measured, 4), path(middleOf(measured, 4), target))
    // Pendant toute l'attente (à 6 px près), l'intention ne change pas la place ouverte.
    const { intents, layout: after } = glide(layout, [target, target + 4, target - 3], () => true)
    assert.ok(intents.every((intent) => intent.kind === 'split'))
    assert.equal(after.index, layout.index)
  })

  test('4 px au-dessus du premier onglet : position 1', () => {
    const measured = tabs(10)
    assert.deepEqual(dropIntent(-4, layoutOf(measured, 3), true), { kind: 'move', index: 0 })
  })

  test('en fin de liste : dernière position', () => {
    const measured = tabs(6)
    const end = middleOf(measured, 5) + TAB
    const { intents } = glide(layoutOf(measured, 1), path(middleOf(measured, 1), end))
    assert.deepEqual(intents[intents.length - 1], { kind: 'move', index: 5 })
  })

  test('une vue partagée traversée n’est jamais proposée, et se dépasse dès sa moitié', () => {
    const measured = tabs(6)
    // L'onglet 3 est une vue partagée (.tab-group) : pas de vue partagée avec elle.
    measured[2] = { size: TAB + 8, canSplit: false }
    const layout = layoutOf(measured, 4)
    const group = middleOf(measured, 2)
    // La souris s'attarde partout sur la vue partagée (de 68 à 108 px).
    const { intents } = glide(
      layout,
      path(middleOf(measured, 4), group - 1),
      (pointer) => pointer <= 108
    )
    assert.ok(intents.every(({ kind }) => kind === 'move'))
    assert.deepEqual(intents[intents.length - 1], { kind: 'move', index: 2 })
  })

  test('un onglet vide se range sans vue partagée possible', () => {
    const measured = tabs(4)
    measured[1] = { size: TAB, canSplit: false }
    assert.deepEqual(dropIntent(middleOf(measured, 1), layoutOf(measured, 3), true), {
      kind: 'move',
      index: 1
    })
  })

  test('barre horizontale : mêmes règles le long de x', () => {
    const measured = tabs(5, 150)
    const gap = 4
    const layout = layoutOf(measured, 3, gap)
    const { intents } = glide(layout, path(middleOf(measured, 3, gap), -4, 10))
    assert.ok(intents.every(({ kind }) => kind === 'move'))
    assert.deepEqual(intents[intents.length - 1], { kind: 'move', index: 0 })
    const target = middleOf(measured, 1, gap)
    const moved = glide(layout, path(middleOf(measured, 3, gap), target, 10)).layout
    assert.deepEqual(dropIntent(target, moved, true), { kind: 'split', target: 1 })
  })

  test('les onglets ne sautent pas : la place trouvée ne change pas sous la même souris', () => {
    const measured = tabs(8)
    measured[3] = { size: TAB + 8, canSplit: false }
    for (let from = 0; from < measured.length; from += 1) {
      const layout = layoutOf(measured, from)
      for (let index = 0; index < measured.length; index += 1) {
        for (let pointer = -20; pointer < 320; pointer += 1) {
          const intent = dropIntent(pointer, { ...layout, index }, false)
          assert.equal(intent.kind, 'move')
          const again = dropIntent(pointer, { ...layout, index: intent.index }, false)
          assert.deepEqual(again, intent)
        }
      }
    }
  })
})

describe('trackDwell', () => {
  test('presque immobile pendant 450 ms : la souris s’est attardée', () => {
    let dwell = trackDwell(null, 100, 50, 0)
    dwell = trackDwell(dwell, 104, 52, 200)
    assert.equal(dwellRemaining(dwell, 200), DWELL_DELAY - 200)
    assert.equal(dwellRemaining(dwell, DWELL_DELAY), 0)
  })

  test('bouger franchement relance l’attente', () => {
    let dwell = trackDwell(null, 100, 50, 0)
    dwell = trackDwell(dwell, 110, 50, 400)
    assert.equal(dwell.since, 400)
    assert.equal(dwellRemaining(dwell, DWELL_DELAY), 400)
  })
})

describe('barZones', () => {
  // Barre latérale : séparateur 9 px avant la liste, onglets de 32 px.
  const sidebar = { listStart: 200, separatorStart: 191, reach: TAB / 2, caseSize: TAB }

  test('4 px au-dessus du premier onglet : la liste, pas les épinglés', () => {
    const zones = barZones({ ...sidebar, pinnedStart: 100 })
    assert.equal(barZoneAt(196, zones), 'list')
    // Le séparateur aussi.
    assert.equal(barZoneAt(191, zones), 'list')
  })

  test('dans la zone des épinglés : épingler', () => {
    // Deux épinglés, de 100 à 166.
    const zones = barZones({ ...sidebar, pinnedStart: 100 })
    assert.equal(barZoneAt(150, zones), 'pinned')
    // Juste au-dessus du premier épinglé : encore les épinglés, puis les favoris.
    assert.equal(barZoneAt(90, zones), 'pinned')
    assert.equal(barZoneAt(80, zones), 'favorites')
  })

  test('zone des épinglés vide : sa case, juste avant la liste', () => {
    const zones = barZones({ ...sidebar, pinnedStart: null })
    assert.equal(zones.list, 184)
    assert.equal(barZoneAt(170, zones), 'pinned')
    assert.equal(barZoneAt(150, zones), 'favorites')
  })

  test('barre horizontale : la bande avant le premier onglet appartient à la liste', () => {
    // Onglets de 28 px de haut, séparateur 9 px avant la liste.
    const zones = barZones({
      listStart: 400,
      separatorStart: 391,
      pinnedStart: 300,
      reach: 14,
      caseSize: 90
    })
    assert.equal(barZoneAt(396, zones), 'list')
    assert.equal(barZoneAt(350, zones), 'pinned')
    assert.equal(barZoneAt(280, zones), 'favorites')
  })
})
