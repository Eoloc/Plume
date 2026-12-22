// Couleurs des espaces, des profils et des comptes de Plume Mail (PLU-108) :
// une grande liste de teintes prêtes, rangées par famille. Pour un espace,
// c'est la teinte du cadre de la fenêtre, autour de la page. Chaque couleur a
// une variante pour le thème clair et une pour le sombre.
// C'est la seule source de ces couleurs : le main en fait le fond de la
// fenêtre, l'interface la reçoit dans la variable CSS --color-frame, et les
// commandes space.color… et profile.color… (src/shared/commands.ts) sont
// générées à partir de cette liste.
//
// Ajouter une couleur : une ligne ici suffit. space-colors.test.ts vérifie
// que le texte de la barre y reste lisible et qu'elle se distingue des autres.
// L'identifiant est enregistré dans spaces.json : il ne change plus jamais.

export type SpaceColorFamily = 'neutral' | 'blue' | 'green' | 'violet' | 'warm'

export interface SpaceColor {
  // Nom affiché (palette, paramètres de Plume Mail) : celui d'une pierre, d'une
  // fleur, d'une matière… plutôt que « Bleu » ou « Vert ».
  name: string
  // Nom courant de la couleur, s'il en est un autre : jamais affiché, mais
  // taper « bleu » choisit ainsi « Bleuet » parmi tous les bleus.
  common?: string
  family: SpaceColorFamily
  // Autres mots qui la trouvent dans la palette.
  keywords: readonly string[]
  // Cadre de la fenêtre dans chaque thème : des teintes douces, pour que la
  // page reste au premier plan.
  light: string
  dark: string
  // Pastille affichée dans la palette, plus soutenue pour être reconnaissable.
  swatch: string
}

// Familles, dans l'ordre de la grille de la palette : une rangée chacune. Leur
// nom n'est pas affiché ; il sert à la recherche et aux lecteurs d'écran.
export const SPACE_COLOR_FAMILIES: readonly { id: SpaceColorFamily; name: string }[] = [
  { id: 'neutral', name: 'Neutres' },
  { id: 'blue', name: 'Bleus' },
  { id: 'green', name: 'Verts' },
  { id: 'violet', name: 'Violets et roses' },
  { id: 'warm', name: 'Chauds' }
]

const COLORS = {
  gray: {
    name: 'Étain',
    common: 'gris',
    family: 'neutral',
    keywords: [],
    light: '#ececef',
    dark: '#17151e',
    swatch: '#8b8b94'
  },
  slate: {
    name: 'Ardoise',
    family: 'neutral',
    keywords: ['gris', 'bleu'],
    light: '#ecf1f8',
    dark: '#181d20',
    swatch: '#586e84'
  },
  sand: {
    name: 'Sable',
    family: 'neutral',
    keywords: ['beige', 'crème'],
    light: '#e9e8e2',
    dark: '#18160d',
    swatch: '#c5ba9a'
  },
  taupe: {
    name: 'Taupe',
    family: 'neutral',
    keywords: ['gris', 'brun', 'marron'],
    light: '#f4efea',
    dark: '#231914',
    swatch: '#887060'
  },
  sky: {
    name: 'Azur',
    common: 'bleu ciel',
    family: 'blue',
    keywords: ['ciel', 'cyan'],
    light: '#def5fc',
    dark: '#001a21',
    swatch: '#66c6fc'
  },
  blue: {
    name: 'Bleuet',
    common: 'bleu',
    family: 'blue',
    keywords: [],
    light: '#e3eaf6',
    dark: '#15202f',
    swatch: '#5b8def'
  },
  night: {
    name: 'Saphir',
    common: 'bleu nuit',
    family: 'blue',
    keywords: ['marine', 'foncé'],
    light: '#e1f0ff',
    dark: '#05152e',
    swatch: '#304893'
  },
  indigo: {
    name: 'Indigo',
    family: 'blue',
    keywords: ['bleu', 'violet'],
    light: '#dfe8ff',
    dark: '#16162c',
    swatch: '#4b58e1'
  },
  periwinkle: {
    name: 'Pervenche',
    family: 'blue',
    keywords: ['bleu', 'mauve'],
    light: '#ebecff',
    dark: '#232238',
    swatch: '#979fe2'
  },
  mint: {
    name: 'Menthe',
    family: 'green',
    keywords: ['vert', 'eau'],
    light: '#d2efe3',
    dark: '#002515',
    swatch: '#7ce8cd'
  },
  sage: {
    name: 'Sauge',
    family: 'green',
    keywords: ['vert', 'gris'],
    light: '#eaf4e6',
    dark: '#121e11',
    swatch: '#93a98f'
  },
  green: {
    name: 'Jade',
    common: 'vert',
    family: 'green',
    keywords: [],
    light: '#e2efe7',
    dark: '#15261e',
    swatch: '#4fae7f'
  },
  emerald: {
    name: 'Émeraude',
    family: 'green',
    keywords: ['vert', 'sapin'],
    light: '#d9f7e8',
    dark: '#001c08',
    swatch: '#2c8548'
  },
  lime: {
    name: 'Tilleul',
    family: 'green',
    keywords: ['vert', 'anis', 'citron'],
    light: '#e2efd5',
    dark: '#202806',
    swatch: '#a9d05a'
  },
  turquoise: {
    name: 'Turquoise',
    family: 'green',
    keywords: ['vert', 'bleu', 'cyan', 'canard'],
    light: '#d1f0f4',
    dark: '#002327',
    swatch: '#20bdc5'
  },
  lavender: {
    name: 'Lavande',
    family: 'violet',
    keywords: ['violet', 'mauve', 'lilas'],
    light: '#f6e9fc',
    dark: '#311e33',
    swatch: '#d2acf0'
  },
  violet: {
    name: 'Améthyste',
    common: 'violet',
    family: 'violet',
    keywords: ['mauve'],
    light: '#ebe6f6',
    dark: '#201a33',
    swatch: '#9277e0'
  },
  plum: {
    name: 'Prune',
    family: 'violet',
    keywords: ['violet', 'aubergine'],
    light: '#f7ecf4',
    dark: '#210d24',
    swatch: '#823881'
  },
  rose: {
    name: 'Pivoine',
    common: 'rose',
    family: 'violet',
    keywords: [],
    light: '#f5e5ec',
    dark: '#2a1b25',
    swatch: '#e0779f'
  },
  raspberry: {
    name: 'Framboise',
    family: 'violet',
    keywords: ['rose', 'magenta', 'fuchsia'],
    light: '#ffe8ea',
    dark: '#31111e',
    swatch: '#c81c6d'
  },
  peach: {
    name: 'Pêche',
    family: 'warm',
    keywords: ['orange', 'abricot', 'rose'],
    light: '#f3e6da',
    dark: '#241104',
    swatch: '#ffbd99'
  },
  coral: {
    name: 'Corail',
    family: 'warm',
    keywords: ['orange', 'rose', 'saumon'],
    light: '#fde6de',
    dark: '#2c0d0e',
    swatch: '#ff7269'
  },
  orange: {
    name: 'Mandarine',
    common: 'orange',
    family: 'warm',
    keywords: ['agrume'],
    light: '#ffe9d5',
    dark: '#311403',
    swatch: '#ff8304'
  },
  amber: {
    name: 'Ambre',
    family: 'warm',
    keywords: ['jaune', 'orange', 'miel', 'doré'],
    light: '#f4ecdd',
    dark: '#2a2215',
    swatch: '#d9a441'
  },
  yellow: {
    name: 'Mimosa',
    common: 'jaune',
    family: 'warm',
    keywords: ['citron', 'soleil'],
    light: '#f1e8ca',
    dark: '#241c00',
    swatch: '#ffd326'
  },
  terracotta: {
    name: 'Terracotta',
    family: 'warm',
    keywords: ['brique', 'brun', 'marron', 'orange', 'rouille'],
    light: '#ffece3',
    dark: '#391d0c',
    swatch: '#ac4f2f'
  },
  red: {
    name: 'Coquelicot',
    common: 'rouge',
    family: 'warm',
    keywords: ['cerise', 'vermillon'],
    light: '#ffe1e2',
    dark: '#3a171a',
    swatch: '#ec2a26'
  }
} as const satisfies Record<string, SpaceColor>

export type SpaceColorId = keyof typeof COLORS

export const SPACE_COLORS: Readonly<Record<SpaceColorId, SpaceColor>> = COLORS

// Toutes les couleurs, famille par famille.
export const SPACE_COLOR_IDS = Object.keys(COLORS) as SpaceColorId[]

// Gris, aussi donné à une couleur enregistrée que Plume ne connaît pas.
export const DEFAULT_SPACE_COLOR: SpaceColorId = 'gray'

// Cadre d'une fenêtre privée, quelle que soit la couleur de l'espace : un
// bleu nuit plus soutenu que les autres teintes, qui la distingue d'un coup
// d'œil sans attirer l'attention.
export const PRIVATE_FRAME_COLOR: Readonly<Pick<SpaceColor, 'light' | 'dark'>> = {
  light: '#d9d8e8',
  dark: '#111026'
}

// Couleurs données d'office (nouvel espace, nouveau profil, nouveau compte
// mail), dans cet ordre : deux couleurs qui se suivent ne se ressemblent pas.
const AUTOMATIC_COLORS: readonly SpaceColorId[] = [
  'blue',
  'green',
  'violet',
  'rose',
  'amber',
  'turquoise',
  'coral',
  'indigo',
  'lime',
  'plum',
  'sky',
  'terracotta',
  'lavender',
  'emerald',
  'orange'
]

export function isSpaceColorId(value: unknown): value is SpaceColorId {
  return typeof value === 'string' && Object.hasOwn(SPACE_COLORS, value)
}

// Première couleur que les autres n'ont pas encore ; null si toutes sont prises.
export function nextFreeColor(used: readonly SpaceColorId[]): SpaceColorId | null {
  return AUTOMATIC_COLORS.find((color) => !used.includes(color)) ?? null
}
