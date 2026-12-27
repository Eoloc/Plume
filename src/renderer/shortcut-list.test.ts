// Tests de la liste des raccourcis des paramètres (PLU-117), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { commandShortcuts, COMMANDS, type CommandId } from '../shared/commands.ts'
import { shortcutKeys } from '../shared/shortcuts.ts'
import { gestures, searchShortcuts, shortcutGroups, type ShortcutRow } from './shortcut-list.ts'

const IDS = Object.keys(COMMANDS) as CommandId[]

const rowsOf = (isMac: boolean): ShortcutRow[] => shortcutGroups(isMac).flatMap(({ rows }) => rows)

const search = (query: string, isMac = false): CommandId[] =>
  searchShortcuts(shortcutGroups(isMac), query).flatMap(({ rows }) => rows.map(({ id }) => id))

describe('liste des raccourcis', () => {
  for (const isMac of [false, true]) {
    const system = isMac ? 'macOS' : 'Windows'

    test(`toute commande avec raccourci y apparaît, une seule fois (${system})`, () => {
      const expected = IDS.filter((id) => commandShortcuts(id, isMac).length > 0)
      const shown = rowsOf(isMac).map(({ id }) => id)
      assert.ok(expected.length > 40)
      assert.deepEqual([...shown].sort(), [...expected].sort())
    })

    test(`en premier, le raccourci que montre la palette (${system})`, () => {
      for (const { id, label, shortcuts } of rowsOf(isMac)) {
        const [first] = commandShortcuts(id, isMac)
        assert.ok(first)
        assert.equal(label, COMMANDS[id].label)
        assert.deepEqual(shortcuts[0], shortcutKeys(first, isMac), id)
      }
    })
  }

  test('sous Windows, aucun symbole du Mac, même dans les gestes', () => {
    const texts = [
      ...rowsOf(false).flatMap(({ shortcuts }) => shortcuts.flat()),
      ...gestures(false).flatMap(({ key = '', gesture }) => [key, gesture])
    ]
    assert.ok(texts.includes('Ctrl'))
    assert.ok(!texts.some((text) => /[⌘⌥⇧⌃⇥]|cmd|option/i.test(text)))
  })

  test('sous macOS, aucune touche de Windows, même dans les gestes', () => {
    const texts = [
      ...rowsOf(true).flatMap(({ shortcuts }) => shortcuts.flat()),
      ...gestures(true).flatMap(({ key = '', gesture }) => [key, gesture])
    ]
    assert.ok(texts.includes('⌘'))
    assert.ok(!texts.some((text) => /ctrl|maj|\balt\b/i.test(text)))
  })

  test('sous macOS, macShortcuts remplace le raccourci de Windows', () => {
    const history = rowsOf(true).find(({ id }) => id === 'history.open')
    assert.deepEqual(history?.shortcuts, [['⌘', 'Y']])
  })

  test('un raccourci déclaré avec et sans Maj n’est écrit qu’une fois', () => {
    const shown = (id: CommandId): string[][] | undefined =>
      rowsOf(false).find((row) => row.id === id)?.shortcuts
    assert.deepEqual(shown('shortcuts.show'), [['Ctrl', '/']])
    assert.deepEqual(shown('zoom.in'), [
      ['Ctrl', '='],
      ['Ctrl', '+']
    ])
    assert.deepEqual(shown('navigation.reloadHard')?.length, 3)
  })
})

describe('recherche d’un raccourci', () => {
  test('sans texte : toute la liste', () => {
    assert.deepEqual(search('  '), search(''))
    assert.equal(search('').length, rowsOf(false).length)
  })

  test('par nom, sans accents, même incomplet', () => {
    const tabs = search('onglet')
    assert.ok(['tab.new', 'tab.close', 'tab.next'].every((id) => tabs.includes(id as CommandId)))
    assert.ok(tabs.every((id) => /onglet/i.test(COMMANDS[id].label)))
    assert.deepEqual(search('nouv ong'), ['tab.new'])
    assert.deepEqual(search('telechargements'), ['download.list'])
    assert.ok(search("l'espace").includes('space.go1'))
  })

  test('par touches, écrites comme on veut', () => {
    assert.deepEqual(search('ctrl+k'), ['palette.open', 'tasks.open'])
    assert.deepEqual(search('Ctrl + Maj + T'), ['tab.reopenClosed'])
    assert.deepEqual(search('shift+ctrl+t'), ['tab.reopenClosed'])
    assert.ok(search('ctrl+maj').includes('window.newPrivate'))
    assert.ok(!search('ctrl+maj').includes('tab.new'))
    assert.deepEqual(search('ctrl++'), ['zoom.in'])
    assert.deepEqual(search('k'), ['palette.open', 'tasks.open'])
    assert.deepEqual(search('f12'), ['page.inspect'])
  })

  test('par touches sous macOS', () => {
    assert.deepEqual(search('⌘K', true), ['palette.open', 'tasks.open'])
    assert.deepEqual(search('cmd k', true), ['palette.open', 'tasks.open'])
    assert.deepEqual(search('⇧⌘T', true), ['tab.reopenClosed'])
    assert.deepEqual(search('ctrl', true), ['tab.next', 'tab.previous'])
  })

  test('rien ne répond', () => {
    assert.deepEqual(search('zzzz'), [])
  })
})
