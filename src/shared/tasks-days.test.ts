// Tests des jours de Tâches, lancés par npm test (PLU-135).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  addDays,
  dayLabel,
  daysBetween,
  dayTitle,
  isDay,
  localDay,
  nextWeekday,
  placedLabel,
  untilTomorrow,
  weekCode,
  weekLabel,
  weekOf,
  weekOfCode
} from './tasks-days.ts'

// Un vendredi.
const FRIDAY = '2026-12-25'

describe('jours', () => {
  test('le jour est celui d’ici, même juste avant et après minuit', () => {
    assert.equal(localDay(new Date(2026, 11, 25, 23, 59, 59).getTime()), '2026-12-25')
    assert.equal(localDay(new Date(2026, 11, 26, 0, 0, 0).getTime()), '2026-12-26')
  })

  test('minuit : ce qu’il reste à attendre', () => {
    assert.equal(untilTomorrow(new Date(2026, 11, 25, 23, 59, 0).getTime()), 60_000)
    assert.equal(untilTomorrow(new Date(2026, 11, 26, 0, 0, 0).getTime()), 24 * 3600_000)
  })

  test('une date écrite doit exister', () => {
    assert.ok(isDay('2028-02-29'))
    for (const wrong of ['2026-02-29', '2026-13-01', '26-12-25', '2026-12-25T00:00', null]) {
      assert.equal(isDay(wrong), false, String(wrong))
    }
  })

  test('les calculs passent les mois, les années et les changements d’heure', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01')
    assert.equal(addDays('2026-03-28', 2), '2026-03-30')
    assert.equal(daysBetween('2026-10-24', '2026-10-26'), 2)
  })

  test('la semaine commence le lundi', () => {
    assert.equal(weekOf(FRIDAY), '2026-12-21')
    assert.equal(weekOf('2026-12-27'), '2026-12-21')
    assert.equal(weekOf('2026-12-28'), '2026-12-28')
  })

  test('« samedi » dit un samedi est aujourd’hui, « lundi » dit un jeudi est lundi qui vient', () => {
    assert.equal(nextWeekday('2026-12-26', 5), '2026-12-26')
    assert.equal(nextWeekday('2026-12-24', 0), '2026-12-28')
  })
})

describe('semaines du calendrier', () => {
  test('aller et retour, sur six ans', () => {
    for (let monday = '2024-01-01'; monday < '2030-01-01'; monday = addDays(monday, 7)) {
      assert.equal(weekOfCode(weekCode(monday)), monday)
    }
  })

  test('l’année est celle du jeudi', () => {
    assert.equal(weekCode('2026-12-21'), '2026-S52')
    assert.equal(weekCode('2026-12-28'), '2026-S53')
    assert.equal(weekCode('2025-12-29'), '2026-S01')
  })

  test('une semaine qui n’existe pas', () => {
    for (const wrong of ['2025-S53', '2026-S00', '2026-S54', '2026-12']) {
      assert.equal(weekOfCode(wrong), null, wrong)
    }
  })
})

describe('en toutes lettres', () => {
  test('le titre du jour', () => {
    assert.equal(dayTitle(FRIDAY, FRIDAY), 'Vendredi 25 décembre')
    assert.equal(dayTitle('2028-01-03', FRIDAY), 'Lundi 3 janvier 2028')
  })

  test('un jour proche a un nom, les autres une date', () => {
    const labels = [null, '2026-12-24', FRIDAY, '2026-12-26', '2026-12-28', '2027-01-01'].map(
      (day) => dayLabel(day, FRIDAY)
    )
    assert.deepEqual(labels, ['un jour', 'hier', 'aujourd’hui', 'demain', 'lundi', '1er janvier'])
  })

  test('la phrase du bas', () => {
    assert.equal(placedLabel('2026-12-28', FRIDAY), 'Posé lundi')
    assert.equal(placedLabel('2027-01-08', FRIDAY), 'Posé le 8 janvier')
    assert.equal(placedLabel(null, FRIDAY), 'Gardé pour un jour')
  })

  test('les semaines autour', () => {
    const labels = [0, 7, -7, 14].map((days) => weekLabel(addDays('2026-12-21', days), FRIDAY))
    assert.deepEqual(labels, [
      'Cette semaine',
      'Semaine prochaine',
      'Semaine dernière',
      'Semaine du 4 janvier'
    ])
  })
})
