// Historique de navigation : les pages visitées, enregistrées par le main
// (src/main/history.ts), proposées par la palette et listées par la page
// historique (Ctrl+H).

// Identifiant d'une page de l'historique.
export type HistoryEntryId = number

// Une page visitée. Une page n'apparaît qu'une fois, quel que soit le nombre
// de visites.
export interface HistoryEntry {
  id: HistoryEntryId
  url: string
  // Titre de la page ; vide si elle n'en a pas (encore).
  title: string
  // Adresse de l'icône du site (http, https ou data), null si elle n'est pas connue.
  favicon: string | null
  visitCount: number
  // Date de la dernière visite, en millisecondes depuis 1970.
  lastVisit: number
}

// Position dans la liste de la page historique : la dernière entrée déjà
// affichée. La suite est chargée à partir de là, au fil du défilement.
export interface HistoryCursor {
  lastVisit: number
  id: HistoryEntryId
}

// Demande d'une portion de la liste : les pages dont l'adresse ou le titre
// contient le texte (toutes si vide), visitées avant le curseur (null : depuis
// le début), de la plus récente à la plus ancienne.
export interface HistoryListQuery {
  text: string
  after: HistoryCursor | null
}

export interface HistoryList {
  entries: HistoryEntry[]
  // Vrai s'il reste des pages plus anciennes à charger.
  hasMore: boolean
}

// Période effacée par « Effacer l'historique » : la dernière heure,
// aujourd'hui (depuis minuit) ou tout.
export type HistoryClearPeriod = 'hour' | 'today' | 'all'
