// Reconnaît, parmi les touches pressées, les raccourcis déclarés dans le
// registre de commandes (src/shared/commands.ts).

import type { Input } from 'electron'
import { COMMANDS, type CommandId } from '../shared/commands'
import { parseShortcut, type ParsedShortcut } from '../shared/shortcuts'

interface Binding extends ParsedShortcut {
  commandId: CommandId
}

// Tous les raccourcis du registre, décomposés une fois pour toutes au démarrage.
const BINDINGS: readonly Binding[] = Object.entries(COMMANDS).flatMap(([id, { shortcuts }]) =>
  shortcuts.map((shortcut) => ({ ...parseShortcut(shortcut), commandId: id as CommandId }))
)

// Renvoie la commande dont le raccourci correspond à la touche pressée, ou null.
// On compare le caractère produit et non la touche physique : Ctrl+W reste
// Ctrl+W sur un clavier AZERTY. Les modificateurs doivent correspondre
// exactement : AltGr (Ctrl+Alt sous Windows) ne déclenche donc pas Ctrl+…
export function matchShortcut(input: Input): CommandId | null {
  if (input.type !== 'keyDown' || input.meta) return null
  return findBinding(input, input.key) ?? findBinding(input, rowDigit(input.code))
}

function findBinding(input: Input, key: string | null): CommandId | null {
  if (key === null) return null
  const binding = BINDINGS.find(
    (candidate) =>
      candidate.key.toLowerCase() === key.toLowerCase() &&
      candidate.ctrl === input.control &&
      candidate.shift === input.shift &&
      candidate.alt === input.alt
  )
  return binding?.commandId ?? null
}

// Chiffre de la touche pressée sur la rangée du haut (« Digit0 » : 0), null
// pour une autre touche. Sur un clavier AZERTY, cette rangée donne « à », « & »…
// sans Maj : Ctrl+à y vaut donc Ctrl+0, comme dans Chrome.
function rowDigit(code: string): string | null {
  return /^Digit\d$/.test(code) ? code.slice(-1) : null
}
