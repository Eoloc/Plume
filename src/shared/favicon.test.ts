// Tests de l'icône des onglets (favicon.ts), lancés par npm test (lanceur de
// tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { faviconAfterNavigation, faviconAfterUpdate } from './favicon.ts'

const YOUTUBE_ICON = 'https://www.youtube.com/s/desktop/edd99d59/img/favicon.ico'

describe('faviconAfterNavigation', () => {
  test('une recherche sur le même site garde son icône', () => {
    assert.equal(
      faviconAfterNavigation(
        YOUTUBE_ICON,
        'https://www.youtube.com/',
        'https://www.youtube.com/results?search_query=lofi'
      ),
      YOUTUBE_ICON
    )
  })

  test('un autre sous-domaine du même site garde son icône', () => {
    assert.equal(
      faviconAfterNavigation(YOUTUBE_ICON, 'https://www.youtube.com/', 'https://m.youtube.com/'),
      YOUTUBE_ICON
    )
  })

  test('un changement de site efface l’icône', () => {
    assert.equal(
      faviconAfterNavigation(YOUTUBE_ICON, 'https://www.youtube.com/', 'https://fr.wikipedia.org/'),
      null
    )
  })

  test('la première page d’un onglet part sans icône', () => {
    assert.equal(faviconAfterNavigation(YOUTUBE_ICON, '', 'https://www.youtube.com/'), null)
  })

  test('une page qui n’est pas une page web n’en garde pas', () => {
    assert.equal(
      faviconAfterNavigation(YOUTUBE_ICON, 'file:///C:/a.html', 'file:///C:/b.html'),
      null
    )
  })
})

describe('faviconAfterUpdate', () => {
  test('la première icône acceptée est retenue', () => {
    assert.equal(
      faviconAfterUpdate(null, [YOUTUBE_ICON, 'https://www.youtube.com/favicon_32x32.png']),
      YOUTUBE_ICON
    )
  })

  test('une adresse refusée est sautée', () => {
    assert.equal(
      faviconAfterUpdate(null, ['javascript:alert(1)', 'data:image/png;base64,AAAA']),
      'data:image/png;base64,AAAA'
    )
  })

  test('la nouvelle icône du site remplace l’ancienne', () => {
    const icon = 'https://github.githubassets.com/favicons/favicon-dark.png'
    assert.equal(faviconAfterUpdate('https://github.com/favicon.ico', [icon]), icon)
  })

  test('une liste vide garde l’icône affichée', () => {
    assert.equal(faviconAfterUpdate(YOUTUBE_ICON, []), YOUTUBE_ICON)
  })

  test('« data:, » (pas d’icône) garde l’icône affichée, ou aucune', () => {
    assert.equal(faviconAfterUpdate(YOUTUBE_ICON, ['data:,']), YOUTUBE_ICON)
    assert.equal(faviconAfterUpdate(null, ['data:,']), null)
  })
})
