import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { spellingLanguage } from './spelling.ts'

describe('spellingLanguage', () => {
  const windows = ['de', 'en-AU', 'en-GB', 'en-US', 'fr', 'pt-BR', 'pt-PT']

  test('suit le clavier', () => {
    assert.equal(spellingLanguage('fr-FR', windows), 'fr')
    assert.equal(spellingLanguage('en-US', windows), 'en-US')
    assert.equal(spellingLanguage('en-GB', windows), 'en-GB')
  })

  test('autre région de la même langue', () => {
    assert.equal(spellingLanguage('fr-CA', windows), 'fr')
    assert.equal(spellingLanguage('de-CH', windows), 'de')
    assert.equal(spellingLanguage('en-IN', windows), 'en-US')
    assert.equal(spellingLanguage('pt-AO', windows), 'pt-BR')
    assert.equal(spellingLanguage('fr-FR', ['fr-CA']), 'fr-CA')
  })

  test('langues écrites comme sous macOS', () => {
    const mac = ['en', 'en_GB', 'fr', 'pt_BR']
    assert.equal(spellingLanguage('en', mac), 'en')
    assert.equal(spellingLanguage('en-GB', mac), 'en_GB')
    assert.equal(spellingLanguage('pt', mac), 'pt_BR')
  })

  test('langue inconnue du correcteur, ou clavier sans langue', () => {
    assert.equal(spellingLanguage('ja-JP', windows), null)
    assert.equal(spellingLanguage(null, windows), null)
    assert.equal(spellingLanguage('fr-FR', []), null)
    // « fil » (filipino) n'est pas « fi » (finnois).
    assert.equal(spellingLanguage('fi-FI', ['fil']), null)
  })
})
