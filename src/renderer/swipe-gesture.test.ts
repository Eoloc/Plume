// Tests de la machine à états du glissement à deux doigts (PLU-101,
// src/renderer/swipe-gesture.ts), lancés par npm test : des séquences
// d'événements wheel simulées, comme les envoie le pavé tactile d'un Mac
// (doigts qui accélèrent, puis inertie qui décroît).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  createSwipeGesture,
  edgeOffset,
  FINGERS_LATE_MS,
  type SwipeAction
} from './swipe-gesture.ts'

// Distance pour changer, comme 30 % d'une barre de 240 pixels.
const COMMIT = 72
// Un événement toutes les 8 ms (pavé tactile à 120 Hz).
const INTERVAL = 8

// Une machine et son horloge, qui rejoue des déplacements horizontaux.
// `after` et `before` : espaces à droite et à gauche de l'espace affiché, qui
// change avec chaque geste (0 : on est au bord).
function setup(options: { canStart?: boolean; after?: number; before?: number } = {}) {
  const gesture = createSwipeGesture()
  let after = options.after ?? Infinity
  let before = options.before ?? Infinity
  const isEdge = (distance: number): boolean => (distance > 0 ? after : before) === 0
  let now = 0
  const actions: SwipeAction[] = []
  const play = (deltas: readonly number[], canStart = options.canStart ?? true): void => {
    for (const deltaX of deltas) {
      now += INTERVAL
      const action = gesture.wheel({
        deltaX,
        deltaY: 0,
        now,
        canStart,
        reaches: (distance) => !isEdge(distance) && Math.abs(distance) >= COMMIT,
        isEdge
      })
      actions.push(action)
      if (action.type === 'commit') {
        after -= action.step
        before += action.step
      }
    }
  }
  const commits = (): number[] =>
    actions.flatMap((action) => (action.type === 'commit' ? [action.step] : []))
  return {
    gesture,
    play,
    commits,
    actions,
    wait: (ms: number) => {
      now += ms
    },
    now: () => now
  }
}

// Doigts qui poussent vers la gauche (deltaX positif) : ils accélèrent.
const PUSH = [2, 5, 12, 22, 32, 38, 40]
// Inertie après des doigts levés à `from` pixels par événement : elle
// décroît jusqu'à presque rien (plus d'une seconde et demie).
function momentum(from: number, until = 0.5): number[] {
  const deltas: number[] = []
  for (let delta = from; delta >= until; delta *= 0.98) deltas.push(delta)
  return deltas
}
const negate = (deltas: readonly number[]): number[] => deltas.map((delta) => -delta)

describe('createSwipeGesture', () => {
  test('un geste franc change une fois, son inertie jamais une deuxième', () => {
    const { play, commits } = setup()
    play(PUSH)
    play(momentum(40))
    assert.ok(momentum(40).length * INTERVAL > 1500)
    assert.deepEqual(commits(), [1])
  })

  test('ni quand Chromium regroupe des événements de l’inertie', () => {
    const { play, commits } = setup()
    play(PUSH)
    const tail = momentum(40)
    // Un événement sur cinq compte double, un sur sept triple.
    play(tail.map((delta, index) => delta * (index % 7 === 0 ? 3 : index % 5 === 0 ? 2 : 1)))
    assert.deepEqual(commits(), [1])
  })

  test('des doigts qui continuent de pousser après le changement : un seul', () => {
    const { play, commits } = setup()
    play([...PUSH, 42, 38, 41, 36, 40, 35, 30])
    play(momentum(30))
    assert.deepEqual(commits(), [1])
  })

  test('un nouveau geste pendant l’inertie, dans le même sens, change encore', () => {
    const { play, commits } = setup()
    play(PUSH)
    // Les doigts se reposent alors que l'inertie va encore vite : elle
    // s'arrête net, les doigts repartent de presque rien.
    play(momentum(40, 20))
    play(PUSH)
    play(momentum(40, 12))
    play(PUSH)
    play(momentum(40))
    assert.deepEqual(commits(), [1, 1, 1])
  })

  test('un nouveau geste dans l’autre sens revient tout de suite', () => {
    const { play, commits } = setup()
    play(PUSH)
    play(momentum(40, 15))
    play(negate(PUSH))
    play(negate(momentum(40)))
    assert.deepEqual(commits(), [1, -1])
  })

  test('gauche, gauche, droite, gauche, enchaînés sans attendre', () => {
    const { play, commits } = setup()
    for (const sign of [1, 1, -1, 1]) {
      play(PUSH.map((delta) => delta * sign))
      play(momentum(40, 18).map((delta) => delta * sign))
    }
    assert.deepEqual(commits(), [1, 1, -1, 1])
  })

  test('les doigts qui se lèvent en tremblant ne lancent pas de geste', () => {
    const { play, commits } = setup()
    play(PUSH)
    play([3, -2, -4, 1])
    play(momentum(10))
    assert.deepEqual(commits(), [1])
  })

  test('un nouveau geste pendant l’inertie commence même hors de la zone', () => {
    // Après un changement d'espace, la cible peut être un onglet de l'espace
    // quitté, retiré de la page : le geste précédent était déjà au bon endroit.
    const { play, commits } = setup()
    play(PUSH)
    play(momentum(40, 15), false)
    play(PUSH, false)
    assert.deepEqual(commits(), [1, 1])
  })

  test('hors de la zone, aucun geste ne commence', () => {
    const { play, actions } = setup({ canStart: false })
    play(PUSH)
    assert.ok(actions.every((action) => action.type === 'pass'))
  })

  test('un défilement vertical reste un défilement', () => {
    const { gesture } = setup()
    const action = gesture.wheel({
      deltaX: 3,
      deltaY: 20,
      now: 0,
      canStart: true,
      reaches: () => true,
      isEdge: () => false
    })
    assert.deepEqual(action, { type: 'pass' })
  })

  test('les onglets suivent les doigts, et le début du geste est signalé', () => {
    const { play, actions } = setup()
    play([4, 6])
    assert.deepEqual(actions, [
      { type: 'follow', distance: 4, started: true },
      { type: 'follow', distance: 10, started: false }
    ])
  })

  test('sans assez de distance, le geste fini ramène les onglets', () => {
    const { gesture, play, commits } = setup()
    play([4, 6, 8])
    assert.equal(gesture.end(), true)
    assert.equal(gesture.end(), false)
    assert.deepEqual(commits(), [])
  })

  test('après un changement, la fin du geste ne ramène rien', () => {
    const { gesture, play } = setup()
    play(PUSH)
    assert.equal(gesture.end(), false)
  })

  describe('au bord (premier ou dernier espace, PLU-110)', () => {
    // Combien d'événements avant et après le retour en place.
    const releases = (actions: readonly SwipeAction[]): number[] =>
      actions.flatMap((action, index) => (action.type === 'release' ? [index] : []))

    test('l’inertie ramène les onglets tout de suite, une seule fois', () => {
      for (const sign of [1, -1]) {
        const { play, commits, actions } = setup({ after: 0, before: 0 })
        play([...PUSH, ...momentum(40)].map((delta) => delta * sign))
        const [released, ...others] = releases(actions)
        assert.ok(released !== undefined)
        assert.deepEqual(others, [])
        // Moins de 200 ms après les doigts levés, sur plus d'une seconde et demie.
        assert.ok((released - PUSH.length) * INTERVAL < 200)
        assert.ok(actions.slice(released + 1).every(({ type }) => type === 'hold'))
        assert.deepEqual(commits(), [])
      }
    })

    test('de même quand Chromium regroupe des événements, ou pour un geste lent', () => {
      const grouped = momentum(40).map((delta, index) => delta * (index % 7 === 0 ? 3 : 1))
      for (const deltas of [
        [...PUSH, ...grouped],
        [1, 2, 3, 4, ...momentum(4)]
      ]) {
        const { play, actions } = setup({ after: 0 })
        play(deltas)
        assert.equal(releases(actions).length, 1)
        assert.notEqual(actions.at(-1)?.type, 'follow')
      }
    })

    test('changement vers le dernier espace, puis on continue de pousser', () => {
      const { play, commits, actions } = setup({ after: 1 })
      play(PUSH)
      play(momentum(40, 8))
      play(PUSH)
      play(momentum(40))
      assert.deepEqual(commits(), [1])
      assert.equal(releases(actions).length, 1)
      assert.equal(actions.at(-1)?.type, 'hold')
    })

    test('des doigts qui poussent toujours retiennent les onglets', () => {
      const { play, actions } = setup({ after: 0 })
      play([...PUSH, 42, 28, 41, 36, 29, 35, 40, 27, 38])
      assert.deepEqual(releases(actions), [])
    })

    test('après le retour, un geste dans l’autre sens change d’espace', () => {
      const { play, commits } = setup({ after: 0 })
      play(PUSH)
      play(momentum(40, 15))
      play(negate(PUSH))
      play(negate(momentum(40)))
      assert.deepEqual(commits(), [-1])
    })

    test('sans inertie, la fin du geste ramène les onglets', () => {
      const { gesture, play } = setup({ after: 0 })
      play(PUSH)
      assert.equal(gesture.end(), true)
    })

    test('l’élastique s’amortit et ne dépasse jamais son maximum', () => {
      assert.equal(edgeOffset(0, 0.25, 40), 0)
      // Au début, un quart de la distance (à peu près).
      assert.ok(Math.abs(edgeOffset(8, 0.25, 40) - 2) < 0.1)
      assert.ok(edgeOffset(100, 0.25, 40) < edgeOffset(300, 0.25, 40))
      assert.ok(edgeOffset(5000, 0.25, 40) <= 40)
      assert.equal(edgeOffset(-100, 0.25, 40), -edgeOffset(100, 0.25, 40))
    })
  })

  describe('doigts posés (macOS)', () => {
    test('finissent la fin du geste précédent : la suite est un nouveau geste', () => {
      const { gesture, play, commits, now } = setup()
      play(PUSH)
      // Un nouveau geste lent, qu'aucun signe ne distingue de l'inertie.
      play(momentum(40, 30))
      gesture.fingersDown(now())
      play([28, 30, 30])
      assert.deepEqual(commits(), [1, 1])
    })

    test('signalés en retard pour le geste en cours, ils ne comptent pas', () => {
      const { gesture, play, commits, now } = setup()
      play(PUSH)
      // Le changement a eu lieu au 6e événement, moins de FINGERS_LATE_MS
      // après le début du geste.
      assert.ok(PUSH.length * INTERVAL < FINGERS_LATE_MS)
      gesture.fingersDown(now())
      play(momentum(40))
      assert.deepEqual(commits(), [1])
    })

    test('pendant que les doigts tirent, ils ne changent rien', () => {
      const { gesture, play, wait, now, actions } = setup()
      play([4, 6])
      wait(FINGERS_LATE_MS)
      gesture.fingersDown(now())
      play([8])
      assert.deepEqual(actions.at(-1), { type: 'follow', distance: 18, started: false })
    })
  })
})
