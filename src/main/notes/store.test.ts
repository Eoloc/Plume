// Tests du dossier des notes sur de vrais fichiers, dans un dossier
// temporaire, lancés par npm test (PLU-131).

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
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import type { NoteSaved, NotesResult } from '../../shared/notes.ts'
import { checkedFile, checkedFolder, isRemoteFile } from './note-files.ts'
import { NoteStore, prepareRoot } from './store.ts'

let base = ''
let root = ''
let stores: NoteStore[] = []
let saved: NoteSaved[] = []

const notesPath = (...names: string[]): string => join(root, 'Notes', ...names)
const fileText = (...names: string[]): string => readFileSync(notesPath(...names), 'utf8')
const bodyOf = (text: string): string => text.replace(/^---\n[^]*?\n---\n/, '')

function idOf(result: NotesResult): string {
  assert.ok(result.ok && result.id !== null)
  return result.id
}

async function open(): Promise<NoteStore> {
  const store = new NoteStore({
    root,
    rescuePath: join(base, 'secours.json'),
    trash: (path) => {
      renameSync(path, join(base, 'corbeille', `${String(Date.now())}-${String(Math.random())}`))
      return Promise.resolve()
    },
    onChange: () => undefined,
    onSaved: (note) => saved.push(note)
  })
  stores.push(store)
  await store.refresh()
  return store
}

function write(store: NoteStore, id: string, title: string, body: string): void {
  store.draftTitle(id, title)
  store.commitTitle(id)
  store.draft({ id, body, base: store.read(id)?.revision ?? '' })
  store.flush()
}

function add(store: NoteStore, title: string, body: string, folderId = ''): string {
  const id = idOf(store.create(folderId))
  write(store, id, title, body)
  return id
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'plume-notes-'))
  root = join(base, 'choisi')
  mkdirSync(root)
  mkdirSync(join(base, 'corbeille'))
  prepareRoot(root)
  stores = []
  saved = []
})

afterEach(() => {
  for (const store of stores) store.dispose()
  rmSync(base, { recursive: true, force: true, maxRetries: 5 })
})

describe('écrire', () => {
  test('une note neuve prend un fichier à son titre, relu au lancement suivant', async () => {
    const store = await open()
    const id = add(store, 'Courses', 'pain\n')
    assert.equal(bodyOf(fileText('Courses.md')), 'pain\n')
    assert.match(fileText('Courses.md'), new RegExp(`id: ${id}\ncree: \\d{4}-`))
    store.dispose()
    const again = await open()
    assert.deepEqual(
      again.getState().notes.map((note) => [note.id, note.title, note.excerpt]),
      [[id, 'Courses', 'pain']]
    )
  })

  test('fermer tout de suite après une frappe garde tout', async () => {
    const store = await open()
    const id = idOf(store.create(''))
    store.draftTitle(id, 'Vite')
    store.draft({ id, body: 'tapé à l’instant', base: store.read(id)?.revision ?? '' })
    store.dispose()
    assert.equal(bodyOf(fileText('Vite.md')), 'tapé à l’instant')
  })

  test('300 ms après la dernière frappe', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    store.draft({ id, body: 'deux', base: store.read(id)?.revision ?? '' })
    assert.equal(bodyOf(fileText('a.md')), 'un')
    await wait(400)
    assert.equal(bodyOf(fileText('a.md')), 'deux')
  })

  test('une note restée vide n’a pas de fichier, et ne s’empile pas', async () => {
    const store = await open()
    const id = idOf(store.create(''))
    assert.equal(idOf(store.create('')), id)
    store.flush()
    assert.deepEqual(readdirSync(notesPath()), [])
    store.dropBlank()
    assert.equal(store.getState().notes.length, 0)
  })

  test('même titre, casse différente, titre refusé par Windows, titre vide', async () => {
    const store = await open()
    add(store, 'Note', '1')
    add(store, 'note', '2')
    add(store, 'CON', '3')
    add(store, 'a/b ?', '4')
    add(store, '', '5')
    assert.deepEqual(readdirSync(notesPath()).sort(), [
      'CON_.md',
      'Note.md',
      'Sans titre.md',
      'a-b.md',
      'note (2).md'
    ])
    store.dispose()
    const titles = (await open()).getState().notes.map(({ title }) => title)
    assert.deepEqual(titles.sort(), ['', 'CON', 'Note', 'a/b ?', 'note'])
  })

  test('le fichier est renommé en quittant le titre, pas à chaque lettre', async () => {
    const store = await open()
    const id = add(store, 'Avant', 'texte')
    store.draftTitle(id, 'Apr')
    store.draftTitle(id, 'Après')
    store.draft({ id, body: 'texte 2', base: store.read(id)?.revision ?? '' })
    await wait(400)
    assert.deepEqual(readdirSync(notesPath()), ['Avant.md'])
    store.commitTitle(id)
    assert.deepEqual(readdirSync(notesPath()), ['Après.md'])
    assert.equal(bodyOf(fileText('Après.md')), 'texte 2')
    // Seules les majuscules changent.
    write(store, id, 'APRÈS', 'texte 2')
    assert.deepEqual(readdirSync(notesPath()), ['APRÈS.md'])
  })

  test('un fichier sans en-tête est montré, et le reste de son texte ne change pas', async () => {
    const body = '| a | b |\r\n|---|---|\r\n\r\n```js\r\nx  \r\n```\r\n'
    writeFileSync(notesPath('Ailleurs.md'), body)
    utimesSync(notesPath('Ailleurs.md'), new Date(2020, 4, 1, 14, 5), new Date(2020, 4, 1, 14, 5))
    const store = await open()
    const [note] = store.getState().notes
    assert.match(note?.created ?? '', /^2020-05-01T14:05/)
    const id = note?.id ?? ''
    assert.equal(fileText('Ailleurs.md'), body)
    store.draft({ id, body: `${body}fin`, base: store.read(id)?.revision ?? '' })
    store.flush()
    assert.ok(fileText('Ailleurs.md').endsWith(`---\r\n${body}fin`))
    assert.equal(store.getState().notes[0]?.id, id)
  })

  test('un fichier qui n’est pas en UTF-8 est montré mais jamais écrit', async () => {
    const bytes = Buffer.from([0xe9, 0x74, 0xe9])
    writeFileSync(notesPath('Vieux.md'), bytes)
    const store = await open()
    const [note] = store.getState().notes
    assert.equal(note?.lock, 'encoding')
    write(store, note.id, 'Autre', 'x')
    assert.deepEqual(readFileSync(notesPath('Vieux.md')), bytes)
  })
})

describe('changé ailleurs', () => {
  test('la note se met à jour', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    writeFileSync(notesPath('a.md'), fileText('a.md').replace(/un$/, 'un, puis deux'))
    await store.refresh()
    assert.equal(store.read(id)?.body, 'un, puis deux')
  })

  test('surveillé sans rien demander', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    await wait(500)
    writeFileSync(notesPath('a.md'), fileText('a.md').replace(/un$/, 'dehors'))
    for (let tries = 0; tries < 30 && store.read(id)?.body !== 'dehors'; tries++) await wait(100)
    assert.equal(store.read(id)?.body, 'dehors')
  })

  test('des deux côtés : les deux versions sont gardées', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    const start = store.read(id)?.revision ?? ''
    writeFileSync(notesPath('a.md'), fileText('a.md').replace(/un$/, 'dehors'))
    store.draft({ id, body: 'dedans', base: start })
    store.flush()
    assert.equal(bodyOf(fileText('a.md')), 'dedans')
    assert.equal(bodyOf(fileText('a (autre version).md')), 'dehors')
    assert.equal(saved.at(-1)?.otherVersion, 'a (autre version)')
    // La suite de la frappe, partie avant la réponse, n'en crée pas d'autre.
    store.draft({ id, body: 'dedans encore', base: start })
    store.flush()
    assert.equal(readdirSync(notesPath()).length, 2)
    await store.refresh()
    const ids = store.getState().notes.map((note) => note.id)
    assert.equal(new Set(ids).size, 2)
  })

  test('de même si le dossier a été relu entre-temps', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    const start = store.read(id)?.revision ?? ''
    store.draft({ id, body: 'dedans', base: start })
    writeFileSync(notesPath('a.md'), 'dehors, sans en-tête')
    await store.refresh()
    assert.equal(store.read(id)?.body, 'dedans')
    store.flush()
    assert.equal(bodyOf(fileText('a.md')), 'dedans')
    assert.equal(bodyOf(fileText('a (autre version).md')), 'dehors, sans en-tête')
  })

  test('supprimé pendant qu’on écrit : le fichier revient', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    const start = store.read(id)?.revision ?? ''
    rmSync(notesPath('a.md'))
    await store.refresh()
    assert.equal(store.getState().notes.length, 0)
    store.draft({ id, body: 'encore là', base: start })
    store.flush()
    assert.equal(bodyOf(fileText('a.md')), 'encore là')
  })

  test('un fichier copié devient une autre note', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    writeFileSync(notesPath('b.md'), fileText('a.md'))
    await store.refresh()
    const copy = store.getState().notes.find((note) => note.title === 'b')
    assert.notEqual(copy?.id, id)
    write(store, copy?.id ?? '', 'b', 'deux')
    assert.equal(bodyOf(fileText('a.md')), 'un')
    assert.equal(bodyOf(fileText('b.md')), 'deux')
    assert.doesNotMatch(fileText('b.md'), new RegExp(id))
  })
})

describe('ranger et supprimer', () => {
  test('le fichier change de dossier, et « Annuler » le ramène', async () => {
    const store = await open()
    const folder = idOf(store.createFolder('Travail'))
    const id = add(store, 'a', 'un')
    add(store, 'a', 'déjà là', folder)
    const moved = store.move(id, folder)
    assert.ok(moved.ok && moved.undoId !== null)
    assert.equal(bodyOf(fileText('Travail', 'a (2).md')), 'un')
    assert.equal(store.undo(moved.undoId), true)
    assert.equal(store.undo(moved.undoId), false)
    assert.deepEqual(readdirSync(notesPath('Travail')), ['a.md'])
  })

  test('une note sans en-tête garde son identifiant en changeant de dossier', async () => {
    writeFileSync(notesPath('x.md'), 'texte')
    const store = await open()
    const id = store.getState().notes[0]?.id ?? ''
    store.move(id, idOf(store.createFolder('Travail')))
    await store.refresh()
    assert.equal(store.getState().notes[0]?.id, id)
    assert.equal(fileText('Travail', 'x.md'), 'texte')
  })

  test('une note supprimée part à la corbeille et revient', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    const before = fileText('a.md')
    const past = new Date('2026-01-02T03:04:05Z')
    utimesSync(notesPath('a.md'), past, past)
    await store.refresh()
    const removed = await store.remove(id)
    assert.ok(removed.ok && removed.undoId !== null)
    assert.equal(existsSync(notesPath('a.md')), false)
    assert.equal(readdirSync(join(base, 'corbeille')).length, 1)
    await store.refresh()
    assert.equal(store.getState().notes.length, 0)
    assert.equal(store.undo(removed.undoId), true)
    assert.equal(fileText('a.md'), before)
    assert.equal(store.getState().notes[0]?.id, id)
    // Elle reprend sa place dans la liste, pas la première.
    assert.equal(store.getState().notes[0]?.modified, past.getTime())
  })

  test('un dossier : créé, renommé, supprimé sans ses notes', async () => {
    const store = await open()
    const folder = idOf(store.createFolder('Travail'))
    assert.deepEqual(store.createFolder('travail'), { ok: false, reason: 'exists' })
    assert.deepEqual(store.createFolder(' '), { ok: false, reason: 'name' })
    const id = add(store, 'a', 'un', folder)
    const renamed = idOf(store.renameFolder(folder, 'Boulot'))
    await store.refresh()
    assert.deepEqual(readdirSync(notesPath()), ['Boulot'])
    assert.equal(store.getState().notes[0]?.id, id)
    const removed = await store.removeFolder(renamed)
    assert.ok(removed.ok && removed.undoId !== null)
    assert.deepEqual(readdirSync(notesPath()), ['a.md'])
    assert.equal(store.undo(removed.undoId), true)
    assert.equal(bodyOf(fileText('Boulot', 'a.md')), 'un')
  })

  test('chercher sans accents ni majuscules, dans le titre et le texte', async () => {
    const store = await open()
    const id = add(store, 'Idées', 'Un **dîner** à Noël')
    add(store, 'Autre', 'rien')
    assert.deepEqual(store.search('NOEL idees'), [id])
    assert.deepEqual(store.search('diner a'), [id])
    assert.equal(store.search(' ').length, 2)
  })
})

describe('dossier', () => {
  test('introuvable : ce qui est écrit est gardé, puis rejoint le dossier', async () => {
    const store = await open()
    const id = add(store, 'a', 'un')
    store.dispose()
    const again = await open()
    const away = join(base, 'ailleurs')
    const start = again.read(id)?.revision ?? ''
    // Windows refuse de renommer un dossier surveillé : il est vidé à la place.
    const copy = fileText('a.md')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    await wait(300)
    again.draft({ id, body: 'pendant l’absence', base: start })
    again.flush()
    await again.refresh()
    assert.equal(again.getState().problem, 'missing')
    assert.equal(existsSync(join(base, 'secours.json')), true)
    again.dispose()
    assert.equal(existsSync(away), false)

    mkdirSync(notesPath(), { recursive: true })
    writeFileSync(notesPath('a.md'), copy)
    const back = await open()
    await wait(100)
    assert.equal(back.getState().problem, null)
    assert.equal(bodyOf(fileText('a.md')), 'pendant l’absence')
    assert.equal(existsSync(join(base, 'secours.json')), false)
  })

  test('aucun chemin ne sort du dossier choisi', () => {
    for (const name of ['..', '../x', '..\\x', 'a/b', 'C:', 'a:b', '']) {
      assert.throws(() => checkedFile(root, '', name))
      if (name !== '') assert.throws(() => checkedFolder(root, name, true))
    }
    assert.equal(existsSync(join(root, 'x')), false)
  })

  test('un lien vers un autre dossier n’est ni lu ni écrit', async () => {
    const outside = join(base, 'dehors')
    mkdirSync(outside)
    writeFileSync(join(outside, 'secret.md'), 'secret')
    symlinkSync(outside, notesPath('Lien'), 'junction')
    const store = await open()
    assert.deepEqual(store.getState().folders, [])
    assert.deepEqual(store.getState().notes, [])
    assert.throws(() => checkedFile(root, 'Lien', 'secret.md'))
  })

  test('un seul niveau de dossiers, ni fichier caché ni autre format', async () => {
    mkdirSync(notesPath('A', 'B'), { recursive: true })
    mkdirSync(notesPath('.obsidian'))
    writeFileSync(notesPath('A', 'B', 'loin.md'), 'x')
    writeFileSync(notesPath('A', 'vue.md'), 'x')
    writeFileSync(notesPath('A', 'image.png'), 'x')
    writeFileSync(notesPath('.cache.md'), 'x')
    const { folders, notes } = (await open()).getState()
    assert.deepEqual(
      folders.map(({ name }) => name),
      ['A']
    )
    assert.deepEqual(
      notes.map(({ title }) => title),
      ['vue']
    )
  })

  test('un fichier du nuage pas encore arrivé se reconnaît', () => {
    assert.equal(isRemoteFile({ blocks: 0, size: 20_000 }), true)
    assert.equal(isRemoteFile({ blocks: 8, size: 20_000 }), false)
    assert.equal(isRemoteFile({ blocks: 0, size: 0 }), false)
  })
})

describe('note rapide', () => {
  test('le fichier existe dès le premier caractère, puis suit la frappe', async () => {
    const store = await open()
    store.jot('rapide', '', '', null)
    assert.deepEqual(readdirSync(notesPath()), [])
    assert.equal(store.getState().notes.length, 0)
    store.jot('rapide', 'C', '', null)
    assert.deepEqual(readdirSync(notesPath()), ['C.md'])
    const base = store.read('rapide')?.revision ?? null
    store.jot('rapide', 'Courses', 'Du pain', base)
    await wait(400)
    assert.deepEqual(readdirSync(notesPath()), ['Courses.md'])
    assert.equal(bodyOf(fileText('Courses.md')).trim(), 'Du pain')
  })

  test('sans pause, elle est écrite au moins une fois par seconde', async () => {
    const store = await open()
    store.jot('rapide', 'Longue', '', null)
    const base = store.read('rapide')?.revision ?? null
    let text = ''
    for (let i = 0; i < 26; i++) {
      text += 'a'
      store.jot('rapide', 'Longue', text, base)
      await wait(50)
    }
    assert.ok(bodyOf(fileText('Longue.md')).includes('aaaaaaaaaa'))
  })

  test('elle ne prend pas la place d’une note vide ouverte dans Notes', async () => {
    const store = await open()
    const blank = idOf(store.create(''))
    assert.ok(store.endJot('rapide', 'Idée', '', null))
    assert.equal(store.read(blank)?.title, '')
    assert.equal(store.read('rapide')?.title, 'Idée')
  })

  test('vide, rien n’est créé ; tout effacée, son fichier s’en va', async () => {
    const store = await open()
    assert.ok(!store.endJot('rien', ' ', '\n', null))
    store.jot('effacee', 'Oups', '', null)
    store.jot('effacee', '', '', store.read('effacee')?.revision ?? null)
    assert.ok(!store.endJot('effacee', '', '', store.read('effacee')?.revision ?? null))
    await wait(20)
    assert.deepEqual(readdirSync(notesPath()), [])
    assert.equal(store.getState().notes.length, 0)
  })

  test('dix notes de suite, dix fichiers', async () => {
    const store = await open()
    for (let i = 0; i < 10; i++) store.endJot(`n${String(i)}`, 'Idée', '', null)
    assert.equal(readdirSync(notesPath()).length, 10)
  })
})
