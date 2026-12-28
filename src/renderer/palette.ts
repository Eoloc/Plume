// Palette de commandes : point d'entrée de la page palette.html, affichée par
// le main dans sa propre vue, au-dessus des pages. Elle sert aussi de barre
// d'adresse. Tout se fait au clavier :
// - ↑ ↓ (ou Tab, Maj+Tab) : choisir un résultat ;
// - Entrée : le lancer ; une adresse, une recherche ou un favori s'ouvre
//   dans un nouvel onglet (ou dans l'onglet actuel, selon le réglage),
//   Ctrl+Entrée (Cmd+Entrée sous macOS) fait l'inverse, Alt+Entrée ouvre
//   toujours un nouvel onglet (palette-target.ts, PLU-92) ;
// - Échap : fermer.
// Sur les couleurs de l'espace ou du profil (PLU-108), elle affiche une grille
// de pastilles (color-grid.ts) : les quatre flèches s'y déplacent, et la
// fenêtre montre aussitôt la couleur choisie ; Échap rend celle d'avant.
// Ouverte par Ctrl+T, elle ouvre toujours un nouvel onglet ; ouverte sur une
// liste de choix, elle n'affiche que ses commandes ; ouverte pour renommer
// un favori (ou un dossier) ou changer son adresse, elle part de son nom ou
// de son adresse, et Entrée enregistre le texte saisi.
// Ouverte sur les dossiers de favoris, Entrée ouvre tous ceux du dossier
// choisi. Ouverte sur les
// onglets archivés, elle n'affiche qu'eux : Entrée ou un clic en rouvre un.
// Ouverte sur les espaces du profil affiché, elle les affiche avec leur
// raccourci ; ouverte pour un nouvel espace (ou un nouveau profil), Entrée le
// crée avec le nom saisi, puis elle propose sa couleur ; ouverte pour
// renommer l'espace (ou le profil), elle part de son nom. Ouverte sur
// l'import depuis un autre navigateur, elle demande au main les profils
// trouvés sur le PC et les affiche dès sa réponse (de même pour ranger les
// favoris importés dans la grille). Ouverte sur les mots de
// passe du site (icône clé de l'adresse), elle propose de remplir la page
// avec un de ses comptes ou de copier son mot de passe.
// Les pages de l'historique qui contiennent le texte saisi sont demandées au
// main à chaque frappe ; elles s'ajoutent à la liste dès sa réponse.
//
// Mouvement (PLU-84, docs/DA.md) : la palette descend de l'adresse de la
// barre (du centre si la barre est masquée), ses résultats arrivent en
// cascade à l'ouverture seulement, le fond du résultat choisi glisse d'une
// ligne à l'autre, et elle repart vite vers le haut. Le champ garde le
// clavier d'une ouverture à l'autre : ce qui est tapé juste après Ctrl+K,
// avant que la palette ait reçu la demande d'ouverture, n'est pas perdu.

import { appUrl } from '../shared/apps'
import type { ArchivedTab } from '../shared/archive'
import {
  findBookmarkNode,
  gridSiteGroups,
  isBookmarkFolder,
  listBookmarks,
  listFolders,
  type BookmarkId,
  type BookmarksState
} from '../shared/bookmarks'
import type { ImportSource } from '../shared/browser-import'
import type { Download } from '../shared/downloads'
import type { HistoryEntry } from '../shared/history'
import type { ExtensionsState } from '../shared/extensions'
import type { MailAccountsState } from '../shared/mail'
import type { PasswordsState } from '../shared/passwords'
import type { FrameState, PaletteMode, PaletteRequest, TabState, TabsState } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import type { CustomColor } from '../shared/custom-color'
import { DEFAULT_SETTINGS, type Settings } from '../shared/settings'
import { SPACE_COLORS, type SpaceColorId } from '../shared/space-colors'
import {
  buildResults,
  isColorMenu,
  isCustomColor,
  resultColor,
  splitCandidates,
  suggestsPages,
  tidyCandidates,
  type BookmarkLists,
  type PaletteResult
} from './palette-results'
import {
  createColorPreview,
  createCustomSwatch,
  createNamedSwatch,
  renderColorFamilies
} from './color-grid'
import { createIcon } from './icons'
import { searchColors, verticalNeighbor } from './palette-colors'
import { keptIndex } from './palette-ranking'
import { openTarget, type OpenTarget } from './palette-target'
import { IS_MAC } from './platform'

const PLACEHOLDERS: Readonly<Record<PaletteMode, string>> = {
  search: 'Rechercher, saisir une adresse ou une commande',
  address: 'Saisir une adresse ou rechercher',
  newTab: 'Nouvel onglet : saisir une adresse ou rechercher',
  tabPosition: 'Position des onglets',
  spaceColor: 'Couleur de l’espace',
  profileColor: 'Couleur du profil',
  theme: 'Thème',
  windowControlsStyle: 'Style des contrôles de fenêtre',
  searchEngine: 'Moteur de recherche',
  historyClear: 'Effacer l’historique : choisir la période',
  bookmarkTitle: 'Nom du favori (vide : nom du site)',
  bookmarkUrl: 'Adresse du favori',
  bookmarkFolders: 'Ouvrir tous les favoris du dossier…',
  bookmarkPinFolders: 'Ajouter le dossier à la grille…',
  gridSites: 'Ranger la grille par site : choisir ce qui devient un dossier',
  splitWith: 'Diviser la vue avec…',
  archivedTabs: 'Onglets archivés',
  sleepDelay: 'Mettre en veille les onglets inactifs après…',
  tidyDelay: 'Ranger les onglets en veille après…',
  spaceProtection: 'Protection de l’espace : ses onglets inactifs…',
  adblockLevel: 'Niveau du bloqueur de publicités',
  devToolsDock: 'Position des outils de développement',
  mailGrouping: 'Plume Mail : regrouper les conversations…',
  mailRemoteImages: 'Plume Mail : afficher les images distantes…',
  spaces: 'Aller à l’espace…',
  spaceNew: 'Nouvel espace : saisir son nom',
  spaceName: 'Nom de l’espace',
  spaceMove: 'Déplacer l’espace vers le profil…',
  tabSpace: 'Envoyer l’onglet vers l’espace… (Maj : y aller)',
  profiles: 'Aller au profil…',
  profileNew: 'Nouveau profil : saisir son nom',
  profileName: 'Nom du profil',
  importSources: 'Importer depuis un autre navigateur',
  tidySources: 'Ranger les favoris importés : choisir le navigateur',
  sitePasswords: 'Mots de passe de ce site',
  extensionInstall: 'Coller l’adresse d’une extension du Chrome Web Store',
  paletteEnter: 'Entrée dans la barre d’adresse ouvre…',
  mailAccounts: 'Plume Mail : retirer le compte…'
}

// Renommer un dossier de favoris : il garde toujours un nom.
const FOLDER_NAME_PLACEHOLDER = 'Nom du dossier'

// « Onglets archivés » sans aucun onglet archivé.
const NO_ARCHIVED_TABS_PLACEHOLDER =
  'Pas d’onglet archivé : « Nettoyer les onglets » range ceux qui ne servent plus'

// Import depuis un autre navigateur, le temps que le main cherche les profils,
// puis s'il n'en a trouvé aucun.
const IMPORT_SEARCHING_PLACEHOLDER = 'Recherche des navigateurs installés…'
const NO_IMPORT_SOURCES_PLACEHOLDER = 'Rien à importer : Plume cherche Chrome, Edge, Brave et Arc'
// Ranger les favoris importés, sans navigateur dont des favoris sont dans la grille.
const NO_TIDY_SOURCES_PLACEHOLDER =
  'Rien à ranger : aucun favori de la grille ne vient d’un navigateur installé'

// « Ranger la grille par site » sans site qui ait assez de favoris dans la grille.
const NO_GRID_SITES_PLACEHOLDER =
  'Rien à regrouper : aucun site n’a encore trois favoris dans la grille'

// « Diviser la vue avec… » sans autre onglet à afficher à côté.
const NO_SPLIT_TABS_PLACEHOLDER = 'Pas d’autre onglet à poser à côté'

// Contenus où l'on tape une adresse ou une recherche : un texte tapé avant
// que la palette ait reçu la demande d'ouverture y est gardé.
const TYPING_MODES: ReadonlySet<PaletteMode> = new Set(['search', 'address', 'newTab'])
// Résultats qui arrivent l'un après l'autre à l'ouverture : 8 au plus, les
// suivants arrivent avec le 8e (docs/DA.md, --cascade).
const MAX_CASCADE = 8
// Largeur de départ de la palette qui descend de l'adresse : au moins cette
// part de sa largeur, assez pour qu'on la voie grandir.
const MIN_ENTER_SCALE = 0.3

// Pied de la palette : où Entrée et Ctrl+Entrée ouvrent une adresse.
const TARGET_LABELS: Readonly<Record<OpenTarget, string>> = {
  newTab: 'nouvel onglet',
  current: 'cet onglet'
}

// Jetons du mouvement, lus au moment d'animer : en mouvements réduits, ils
// deviennent des fondus de 100 ms sans déplacement (tokens.css).
interface Motion {
  reduced: boolean
  pose: string
  envol: string
  ressort: string
  court: number
  moyen: number
  moyenSortie: number
  cascade: number
  glisseCourt: number
  glisseMoyen: number
  enterScale: number
}

function readMotion(): Motion {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string): string => style.getPropertyValue(name).trim()
  const number = (name: string): number => parseFloat(value(name)) || 0
  return {
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    pose: value('--ease-pose'),
    envol: value('--ease-envol'),
    ressort: value('--ease-ressort'),
    court: number('--duree-court'),
    moyen: number('--duree-moyen'),
    moyenSortie: number('--duree-moyen-sortie'),
    cascade: number('--cascade'),
    glisseCourt: number('--glisse-court'),
    glisseMoyen: number('--glisse-moyen'),
    enterScale: number('--palette-enter-scale') || 1
  }
}

// Titre avec les lettres trouvées surlignées. Le titre d'un onglet vient de la
// page web : il n'est jamais interprété comme du HTML (textContent seulement).
function renderTitle(title: string, matches: readonly number[]): HTMLElement {
  const element = document.createElement('span')
  element.className = 'palette-result__title'
  const matched = new Set(matches)
  let index = 0
  while (index < title.length) {
    const isMatch = matched.has(index)
    let end = index + 1
    while (end < title.length && matched.has(end) === isMatch) end++
    const text = title.slice(index, end)
    if (isMatch) {
      const mark = document.createElement('mark')
      mark.textContent = text
      element.append(mark)
    } else {
      element.append(text)
    }
    index = end
  }
  return element
}

function renderResult(result: PaletteResult, index: number): HTMLElement {
  const row = document.createElement('div')
  row.className = 'palette-result'
  row.id = `palette-result-${String(index)}`
  row.setAttribute('role', 'option')
  row.dataset['index'] = String(index)

  const icon = document.createElement('span')
  icon.className = 'palette-result__icon'
  icon.setAttribute('aria-hidden', 'true')
  if (result.iconColor) icon.style.color = result.iconColor
  if (result.favicon) {
    // Comme dans la barre d'onglets : l'icône du site remplace l'icône par
    // défaut une fois chargée, sinon l'icône par défaut reste.
    icon.append(createIcon(result.icon))
    const favicon = document.createElement('img')
    favicon.className = 'palette-result__favicon'
    favicon.alt = ''
    favicon.referrerPolicy = 'no-referrer'
    favicon.src = result.favicon
    // Déjà en cache (la barre d'onglets l'affiche) : tout de suite, sans clignotement.
    if (favicon.complete && favicon.naturalWidth > 0) {
      icon.replaceChildren(favicon)
    } else {
      favicon.addEventListener('load', () => {
        icon.replaceChildren(favicon)
      })
    }
  } else {
    icon.append(createIcon(result.icon))
  }

  const text = document.createElement('span')
  text.className = 'palette-result__text'
  text.append(renderTitle(result.title, result.matches))
  if (result.detail !== '') {
    const detail = document.createElement('span')
    detail.className = 'palette-result__detail'
    detail.textContent = result.detail
    text.append(detail)
  }
  row.append(icon, text)

  if (result.shortcut.length > 0) {
    const shortcut = document.createElement('span')
    shortcut.className = 'palette-result__shortcut'
    for (const key of result.shortcut) {
      const kbd = document.createElement('kbd')
      kbd.textContent = key
      shortcut.append(kbd)
    }
    row.append(shortcut)
  } else if (result.badge !== '') {
    const badge = document.createElement('span')
    badge.className = 'palette-result__badge'
    badge.textContent = result.badge
    row.append(badge)
  }
  return row
}

// Case de la grille de couleurs : la pastille et son nom. La couleur en vigueur
// est entourée d'un anneau.
function renderColor(color: SpaceColorId, isCurrent: boolean, index: number): HTMLElement {
  return colorCell(SPACE_COLORS[color].name, createNamedSwatch(color), isCurrent, index)
}

// Dernière case de la première rangée (PLU-118) : elle ouvre le cercle de
// couleurs. current : la couleur personnalisée en vigueur, s'il y en a une.
function renderCustomColor(current: CustomColor | null, index: number): HTMLElement {
  const cell = colorCell(
    'Couleur personnalisée…',
    createCustomSwatch(current),
    current !== null,
    index
  )
  cell.classList.add('palette-color--custom')
  return cell
}

function colorCell(
  name: string,
  content: readonly HTMLElement[],
  isCurrent: boolean,
  index: number
): HTMLElement {
  const cell = document.createElement('div')
  cell.className = 'palette-color'
  cell.id = `palette-result-${String(index)}`
  cell.classList.toggle('is-current', isCurrent)
  cell.setAttribute('role', 'option')
  cell.setAttribute('aria-label', isCurrent ? `${name} · couleur actuelle` : name)
  cell.dataset['index'] = String(index)
  cell.append(...content)
  return cell
}

function setupPalette(): void {
  const {
    commands,
    frame,
    tabs,
    palette,
    settings,
    history,
    bookmarks,
    archive,
    downloads,
    browserImport,
    passwords,
    extensions,
    mailAccounts
  } = window.plume

  const root = document.querySelector<HTMLElement>('#palette')
  const panel = document.querySelector<HTMLElement>('.palette__panel')
  const input = document.querySelector<HTMLInputElement>('.palette__input')
  const list = document.querySelector<HTMLElement>('.palette__results')
  const field = document.querySelector<HTMLElement>('.palette__search')
  const footerEnter = document.querySelector<HTMLElement>('[data-footer="enter"]')
  const footerEscape = document.querySelector<HTMLElement>('[data-footer="escape"]')
  const footerGridKeys = document.querySelector<HTMLElement>('[data-footer="grid-keys"]')
  const footerPrimary = document.querySelector<HTMLElement>('[data-footer="primary"]')
  const footerPrimaryKey = document.querySelector<HTMLElement>('[data-footer="primary-key"]')
  const footerPrimaryLabel = document.querySelector<HTMLElement>('[data-footer="primary-label"]')
  if (
    !root ||
    !panel ||
    !input ||
    !list ||
    !field ||
    !footerEnter ||
    !footerEscape ||
    !footerGridKeys ||
    !footerPrimary ||
    !footerPrimaryKey ||
    !footerPrimaryLabel
  ) {
    throw new Error('Éléments de la palette introuvables')
  }
  footerPrimaryKey.textContent = IS_MAC ? '⌘' : 'Ctrl'
  // Fond du résultat choisi : un seul, qui glisse d'une ligne à l'autre.
  const highlight = document.createElement('div')
  highlight.className = 'palette__highlight'
  highlight.setAttribute('aria-hidden', 'true')
  const colorPreview = createColorPreview(commands)

  let tabsState: TabsState = {
    tabs: [],
    activeTabId: null,
    closedTabs: [],
    archivedTabIds: [],
    splits: [],
    spaceId: null,
    shownApp: null,
    media: [],
    tidyNotice: null,
    sentNotice: null,
    cacheNotice: null,
    keptNotice: null,
    canTearOff: false,
    hasOtherWindow: false
  }
  let frameState: FrameState | null = null
  let settingsState: Settings | null = null
  let mode: PaletteMode = 'search'
  let bookmarksState: BookmarksState = { grid: [], folders: [] }
  // Les mêmes, à plat, avec leur dossier : recalculés à chaque changement.
  let bookmarkLists: BookmarkLists = { entries: [], folders: [], siteGroups: [] }
  let archivedState: ArchivedTab[] = []
  let downloadsState: Download[] = []
  let passwordsState: PasswordsState | null = null
  let extensionsState: ExtensionsState | null = null
  let mailState: MailAccountsState | null = null
  // Favori ou dossier à renommer, ou favori dont l'adresse change
  // (bookmarkTitle, bookmarkUrl).
  let editedId: BookmarkId | null = null
  // Profils des autres navigateurs (importSources, tidySources), demandés à
  // chaque ouverture.
  let importSources: ImportSource[] = []
  // Pages de l'historique trouvées pour le texte saisi.
  let historyEntries: readonly HistoryEntry[] = []
  // Numéro de la dernière demande à l'historique : une réponse plus ancienne,
  // arrivée en retard, est ignorée.
  let historyRequest = 0
  let results: PaletteResult[] = []
  let rows: HTMLElement[] = []
  // Grille de couleurs affichée : elle n'est refaite que si elle change.
  let gridKey = ''
  let selected = 0
  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0
  // Texte tapé pendant que la palette était fermée : juste après Ctrl+K, le
  // main lui donne le clavier avant qu'elle reçoive la demande d'ouverture.
  let earlyText = ''

  // Place le fond sous le résultat choisi ; animate : il y glisse depuis là
  // où on le voit (sinon, nouvelle liste : il y est aussitôt).
  const placeHighlight = (animate: boolean): void => {
    const row = rows[selected]
    highlight.hidden = !row
    if (!row) return
    const x = isColorMenu(mode) ? row.offsetLeft : 0
    const to = `translate(${String(x)}px, ${String(row.offsetTop)}px)`
    const from = getComputedStyle(highlight).transform
    for (const animation of highlight.getAnimations()) animation.cancel()
    highlight.style.transform = to
    const motion = readMotion()
    if (!animate || motion.reduced || from === 'none' || from === '') return
    highlight.animate([{ transform: from }, { transform: to }], {
      duration: motion.court,
      easing: motion.ressort
    })
  }

  const select = (index: number, animate = true): void => {
    if (results.length === 0) return
    // On repart de l'autre bout de la liste après le dernier résultat.
    const next = ((index % results.length) + results.length) % results.length
    rows[selected]?.classList.remove('is-selected')
    selected = next
    const row = rows[selected]
    row?.classList.add('is-selected')
    row?.scrollIntoView({ block: 'nearest' })
    input.setAttribute('aria-activedescendant', row?.id ?? '')
    placeHighlight(animate)
    showColor()
  }

  // Grille de couleurs : la fenêtre montre la couleur choisie (celle
  // enregistrée si c'est elle, ou si la recherche ne trouve rien).
  const showColor = (): void => {
    if (!isColorMenu(mode)) return
    const result = results[selected]
    colorPreview.show(
      mode === 'spaceColor' ? 'space.previewColor' : 'profile.previewColor',
      result?.isCurrent ? null : resultColor(result)
    )
  }

  // Couleur choisie d'office : la plus proche du texte saisi ; sans texte, la
  // couleur en vigueur.
  const startColor = (): number => {
    const { best } = searchColors(input.value)
    const index = results.findIndex((result) =>
      best === null ? result.isCurrent : resultColor(result) === best
    )
    return Math.max(0, index)
  }

  // Onglet actif de l'espace affiché ; null sur l'écran d'accueil ou une application.
  const activeTab = (): TabState | null =>
    tabsState.shownApp !== null
      ? null
      : (tabsState.tabs.find(({ id }) => id === tabsState.activeTabId) ?? null)

  // Vrai si une page est affichée : celle de l'onglet actif, ou une application.
  const hasPage = (): boolean => tabsState.shownApp !== null || (activeTab()?.url ?? '') !== ''

  // Où part une adresse (ou un favori) choisie avec ces touches : Ctrl (Cmd
  // sous macOS) et Alt. isSameAddress : elle est déjà affichée. Pour Ctrl+K,
  // Ctrl+L et Ctrl+T seulement (les autres contenus ne proposent pas de pages).
  const targetOf = (primaryKey: boolean, altKey: boolean, isSameAddress: boolean): OpenTarget =>
    openTarget({
      mode: suggestsPages(mode) ? mode : 'address',
      setting: settingsState?.paletteEnter ?? DEFAULT_SETTINGS.paletteEnter,
      primaryKey,
      altKey,
      hasPage: hasPage(),
      isSameAddress
    })

  // Le pied dit où Entrée et Ctrl+Entrée ouvrent une adresse, selon le
  // contenu de la palette, l'onglet actif (vide : il sert lui-même) et le
  // réglage. Ailleurs (liste de choix, favori à renommer…), Entrée « ouvre »
  // simplement et Ctrl+Entrée n'est pas proposé.
  const updateFooter = (): void => {
    const enter = targetOf(false, false, false)
    const primary = targetOf(true, false, false)
    const hasChoice = suggestsPages(mode) && enter !== primary
    const isGrid = isColorMenu(mode)
    footerEnter.textContent = isGrid
      ? 'garder'
      : hasChoice || mode === 'newTab'
        ? TARGET_LABELS[enter]
        : 'ouvrir'
    footerEscape.textContent = isGrid ? 'annuler' : 'fermer'
    footerGridKeys.hidden = !isGrid
    footerPrimary.hidden = !hasChoice
    footerPrimaryLabel.textContent = TARGET_LABELS[primary]
  }

  // Recalcule la liste pour le texte saisi. keepSelection : l'état des onglets
  // a changé (titre chargé…) ou l'historique a répondu, le même résultat reste
  // choisi, même si d'autres sont arrivés au-dessus de lui.
  const update = (keepSelection: boolean): void => {
    const previous = results
    results = buildResults(
      input.value,
      mode,
      tabsState,
      {
        frame: frameState,
        settings: settingsState,
        downloads: downloadsState,
        passwords: passwordsState,
        extensions: extensionsState,
        mail: mailState
      },
      historyEntries,
      bookmarkLists,
      archivedState,
      editedId === null ? null : findBookmarkNode(bookmarksState, editedId),
      importSources
    )
    const isGrid = isColorMenu(mode)
    list.classList.toggle('is-grid', isGrid)
    if (isGrid) {
      // L'aperçu change l'état du cadre à chaque pastille : la grille reste
      // en place, et le fond de la pastille choisie finit de glisser.
      const key = JSON.stringify([
        mode,
        frameState?.savedColors,
        results.map((result) => [result.title, result.isCurrent])
      ])
      if (keepSelection && key === gridKey) return
      gridKey = key
      const cells = new Map<SpaceColorId, HTMLElement>()
      results.forEach((result, index) => {
        const color = resultColor(result)
        if (color) cells.set(color, renderColor(color, result.isCurrent, index))
      })
      const families = renderColorFamilies(cells)
      rows = [...cells.values()]
      const customIndex = results.findIndex(isCustomColor)
      if (customIndex >= 0) {
        const saved = frameState?.savedColors[mode === 'spaceColor' ? 'space' : 'profile']
        const custom = renderCustomColor(typeof saved === 'object' ? saved : null, customIndex)
        rows.splice(customIndex, 0, custom)
        // Avec les neutres ; seule si la recherche ne trouve aucune couleur.
        if (!families[0]) {
          const row = document.createElement('div')
          row.className = 'color-family'
          families.push(row)
        }
        families[0]?.append(custom)
      }
      list.replaceChildren(highlight, ...families)
    } else {
      rows = results.map(renderResult)
      list.replaceChildren(highlight, ...rows)
    }
    list.classList.toggle('is-empty', results.length === 0)
    selected = keepSelection ? keptIndex(previous, selected, results) : isGrid ? startColor() : 0
    if (!keepSelection) list.scrollTop = 0
    select(selected, false)
    if (results.length === 0) {
      placeHighlight(false)
      showColor()
    }
  }

  // Les premiers résultats arrivent l'un après l'autre, à l'ouverture
  // seulement : une frappe remplace la liste sans l'animer.
  const cascadeResults = (): void => {
    const motion = readMotion()
    // Dans la grille de couleurs, une famille après l'autre.
    const items = isColorMenu(mode)
      ? [...list.querySelectorAll<HTMLElement>('.color-family')]
      : rows.slice(0, MAX_CASCADE * 2)
    for (const [index, row] of items.entries()) {
      row.animate(
        [
          { opacity: 0, transform: `translateY(${String(motion.glisseCourt)}px)` },
          { opacity: 1, transform: 'none' }
        ],
        {
          duration: motion.court,
          easing: motion.pose,
          delay: Math.min(index, MAX_CASCADE - 1) * motion.cascade,
          fill: 'backwards'
        }
      )
    }
    highlight.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: motion.court,
      easing: motion.pose
    })
  }

  // Entrée du panneau : il descend de l'adresse de la barre, petit, et se
  // pose à sa place avec un léger rebond ; sans adresse visible, il grandit
  // au centre. En mouvements réduits, un fondu.
  const playEnter = (address: Bounds | null): void => {
    for (const animation of panel.getAnimations()) animation.cancel()
    const motion = readMotion()
    if (motion.reduced) {
      panel.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: motion.moyen,
        easing: motion.pose
      })
      return
    }
    const rect = panel.getBoundingClientRect()
    // Le panneau grandit depuis le milieu de son champ, qui part de l'adresse.
    const originY = field.offsetHeight / 2
    panel.style.transformOrigin = `50% ${String(originY)}px`
    let start = `translateY(${String(-motion.glisseMoyen)}px) scale(${String(motion.enterScale)})`
    if (address && rect.width > 0) {
      const x = address.x + address.width / 2 - (rect.left + rect.width / 2)
      const y = address.y + address.height / 2 - (rect.top + originY)
      const scale = Math.min(1, Math.max(MIN_ENTER_SCALE, address.width / rect.width))
      start = `translate(${String(x)}px, ${String(y)}px) scale(${String(scale)})`
    }
    panel.animate(
      [
        { opacity: 0, transform: start },
        { opacity: 1, offset: 0.3 },
        { opacity: 1, transform: 'none' }
      ],
      { duration: motion.moyen, easing: motion.ressort }
    )
  }

  // Sortie du panneau : il repart vite vers le haut en s'effaçant.
  const playExit = (): Animation => {
    for (const animation of panel.getAnimations()) animation.cancel()
    const motion = readMotion()
    return panel.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: `translateY(${String(-motion.glisseMoyen)}px)` }
      ],
      { duration: motion.moyenSortie, easing: motion.envol, fill: 'forwards' }
    )
  }

  // Texte saisi : la liste est recalculée tout de suite (Entrée ouvre ainsi
  // toujours ce qui est saisi), avec les pages de l'historique de la frappe
  // précédente qui contiennent encore le texte. Puis on demande à l'historique
  // les pages qui le contiennent, ajoutées dès la réponse. Sans texte, dans
  // une liste de choix ou pour modifier un favori, l'historique n'est pas consulté.
  const searchText = (): void => {
    const text = input.value.trim()
    const request = ++historyRequest
    const usesHistory = text !== '' && suggestsPages(mode)
    if (!usesHistory) historyEntries = []
    update(false)
    if (!usesHistory) return
    void history
      .search(text)
      .catch(() => [])
      .then((entries) => {
        if (request !== historyRequest || !isOpen) return
        historyEntries = entries
        update(true)
      })
  }

  const open = (request: Extract<PaletteRequest, { type: 'open' }>): void => {
    // Déjà ouverte sur une grille de couleurs, elle change de contenu.
    colorPreview.stop()
    isOpen = true
    openId = request.openId
    mode = request.mode
    editedId = request.bookmarkId
    // Texte tapé juste avant : il remplace l'adresse ou la recherche vide.
    const typed = TYPING_MODES.has(mode) ? earlyText : ''
    earlyText = ''
    const active = tabsState.tabs.find(({ id }) => id === tabsState.activeTabId)
    const edited = editedId === null ? null : findBookmarkNode(bookmarksState, editedId)
    const isFolder = edited !== null && isBookmarkFolder(edited)
    const space = frameState?.spaces.find(({ id }) => id === frameState?.activeSpaceId)
    const profile = frameState?.profiles.find(({ id }) => id === frameState?.activeProfileId)
    input.value =
      typed !== ''
        ? typed
        : mode === 'address'
          ? tabsState.shownApp !== null
            ? appUrl(tabsState.shownApp)
            : (active?.url ?? '')
          : mode === 'bookmarkTitle'
            ? edited === null
              ? ''
              : isBookmarkFolder(edited)
                ? edited.name
                : edited.title
            : mode === 'bookmarkUrl'
              ? edited === null || isBookmarkFolder(edited)
                ? ''
                : edited.url
              : mode === 'spaceName'
                ? (space?.name ?? '')
                : mode === 'profileName'
                  ? (profile?.name ?? '')
                  : ''
    input.placeholder =
      mode === 'bookmarkTitle' && isFolder
        ? FOLDER_NAME_PLACEHOLDER
        : mode === 'splitWith' && splitCandidates(tabsState).length === 0
          ? NO_SPLIT_TABS_PLACEHOLDER
          : mode === 'archivedTabs' && archivedState.length === 0
            ? NO_ARCHIVED_TABS_PLACEHOLDER
            : mode === 'gridSites' && bookmarkLists.siteGroups.length === 0
              ? NO_GRID_SITES_PLACEHOLDER
              : mode === 'importSources' || mode === 'tidySources'
                ? IMPORT_SEARCHING_PLACEHOLDER
                : PLACEHOLDERS[mode]
    // L'adresse de la page (Ctrl+L) n'est qu'un point de départ : la liste
    // s'affiche sans attendre l'historique, qui ne sert qu'une fois le texte modifié.
    historyRequest++
    historyEntries = []
    importSources = []
    // L'animation d'ouverture repart du début, même si la palette était déjà
    // ouverte ou en train de partir. (Lire la taille force le navigateur à
    // prendre en compte le retrait des classes.)
    root.classList.remove('is-open', 'is-closing')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    if (typed !== '') searchText()
    else update(false)
    updateFooter()
    if (mode === 'importSources' || mode === 'tidySources') loadImportSources()
    // Une liste de choix s'ouvre sur le choix actuel.
    const current = results.findIndex((result) => result.isCurrent)
    if (current > 0) select(current, false)
    playEnter(request.address)
    cascadeResults()
    input.focus()
    if (typed === '') input.select()
  }

  // Profils des autres navigateurs : le main lit leurs fichiers, la liste
  // s'affiche dès sa réponse (si la palette n'a pas été rouverte entre-temps).
  const loadImportSources = (): void => {
    const request = openId
    void browserImport
      .getSources()
      .catch(() => [])
      .then((sources) => {
        if (!isOpen || openId !== request) return
        importSources = sources
        if (mode === 'tidySources') {
          input.placeholder =
            tidyCandidates(sources).length > 0
              ? PLACEHOLDERS.tidySources
              : NO_TIDY_SOURCES_PLACEHOLDER
        } else {
          input.placeholder =
            sources.length > 0 ? PLACEHOLDERS.importSources : NO_IMPORT_SOURCES_PLACEHOLDER
        }
        update(false)
      })
  }

  // La palette repart vers le haut. Le main est prévenu tout de suite : il
  // rend le clavier à la page. Une fois la sortie finie, son contenu est
  // effacé, et le main ne la masque qu'après deux images : l'image gardée par
  // la vue masquée est ainsi vide, et l'ancien contenu ne réapparaît pas à la
  // prochaine ouverture.
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    colorPreview.stop()
    const closingId = openId
    palette.close(closingId)
    historyRequest++
    root.classList.add('is-closing')
    void playExit()
      .finished.catch(() => undefined)
      .then(() => {
        // Rouverte entre-temps : on ne la ferme pas.
        if (isOpen) return
        root.classList.remove('is-open', 'is-closing')
        for (const animation of panel.getAnimations()) animation.cancel()
        input.value = ''
        earlyText = ''
        historyEntries = []
        results = []
        rows = []
        list.replaceChildren()
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!isOpen) palette.hidden(closingId)
          })
        })
      })
  }

  // La palette se ferme d'abord, puis la commande part : le main peut ainsi la
  // rouvrir tout de suite (« Nouvel onglet » ouvre un onglet vide et la palette).
  // Une adresse, une recherche ou un favori part dans un nouvel onglet ou
  // dans l'onglet actif selon les touches pressées (palette-target.ts) : on
  // le calcule avant de fermer la palette.
  const run = (result: PaletteResult | undefined, event: KeyboardEvent | MouseEvent): void => {
    // Déjà en train de partir : un clic sur un résultat qui s'efface ne lance rien.
    if (!result || !isOpen) return
    const { action } = result
    // Ctrl sous Windows, Cmd sous macOS (où Ctrl+clic est un clic droit).
    const inNewTab =
      (action.type === 'url' || action.type === 'bookmark') &&
      suggestsPages(mode) &&
      targetOf(
        IS_MAC ? event.metaKey : event.ctrlKey,
        event.altKey,
        action.url === activeTab()?.url
      ) === 'newTab'
    // Le cercle de couleurs, lui, part de la couleur enregistrée.
    if (isColorMenu(mode) && !isCustomColor(result)) colorPreview.keep()
    close()
    switch (action.type) {
      case 'command':
        commands.run(action.id)
        break
      // « Diviser la vue avec… » : l'onglet choisi s'affiche à côté de l'onglet actif.
      case 'tab':
        if (mode === 'splitWith') commands.run('split.open', action.tabId)
        else commands.run('tab.activate', action.tabId)
        break
      // Un onglet fermé revient toujours dans un onglet à lui.
      case 'closedTab':
        commands.run('tab.reopenClosed', action.tabId)
        break
      case 'archivedTab':
        commands.run('archive.open', action.id)
        break
      case 'url':
        if (mode === 'newTab') commands.run('tab.new', action.url)
        else if (inNewTab) commands.run('tab.openNext', action.url)
        else commands.run('navigation.go', action.url)
        break
      // Hors de l'onglet actuel, un favori retrouve son onglet s'il est déjà
      // ouvert, sinon il en ouvre un (bookmark.open) ; Ctrl+T en ouvre
      // toujours un nouveau. Dans l'onglet actuel, son adresse remplace la page.
      case 'bookmark':
        if (mode === 'newTab') commands.run('tab.new', action.url)
        else if (inNewTab) commands.run('bookmark.open', action.id)
        else commands.run('navigation.go', action.url)
        break
      case 'bookmarkUpdate':
        commands.run('bookmark.update', action.update)
        break
      case 'bookmarkFolder':
        commands.run('bookmark.openFolder', action.id)
        break
      case 'bookmarkPinFolder':
        commands.run('bookmark.pinFolder', action.id)
        break
      case 'siteGroup':
        commands.run('bookmark.groupBySite', action.domain)
        break
      case 'tidy':
        commands.run('bookmark.tidyFrom', action.sourceId)
        break
      case 'space':
        commands.run('space.activate', action.id)
        break
      case 'spaceNew':
        commands.run('space.create', action.name)
        break
      case 'spaceName':
        commands.run('space.setName', action.name)
        break
      case 'spaceMove':
        commands.run('space.move', action.profileId)
        break
      // Maj+Entrée, Maj+clic : on suit l'onglet dans son nouvel espace.
      case 'tabSpace':
        commands.run('tab.sendToSpace', { spaceId: action.spaceId, go: event.shiftKey })
        break
      case 'profile':
        commands.run('profile.activate', action.id)
        break
      case 'profileNew':
        commands.run('profile.create', action.name)
        break
      case 'profileName':
        commands.run('profile.setName', action.name)
        break
      case 'import':
        commands.run('import.run', action.run)
        break
      case 'password':
        if (action.action === 'fill') commands.run('passwords.fill', action.id)
        else commands.run('passwords.copy', action.id)
        break
      case 'extensionInstall':
        commands.run('extensions.installFrom', action.address)
        break
      case 'mailAccount':
        commands.run('mail.removeAccount', action.id)
        break
    }
  }

  input.addEventListener('input', () => {
    if (isOpen) searchText()
    else earlyText = input.value
  })

  // Flèches dans la grille de couleurs ; avec Maj, Ctrl ou Alt, elles restent
  // au texte saisi. Vrai si la touche a servi.
  const moveInGrid = (event: KeyboardEvent): boolean => {
    if (!isColorMenu(mode) || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
      return false
    }
    const cells = rows.map((row) => ({ x: row.offsetLeft, y: row.offsetTop }))
    if (event.key === 'ArrowLeft') select(selected - 1)
    else if (event.key === 'ArrowRight') select(selected + 1)
    else if (event.key === 'ArrowUp') select(verticalNeighbor(cells, selected, -1))
    else if (event.key === 'ArrowDown') select(verticalNeighbor(cells, selected, 1))
    else return false
    return true
  }

  input.addEventListener('keydown', (event) => {
    // Pas encore ouverte : la frappe est gardée pour l'ouverture.
    if (!isOpen) return
    if (moveInGrid(event)) {
      event.preventDefault()
      return
    }
    switch (event.key) {
      case 'ArrowDown':
        select(selected + 1)
        break
      case 'ArrowUp':
        select(selected - 1)
        break
      case 'Tab':
        select(selected + (event.shiftKey ? -1 : 1))
        break
      case 'Enter':
        run(results[selected], event)
        break
      case 'Escape':
        close()
        break
      default:
        return
    }
    event.preventDefault()
  })

  // Souris : survol pour choisir, clic pour lancer. Le clavier reste dans le champ.
  list.addEventListener('mousemove', (event) => {
    if (!(event.target instanceof Element)) return
    const index = event.target.closest<HTMLElement>('[data-index]')?.dataset['index']
    if (index !== undefined && Number(index) !== selected) select(Number(index))
  })
  list.addEventListener('mousedown', (event) => {
    event.preventDefault()
  })
  list.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const index = event.target.closest<HTMLElement>('[data-index]')?.dataset['index']
    if (index !== undefined) run(results[Number(index)], event)
  })

  // Un clic à côté du panneau ferme la palette.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !panel.contains(event.target)) close()
  })

  palette.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })

  const onTabsChange = (state: TabsState): void => {
    tabsState = state
    if (!isOpen) return
    update(true)
    updateFooter()
  }
  tabs.onStateChange(onTabsChange)
  void tabs.getState().then(onTabsChange)

  // Le choix actuel d'une liste suit l'état du cadre (position, couleur).
  const onFrameChange = (state: FrameState): void => {
    frameState = state
    if (isOpen) update(true)
  }
  frame.onStateChange(onFrameChange)
  void frame.getState().then(onFrameChange)

  // Le moteur de recherche et le thème suivent les réglages : un changement
  // de moteur vaut dès la recherche suivante.
  const onSettingsChange = (state: Settings): void => {
    settingsState = state
    if (!isOpen) return
    update(true)
    updateFooter()
  }
  settings.onStateChange(onSettingsChange)
  void settings.getState().then(onSettingsChange)

  const onBookmarksChange = (state: BookmarksState): void => {
    bookmarksState = state
    bookmarkLists = {
      entries: listBookmarks(state),
      folders: listFolders(state),
      siteGroups: gridSiteGroups(state.grid)
    }
    if (isOpen) update(true)
  }
  bookmarks.onStateChange(onBookmarksChange)
  void bookmarks.getState().then(onBookmarksChange)

  // Les onglets archivés arrivent au fil de l'eau (archivage automatique,
  // « Nettoyer les onglets »), y compris depuis une autre fenêtre.
  const onArchiveChange = (state: ArchivedTab[]): void => {
    archivedState = state
    if (isOpen) update(true)
  }
  archive.onStateChange(onArchiveChange)
  void archive.getState().then(onArchiveChange)

  // Les commandes des téléchargements (ouvrir, mettre en pause…) suivent la
  // liste : elles n'apparaissent que si elles peuvent agir. La simple
  // progression d'un fichier (plusieurs fois par seconde) ne change rien à la
  // liste affichée : on ne la recalcule qu'à un changement d'état.
  let downloadsKey = ''
  const onDownloadsChange = (state: Download[]): void => {
    downloadsState = state
    const key = JSON.stringify(
      state.map((download) => [download.id, download.state, download.isMissing, download.canResume])
    )
    if (key === downloadsKey) return
    downloadsKey = key
    if (isOpen) update(true)
  }
  downloads.onStateChange(onDownloadsChange)
  void downloads.getState().then(onDownloadsChange)

  // Les comptes enregistrés (sans leurs mots de passe) : « Copier le mot de
  // passe de… » et « Mots de passe de ce site ».
  const onPasswordsChange = (state: PasswordsState): void => {
    passwordsState = state
    if (isOpen) update(true)
  }
  passwords.onStateChange(onPasswordsChange)
  void passwords.getState().then(onPasswordsChange)

  // Les extensions du profil : « Menu des extensions », « Installer cette extension »…
  const onExtensionsChange = (state: ExtensionsState): void => {
    extensionsState = state
    if (isOpen) update(true)
  }
  extensions.onStateChange(onExtensionsChange)
  void extensions.getState().then(onExtensionsChange)

  // Les comptes de Plume Mail : « Retirer un compte », « Actualiser ».
  const onMailChange = (state: MailAccountsState): void => {
    mailState = state
    if (isOpen) update(true)
  }
  mailAccounts.onStateChange(onMailChange)
  void mailAccounts.getState().then(onMailChange)
}

setupPalette()
