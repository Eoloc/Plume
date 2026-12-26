// Tests des fichiers de Tâches, lancés par npm test (PLU-135).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  applyChange,
  EMPTY_FILE,
  keepIds,
  keyOf,
  newTaskRaw,
  phraseOf,
  readTaskFile,
  tasksOf,
  writeTaskFile,
  type FileChange,
  type TaskChange,
  type TaskFile
} from './task-file.ts'

const LISBON = `---
cree: 2026-12-25T09:42:00+01:00
tags: [voyage]
---
Quatre jours fin janvier.

- [ ] Réserver le train @2026-12-26
- [x] Acheter les billets ^k3f9
  * [X] Et le bus   @2026-12-24
| un | tableau |
- une liste
- [ ]
\`\`\`
- [ ] pas une tâche
\`\`\`
- [ ] Rendez-vous à 9h @30
`

const idAt = (file: TaskFile, index: number): string => tasksOf(file)[index]?.id ?? ''

function change(file: TaskFile, ...changes: FileChange[]): TaskFile {
  return changes.reduce((current, next) => applyChange(current, next) ?? current, file)
}

function editOf(file: TaskFile, index: number, change: TaskChange): FileChange {
  const id = idAt(file, index)
  return { kind: 'edit', id, key: keyOf(file, id) ?? { raw: '', rank: 0 }, change }
}

describe('lire', () => {
  test('les tâches, leur jour, leur marque', () => {
    const tasks = tasksOf(readTaskFile(LISBON)).map(({ text, isDone, day, mark }) => [
      text,
      isDone,
      day,
      mark
    ])
    assert.deepEqual(tasks, [
      ['Réserver le train', false, '2026-12-26', null],
      ['Acheter les billets', true, null, 'k3f9'],
      ['Et le bus', true, '2026-12-24', null],
      ['Rendez-vous à 9h @30', false, null, null]
    ])
    assert.equal(phraseOf(readTaskFile(LISBON)), 'Quatre jours fin janvier.')
  })

  test('une date qui n’existe pas reste dans le texte', () => {
    const [task] = tasksOf(readTaskFile('- [ ] Payer @2026-02-30\n'))
    assert.deepEqual([task?.text, task?.day], ['Payer @2026-02-30', null])
  })

  test('la semaine d’un objectif', () => {
    const [goal] = tasksOf(readTaskFile('- [ ] Boucler Lisbonne @2026-S52 ^k3f9'))
    assert.deepEqual(
      [goal?.text, goal?.week, goal?.mark],
      ['Boucler Lisbonne', '2026-12-21', 'k3f9']
    )
  })

  test('la phrase suit un titre, mais n’est ni une liste ni une citation', () => {
    assert.equal(phraseOf(readTaskFile('# Lisbonne\n\nQuatre jours.\n')), 'Quatre jours.')
    assert.equal(phraseOf(readTaskFile('> Quatre jours.\n')), '')
    assert.equal(phraseOf(readTaskFile('- [ ] Une tâche\nUn texte après.\n')), '')
  })
})

describe('écrire', () => {
  test('un fichier lu puis écrit ne change pas, quelle que soit sa forme', () => {
    for (const text of [
      LISBON,
      LISBON.replaceAll('\n', '\r\n'),
      LISBON.trimEnd(),
      `${String.fromCharCode(0xfeff)}- [ ] a`,
      '\n\n',
      ''
    ]) {
      assert.equal(writeTaskFile(readTaskFile(text)), text)
    }
  })

  test('cocher ne touche qu’à cette ligne', () => {
    const file = readTaskFile(LISBON)
    assert.equal(
      writeTaskFile(change(file, editOf(file, 0, { isDone: true }))),
      LISBON.replace('- [ ] Réserver', '- [x] Réserver')
    )
    // Le retrait, la puce et la case déjà écrite sont gardés.
    assert.equal(
      writeTaskFile(change(file, editOf(file, 2, { day: null }))),
      LISBON.replace('  * [X] Et le bus   @2026-12-24', '  * [X] Et le bus')
    )
  })

  test('une tâche s’ajoute à la suite des autres, avec les fins de ligne du fichier', () => {
    const raw = newTaskRaw({ text: 'Louer\n un vélo ', day: '2026-12-28' })
    const add: FileChange = { kind: 'add', id: 'n', raw, index: null }
    const written = (text: string): string => writeTaskFile(change(readTaskFile(text), add))
    assert.equal(written(''), '- [ ] Louer un vélo @2026-12-28\n')
    assert.equal(written('- [ ] a'), '- [ ] a\n- [ ] Louer un vélo @2026-12-28\n')
    assert.equal(
      written('- [ ] a\r\n\r\nfin'),
      '- [ ] a\r\n- [ ] Louer un vélo @2026-12-28\r\n\r\nfin'
    )
    assert.equal(written('Une phrase.\n'), 'Une phrase.\n\n- [ ] Louer un vélo @2026-12-28\n')
  })

  test('retirer puis remettre à sa place rend le même fichier', () => {
    const file = readTaskFile(LISBON)
    const id = idAt(file, 1)
    const index = file.lines.findIndex(({ task }) => task?.id === id)
    const key = keyOf(file, id)
    assert.ok(key)
    const without = change(file, { kind: 'remove', id, key })
    assert.equal(writeTaskFile(without), LISBON.replace('- [x] Acheter les billets ^k3f9\n', ''))
    assert.equal(writeTaskFile(change(without, { kind: 'add', id, raw: key.raw, index })), LISBON)
  })

  test('la phrase se change, s’ajoute et s’enlève', () => {
    const set = (text: string, value: string): string =>
      writeTaskFile(change(readTaskFile(text), { kind: 'phrase', value }))
    assert.equal(set('- [ ] a\n', 'Bientôt.'), 'Bientôt.\n\n- [ ] a\n')
    assert.equal(set('Bientôt.\n\n- [ ] a\n', 'Demain.'), 'Demain.\n\n- [ ] a\n')
    assert.equal(set('Bientôt.\n\n- [ ] a\n', ' '), '- [ ] a\n')
    assert.equal(set('', '- # Une phrase'), 'Une phrase\n')
  })

  test('l’en-tête garde ce qu’un autre outil y a mis', () => {
    const file = readTaskFile(LISBON)
    const finished = change(file, { kind: 'header', values: { termine: '2026-12-26' } })
    assert.match(writeTaskFile(finished), /tags: \[voyage\]\ntermine: 2026-12-26\n---\nQuatre/)
    const again = change(finished, { kind: 'header', values: { termine: null } })
    assert.equal(writeTaskFile(again), LISBON)
  })
})

describe('deux tâches au texte identique', () => {
  const TWINS = '- [ ] Arroser\n- [ ] Arroser\n- [ ] Arroser @2026-12-26\n'

  test('seule celle qu’on coche change', () => {
    const file = readTaskFile(TWINS)
    assert.equal(
      writeTaskFile(change(file, editOf(file, 1, { isDone: true }))),
      '- [ ] Arroser\n- [x] Arroser\n- [ ] Arroser @2026-12-26\n'
    )
  })

  test('même sur le fichier relu, où une ligne est arrivée avant', () => {
    const file = readTaskFile(TWINS)
    const check = editOf(file, 1, { isDone: true })
    assert.equal(
      writeTaskFile(change(readTaskFile(`- [ ] Avant\n${TWINS}`), check)),
      '- [ ] Avant\n- [ ] Arroser\n- [x] Arroser\n- [ ] Arroser @2026-12-26\n'
    )
  })

  test('une ligne introuvable, à deux candidates : aucune n’est cochée', () => {
    const file = readTaskFile('- [ ] Arroser @2026-12-20\n')
    const check = editOf(file, 0, { isDone: true })
    assert.equal(applyChange(readTaskFile(TWINS), check), null)
  })

  test('elles gardent chacune leur identifiant', () => {
    const file = readTaskFile(TWINS)
    const fresh = keepIds(file, readTaskFile(`- [ ] Neuve\n${TWINS.replace('26\n', '27\n')}`))
    assert.deepEqual(
      tasksOf(fresh)
        .slice(1)
        .map(({ id }) => id),
      tasksOf(file).map(({ id }) => id)
    )
  })
})

describe('le même fichier modifié ailleurs', () => {
  const file = readTaskFile('- [ ] Réserver le train\n')
  const rename = editOf(file, 0, {
    text: { value: 'Réserver le bus', base: 'Réserver le train' }
  })

  test('la case cochée et le jour changé se rejoignent', () => {
    const fresh = readTaskFile('- [ ] Réserver le train @2026-12-26\n')
    assert.equal(
      writeTaskFile(change(fresh, editOf(file, 0, { isDone: true }))),
      '- [x] Réserver le train @2026-12-26\n'
    )
  })

  test('deux textes différents sont gardés tous les deux', () => {
    const fresh = keepIds(file, readTaskFile('- [ ] Réserver l’avion\n'))
    assert.equal(
      writeTaskFile(change(fresh, rename)),
      '- [ ] Réserver l’avion\n- [ ] Réserver le bus\n'
    )
  })

  test('une tâche supprimée ailleurs revient si on était en train de l’écrire', () => {
    assert.equal(writeTaskFile(change(EMPTY_FILE, rename)), '- [ ] Réserver le bus\n')
    assert.equal(applyChange(EMPTY_FILE, editOf(file, 0, { isDone: true })), null)
  })
})
