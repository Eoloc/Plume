// Tests de la lecture de spaces.json, lancés par npm test : une couleur
// inconnue ne fait perdre ni un profil ni un espace (PLU-108).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { parseSpacesFile } from './spaces-file.ts'

describe('couleurs de spaces.json', () => {
  test('une couleur connue est gardée, une inconnue devient grise', () => {
    const parsed = parseSpacesFile({
      version: 2,
      profiles: [
        { id: 1, name: 'Perso', color: 'amber', session: null },
        { id: 2, name: 'Travail', color: 'fluo', session: 'Travail' }
      ],
      spaces: [
        { id: 1, name: 'Lecture', color: 'night', profileId: 1, protection: 'noTidy' },
        { id: 2, name: 'Projets', color: '#123456', profileId: 2 },
        { id: 3, name: 'Sans couleur', profileId: 2 }
      ]
    })
    assert.deepEqual(
      parsed?.data.profiles.map(({ name, color }) => [name, color]),
      [
        ['Perso', 'amber'],
        ['Travail', 'gray']
      ]
    )
    assert.deepEqual(
      parsed.data.spaces.map(({ name, color, profileId }) => [name, color, profileId]),
      [
        ['Lecture', 'night', 1],
        ['Projets', 'gray', 2],
        ['Sans couleur', 'gray', 2]
      ]
    )
  })

  test('de même à la migration de la version 1', () => {
    const parsed = parseSpacesFile({ spaces: [{ id: 1, name: 'Perso', color: 'fluo' }] })
    assert.equal(parsed?.migrated, true)
    assert.equal(parsed.data.spaces[0]?.color, 'gray')
  })
})
