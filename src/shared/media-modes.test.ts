// Tests de la lecture aléatoire et de la répétition du mini-lecteur
// (media-modes.ts, PLU-103), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  modeHintFor,
  modeKindOf,
  parseRepeat,
  parseShuffle,
  readModeButton,
  repeatLabel,
  shuffleLabel,
  type ModeButtonFacts
} from './media-modes.ts'

const button = (label: string, extra: Partial<ModeButtonFacts> = {}): ModeButtonFacts => ({
  label,
  checked: null,
  pressed: null,
  className: '',
  ...extra
})

const stateOf = (label: string, extra: Partial<ModeButtonFacts> = {}): string | undefined =>
  readModeButton(button(label, extra))?.state

describe('modeKindOf', () => {
  test('reconnaît l’aléatoire et la répétition, en français et en anglais', () => {
    assert.equal(modeKindOf('Activer la lecture aléatoire'), 'shuffle')
    assert.equal(modeKindOf('Enable shuffle'), 'shuffle')
    assert.equal(modeKindOf('Mélanger'), 'shuffle')
    assert.equal(modeKindOf('Activer la répétition'), 'repeat')
    assert.equal(modeKindOf('Repeat one'), 'repeat')
    assert.equal(modeKindOf('Lire en boucle'), 'repeat')
    assert.equal(modeKindOf('Loop'), 'repeat')
  })

  test('ni l’un ni l’autre, ou les deux à la fois : rien', () => {
    assert.equal(modeKindOf('Piste suivante'), null)
    assert.equal(modeKindOf('Lecture'), null)
    assert.equal(modeKindOf('Aléatoire et répétition'), null)
  })
})

describe('readModeButton : lecture aléatoire', () => {
  test('Spotify, libellés qui décrivent le clic', () => {
    assert.equal(stateOf('Activer la lecture aléatoire', { checked: 'false' }), 'off')
    assert.equal(stateOf('Activer la lecture aléatoire intelligente', { checked: 'true' }), 'on')
    assert.equal(
      stateOf('Désactiver la lecture aléatoire intelligente', { checked: 'true' }),
      'smart'
    )
    assert.equal(stateOf('Désactiver la lecture aléatoire', { checked: 'true' }), 'on')
    assert.equal(stateOf('Enable shuffle'), 'off')
    assert.equal(stateOf('Enable Smart Shuffle'), 'on')
    assert.equal(stateOf('Disable Smart Shuffle'), 'smart')
  })

  test('libellé qui décrit l’état, ou nom seul avec aria-pressed / aria-checked', () => {
    assert.equal(stateOf('Lecture aléatoire désactivée'), 'off')
    assert.equal(stateOf('Lecture aléatoire activée'), 'on')
    assert.equal(stateOf('Shuffle', { pressed: 'true' }), 'on')
    assert.equal(stateOf('Shuffle', { pressed: 'false' }), 'off')
    assert.equal(stateOf('Lecture aléatoire', { checked: 'true' }), 'on')
    assert.equal(stateOf('Shuffle off', { pressed: 'true' }), 'off')
  })

  test('sans état connu : désactivée (bouton qui mélange une fois, YouTube Music)', () => {
    assert.equal(stateOf('Lecture aléatoire'), 'off')
    assert.equal(stateOf('Shuffle'), 'off')
  })

  test('état dans les classes (SoundCloud)', () => {
    assert.equal(stateOf('Shuffle', { className: 'shuffleControl sc-ir m-shuffling' }), 'on')
    assert.equal(stateOf('Shuffle', { className: 'shuffleControl sc-ir' }), 'off')
  })
})

describe('readModeButton : répétition', () => {
  test('Spotify, libellés qui décrivent le clic', () => {
    assert.equal(stateOf('Activer la répétition', { checked: 'false' }), 'off')
    assert.equal(stateOf('Activer la répétition d’un seul titre', { checked: 'true' }), 'all')
    assert.equal(stateOf('Désactiver la répétition', { checked: 'mixed' }), 'one')
    assert.equal(stateOf('Enable repeat'), 'off')
    assert.equal(stateOf('Enable repeat one'), 'all')
    assert.equal(stateOf('Disable repeat', { checked: 'mixed' }), 'one')
    assert.equal(stateOf('Disable repeat', { checked: 'true' }), 'all')
  })

  test('libellé qui décrit l’état (YouTube Music)', () => {
    assert.equal(stateOf('Repeat off'), 'off')
    assert.equal(stateOf('Repeat all'), 'all')
    assert.equal(stateOf('Repeat one'), 'one')
    assert.equal(stateOf('Répétition désactivée'), 'off')
    assert.equal(stateOf('Tout répéter'), 'all')
    assert.equal(stateOf('Répéter ce titre'), 'one')
    assert.equal(stateOf('Répéter la playlist'), 'all')
  })

  test('nom seul : aria-checked, aria-pressed ou classes', () => {
    assert.equal(stateOf('Repeat', { pressed: 'true' }), 'all')
    assert.equal(stateOf('Repeat', { checked: 'mixed' }), 'one')
    assert.equal(stateOf('Repeat'), 'off')
    assert.equal(stateOf('Repeat', { className: 'repeatControl sc-ir m-one' }), 'one')
    assert.equal(stateOf('Repeat', { className: 'repeatControl sc-ir m-all' }), 'all')
    assert.equal(stateOf('Repeat', { className: 'repeatControl sc-ir m-none' }), 'off')
  })

  test('le genre donné par les indices du site l’emporte sur le nom', () => {
    assert.deepEqual(readModeButton(button('', { checked: 'true' }), 'shuffle'), {
      kind: 'shuffle',
      state: 'on'
    })
    assert.equal(readModeButton(button('Suivant')), null)
  })
})

describe('modeHintFor', () => {
  test('le site et ses sous-domaines, pas un autre qui finit pareil', () => {
    assert.equal(modeHintFor('open.spotify.com')?.site, 'spotify.com')
    assert.equal(modeHintFor('music.youtube.com')?.site, 'music.youtube.com')
    assert.equal(modeHintFor('www.youtube.com'), null)
    assert.equal(modeHintFor('notspotify.com'), null)
  })
})

describe('parseShuffle, parseRepeat', () => {
  test('seuls les états connus passent', () => {
    assert.equal(parseShuffle('smart'), 'smart')
    assert.equal(parseShuffle('one'), null)
    assert.equal(parseShuffle(null), null)
    assert.equal(parseRepeat('one'), 'one')
    assert.equal(parseRepeat('on'), null)
  })
})

describe('libellés', () => {
  test('état actuel et ce que fera le clic', () => {
    assert.deepEqual(repeatLabel('all'), {
      state: 'Répétition : tout',
      next: 'Cliquer pour répéter ce titre'
    })
    assert.equal(shuffleLabel('smart').state, 'Lecture aléatoire : intelligente')
  })
})
