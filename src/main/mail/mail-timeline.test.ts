// Tests du déroulé d'une conversation de Plume Mail (src/shared/mail-timeline.ts) :
// séparateurs de jour et groupes de bulles, lancés par npm test (lanceur de
// tests intégré à Node, sans Electron). Les dates sont à l'heure locale.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { dayLabel, groupMessages, MAIL_GROUP_GAP_MS, sameDay } from '../../shared/mail-timeline.ts'

// Lundi 7 décembre 2026, 15 h 30.
const NOW = new Date(2026, 11, 7, 15, 30).getTime()
const at = (month: number, day: number, hour: number, minute = 0, year = 2026): number =>
  new Date(year, month, day, hour, minute).getTime()

describe('dayLabel', () => {
  test("aujourd'hui, du matin au soir", () => {
    assert.equal(dayLabel(at(11, 7, 0, 1), NOW), "Aujourd'hui")
    assert.equal(dayLabel(at(11, 7, 23, 59), NOW), "Aujourd'hui")
  })

  test('hier, même au changement de mois', () => {
    assert.equal(dayLabel(at(11, 6, 22), NOW), 'Hier')
    assert.equal(dayLabel(at(10, 30, 9), at(11, 1, 8)), 'Hier')
    assert.equal(dayLabel(at(11, 31, 9, 0, 2025), at(0, 1, 8)), 'Hier')
  })

  test("cette année : le jour de la semaine, sans l'année", () => {
    assert.equal(dayLabel(at(11, 1, 10), NOW), 'mardi 1 décembre')
    assert.equal(dayLabel(at(11, 5, 10), NOW), 'samedi 5 décembre')
  })

  test("une autre année : la date avec l'année", () => {
    assert.equal(dayLabel(at(10, 12, 10, 0, 2025), NOW), '12 novembre 2025')
  })
})

describe('sameDay', () => {
  test('minuit sépare deux jours', () => {
    assert.equal(sameDay(at(11, 7, 0), at(11, 7, 23, 59)), true)
    assert.equal(sameDay(at(11, 6, 23, 59), at(11, 7, 0)), false)
  })
})

interface Item {
  id: string
  from: string
  date: number
}

const item = (id: string, from: string, date: number): Item => ({ id, from, date })
const ids = (groups: ReturnType<typeof groupMessages<Item>>): string[][] =>
  groups.map(({ messages }) => messages.map(({ id }) => id))
const byFrom = (message: Item): string => message.from

describe('groupMessages', () => {
  test('les messages qui se suivent du même expéditeur vont ensemble', () => {
    const groups = groupMessages(
      [
        item('a', 'jean', at(11, 7, 10)),
        item('b', 'jean', at(11, 7, 10, 5)),
        item('c', 'moi', at(11, 7, 10, 6)),
        item('d', 'moi', at(11, 7, 10, 7)),
        item('e', 'jean', at(11, 7, 10, 8))
      ],
      byFrom
    )
    assert.deepEqual(ids(groups), [['a', 'b'], ['c', 'd'], ['e']])
    assert.deepEqual(
      groups.map(({ newDay }) => newDay),
      [true, false, false]
    )
  })

  test("plus d'une heure d'écart : deux groupes", () => {
    const groups = groupMessages(
      [
        item('a', 'jean', at(11, 7, 10)),
        item('b', 'jean', at(11, 7, 11)),
        item('c', 'jean', at(11, 7, 13))
      ],
      byFrom
    )
    // Une heure pile reste dans le groupe ; deux heures le coupent.
    assert.deepEqual(ids(groups), [['a', 'b'], ['c']])
    assert.equal(groups[1]?.newDay, false)
  })

  test('un nouveau jour coupe le groupe et le signale', () => {
    const groups = groupMessages(
      [item('a', 'jean', at(11, 6, 23, 50)), item('b', 'jean', at(11, 7, 0, 10))],
      byFrom
    )
    assert.deepEqual(ids(groups), [['a'], ['b']])
    assert.deepEqual(
      groups.map(({ newDay }) => newDay),
      [true, true]
    )
  })

  test("l'écart se mesure entre deux messages qui se suivent", () => {
    const step = MAIL_GROUP_GAP_MS - 60 * 1000
    const start = at(11, 7, 8)
    const groups = groupMessages(
      [0, 1, 2, 3].map((index) => item(String(index), 'jean', start + index * step)),
      byFrom
    )
    assert.deepEqual(ids(groups), [['0', '1', '2', '3']])
  })

  test('aucun message : aucun groupe', () => {
    assert.deepEqual(groupMessages([], byFrom), [])
  })
})
