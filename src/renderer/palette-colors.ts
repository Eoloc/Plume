// Grille de couleurs de la palette (PLU-108), partie calcul : la recherche
// par nom et le déplacement aux flèches. color-grid.ts la dessine.

import { fold } from '../shared/fold.ts'
import {
  SPACE_COLOR_FAMILIES,
  SPACE_COLOR_IDS,
  SPACE_COLORS,
  type SpaceColorId
} from '../shared/space-colors.ts'

// Où un mot saisi est trouvé : le nom entier (affiché ou courant), le début d'un
// mot de ce nom, puis un mot-clé ou la famille.
const SCORE_NAME = 3
const SCORE_NAME_WORD = 2
const SCORE_KEYWORD = 1

function scoreColor(text: string, color: SpaceColorId): number {
  const { name, common = '', family, keywords } = SPACE_COLORS[color]
  const names = [fold(name), fold(common)]
  if (names.includes(text)) return SCORE_NAME
  const familyName = SPACE_COLOR_FAMILIES.find(({ id }) => id === family)?.name ?? ''
  const nameWords = names.flatMap((words) => words.split(' '))
  const otherWords = fold([...keywords, familyName].join(' ')).split(' ')
  let score = SCORE_NAME_WORD
  for (const word of text.split(' ')) {
    if (nameWords.some((candidate) => candidate.startsWith(word))) continue
    if (!otherWords.some((candidate) => candidate.startsWith(word))) return 0
    score = SCORE_KEYWORD
  }
  return score
}

// Couleurs dont le nom, la famille ou un mot-clé répond au texte saisi, dans
// l'ordre de la grille : elle se vide sans que les pastilles changent
// d'ordre. best : celle qui y répond le mieux, choisie d'office ; null sans
// texte ou sans résultat.
export function searchColors(query: string): {
  colors: readonly SpaceColorId[]
  best: SpaceColorId | null
} {
  const text = fold(query).trim().replace(/\s+/g, ' ')
  if (text === '') return { colors: SPACE_COLOR_IDS, best: null }
  const found = SPACE_COLOR_IDS.map((color) => ({ color, score: scoreColor(text, color) })).filter(
    ({ score }) => score > 0
  )
  const top = Math.max(...found.map(({ score }) => score))
  return {
    colors: found.map(({ color }) => color),
    best: found.find(({ score }) => score === top)?.color ?? null
  }
}

// Vrai si la grille montre la case « Personnalisée… » (PLU-118) : sans texte,
// ou si aucune couleur prête n'y répond (« cercle », « kaki »).
export function showsCustomColor(query: string): boolean {
  return query.trim() === '' || searchColors(query).colors.length === 0
}

// Mots qui parlent de couleur en général, dans la recherche de la palette.
const GENERIC_WORDS = [
  'couleur',
  'de',
  'du',
  'l’espace',
  "l'espace",
  'espace',
  'profil',
  'teinte',
  'pastille'
]

// Couleur que nomme un texte de la recherche générale : « jade », « couleur
// bleu nuit » ; null si rien n'y désigne une couleur précise (« couleur »).
export function namedColor(query: string): SpaceColorId | null {
  const words = fold(query)
    .split(/\s+/)
    .filter((word) => !GENERIC_WORDS.some((generic) => generic.startsWith(word)))
  return searchColors(words.join(' ')).best
}

// Place d'une pastille dans la grille, en pixels.
export interface GridCell {
  x: number
  y: number
}

// Pastille où mène ↑ (-1) ou ↓ (1) : la plus proche dans la rangée voisine ;
// après la dernière rangée, on repart de la première, comme dans une liste.
export function verticalNeighbor(
  cells: readonly GridCell[],
  index: number,
  direction: 1 | -1
): number {
  const from = cells[index]
  if (!from) return index
  const rows = [...new Set(cells.map(({ y }) => y))].sort((a, b) => a - b)
  const y = rows[(rows.indexOf(from.y) + direction + rows.length) % rows.length]
  let nearest = index
  let distance = Infinity
  cells.forEach((cell, position) => {
    if (cell.y !== y || Math.abs(cell.x - from.x) >= distance) return
    nearest = position
    distance = Math.abs(cell.x - from.x)
  })
  return nearest
}
