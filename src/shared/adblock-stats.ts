// Compteur mensuel du bloqueur de publicités (PLU-86), affiché dans « À propos
// de Plume » : la somme de ce que le bloqueur a compté sur les pages ce
// mois-ci (src/main/adblock-stats.ts). Remis à zéro le 1er du mois ; rien
// n'est compté en navigation privée.

const COUNT_FORMAT = new Intl.NumberFormat('fr-FR')

// Mois d'une date, en heure locale : « 2026-12 ».
export function monthKey(date: Date): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

// « Plume t'a évité 1 284 pubs ce mois-ci. » ; null tant que rien n'a été bloqué.
export function blockedThisMonthLabel(count: number): string | null {
  if (!Number.isInteger(count) || count <= 0) return null
  const ads = count === 1 ? 'pub' : 'pubs'
  return `Plume t’a évité ${COUNT_FORMAT.format(count)} ${ads} ce mois-ci.`
}
