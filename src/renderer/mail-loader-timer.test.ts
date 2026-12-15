// Tests du minuteur de la plume factrice (src/renderer/mail-loader-timer.ts),
// lancés par npm test. Les minuteries et l'horloge de Node sont simulées
// (mock.timers) pour faire passer les millisecondes. mock.timers.tick avance
// l'horloge jusqu'au bout avant de lancer les minuteries échues : le temps
// passe donc par étapes, la première s'arrêtant à l'apparition.

import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { createLoaderTimer, LOADER_DELAY_MS, LOADER_MIN_VISIBLE_MS } from './mail-loader-timer.ts'

// Ce que la page a vu : chaque apparition et chaque effacement, dans l'ordre.
function fakeLoader(): { events: string[]; timer: ReturnType<typeof createLoaderTimer> } {
  const events: string[] = []
  const timer = createLoaderTimer(
    () => events.push('show'),
    () => events.push('hide')
  )
  return { events, timer }
}

// Promesse résolue ou encore en attente, sans faire passer le temps.
async function settled<T>(promise: Promise<T>): Promise<{ done: boolean; value?: T }> {
  const marker = Symbol('en attente')
  const value = await Promise.race([promise, Promise.resolve(marker)])
  return value === marker ? { done: false } : { done: true, value: value as T }
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
})

afterEach(() => {
  mock.timers.reset()
})

describe('plume factrice : minuteur d’apparition', () => {
  test('un chargement plus court que le délai n’affiche rien', async () => {
    const { events, timer } = fakeLoader()
    timer.start()
    mock.timers.tick(LOADER_DELAY_MS - 1)
    assert.equal(await timer.finish(), false)
    mock.timers.tick(LOADER_MIN_VISIBLE_MS)
    assert.deepEqual(events, [])
    assert.equal(timer.isVisible(), false)
  })

  test('la plume apparaît après le délai', () => {
    const { events, timer } = fakeLoader()
    timer.start()
    mock.timers.tick(LOADER_DELAY_MS - 1)
    assert.deepEqual(events, [])
    mock.timers.tick(1)
    assert.deepEqual(events, ['show'])
    assert.equal(timer.isVisible(), true)
  })

  test('une fois visible, elle reste au moins la durée minimale', async () => {
    const { events, timer } = fakeLoader()
    timer.start()
    mock.timers.tick(LOADER_DELAY_MS)
    mock.timers.tick(100)
    const finished = timer.finish()
    assert.deepEqual(await settled(finished), { done: false })
    mock.timers.tick(LOADER_MIN_VISIBLE_MS - 101)
    assert.deepEqual(await settled(finished), { done: false })
    assert.deepEqual(events, ['show'])
    mock.timers.tick(1)
    assert.deepEqual(await settled(finished), { done: true, value: true })
    assert.deepEqual(events, ['show', 'hide'])
  })

  test('après la durée minimale, elle s’efface dès la fin du chargement', async () => {
    const { events, timer } = fakeLoader()
    timer.start()
    mock.timers.tick(LOADER_DELAY_MS)
    mock.timers.tick(LOADER_MIN_VISIBLE_MS + 500)
    assert.equal(await timer.finish(), true)
    assert.deepEqual(events, ['show', 'hide'])
  })

  test('un nouveau chargement pendant l’attente la garde affichée', async () => {
    const { events, timer } = fakeLoader()
    timer.start()
    mock.timers.tick(LOADER_DELAY_MS)
    const first = timer.finish()
    timer.start()
    // Le premier appelant est libéré (un autre chargement a pris la suite).
    assert.deepEqual(await settled(first), { done: true, value: true })
    mock.timers.tick(LOADER_MIN_VISIBLE_MS * 2)
    assert.deepEqual(events, ['show'])
    assert.equal(await timer.finish(), true)
    assert.deepEqual(events, ['show', 'hide'])
  })

  test('cancel efface tout de suite et oublie l’apparition prévue', () => {
    const { events, timer } = fakeLoader()
    timer.start()
    timer.cancel()
    mock.timers.tick(LOADER_DELAY_MS * 2)
    assert.deepEqual(events, [])
    timer.start()
    mock.timers.tick(LOADER_DELAY_MS)
    timer.cancel()
    assert.deepEqual(events, ['show', 'hide'])
  })

  test('un second start pendant le chargement ne repousse pas l’apparition', () => {
    const { events, timer } = fakeLoader()
    timer.start()
    mock.timers.tick(LOADER_DELAY_MS - 50)
    timer.start()
    mock.timers.tick(50)
    assert.deepEqual(events, ['show'])
  })
})
