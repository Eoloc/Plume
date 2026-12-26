// Tests du dossier des tâches sur de vrais fichiers, dans un dossier
// temporaire, lancés par npm test (PLU-135).

import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { leftToday, type Task, type TasksResult } from '../../shared/tasks.ts'
import { TaskStore } from './store.ts'

let base = ''
let root = ''
let stores: TaskStore[] = []
// L'heure de l'ordinateur, qu'un test peut avancer : un vendredi.
let now = 0
let stamp = 0

const path = (name: string): string => join(root, 'Tâches', name)
const textOf = (name: string): string => readFileSync(path(name), 'utf8')
const bodyOf = (name: string): string => textOf(name).replace(/^---\n[^]*?\n---\n/, '')

// Comme un autre programme : chaque écriture a sa date.
function writeOutside(name: string, text: string): void {
  mkdirSync(join(root, 'Tâches'), { recursive: true })
  writeFileSync(path(name), text)
  stamp += 10
  utimesSync(path(name), new Date(2026, 0, 1), new Date(2026, 0, 1, 0, 0, stamp))
}

function idOf(result: TasksResult): string {
  assert.ok(result.ok, 'action refusée')
  return result.id
}

function undoIdOf(result: TasksResult): number {
  assert.ok(result.ok && result.undoId !== null)
  return result.undoId
}

async function open(): Promise<TaskStore> {
  const store = new TaskStore({
    root,
    rescuePath: join(base, 'secours.json'),
    trash: (file) => {
      renameSync(file, join(base, 'corbeille', String(Math.random())))
      return Promise.resolve()
    },
    onChange: () => undefined,
    now: () => now
  })
  stores.push(store)
  await store.refresh()
  return store
}

function taskOf(store: TaskStore, text: string): Task {
  const task = store.getState().tasks.find((item) => item.text === text)
  assert.ok(task, `« ${text} » introuvable`)
  return task
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'plume-taches-'))
  root = join(base, 'choisi')
  mkdirSync(root)
  mkdirSync(join(base, 'corbeille'))
  stores = []
  stamp = 0
  now = new Date(2026, 11, 25, 10, 0).getTime()
})

afterEach(() => {
  for (const store of stores) store.dispose()
  rmSync(base, { recursive: true, force: true, maxRetries: 5 })
})

describe('écrire', () => {
  test('une tâche va dans le fichier de son projet, relue au lancement suivant', async () => {
    const store = await open()
    const projectId = idOf(store.createProject('Lisbonne'))
    store.add({ text: 'Réserver le train', day: '2026-12-26', projectId })
    store.add({ text: 'Trouver un carnet', day: null, projectId: '' })
    assert.equal(bodyOf('Lisbonne.md'), '- [ ] Réserver le train @2026-12-26\n')
    assert.equal(textOf('Sans projet.md'), '- [ ] Trouver un carnet\n')

    const again = (await open()).getState()
    assert.deepEqual(
      again.projects.map(({ name, color, isFinished }) => [name, color, isFinished]),
      [['Lisbonne', 0, false]]
    )
    assert.deepEqual(
      again.tasks.map(({ text, day }) => [text, day]),
      [
        ['Réserver le train', '2026-12-26'],
        ['Trouver un carnet', null]
      ]
    )
  })

  test('sans tâche ni projet, aucun fichier n’est créé', async () => {
    const store = await open()
    assert.equal(store.add({ text: '  ', day: null, projectId: '' }).ok, false)
    assert.equal(existsSync(join(root, 'Tâches')), false)
  })

  test('modifier, puis annuler', async () => {
    writeOutside('Sans projet.md', '- [ ] Payer @2026-12-25\n')
    const store = await open()
    const { id } = taskOf(store, 'Payer')
    const later = store.edit(id, { day: '2026-12-26' })
    assert.equal(textOf('Sans projet.md'), '- [ ] Payer @2026-12-26\n')
    assert.ok(store.undo(undoIdOf(later)))
    assert.equal(textOf('Sans projet.md'), '- [ ] Payer @2026-12-25\n')
    assert.equal(store.undo(undoIdOf(later)), false)
  })

  test('supprimer, puis annuler, remet la ligne à sa place', async () => {
    const text = '- [ ] a\n- [ ] b\n- [ ] c\n'
    writeOutside('Sans projet.md', text)
    const store = await open()
    const removed = store.remove(taskOf(store, 'b').id)
    assert.equal(textOf('Sans projet.md'), '- [ ] a\n- [ ] c\n')
    assert.ok(store.undo(undoIdOf(removed)))
    assert.equal(textOf('Sans projet.md'), text)
  })

  test('changer de projet, puis annuler', async () => {
    writeOutside('Sans projet.md', '- [ ] a @2026-12-26\n')
    const store = await open()
    const projectId = idOf(store.createProject('Plume'))
    const { id } = taskOf(store, 'a')
    const moved = store.edit(id, { projectId })
    assert.equal(taskOf(store, 'a').projectId, projectId)
    assert.equal(bodyOf('Plume.md'), '- [ ] a @2026-12-26\n')
    assert.equal(textOf('Sans projet.md'), '')
    assert.ok(store.undo(undoIdOf(moved)))
    assert.equal(textOf('Sans projet.md'), '- [ ] a @2026-12-26\n')
  })

  test('deux tâches identiques : seule la bonne est cochée', async () => {
    writeOutside('Sans projet.md', '- [ ] Arroser\n- [ ] Arroser\n')
    const store = await open()
    const second = store.getState().tasks[1]
    store.edit(second?.id ?? '', { isDone: true })
    assert.equal(textOf('Sans projet.md'), '- [ ] Arroser\n- [x] Arroser\n')
  })
})

describe('le jour change', () => {
  test('une tâche pas faite suit sans que le fichier change', async () => {
    writeOutside('Sans projet.md', '- [ ] a @2026-12-25\n- [x] b @2026-12-25\n')
    const store = await open()
    assert.equal(leftToday(store.getState()), 1)
    now = new Date(2026, 11, 26, 0, 1).getTime()
    assert.equal(store.getState().today, '2026-12-26')
    assert.equal(leftToday(store.getState()), 1)
    assert.equal(textOf('Sans projet.md'), '- [ ] a @2026-12-25\n- [x] b @2026-12-25\n')
  })

  test('cochée en retard, elle est faite aujourd’hui ; décochée, elle reprend son jour', async () => {
    writeOutside('Sans projet.md', '- [ ] a @2026-12-23\n')
    const store = await open()
    const { id } = taskOf(store, 'a')
    store.edit(id, { isDone: true })
    assert.equal(textOf('Sans projet.md'), '- [x] a @2026-12-25\n')
    store.edit(id, { isDone: false })
    assert.equal(textOf('Sans projet.md'), '- [ ] a @2026-12-23\n')
  })
})

describe('les projets', () => {
  test('renommer garde les tâches et l’identifiant', async () => {
    const store = await open()
    const id = idOf(store.createProject('Lisbone'))
    store.add({ text: 'a', day: null, projectId: id })
    assert.equal(idOf(store.renameProject(id, 'Lisbonne ?')), id)
    assert.deepEqual(readdirSync(join(root, 'Tâches')), ['Lisbonne.md'])
    assert.equal(store.getState().projects[0]?.name, 'Lisbonne ?')
    assert.equal(taskOf(store, 'a').projectId, id)
    assert.equal((await open()).getState().projects[0]?.name, 'Lisbonne ?')
  })

  test('un nom vide, déjà pris ou réservé est refusé', async () => {
    const store = await open()
    const id = idOf(store.createProject('Plume'))
    for (const [name, reason] of [
      [' ', 'name'],
      ['plume', 'exists'],
      ['Objectifs', 'exists'],
      ['sans projet', 'exists']
    ] as const) {
      assert.deepEqual(store.createProject(name), { ok: false, reason })
    }
    assert.ok(store.renameProject(id, 'PLUME').ok)
    assert.equal(store.getState().projects[0]?.name, 'PLUME')
  })

  test('la phrase, la fin et le retour d’un projet', async () => {
    const store = await open()
    const id = idOf(store.createProject('Lisbonne'))
    store.add({ text: 'a', day: null, projectId: id })
    store.setPhrase(id, 'Quatre jours fin janvier.')
    assert.equal(bodyOf('Lisbonne.md'), 'Quatre jours fin janvier.\n\n- [ ] a\n')
    const finished = store.finishProject(id, true)
    assert.match(textOf('Lisbonne.md'), /^termine: 2026-12-25$/m)
    assert.equal(store.getState().projects[0]?.isFinished, true)
    store.undo(undoIdOf(finished))
    assert.equal(store.getState().projects[0]?.isFinished, false)
    assert.equal(store.getState().projects[0]?.phrase, 'Quatre jours fin janvier.')
  })

  test('supprimé, son fichier part à la corbeille ; annulé, il revient entier', async () => {
    const store = await open()
    const id = idOf(store.createProject('Lisbonne'))
    store.add({ text: 'a', day: null, projectId: id })
    const text = textOf('Lisbonne.md')
    const removed = await store.removeProject(id)
    assert.equal(existsSync(path('Lisbonne.md')), false)
    assert.deepEqual(store.getState().tasks, [])
    assert.ok(store.undo(undoIdOf(removed)))
    assert.equal(textOf('Lisbonne.md'), text)
  })

  test('chacun prend une autre teinte', async () => {
    const store = await open()
    for (const name of ['a', 'b', 'c', 'd', 'e']) store.createProject(name)
    assert.deepEqual(
      store.getState().projects.map(({ color }) => color),
      [0, 1, 2, 3, 0]
    )
  })
})

describe('les objectifs', () => {
  test('du jour et de la semaine, dans Objectifs.md', async () => {
    const store = await open()
    store.addGoal({ text: 'Fermer à 17 h', scope: 'day', day: '2026-12-25' })
    const goalId = idOf(store.addGoal({ text: 'Lisbonne', scope: 'week', day: '2026-12-21' }))
    store.add({ text: 'a', day: null, projectId: '' })
    store.edit(taskOf(store, 'a').id, { goalId })
    const mark = /\^(\w+)$/m.exec(textOf('Objectifs.md'))?.[1] ?? ''
    assert.equal(
      textOf('Objectifs.md'),
      `- [ ] Fermer à 17 h @2026-12-25\n- [ ] Lisbonne @2026-S52 ^${mark}\n`
    )
    assert.equal(textOf('Sans projet.md'), `- [ ] a ^${mark}\n`)
    const again = (await open()).getState()
    assert.equal(again.tasks[0]?.goalId, again.goals[1]?.id)
  })

  test('un objectif écrit à la main reçoit sa marque quand on y range une tâche', async () => {
    writeOutside('Objectifs.md', '- [ ] Lisbonne @2026-S52\n')
    writeOutside('Sans projet.md', '- [ ] a\n')
    const store = await open()
    const goalId = store.getState().goals[0]?.id ?? ''
    assert.ok(store.edit(taskOf(store, 'a').id, { goalId }).ok)
    assert.equal(taskOf(store, 'a').goalId, goalId)
    assert.ok(store.edit(taskOf(store, 'a').id, { goalId: null }).ok)
    assert.equal(textOf('Sans projet.md'), '- [ ] a\n')
  })
})

describe('modifié ailleurs', () => {
  test('la vue suit, et les tâches gardent leur identifiant', async () => {
    writeOutside('Sans projet.md', '- [ ] a\n- [ ] b\n')
    const store = await open()
    const { id } = taskOf(store, 'b')
    writeOutside('Sans projet.md', '- [ ] neuve\n- [ ] a\n- [x] b @2026-12-26\n')
    await store.refresh()
    assert.deepEqual(
      store.getState().tasks.map(({ text }) => text),
      ['neuve', 'a', 'b']
    )
    assert.equal(taskOf(store, 'b').id, id)
  })

  test('cocher juste après garde les deux changements', async () => {
    writeOutside('Sans projet.md', '- [ ] a\n- [ ] b\n')
    const store = await open()
    const { id } = taskOf(store, 'b')
    writeOutside('Sans projet.md', '- [ ] neuve\n- [ ] a\n- [ ] b @2026-12-26\nune remarque\n')
    store.edit(id, { isDone: true })
    assert.equal(
      textOf('Sans projet.md'),
      '- [ ] neuve\n- [ ] a\n- [x] b @2026-12-26\nune remarque\n'
    )
  })

  test('récrite des deux côtés, les deux textes sont gardés', async () => {
    writeOutside('Sans projet.md', '- [ ] a\n')
    const store = await open()
    const { id } = taskOf(store, 'a')
    writeOutside('Sans projet.md', '- [ ] a ailleurs\n')
    store.edit(id, { text: { value: 'a ici', base: 'a' } })
    assert.equal(textOf('Sans projet.md'), '- [ ] a ailleurs\n- [ ] a ici\n')
  })

  test('un fichier supprimé ailleurs disparaît, et n’est pas récrit pour une case', async () => {
    writeOutside('Lisbonne.md', '- [ ] a\n')
    const store = await open()
    const { id } = taskOf(store, 'a')
    // rmSync de Node 24.13 ignore sans le dire un chemin accentué sous Windows.
    unlinkSync(path('Lisbonne.md'))
    store.edit(id, { isDone: true })
    assert.equal(existsSync(path('Lisbonne.md')), false)
    assert.deepEqual(store.getState().projects, [])
  })
})

describe('le disque refuse', () => {
  test('dossier disparu : l’action attend, même après un redémarrage', async () => {
    writeOutside('Sans projet.md', '- [ ] a\n')
    const store = await open()
    const { id } = taskOf(store, 'a')
    // Windows refuse de renommer un dossier surveillé : il est vidé à la place.
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    await wait(300)
    assert.ok(store.edit(id, { isDone: true }).ok)
    store.add({ text: 'b', day: null, projectId: '' })
    assert.equal(store.getState().problem, 'missing')
    assert.equal(taskOf(store, 'a').isDone, true)
    store.dispose()
    writeOutside('Sans projet.md', '- [ ] a\n')
    const again = await open()
    assert.equal(textOf('Sans projet.md'), '- [x] a\n- [ ] b\n')
    assert.equal(again.getState().problem, null)
    assert.equal(existsSync(join(base, 'secours.json')), false)
  })

  test('un fichier illisible est montré, jamais modifié', async () => {
    mkdirSync(join(root, 'Tâches'))
    const data = Buffer.from([0x2d, 0x20, 0xe9, 0x0a])
    writeFileSync(path('Ancien.md'), data)
    const store = await open()
    const project = store.getState().projects[0]
    assert.equal(project?.lock, 'encoding')
    assert.equal(store.add({ text: 'a', day: null, projectId: project.id }).ok, false)
    assert.deepEqual(readFileSync(path('Ancien.md')), data)
  })

  test('un lien vers un dossier du dehors n’est pas suivi', async (context) => {
    mkdirSync(join(base, 'dehors'))
    try {
      symlinkSync(join(base, 'dehors'), join(root, 'Tâches'), 'junction')
    } catch {
      context.skip('liens refusés ici')
      return
    }
    const store = await open()
    store.add({ text: 'a', day: null, projectId: '' })
    assert.deepEqual(readdirSync(join(base, 'dehors')), [])
  })
})
