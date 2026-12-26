// Tests des phrases comprises par Tâches, lancés par npm test (PLU-135).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { readPhrase, type TaskPhrase } from './tasks-phrase.ts'

// Un jeudi, puis un samedi.
const THURSDAY = '2026-12-24'
const SATURDAY = '2026-12-26'
const PROJECTS = [
  { id: 'plume', name: 'Plume', isFinished: false },
  { id: 'lisbonne', name: 'Lisbonne', isFinished: false },
  { id: 'vieux', name: 'Vieux Lisbonne', isFinished: false },
  { id: 'voyage', name: 'Mon voyage', isFinished: false },
  { id: 'ete', name: 'Été 2027', isFinished: false },
  { id: 'fini', name: 'Déménagement', isFinished: true }
]

const read = (line: string, today = THURSDAY): TaskPhrase => readPhrase(line, today, PROJECTS)

describe('le jour', () => {
  const cases: [line: string, text: string, day: string][] = [
    ['Réserver le train samedi', 'Réserver le train', '2026-12-26'],
    ['réserver le train Samedi', 'Réserver le train', '2026-12-26'],
    ['Appeler Paul demain', 'Appeler Paul', '2026-12-25'],
    ['Appeler Paul aujourd’hui', 'Appeler Paul', '2026-12-24'],
    ["aujourd'hui appeler Paul", 'Appeler Paul', '2026-12-24'],
    ['demain, appeler Paul', 'Appeler Paul', '2026-12-25'],
    ['Finir le rapport pour lundi.', 'Finir le rapport', '2026-12-28'],
    ['Préparer la réunion de lundi vendredi', 'Préparer la réunion de lundi', '2026-12-25'],
    ['Appeler Paul samedi soir', 'Appeler Paul le soir', '2026-12-26'],
    ['Lire « Vendredi » dimanche', 'Lire « Vendredi »', '2026-12-27']
  ]
  for (const [line, text, day] of cases) {
    test(line, () => {
      assert.deepEqual(read(line), { text, day })
    })
  }

  test('« lundi » dit un jeudi est lundi qui vient', () => {
    assert.equal(read('Courses lundi').day, '2026-12-28')
  })

  test('« samedi » dit un samedi est aujourd’hui, « samedi prochain » dans une semaine', () => {
    assert.equal(read('Courses samedi', SATURDAY).day, SATURDAY)
    assert.equal(read('Courses samedi prochain', SATURDAY).day, '2027-01-02')
    assert.equal(read('Courses vendredi', SATURDAY).day, '2027-01-01')
  })

  test('un jour qui fait partie de la phrase y reste', () => {
    for (const line of [
      'Préparer la réunion de lundi',
      'Appeler après-demain',
      'Concert samedi 3 janvier',
      'Garder les enfants lundi et mardi',
      'Arroser chaque dimanche',
      'Demainement',
      'Vendredi ou la vie sauvage'
    ]) {
      assert.deepEqual(read(line), { text: line })
    }
  })

  test('un jour seul est le nom de la tâche', () => {
    assert.deepEqual(read('samedi'), { text: 'Samedi' })
  })
})

describe('le projet', () => {
  test('avec un jour, dans les deux ordres', () => {
    const wanted = { text: 'Réserver le train', day: '2026-12-26', projectId: 'lisbonne' }
    assert.deepEqual(read('Réserver le train samedi #Lisbonne'), wanted)
    assert.deepEqual(read('Réserver le train #lisbonne samedi'), wanted)
  })

  test('le début du nom suffit, sans accent ni majuscule', () => {
    assert.equal(read('Bagages #lis').projectId, 'lisbonne')
    assert.equal(read('Bagages #voy').projectId, 'voyage')
    assert.equal(read('Bagages #ete').projectId, 'ete')
  })

  test('un nom de plusieurs mots, en entier', () => {
    assert.deepEqual(read('Bagages #mon voyage demain'), {
      text: 'Bagages',
      day: '2026-12-25',
      projectId: 'voyage'
    })
    assert.equal(read('Bagages #vieux lisbonne').projectId, 'vieux')
  })

  test('un projet inconnu, terminé, ou un simple # restent dans le texte', () => {
    for (const line of [
      'Bagages #rome',
      'Cartons #déménagement',
      'Corriger le bug #12',
      'Le # 3'
    ]) {
      assert.deepEqual(read(line), { text: line })
    }
    assert.deepEqual(read('Bagages samedi #rome'), { text: 'Bagages #rome', day: '2026-12-26' })
  })
})

test('sans rien de reconnu, le texte est gardé, sans espaces en trop', () => {
  assert.deepEqual(read('  trouver un   carnet '), { text: 'Trouver un carnet' })
  assert.deepEqual(read('   '), { text: '' })
})
