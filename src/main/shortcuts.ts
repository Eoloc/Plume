// Reconnaît, parmi les touches pressées, les raccourcis déclarés dans le
// registre de commandes (src/shared/commands.ts).

import type { Input } from 'electron'
import { commandShortcuts, COMMANDS, type CommandId } from '../shared/commands'
import { parseShortcut, type ParsedShortcut } from '../shared/shortcuts'

interface Binding extends ParsedShortcut {
  commandId: CommandId
}

const IS_MAC = process.platform === 'darwin'

// Tous les raccourcis du registre, décomposés une fois pour toutes au
// démarrage, avec les touches du système (Cmd sous macOS, Ctrl ailleurs).
const BINDINGS: readonly Binding[] = (Object.keys(COMMANDS) as CommandId[]).flatMap((id) =>
  commandShortcuts(id, IS_MAC).map((shortcut) => ({
    ...parseShortcut(shortcut, IS_MAC),
    commandId: id
  }))
)

// Renvoie la commande dont le raccourci correspond à la touche pressée, ou null.
// On compare le caractère produit et non la touche physique : Ctrl+W reste
// Ctrl+W sur un clavier AZERTY. Les modificateurs doivent correspondre
// exactement : AltGr (Ctrl+Alt sous Windows) ne déclenche donc pas Ctrl+…,
// ni la touche Windows, ni sous macOS Ctrl à la place de Cmd.
export function matchShortcut(input: Input): CommandId | null {
  if (input.type !== 'keyDown') return null
  return (
    findBinding(input, input.key) ??
    findBinding(input, physicalKey(input.code)) ??
    findBinding(input, input.alt ? letterKey(input.code) : null)
  )
}

// Lettre de la touche physique (« KeyM » : M), pour les raccourcis avec Alt
// (PLU-104, Ctrl+Maj+Alt+M) : sous macOS, Option change le caractère produit
// (« Ó » pour Option+Maj+M).
function letterKey(code: string): string | null {
  return /^Key[A-Z]$/.test(code) ? code.slice(-1) : null
}

function findBinding(input: Input, key: string | null): CommandId | null {
  if (key === null) return null
  const binding = BINDINGS.find(
    (candidate) =>
      candidate.key.toLowerCase() === key.toLowerCase() &&
      candidate.control === input.control &&
      candidate.meta === input.meta &&
      candidate.shift === input.shift &&
      candidate.alt === input.alt
  )
  return binding?.commandId ?? null
}

// Touche physique, pour les raccourcis dont le caractère dépend du clavier ;
// null pour une autre touche.
// - Chiffre de la rangée du haut (« Digit0 » : 0). Sur un clavier AZERTY,
//   cette rangée donne « à », « & »… sans Maj : Ctrl+à y vaut donc Ctrl+0,
//   comme dans Chrome.
// - Crochets (« BracketLeft » : [), pour Cmd+[ et Cmd+] (page précédente et
//   suivante sous macOS) : sur un Mac AZERTY, ce sont les touches ^ et $.
function physicalKey(code: string): string | null {
  if (/^Digit\d$/.test(code)) return code.slice(-1)
  if (code === 'BracketLeft') return '['
  if (code === 'BracketRight') return ']'
  return null
}
