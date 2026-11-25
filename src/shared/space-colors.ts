// Couleurs de l'espace : la teinte du cadre de la fenêtre, autour de la page.
// Chaque couleur a une variante pour le thème clair et une pour le sombre.
// C'est la seule source de ces couleurs : le main en fait le fond de la
// fenêtre, l'interface la reçoit dans la variable CSS --color-frame.

export type SpaceColorId = 'gray' | 'blue' | 'green' | 'violet' | 'rose' | 'amber'

export interface SpaceColor {
  // Cadre de la fenêtre dans chaque thème : des teintes douces, pour que la
  // page reste au premier plan.
  light: string
  dark: string
  // Pastille affichée dans la palette, plus soutenue pour être reconnaissable.
  swatch: string
}

export const SPACE_COLORS: Readonly<Record<SpaceColorId, SpaceColor>> = {
  gray: { light: '#ececef', dark: '#16161a', swatch: '#8b8b94' },
  blue: { light: '#e3eaf6', dark: '#15202f', swatch: '#5b8def' },
  green: { light: '#e2efe7', dark: '#15261e', swatch: '#4fae7f' },
  violet: { light: '#ebe6f6', dark: '#201a33', swatch: '#9277e0' },
  rose: { light: '#f5e5ec', dark: '#2a1b25', swatch: '#e0779f' },
  amber: { light: '#f4ecdd', dark: '#2a2215', swatch: '#d9a441' }
}

export const DEFAULT_SPACE_COLOR: SpaceColorId = 'gray'

// Cadre d'une fenêtre privée, quelle que soit la couleur de l'espace : un
// bleu nuit plus soutenu que les autres teintes, qui la distingue d'un coup
// d'œil sans attirer l'attention.
export const PRIVATE_FRAME_COLOR: Readonly<Pick<SpaceColor, 'light' | 'dark'>> = {
  light: '#d9d8e8',
  dark: '#111026'
}

export function isSpaceColorId(value: unknown): value is SpaceColorId {
  return typeof value === 'string' && Object.hasOwn(SPACE_COLORS, value)
}
