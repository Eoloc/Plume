// Tests de l'accueil du matin (day-opening.ts), lancés par npm test.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import {
  DAY_OPENING_PHRASES,
  dayKey,
  dayOpeningScene,
  DUREE_ACCUEIL,
  DUREE_ACCUEIL_SORTIE,
  parseDayOpeningMemory,
  pickPhrase,
  shouldPlayDayOpening,
  SKY_BACKDROPS,
  skyMood,
  type DayOpeningContext,
  type SkyMood
} from './day-opening.ts'

const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 11, day, hour, minute, 0)

function context(changes: Partial<DayOpeningContext>): DayOpeningContext {
  return {
    now: at(22, 9),
    lastDay: '2026-12-21',
    isEnabled: true,
    isFirstWindow: true,
    isPrivate: false,
    hasLaunchUrls: false,
    isUpdateRestart: false,
    ...changes
  }
}

describe("jour de l'accueil", () => {
  test('commence à 5 h', () => {
    assert.equal(dayKey(at(22, 4, 59)), '2026-12-21')
    assert.equal(dayKey(at(22, 5)), '2026-12-22')
    assert.equal(dayKey(at(22, 23, 59)), '2026-12-22')
    assert.equal(dayKey(new Date(2027, 0, 1, 2)), '2026-12-31')
  })

  describe("changement d'heure", () => {
    const zone = process.env['TZ']
    before(() => {
      process.env['TZ'] = 'Europe/Paris'
    })
    after(() => {
      if (zone === undefined) delete process.env['TZ']
      else process.env['TZ'] = zone
    })

    test('le jour de 23 h et celui de 25 h commencent aussi à 5 h', () => {
      // 29 mars 2026 : 2 h devient 3 h ; 25 octobre : 3 h redevient 2 h.
      assert.equal(new Date(2026, 2, 29, 12).getTimezoneOffset(), -120)
      assert.equal(dayKey(new Date('2026-03-29T04:59:00+02:00')), '2026-03-28')
      assert.equal(dayKey(new Date('2026-03-29T05:00:00+02:00')), '2026-03-29')
      assert.equal(dayKey(new Date('2026-10-25T04:59:00+01:00')), '2026-10-24')
      assert.equal(dayKey(new Date('2026-10-25T05:00:00+01:00')), '2026-10-25')
    })
  })
})

describe('jouer ou non', () => {
  test('une fois par jour, au premier lancement', () => {
    assert.equal(shouldPlayDayOpening(context({})), true)
    assert.equal(shouldPlayDayOpening(context({ lastDay: null })), true)
    assert.equal(shouldPlayDayOpening(context({ lastDay: '2026-12-22' })), false)
  })

  test('à 4 h 59, encore la veille ; à 5 h, un nouveau jour', () => {
    assert.equal(shouldPlayDayOpening(context({ now: at(22, 4, 59) })), false)
    assert.equal(shouldPlayDayOpening(context({ now: at(22, 5) })), true)
  })

  test('jamais en privé, dans une autre fenêtre, ni réglage coupé', () => {
    assert.equal(shouldPlayDayOpening(context({ isPrivate: true })), false)
    assert.equal(shouldPlayDayOpening(context({ isFirstWindow: false })), false)
    assert.equal(shouldPlayDayOpening(context({ isEnabled: false })), false)
  })

  test('lien reçu ou relance de mise à jour : au prochain lancement normal', () => {
    for (const cause of [{ hasLaunchUrls: true }, { isUpdateRestart: true }]) {
      assert.equal(shouldPlayDayOpening(context(cause)), false)
      // Rien n'a été enregistré : le même jour, plus tard, il se joue.
      assert.equal(shouldPlayDayOpening(context({ now: at(22, 10) })), true)
    }
  })
})

describe('dernier accueil enregistré', () => {
  const now = at(22, 9)

  test("se relit tel qu'enregistré", () => {
    const phrase = 'Les nuages ont gardé ta place.'
    const memory = { day: '2026-12-22', phrase }
    assert.deepEqual(parseDayOpeningMemory(memory, now), memory)
  })

  test('absent, illisible ou dans le futur : ne compte pas', () => {
    const nothing = { day: null, phrase: null }
    assert.deepEqual(parseDayOpeningMemory(null, now), nothing)
    assert.deepEqual(parseDayOpeningMemory({}, now), nothing)
    assert.deepEqual(parseDayOpeningMemory({ day: 20261222, phrase: 3 }, now), nothing)
    assert.deepEqual(parseDayOpeningMemory({ day: 'hier', phrase: '' }, now), nothing)
    assert.deepEqual(parseDayOpeningMemory({ day: '2026-12-23' }, now), nothing)
    // Avant 5 h, le jour en cours est encore la veille.
    assert.equal(parseDayOpeningMemory({ day: '2026-12-22' }, at(22, 4)).day, null)
  })
})

describe('scène', () => {
  test("l'ambiance suit l'heure", () => {
    const moods = [4, 5, 11, 12, 17, 18, 23, 0].map(skyMood)
    assert.deepEqual(moods, ['nuit', 'aube', 'aube', 'jour', 'jour', 'nuit', 'nuit', 'nuit'])
  })

  test('salue avec le prénom', () => {
    const scene = dayOpeningScene(9, 'Alexandre', null, 0)
    assert.equal(scene.mood, 'aube')
    assert.equal(scene.greeting, 'Bonjour Alexandre.')
    assert.equal(scene.phrase, DAY_OPENING_PHRASES[0]?.text)
  })

  test("la phrase va avec l'ambiance et change d'un jour à l'autre", () => {
    for (const mood of ['aube', 'jour', 'nuit'] satisfies SkyMood[]) {
      for (const { text: last } of DAY_OPENING_PHRASES) {
        for (const random of [0, 0.3, 0.6, 0.999]) {
          const phrase = pickPhrase(mood, last, random)
          const found = DAY_OPENING_PHRASES.find(({ text }) => text === phrase)
          assert.ok(found, `phrase vide : ${mood}, ${String(random)}`)
          assert.ok(found.moods?.includes(mood) ?? true, `${phrase} : ${mood}`)
          assert.notEqual(phrase, last)
        }
      }
    }
  })
})

test('les durées et les fonds du main sont ceux de tokens.css', () => {
  const tokens = readFileSync(new URL('../renderer/styles/tokens.css', import.meta.url), 'utf8')
  assert.match(tokens, new RegExp(`--duree-accueil: ${String(DUREE_ACCUEIL)}ms;`))
  assert.match(tokens, new RegExp(`--duree-accueil-sortie: ${String(DUREE_ACCUEIL_SORTIE)}ms;`))
  assert.match(tokens, new RegExp(`--color-dawn-middle: ${SKY_BACKDROPS.aube};`))
  assert.match(tokens, new RegExp(`--color-day-middle: ${SKY_BACKDROPS.jour};`))
  assert.match(tokens, new RegExp(`--color-night-middle: ${SKY_BACKDROPS.nuit};`))
})
