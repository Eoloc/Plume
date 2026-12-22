// Tests de l'icône des sites (favicon.ts), lancés par npm test (lanceur de
// tests de Node, sans dépendance).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { faviconAfterNavigation, faviconCandidates, sendsFaviconCredentials } from './favicon.ts'

const YOUTUBE_ICON = 'https://www.youtube.com/s/desktop/edd99d59/img/favicon.ico'

describe('faviconAfterNavigation', () => {
  test('même site, page suivante ou rechargée : garde son icône', () => {
    assert.equal(
      faviconAfterNavigation(
        YOUTUBE_ICON,
        'https://www.youtube.com/',
        'https://www.youtube.com/results?search_query=plume'
      ),
      YOUTUBE_ICON
    )
  })

  test('même site, autre sous-domaine : garde son icône', () => {
    assert.equal(
      faviconAfterNavigation(YOUTUBE_ICON, 'https://www.youtube.com/', 'https://m.youtube.com/'),
      YOUTUBE_ICON
    )
  })

  test('autre site : aucune icône, en attendant la sienne', () => {
    assert.equal(
      faviconAfterNavigation(YOUTUBE_ICON, 'https://www.youtube.com/', 'https://fr.wikipedia.org/'),
      null
    )
  })

  test('première page : aucune icône', () => {
    assert.equal(faviconAfterNavigation(YOUTUBE_ICON, '', 'https://www.youtube.com/'), null)
  })

  test("page qui n'est pas du web : aucune icône", () => {
    assert.equal(
      faviconAfterNavigation(YOUTUBE_ICON, 'file:///C:/a.html', 'file:///C:/b.html'),
      null
    )
  })
})

describe('faviconCandidates', () => {
  const page = 'https://git.exemple.fr/groupe/projet?x=1#y'
  const fallback = 'https://git.exemple.fr/favicon.ico'

  test('toutes les icônes annoncées, puis /favicon.ico', () => {
    const icons = ['https://git.exemple.fr/a.png', 'https://cdn.exemple.fr/b.svg']
    assert.deepEqual(faviconCandidates(page, icons), [...icons, fallback])
  })

  test('/favicon.ico déjà annoncé : essayé une seule fois', () => {
    assert.deepEqual(faviconCandidates(page, [fallback, fallback]), [fallback])
  })

  test("garde le port de la page (site d'un réseau local)", () => {
    assert.deepEqual(faviconCandidates('http://frx-a1-git-01:8080/', ['http://x.fr/i.png']), [
      'http://x.fr/i.png',
      'http://frx-a1-git-01:8080/favicon.ico'
    ])
  })

  test('taille idéale, puis inconnue, puis trop grande, puis trop petite', () => {
    const [small, big, ideal, unknown] = [
      'https://e.fr/icon-16x16.png',
      'https://e.fr/icon-192x192.png',
      'https://e.fr/icon-32x32.png',
      'https://e.fr/icon.png'
    ] as const
    assert.deepEqual(faviconCandidates('https://e.fr/', [small, big, ideal, unknown]), [
      ideal,
      unknown,
      big,
      small,
      'https://e.fr/favicon.ico'
    ])
  })

  test('écarte les adresses refusées (file:, javascript:)', () => {
    const icon = 'data:image/png;base64,AAAA'
    assert.deepEqual(
      faviconCandidates(page, ['javascript:alert(1)', 'file:///C:/icone.png', icon]),
      [icon, fallback]
    )
  })

  test("la page n'annonce rien, ou refuse d'avoir une icône (data:,) : aucune", () => {
    assert.deepEqual(faviconCandidates(page, []), [])
    assert.deepEqual(faviconCandidates(page, ['data:,']), [])
  })

  test('nombre limité, avec toujours /favicon.ico en dernier', () => {
    const icons = Array.from({ length: 500 }, (_, index) => `https://e.fr/${String(index)}.png`)
    const candidates = faviconCandidates(page, icons)
    assert.equal(candidates.length, 9)
    assert.equal(candidates.at(-1), fallback)
  })
})

describe('sendsFaviconCredentials', () => {
  test('même hôte, sous-domaine ou domaine parent : avec les cookies', () => {
    assert.ok(sendsFaviconCredentials('http://frx-a1-git-01/', 'http://frx-a1-git-01/i.ico'))
    assert.ok(sendsFaviconCredentials('https://exemple.fr/', 'https://static.exemple.fr/i.ico'))
    assert.ok(sendsFaviconCredentials('https://git.exemple.fr/', 'https://exemple.fr/i.ico'))
  })

  test('autre site : sans les cookies', () => {
    assert.ok(!sendsFaviconCredentials('https://a.co.uk/', 'https://b.co.uk/i.ico'))
    assert.ok(!sendsFaviconCredentials('https://exemple.fr/', 'https://faux-exemple.fr/i.ico'))
    assert.ok(!sendsFaviconCredentials('https://exemple.fr/', 'https://banque.fr/i.ico'))
    assert.ok(!sendsFaviconCredentials('', 'https://banque.fr/i.ico'))
  })
})
