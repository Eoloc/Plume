// Tests du son des onglets (tab-audio.ts), lancés par npm test (lanceur de
// tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { COMMANDS, commandShortcuts } from './commands.ts'
import {
  clampVolume,
  effectiveVolume,
  formatVolume,
  muteToggleLabel,
  parseVolume,
  stepVolume,
  TAB_VOLUME_COMMAND_STEP,
  TAB_VOLUME_STEP,
  tabAudio,
  tabsToMute,
  volumeIcon,
  volumeLabel,
  volumePercent
} from './tab-audio.ts'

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
    assert.equal(muteToggleLabel(false), 'Couper le son de l’onglet')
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

describe('tabAudio et volume (PLU-96)', () => {
  test('un onglet réglé à 0 % garde son haut-parleur, barré', () => {
    assert.equal(tabAudio({ isAudible: false, isMuted: false, volume: 0 }), 'muted')
  })

  test('un autre volume ne change rien', () => {
    assert.equal(tabAudio({ isAudible: true, isMuted: false, volume: 0.3 }), 'playing')
    assert.equal(tabAudio({ isAudible: false, isMuted: false, volume: 0.3 }), null)
  })
})

describe('clampVolume', () => {
  test('borne entre 0 et 1 et arrondit au pour cent', () => {
    assert.equal(clampVolume(1.4), 1)
    assert.equal(clampVolume(-0.2), 0)
    assert.equal(clampVolume(0.123), 0.12)
  })

  test('une valeur qui n’est pas un nombre fini revient à 100 %', () => {
    assert.equal(clampVolume(Number.NaN), 1)
    assert.equal(clampVolume(Number.POSITIVE_INFINITY), 1)
  })
})

describe('parseVolume', () => {
  test('absent (session d’avant PLU-96) ou invalide : 100 %', () => {
    assert.equal(parseVolume(undefined), 1)
    assert.equal(parseVolume('0.5'), 1)
    assert.equal(parseVolume(null), 1)
  })

  test('garde un volume valide, borne les autres', () => {
    assert.equal(parseVolume(0.3), 0.3)
    assert.equal(parseVolume(5), 1)
    assert.equal(parseVolume(-1), 0)
  })
})

describe('stepVolume', () => {
  test('les pas successifs tombent juste', () => {
    let volume = 0
    for (let step = 0; step < 3; step++) volume = stepVolume(volume, TAB_VOLUME_COMMAND_STEP)
    assert.equal(volume, 0.3)
    assert.equal(stepVolume(0.6, TAB_VOLUME_STEP), 0.65)
  })

  test('ne sort pas de 0..1', () => {
    assert.equal(stepVolume(0.98, TAB_VOLUME_STEP), 1)
    assert.equal(stepVolume(0.02, -TAB_VOLUME_STEP), 0)
  })
})

describe('libellés du volume', () => {
  test('pourcentage entier, avec l’espace insécable', () => {
    assert.equal(volumePercent(0.6), 60)
    assert.equal(formatVolume(0.6), '60\u00a0%')
    assert.equal(volumeLabel(0.6), 'Volume 60\u00a0%')
  })
})

describe('volumeIcon', () => {
  test('barré pour un son coupé ou à 0 %', () => {
    assert.equal(volumeIcon(true, 0.8), 'muted')
    assert.equal(volumeIcon(false, 0), 'muted')
  })

  test('une onde sous 50 %, deux au-dessus', () => {
    assert.equal(volumeIcon(false, 0.3), 'low')
    assert.equal(volumeIcon(false, 0.5), 'high')
    assert.equal(volumeIcon(false, 1), 'high')
  })
})

describe('effectiveVolume', () => {
  test('volume de la page × volume de l’onglet', () => {
    assert.equal(effectiveVolume(0.5, 0.6), 0.3)
    assert.equal(effectiveVolume(1, 0), 0)
    assert.equal(effectiveVolume(1, 1), 1)
  })
})

describe('commandes du volume', () => {
  test('sans raccourci global, setVolume caché de la palette', () => {
    assert.deepEqual(COMMANDS['tab.volumeUp'].shortcuts, [])
    assert.deepEqual(COMMANDS['tab.volumeDown'].shortcuts, [])
    assert.equal(COMMANDS['tab.setVolume'].hiddenInPalette, true)
  })
})
