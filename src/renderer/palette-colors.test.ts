// Tests de la grille de couleurs de la palette (PLU-108), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { SPACE_COLOR_IDS } from '../shared/space-colors.ts'
import { namedColor, searchColors, showsCustomColor, verticalNeighbor } from './palette-colors.ts'

describe('recherche d’une couleur', () => {
  test('sans texte : toutes, aucune choisie d’office', () => {
    assert.deepEqual(searchColors('  '), { colors: SPACE_COLOR_IDS, best: null })
  })

  test('« bleu » : tous les bleus dans l’ordre de la grille, Bleuet choisi', () => {
    const { colors, best } = searchColors('bleu')
    assert.equal(best, 'blue')
    assert.ok(['sky', 'night', 'indigo', 'periwinkle'].every((id) => colors.includes(id as never)))
    assert.deepEqual(
      colors,
      SPACE_COLOR_IDS.filter((id) => colors.includes(id))
    )
    assert.ok(!colors.includes('red'))
  })

  test('nom sur plusieurs mots, accents et majuscules', () => {
    assert.deepEqual(searchColors('Bleu Nu').colors, ['night'])
    assert.equal(searchColors('emeraude').best, 'emerald')
    assert.equal(searchColors('PÊCHE').best, 'peach')
  })

  test('mots-clés : « jaune » choisit le jaune et garde l’ambre', () => {
    const { colors, best } = searchColors('jaune')
    assert.equal(best, 'yellow')
    assert.deepEqual(colors, ['amber', 'yellow'])
  })

  test('rien ne répond', () => {
    assert.deepEqual(searchColors('xyz'), { colors: [], best: null })
  })
})

describe('case « Personnalisée… »', () => {
  test('sans texte, ou faute de couleur prête', () => {
    for (const text of ['', ' ', 'perso', 'Cercle', 'kaki']) {
      assert.ok(showsCustomColor(text), text)
    }
  })

  test('absente quand une couleur prête répond', () => {
    for (const text of ['bleu', 'jade', 'r']) assert.ok(!showsCustomColor(text), text)
  })
})

describe('couleur nommée dans la recherche générale', () => {
  test('par son nom ou son nom courant', () => {
    assert.equal(namedColor('jade'), 'green')
    assert.equal(namedColor('vert'), 'green')
    assert.equal(namedColor('rose'), 'rose')
    assert.equal(namedColor('Couleur bleu nuit'), 'night')
  })

  test('aucune pour un texte qui vaut pour toutes', () => {
    for (const text of ['couleur', 'coul', 'couleur de l’espace', 'onglet']) {
      assert.equal(namedColor(text), null, text)
    }
  })
})

describe('flèches ↑ et ↓ dans la grille', () => {
  // Trois rangées : 4, 2 et 3 pastilles.
  const cells = [4, 2, 3].flatMap((count, row) =>
    Array.from({ length: count }, (_, column) => ({ x: column * 40, y: row * 40 }))
  )

  test('la pastille la plus proche de la rangée voisine', () => {
    assert.equal(verticalNeighbor(cells, 1, 1), 5)
    assert.equal(verticalNeighbor(cells, 3, 1), 5)
    assert.equal(verticalNeighbor(cells, 8, -1), 5)
  })

  test('de la dernière rangée à la première, et retour', () => {
    assert.equal(verticalNeighbor(cells, 8, 1), 2)
    assert.equal(verticalNeighbor(cells, 0, -1), 6)
  })

  test('grille vide', () => {
    assert.equal(verticalNeighbor([], 0, 1), 0)
  })
})
