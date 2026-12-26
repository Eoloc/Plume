// Tests de l'en-tête des notes, lancés par npm test (PLU-131).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { localIso, readHeader, splitHeader, writeHeader } from './header.ts'

// Marque d'ordre des octets, qu'ajoutent certains éditeurs de Windows.
const BOM = String.fromCharCode(0xfeff)
const VALUES = { id: 'abc-1', created: '2026-12-25T09:42:00+01:00', title: null }

describe('en-tête des notes', () => {
  test('écrit puis relu', () => {
    const header = writeHeader('', 'Bonjour\n', { ...VALUES, title: 'Quoi : "ça" ?' })
    const parts = splitHeader(`${header}Bonjour\n`)
    assert.equal(parts.header, header)
    assert.equal(parts.body, 'Bonjour\n')
    assert.deepEqual(readHeader(parts.header), { ...VALUES, title: 'Quoi : "ça" ?' })
  })

  test('les lignes des autres outils restent, dans leur ordre', () => {
    const header = '---\ntags:\n  - noël\ncree: 2020-01-01T10:00:00Z\naliases: [a]\n---\n'
    assert.equal(
      writeHeader(header, '', VALUES),
      '---\ntags:\n  - noël\ncree: 2026-12-25T09:42:00+01:00\naliases: [a]\nid: abc-1\n---\n'
    )
  })

  test('fins de ligne de Windows et marque d’ordre des octets gardées', () => {
    const { header, body } = splitHeader(`${BOM}---\r\nid: a\r\n---\r\ntexte`)
    assert.equal(body, 'texte')
    assert.ok(writeHeader(header, body, VALUES).startsWith(`${BOM}---\r\nid: abc-1\r\n`))
    assert.match(writeHeader('', 'a\r\nb', VALUES), /^---\r\n/)
  })

  test('un trait horizontal en haut n’est pas un en-tête', () => {
    for (const body of ['---\n\ntexte\n---\n', '---\ntexte sans fin', '---\n---\n', 'a\n---\n']) {
      assert.deepEqual(splitHeader(body), { header: '', body })
    }
  })

  test('valeurs abîmées ignorées', () => {
    const header = '---\nid: ../../x\ncree: hier\ntitre: "abc\n---\n'
    assert.deepEqual(readHeader(header), { id: null, created: null, title: null })
  })

  test('heure d’ici avec son décalage', () => {
    const now = Date.now()
    assert.match(localIso(now), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/)
    assert.equal(Date.parse(localIso(now)), Math.floor(now / 1000) * 1000)
  })
})
