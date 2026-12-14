// Salutation de l'écran d'accueil (PLU-86) : affichée quand aucune page n'est
// ouverte dans l'espace, selon l'heure, avec le prénom choisi dans les
// paramètres (« Ton prénom ») s'il y en a un.

// Espace fine insécable avant « ? », comme le veut la typographie française.
const NARROW_SPACE = ' '

// « Bonjour. » de 5 h à midi, « Bon après-midi. » jusqu'à 18 h, « Bonsoir. »
// jusqu'à 23 h, « Encore debout ? » la nuit. hour : de 0 à 23.
export function greeting(hour: number, firstName = ''): string {
  const name = firstName.trim()
  if (hour >= 5 && hour < 12) return name ? `Bonjour ${name}.` : 'Bonjour.'
  if (hour >= 12 && hour < 18) return name ? `Bon après-midi ${name}.` : 'Bon après-midi.'
  if (hour >= 18 && hour < 23) return name ? `Bonsoir ${name}.` : 'Bonsoir.'
  return name ? `Encore debout, ${name}${NARROW_SPACE}?` : `Encore debout${NARROW_SPACE}?`
}

// Temps (en ms) jusqu'à la prochaine heure pile, où la salutation peut changer.
export function msUntilNextHour(date: Date): number {
  const next = new Date(date)
  next.setHours(date.getHours() + 1, 0, 0, 0)
  return next.getTime() - date.getTime()
}
