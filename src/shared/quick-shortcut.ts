// Raccourci de la note rapide pour tout l'ordinateur (PLU-133) : reconnu par le
// système même quand un autre logiciel est devant (globalShortcut). Sa forme,
// celle qu'attend Electron, et la lecture des touches pressées dans les
// Paramètres. Logique pure, testée par quick-shortcut.test.ts.

// Ctrl+Alt+E écrit « € » sur un clavier français : jamais lui.
export const DEFAULT_QUICK_SHORTCUT = 'Ctrl+Alt+N'

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Super'] as const
type Modifier = (typeof MODIFIERS)[number]

const KEY = /^(?:[A-Z]|\d|F(?:[1-9]|1\d|2[0-4]))$/

function parts(shortcut: string): { modifiers: string[]; key: string } {
  const names = shortcut.split('+')
  return { modifiers: names.slice(0, -1), key: names.at(-1) ?? '' }
}

// Au moins deux touches à tenir, dont Ctrl, Alt ou Cmd : un raccourci plus
// simple serait pris à tous les autres logiciels. '' : coupé.
export function isQuickShortcut(value: unknown): value is string {
  if (value === '') return true
  if (typeof value !== 'string' || value.length > 40) return false
  const { modifiers, key } = parts(value)
  const ordered = MODIFIERS.filter((modifier) => modifiers.includes(modifier))
  return (
    KEY.test(key) &&
    modifiers.length >= 2 &&
    ordered.join('+') === modifiers.join('+') &&
    ordered.some((modifier) => modifier !== 'Shift')
  )
}

// Ce que dit une touche pressée (KeyboardEvent), pendant qu'on choisit.
export interface PressedKey {
  key: string
  // Touche au sens de Windows (keyCode) : la lettre du clavier utilisé, même
  // quand Alt change le caractère produit.
  keyCode: number
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
  // Sous Windows, Ctrl+Alt est AltGr : vrai quand la touche écrit alors un
  // caractère (« € »), que le raccourci empêcherait d'écrire partout.
  isAltGraph: boolean
}

export type ReadShortcut =
  // Seulement des touches à tenir, pour l'instant.
  | { type: 'waiting'; keys: string[] }
  | { type: 'shortcut'; shortcut: string }
  // Elle écrit un caractère (AltGr+E : « € »).
  | { type: 'character'; character: string }
  | { type: 'tooShort' }
  | { type: 'unknown' }

function keyOf(keyCode: number): string | null {
  if ((keyCode >= 65 && keyCode <= 90) || (keyCode >= 48 && keyCode <= 57)) {
    return String.fromCharCode(keyCode)
  }
  return keyCode >= 112 && keyCode <= 135 ? `F${String(keyCode - 111)}` : null
}

export function readShortcut(pressed: PressedKey): ReadShortcut {
  if (pressed.isAltGraph && Array.from(pressed.key).length === 1) {
    return { type: 'character', character: pressed.key }
  }
  const held: Record<Modifier, boolean> = {
    Ctrl: pressed.ctrlKey,
    Alt: pressed.altKey,
    Shift: pressed.shiftKey,
    Super: pressed.metaKey
  }
  const modifiers = MODIFIERS.filter((modifier) => held[modifier])
  if (['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(pressed.key)) {
    return { type: 'waiting', keys: modifiers }
  }
  const key = keyOf(pressed.keyCode)
  if (key === null) return { type: 'unknown' }
  const shortcut = [...modifiers, key].join('+')
  return isQuickShortcut(shortcut) ? { type: 'shortcut', shortcut } : { type: 'tooShort' }
}

const NAMES: Readonly<Record<string, string>> = { Shift: 'Maj', Super: 'Windows' }
const MAC_NAMES: Readonly<Record<string, string>> = {
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Super: '⌘'
}

// « Ctrl+Maj+N » sous Windows, « ⌃⌥N » sur un Mac.
export function formatQuickShortcut(shortcut: string, isMac: boolean): string {
  const names = isMac ? MAC_NAMES : NAMES
  return shortcut
    .split('+')
    .map((name) => names[name] ?? name)
    .join(isMac ? '' : '+')
}

// État montré dans Paramètres > Général. isTaken : un autre logiciel a déjà ce
// raccourci, le système l'a refusé à Plume.
export interface QuickShortcutState {
  shortcut: string
  isTaken: boolean
}
