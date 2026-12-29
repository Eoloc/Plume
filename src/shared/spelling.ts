// Le correcteur de Notes et de la note rapide (PLU-144) : celui de Windows ou
// de macOS, dans la langue du clavier. Choix de cette langue, et ce que le main
// (src/main/spelling.ts) dit aux pages où l'on écrit une note.

export type SpellingChange =
  // Le clavier a changé : le correcteur est passé de previous à language.
  | { type: 'language'; language: string; previous: string }
  // Mot ajouté au dictionnaire : il n'est plus une faute.
  | { type: 'word'; word: string }

export interface SpellingApi {
  onChange: (listener: (change: SpellingChange) => void) => () => void
  // Le texte vient de prendre le clavier par un script : le main envoie la
  // touche qui en fait un geste (src/renderer/notes-spelling.ts).
  confirmFocus: () => void
}

// Région prise pour une langue que le correcteur ne propose que par région,
// quand le clavier en a une autre (anglais d'Inde, portugais d'Angola).
const USUAL_REGIONS: Readonly<Record<string, string>> = { en: 'en-us', pt: 'pt-br' }

const normalize = (language: string): string => language.toLowerCase().replaceAll('_', '-')

// Langue du correcteur pour un clavier : « fr-FR » donne « fr », « en-US »
// « en-US ». available : les langues du correcteur, telles qu'il les écrit
// (« en-GB » sous Windows, « en_GB » sous macOS). null s'il ne connaît pas celle
// du clavier : on garde alors la dernière utilisée.
export function spellingLanguage(
  keyboard: string | null,
  available: readonly string[]
): string | null {
  if (keyboard === null) return null
  const wanted = normalize(keyboard)
  const base = wanted.split('-')[0] ?? wanted
  const find = (language: string | undefined): string | undefined =>
    available.find((item) => normalize(item) === language)
  return (
    find(wanted) ??
    find(base) ??
    find(USUAL_REGIONS[base]) ??
    available.find((item) => normalize(item).startsWith(`${base}-`)) ??
    null
  )
}
