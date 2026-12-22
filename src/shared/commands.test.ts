// Tests des raccourcis du registre de commandes, lancés par npm test : le main
// ne garde que la première commande qui correspond à une touche
// (src/main/shortcuts.ts), un doublon rendrait donc l'autre muette.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { commandShortcuts, COMMANDS, type CommandId } from './commands.ts'
import { formatShortcut } from './shortcuts.ts'

const IDS = Object.keys(COMMANDS) as CommandId[]

describe('raccourcis des commandes', () => {
  for (const isMac of [false, true]) {
    test(`un raccourci ne lance qu'une commande (${isMac ? 'macOS' : 'Windows'})`, () => {
      const owners = new Map<string, CommandId>()
      for (const id of IDS) {
        for (const shortcut of commandShortcuts(id, isMac)) {
          const keys = formatShortcut(shortcut, isMac)
          assert.equal(owners.get(keys), undefined, `${keys} : ${id}`)
          owners.set(keys, id)
        }
      }
    })
  }

  test('recharger sans le cache : Ctrl+F5 sous Windows seulement (PLU-115)', () => {
    const shown = (isMac: boolean): string[] =>
      commandShortcuts('navigation.reloadHard', isMac).map((shortcut) =>
        formatShortcut(shortcut, isMac)
      )
    assert.deepEqual(shown(false), ['Ctrl+Maj+R', 'Ctrl+F5', 'Maj+F5'])
    assert.deepEqual(shown(true), ['⇧⌘R', '⇧F5'])
  })
})
