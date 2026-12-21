// Tests de l'envoi d'un onglet vers un autre espace (tab-transfer.ts,
// PLU-106), lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { isTabSendArg, transferTabs, type TransferGroup } from './tab-transfer.ts'

// Onglet de test : la page (un objet quelconque) représente sa WebContentsView,
// qui doit rester la même d'un espace à l'autre.
interface FakeTab {
  id: number
  pinned: boolean
  openerId: number | null
  page: { url: string }
}

function tab(id: number, pinned = false, openerId: number | null = null): FakeTab {
  return { id, pinned, openerId, page: { url: `https://site${String(id)}.test/` } }
}

function group(
  tabs: FakeTab[],
  activeTabId: number | null = tabs[0]?.id ?? null,
  splits: [number, number][] = []
): TransferGroup<FakeTab> {
  return { tabs, activeTabId, splits: splits.map((tabIds) => ({ tabIds, ratio: 0.5 })) }
}

const OPTIONS = {
  withSplit: false,
  follow: false,
  isPinned: (other: FakeTab) => other.pinned,
  openerId: (other: FakeTab) => other.openerId
}

const ids = (target: TransferGroup<FakeTab>): number[] => target.tabs.map(({ id }) => id)

describe('transferTabs', () => {
  test('l’onglet arrive en tête des onglets non épinglés, avec la même page', () => {
    const sent = tab(2)
    const page = sent.page
    const from = group([tab(1), sent, tab(3)], 1)
    const to = group([tab(10, true), tab(11), tab(12)], 11)
    const moved = transferTabs(from, to, 2, OPTIONS)
    assert.deepEqual(
      moved?.map(({ id }) => id),
      [2]
    )
    assert.deepEqual(ids(from), [1, 3])
    assert.deepEqual(ids(to), [10, 2, 11, 12])
    // Même objet, même page : rien n'est recréé.
    assert.equal(to.tabs[1], sent)
    assert.equal(to.tabs.find(({ id }) => id === 2)?.page, page)
    // Il ne devient pas l'onglet actif de l'espace d'arrivée, ni de départ.
    assert.equal(to.activeTabId, 11)
    assert.equal(from.activeTabId, 1)
  })

  test('un onglet épinglé arrive en dernier des épinglés', () => {
    const from = group([tab(1, true), tab(2)], 2)
    const to = group([tab(10, true), tab(11, true), tab(12)], 12)
    transferTabs(from, to, 1, OPTIONS)
    assert.deepEqual(ids(to), [10, 11, 1, 12])
    assert.equal(to.tabs[2]?.pinned, true)
  })

  test('l’onglet actif envoyé est remplacé comme à la fermeture', () => {
    // L'onglet qui prend sa place…
    const next = group([tab(1), tab(2), tab(3)], 2)
    transferTabs(next, group([]), 2, OPTIONS)
    assert.equal(next.activeTabId, 3)
    // … sinon le précédent…
    const last = group([tab(1), tab(2), tab(3)], 3)
    transferTabs(last, group([]), 3, OPTIONS)
    assert.equal(last.activeTabId, 2)
    // … mais d'abord l'onglet qui l'a ouvert, s'il est encore là.
    const opened = group([tab(1), tab(2), tab(3, false, 1), tab(4)], 3)
    transferTabs(opened, group([]), 3, OPTIONS)
    assert.equal(opened.activeTabId, 1)
  })

  test('le dernier onglet envoyé laisse l’espace de départ vide', () => {
    const from = group([tab(1)], 1)
    const to = group([])
    transferTabs(from, to, 1, OPTIONS)
    assert.deepEqual(ids(from), [])
    assert.equal(from.activeTabId, null)
    // Un espace qui n'avait aucun onglet affichera celui qui arrive.
    assert.equal(to.activeTabId, 1)
  })

  test('en le suivant, il devient l’onglet actif de l’espace d’arrivée', () => {
    const to = group([tab(10), tab(11)], 11)
    transferTabs(group([tab(1), tab(2)], 1), to, 2, { ...OPTIONS, follow: true })
    assert.equal(to.activeTabId, 2)
  })

  test('un onglet d’une vue partagée la quitte, l’autre reste seul', () => {
    const from = group([tab(1), tab(2), tab(3)], 2, [[1, 2]])
    const to = group([tab(10)], 10)
    transferTabs(from, to, 2, OPTIONS)
    assert.deepEqual(from.splits, [])
    assert.deepEqual(to.splits, [])
    assert.deepEqual(ids(from), [1, 3])
    // L'onglet actif envoyé : l'autre onglet de la vue partagée le remplace.
    assert.equal(from.activeTabId, 1)
  })

  test('le cadre entier d’une vue partagée part avec ses deux onglets', () => {
    const from = group([tab(1), tab(2), tab(3), tab(4)], 3, [[3, 2]])
    const to = group([tab(10, true), tab(11)], 11)
    const moved = transferTabs(from, to, 3, { ...OPTIONS, withSplit: true })
    assert.deepEqual(
      moved?.map(({ id }) => id),
      [2, 3]
    )
    assert.deepEqual(ids(from), [1, 4])
    assert.deepEqual(ids(to), [10, 2, 3, 11])
    assert.deepEqual(from.splits, [])
    assert.deepEqual(
      to.splits.map(({ tabIds }) => tabIds),
      [[3, 2]]
    )
    // Aucun des deux ne reste actif dans l'espace de départ.
    assert.equal(from.activeTabId, 4)
  })

  test('onglet inexistant ou même espace : rien ne bouge', () => {
    const from = group([tab(1), tab(2)], 1)
    const to = group([tab(10)], 10)
    assert.equal(transferTabs(from, to, 99, OPTIONS), null)
    assert.equal(transferTabs(from, from, 1, OPTIONS), null)
    assert.deepEqual(ids(from), [1, 2])
    assert.deepEqual(ids(to), [10])
  })
})

describe('isTabSendArg', () => {
  test('accepte un onglet, un espace et les options', () => {
    assert.ok(isTabSendArg({ id: 3, spaceId: 2 }))
    assert.ok(isTabSendArg({ id: 3, spaceId: 2, go: true, split: false }))
    // Sans onglet : celui de la palette, sinon l'onglet actif.
    assert.ok(isTabSendArg({ spaceId: 2 }))
  })

  test('refuse ce qui n’est pas un onglet ni un espace valide', () => {
    assert.ok(!isTabSendArg(undefined))
    assert.ok(!isTabSendArg(null))
    assert.ok(!isTabSendArg(3))
    assert.ok(!isTabSendArg({ id: 3 }))
    assert.ok(!isTabSendArg({ id: 0, spaceId: 2 }))
    assert.ok(!isTabSendArg({ id: 3, spaceId: -1 }))
    assert.ok(!isTabSendArg({ id: 3, spaceId: 1.5 }))
    assert.ok(!isTabSendArg({ id: '3', spaceId: 2 }))
    assert.ok(!isTabSendArg({ id: 3, spaceId: 2, go: 'oui' }))
    assert.ok(!isTabSendArg({ id: 3, spaceId: 2, split: 1 }))
  })
})
