// Raccourcis clavier, écrits comme on les lit : « Ctrl+T », « Ctrl+Shift+Tab ».
// Le main s'en sert pour reconnaître les touches pressées, l'interface pour les
// afficher dans les infobulles et la palette.

// Touches utilisables dans un raccourci : valeurs de KeyboardEvent.key, lettres
// en majuscules. « + » s'écrit Plus, puisqu'il sépare déjà les touches. On en
// ajoute ici au besoin.
type ShortcutKey =
  | 'D'
  | 'F'
  | 'H'
  | 'I'
  | 'J'
  | 'K'
  | 'L'
  | 'N'
  | 'R'
  | 'S'
  | 'T'
  | 'U'
  | 'W'
  | 'Tab'
  | 'PageUp'
  | 'PageDown'
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'F3'
  | 'F5'
  | ','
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

// Les modificateurs sont toujours écrits dans cet ordre : Ctrl, Shift, Alt.
// Une faute de frappe (« Ctlr+T ») est donc refusée dès la compilation.
export type Shortcut = `${'' | 'Ctrl+'}${'' | 'Shift+'}${'' | 'Alt+'}${ShortcutKey}`

// Raccourci décomposé, prêt à être comparé à une touche pressée.
export interface ParsedShortcut {
  key: string
  ctrl: boolean
  shift: boolean
  alt: boolean
}

export function parseShortcut(shortcut: Shortcut): ParsedShortcut {
  const parts = shortcut.split('+')
  const key = parts.at(-1) ?? ''
  return {
    key: key === 'Plus' ? '+' : key,
    ctrl: parts.includes('Ctrl'),
    shift: parts.includes('Shift'),
    alt: parts.includes('Alt')
  }
}

// Noms affichés, tels qu'ils sont imprimés sur un clavier français.
const DISPLAY_NAMES: Readonly<Record<string, string>> = {
  Shift: 'Maj',
  PageUp: 'Pg Préc',
  PageDown: 'Pg Suiv',
  ArrowLeft: '←',
  ArrowRight: '→',
  Plus: '+'
}

// « Ctrl+Shift+Tab » devient « Ctrl+Maj+Tab ».
export function formatShortcut(shortcut: Shortcut): string {
  return shortcut
    .split('+')
    .map((part) => DISPLAY_NAMES[part] ?? part)
    .join('+')
}
