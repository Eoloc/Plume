// Tests des noms de fichiers de Notes, lancés par npm test (PLU-131).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  fileNameFor,
  headerTitleFor,
  noteNameOf,
  titleOf,
  uniqueName,
  UNTITLED
} from './file-names.ts'

describe('noms de fichiers', () => {
  test('un titre simple est gardé tel quel', () => {
    assert.equal(fileNameFor('Courses de Noël'), 'Courses de Noël')
    assert.equal(fileNameFor('v1.2 du projet'), 'v1.2 du projet')
  })

  test('les caractères refusés par Windows disparaissent', () => {
    const names = ['a/b\\c', 'Quoi ?', '12:30', '<b>"x"</b>|*', '..\\..\\secret', 'a\tb\nc', '~$x']
    for (const name of names) assert.doesNotMatch(fileNameFor(name), /[<>:"/\\|?*\t\n]/)
    assert.equal(fileNameFor('12:30'), '12-30')
    assert.equal(fileNameFor('Quoi ?'), 'Quoi')
  })

  test('vide, points et espaces : « Sans titre »', () => {
    for (const title of ['', '   ', '...', '. .', '???']) {
      assert.equal(fileNameFor(title), UNTITLED)
    }
    assert.equal(fileNameFor('fin...'), 'fin')
    assert.equal(fileNameFor('.cache'), 'cache')
  })

  test('les noms réservés de Windows sont évités', () => {
    assert.equal(fileNameFor('CON'), 'CON_')
    assert.equal(fileNameFor('nul'), 'nul_')
    assert.equal(fileNameFor('com1.txt'), 'com1-txt_')
    assert.equal(fileNameFor('Console'), 'Console')
  })

  test('un titre très long est coupé, sans couper un emoji', () => {
    const name = fileNameFor('🪶'.repeat(300))
    assert.equal(name, '🪶'.repeat(100))
  })

  test('deux notes du même nom', () => {
    const taken = new Set(['courses', 'courses (2)'])
    assert.equal(
      uniqueName('Courses', (name) => taken.has(name.toLowerCase())),
      'Courses (3)'
    )
  })

  test('le titre exact revient toujours', () => {
    for (const title of ['Quoi ?', 'CON', '', 'Courses (2)', 'a/b', 'Sans titre', '  espace']) {
      for (const name of [fileNameFor(title), `${fileNameFor(title)} (2)`]) {
        assert.equal(titleOf(name, headerTitleFor(title, name)), title)
      }
    }
  })

  test('un fichier renommé ailleurs donne son nouveau nom', () => {
    assert.equal(titleOf('Autre', 'Quoi ?'), 'Autre')
  })

  test('seuls les .md visibles sont des notes', () => {
    assert.equal(noteNameOf('a.md'), 'a')
    assert.equal(noteNameOf('a.MD'), 'a')
    for (const name of ['.md', '.a.md', '~a.md', 'a.txt', 'a.md.tmp']) {
      assert.equal(noteNameOf(name), null)
    }
  })
})
