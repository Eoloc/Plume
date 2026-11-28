// Libellés de l'interface tirés du registre de commandes : un bouton affiche
// le nom de sa commande et, en infobulle, son raccourci. Changer un libellé ou
// un raccourci dans le registre met donc l'interface à jour.

import { commandShortcuts, COMMANDS, isCommandId, type CommandId } from '../shared/commands'
import { formatShortcut, shortcutKeys } from '../shared/shortcuts'

// Vrai sous macOS : les raccourcis s'y affichent avec ⌘ au lieu de Ctrl. Le
// preload connaît le système (process.platform) et en déduit ce style.
const IS_MAC = window.plume.windowControls.systemStyle === 'macos'

// Raccourci affiché d'une commande (le premier) : « Ctrl+T » sous Windows,
// « ⌘T » sous macOS ; vide si elle n'en a pas.
export function commandShortcutText(id: CommandId): string {
  const shortcut = commandShortcuts(id, IS_MAC)[0]
  return shortcut ? formatShortcut(shortcut, IS_MAC) : ''
}

// Le même raccourci, touche par touche : ['Ctrl', 'T'] ou ['⌘', 'T'].
export function commandShortcutKeys(id: CommandId): string[] {
  const shortcut = commandShortcuts(id, IS_MAC)[0]
  return shortcut ? shortcutKeys(shortcut, IS_MAC) : []
}

// Commande de l'espace à cette place dans la barre (0 : le premier), de
// Ctrl+1 à Ctrl+9 ; null au-delà du neuvième.
export function spaceCommand(position: number): CommandId | null {
  const id = `space.go${String(position + 1)}`
  return isCommandId(id) ? id : null
}

// « Nouvel onglet (Ctrl+T) » : un texte suivi du raccourci de la commande,
// ou le texte seul si elle n'en a pas.
export function withShortcut(text: string, id: CommandId): string {
  const shortcut = commandShortcutText(id)
  return shortcut ? `${text} (${shortcut})` : text
}

export function commandTitle(id: CommandId): string {
  return withShortcut(COMMANDS[id].label, id)
}

// Nom lu par les lecteurs d'écran et infobulle d'un bouton.
export function labelButton(button: HTMLElement, id: CommandId): void {
  button.setAttribute('aria-label', COMMANDS[id].label)
  button.title = commandTitle(id)
}
