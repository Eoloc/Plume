import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { LineLanguages } from './notes-line-languages.ts'

describe('LineLanguages', () => {
  test('une ligne garde sa langue quand le clavier change', () => {
    const lines = new LineLanguages()
    assert.equal(lines.isOther('a'), false)
    lines.change('fr', 'en-US', ['a'])
    assert.equal(lines.isOther('a'), true)
    // Écrite après le changement.
    assert.equal(lines.isOther('b'), false)
    lines.change('en-US', 'fr', ['a', 'b'])
    assert.equal(lines.isOther('a'), false)
    assert.equal(lines.isOther('b'), true)
    lines.change('fr', 'en-US', ['a', 'b'])
    assert.equal(lines.isOther('a'), true)
    assert.equal(lines.isOther('b'), false)
  })

  test('y écrire la fait passer à la langue du moment', () => {
    const lines = new LineLanguages()
    lines.change('fr', 'en-US', ['a', 'b'])
    lines.write('a')
    assert.equal(lines.isOther('a'), false)
    assert.equal(lines.isOther('b'), true)
    lines.change('en-US', 'fr', ['a', 'b'])
    assert.equal(lines.isOther('a'), true)
  })

  test('une ligne coupée en deux donne sa langue à la seconde', () => {
    const lines = new LineLanguages()
    lines.change('fr', 'en-US', ['a'])
    lines.follow('b', 'a')
    lines.follow('d', 'c')
    assert.equal(lines.isOther('b'), true)
    assert.equal(lines.isOther('d'), false)
  })

  test('une autre note repart de la langue du moment', () => {
    const lines = new LineLanguages()
    lines.change('fr', 'en-US', ['a'])
    lines.clear()
    assert.equal(lines.isOther('a'), false)
    lines.change('en-US', 'fr', ['a'])
    assert.equal(lines.isOther('a'), true)
  })
})
