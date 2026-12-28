// Tests de la lecture et de l'écriture de session.json (session-format.ts),
// lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  parseSession,
  pinnedWindow,
  serializeSession,
  type SavedSession,
  type SavedTab,
  type SavedWindow
} from './session-format.ts'

// Deux espaces du profil 1, un du profil 2.
const known = [
  { id: 1, profileId: 1 },
  { id: 2, profileId: 1 },
  { id: 3, profileId: 2 }
]

const NOW = 1_700_000_000_000

function tab(url: string, isPinned = false): SavedTab {
  return {
    history: { entries: [{ url, title: `Titre de ${url}` }], index: 0 },
    favicon: null,
    pinnedUrl: isPinned ? url : null,
    bookmarkUrl: null,
    lastActiveAt: 1000,
    asleepAt: null,
    lastSeenAt: NOW,
    volume: 0.6,
    sideNote: null
  }
}

function savedWindow(spaceId: number, tabs: SavedTab[], x: number): SavedWindow {
  return {
    spaces: [{ spaceId, tabs, activeIndex: tabs.length - 1, splits: [] }],
    activeSpaceId: spaceId,
    activeSpaceByProfile: [{ profileId: 1, spaceId: 2 }],
    shownApp: null,
    placement: {
      bounds: { x, y: 40, width: 1200, height: 800 },
      isMaximized: false,
      display: { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1032 } }
    }
  }
}

function read(session: SavedSession): SavedSession | null {
  return parseSession(JSON.parse(serializeSession(session)), known)
}

function urls(window: SavedWindow | null | undefined): string[][] {
  return (window?.spaces ?? []).map(({ tabs }) =>
    tabs.map(({ history }) => history?.entries[history.index]?.url ?? '')
  )
}

// Onglet tel qu'il est dans le fichier, dans sa forme la plus ancienne.
const oldTab = (url: string): object => ({
  history: { entries: [{ url, title: '' }], index: 0 },
  favicon: null
})

describe('Session à plusieurs fenêtres (version 3)', () => {
  test('deux fenêtres reviennent telles quelles, dans le même ordre', () => {
    const session: SavedSession = {
      windows: [
        savedWindow(1, [tab('https://a.fr/', true), tab('https://b.fr/')], 100),
        savedWindow(3, [tab('https://c.fr/')], -1500)
      ],
      usageClock: 5000
    }
    assert.deepEqual(read(session), session)
  })

  test('une vue partagée garde ses deux onglets et sa largeur', () => {
    const window = savedWindow(1, [tab('https://a.fr/'), tab('https://b.fr/')], 0)
    window.spaces[0]?.splits.push({ tabs: [0, 1], ratio: 0.4 })
    const [first] = read({ windows: [window], usageClock: 1 })?.windows ?? []
    assert.deepEqual(first?.spaces[0]?.splits, [{ tabs: [0, 1], ratio: 0.4 }])
  })

  test('une place invalide est oubliée, les onglets restent', () => {
    const data = JSON.parse(
      serializeSession({ windows: [savedWindow(1, [tab('https://a.fr/')], 0)], usageClock: 0 })
    ) as { windows: { placement: unknown }[] }
    for (const window of data.windows) window.placement = { version: 1, bounds: 'ici' }
    const session = parseSession(data, known)
    assert.equal(session?.windows[0]?.placement, null)
    assert.deepEqual(urls(session.windows[0]), [['https://a.fr/']])
  })

  test('une fenêtre invalide ou sans onglet est ignorée, les autres reviennent', () => {
    const good = savedWindow(1, [tab('https://a.fr/')], 0)
    const data = JSON.parse(
      serializeSession({ windows: [savedWindow(2, [], 0), good], usageClock: 0 })
    ) as { windows: unknown[] }
    data.windows.unshift(null, 'fenêtre', { spaces: 3 })
    const session = parseSession(data, known)
    assert.equal(session?.windows.length, 1)
    assert.deepEqual(urls(session.windows[0]), [['https://a.fr/']])
  })

  test('si aucune fenêtre n’a d’onglet, une seule revient, vide, à sa place', () => {
    const session = read({
      windows: [savedWindow(2, [], 70), savedWindow(1, [], 0)],
      usageClock: 9
    })
    assert.equal(session?.windows.length, 1)
    assert.deepEqual(session.windows[0]?.spaces, [])
    assert.equal(session.windows[0].activeSpaceId, 2)
    assert.equal(session.windows[0].placement?.bounds.x, 70)
  })

  test('un espace supprimé depuis disparaît de chaque fenêtre', () => {
    const session: SavedSession = {
      windows: [
        savedWindow(3, [tab('https://a.fr/')], 0),
        savedWindow(1, [tab('https://b.fr/')], 0)
      ],
      usageClock: 0
    }
    const data: unknown = JSON.parse(serializeSession(session))
    const parsed = parseSession(data, known.slice(0, 2))
    assert.deepEqual(parsed?.windows.map(urls), [[['https://b.fr/']]])
  })

  test('une adresse qui n’est pas une page web n’est pas rouverte', () => {
    const window = savedWindow(1, [tab('file:///C:/secret.txt'), tab('https://a.fr/')], 0)
    assert.deepEqual(urls(read({ windows: [window], usageClock: 0 })?.windows[0]), [
      ['https://a.fr/']
    ])
  })
})

describe('Sessions d’avant', () => {
  test('version 2 : une seule fenêtre, dont la place est lue ailleurs', () => {
    const session = parseSession(
      {
        version: 2,
        spaces: [
          { spaceId: 1, tabs: [oldTab('https://a.fr/')], activeIndex: 0 },
          { spaceId: 2, tabs: [oldTab('https://b.fr/')], activeIndex: 0, splits: [] }
        ],
        activeSpaceId: 2,
        activeSpaceByProfile: [{ profileId: 1, spaceId: 2 }],
        isMailShown: true,
        usageClock: 42
      },
      known
    )
    assert.equal(session?.windows.length, 1)
    const [window] = session.windows
    assert.deepEqual(urls(window), [['https://a.fr/'], ['https://b.fr/']])
    assert.equal(window?.activeSpaceId, 2)
    assert.equal(window.shownApp, 'mail')
    assert.equal(window.placement, null)
    assert.equal(window.spaces[0]?.tabs[0]?.volume, 1)
    assert.equal(session.usageClock, 42)
  })

  test('version 1 : les onglets reviennent dans le premier espace', () => {
    const session = parseSession(
      { version: 1, tabs: [oldTab('https://a.fr/'), oldTab('https://b.fr/')], activeIndex: 1 },
      known
    )
    const [window] = session?.windows ?? []
    assert.equal(window?.spaces[0]?.spaceId, 1)
    assert.equal(window.spaces[0].activeIndex, 1)
    assert.deepEqual(urls(window), [['https://a.fr/', 'https://b.fr/']])
  })

  test('un fichier illisible ou d’une version inconnue est ignoré', () => {
    for (const data of [null, [], 'x', {}, { version: 4, windows: [] }, { version: 2 }]) {
      assert.equal(parseSession(data, known), null)
    }
    assert.equal(parseSession({ version: 3, windows: [] }, known), null)
  })
})

describe('Sans « Restaurer la session »', () => {
  test('les épinglés de toutes les fenêtres reviennent dans la dernière utilisée', () => {
    const session: SavedSession = {
      windows: [
        savedWindow(1, [tab('https://a.fr/', true), tab('https://b.fr/')], 10),
        {
          ...savedWindow(1, [tab('https://c.fr/', true), tab('https://d.fr/')], 900),
          shownApp: 'mail'
        },
        savedWindow(3, [tab('https://e.fr/', true)], 0)
      ],
      usageClock: 0
    }
    const window = pinnedWindow(session)
    assert.deepEqual(urls(window), [['https://a.fr/', 'https://c.fr/'], ['https://e.fr/']])
    assert.equal(window?.placement?.bounds.x, 10)
    assert.equal(window.shownApp, null)
  })

  test('un épinglé revient sur sa page d’origine', () => {
    const pinned = tab('https://a.fr/', true)
    pinned.history = {
      entries: [
        { url: 'https://a.fr/', title: 'Accueil' },
        { url: 'https://a.fr/loin', title: 'Loin' }
      ],
      index: 1
    }
    const window = pinnedWindow({ windows: [savedWindow(1, [pinned], 0)], usageClock: 0 })
    assert.deepEqual(window?.spaces[0]?.tabs[0]?.history, {
      entries: [{ url: 'https://a.fr/', title: 'Accueil' }],
      index: 0
    })
  })
})
