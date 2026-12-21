// Envoi d'un onglet vers un autre espace (PLU-106) : la liste d'onglets de
// l'espace de départ et celle de l'espace d'arrivée, sans rien d'Electron.
// src/main/tabs.ts s'en sert pour déplacer l'onglet lui-même (sa page, sa
// WebContentsView) d'un espace à l'autre ; ce module décide seulement de sa
// nouvelle place, de la vue partagée qu'il quitte et de l'onglet qui le
// remplace dans l'espace de départ. Sans import de valeur : les tests le
// chargent directement avec Node (npm test).

import type { TabId } from './ipc'
import type { SpaceId } from './spaces'

// Onglets d'un espace, tels que les garde le gestionnaire d'onglets.
export interface TransferGroup<Tab extends { id: TabId }> {
  tabs: Tab[]
  activeTabId: TabId | null
  splits: { tabIds: [TabId, TabId]; ratio: number }[]
}

export interface TransferOptions<Tab> {
  // Vrai : les deux onglets de la vue partagée de l'onglet partent ensemble,
  // toujours côte à côte (le cadre de la vue partagée glissé sur une
  // pastille). Faux : l'onglet quitte sa vue partagée, l'autre reste.
  withSplit: boolean
  // On suit l'onglet : il devient l'onglet actif de l'espace d'arrivée.
  follow: boolean
  isPinned: (tab: Tab) => boolean
  openerId: (tab: Tab) => TabId | null
}

// Déplace l'onglet `id` (et l'autre onglet de sa vue partagée avec
// withSplit) de `from` vers `to`. Les objets onglets sont déplacés tels
// quels : la même page, sans rien recharger. Dans l'espace d'arrivée, un
// onglet épinglé arrive en dernier des épinglés, un autre en tête des
// onglets non épinglés (juste sous les épinglés). Il n'y devient l'onglet
// actif que si on le suit, ou si l'espace n'en avait pas.
//
// Dans l'espace de départ, l'onglet actif envoyé est remplacé comme à sa
// fermeture (src/main/tabs.ts, close) : l'autre onglet de sa vue partagée,
// sinon l'onglet qui l'a ouvert, sinon celui qui prend sa place, sinon le
// précédent ; null s'il n'en reste aucun (état vide).
//
// Renvoie les onglets déplacés, dans leur ordre ; null si rien ne bouge
// (onglet absent de `from`, ou même espace).
export function transferTabs<Tab extends { id: TabId }>(
  from: TransferGroup<Tab>,
  to: TransferGroup<Tab>,
  id: TabId,
  options: TransferOptions<Tab>
): Tab[] | null {
  if (from === to) return null
  const index = from.tabs.findIndex((tab) => tab.id === id)
  const tab = from.tabs[index]
  if (!tab) return null

  const split = from.splits.find(({ tabIds }) => tabIds.includes(id))
  if (split) from.splits.splice(from.splits.indexOf(split), 1)
  const moved =
    options.withSplit && split
      ? from.tabs.filter((other) => split.tabIds.includes(other.id))
      : [tab]
  const movedIds = new Set(moved.map((other) => other.id))
  // Seule une vue partagée qui part en entier la suit.
  if (options.withSplit && split) to.splits.push(split)

  if (from.activeTabId !== null && movedIds.has(from.activeTabId)) {
    const remaining = (other: Tab | undefined): Tab | undefined =>
      other && !movedIds.has(other.id) ? other : undefined
    const partnerId = split?.tabIds.find((other) => other !== id)
    const openerId = options.openerId(tab)
    const next =
      remaining(from.tabs.find((other) => other.id === partnerId)) ??
      remaining(from.tabs.find((other) => other.id === openerId)) ??
      from.tabs.slice(index + 1).find((other) => !movedIds.has(other.id)) ??
      from.tabs
        .slice(0, index)
        .reverse()
        .find((other) => !movedIds.has(other.id))
    from.activeTabId = next?.id ?? null
  }
  for (const other of moved) from.tabs.splice(from.tabs.indexOf(other), 1)

  const pinnedCount = to.tabs.filter(options.isPinned).length
  // Un onglet épinglé reste épinglé : en dernier des épinglés. Les autres en
  // tête des onglets non épinglés : la même place dans les deux cas.
  to.tabs.splice(pinnedCount, 0, ...moved)
  if (options.follow || to.activeTabId === null) to.activeTabId = id
  return moved
}

// Argument de la commande tab.sendToSpace (src/shared/commands.ts) : de quoi
// le vérifier côté main, l'interface n'étant pas crue sur parole. Le
// gestionnaire d'onglets vérifie ensuite que l'onglet et l'espace existent.
export interface TabSendArg {
  // Par défaut, l'onglet choisi à l'ouverture de la palette, sinon l'onglet actif.
  id?: TabId
  spaceId: SpaceId
  go?: boolean
  split?: boolean
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0
}

function isOptionalBoolean(value: unknown): value is boolean | undefined {
  return value === undefined || typeof value === 'boolean'
}

export function isTabSendArg(arg: unknown): arg is TabSendArg {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, spaceId, go, split } = arg as Record<string, unknown>
  return (
    (id === undefined || isPositiveInteger(id)) &&
    isPositiveInteger(spaceId) &&
    isOptionalBoolean(go) &&
    isOptionalBoolean(split)
  )
}
