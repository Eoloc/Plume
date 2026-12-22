// Tests des couleurs prêtes des espaces et des profils (PLU-108), lancés par
// npm test : chaque cadre laisse le texte de la barre lisible, et aucune
// couleur n'en imite une autre.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { colorCommands, COMMANDS } from './commands.ts'
import {
  isSpaceColorId,
  nextFreeColor,
  SPACE_COLOR_FAMILIES,
  SPACE_COLOR_IDS,
  SPACE_COLORS,
  type SpaceColorId
} from './space-colors.ts'

// Couleurs d'avant PLU-108 : elles servent de repère, et ne changent pas.
const ORIGINAL_COLORS = {
  gray: ['#ececef', '#17151e', '#8b8b94'],
  blue: ['#e3eaf6', '#15202f', '#5b8def'],
  green: ['#e2efe7', '#15261e', '#4fae7f'],
  violet: ['#ebe6f6', '#201a33', '#9277e0'],
  rose: ['#f5e5ec', '#2a1b25', '#e0779f'],
  amber: ['#f4ecdd', '#2a2215', '#d9a441']
} as const

const tokens = readFileSync(new URL('../renderer/styles/tokens.css', import.meta.url), 'utf8')
const lightStart = tokens.indexOf('@media (prefers-color-scheme: light)')

// Couleur d'un jeton dans un thème : le sombre est en haut de tokens.css.
function token(name: string, theme: 'light' | 'dark'): string {
  const css = theme === 'dark' ? tokens.slice(0, lightStart) : tokens.slice(lightStart)
  const value = new RegExp(`${name}: (#[0-9a-f]{6});`).exec(css)?.[1]
  assert.ok(value, `jeton ${name} introuvable (${theme})`)
  return value
}

function linearRgb(color: string): [number, number, number] {
  const channel = (start: number): number => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return [channel(1), channel(3), channel(5)]
}

// Contraste entre deux couleurs, selon les WCAG (de 1 à 21).
function contrast(a: string, b: string): number {
  const luminance = (color: string): number => {
    const [red, green, blue] = linearRgb(color)
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue
  }
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (light + 0.05) / (dark + 0.05)
}

// Écart perçu entre deux couleurs : leur distance dans l'espace OKLab.
function difference(a: string, b: string): number {
  const lab = (color: string): [number, number, number] => {
    const [red, green, blue] = linearRgb(color)
    const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
    const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
    const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    ]
  }
  const [l1, a1, b1] = lab(a)
  const [l2, a2, b2] = lab(b)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}

describe('couleurs des espaces et des profils', () => {
  test('les six couleurs d’origine n’ont pas changé', () => {
    for (const [id, [light, dark, swatch]] of Object.entries(ORIGINAL_COLORS)) {
      const color = SPACE_COLORS[id as SpaceColorId]
      assert.deepEqual([color.light, color.dark, color.swatch], [light, dark, swatch], id)
    }
  })

  test('chaque famille a ses couleurs, chaque couleur un nom à elle', () => {
    for (const { id } of SPACE_COLOR_FAMILIES) {
      assert.ok(SPACE_COLOR_IDS.some((color) => SPACE_COLORS[color].family === id))
    }
    const names = new Set(SPACE_COLOR_IDS.map((color) => SPACE_COLORS[color].name))
    assert.equal(names.size, SPACE_COLOR_IDS.length)
  })

  test('de vrais noms de couleurs, jamais « Bleu » ou « Vert »', () => {
    const plain = /^(gris|bleu|vert|violet|mauve|rose|rouge|orange|jaune|marron|noir|blanc)\b/i
    for (const id of SPACE_COLOR_IDS) assert.doesNotMatch(SPACE_COLORS[id].name, plain, id)
  })

  test('le texte de la barre est lisible sur chaque cadre', () => {
    for (const theme of ['light', 'dark'] as const) {
      const text = token('--color-text', theme)
      const muted = token('--color-text-muted', theme)
      for (const id of SPACE_COLOR_IDS) {
        const frame = SPACE_COLORS[id][theme]
        assert.ok(contrast(text, frame) >= 7, `${id} (${theme}) : texte`)
        // Texte secondaire : autant que sur la moins lisible des six
        // couleurs d'origine (4,07 en clair, 4,7 en sombre).
        const minimum = theme === 'light' ? 4.05 : 4.5
        assert.ok(contrast(muted, frame) >= minimum, `${id} (${theme}) : texte secondaire`)
      }
    }
  })

  test('toutes les teintes se distinguent entre elles', () => {
    // Pour les cadres clairs et sombres, au moins l'écart des deux couleurs
    // d'origine les plus proches (bleu et violet), à peu près.
    const minimums = { light: 0.0138, dark: 0.025, swatch: 0.075 }
    for (const [variant, minimum] of Object.entries(minimums) as [
      keyof typeof minimums,
      number
    ][]) {
      SPACE_COLOR_IDS.forEach((a, index) => {
        for (const b of SPACE_COLOR_IDS.slice(index + 1)) {
          const gap = difference(SPACE_COLORS[a][variant], SPACE_COLORS[b][variant])
          assert.ok(gap >= minimum, `${a} et ${b} (${variant}) : ${gap.toFixed(4)}`)
        }
      })
    }
  })

  test('chaque couleur a sa commande, pour l’espace et pour le profil', () => {
    assert.equal(COMMANDS['space.colorNight'].label, 'Couleur de l’espace : saphir')
    for (const scope of ['space', 'profile'] as const) {
      for (const [id, color] of Object.entries(colorCommands(scope, (value) => value))) {
        const { choice } = COMMANDS[id as keyof typeof COMMANDS]
        assert.deepEqual(choice, { menu: `${scope}Color`, value: color }, id)
      }
    }
  })

  test('une couleur inconnue est refusée', () => {
    assert.ok(isSpaceColorId('amber'))
    for (const value of ['fluo', 'toString', '', null, 3]) assert.ok(!isSpaceColorId(value))
  })

  test('couleur d’office : la première que les autres n’ont pas', () => {
    assert.equal(nextFreeColor([]), 'blue')
    assert.equal(nextFreeColor(['blue', 'violet']), 'green')
    assert.equal(nextFreeColor(SPACE_COLOR_IDS), null)
  })
})
