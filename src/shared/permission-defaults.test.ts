// Tests des autorisations accordées sans rien demander (permission-defaults.ts),
// lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { isGrantedWithoutAsking } from './permission-defaults.ts'

describe('isGrantedWithoutAsking', () => {
  test('les vidéos protégées (Widevine) sont autorisées sans demande, comme dans Chrome', () => {
    assert.equal(isGrantedWithoutAsking('mediaKeySystem'), true)
  })

  test('plein écran et bouton « Copier » aussi', () => {
    assert.equal(isGrantedWithoutAsking('fullscreen'), true)
    assert.equal(isGrantedWithoutAsking('clipboard-sanitized-write'), true)
  })

  test('tout le reste se demande ou se refuse', () => {
    for (const permission of [
      'media',
      'geolocation',
      'notifications',
      'clipboard-read',
      'openExternal',
      'midi',
      'midiSysex',
      'pointerLock',
      'display-capture',
      'mediaKeySystems',
      ''
    ]) {
      assert.equal(isGrantedWithoutAsking(permission), false, permission)
    }
  })
})
