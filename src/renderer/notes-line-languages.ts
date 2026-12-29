// Langue dans laquelle chaque ligne d'une note a été écrite (PLU-144). Le
// correcteur n'en a qu'une à la fois, celle du clavier, et revérifie de lui-même
// les lignes voisines de celle où l'on écrit : sans cette mémoire, passer au
// clavier anglais soulignerait tout le français déjà là. Une ligne d'une autre
// langue n'est donc pas vérifiée, jusqu'à ce qu'on y écrive ou que son clavier
// revienne. Sans DOM ; testé par notes-line-languages.test.ts.

export class LineLanguages {
  // Seulement les lignes écrites avant un changement de clavier ; les autres
  // sont dans la langue du moment.
  readonly #written = new Map<string, string>()
  #current: string | null = null

  // Une autre note : tout y est vérifié dans la langue du moment.
  clear(): void {
    this.#written.clear()
  }

  change(previous: string, next: string, lines: Iterable<string>): void {
    for (const id of lines) if (!this.#written.has(id)) this.#written.set(id, previous)
    this.#current = next
  }

  // On vient d'écrire dans cette ligne.
  write(id: string): void {
    this.#written.delete(id)
  }

  // Ligne née d'une autre (Entrée au milieu d'un texte).
  follow(id: string, from: string): void {
    const language = this.#written.get(from)
    if (language !== undefined) this.#written.set(id, language)
  }

  isOther(id: string): boolean {
    const language = this.#written.get(id)
    return language !== undefined && language !== this.#current
  }
}
