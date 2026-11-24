// Résultats de la palette pour un texte saisi : l'adresse à ouvrir, la
// recherche web, les onglets ouverts et les commandes du registre, classés par
// pertinence. Ce module ne fait que calculer la liste ; palette.ts l'affiche.

import { formatAddress, resolveAddress, searchUrl, SEARCH_ENGINE_NAME } from '../shared/address'
import { COMMANDS, type CommandId } from '../shared/commands'
import type { TabId, TabState, TabsState } from '../shared/ipc'
import { formatShortcut } from '../shared/shortcuts'
import { fold, fuzzyMatch } from './fuzzy'

// Ce que fait un résultat quand on le choisit.
export type PaletteAction =
  | { type: 'command'; id: CommandId }
  | { type: 'tab'; tabId: TabId }
  // Adresse ou recherche : ouverte dans l'onglet actif, ou dans un nouvel onglet (Alt+Entrée).
  | { type: 'url'; url: string }

export interface PaletteResult {
  action: PaletteAction
  // Caractère de la police d'icônes, remplacé par le favicon s'il y en a un.
  icon: string
  favicon: string | null
  title: string
  // Positions des lettres du titre trouvées par la recherche, à surligner.
  matches: readonly number[]
  // Précision affichée après le titre (adresse d'un onglet, moteur de recherche…).
  detail: string
  // Étiquette à droite : touches du raccourci d'une commande, ou type de résultat.
  shortcut: readonly string[]
  badge: string
}

// Icônes Segoe Fluent Icons des commandes. TypeScript exige une icône par
// commande du registre.
const COMMAND_ICONS: Readonly<Record<CommandId, string>> = {
  'tab.new': '',
  'tab.close': '',
  'tab.activate': '',
  'tab.next': '',
  'tab.previous': '',
  'tab.move': '',
  'navigation.go': '',
  'navigation.back': '',
  'navigation.forward': '',
  'navigation.reload': '',
  'navigation.stop': '',
  'palette.open': '',
  'palette.openAddress': '',
  'theme.toggle': '',
  'theme.system': ''
}
const ICON_GLOBE = ''
const ICON_SEARCH = ''

// Classement : l'adresse saisie passe en tête ; un onglet ou une commande
// passe devant la recherche web si le texte s'y retrouve d'un seul tenant
// (score ≥ 0,75), derrière s'il n'y est qu'éparpillé lettre par lettre.
const SCORE_ADDRESS = 2
const SCORE_SEARCH = 0.6

// Nombre maximal de résultats : la liste reste courte et rapide à afficher.
const MAX_RESULTS = 50

// Une commande n'est proposée que si elle peut agir maintenant : pas de « Page
// précédente » sans historique, ni de « Fermer l'onglet » sans onglet.
function isAvailable(id: CommandId, state: TabsState, active: TabState | undefined): boolean {
  switch (id) {
    case 'tab.close':
      return active !== undefined
    case 'tab.next':
    case 'tab.previous':
      return state.tabs.length > 1
    case 'navigation.back':
      return active?.canGoBack ?? false
    case 'navigation.forward':
      return active?.canGoForward ?? false
    case 'navigation.reload':
      return active !== undefined && active.url !== '' && !active.isLoading
    case 'navigation.stop':
      return active?.isLoading ?? false
    default:
      return true
  }
}

function commandResult(id: CommandId, matches: readonly number[] = []): PaletteResult {
  const { label, shortcuts } = COMMANDS[id]
  const shortcut = shortcuts[0]
  return {
    action: { type: 'command', id },
    icon: COMMAND_ICONS[id],
    favicon: null,
    title: label,
    matches,
    detail: '',
    shortcut: shortcut ? formatShortcut(shortcut).split('+') : [],
    badge: ''
  }
}

function tabResult(tab: TabState, matches: readonly number[] = []): PaletteResult {
  return {
    action: { type: 'tab', tabId: tab.id },
    icon: ICON_GLOBE,
    favicon: tab.favicon,
    title: tab.title,
    matches,
    detail: formatAddress(tab.url),
    shortcut: [],
    badge: 'Onglet'
  }
}

// Ne garde que les positions qui tombent dans le titre (les suivantes
// correspondent aux mots-clés ou à l'adresse cherchés avec lui).
function titleMatches(positions: readonly number[], title: string): number[] {
  return positions.filter((position) => position < title.length)
}

export function buildResults(query: string, state: TabsState): PaletteResult[] {
  const active = state.tabs.find(({ id }) => id === state.activeTabId)
  // L'onglet actif n'est pas proposé : on y est déjà.
  const otherTabs = state.tabs.filter((tab) => tab !== active)
  const commandIds = (Object.keys(COMMANDS) as CommandId[]).filter(
    (id) => !COMMANDS[id].hiddenInPalette && isAvailable(id, state, active)
  )

  const text = query.trim()
  // Sans texte : les onglets ouverts, puis les commandes.
  if (text === '') {
    return [
      ...otherTabs.map((tab) => tabResult(tab)),
      ...commandIds.map((id) => commandResult(id))
    ].slice(0, MAX_RESULTS)
  }

  const scored: { result: PaletteResult; score: number }[] = []

  // L'adresse, si le texte en est une, et toujours la recherche web.
  const search = searchUrl(text)
  const address = resolveAddress(text)
  if (address !== null && address !== search) {
    scored.push({
      score: SCORE_ADDRESS,
      result: {
        action: { type: 'url', url: address },
        icon: ICON_GLOBE,
        favicon: null,
        title: formatAddress(address),
        matches: [],
        detail: "Ouvrir l'adresse",
        shortcut: [],
        badge: ''
      }
    })
  }
  scored.push({
    score: SCORE_SEARCH,
    result: {
      action: { type: 'url', url: search },
      icon: ICON_SEARCH,
      favicon: null,
      title: text,
      matches: [],
      detail: `Rechercher sur ${SEARCH_ENGINE_NAME}`,
      shortcut: [],
      badge: ''
    }
  })

  // Les onglets par titre et adresse, les commandes par libellé et mots-clés.
  const folded = fold(text)
  for (const tab of otherTabs) {
    const match = fuzzyMatch(folded, `${tab.title} ${formatAddress(tab.url)}`)
    if (match) {
      scored.push({
        score: match.score,
        result: tabResult(tab, titleMatches(match.positions, tab.title))
      })
    }
  }
  for (const id of commandIds) {
    const { label, keywords } = COMMANDS[id]
    const match = fuzzyMatch(folded, [label, ...keywords].join(' '))
    if (match) {
      scored.push({
        score: match.score,
        result: commandResult(id, titleMatches(match.positions, label))
      })
    }
  }

  // Tri stable : à score égal, l'ordre ci-dessus est conservé.
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS)
    .map(({ result }) => result)
}
