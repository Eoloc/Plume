// Ce qui a changé dans les onglets d'un espace entre deux états du main, pour
// choisir l'animation de la barre (tab-bar.ts, PLU-83) : un onglet qui
// apparaît vient-il d'être rouvert (Ctrl+Maj+T) ? un onglet qui disparaît
// a-t-il été fermé ou archivé ? Le main ne le dit pas directement ; ses
// listes d'onglets fermés et archivés suffisent à le retrouver.

// Ce que la comparaison regarde dans l'état des onglets (TabsState,
// src/shared/ipc.ts), où un onglet est désigné par son identifiant (TabId).
type TabId = number
export interface TabsSnapshot {
  tabs: readonly { id: TabId }[]
  closedTabs: readonly { id: TabId }[]
  archivedTabIds: readonly TabId[]
}

export interface TabChanges {
  // Onglets apparus, dans l'ordre de la barre.
  opened: TabId[]
  // Vrai si les onglets apparus ont été rouverts : autant d'onglets fermés
  // ont quitté la liste de ceux qu'on peut rouvrir.
  isReopen: boolean
  // Onglets disparus, dans l'ordre de la barre, et parmi eux ceux archivés.
  removed: TabId[]
  archived: Set<TabId>
}

// previous et next : deux états successifs du même espace.
export function tabChanges(previous: TabsSnapshot, next: TabsSnapshot): TabChanges {
  const before = new Set(previous.tabs.map(({ id }) => id))
  const after = new Set(next.tabs.map(({ id }) => id))
  const opened = next.tabs.filter(({ id }) => !before.has(id)).map(({ id }) => id)
  const removed = previous.tabs.filter(({ id }) => !after.has(id)).map(({ id }) => id)

  // Un onglet rouvert retire son entrée des onglets fermés ; un onglet fermé
  // en ajoute une, et la plus ancienne peut alors tomber de la liste : on ne
  // compte que les entrées retirées sans qu'aucun onglet ne soit fermé.
  const stillClosed = new Set(next.closedTabs.map(({ id }) => id))
  const reopenedCount = previous.closedTabs.filter(({ id }) => !stillClosed.has(id)).length
  const isReopen = opened.length > 0 && removed.length === 0 && reopenedCount >= opened.length

  const archivedIds = new Set(next.archivedTabIds)
  const archived = new Set(removed.filter((id) => archivedIds.has(id)))
  return { opened, isReopen, removed, archived }
}
