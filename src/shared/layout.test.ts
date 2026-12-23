import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BAR_EDGE_SIZE, isAtBarEdge } from './layout.ts'

const SCREEN = { width: 2560, height: 1440 }

describe('isAtBarEdge', () => {
  it('reconnaît le bord de la barre, et lui seul', () => {
    const left = { x: 0, y: 700 }
    const right = { x: SCREEN.width - 1, y: 700 }
    const top = { x: 1000, y: 0 }
    const bottom = { x: 1000, y: SCREEN.height - 1 }
    const points = { left, right, top, bottom }
    for (const position of ['left', 'right', 'top', 'bottom'] as const) {
      for (const [side, point] of Object.entries(points)) {
        assert.equal(isAtBarEdge(position, point, SCREEN), side === position)
      }
    }
  })

  it("s'arrête à quelques pixels du bord", () => {
    assert.equal(isAtBarEdge('left', { x: BAR_EDGE_SIZE - 1, y: 5 }, SCREEN), true)
    assert.equal(isAtBarEdge('left', { x: BAR_EDGE_SIZE, y: 5 }, SCREEN), false)
    const x = SCREEN.width - BAR_EDGE_SIZE
    assert.equal(isAtBarEdge('right', { x, y: 5 }, SCREEN), true)
    assert.equal(isAtBarEdge('right', { x: x - 1, y: 5 }, SCREEN), false)
  })
})
