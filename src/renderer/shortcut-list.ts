// Liste de tous les raccourcis de Plume (PLU-117), partie calcul : les
// commandes du registre (src/shared/commands.ts) qui ont un raccourci,
// rangées par thème, et la recherche par nom ou par touche. Rien n'est écrit à
// la main : une nouvelle commande avec un raccourci y apparaît d'elle-même.
// Seuls les gestes à la souris et au pavé tactile, qui ne sont pas des
// raccourcis du registre, sont écrits ici. settings-shortcuts.ts affiche le tout.
//
// Uniquement les raccourcis du système où tourne Plume, jamais les deux.

import { commandShortcuts, COMMANDS, type CommandId } from '../shared/commands.ts'
import { fold } from '../shared/fold.ts'
import { keyName, shortcutKeys, type Shortcut } from '../shared/shortcuts.ts'
import { fuzzyMatch } from './fuzzy.ts'

// Thèmes, dans l'ordre d'affichage.
const THEMES = {
  tabs: 'Onglets',
  spaces: 'Espaces et profils',
  navigation: 'Navigation',
  library: 'Historique, favoris et téléchargements',
  page: 'Page et zoom',
  window: 'Fenêtre et paramètres',
  palette: 'Palette et recherche',
  mail: 'Plume Mail',
  notes: 'Notes',
  tasks: 'Tâches',
  media: 'Lecteur et réunions'
} as const

type Theme = keyof typeof THEMES

// Début de l'identifiant d'une commande : « tab » pour tab.new.
type CommandFamily = CommandId extends `${infer Family}.${string}` ? Family : never

// Thème de chaque famille de commandes. Une nouvelle famille sans thème est
// refusée à la compilation : aucun raccourci ne peut manquer à la liste.
const FAMILY_THEMES: Readonly<Record<CommandFamily, Theme>> = {
  tab: 'tabs',
  split: 'tabs',
  archive: 'tabs',
  sleep: 'tabs',
  space: 'spaces',
  profile: 'spaces',
  navigation: 'navigation',
  preview: 'navigation',
  history: 'library',
  bookmark: 'library',
  import: 'library',
  download: 'library',
  page: 'page',
  find: 'page',
  zoom: 'page',
  devtools: 'page',
  permissions: 'page',
  adblock: 'page',
  passwords: 'page',
  extensions: 'page',
  window: 'window',
  bar: 'window',
  settings: 'window',
  shortcuts: 'window',
  dayOpening: 'window',
  app: 'window',
  apps: 'window',
  update: 'window',
  theme: 'window',
  windowControls: 'window',
  session: 'window',
  trackpad: 'window',
  defaultBrowser: 'window',
  palette: 'palette',
  search: 'palette',
  mail: 'mail',
  notes: 'notes',
  tasks: 'tasks',
  media: 'media'
}

export interface ShortcutRow {
  id: CommandId
  label: string
  // Raccourcis de la commande, chacun touche par touche ; le premier est celui
  // que montrent la palette et les infobulles.
  shortcuts: string[][]
}

export interface ShortcutGroup {
  title: string
  rows: ShortcutRow[]
}

// Raccourcis à montrer. Certains sont déclarés deux fois, avec et sans Maj,
// parce que leur caractère demande Maj sur certains claviers (« + », « / » en
// AZERTY) : c'est le même geste, écrit une seule fois.
function shownShortcuts(id: CommandId, isMac: boolean): Shortcut[] {
  const all = commandShortcuts(id, isMac)
  return all.filter(
    (shortcut) =>
      !shortcut.includes('Shift+') || !all.includes(shortcut.replace('Shift+', '') as Shortcut)
  )
}

// Commandes qui ont un raccourci sur ce système, par thème.
export function shortcutGroups(isMac: boolean): ShortcutGroup[] {
  const rows = new Map<Theme, ShortcutRow[]>()
  for (const id of Object.keys(COMMANDS) as CommandId[]) {
    const { label, macOnly } = COMMANDS[id]
    const shortcuts = shownShortcuts(id, isMac)
    if (shortcuts.length === 0 || (macOnly && !isMac)) continue
    const theme = FAMILY_THEMES[id.slice(0, id.indexOf('.')) as CommandFamily]
    const row = { id, label, shortcuts: shortcuts.map((shortcut) => shortcutKeys(shortcut, isMac)) }
    rows.set(theme, [...(rows.get(theme) ?? []), row])
  }
  return (Object.keys(THEMES) as Theme[]).flatMap((theme) => {
    const themeRows = rows.get(theme)
    return themeRows ? [{ title: THEMES[theme], rows: themeRows }] : []
  })
}

// Autres façons d'écrire une touche dans la recherche, selon le nom affiché.
const KEY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  '⌘': ['cmd', 'command', 'commande'],
  '⌃': ['ctrl', 'control', 'controle'],
  '⌥': ['alt', 'option'],
  '⇧': ['maj', 'shift', 'majuscule'],
  '⇥': ['tab'],
  '⇞': ['pg prec'],
  '⇟': ['pg suiv'],
  ctrl: ['control', 'controle'],
  maj: ['shift', 'majuscule'],
  '←': ['fleche', 'gauche'],
  '→': ['fleche', 'droite'],
  '↑': ['fleche', 'haut'],
  '↓': ['fleche', 'bas']
}

// Touches écrites dans la recherche : « ctrl+maj » → ctrl, maj ; « ⌘K » → ⌘, k ;
// « ctrl++ » → ctrl, +.
function searchedKeys(text: string): string[] {
  const keys = text
    .replace(/[⌘⌃⌥⇧⇥⇞⇟←→↑↓]/g, ' $& ')
    .split(/[\s+]+/)
    .filter((key) => key !== '')
  if (/(^|\+)\s*\+$/.test(text)) keys.push('+')
  return keys
}

// Vrai si la touche affichée est celle qu'on cherche. Une lettre seule est une
// touche précise ; à partir de deux, le début du nom suffit (« ct »).
function isKey(shown: string, searched: string): boolean {
  const name = fold(shown)
  if (name === searched) return true
  if (searched.length < 2) return false
  return [name, ...(KEY_ALIASES[name] ?? [])].some((alias) =>
    alias.split(' ').some((word) => word.startsWith(searched))
  )
}

// En dessous, le nom n'a été retrouvé que lettre par lettre (fuzzy.ts) : gardé
// seulement si rien ne répond mieux.
const GOOD_SCORE = 0.6

// Raccourcis dont le nom ou les touches répondent au texte, dans l'ordre de la
// liste ; un thème sans résultat disparaît.
export function searchShortcuts(
  groups: readonly ShortcutGroup[],
  query: string
): readonly ShortcutGroup[] {
  const text = fold(query.trim())
  if (text === '') return groups
  const keys = searchedKeys(text)
  const hasKeys = ({ shortcuts }: ShortcutRow): boolean =>
    keys.length > 0 &&
    shortcuts.some((shown) => keys.every((key) => shown.some((name) => isKey(name, key))))

  // Un seul caractère est d'abord une touche : « k » ne montre pas tous les
  // noms qui contiennent un k.
  const isOneKey = text.length === 1 && groups.some(({ rows }) => rows.some(hasKeys))
  const score = (row: ShortcutRow): number => {
    if (hasKeys(row)) return 1
    if (isOneKey) return 0
    return fuzzyMatch(text, row.label)?.score ?? 0
  }
  const scores = new Map(groups.flatMap(({ rows }) => rows.map((row) => [row, score(row)])))
  const isGood = [...scores.values()].some((value) => value >= GOOD_SCORE)
  const isShown = (row: ShortcutRow): boolean =>
    (scores.get(row) ?? 0) >= (isGood ? GOOD_SCORE : Number.MIN_VALUE)
  return groups.flatMap(({ title, rows }) => {
    const found = rows.filter(isShown)
    return found.length > 0 ? [{ title, rows: found }] : []
  })
}

export interface Gesture {
  // Ce que fait le geste.
  label: string
  // Touche à tenir pendant le geste, déjà écrite pour ce système.
  key?: string
  // Le geste lui-même.
  gesture: string
}

// Gestes à la souris et au pavé tactile, écrits pour ce système. Texte relu
// par Alexandre : à compléter ici quand un geste s'ajoute à Plume.
export function gestures(isMac: boolean): Gesture[] {
  const primary = keyName('CmdOrCtrl', isMac)
  const shift = keyName('Shift', isMac)
  return [
    { label: 'Changer d’espace', gesture: 'glisser à deux doigts sur les onglets' },
    { label: 'Changer de profil', gesture: 'glisser à deux doigts sur le nom du profil' },
    { label: 'Fermer un onglet', gesture: 'clic du milieu sur l’onglet' },
    {
      label: 'Ouvrir un favori dans un nouvel onglet',
      key: primary,
      gesture: 'clic, ou clic du milieu'
    },
    {
      label: 'Ouvrir un lien dans un nouvel onglet',
      key: primary,
      gesture: 'clic, ou clic du milieu'
    },
    { label: 'Voir l’aperçu d’un lien', key: shift, gesture: 'clic sur le lien' },
    // Sous macOS, Chromium ne zoome pas avec la molette.
    ...(isMac ? [] : [{ label: 'Zoomer la page', key: primary, gesture: 'molette' }]),
    { label: 'Vue partagée', gesture: 'glisser un onglet sur un côté de la page' },
    {
      label: 'Note rapide',
      gesture: 'souris arrêtée dans le coin en bas à droite de la page, puis clic'
    },
    {
      label: 'Écrire à côté de la page',
      gesture: 'glisser la note rapide sur un bord de la page, par son ciel'
    },
    {
      label: 'Envoyer un onglet vers un autre espace',
      gesture: 'le glisser sur la pastille de l’espace'
    },
    {
      label: 'Régler le volume d’un onglet',
      gesture: isMac ? 'défiler sur son haut-parleur' : 'molette sur son haut-parleur'
    },
    { label: 'Largeur d’origine de la barre', gesture: 'double-clic sur son bord' }
  ]
}
