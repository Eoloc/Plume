// Palette de commandes : point d'entrée de la page palette.html, affichée par
// le main dans sa propre vue, au-dessus des pages. Elle sert aussi de barre
// d'adresse. Tout se fait au clavier :
// - ↑ ↓ (ou Tab, Maj+Tab) : choisir un résultat ;
// - Entrée : le lancer ; Alt+Entrée : ouvrir l'adresse ou la recherche dans un nouvel onglet ;
// - Échap : fermer.
// Ouverte par Ctrl+T, elle ouvre l'adresse ou la recherche dans un nouvel
// onglet ; ouverte sur une liste de choix, elle n'affiche que ses commandes ;
// ouverte pour renommer un favori (ou un dossier) ou changer son adresse, elle
// part de son nom ou de son adresse, et Entrée enregistre le texte saisi.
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
import { MAIL_URL, type MailAccountsState } from '../shared/mail'
import type { PasswordsState } from '../shared/passwords'
import type { FrameState, PaletteMode, PaletteRequest, TabsState } from '../shared/ipc'
import type { Settings } from '../shared/settings'
import {
  buildResults,
  splitCandidates,
  suggestsPages,
  tidyCandidates,
  type BookmarkLists,
  type PaletteResult
} from './palette-results'

const PLACEHOLDERS: Readonly<Record<PaletteMode, string>> = {
  search: 'Rechercher, saisir une adresse ou une commande',
  address: 'Saisir une adresse ou rechercher',
  newTab: 'Nouvel onglet : saisir une adresse ou rechercher',
  tabPosition: 'Position des onglets',
  spaceColor: 'Couleur de l’espace',
  profileColor: 'Couleur du profil',
  theme: 'Thème',
  windowControlsStyle: 'Style des contrôles de fenêtre',
  searchEngine: 'Moteur de recherche',
  historyClear: "Effacer l'historique : choisir la période",
  bookmarkTitle: 'Nom du favori (vide : nom du site)',
  bookmarkUrl: 'Adresse du favori',
  bookmarkFolders: 'Ouvrir tous les favoris du dossier…',
  bookmarkPinFolders: 'Ajouter le dossier à la grille…',
  gridSites: 'Ranger la grille par site : choisir ce qui devient un dossier',
  splitWith: 'Diviser la vue avec…',
  archivedTabs: 'Onglets archivés',
  archiveDelay: 'Archiver les onglets inactifs après…',
  adblockLevel: 'Niveau du bloqueur de publicités',
  devToolsDock: 'Position des outils de développement',
  mailGrouping: 'Plume Mail : regrouper les conversations…',
  mailRemoteImages: 'Plume Mail : afficher les images distantes…',
  spaces: 'Aller à l’espace…',
  spaceNew: 'Nouvel espace : saisir son nom',
  spaceName: 'Nom de l’espace',
  spaceMove: 'Déplacer l’espace vers le profil…',
  profiles: 'Aller au profil…',
  profileNew: 'Nouveau profil : saisir son nom',
  profileName: 'Nom du profil',
  importSources: 'Importer depuis un autre navigateur',
  tidySources: 'Ranger les favoris importés : choisir le navigateur',
  sitePasswords: 'Mots de passe de ce site',
  extensionInstall: 'Coller l’adresse d’une extension du Chrome Web Store',
  mailAccounts: 'Plume Mail : retirer le compte…'
}

// Renommer un dossier de favoris : il garde toujours un nom.
const FOLDER_NAME_PLACEHOLDER = 'Nom du dossier'

// « Onglets archivés » sans aucun onglet archivé.
const NO_ARCHIVED_TABS_PLACEHOLDER =
  'Aucun onglet archivé : « Nettoyer les onglets » range ceux qui ne servent plus'

// Import depuis un autre navigateur, le temps que le main cherche les profils,
// puis s'il n'en a trouvé aucun.
const IMPORT_SEARCHING_PLACEHOLDER = 'Recherche des navigateurs installés…'
const NO_IMPORT_SOURCES_PLACEHOLDER =
  'Aucun navigateur à importer : Chrome, Edge, Brave et Arc sont cherchés'
// Ranger les favoris importés, sans navigateur dont des favoris sont dans la grille.
const NO_TIDY_SOURCES_PLACEHOLDER = 'Aucun favori de la grille ne vient d’un navigateur installé'

// « Ranger la grille par site » sans site qui ait assez de favoris dans la grille.
const NO_GRID_SITES_PLACEHOLDER = 'Aucun site n’a au moins trois favoris dans la grille'

// « Diviser la vue avec… » sans autre onglet à afficher à côté.
const NO_SPLIT_TABS_PLACEHOLDER = 'Aucun autre onglet à afficher à côté'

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
    icon.textContent = result.icon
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
    icon.textContent = result.icon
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
  if (!root || !panel || !input || !list) throw new Error('Éléments de la palette introuvables')

  let tabsState: TabsState = {
    tabs: [],
    activeTabId: null,
    closedTabs: [],
    archivedTabIds: [],
    splits: [],
    spaceId: null,
    isMailShown: false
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
  let selected = 0
  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0

  const select = (index: number): void => {
    if (results.length === 0) return
    // On repart de l'autre bout de la liste après le dernier résultat.
    const next = ((index % results.length) + results.length) % results.length
    list.children[selected]?.classList.remove('is-selected')
    selected = next
    const row = list.children[selected]
    row?.classList.add('is-selected')
    row?.scrollIntoView({ block: 'nearest' })
    input.setAttribute('aria-activedescendant', row?.id ?? '')
  }

  // Recalcule la liste pour le texte saisi. keepSelection : l'état des onglets
  // a changé (titre chargé…), le résultat choisi ne doit pas bouger.
  const update = (keepSelection: boolean): void => {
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
    list.replaceChildren(...results.map(renderResult))
    list.classList.toggle('is-empty', results.length === 0)
    selected = keepSelection ? Math.min(selected, results.length - 1) : 0
    if (!keepSelection) list.scrollTop = 0
    select(selected)
  }

  // Texte saisi : la liste est recalculée tout de suite (Entrée ouvre ainsi
  // toujours ce qui est saisi), avec les pages de l'historique de la frappe
  // précédente qui contiennent encore le texte. Puis on demande à l'historique
  // les pages qui le contiennent, ajoutées dès la réponse. Sans texte, dans
  // une liste de choix ou pour modifier un favori, l'historique n'est pas consulté.
  const search = (): void => {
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
    isOpen = true
    openId = request.openId
    mode = request.mode
    editedId = request.bookmarkId
    const active = tabsState.tabs.find(({ id }) => id === tabsState.activeTabId)
    const edited = editedId === null ? null : findBookmarkNode(bookmarksState, editedId)
    const isFolder = edited !== null && isBookmarkFolder(edited)
    const space = frameState?.spaces.find(({ id }) => id === frameState?.activeSpaceId)
    const profile = frameState?.profiles.find(({ id }) => id === frameState?.activeProfileId)
    input.value =
      mode === 'address'
        ? tabsState.isMailShown
          ? MAIL_URL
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
    update(false)
    if (mode === 'importSources' || mode === 'tidySources') loadImportSources()
    // Une liste de choix s'ouvre sur le choix actuel.
    const current = results.findIndex((result) => result.isCurrent)
    if (current > 0) select(current)
    // L'animation d'ouverture repart du début, même si la palette était déjà ouverte.
    // (Lire la taille force le navigateur à prendre en compte le retrait de la classe.)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    input.focus()
    input.select()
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

  // La palette s'efface tout de suite. Le main n'est prévenu (et ne la masque)
  // qu'après deux images : l'image gardée par la vue masquée est ainsi vide, et
  // l'ancien contenu ne réapparaît pas à la prochaine ouverture.
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    root.classList.remove('is-open')
    input.value = ''
    historyRequest++
    historyEntries = []
    results = []
    list.replaceChildren()
    const closingId = openId
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        // Rouverte entre-temps : on ne la ferme pas.
        if (!isOpen) palette.close(closingId)
      })
    })
  }

  // La palette se ferme d'abord, puis la commande part : le main peut ainsi la
  // rouvrir tout de suite (« Nouvel onglet » ouvre un onglet vide et la palette).
  const run = (result: PaletteResult | undefined, inNewTab: boolean): void => {
    if (!result) return
    close()
    const { action } = result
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
        if (inNewTab || mode === 'newTab') commands.run('tab.new', action.url)
        else commands.run('navigation.go', action.url)
        break
      case 'bookmark':
        if (inNewTab || mode === 'newTab') commands.run('tab.new', action.url)
        else commands.run('bookmark.open', action.id)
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

  input.addEventListener('input', search)

  input.addEventListener('keydown', (event) => {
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
        run(results[selected], event.altKey)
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
    const index = event.target.closest<HTMLElement>('.palette-result')?.dataset['index']
    if (index !== undefined && Number(index) !== selected) select(Number(index))
  })
  list.addEventListener('mousedown', (event) => {
    event.preventDefault()
  })
  list.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const index = event.target.closest<HTMLElement>('.palette-result')?.dataset['index']
    if (index !== undefined) run(results[Number(index)], event.altKey)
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
    if (isOpen) update(true)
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
    if (isOpen) update(true)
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
