// Tests de page-key.ts (une seule ligne par ancienne recherche, PLU-130),
// lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { searchUrl } from './address.ts'
import { pageKey, searchKey, takeDistinctPages } from './page-key.ts'
import { SEARCH_ENGINES, type SearchEngineId } from './settings.ts'

describe('searchKey', () => {
  test('reconnaît la recherche de chaque moteur de Plume', () => {
    for (const id of Object.keys(SEARCH_ENGINES) as SearchEngineId[]) {
      assert.equal(searchKey(searchUrl('g2a avis', id)), `${id} g2a avis`)
    }
  })

  test('ignore les autres paramètres, les majuscules et les espaces en trop', () => {
    const expected = 'google g2a avis'
    assert.equal(searchKey('https://www.google.com/search?q=g2a+avis&sei=abc&start=10'), expected)
    assert.equal(searchKey('https://google.com/search?hl=fr&q=G2A%20%20avis%20'), expected)
  })

  test('garde les accents : « pêche » et « péché » sont deux recherches', () => {
    assert.notEqual(
      searchKey(searchUrl('pêche', 'google')),
      searchKey(searchUrl('péché', 'google'))
    )
  })

  test('null pour toute autre page', () => {
    for (const address of [
      'https://www.google.com/',
      'https://www.google.com/search?q=',
      'https://www.google.com/maps?q=paris',
      'https://duckduckgo.com/',
      'https://exemple.fr/search?q=g2a',
      'pas une adresse',
      ''
    ]) {
      assert.equal(searchKey(address), null, address)
    }
  })

  test('une page ordinaire garde son adresse pour clé', () => {
    assert.equal(pageKey('https://www.g2a.com/?q=1'), 'https://www.g2a.com/?q=1')
  })
})

describe('takeDistinctPages', () => {
  const search = (sei: number): { url: string } => ({
    url: `https://www.google.com/search?q=g2a+avis&sei=${String(sei)}`
  })

  test('les doublons d’une recherche ne prennent pas les places des autres pages', () => {
    const pages = [
      ...Array.from({ length: 20 }, (_, index) => search(index)),
      { url: 'https://www.g2a.com/' },
      { url: 'https://www.g2a.com/fr/' }
    ]
    assert.deepEqual(takeDistinctPages(pages, 8), [pages[0], pages[20], pages[21]])
  })

  test('s’arrête de lire dès que le compte y est', () => {
    let read = 0
    function* pages(): Generator<{ url: string }> {
      for (;;) yield { url: `https://exemple.fr/${String(read++)}` }
    }
    assert.equal(takeDistinctPages(pages(), 8).length, 8)
    assert.equal(read, 8)
  })
})
