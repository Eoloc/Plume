// Tests du raccourci de la note rapide (PLU-133), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  DEFAULT_QUICK_SHORTCUT,
  formatQuickShortcut,
  isQuickShortcut,
  readShortcut,
  type PressedKey
} from './quick-shortcut.ts'

const press = (key: string, keyCode: number, held = ''): PressedKey => ({
  key,
  keyCode,
  ctrlKey: held.includes('c'),
  altKey: held.includes('a'),
  shiftKey: held.includes('s'),
  metaKey: held.includes('m'),
  isAltGraph: held.includes('g')
})

describe('raccourci de la note rapide', () => {
  test('ce qui est accepté', () => {
    for (const value of [DEFAULT_QUICK_SHORTCUT, '', 'Ctrl+Shift+1', 'Alt+Shift+F9', 'Alt+Super+K'])
      assert.ok(isQuickShortcut(value), value)
    for (const value of [
      'N',
      'Ctrl+N',
      'Shift+F2',
      'Alt+Ctrl+N',
      'Ctrl+Alt+Space',
      'Ctrl+Alt+n',
      3
    ])
      assert.ok(!isQuickShortcut(value), String(value))
  })

  test('les touches pressées', () => {
    assert.deepEqual(readShortcut(press('Control', 17, 'c')), { type: 'waiting', keys: ['Ctrl'] })
    assert.deepEqual(readShortcut(press('n', 78, 'ca')), {
      type: 'shortcut',
      shortcut: 'Ctrl+Alt+N'
    })
    // Option change le caractère sur un Mac : c'est la touche qui compte.
    assert.deepEqual(readShortcut(press('~', 78, 'ca')), {
      type: 'shortcut',
      shortcut: 'Ctrl+Alt+N'
    })
    assert.deepEqual(readShortcut(press('F9', 120, 'cs')), {
      type: 'shortcut',
      shortcut: 'Ctrl+Shift+F9'
    })
    assert.deepEqual(readShortcut(press('n', 78, 'c')), { type: 'tooShort' })
    assert.deepEqual(readShortcut(press('Enter', 13, 'ca')), { type: 'unknown' })
  })

  test('jamais un caractère d’AltGr', () => {
    assert.deepEqual(readShortcut(press('€', 69, 'g')), { type: 'character', character: '€' })
  })

  test('affichage', () => {
    assert.equal(formatQuickShortcut('Ctrl+Shift+N', false), 'Ctrl+Maj+N')
    assert.equal(formatQuickShortcut(DEFAULT_QUICK_SHORTCUT, true), '⌃⌥N')
  })
})
