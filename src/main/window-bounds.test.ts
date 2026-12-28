// Tests du calcul de l'emplacement de la fenêtre (window-bounds.ts), lancés
// par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  cascadePlacement,
  defaultPlacement,
  isOutside,
  parseWindowState,
  restorePlacement,
  serializeWindowState,
  tornWindowBounds,
  type DisplayArea,
  type SavedWindowState
} from './window-bounds.ts'

// Écran principal 1920 × 1080, barre des tâches de 48 px en bas.
const primary: DisplayArea = {
  id: 1,
  workArea: { x: 0, y: 0, width: 1920, height: 1032 },
  isPrimary: true
}
// Second écran 2560 × 1440 à droite du principal.
const right: DisplayArea = {
  id: 2,
  workArea: { x: 1920, y: 0, width: 2560, height: 1392 },
  isPrimary: false
}
// Second écran 1920 × 1080 à gauche du principal, un peu plus haut :
// coordonnées négatives.
const left: DisplayArea = {
  id: 3,
  workArea: { x: -1920, y: -200, width: 1920, height: 1032 },
  isPrimary: false
}

function saved(
  bounds: SavedWindowState['bounds'],
  display: DisplayArea,
  isMaximized = false
): SavedWindowState {
  return { bounds, isMaximized, display: { id: display.id, workArea: display.workArea } }
}

describe('defaultPlacement', () => {
  test('1200 × 800 au centre de l’écran principal', () => {
    assert.deepEqual(defaultPlacement([right, primary]), {
      bounds: { x: 360, y: 116, width: 1200, height: 800 },
      isMaximized: false
    })
  })

  test('réduite pour tenir sur un petit écran', () => {
    const small: DisplayArea = {
      id: 1,
      workArea: { x: 0, y: 0, width: 1024, height: 720 },
      isPrimary: true
    }
    assert.deepEqual(defaultPlacement([small]).bounds, { x: 0, y: 0, width: 1024, height: 720 })
  })
})

describe('restorePlacement', () => {
  test('sans fichier : emplacement par défaut', () => {
    assert.deepEqual(restorePlacement(null, [primary]), defaultPlacement([primary]))
  })

  test('même écran : même position et même taille', () => {
    const bounds = { x: 100, y: 50, width: 1400, height: 900 }
    assert.deepEqual(restorePlacement(saved(bounds, primary), [primary, right]), {
      bounds,
      isMaximized: false
    })
  })

  test('agrandie : bornes normales gardées, rouverte agrandie', () => {
    const bounds = { x: 2100, y: 100, width: 1200, height: 800 }
    assert.deepEqual(restorePlacement(saved(bounds, right, true), [primary, right]), {
      bounds,
      isMaximized: true
    })
  })

  test('écran à coordonnées négatives : la fenêtre y revient', () => {
    const bounds = { x: -1800, y: -150, width: 1000, height: 700 }
    assert.deepEqual(restorePlacement(saved(bounds, left), [primary, left]).bounds, bounds)
  })

  test('écran débranché : recentrée sur l’écran principal', () => {
    const bounds = { x: 2100, y: 100, width: 1200, height: 800 }
    assert.deepEqual(restorePlacement(saved(bounds, right), [primary]), {
      bounds: { x: 360, y: 116, width: 1200, height: 800 },
      isMaximized: false
    })
  })

  test('écran débranché, fenêtre agrandie : agrandie sur l’écran restant', () => {
    const bounds = { x: -1800, y: -150, width: 1000, height: 700 }
    assert.deepEqual(restorePlacement(saved(bounds, left, true), [primary]), {
      bounds: { x: 460, y: 166, width: 1000, height: 700 },
      isMaximized: true
    })
  })

  test('écran débranché, fenêtre plus grande que l’écran restant : réduite', () => {
    const bounds = { x: 1920, y: 0, width: 2560, height: 1392 }
    assert.deepEqual(restorePlacement(saved(bounds, right), [primary]).bounds, primary.workArea)
  })

  test('fenêtre hors de portée (bord haut sous l’écran) : recentrée', () => {
    const bounds = { x: 100, y: 1010, width: 1200, height: 800 }
    assert.deepEqual(
      restorePlacement(saved(bounds, primary), [primary]).bounds,
      defaultPlacement([primary]).bounds
    )
  })

  test('fenêtre presque sortie par la gauche : recentrée', () => {
    const bounds = { x: -1150, y: 100, width: 1200, height: 800 }
    assert.deepEqual(
      restorePlacement(saved(bounds, primary), [primary]).bounds,
      defaultPlacement([primary]).bounds
    )
  })

  test('fenêtre en partie hors de l’écran mais saisissable : laissée telle quelle', () => {
    const bounds = { x: -600, y: 300, width: 1200, height: 800 }
    assert.deepEqual(restorePlacement(saved(bounds, primary), [primary]).bounds, bounds)
  })

  test('résolution réduite : ramenée et réduite dans la zone de travail', () => {
    const bounds = { x: 600, y: 200, width: 1600, height: 900 }
    const smaller: DisplayArea = {
      ...primary,
      workArea: { x: 0, y: 0, width: 1536, height: 816 }
    }
    assert.deepEqual(restorePlacement(saved(bounds, primary), [smaller]).bounds, {
      x: 0,
      y: 0,
      width: 1536,
      height: 816
    })
  })

  test('mise à l’échelle changée : décalée pour tenir, taille gardée', () => {
    const bounds = { x: 1000, y: 300, width: 1000, height: 700 }
    const scaled: DisplayArea = {
      ...primary,
      workArea: { x: 0, y: 0, width: 1536, height: 816 }
    }
    assert.deepEqual(restorePlacement(saved(bounds, primary), [scaled]).bounds, {
      x: 536,
      y: 116,
      width: 1000,
      height: 700
    })
  })

  test('jamais sous la taille minimale', () => {
    const bounds = { x: 1920, y: 0, width: 1200, height: 800 }
    const tiny: DisplayArea = {
      id: 1,
      workArea: { x: 0, y: 0, width: 400, height: 300 },
      isPrimary: true
    }
    assert.deepEqual(restorePlacement(saved(bounds, right), [tiny]).bounds, {
      x: -40,
      y: -10,
      width: 480,
      height: 320
    })
  })

  test('écran retrouvé par sa zone de travail si son identifiant a changé', () => {
    const bounds = { x: 2100, y: 100, width: 1200, height: 800 }
    const renamed: DisplayArea = { ...right, id: 42 }
    assert.deepEqual(restorePlacement(saved(bounds, right), [primary, renamed]).bounds, bounds)
  })

  test('agrandie sur un autre écran que ses bornes normales : bornes ramenées sur cet écran', () => {
    const bounds = { x: 100, y: 100, width: 1200, height: 800 }
    assert.deepEqual(restorePlacement(saved(bounds, right, true), [primary, right]), {
      bounds: { x: 2600, y: 296, width: 1200, height: 800 },
      isMaximized: true
    })
  })
})

describe('cascadePlacement', () => {
  test('décalée de 30 px, même taille et même état', () => {
    const from = { bounds: { x: 100, y: 50, width: 1200, height: 800 }, isMaximized: true }
    assert.deepEqual(cascadePlacement(from, [primary]), {
      bounds: { x: 130, y: 80, width: 1200, height: 800 },
      isMaximized: true
    })
  })

  test('repart du coin haut gauche si elle sortirait de l’écran', () => {
    const from = { bounds: { x: 700, y: 220, width: 1200, height: 800 }, isMaximized: false }
    assert.deepEqual(cascadePlacement(from, [primary]).bounds, {
      x: 0,
      y: 0,
      width: 1200,
      height: 800
    })
  })

  test('sur un écran à coordonnées négatives', () => {
    const from = { bounds: { x: -1800, y: -150, width: 1000, height: 700 }, isMaximized: false }
    assert.deepEqual(cascadePlacement(from, [primary, left]).bounds, {
      x: -1770,
      y: -120,
      width: 1000,
      height: 700
    })
  })
})

describe('parseWindowState', () => {
  const state = saved({ x: -10, y: 20, width: 1200, height: 800 }, primary, true)

  test('relit ce qui a été enregistré', () => {
    const data: unknown = JSON.parse(JSON.stringify(serializeWindowState(state)))
    assert.deepEqual(parseWindowState(data), state)
  })

  test('ignore un autre format ou des valeurs invalides', () => {
    const valid = serializeWindowState(state)
    assert.equal(parseWindowState(null), null)
    assert.equal(parseWindowState({ ...valid, version: 99 }), null)
    assert.equal(parseWindowState({ ...valid, isMaximized: 'oui' }), null)
    assert.equal(parseWindowState({ ...valid, bounds: { ...state.bounds, width: 0 } }), null)
    assert.equal(parseWindowState({ ...valid, bounds: { ...state.bounds, x: Infinity } }), null)
    assert.equal(parseWindowState({ ...valid, bounds: { ...state.bounds, y: '20' } }), null)
    assert.equal(parseWindowState({ ...valid, display: { id: 1 } }), null)
  })
})

describe('Fenêtre d’un onglet lâché dehors (PLU-137)', () => {
  const size = { width: 1200, height: 800 }
  // Saisi en haut à gauche de sa fenêtre, comme un onglet de la barre latérale.
  const grab = { x: 120, y: 200, ...size }

  test('la souris est au même endroit que dans la fenêtre d’où il vient', () => {
    assert.deepEqual(tornWindowBounds({ x: 500, y: 300 }, grab, size, primary.workArea), {
      x: 380,
      y: 100,
      ...size
    })
  })

  test('elle tient dans l’écran où il est lâché, même à gauche du principal', () => {
    assert.deepEqual(tornWindowBounds({ x: -10, y: 820 }, grab, size, left.workArea), {
      x: -1200,
      y: 32,
      ...size
    })
  })

  test('plus grande que l’écran, elle est réduite', () => {
    const area = { x: 0, y: 0, width: 1000, height: 700 }
    assert.deepEqual(tornWindowBounds({ x: 500, y: 300 }, grab, size, area), area)
  })

  test('sortie d’une fenêtre agrandie, la souris garde sa place en proportion', () => {
    const maximized = { x: 960, y: 0, width: 1920, height: 1032 }
    const { x } = tornWindowBounds({ x: 3000, y: 500 }, maximized, size, right.workArea)
    assert.equal(x, 2400)
  })
})

describe('Souris hors de la fenêtre (PLU-137)', () => {
  const rect = { x: 100, y: 100, width: 400, height: 300 }

  test('le bord et la marge comptent comme dedans', () => {
    assert.equal(isOutside({ x: 100, y: 100 }, rect, 0), false)
    assert.equal(isOutside({ x: 90, y: 200 }, rect, 16), false)
    assert.equal(isOutside({ x: 515, y: 200 }, rect, 16), false)
  })

  test('au-delà, il est sorti, des quatre côtés', () => {
    for (const point of [
      { x: 83, y: 200 },
      { x: 516, y: 200 },
      { x: 300, y: 83 },
      { x: 300, y: 416 }
    ]) {
      assert.equal(isOutside(point, rect, 16), true)
    }
  })
})
