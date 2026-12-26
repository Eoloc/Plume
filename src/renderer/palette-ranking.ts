// Classement des résultats de la palette quand on tape du texte (PLU-130).
// Objectif : taper, Entrée, et c'est ce qu'on voulait. Le premier résultat est
// donc le plus souvent la recherche web, sinon l'adresse saisie ou la fonction
// de Plume que le texte nomme ; l'historique, on descend le chercher.
// Ce module ne dépend ni de la page ni de window : npm test le vérifie.

import { COMMANDS, type CommandId } from '../shared/commands.ts'
import { fold } from '../shared/fold.ts'

// Familles de résultats, de la première à la dernière dans la liste.
const KINDS = [
  // Adresse saisie : « github.com ».
  'address',
  // Fonction de Plume que le texte nomme (namedCommand), une au plus.
  'named',
  // Recherche web, avec le moteur choisi : toujours 1re ou 2e.
  'search',
  'bookmark',
  // Onglets ouverts, commandes, espaces, profils et mots de passe, mêlés.
  'current',
  // Le passé.
  'closedTab',
  'archivedTab',
  'history'
] as const

export type ResultKind = (typeof KINDS)[number]

export interface FoundResult<Result> {
  kind: ResultKind
  // Score de fuzzyMatch, de 0 à 1.
  score: number
  result: Result
}

// À partir de ce score, le texte se retrouve d'un seul tenant (fuzzy.ts) ; en
// dessous, il n'est qu'éparpillé lettre par lettre.
export const MIN_WHOLE_SCORE = 0.75

// Range les résultats par famille, puis par score. Ceux où le texte n'est
// qu'éparpillé viennent après tous les autres, quelle que soit leur famille.
// À égalité, l'ordre reçu est gardé.
export function rankResults<Result>(found: readonly FoundResult<Result>[]): Result[] {
  const rank = ({ kind, score }: FoundResult<Result>): number =>
    score >= MIN_WHOLE_SCORE ? KINDS.indexOf(kind) : KINDS.length
  return found
    .toSorted((a, b) => rank(a) - rank(b) || b.score - a.score)
    .map(({ result }) => result)
}

// Un nom d'un seul mot est reconnu avant sa fin à partir de ce nombre de
// lettres. Avec 4, « télé » donnerait les téléchargements.
const MIN_PARTIAL_LETTERS = 5

// Texte comparé à un nom : sans accents, majuscules ni ponctuation (dont
// l'apostrophe, ' ou ’).
function normalizeName(text: string): string {
  return fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// Commande que le texte nomme, parmi celles proposées ; null si c'est plutôt
// une recherche. Il la nomme si son libellé ou l'un de ses noms (names)
// commence par lui, et qu'il est entier (« maj »), ou d'au moins deux mots
// (« thème s »), ou assez long pour un nom d'un seul mot (« param »). Un mot de
// plus et ce n'est plus un nom : « mot de passe oublié » part sur le web. Le
// nom exact l'emporte, sinon le plus court.
export function namedCommand(text: string, ids: readonly CommandId[]): CommandId | null {
  const typed = normalizeName(text)
  if (typed === '') return null
  const isLong = typed.length >= MIN_PARTIAL_LETTERS
  let best: { id: CommandId; length: number } | null = null
  for (const id of ids) {
    const { label, names = [] } = COMMANDS[id]
    for (const name of [label, ...names].map(normalizeName)) {
      if (!name.startsWith(typed)) continue
      const isNamed = name === typed || typed.includes(' ') || (isLong && !name.includes(' '))
      // Le nom exact est forcément le plus court de ceux qui commencent ainsi.
      if (isNamed && (best === null || name.length < best.length))
        best = { id, length: name.length }
    }
  }
  return best?.id ?? null
}

// Place, dans la nouvelle liste, du résultat choisi dans l'ancienne : il reste
// choisi même si d'autres sont arrivés au-dessus de lui (historique, onglets).
// S'il a disparu, sa position est gardée.
export function keptIndex(
  previous: readonly { action: unknown }[],
  selected: number,
  next: readonly { action: unknown }[]
): number {
  const chosen = JSON.stringify(previous[selected]?.action)
  const index = next.findIndex(({ action }) => JSON.stringify(action) === chosen)
  return index !== -1 ? index : Math.max(0, Math.min(selected, next.length - 1))
}
