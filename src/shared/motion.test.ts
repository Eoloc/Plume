// Tests du mouvement (motion.ts et jetons de tokens.css), lancés par npm test :
// les valeurs du main restent égales à celles de l'interface, et aucune
// feuille de style n'écrit de durée ni de courbe en dur (docs/DA.md).

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  CASCADE,
  DUREE_COURT,
  DUREE_COURT_SORTIE,
  DUREE_INSTANT,
  DUREE_LONG,
  DUREE_LONG_SORTIE,
  DUREE_MOYEN,
  DUREE_MOYEN_SORTIE,
  EASE_ENVOL,
  EASE_POSE,
  easeEnvol,
  easePose
} from './motion.ts'

const STYLES = new URL('../renderer/styles/', import.meta.url)
const tokens = readFileSync(new URL('tokens.css', STYLES), 'utf8')
// Jetons du thème par défaut : le bloc :root du haut du fichier, avant les
// remplacements (thème clair, mouvements réduits).
const rootTokens = tokens.slice(0, tokens.indexOf('@media'))

function token(name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(rootTokens)
  assert.ok(match, `jeton ${name} introuvable dans tokens.css`)
  return (match[1] ?? '').trim()
}

describe('jetons du mouvement', () => {
  test('les durées du main sont celles de tokens.css', () => {
    const durations: [string, number][] = [
      ['--duree-instant', DUREE_INSTANT],
      ['--duree-court', DUREE_COURT],
      ['--duree-moyen', DUREE_MOYEN],
      ['--duree-long', DUREE_LONG],
      ['--duree-court-sortie', DUREE_COURT_SORTIE],
      ['--duree-moyen-sortie', DUREE_MOYEN_SORTIE],
      ['--duree-long-sortie', DUREE_LONG_SORTIE],
      ['--cascade', CASCADE]
    ]
    for (const [name, value] of durations) assert.equal(token(name), `${String(value)}ms`, name)
  })

  test('les courbes du main sont celles de tokens.css', () => {
    assert.equal(token('--ease-pose'), `cubic-bezier(${EASE_POSE.join(', ')})`)
    assert.equal(token('--ease-envol'), `cubic-bezier(${EASE_ENVOL.join(', ')})`)
  })

  test('une sortie dure environ les deux tiers de son entrée', () => {
    for (const [entry, exit] of [
      [DUREE_COURT, DUREE_COURT_SORTIE],
      [DUREE_MOYEN, DUREE_MOYEN_SORTIE],
      [DUREE_LONG, DUREE_LONG_SORTIE]
    ] as const) {
      assert.ok(Math.abs(exit / entry - 2 / 3) < 0.05, `${String(exit)} / ${String(entry)}`)
    }
  })

  test('aucune durée ni courbe en dur hors de tokens.css', () => {
    // Durée (« 120ms », « 0.2s ») hors zéro, mot-clé ou fonction de courbe.
    const hardCoded =
      /\b(?!0m?s\b)\d*\.?\d+m?s\b|cubic-bezier\(|\blinear\((?!-)|\bease(-in|-out|-in-out)?\b(?!-)|\blinear\b(?![-(])|\bsteps\(/
    for (const file of readdirSync(STYLES)) {
      if (!file.endsWith('.css') || file === 'tokens.css') continue
      // Les commentaires peuvent citer des valeurs : ils sont effacés, en
      // gardant les retours à la ligne pour les numéros de ligne.
      const code = readFileSync(new URL(file, STYLES), 'utf8').replace(
        /\/\*[\s\S]*?\*\//g,
        (comment) => comment.replace(/[^\n]/g, ' ')
      )
      code.split('\n').forEach((line, index) => {
        assert.doesNotMatch(line, hardCoded, `${file}:${String(index + 1)} : ${line.trim()}`)
      })
    }
  })
})

describe('courbes du main', () => {
  test('partent de 0 et arrivent à 1', () => {
    for (const ease of [easePose, easeEnvol]) {
      assert.equal(ease(0), 0)
      assert.equal(ease(1), 1)
      assert.equal(ease(-1), 0)
      assert.equal(ease(2), 1)
    }
  })

  test('avancent sans jamais reculer', () => {
    for (const ease of [easePose, easeEnvol]) {
      let previous = 0
      for (let i = 1; i <= 100; i++) {
        const value = ease(i / 100)
        assert.ok(value >= previous - 1e-9, `recul à ${String(i)} %`)
        previous = value
      }
    }
  })

  test('pose : rapide au départ ; envol : lent au départ', () => {
    // À mi-temps, ce qui se pose a presque fini, ce qui s'envole à peine commencé.
    assert.ok(easePose(0.5) > 0.85)
    assert.ok(easeEnvol(0.5) < 0.35)
  })
})
