// Tests de l'onglet retrouvé par un favori (bookmark-tab.ts, PLU-111), lancés
// par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { findBookmarkTab, type BookmarkTab } from './bookmark-tab.ts'

const GMAIL = 'https://mail.google.com/'
const INBOX = 'https://mail.google.com/mail/u/0/#inbox'
const GITHUB = 'https://github.com/'
const PLUME = 'https://github.com/Eoloc/Plume'

function tab(
  id: number,
  url: string,
  bookmarkUrl: string | null = null,
  lastSeenAt = id
): BookmarkTab<number> {
  return { id, url, bookmarkUrl, lastSeenAt }
}

// Identifiant de l'onglet trouvé, null s'il faut en ouvrir un.
function find(
  bookmarkUrl: string,
  tabs: BookmarkTab<number>[],
  others: string[] = []
): number | null {
  return findBookmarkTab(bookmarkUrl, tabs, [bookmarkUrl, ...others])?.id ?? null
}

describe('onglet ouvert depuis le favori', () => {
  test('redirection : il est retrouvé', () => {
    assert.equal(find(GMAIL, [tab(1, INBOX, GMAIL)]), 1)
  })

  test('navigation dans le même site, même un autre sous-domaine', () => {
    const settings = 'https://github.com/settings/profile'
    assert.equal(find(PLUME, [tab(1, settings, PLUME)]), 1)
    assert.equal(find(GMAIL, [tab(1, 'https://accounts.google.com/login', GMAIL)]), 1)
  })

  test('parti sur un autre site : il ne compte plus', () => {
    assert.equal(find(GMAIL, [tab(1, 'https://fr.wikipedia.org/', GMAIL)]), null)
  })

  test('page pas encore connue (chargement) : il est retrouvé', () => {
    assert.equal(find(GMAIL, [tab(1, '', GMAIL)]), 1)
  })

  test('il passe avant un onglet qui affiche exactement la page', () => {
    assert.equal(find(GITHUB, [tab(1, PLUME, GITHUB), tab(2, GITHUB)]), 1)
  })

  test('plusieurs (Ctrl+clic) : le dernier affiché', () => {
    const tabs = [
      tab(1, INBOX, GMAIL, 30),
      tab(2, INBOX, GMAIL, Infinity),
      tab(3, INBOX, GMAIL, 20)
    ]
    assert.equal(find(GMAIL, tabs), 2)
  })
})

describe('onglet ouvert autrement', () => {
  test('même page, à l’ancre, au « / », au « www. » et au protocole près', () => {
    for (const url of [
      'https://exemple.fr/blog',
      'https://exemple.fr/blog/',
      'https://www.exemple.fr/blog#haut',
      'http://exemple.fr/blog'
    ]) {
      assert.equal(find('https://exemple.fr/blog', [tab(1, url)]), 1, url)
    }
  })

  test('après un redémarrage sans lien enregistré : la page sous le favori', () => {
    assert.equal(find(GMAIL, [tab(7, INBOX)]), 7)
  })

  test('plusieurs onglets du même site : le dernier affiché', () => {
    const tabs = [tab(1, PLUME, null, 10), tab(2, `${GITHUB}settings`, null, 20)]
    assert.equal(find(GITHUB, tabs), 2)
  })

  test('la page même passe avant une page plus récente sous le favori', () => {
    assert.equal(find(GITHUB, [tab(1, GITHUB, null, 10), tab(2, PLUME, null, 20)]), 1)
  })

  test('un début de mot commun ne suffit pas', () => {
    assert.equal(find('https://exemple.fr/pro', [tab(1, 'https://exemple.fr/projets')]), null)
    assert.equal(find('https://exemple.fr', [tab(1, 'https://exemple.fr.autre.com/')]), null)
    assert.equal(find('https://exemple.fr/?a=1', [tab(1, 'https://exemple.fr/?a=12')]), null)
  })

  test('les paramètres en plus sont acceptés', () => {
    assert.equal(find('https://exemple.fr/v', [tab(1, 'https://exemple.fr/v?id=2')]), 1)
    assert.equal(find('https://exemple.fr/?a=1', [tab(1, 'https://exemple.fr/?a=1&b=2')]), 1)
  })

  test('autre sous-domaine, autre port, onglet vide : non', () => {
    assert.equal(find(GMAIL, [tab(1, 'https://docs.google.com/')]), null)
    assert.equal(find('http://localhost:3000/', [tab(1, 'http://localhost:5173/')]), null)
    assert.equal(find(GMAIL, [tab(1, '')]), null)
    assert.equal(find(GMAIL, []), null)
  })
})

describe('deux favoris du même site', () => {
  test('chacun retrouve son onglet', () => {
    const tabs = [tab(1, GITHUB, GITHUB), tab(2, `${PLUME}/issues`, PLUME)]
    assert.equal(find(GITHUB, tabs, [PLUME]), 1)
    assert.equal(find(PLUME, tabs, [GITHUB]), 2)
  })

  test('l’onglet revient au favori le plus précis', () => {
    const tabs = [tab(1, `${PLUME}/issues`)]
    assert.equal(find(GITHUB, tabs, [PLUME]), null)
    assert.equal(find(PLUME, tabs, [GITHUB]), 1)
  })

  test('deux favoris qui ne diffèrent que par l’ancre', () => {
    const [home, stats] = ['https://app.fr/#/accueil', 'https://app.fr/#/stats']
    const tabs = [tab(1, home)]
    assert.equal(find(home, tabs, [stats]), 1)
    assert.equal(find(stats, tabs, [home]), null)
  })
})
