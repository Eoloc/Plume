// Tests des couleurs personnalisées (PLU-118), lancés par npm test : où que
// soit la pastille sur le cercle, le cadre reste doux et le texte lisible.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  addRecentColor,
  customColor,
  hexToLab,
  isSameColor,
  isTintColor,
  MAX_RECENT_COLORS,
  parseRecentColors,
  parseTintColor,
  tintOf,
  wheelPlace
} from './custom-color.ts'
import { SPACE_COLOR_IDS, SPACE_COLORS } from './space-colors.ts'

const tokens = readFileSync(new URL('../renderer/styles/tokens.css', import.meta.url), 'utf8')
const lightStart = tokens.indexOf('@media (prefers-color-scheme: light)')

function token(name: string, theme: 'light' | 'dark'): string {
  const css = theme === 'dark' ? tokens.slice(0, lightStart) : tokens.slice(lightStart)
  const value = new RegExp(`${name}: (#[0-9a-f]{6});`).exec(css)?.[1]
  assert.ok(value, `jeton ${name} introuvable (${theme})`)
  return value
}

function channels(color: string): [number, number, number] {
  const channel = (start: number): number => parseInt(color.slice(start, start + 2), 16) / 255
  return [channel(1), channel(3), channel(5)]
}

function luminance(color: string): number {
  const [red, green, blue] = channels(color).map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ) as [number, number, number]
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function contrast(a: string, b: string): number {
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (light + 0.05) / (dark + 0.05)
}

// Clarté L* de la CIE, de 0 à 100.
function lightness(color: string): number {
  return 116 * Math.cbrt(luminance(color)) - 16
}

// Force de la couleur (chroma OKLab) : 0 pour un gris.
function vividness(color: string): number {
  const [, a, b] = hexToLab(color)
  return Math.hypot(a, b)
}

// Tout le cercle : une teinte sur trois degrés, du centre au bord.
const WHEEL = Array.from({ length: 120 }, (_, step) => step * 3).flatMap((hue) =>
  [0, 0.25, 0.5, 0.75, 1].map((intensity) => customColor(hue, intensity))
)

describe('cadre d’une couleur personnalisée', () => {
  test('le texte de la barre est lisible, comme sur les couleurs prêtes', () => {
    for (const theme of ['light', 'dark'] as const) {
      const text = token('--color-text', theme)
      const muted = token('--color-text-muted', theme)
      const minimum = theme === 'light' ? 4.05 : 4.5
      for (const color of WHEEL) {
        const frame = tintOf(color)[theme]
        const place = `${JSON.stringify(color)} (${theme})`
        assert.ok(contrast(text, frame) >= 7, `${place} : texte`)
        assert.ok(contrast(muted, frame) >= minimum, `${place} : texte secondaire`)
      }
    }
  })

  test('la clarté ne dépend que du thème', () => {
    for (const color of WHEEL) {
      const { light, dark } = tintOf(color)
      assert.ok(Math.abs(lightness(light) - 93) < 0.6, `${light} (clair)`)
      assert.ok(Math.abs(lightness(dark) - 11.5) < 1, `${dark} (sombre)`)
    }
  })

  test('jamais plus vif que la plus vive des couleurs prêtes', () => {
    for (const theme of ['light', 'dark'] as const) {
      const limit = Math.max(...SPACE_COLOR_IDS.map((id) => vividness(SPACE_COLORS[id][theme])))
      for (const color of WHEEL) {
        assert.ok(vividness(tintOf(color)[theme]) <= limit + 0.003, JSON.stringify(color))
      }
    }
  })

  test('au centre un gris, au bord une couleur', () => {
    assert.ok(vividness(tintOf(customColor(120, 0)).light) < 0.01)
    assert.ok(vividness(tintOf(customColor(120, 1)).light) > 0.03)
  })

  test('0° est un rouge, 120° un vert, 240° un bleu', () => {
    ;[0, 120, 240].forEach((hue, strongest) => {
      const values = channels(tintOf(customColor(hue, 1)).swatch)
      assert.equal(values.indexOf(Math.max(...values)), strongest, String(hue))
    })
  })

  test('une couleur prête garde ses propres teintes', () => {
    assert.equal(tintOf('amber'), SPACE_COLORS.amber)
  })
})

describe('lecture d’une couleur', () => {
  test('prête ou personnalisée, elle est gardée', () => {
    assert.equal(parseTintColor('amber'), 'amber')
    assert.deepEqual(parseTintColor({ hue: 210, intensity: 0.6 }), { hue: 210, intensity: 0.6 })
    assert.deepEqual(parseTintColor({ hue: 360, intensity: 1 }), { hue: 0, intensity: 1 })
  })

  test('invalide, elle devient grise', () => {
    const invalid = [
      'fluo',
      null,
      210,
      [],
      {},
      { hue: 210 },
      { hue: -1, intensity: 0.5 },
      { hue: 361, intensity: 0.5 },
      { hue: 10, intensity: 1.2 },
      { hue: NaN, intensity: 0.5 },
      { hue: '10', intensity: 0.5 }
    ]
    for (const value of invalid) {
      assert.ok(!isTintColor(value), JSON.stringify(value))
      assert.equal(parseTintColor(value), 'gray')
    }
  })

  test('comparaison', () => {
    assert.ok(isSameColor('amber', 'amber'))
    assert.ok(isSameColor(customColor(10, 0.5), { hue: 10, intensity: 0.5 }))
    assert.ok(!isSameColor(customColor(10, 0.5), customColor(11, 0.5)))
    assert.ok(!isSameColor(customColor(10, 0.5), 'amber'))
    assert.ok(!isSameColor(null, 'amber'))
  })
})

describe('dernières couleurs personnalisées', () => {
  test('la plus récente d’abord, sans doublon, six au plus', () => {
    let colors = parseRecentColors([])
    for (let hue = 0; hue < 8; hue++) colors = addRecentColor(colors, customColor(hue, 1))
    assert.equal(colors.length, MAX_RECENT_COLORS)
    assert.equal(colors[0]?.hue, 7)
    colors = addRecentColor(colors, customColor(4, 1))
    assert.deepEqual(
      colors.map(({ hue }) => hue),
      [4, 7, 6, 5, 3, 2]
    )
  })

  test('un fichier abîmé ne donne que ses couleurs valides, dans leur ordre', () => {
    assert.deepEqual(parseRecentColors('rien'), [])
    assert.deepEqual(
      parseRecentColors([{ hue: 1, intensity: 1 }, 'x', { hue: 2, intensity: 1 }]).map(
        ({ hue }) => hue
      ),
      [1, 2]
    )
  })
})

describe('place sur le cercle', () => {
  test('une couleur prête est près des couleurs qui lui ressemblent', () => {
    const near = (hue: number, expected: number): boolean =>
      Math.min(Math.abs(hue - expected), 360 - Math.abs(hue - expected)) <= 25
    assert.ok(near(wheelPlace('red').hue, 0))
    assert.ok(near(wheelPlace('yellow').hue, 50))
    assert.ok(near(wheelPlace('green').hue, 145))
    assert.ok(near(wheelPlace('blue').hue, 215))
    assert.ok(wheelPlace('gray').intensity < 0.15)
  })

  test('une couleur personnalisée est à sa place', () => {
    assert.deepEqual(wheelPlace({ hue: 33, intensity: 0.4 }), { hue: 33, intensity: 0.4 })
  })
})
