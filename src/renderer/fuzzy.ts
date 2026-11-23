// Recherche floue de la palette : « nouv ong » trouve « Nouvel onglet », « wiki »
// trouve l'onglet Wikipédia. Sans accents ni majuscules, chaque mot saisi doit
// se retrouver dans le texte, d'un seul tenant ou lettre par lettre dans l'ordre.

export interface FuzzyMatch {
  // De 0 à 1 : 1 si le texte commence par la recherche.
  score: number
  // Positions des lettres trouvées dans le texte, pour les surligner.
  positions: number[]
}

// Scores selon l'endroit où un mot est trouvé.
const SCORE_PREFIX = 1
const SCORE_WORD_START = 0.9
const SCORE_SUBSTRING = 0.75
// Lettre par lettre : de SCORE_SCATTERED_MIN à SCORE_SCATTERED_MAX selon que
// les lettres tombent en début de mot ou se suivent.
const SCORE_SCATTERED_MIN = 0.2
const SCORE_SCATTERED_MAX = 0.5

const COMBINING_MARKS = /\p{M}/gu
const WORD_CHAR = /[\p{L}\p{N}]/u

// Retire accents et majuscules, caractère par caractère : chaque position du
// texte simplifié correspond à la même position dans le texte d'origine.
export function fold(text: string): string {
  let folded = ''
  for (let index = 0; index < text.length; index++) {
    const char = text.charAt(index)
    const simple = char.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase()
    folded += simple.length === 1 ? simple : char
  }
  return folded
}

function isWordStart(text: string, index: number): boolean {
  return index === 0 || !WORD_CHAR.test(text.charAt(index - 1))
}

function range(start: number, length: number): number[] {
  return Array.from({ length }, (_, offset) => start + offset)
}

function matchWord(word: string, text: string): FuzzyMatch | null {
  // D'un seul tenant : on préfère une occurrence en début de mot.
  let first = -1
  for (let index = text.indexOf(word); index !== -1; index = text.indexOf(word, index + 1)) {
    if (isWordStart(text, index)) {
      const score = index === 0 ? SCORE_PREFIX : SCORE_WORD_START
      return { score, positions: range(index, word.length) }
    }
    if (first === -1) first = index
  }
  if (first !== -1) return { score: SCORE_SUBSTRING, positions: range(first, word.length) }

  // Lettre par lettre, dans l'ordre.
  const positions: number[] = []
  let bonus = 0
  let from = 0
  for (const char of word) {
    const index = text.indexOf(char, from)
    if (index === -1) return null
    if (isWordStart(text, index) || positions.at(-1) === index - 1) bonus += 1
    positions.push(index)
    from = index + 1
  }
  const ratio = bonus / word.length
  return {
    score: SCORE_SCATTERED_MIN + (SCORE_SCATTERED_MAX - SCORE_SCATTERED_MIN) * ratio,
    positions
  }
}

// Cherche la recherche (déjà simplifiée par fold) dans un texte d'origine.
// Le score est la moyenne de ceux des mots ; null si un mot manque.
export function fuzzyMatch(foldedQuery: string, text: string): FuzzyMatch | null {
  const words = foldedQuery.split(/\s+/).filter((word) => word !== '')
  if (words.length === 0) return null
  const foldedText = fold(text)
  let total = 0
  const positions = new Set<number>()
  for (const word of words) {
    const match = matchWord(word, foldedText)
    if (!match) return null
    total += match.score
    for (const position of match.positions) positions.add(position)
  }
  return { score: total / words.length, positions: [...positions].sort((a, b) => a - b) }
}
