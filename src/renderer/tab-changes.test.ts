// Tests de tab-changes.ts (ce qui a changé dans les onglets entre deux états
// du main, pour choisir l'animation de la barre), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { tabChanges, type TabsSnapshot } from './tab-changes.ts'

// État d'un espace : ses onglets ouverts, fermés (du plus récent au plus
// ancien) et archivés.
function state(ids: number[], closed: number[] = [], archived: number[] = []): TabsSnapshot {
  return {
    tabs: ids.map((id) => ({ id })),
    closedTabs: closed.map((id) => ({ id })),
    archivedTabIds: archived
  }
}

describe('tabChanges', () => {
  test('un nouvel onglet est ouvert, pas rouvert', () => {
    const changes = tabChanges(state([1, 2]), state([1, 2, 3]))
    assert.deepEqual(changes.opened, [3])
    assert.equal(changes.isReopen, false)
    assert.deepEqual(changes.removed, [])
  })

  test('un onglet fermé rejoint les onglets fermés', () => {
    const changes = tabChanges(state([1, 2, 3]), state([1, 3], [2]))
    assert.deepEqual(changes.removed, [2])
    assert.equal(changes.archived.size, 0)
  })

  test('Ctrl+Maj+T : l’onglet qui revient est rouvert', () => {
    const changes = tabChanges(state([1, 3], [2, 5]), state([1, 4, 3], [5]))
    assert.deepEqual(changes.opened, [4])
    assert.equal(changes.isReopen, true)
  })

  test('un onglet fermé qui fait tomber le plus ancien ne compte pas comme rouvert', () => {
    // La liste des onglets fermés est pleine : fermer 3 fait tomber 9, et un
    // lien ouvre 4 au même moment.
    const changes = tabChanges(state([1, 3], [8, 9]), state([1, 4], [3, 8]))
    assert.equal(changes.isReopen, false)
  })

  test('« Nettoyer les onglets » : les onglets disparus sont archivés', () => {
    const changes = tabChanges(state([1, 2, 3, 4]), state([1], [], [7, 2, 3, 4]))
    assert.deepEqual(changes.removed, [2, 3, 4])
    assert.deepEqual([...changes.archived], [2, 3, 4])
  })

  test('un onglet archivé plus tôt ne rend pas archivé celui qu’on ferme', () => {
    const changes = tabChanges(state([1, 2], [], [7]), state([1], [2], [7]))
    assert.deepEqual(changes.removed, [2])
    assert.equal(changes.archived.size, 0)
  })
})
