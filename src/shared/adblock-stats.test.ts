// Tests du compteur mensuel du bloqueur (adblock-stats.ts), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { blockedThisMonthLabel, monthKey } from './adblock-stats.ts'

describe('compteur mensuel du bloqueur', () => {
  test('mois en heure locale', () => {
    assert.equal(monthKey(new Date(2026, 0, 1, 0, 0)), '2026-01')
    assert.equal(monthKey(new Date(2026, 11, 31, 23, 59)), '2026-12')
  })

  test('phrase de « À propos »', () => {
    assert.equal(blockedThisMonthLabel(0), null)
    assert.equal(blockedThisMonthLabel(1), 'Plume t’a évité 1 pub ce mois-ci.')
    // Séparateur des milliers : espace fine insécable (fr-FR).
    assert.equal(blockedThisMonthLabel(1284), 'Plume t’a évité 1 284 pubs ce mois-ci.')
  })
})
