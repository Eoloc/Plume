// Tests de la bulle du bouton Apps (apps-bubble.ts), lancés par npm test : sa
// place dans la fenêtre, la zone qui la garde ouverte, les gestes qu'elle rend.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  APPS_BUBBLE_HEIGHT,
  APPS_BUBBLE_SHADOW,
  APPS_LEAVE_DELAY_MS,
  appsBubbleWidth,
  hasLeftZone,
  isAppsBubbleMouse,
  isInAppsZone,
  NEVER_ENTERED,
  nextPresence,
  placeAppsBubble,
  type AppsPresence
} from './apps-bubble.ts'
import { APPS, appCommand, appOfCommand } from './apps.ts'
import type { Bounds, TabPosition } from './layout.ts'

const WINDOW = { width: 1440, height: 900 }
const button = (x: number, y: number): Bounds => ({ x, y, width: 30, height: 28 })

describe('place de la bulle', () => {
  test('trois applications : celle de la maquette', () => {
    const { card } = placeAppsBubble(button(202, 12), 'left', WINDOW, 3)
    assert.deepEqual([card.x, card.y, card.width], [7, 44, 226])
  })

  test('entière dans la fenêtre, dans les quatre positions de la barre', () => {
    const places: [TabPosition, Bounds][] = [
      ['left', button(202, 12)],
      ['right', button(1400, 12)],
      ['top', button(170, 8)],
      ['bottom', button(170, 864)]
    ]
    for (const [position, at] of places) {
      for (const count of [2, 3]) {
        const { card, isAbove } = placeAppsBubble(at, position, WINDOW, count)
        assert.equal(isAbove, position === 'bottom')
        assert.ok(card.x >= 7 && card.x + card.width <= WINDOW.width - 7, position)
        assert.ok(card.y >= 7 && card.y + card.height <= WINDOW.height - 7, position)
        // Jamais sur le bouton.
        assert.ok(card.y >= at.y + at.height || card.y + card.height <= at.y, position)
      }
    }
  })

  test('barre encore hors de la fenêtre (elle ressort) : la bulle y reste', () => {
    const { card } = placeAppsBubble(button(-40, 12), 'left', WINDOW, 2)
    assert.equal(card.x, 7)
  })

  test('tokens.css donne les mêmes tailles', () => {
    const tokens = readFileSync(new URL('../renderer/styles/tokens.css', import.meta.url), 'utf8')
    const { top, side, bottom } = APPS_BUBBLE_SHADOW
    for (const [name, value] of [
      ['--apps-shadow-top', top],
      ['--apps-shadow-side', side],
      ['--apps-shadow-bottom', bottom]
    ] as const) {
      assert.ok(tokens.includes(`${name}: ${String(value)}px;`), name)
    }
    assert.equal(appsBubbleWidth(2), 155)
    assert.equal(APPS_BUBBLE_HEIGHT, 117)
  })
})

describe('zone du bouton et de la bulle', () => {
  const at = button(202, 12)
  const { card } = placeAppsBubble(at, 'left', WINDOW, 2)

  test('aller du bouton à la bulle, tout droit ou en diagonale, n’en sort jamais', () => {
    for (const target of [card.x + 5, card.x + card.width - 5]) {
      for (let part = 0; part <= 1; part += 0.02) {
        const point = {
          x: 217 + (target - 217) * part,
          y: 26 + (card.y + 60 - 26) * part
        }
        assert.ok(isInAppsZone(point, at, card), JSON.stringify(point))
      }
    }
  })

  test('12 px de marge, pas plus', () => {
    const y = card.y + 50
    assert.ok(isInAppsZone({ x: card.x - 12, y }, at, card))
    assert.ok(!isInAppsZone({ x: card.x - 13, y }, at, card))
    assert.ok(!isInAppsZone({ x: card.x + 20, y: card.y + card.height + 12 }, at, card))
  })
})

describe('présence de la souris', () => {
  const follow = (steps: [boolean, number][]): AppsPresence =>
    steps.reduce(
      (presence, [isInside, now]) => nextPresence(presence, isInside, now),
      NEVER_ENTERED
    )

  test('jamais entrée (ouverte au clavier) : la bulle reste', () => {
    assert.ok(
      !hasLeftZone(
        follow([
          [false, 0],
          [false, 5000]
        ]),
        9000
      )
    )
  })

  test('sortie : elle se ferme après le délai de grâce, compté depuis la sortie', () => {
    const presence = follow([
      [true, 0],
      [false, 100],
      [false, 200]
    ])
    assert.ok(!hasLeftZone(presence, 100 + APPS_LEAVE_DELAY_MS - 1))
    assert.ok(hasLeftZone(presence, 100 + APPS_LEAVE_DELAY_MS))
  })

  test('un écart de main, puis retour : rien', () => {
    const presence = follow([
      [true, 0],
      [false, 100],
      [true, 250]
    ])
    assert.ok(!hasLeftZone(presence, 5000))
  })
})

describe('gestes rendus à la page', () => {
  const mouse = {
    type: 'down',
    x: 4,
    y: 5,
    button: 'left',
    clickCount: 1,
    deltaX: 0,
    deltaY: 0,
    modifiers: ['control']
  }

  test('seul un geste complet et borné est accepté', () => {
    assert.ok(isAppsBubbleMouse(mouse))
    for (const wrong of [
      null,
      'down',
      { ...mouse, type: 'click' },
      { ...mouse, x: Number.NaN },
      { ...mouse, deltaY: 1e9 },
      { ...mouse, button: 'back' },
      { ...mouse, modifiers: ['isKeypad'] }
    ]) {
      assert.ok(!isAppsBubbleMouse(wrong), JSON.stringify(wrong))
    }
  })
})

describe('liste des applications', () => {
  test('chaque application a sa commande, et l’inverse', () => {
    for (const { id, command } of APPS) {
      assert.equal(appCommand(id), command)
      assert.equal(appOfCommand(command), id)
    }
    assert.equal(appOfCommand('tab.new'), null)
  })
})
