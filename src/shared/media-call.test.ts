// Tests du micro et de la caméra d'une réunion (PLU-104) : npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { COMMANDS } from './commands.ts'
import {
  callDeviceLabel,
  callHintFor,
  callKindOf,
  parseCallDevices,
  parseCallState,
  readCallButton,
  type CallButtonFacts
} from './media-call.ts'

const button = (label: string, fields: Partial<CallButtonFacts> = {}): CallButtonFacts => ({
  label,
  pressed: null,
  checked: null,
  muted: null,
  ...fields
})

const stateOf = (facts: CallButtonFacts): string | undefined => readCallButton(facts)?.state

describe('callKindOf', () => {
  test('micro et caméra, en français et en anglais', () => {
    assert.equal(callKindOf('Couper le micro'), 'microphone')
    assert.equal(callKindOf('Turn off microphone (Ctrl+D)'), 'microphone')
    assert.equal(callKindOf('Mute mic'), 'microphone')
    assert.equal(callKindOf('Unmute'), 'microphone')
    assert.equal(callKindOf('Désactiver la caméra'), 'camera')
    assert.equal(callKindOf('Start video'), 'camera')
    assert.equal(callKindOf('Webcam'), 'camera')
  })

  test('pas les boutons voisins ni le micro des autres', () => {
    assert.equal(callKindOf('Paramètres du micro'), null)
    assert.equal(callKindOf('Microphone settings'), null)
    assert.equal(callKindOf('Couper le micro de Bob'), null)
    assert.equal(callKindOf('Mute all'), null)
    assert.equal(callKindOf('Partager l’écran'), null)
    assert.equal(callKindOf('Lecture'), null)
    // Les deux à la fois : trop flou.
    assert.equal(callKindOf('Micro et caméra'), null)
  })
})

describe('readCallButton', () => {
  test('le nom dit l’action du clic', () => {
    assert.equal(stateOf(button('Couper le micro')), 'on')
    assert.equal(stateOf(button('Rétablir le micro')), 'off')
    assert.equal(stateOf(button('Activer la caméra')), 'off')
    assert.equal(stateOf(button('Désactiver la caméra (Ctrl+E)')), 'on')
    assert.equal(stateOf(button('Unmute mic')), 'off')
    assert.equal(stateOf(button('Mute mic')), 'on')
    assert.equal(stateOf(button('Turn on camera')), 'off')
    assert.equal(stateOf(button('Stop video')), 'on')
  })

  test('le nom dit l’état', () => {
    assert.equal(stateOf(button('Micro coupé')), 'off')
    assert.equal(stateOf(button('Microphone muted')), 'off')
    assert.equal(stateOf(button('Caméra activée')), 'on')
  })

  test('aria-pressed et aria-checked', () => {
    // Un simple « Micro » enfoncé : il est en marche.
    assert.equal(stateOf(button('Micro', { pressed: 'true' })), 'on')
    assert.equal(stateOf(button('Caméra', { checked: 'false' })), 'off')
    // Jitsi garde « Mute microphone », enfoncé une fois coupé.
    assert.equal(stateOf(button('Mute microphone', { pressed: 'true' })), 'off')
    assert.equal(stateOf(button('Mute microphone', { pressed: 'false' })), 'on')
    // Sans état ni action : on ne sait pas.
    assert.equal(readCallButton(button('Micro')), null)
  })

  test('data-is-muted de Google Meet l’emporte', () => {
    assert.equal(stateOf(button('Désactiver le micro', { muted: 'true' })), 'off')
    assert.equal(readCallButton(button('Activer le micro', { muted: 'false' }))?.score, 3)
  })

  test('le genre donné par les indices du site', () => {
    assert.deepEqual(readCallButton(button('Mute', { pressed: 'false' }), 'camera')?.kind, 'camera')
  })
})

describe('callHintFor', () => {
  test('Teams, sous-domaines compris', () => {
    assert.equal(callHintFor('teams.microsoft.com')?.microphone, '#microphone-button')
    assert.equal(callHintFor('TEAMS.live.com')?.camera, '#video-button')
    assert.equal(callHintFor('meet.jit.si'), null)
  })
})

describe('états envoyés par une page', () => {
  test('seuls on et off, seuls micro et caméra', () => {
    assert.equal(parseCallState('on'), 'on')
    assert.equal(parseCallState('off'), 'off')
    assert.equal(parseCallState(true), null)
    assert.deepEqual(parseCallDevices(['camera', 'microphone', 'écran']), ['microphone', 'camera'])
    assert.deepEqual(parseCallDevices('camera'), [])
  })
})

describe('callDeviceLabel', () => {
  test('l’action du clic, et la remarque du repli Plume', () => {
    assert.deepEqual(callDeviceLabel('microphone', 'on', false), {
      action: 'Couper le micro',
      note: null
    })
    assert.equal(callDeviceLabel('camera', 'off', false).action, 'Rétablir la caméra')
    assert.equal(
      callDeviceLabel('microphone', 'off', true).note,
      'Coupé par Plume : le site ne le montre pas'
    )
    assert.equal(
      callDeviceLabel('camera', 'off', true).note,
      'Coupée par Plume : le site ne le montre pas'
    )
  })
})

describe('commandes de la réunion', () => {
  test('micro et caméra ont un raccourci, raccrocher non', () => {
    assert.deepEqual(COMMANDS['media.toggleMicrophone'].shortcuts, ['CmdOrCtrl+Shift+Alt+M'])
    assert.deepEqual(COMMANDS['media.toggleCamera'].shortcuts, ['CmdOrCtrl+Shift+Alt+O'])
    assert.deepEqual(COMMANDS['media.hangUp'].shortcuts, [])
  })
})
