// Raccourcis clavier, écrits comme on les lit : « CmdOrCtrl+T », « Ctrl+Shift+Tab ».
// Le main s'en sert pour reconnaître les touches pressées, l'interface pour les
// afficher dans les infobulles et la palette.
//
// CmdOrCtrl est la touche principale des raccourcis du système : Ctrl sous
// Windows et Linux, Cmd (⌘) sous macOS, comme dans Chrome. Ctrl reste Ctrl
// partout : Ctrl+Tab change d'onglet aussi sur Mac.

// Touches utilisables dans un raccourci : valeurs de KeyboardEvent.key, lettres
// en majuscules. « + » s'écrit Plus, puisqu'il sépare déjà les touches. On en
// ajoute ici au besoin.
type ShortcutKey =
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'H'
  | 'I'
  | 'J'
  | 'K'
  | 'L'
  | 'M'
  | 'N'
  | 'O'
  | 'P'
  | 'R'
  | 'S'
  | 'T'
  | 'U'
  | 'W'
  | 'Y'
  | 'Tab'
  | 'PageUp'
  | 'PageDown'
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'F3'
  | 'F5'
  | 'F12'
  | ','
  | '['
  | ']'
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '='
  | '-'
  | 'Plus'
  | '/'

// Les modificateurs sont toujours écrits dans cet ordre : CmdOrCtrl ou Ctrl,
// Shift, Alt. Une faute de frappe (« Ctlr+T ») est donc refusée dès la compilation.
export type Shortcut = `${'' | 'CmdOrCtrl+' | 'Ctrl+'}${'' | 'Shift+'}${'' | 'Alt+'}${ShortcutKey}`

// Raccourci décomposé en touches réellement pressées sur le système, prêt à
// être comparé à une touche pressée : control pour Ctrl, meta pour Cmd (⌘).
export interface ParsedShortcut {
  key: string
  control: boolean
  meta: boolean
  shift: boolean
  alt: boolean
}

export function parseShortcut(shortcut: Shortcut, isMac: boolean): ParsedShortcut {
  const parts = shortcut.split('+')
  const key = parts.at(-1) ?? ''
  const primary = parts.includes('CmdOrCtrl')
  return {
    key: key === 'Plus' ? '+' : key,
    control: parts.includes('Ctrl') || (primary && !isMac),
    meta: primary && isMac,
    shift: parts.includes('Shift'),
    alt: parts.includes('Alt')
  }
}

// Noms affichés, tels qu'ils sont imprimés sur un clavier français.
const DISPLAY_NAMES: Readonly<Record<string, string>> = {
  CmdOrCtrl: 'Ctrl',
  Shift: 'Maj',
  PageUp: 'Pg Préc',
  PageDown: 'Pg Suiv',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Plus: '+'
}

// Sous macOS, les symboles des menus du Mac.
const MAC_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  CmdOrCtrl: '⌘',
  Ctrl: '⌃',
  Shift: '⇧',
  Alt: '⌥',
  Tab: '⇥',
  PageUp: '⇞',
  PageDown: '⇟',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Plus: '+'
}

// Ordre des modificateurs dans les menus du Mac : ⌃ ⌥ ⇧ ⌘, puis la touche.
const MAC_ORDER = ['Ctrl', 'Alt', 'Shift', 'CmdOrCtrl']

// Nom affiché d'une touche ou d'un modificateur (« Shift ») sur ce système :
// « Maj » sous Windows, « ⇧ » sous macOS.
export function keyName(part: string, isMac: boolean): string {
  return (isMac ? MAC_DISPLAY_NAMES : DISPLAY_NAMES)[part] ?? part
}

// Touches du raccourci, telles qu'on les affiche une à une (palette) :
// ['Ctrl', 'Maj', 'T'] sous Windows, ['⇧', '⌘', 'T'] sous macOS.
export function shortcutKeys(shortcut: Shortcut, isMac: boolean): string[] {
  const parts = shortcut.split('+')
  if (!isMac) return parts.map((part) => keyName(part, isMac))
  const key = parts.pop() ?? ''
  parts.sort((a, b) => MAC_ORDER.indexOf(a) - MAC_ORDER.indexOf(b))
  return [...parts, key].map((part) => keyName(part, isMac))
}

// « CmdOrCtrl+Shift+T » devient « Ctrl+Maj+T » sous Windows, « ⇧⌘T » sous macOS.
export function formatShortcut(shortcut: Shortcut, isMac: boolean): string {
  return shortcutKeys(shortcut, isMac).join(isMac ? '' : '+')
}
