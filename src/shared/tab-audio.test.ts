// Tests du son des onglets (tab-audio.ts), lancés par npm test (lanceur de
// tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { commandShortcuts } from './commands.ts'
import { muteToggleLabel, tabAudio, tabsToMute } from './tab-audio.ts'

describe('tabAudio', () => {
  test('un onglet silencieux n’a pas d’icône', () => {
    assert.equal(tabAudio({ isAudible: false, isMuted: false }), null)
  })

  test('un onglet qui joue du son affiche le haut-parleur', () => {
    assert.equal(tabAudio({ isAudible: true, isMuted: false }), 'playing')
  })

  test('un onglet coupé affiche le haut-parleur barré, même silencieux', () => {
    assert.equal(tabAudio({ isAudible: true, isMuted: true }), 'muted')
    assert.equal(tabAudio({ isAudible: false, isMuted: true }), 'muted')
  })
})

describe('muteToggleLabel', () => {
  test('le libellé annonce ce que fera le clic', () => {
    assert.equal(muteToggleLabel(false), "Couper le son de l'onglet")
    assert.equal(muteToggleLabel(true), 'Rétablir le son')
  })
})

describe('tabsToMute', () => {
  const tabs = [
    { id: 1, isAudible: true, isMuted: false },
    { id: 2, isAudible: true, isMuted: false },
    { id: 3, isAudible: false, isMuted: false },
    { id: 4, isAudible: true, isMuted: true }
  ]

  test('coupe les autres onglets qui jouent du son', () => {
    assert.deepEqual(tabsToMute(tabs, 1), [2])
  })

  test('ni les onglets silencieux, ni ceux déjà coupés', () => {
    assert.deepEqual(tabsToMute(tabs, 2), [1])
  })

  test('sans onglet gardé, tous ceux qui jouent du son', () => {
    assert.deepEqual(tabsToMute(tabs, null), [1, 2])
  })
})

describe('raccourci de tab.toggleMute', () => {
  test('Ctrl+M sous Windows, comme Firefox', () => {
    assert.deepEqual(commandShortcuts('tab.toggleMute', false), ['CmdOrCtrl+M'])
  })

  test('aucun sous macOS, où Cmd+M réduit la fenêtre', () => {
    assert.deepEqual(commandShortcuts('tab.toggleMute', true), [])
  })
})
