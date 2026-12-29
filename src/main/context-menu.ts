// Menu du clic droit sur les pages web. Electron n'en affiche aucun : à chaque
// clic droit, la page émet l'événement context-menu avec ce qui se trouve sous
// le pointeur (lien, image, texte sélectionné, champ de saisie, mot mal
// orthographié…). On construit alors un menu natif de Windows, sobre, qui ne
// propose que les entrées utiles à cet endroit. Les entrées qui correspondent
// à une commande du registre (src/shared/commands.ts) la lancent ; les autres
// (copier, coller…) agissent directement sur la page. Les extensions du
// profil de la page y ajoutent leurs entrées (chrome.contextMenus), juste
// avant les outils de développement, comme dans Chrome. Sous macOS, le système
// complète lui-même le menu d'un champ de saisie (PLU-114) : son remplissage
// automatique y propose les mots de passe du trousseau.

import { clipboard, Menu } from 'electron'
import { isWebUrl } from '../shared/address'
import { COMMANDS, type CommandId, type CommandRunArgs } from '../shared/commands'
import { MAX_ADDRESS_LENGTH } from '../shared/ipc'
import { isPrintableUrl } from '../shared/print'
import { isPassage, MAX_PASSAGE_LENGTH } from '../shared/quick-note'
import { SEARCH_ENGINES } from '../shared/settings'
import { runCommand } from './commands'
import { extensionMenuItems } from './extensions'
import { windowOf } from './page-window'
import { isPrivateWindow } from './private-window'
import { getSettings } from './settings'
import { addToDictionary, watchNotePage } from './spelling'

// Entrée décrite par Plume, ou déjà construite par la bibliothèque des extensions.
type MenuItem = Electron.MenuItemConstructorOptions | Electron.MenuItem

// Au-delà, le texte sélectionné est coupé dans le libellé « Rechercher « … » ».
const MAX_SELECTION_LABEL_LENGTH = 30
// Suggestions du correcteur orthographique affichées, au plus.
const MAX_SPELLING_SUGGESTIONS = 5

// Le remplissage automatique du système dans ce menu n'existe que sous macOS.
const IS_MAC = process.platform === 'darwin'

// « Rechercher « un très long texte sélect… » avec Google ».
function quoteSelection(text: string): string {
  const short =
    text.length > MAX_SELECTION_LABEL_LENGTH
      ? `${text.slice(0, MAX_SELECTION_LABEL_LENGTH).trimEnd()}…`
      : text
  return `« ${short} »`
}

// Image qu'on peut enregistrer : une adresse web, ou une image intégrée à la page.
function isSavableImage(url: string): boolean {
  return isWebUrl(url) || url.startsWith('data:image/')
}

// Assemble les groupes d'entrées, séparés par un trait ; les groupes vides
// disparaissent.
function joinGroups(groups: readonly MenuItem[][]): MenuItem[] {
  return groups
    .filter((group) => group.length > 0)
    .flatMap((group, index) => (index === 0 ? group : [{ type: 'separator' }, ...group]))
}

// Entrée qui agit directement sur la page.
const actionsOn =
  (page: Electron.WebContents) =>
  (label: string, run: () => void, enabled = true): MenuItem => ({
    label,
    enabled,
    click: () => {
      if (!page.isDestroyed()) run()
    }
  })

// Mot mal orthographié dans un champ : les suggestions du correcteur du
// système, puis de quoi l'ajouter au dictionnaire.
function spellingItems(
  page: Electron.WebContents,
  { isEditable, misspelledWord, dictionarySuggestions }: Electron.ContextMenuParams
): MenuItem[] {
  if (!isEditable || misspelledWord === '') return []
  const action = actionsOn(page)
  const suggestions = dictionarySuggestions.slice(0, MAX_SPELLING_SUGGESTIONS)
  return [
    ...(suggestions.length === 0
      ? [{ label: 'Pas de suggestion', enabled: false }]
      : suggestions.map((suggestion) =>
          action(suggestion, () => {
            page.replaceMisspelling(suggestion)
          })
        )),
    action('Ajouter au dictionnaire', () => {
      addToDictionary(page, misspelledWord)
    })
  ]
}

// Couper, copier, coller dans un champ.
function editItems(
  page: Electron.WebContents,
  { editFlags }: Electron.ContextMenuParams
): MenuItem[] {
  const action = actionsOn(page)
  return [
    action(
      'Couper',
      () => {
        page.cut()
      },
      editFlags.canCut
    ),
    action(
      'Copier',
      () => {
        page.copy()
      },
      editFlags.canCopy
    ),
    action(
      'Coller',
      () => {
        page.paste()
      },
      editFlags.canPaste
    ),
    action(
      'Tout sélectionner',
      () => {
        page.selectAll()
      },
      editFlags.canSelectAll
    )
  ]
}

function buildMenu(
  window: Electron.BrowserWindow,
  page: Electron.WebContents,
  params: Electron.ContextMenuParams
): MenuItem[] {
  // Entrée qui lance une commande du registre, avec son libellé sauf mention contraire.
  const command = <Id extends CommandId>(
    id: Id,
    options: { label?: string; enabled?: boolean } = {},
    ...args: CommandRunArgs<Id>
  ): MenuItem => ({
    label: options.label ?? COMMANDS[id].label,
    enabled: options.enabled ?? true,
    click: () => {
      if (!window.isDestroyed()) runCommand(window, id, args[0])
    }
  })
  const action = actionsOn(page)
  const { linkURL, srcURL, mediaType, isEditable } = params
  const selection = params.selectionText.trim()
  const hasLink = linkURL !== ''
  const isImage = mediaType === 'image' && srcURL !== ''

  const link: MenuItem[] = hasLink
    ? [
        command('tab.openLink', { enabled: isWebUrl(linkURL) }, linkURL),
        command('preview.open', { enabled: isWebUrl(linkURL) }, linkURL),
        action('Copier l’adresse du lien', () => {
          void clipboard.writeText(linkURL)
        })
      ]
    : []

  // L'image est enregistrée comme tout téléchargement (src/main/downloads.ts) :
  // dans le dossier choisi, et visible dans la page des téléchargements.
  const image: MenuItem[] = isImage
    ? [
        command(
          'tab.openLink',
          { label: 'Ouvrir l’image dans un nouvel onglet', enabled: isWebUrl(srcURL) },
          srcURL
        ),
        action('Copier l’image', () => {
          page.copyImageAt(params.x, params.y)
        }),
        action(
          'Enregistrer l’image',
          () => {
            page.downloadURL(srcURL)
          },
          isSavableImage(srcURL)
        )
      ]
    : []

  const edit: MenuItem[] = isEditable
    ? [
        action(
          'Annuler',
          () => {
            page.undo()
          },
          params.editFlags.canUndo
        ),
        ...editItems(page, params)
      ]
    : []

  // Texte sélectionné : la recherche se fait avec le moteur des paramètres.
  const text: MenuItem[] = []
  if (selection !== '') {
    if (!isEditable)
      text.push(
        action('Copier', () => {
          page.copy()
        })
      )
    const engine = SEARCH_ENGINES[getSettings().searchEngine].name
    text.push(
      command(
        'search.text',
        { label: `Rechercher ${quoteSelection(selection)} avec ${engine}` },
        selection.slice(0, MAX_ADDRESS_LENGTH)
      )
    )
    // Dans une note rapide, avec le lien de la page (PLU-133).
    const passage = { text: selection.slice(0, MAX_PASSAGE_LENGTH), url: page.getURL() }
    if (!isPrivateWindow(window) && isPassage(passage)) {
      text.push(command('notes.keep', {}, passage))
    }
  }

  // Clic sur la page elle-même (ni lien, ni image, ni texte, ni champ) : la navigation.
  const isPlainPage = !hasLink && !isImage && !isEditable && selection === ''
  const navigation: MenuItem[] = isPlainPage
    ? [
        command('navigation.back', {
          label: 'Précédent',
          enabled: page.navigationHistory.canGoBack()
        }),
        command('navigation.forward', {
          label: 'Suivant',
          enabled: page.navigationHistory.canGoForward()
        }),
        command('navigation.reload', { label: 'Recharger' })
      ]
    : []

  // Imprimer, enregistrer en PDF : seulement sur une page web (ni Plume Mail,
  // ni code source). Le clic droit a déjà fait de la page l'onglet actif,
  // sur lequel agissent les commandes.
  const isPrintable = isPrintableUrl(page.getURL())
  const print: MenuItem[] = isPlainPage
    ? [
        command('page.print', { enabled: isPrintable }),
        command('page.savePdf', { enabled: isPrintable })
      ]
    : []

  // Toujours en bas, comme dans Chrome : de quoi regarder sous le capot.
  const developer: MenuItem[] = [
    ...(isPlainPage ? [command('page.viewSource', { enabled: isWebUrl(page.getURL()) })] : []),
    command('page.inspect', { label: 'Inspecter' }, { x: params.x, y: params.y })
  ]

  const extensions: MenuItem[] = extensionMenuItems(page, params)

  return joinGroups([
    spellingItems(page, params),
    link,
    image,
    edit,
    text,
    navigation,
    print,
    extensions,
    developer
  ])
}

// Branche le menu du clic droit sur une page web, ouvert dans la fenêtre où
// elle est à ce moment-là (PLU-137).
export function watchContextMenu(home: Electron.BrowserWindow, page: Electron.WebContents): void {
  page.on('context-menu', (_event, params) => {
    const window = windowOf(page, home)
    // Le menu apparaît sous le pointeur, par-dessus la page et la barre.
    const options: Electron.PopupOptions = { window }
    // Champ de saisie sous macOS : rattaché au cadre cliqué, le menu reçoit les
    // entrées du système, dont le remplissage depuis l'app Mots de passe. C'est
    // macOS qui demande le compte et remplit le champ : Plume ne lit pas le
    // trousseau. Ailleurs, le menu reste celui de Plume seul.
    if (IS_MAC && params.isEditable && params.frame) options.frame = params.frame
    Menu.buildFromTemplate(buildMenu(window, page, params)).popup(options)
  })
}

// Branche le menu des champs d'une page de notes : Notes, la note rapide
// (PLU-144). Les corrections et de quoi couper, copier, coller, rien d'une page
// web. Pas d'« Annuler » : Notes a son propre historique (Ctrl+Z), que
// page.undo() ne connaît pas. Un clic droit que la page traite elle-même (liste
// des notes, dossiers) n'arrive pas ici.
export function watchNoteMenu(window: Electron.BrowserWindow, page: Electron.WebContents): void {
  watchNotePage(page)
  page.on('context-menu', (_event, params) => {
    if (!params.isEditable || window.isDestroyed()) return
    const items = joinGroups([spellingItems(page, params), editItems(page, params)])
    Menu.buildFromTemplate(items).popup({ window })
  })
}
