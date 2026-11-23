// Libellés de l'interface tirés du registre de commandes : un bouton affiche
// le nom de sa commande et, en infobulle, son raccourci. Changer un libellé ou
// un raccourci dans le registre met donc l'interface à jour.

import { COMMANDS, type CommandId } from '../shared/commands'
import { formatShortcut } from '../shared/shortcuts'

// « Nouvel onglet (Ctrl+T) », ou le libellé seul si la commande n'a pas de raccourci.
export function commandTitle(id: CommandId): string {
  const { label, shortcuts } = COMMANDS[id]
  const shortcut = shortcuts[0]
  return shortcut ? `${label} (${formatShortcut(shortcut)})` : label
}

// Nom lu par les lecteurs d'écran et infobulle d'un bouton.
export function labelButton(button: HTMLElement, id: CommandId): void {
  button.setAttribute('aria-label', COMMANDS[id].label)
  button.title = commandTitle(id)
}
