// Simplification du texte pour la recherche : la palette s'en sert pour
// comparer ce qui est saisi aux onglets et aux commandes, le main pour
// chercher dans l'historique (src/main/history.ts).

const COMBINING_MARKS = /\p{M}/gu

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
