// Tests de palette-target.ts (où part une adresse, une recherche ou un favori
// choisi dans la palette : nouvel onglet ou onglet actif), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { openTarget, type OpenContext } from './palette-target.ts'

// Ctrl+L sur une page, réglage par défaut, Entrée seule.
const BASE: OpenContext = {
  mode: 'address',
  setting: 'newTab',
  primaryKey: false,
  altKey: false,
  hasPage: true,
  isSameAddress: false
}

function target(changes: Partial<OpenContext>): string {
  return openTarget({ ...BASE, ...changes })
}

describe('openTarget', () => {
  test('Entrée ouvre un nouvel onglet, depuis Ctrl+L comme depuis Ctrl+K', () => {
    assert.equal(target({}), 'newTab')
    assert.equal(target({ mode: 'search' }), 'newTab')
  })

  test('Ctrl+Entrée (Cmd+Entrée) remplace l’onglet actif', () => {
    assert.equal(target({ primaryKey: true }), 'current')
    assert.equal(target({ mode: 'search', primaryKey: true }), 'current')
  })

  test('le réglage « l’onglet actuel » inverse Entrée et Ctrl+Entrée', () => {
    assert.equal(target({ setting: 'current' }), 'current')
    assert.equal(target({ setting: 'current', primaryKey: true }), 'newTab')
  })

  test('Alt+Entrée ouvre toujours un nouvel onglet', () => {
    assert.equal(target({ altKey: true }), 'newTab')
    assert.equal(target({ altKey: true, setting: 'current' }), 'newTab')
    assert.equal(target({ altKey: true, primaryKey: true }), 'newTab')
    assert.equal(target({ altKey: true, isSameAddress: true }), 'newTab')
  })

  test('Ctrl+T ouvre toujours un nouvel onglet', () => {
    assert.equal(target({ mode: 'newTab' }), 'newTab')
    assert.equal(target({ mode: 'newTab', primaryKey: true }), 'newTab')
    assert.equal(target({ mode: 'newTab', setting: 'current' }), 'newTab')
    assert.equal(target({ mode: 'newTab', hasPage: false }), 'newTab')
  })

  test('un onglet vide (ou l’écran d’accueil) sert lui-même', () => {
    assert.equal(target({ hasPage: false }), 'current')
    assert.equal(target({ hasPage: false, primaryKey: true, setting: 'current' }), 'current')
    assert.equal(target({ hasPage: false, altKey: true }), 'current')
  })

  test('l’adresse déjà affichée se recharge dans son onglet, sans doublon', () => {
    assert.equal(target({ isSameAddress: true }), 'current')
    assert.equal(target({ isSameAddress: true, primaryKey: true, setting: 'current' }), 'current')
  })
})
