// Plume Mail : point d'entrée de mail.html, la page plume://mail ouverte dans
// un onglet. Elle ne voit ni jeton ni identifiant : elle demande au main
// (window.plumeMail, src/preload/mail.ts) les comptes, les fils et les
// messages, et lui confie tout le reste (connexion d'un compte, paramètres).
//
// Deux colonnes, comme une messagerie (PLU-61), plus un rail étroit :
// - Le rail : « Toutes les boîtes » et chaque compte (pastilles de couleur),
//   puis les boîtes (icônes) : Principale, Promotions, Réseaux sociaux et
//   Notifications (PLU-136), avec leurs non lus, Envoyés, Tous les messages
//   et Corbeille, libellés en infobulle. Son bouton du bas (ou Ctrl+Maj+B) le déplie en
//   colonne avec les libellés ; ce choix est mémorisé.
// - La liste : la recherche (syntaxe de Gmail), les pastilles « Tous · Non
//   lus » (de la boîte affichée) et le choix « Sujet · Personne », puis
//   les conversations de tous les comptes choisis, du plus récent au plus
//   ancien, chargées au défilement : initiales, personnes, dernière phrase et
//   heure. Une conversation (une ligne) peut réunir plusieurs fils Gmail :
//   ceux d'un même objet (Par sujet, PLU-59) ou tous ceux des mêmes personnes
//   (Par personne, comme Messenger, PLU-64). Chaque action vise tous ses fils.
// - À droite : le fil choisi, en conversation ; un clic sur une bulle ouvre
//   le vrai mail en vue partagée (mail-conversation.ts). La liste reste
//   alors visible (compacte si la place manque) et le rail reste replié.
//
// Dossiers (PLU-89, mail-folders.ts) : sous les boîtes, ceux de chaque compte
// (libellés Gmail, dossiers IMAP et Outlook), qui s'ouvrent comme une boîte ;
// « Classer dans… » (V) range les conversations choisies, avec « Annuler ».
//
// Clavier, seulement dans cette page et jamais quand on écrit dans un champ :
// ↑ / ↓ (ou J / K) dans la liste, Entrée pour ouvrir, Échap pour revenir ;
// ↑ / ↓ entre les bulles, Entrée pour le vrai mail. Ranger : E archiver,
// # ou Suppr supprimer, V classer, Maj+U lu / non lu, S suivre, Z annuler la dernière
// action ; écrire : R répondre, A répondre à tous, F transférer, C nouveau
// message. Une touche avec Ctrl, Alt ou Cmd reste aux raccourcis de Plume
// (sauf # tapé avec AltGr, et Ctrl+Maj+B, qu'aucun raccourci de Plume ne
// prend).
//
// Ranger est immédiat et réversible : le fil quitte la liste tout de suite
// (animation courte), et une ligne fine prend sa place : « Conversation
// archivée · Annuler » (PLU-72, mail-note.ts), 8 s, ou tant que la souris est
// dessus. « Annuler » (ou Z) le remet à la même place. Si Gmail refuse, le
// fil revient avec, sous lui, « Gmail a refusé : … · Réessayer ». Ctrl+clic
// et Maj+clic choisissent plusieurs fils, à archiver ou supprimer d'un coup
// (une seule ligne fine, à la place du premier).
//
// Fraîcheur (PLU-68) : la liste est lue à l'ouverture, puis c'est le main
// qui surveille Gmail (toutes les 30 s onglet affiché, 60 s sinon) et envoie
// la nouvelle liste quand quelque chose a changé, même onglet caché : la
// liste, la conversation ouverte et le titre suivent. Hors ligne, la page le
// dit ; le main reprend seul au retour du réseau, sans réessayer en boucle.
// Un clic sur la notification d'un nouveau mail ouvre sa conversation.
//
// Sans attendre (PLU-140) : une boîte déjà lue s'affiche tout de suite depuis le
// cache du main, une boîte jamais lue se remplit au fur et à mesure ; la suite
// arrive par le même chemin que les nouveaux mails (MailList.reading, version).
//
// Tout texte venu d'un message est inséré comme du texte (textContent), jamais
// comme du HTML. Le titre de l'onglet compte les conversations non lues de
// Principale (« Mail (3) »), la seule boîte qui prévient (PLU-136).
//
// Principale, Promotions, Réseaux sociaux, Notifications (PLU-136) : glisser une
// conversation sur l'une d'elles, ou « Classer dans… » (V), l'y met. Une
// recherche depuis l'une d'elles porte sur toute la boîte de réception ; un
// résultat hors de Principale dit alors où il est rangé.

import { COMMANDS, type CommandId } from '../shared/commands'
import {
  isMailCategory,
  isMailClientError,
  mailActionErrorMessage,
  MAIL_CATEGORY_LABELS,
  MAIL_ERROR_MESSAGES,
  MAIL_FOLDER_LABELS,
  MAIL_FOLDERS,
  MAIL_THREAD_UNDO,
  MAIL_TITLE,
  MAX_MAIL_SELECTION,
  folderLabel,
  sameBox,
  type MailAccount,
  type MailAccountId,
  type MailCategory,
  type MailErrorKind,
  type MailFileRequest,
  type MailFolder,
  type MailFolderRef,
  type MailList,
  type MailListQuery,
  type MailMessage,
  type MailPageAction,
  type MailPageCommand,
  type MailResult,
  type MailState,
  type MailThread,
  type MailThreadAction,
  type MailUnreadCounts
} from '../shared/mail'
import { formatRecipient, parseRecipient, splitRecipientList } from '../shared/mail-compose'
import { applyFiling, applyThreadAction, matchesQuery, type MailPerson } from '../shared/mail-list'
import { threadOfPiece } from '../shared/mail-forward'
import { misleadingLink } from '../shared/mail-safety'
import { snippetText } from '../shared/mail-text'
import type { MailGrouping } from '../shared/settings'
import { SPACE_COLORS } from '../shared/space-colors'
import { setupAddAccount } from './mail-add-account'
import { setupConversation, type ThreadCommand } from './mail-conversation'
import { setupFolders, type FilingChoice } from './mail-folders'
import { mailIcon, type MailIcon } from './mail-icons'
import { createMailLoader } from './mail-loader'
import { setupNewMessage } from './mail-new-message'
import { createListNotes, createNote, threadActionLabel, undoLast } from './mail-note'
import { conversationPeople, peopleAvatar, peopleText } from './mail-people'
import { showToast } from './mail-toast'

// Attente après la dernière frappe dans la recherche.
const SEARCH_DELAY_MS = 400
// Une boîte déjà lue répond en quelques millisecondes : les lignes de la
// précédente restent d'ici là, au lieu d'un instant de liste vide (PLU-140).
const CLEAR_DELAY_MS = 80
// Distance du bas de la liste à partir de laquelle les fils suivants se chargent.
const LOAD_MORE_MARGIN_PX = 600
// Avertissement d'un lien trompeur : le temps de le lire et de choisir.
const LINK_WARNING_DURATION_MS = 10 * 1000
// Rail déplié en colonne (Ctrl+Maj+B), mémorisé d'une ouverture à l'autre.
const NAV_OPEN_KEY = 'plume-mail:nav-open'
// Au-delà, le rail écrit « 99+ ».
const MAX_SHOWN_COUNT = 99
// Choix « Sujet · Personne » (PLU-64) : libellé court, icône, et la commande
// de la palette qui fait la même chose (son libellé en infobulle).
const GROUPINGS: readonly {
  value: MailGrouping
  label: string
  icon: MailIcon
  command: CommandId
}[] = [
  { value: 'subject', label: 'Sujet', icon: 'subject', command: 'mail.groupBySubject' },
  { value: 'people', label: 'Personne', icon: 'people', command: 'mail.groupByPeople' }
]

const { plumeMail } = window

// La page de Plume Mail n'a pas window.plume (src/renderer/platform.ts).
const IS_MAC = /Mac/i.test(navigator.platform)

// Commandes de la palette qui visent les fils (toutes sauf le rail).
type ThreadPageCommand = Exclude<MailPageCommand, 'toggleNav'>

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Élément de Plume Mail introuvable : ${selector}`)
  return found
}

const app = element('[data-app]')
const welcome = element('[data-welcome]')
const accountsNav = element('[data-accounts]')
const foldersNav = element('[data-folders]')
const userFoldersNav = element('[data-user-folders]')
const filtersBar = element('[data-filters]')
const navToggle = element('[data-nav-toggle]')
const search = document.querySelector<HTMLInputElement>('[data-search]')
if (!search) throw new Error('Recherche de Plume Mail introuvable')
const banners = element('[data-banners]')
const welcomeBanners = element('[data-welcome-banners]')
const addAccount = setupAddAccount(element('[data-add-dialog]') as HTMLDialogElement)
const threadsList = element('[data-threads]')
const status = element('[data-status]')
const empty = element('[data-empty]')
// Plume factrice (PLU-88) : la grande scène au milieu de la liste vide pendant
// son chargement, la version d'une ligne en bas de la liste pendant celui des
// fils suivants. L'actualisation en arrière-plan n'en montre aucune.
const listLoader = createMailLoader('scene')
const moreLoader = createMailLoader('mini', 'D’autres mails arrivent…')
empty.after(listLoader.element)
status.after(moreLoader.element)
const selectionBar = element('[data-selection]')
const selectionCount = element('[data-selection-count]')
const selectionActions = element('[data-selection-actions]')
// Lignes fines de la liste (« Conversation archivée · Annuler », PLU-72) :
// quand l'une s'efface, les conversations du dessous remontent en glissant.
const listNotes = createListNotes(threadsList, () => {
  renderThreadsAnimated([])
})
// Dossiers de chaque compte (PLU-89) : navigation, sélecteur, pastilles.
const folders = setupFolders({
  accounts: () => state.accounts,
  shownAccount: () => query.accountId,
  currentBox: () => query.folder,
  open: (folder) => {
    const box: MailFolderRef = { kind: 'folder', accountId: folder.accountId, id: folder.id }
    if (!sameBox(box, query.folder)) select({ folder: box, unreadOnly: false })
  },
  changed: (folder) => {
    if (!sameBox(folder, query.folder)) return
    // Renommé chez Gmail ou Outlook : même identifiant, la liste reste ;
    // supprimé (ou renommé en IMAP, nouveau chemin) : retour à la boîte de réception.
    if (folders.folderOf(folder.accountId, folder.id)) renderFilters()
    else select({ folder: 'primary', unreadOnly: false })
  },
  expandNav: () => {
    if (!isNavOpen) toggleNav()
  },
  file: (threads, choice) => {
    void runFiling(threads, choice)
  },
  render: () => {
    renderNav()
    renderFilters()
    renderThreads()
  }
})

let state: MailState = {
  hasClient: false,
  hasOutlookClient: false,
  encryption: true,
  accounts: [],
  connection: { isPending: false, error: null, service: 'gmail' },
  remoteImages: 'known',
  imageSenders: [],
  grouping: 'subject'
}
// Regroupement de la liste affichée : quand le réglage change, la liste est
// regroupée (regroup).
let listGrouping: MailGrouping = 'subject'
let query: MailListQuery = { accountId: null, folder: 'primary', unreadOnly: false, search: '' }
let list: MailList = {
  listing: 0,
  version: 0,
  reading: null,
  threads: [],
  hasMore: false,
  errors: []
}
// Liste envoyée par le main pendant un chargement, ou avant la réponse à sa
// demande : prise à la fin si elle est plus récente (newest).
let waitingList: MailList | null = null
// Conversations non lues des quatre boîtes de chaque compte (PLU-136).
let unreadCounts: MailUnreadCounts[] = []
// La dernière suite chargée n'a rien ajouté : la boîte est clairsemée, et ses
// mails plus anciens ne sont cherchés qu'à la demande (PLU-136).
let isSparse = false
let isLoading = false
// Les lignes de la boîte précédente restent un instant (CLEAR_DELAY_MS), quoi
// qu'il se passe d'autre dans la page (dossiers, nombres) : minuterie en cours,
// une seule même après des clics rapides, ou 0.
let holdTimer = 0
let isLoadingMore = false
// Numéro de la dernière demande : une réponse plus ancienne, arrivée en
// retard (on a changé de boîte entre-temps), est ignorée.
let requestId = 0
let unreadId = 0
// État reçu du main au moins une fois : les commandes arrivées avant attendent.
let hasState = false
const waitingActions: MailPageAction[] = []
// Fils choisis (Ctrl+clic, Maj+clic), par « compte/fil », et le dernier
// cliqué (départ d'un Maj+clic).
const selected = new Set<string>()
let selectionAnchor: string | null = null

const accountOf = (id: MailAccountId): MailAccount | undefined =>
  state.accounts.find((account) => account.id === id)

const threadKey = ({ accountId, id }: Pick<MailThread, 'accountId' | 'id'>): string =>
  `${accountId}/${id}`

// Fils montrés : ceux de la liste qui ont encore leur place dans la boîte
// (un fil archivé ou supprimé la quitte tout de suite).
const visibleThreads = (): MailThread[] =>
  list.threads.filter((thread) => matchesQuery(thread, query))

// Date d'un fil : l'heure aujourd'hui, le jour cette année, sinon la date complète.
function formatDate(time: number): string {
  const date = new Date(time)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
  }
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function navItem(label: string, isActive: boolean, color: string | null): HTMLButtonElement {
  const item = document.createElement('button')
  item.type = 'button'
  item.className = 'mail-nav__item'
  item.setAttribute('role', 'listitem')
  item.setAttribute('aria-current', String(isActive))
  item.classList.toggle('is-active', isActive)
  const dot = document.createElement('span')
  dot.className = 'mail-nav__dot'
  if (color) dot.style.setProperty('--mail-account-color', color)
  else dot.classList.add('mail-nav__dot--all')
  const text = document.createElement('span')
  text.className = 'mail-nav__label'
  text.textContent = label
  // Seule l'infobulle reste quand la colonne se replie en rail.
  item.title = label
  item.append(dot, text)
  return item
}

function renderNav(): void {
  const all = navItem('Toutes les boîtes', query.accountId === null, null)
  all.dataset['account'] = ''
  const accounts = state.accounts.map((account) => {
    const item = navItem(
      account.name,
      query.accountId === account.id,
      SPACE_COLORS[account.color].swatch
    )
    item.dataset['account'] = account.id
    item.title = `${account.name} · ${account.email}`
    if (account.needsReconnect) {
      item.classList.add('needs-reconnect')
      item.title += ' (à reconnecter)'
      const reconnect = document.createElement('span')
      reconnect.className = 'mail-nav__warning'
      reconnect.textContent = 'Reconnecter'
      reconnect.dataset['reconnect'] = account.id
      reconnect.title = 'La connexion de ce compte a expiré ou a été retirée'
      item.append(reconnect)
    }
    return item
  })
  accountsNav.replaceChildren(all, ...accounts)

  foldersNav.replaceChildren(
    ...MAIL_FOLDERS.map((folder) => {
      const item = navItem(MAIL_FOLDER_LABELS[folder], query.folder === folder, null)
      item.dataset['folder'] = folder
      // Une boîte n'a pas de pastille, mais une icône.
      item.querySelector('.mail-nav__dot')?.replaceWith(mailIcon(folder))
      if (isMailCategory(folder)) {
        const count = document.createElement('span')
        count.className = 'mail-nav__count'
        item.append(count)
      }
      return item
    })
  )
  renderCounts()
  folders.renderNav(userFoldersNav)
}

// Non lus des quatre boîtes (PLU-136), pour le compte affiché ou tous réunis.
function renderCounts(): void {
  for (const item of foldersNav.querySelectorAll<HTMLElement>('[data-folder]')) {
    const box = item.dataset['folder']
    const label = item.querySelector<HTMLElement>('.mail-nav__count')
    if (!isMailCategory(box) || !label) continue
    const count = unreadCounts
      .filter(({ accountId }) => query.accountId === null || accountId === query.accountId)
      .reduce((sum, { counts }) => sum + counts[box], 0)
    label.hidden = count === 0
    label.textContent = count > MAX_SHOWN_COUNT ? `${String(MAX_SHOWN_COUNT)}+` : String(count)
    const unread = count > 1 ? 'non lues' : 'non lue'
    item.title =
      count === 0
        ? MAIL_CATEGORY_LABELS[box]
        : `${MAIL_CATEGORY_LABELS[box]} · ${label.textContent} ${unread}`
    item.setAttribute('aria-label', item.title)
  }
}

// Choix « Sujet · Personne », à droite des pastilles : deux icônes, avec leur
// libellé quand la liste a la place.
function groupingSwitch(): HTMLElement {
  const group = document.createElement('div')
  group.className = 'mail-grouping'
  group.setAttribute('role', 'radiogroup')
  group.setAttribute('aria-label', 'Regrouper les conversations')
  group.append(
    ...GROUPINGS.map(({ value, label, icon, command }) => {
      const option = document.createElement('button')
      option.type = 'button'
      option.className = 'mail-grouping__option'
      option.setAttribute('role', 'radio')
      const isActive = value === state.grouping
      option.classList.toggle('is-active', isActive)
      option.setAttribute('aria-checked', String(isActive))
      option.dataset['grouping'] = value
      option.title = COMMANDS[command].label
      option.setAttribute('aria-label', `Par ${label.toLowerCase()}`)
      const text = document.createElement('span')
      text.className = 'mail-grouping__label'
      text.textContent = label
      option.append(mailIcon(icon), text)
      return option
    })
  )
  return group
}

// Pastilles de filtre en haut de la liste, comme dans Messenger : « Tous » et
// « Non lus », dans la boîte affichée (PLU-136). Hors de Principale, le nom de
// cette boîte ou du dossier (PLU-89) les précède : on voit où l'on est, même
// rail replié.
function renderFilters(): void {
  const box = query.folder
  const boxName = document.createElement('span')
  boxName.className = 'mail-box-name'
  if (typeof box === 'string') {
    boxName.hidden = box === 'primary'
    boxName.textContent = MAIL_FOLDER_LABELS[box]
  } else {
    const folder = folders.folderOf(box.accountId, box.id)
    boxName.textContent = folder?.name ?? 'Dossier'
    boxName.title = folder ? `Dossier : ${folderLabel(folder)}` : 'Dossier'
  }
  const pills = [false, true].map((unreadOnly) => {
    const pill = document.createElement('button')
    pill.type = 'button'
    pill.className = 'mail-filter'
    const isActive = unreadOnly === query.unreadOnly
    pill.classList.toggle('is-active', isActive)
    pill.setAttribute('aria-pressed', String(isActive))
    pill.dataset['unreadOnly'] = String(unreadOnly)
    pill.textContent = unreadOnly ? 'Non lus' : 'Tous'
    return pill
  })
  filtersBar.replaceChildren(boxName, ...pills, groupingSwitch())
}

// Rail déplié ou replié (bouton du bas, Ctrl+Maj+B) ; le choix est mémorisé.
let isNavOpen = localStorage.getItem(NAV_OPEN_KEY) === 'true'

function renderNavToggle(): void {
  app.classList.toggle('is-nav-open', isNavOpen)
  const label = isNavOpen
    ? 'Replier les comptes et les boîtes'
    : 'Déplier les comptes et les boîtes'
  navToggle.title = `${label} (${IS_MAC ? '⌘+Maj+B' : 'Ctrl+Maj+B'})`
  navToggle.setAttribute('aria-label', label)
  navToggle.setAttribute('aria-expanded', String(isNavOpen))
  const text = navToggle.querySelector('.mail-nav__label')
  if (text) text.textContent = isNavOpen ? 'Replier' : 'Déplier'
}

function toggleNav(): void {
  isNavOpen = !isNavOpen
  localStorage.setItem(NAV_OPEN_KEY, String(isNavOpen))
  renderNavToggle()
}

// Bandeau d'un message (erreur, connexion en cours), avec un bouton s'il y a
// quelque chose à faire.
function banner(
  text: string,
  tone: 'info' | 'error',
  action: { label: string; run: () => void } | null = null
): HTMLElement {
  const box = document.createElement('div')
  box.className = `mail-banner mail-banner--${tone}`
  box.setAttribute('role', tone === 'error' ? 'alert' : 'status')
  const message = document.createElement('span')
  message.textContent = text
  box.append(message)
  if (action) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mail-link'
    button.textContent = action.label
    button.addEventListener('click', action.run)
    box.append(button)
  }
  return box
}

// Ce qu'on peut faire après une erreur de connexion.
function connectionAction(error: MailErrorKind): { label: string; run: () => void } {
  return isMailClientError(error)
    ? { label: 'Ouvrir les paramètres', run: plumeMail.openSettings }
    : {
        label: 'Réessayer',
        run: () => {
          plumeMail.addAccount(state.connection.service)
        }
      }
}

// Connexion d'un compte en cours, ou qui vient d'échouer.
function connectionBanners(): HTMLElement[] {
  const { connection } = state
  if (connection.isPending) {
    return [
      banner(
        `Connexion à ${connection.service === 'outlook' ? 'Microsoft' : 'Google'} dans un nouvel onglet…`,
        'info',
        {
          label: 'Ouvrir dans le navigateur du système',
          run: plumeMail.openInBrowser
        }
      )
    ]
  }
  if (connection.error) {
    return [
      banner(MAIL_ERROR_MESSAGES[connection.error], 'error', connectionAction(connection.error))
    ]
  }
  return []
}

function renderBanners(): void {
  const items = connectionBanners()
  // Hors ligne : un seul bandeau, quel que soit le nombre de comptes.
  if (list.errors.some(({ error }) => error === 'offline')) {
    items.push(banner(MAIL_ERROR_MESSAGES.offline, 'info'))
  }
  for (const { accountId, error } of list.errors) {
    const account = accountOf(accountId)
    if (!account || error === 'offline') continue
    const action =
      error === 'reconnect'
        ? {
            label: 'Reconnecter',
            run: () => {
              plumeMail.reconnect(accountId)
            }
          }
        : isMailClientError(error)
          ? { label: 'Ouvrir les paramètres', run: plumeMail.openSettings }
          : null
    items.push(banner(`${account.name} : ${MAIL_ERROR_MESSAGES[error]}`, 'error', action))
  }
  banners.replaceChildren(...items)
  welcomeBanners.replaceChildren(...connectionBanners())
}

// Bouton de rangement d'un fil (au survol de sa ligne, en haut de la
// conversation, dans la barre de sélection).
function actionButton(icon: MailIcon, label: string, run: () => void): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'mail-icon-button'
  button.title = label
  button.setAttribute('aria-label', label)
  button.append(mailIcon(icon))
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    run()
  })
  return button
}

// Boutons d'un fil au survol de sa ligne : archiver (ou restaurer dans la
// corbeille), supprimer, lu / non lu, suivre.
function rowActions(thread: MailThread): HTMLElement {
  const actions = document.createElement('div')
  actions.className = 'mail-thread__actions'
  if (thread.inTrash) {
    actions.append(
      actionButton('restore', 'Restaurer', () => void runThreadAction([thread], 'untrash'))
    )
  } else {
    if (thread.inInbox) {
      actions.append(
        actionButton('archive', 'Archiver (E)', () => void runThreadAction([thread], 'archive'))
      )
    }
    actions.append(
      actionButton('trash', 'Supprimer (#)', () => void runThreadAction([thread], 'trash'))
    )
    const file = actionButton('folder', 'Classer dans… (V)', () => {
      folders.openPicker([thread], file)
    })
    actions.append(file)
  }
  actions.append(
    actionButton(
      thread.unread ? 'read' : 'unread',
      thread.unread ? 'Marquer comme lu (Maj+U)' : 'Marquer comme non lu (Maj+U)',
      () => void runThreadAction([thread], thread.unread ? 'read' : 'unread')
    )
  )
  const star = actionButton(
    'star',
    thread.starred ? 'Ne plus suivre (S)' : 'Suivre (S)',
    () => void runThreadAction([thread], thread.starred ? 'unstar' : 'star')
  )
  star.classList.add('mail-star')
  star.classList.toggle('is-starred', thread.starred)
  actions.append(star)
  return actions
}

// Avatar d'une conversation : un rond, ou deux petits ronds superposés à
// plusieurs. Avec plusieurs comptes, une pastille de la couleur du compte.
function threadAvatar(
  people: readonly MailPerson[],
  account: MailAccount | undefined
): HTMLElement {
  const avatar = peopleAvatar(people)
  if (account && state.accounts.length > 1) {
    const dot = document.createElement('span')
    dot.className = 'mail-avatar__account'
    avatar.append(dot)
  }
  return avatar
}

// Une conversation, comme dans une messagerie : l'avatar, puis les personnes
// (sans soi) et l'heure, puis la dernière phrase (« Toi : » si elle vient
// du compte) et l'objet en petit. Non lue : nom en gras et point à droite.
function threadRow(thread: MailThread): HTMLElement {
  const account = accountOf(thread.accountId)
  const row = document.createElement('div')
  row.tabIndex = 0
  row.className = 'mail-thread'
  row.setAttribute('role', 'listitem')
  row.classList.toggle('is-unread', thread.unread)
  row.classList.toggle('is-selected', selected.has(threadKey(thread)))
  row.setAttribute('aria-selected', String(selected.has(threadKey(thread))))
  const openThread = conversation.current()
  row.classList.toggle(
    'is-open',
    openThread?.id === thread.id && openThread.accountId === thread.accountId
  )
  row.dataset['thread'] = thread.id
  row.dataset['threadAccount'] = thread.accountId
  // Glisser sur un dossier de la navigation la classe (PLU-89).
  row.draggable = !thread.inTrash
  // Les lignes fines se rangent par date parmi les conversations (mail-note.ts).
  row.dataset['date'] = String(thread.date)
  if (account) row.style.setProperty('--mail-account-color', SPACE_COLORS[account.color].swatch)

  const people = conversationPeople(thread, account)

  const top = document.createElement('div')
  top.className = 'mail-thread__top'
  const who = document.createElement('span')
  who.className = 'mail-thread__people'
  who.textContent = peopleText(people)
  top.append(who)
  // Recherche dans toute la boîte de réception : où est rangé ce résultat (PLU-136).
  if (isMailCategory(query.folder) && query.search !== '' && thread.category !== 'primary') {
    const box = document.createElement('span')
    box.className = 'mail-thread__label mail-thread__label--box'
    box.textContent = MAIL_CATEGORY_LABELS[thread.category]
    box.title = `Rangé dans ${MAIL_CATEGORY_LABELS[thread.category]}`
    top.append(box)
  }
  // Libellés Gmail du fil, discrets, hors du dossier ouvert (PLU-89).
  const labels = folders.chips(thread)
  if (labels) top.append(labels)
  if (thread.starred) {
    const star = mailIcon('star')
    star.classList.add('mail-thread__star')
    top.append(star)
  }
  const date = document.createElement('time')
  date.className = 'mail-thread__date'
  date.dateTime = new Date(thread.date).toISOString()
  date.textContent = formatDate(thread.date)
  date.title = new Date(thread.date).toLocaleString('fr-FR')
  top.append(date)

  const bottom = document.createElement('div')
  bottom.className = 'mail-thread__bottom'
  const snippet = document.createElement('span')
  snippet.className = 'mail-thread__snippet'
  const text = snippetText(thread.snippet)
  snippet.textContent = thread.lastIsOwn ? `Toi : ${text}` : text
  const subject = document.createElement('span')
  subject.className = 'mail-thread__subject'
  subject.textContent = thread.subject || '(sans objet)'
  bottom.append(snippet, subject)
  if (thread.unread) {
    const dot = document.createElement('span')
    dot.className = 'mail-thread__dot'
    dot.title = 'Non lu'
    bottom.append(dot)
  }

  const body = document.createElement('div')
  body.className = 'mail-thread__body'
  body.append(top, bottom)
  row.append(threadAvatar(people, account), body, rowActions(thread))
  // Infobulle : toutes les personnes, le nombre de messages et le compte.
  row.title = [
    people.map(({ name }) => name).join(', '),
    thread.messageCount > 1 ? `${String(thread.messageCount)} messages` : '',
    account && state.accounts.length > 1 ? account.email : ''
  ]
    .filter((part) => part !== '')
    .join(' · ')
  return row
}

// Barre des fils choisis : leur nombre et ce qu'on peut en faire.
function renderSelection(): void {
  const threads = selectedThreads()
  selectionBar.hidden = threads.length === 0
  search?.toggleAttribute('hidden', threads.length > 0)
  if (threads.length === 0) return
  selectionCount.textContent =
    threads.length > 1 ? `${String(threads.length)} conversations` : '1 conversation'
  const inTrash = query.folder === 'trash'
  selectionActions.replaceChildren(
    ...(inTrash
      ? [actionButton('restore', 'Restaurer', () => void runCommand('restore'))]
      : [
          actionButton('archive', 'Archiver (E)', () => void runCommand('archive')),
          actionButton('trash', 'Supprimer (#)', () => void runCommand('trash')),
          actionButton('folder', 'Classer dans… (V)', () => {
            folders.openPicker(selectedThreads(), selectionActions)
          })
        ]),
    actionButton('read', 'Marquer comme lu / non lu (Maj+U)', () => void runCommand('toggleRead')),
    actionButton('close', 'Désélectionner (Échap)', clearSelection)
  )
}

// Garde le clavier sur la même ligne après un nouveau rendu, ou sur celle qui
// prend sa place si elle a quitté la liste.
function renderThreads(): void {
  if (holdTimer !== 0) return
  const before = rows()
  const active = document.activeElement
  const focusedIndex = before.findIndex((row) => row === active)
  const focusedKey = focusedIndex >= 0 ? rowKey(before[focusedIndex]) : null
  const threads = visibleThreads()
  threadsList.replaceChildren(...threads.map(threadRow))
  listNotes.place()
  if (focusedKey !== null) {
    const after = rows()
    const target =
      after.find((row) => rowKey(row) === focusedKey) ??
      after[Math.min(focusedIndex, after.length - 1)]
    target?.focus({ preventScroll: true })
  } else if (
    // « Annuler » d'une ligne fine, remise à sa place, garde le clavier.
    active instanceof HTMLElement &&
    active.isConnected &&
    document.activeElement !== active
  ) {
    active.focus({ preventScroll: true })
  }
  // Boîte de réception vide (PLU-85) : la plume tombe une fois, quand elle
  // apparaît, pas à chaque nouveau rendu de la liste.
  const isEmptyInbox =
    !isLoading &&
    threads.length === 0 &&
    list.errors.length === 0 &&
    !list.hasMore &&
    query.folder === 'primary' &&
    !query.unreadOnly &&
    query.search === ''
  if (empty.hidden === isEmptyInbox) empty.hidden = !isEmptyInbox
  // Tant que le service n'a pas répondu, on ne sait pas encore s'il n'y a rien.
  const isUnsure = list.reading !== null && threads.length === 0
  if (isLoading || isEmptyInbox || isUnsure) status.textContent = ''
  else if (isSparse && list.hasMore && !isLoadingMore) {
    const older = document.createElement('button')
    older.type = 'button'
    older.className = 'mail-link'
    older.textContent = 'Chercher dans les mails plus anciens'
    older.addEventListener('click', () => void loadMore())
    status.replaceChildren(older)
  } else if (threads.length === 0 && list.errors.length === 0) {
    status.textContent =
      query.search === '' ? 'Rien par ici.' : 'Rien ne ressemble à ça dans tes mails.'
  } else status.textContent = ''
  renderSelection()
}

// Durée d'une animation, lue dans les design tokens (« 170ms »).
function tokenMs(name: string): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0
}

// Nouveau rendu animé : les lignes qui quittent la liste glissent dehors,
// puis celles qui restent remontent à leur nouvelle place (transform
// seulement : chaque ligne part de son ancienne position et rejoint la
// nouvelle). La ligne fine (note) attend que la conversation soit partie pour
// apparaître à sa place, sans pousser les autres pendant la sortie (PLU-85).
// Seul l'affichage attend : l'action est déjà partie, et « Annuler » marche
// pendant l'animation.
function renderThreadsAnimated(leaving: readonly MailThread[], note?: HTMLElement): void {
  const keys = new Set(leaving.map(threadKey))
  const leavingRows = rows().filter((row) => keys.has(rowKey(row)))
  const slide = (): void => {
    const tops = new Map(rows().map((row) => [rowKey(row), row.getBoundingClientRect().top]))
    renderThreads()
    for (const row of rows()) {
      const top = tops.get(rowKey(row))
      if (top === undefined) {
        if (tops.size > 0) row.classList.add('is-entering')
        continue
      }
      const offset = top - row.getBoundingClientRect().top
      if (offset === 0) continue
      row.style.transition = 'none'
      row.style.transform = `translateY(${String(offset)}px)`
      row.getBoundingClientRect()
      row.style.transition = ''
      row.style.transform = ''
    }
  }
  if (leavingRows.length === 0) {
    slide()
    return
  }
  for (const row of leavingRows) row.classList.add('is-leaving')
  if (note) note.hidden = true
  window.setTimeout(() => {
    if (note) note.hidden = false
    slide()
  }, tokenMs('--duree-moyen-sortie'))
}

function render(): void {
  const hasAccounts = state.accounts.length > 0
  app.hidden = !hasAccounts
  welcome.hidden = hasAccounts
  renderNav()
  renderFilters()
  renderBanners()
  renderThreads()
}

// Les fils suivants se chargent tant que la liste ne remplit pas la page, ou
// quand on approche de son bas.
function fillIfNeeded(): void {
  const { scrollTop, clientHeight, scrollHeight } = threadsList
  if (isSparse) return
  if (scrollTop + clientHeight >= scrollHeight - LOAD_MORE_MARGIN_PX) void loadMore()
}

// La plus récente de la réponse du main et de la liste qu'il a envoyée pendant ce
// temps pour la même demande.
function newest(answer: MailList): MailList {
  const waiting = waitingList
  if (waiting === null) return answer
  // Une demande plus récente que cette réponse la reprendra.
  if (waiting.listing > answer.listing) return answer
  waitingList = null
  return waiting.listing === answer.listing && waiting.version > answer.version ? waiting : answer
}

function applyList(next: MailList): void {
  list = next
  render()
  // La boîte se remplit encore : la petite plume, sous les mails déjà là.
  if (next.reading === 'fill') moreLoader.start()
  else if (!isLoadingMore) void moreLoader.finish()
  // Le fil ouvert suit : ses nouveaux messages s'ajoutent à la conversation.
  conversation.sync(next.threads)
  requestAnimationFrame(fillIfNeeded)
}

// Non lus du rail, et titre de l'onglet : « Mail (3) » s'il reste des
// conversations non lues dans Principale, tous comptes réunis.
async function updateUnread(): Promise<void> {
  const id = ++unreadId
  const next = state.accounts.length === 0 ? [] : await plumeMail.unreadCounts()
  if (id !== unreadId || next === null) return
  unreadCounts = next
  renderCounts()
  const count = next.reduce((sum, { counts }) => sum + counts.primary, 0)
  document.title = count > 0 ? `${MAIL_TITLE} (${String(count)})` : MAIL_TITLE
}

async function load(): Promise<void> {
  if (state.accounts.length === 0) return
  listGrouping = state.grouping
  const id = ++requestId
  isLoading = true
  isLoadingMore = false
  isSparse = false
  moreLoader.cancel()
  // Rien à montrer en attendant (première ouverture, autre boîte) : la plume
  // factrice va chercher les mails, si ça dure.
  if (visibleThreads().length === 0) listLoader.start()
  window.clearTimeout(holdTimer)
  holdTimer = window.setTimeout(() => {
    holdTimer = 0
    renderThreads()
  }, CLEAR_DELAY_MS)
  // Les dossiers (PLU-89) suivent, sans retarder la liste.
  void folders.load(false)
  const answer = await plumeMail.list(query)
  if (id !== requestId) return
  window.clearTimeout(holdTimer)
  holdTimer = 0
  // Plume visible : la liste attend qu'elle ait fait au moins un tour, puis
  // arrive pendant qu'elle s'efface.
  const wasWaiting = await listLoader.finish()
  if (id !== requestId) return
  isLoading = false
  threadsList.scrollTop = 0
  applyList(newest(answer))
  if (wasWaiting) for (const row of rows()) row.classList.add('is-entering')
  // Une boîte qui se remplit d'abord : ses fils lus serviront au compteur.
  if (list.reading !== 'fill') void updateUnread()
  openPending()
}

async function loadMore(): Promise<void> {
  if (!list.hasMore || list.reading !== null || isLoading || isLoadingMore) return
  const id = requestId
  const shown = visibleThreads().length
  isLoadingMore = true
  moreLoader.start()
  renderThreads()
  const answer = await plumeMail.more()
  // Une autre liste a pris la place (load, regroup) : elle a déjà effacé la
  // plume et remis isLoadingMore à false.
  if (id !== requestId) return
  await moreLoader.finish()
  isLoadingMore = false
  if (id !== requestId) return
  const next = newest(answer)
  isSparse = next.threads.length <= shown
  applyList(next)
}

async function refresh(): Promise<void> {
  if (state.accounts.length === 0 || isLoading || isLoadingMore) return
  const id = requestId
  const answer = await plumeMail.refresh()
  if (id !== requestId || answer === null) return
  const next = newest(answer)
  if (next.version > list.version) applyList(next)
  void updateUnread()
}

// Changements trouvés par le main (PLU-68), même onglet caché : la nouvelle
// liste (null : seul le nombre de non lus a pu changer) ; ou suite de la liste
// affichée, qui se remplit ou que le service vient de vérifier (PLU-140). Pendant
// un chargement, ou si elle répond à une demande dont la réponse n'est pas encore
// là, elle attend (newest).
plumeMail.onListChange((next) => {
  if (state.accounts.length === 0) return
  if (next && (isLoading || isLoadingMore || next.listing > list.listing)) {
    if (waitingList === null || next.version > waitingList.version) waitingList = next
    return
  }
  if (isLoading || isLoadingMore) return
  if (next) {
    // Une boîte quittée depuis, ou une version déjà dépassée.
    if (next.listing !== list.listing || next.version <= list.version) return
    applyList(next)
    if (pendingMail) openPending()
    if (next.reading === 'fill') return
  }
  void updateUnread()
})
// « Plume Mail : actualiser » (palette) : la liste et les dossiers.
plumeMail.onRefreshRequest(() => {
  void load()
  void folders.load(true)
})

// Même ligne dans l'autre regroupement : mêmes fils (le plus ancien, le
// dernier message et le nombre de messages).
const sameRow = (a: MailThread, b: MailThread): boolean =>
  a.accountId === b.accountId &&
  a.id === b.id &&
  a.date === b.date &&
  a.messageCount === b.messageCount

// Le regroupement a changé (bouton, palette, paramètres) : le main regroupe
// les fils qu'il garde, sans relire Gmail. La boîte, le compte et la recherche
// restent ; la conversation ouverte se referme, sauf si la même ligne existe
// dans l'autre regroupement (elle s'y rouvre).
async function regroup(): Promise<void> {
  listGrouping = state.grouping
  if (state.accounts.length === 0) return
  if (isLoading) {
    void load()
    return
  }
  const open = conversation.current()
  const id = ++requestId
  isLoadingMore = false
  moreLoader.cancel()
  selected.clear()
  selectionAnchor = null
  // Les lignes se rangent autrement : les lignes fines s'en vont.
  listNotes.clear()
  const answer = await plumeMail.refresh()
  if (id !== requestId) return
  if (answer === null) {
    void load()
    return
  }
  const next = newest(answer)
  const same = open ? next.threads.find((row) => sameRow(row, open)) : undefined
  if (open && !same) conversation.close(false)
  applyList(next)
  if (same) openThread(same)
  void updateUnread()
}

// Un clic sur « Sujet » ou « Personne » : le choix est mémorisé par le main,
// qui renvoie le nouvel état à toutes les pages de Plume Mail.
filtersBar.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const value = event.target.closest<HTMLElement>('[data-grouping]')?.dataset['grouping']
  const grouping = GROUPINGS.find((item) => item.value === value)?.value
  if (!grouping || grouping === state.grouping) return
  state = { ...state, grouping }
  renderFilters()
  plumeMail.setGrouping(grouping)
  void regroup()
})

function select(next: Partial<MailListQuery>): void {
  query = { ...query, ...next }
  renderNav()
  renderFilters()
  selected.clear()
  selectionAnchor = null
  listNotes.clear()
  conversation.close(false)
  void load()
}

accountsNav.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const reconnect = event.target.closest<HTMLElement>('[data-reconnect]')?.dataset['reconnect']
  if (reconnect) {
    plumeMail.reconnect(reconnect)
    return
  }
  const account = event.target.closest<HTMLElement>('[data-account]')?.dataset['account']
  if (account === undefined) return
  const accountId = account === '' ? null : account
  if (accountId === query.accountId) return
  // Un dossier d'un autre compte (PLU-89) laisse la place à la boîte de réception.
  const box = query.folder
  const keepsBox = typeof box === 'string' || accountId === null || box.accountId === accountId
  select(keepsBox ? { accountId } : { accountId, folder: 'primary', unreadOnly: false })
})

// Affiche une boîte. L'une des quatre de la boîte de réception (PLU-136) : sans
// la recherche, qui porte sur les quatre à la fois.
function openBox(folder: MailFolder): void {
  const keepsSearch = !isMailCategory(folder)
  if (folder === query.folder && (keepsSearch || query.search === '')) return
  window.clearTimeout(searchTimer)
  if (!keepsSearch && search) search.value = ''
  select({ folder, unreadOnly: false, search: keepsSearch ? query.search : '' })
}

foldersNav.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const folder = event.target.closest<HTMLElement>('[data-folder]')?.dataset['folder']
  const chosen = MAIL_FOLDERS.find((other) => other === folder)
  if (chosen) openBox(chosen)
})
folders.acceptBoxDrops(foldersNav)

// « Tous · Non lus », dans la boîte affichée.
filtersBar.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const value = event.target.closest<HTMLElement>('[data-unread-only]')?.dataset['unreadOnly']
  if (value === undefined) return
  const unreadOnly = value === 'true'
  if (unreadOnly !== query.unreadOnly) select({ unreadOnly })
})

let searchTimer: number | undefined
search.addEventListener('input', () => {
  window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => {
    if (search.value.trim() !== query.search) select({ search: search.value.trim() })
  }, SEARCH_DELAY_MS)
})
search.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return
  window.clearTimeout(searchTimer)
  select({ search: search.value.trim() })
})

threadsList.addEventListener('scroll', fillIfNeeded, { passive: true })

const rows = (): HTMLElement[] => [...threadsList.querySelectorAll<HTMLElement>('[data-thread]')]

const rowKey = (row: HTMLElement | undefined): string =>
  `${row?.dataset['threadAccount'] ?? ''}/${row?.dataset['thread'] ?? ''}`

const threadOfRow = (row: Element | null | undefined): MailThread | undefined =>
  row instanceof HTMLElement
    ? list.threads.find((thread) => threadKey(thread) === rowKey(row))
    : undefined

// ----- Sélection -----

const selectedThreads = (): MailThread[] =>
  visibleThreads().filter((thread) => selected.has(threadKey(thread)))

function clearSelection(): void {
  if (selected.size === 0) return
  selected.clear()
  selectionAnchor = null
  renderThreads()
}

// Ctrl+clic : ajoute ou retire le fil ; Maj+clic : tous les fils entre le
// dernier cliqué (ou le fil ouvert) et celui-ci.
function selectRow(thread: MailThread, range: boolean): void {
  const key = threadKey(thread)
  const open = conversation.current()
  const anchor = selectionAnchor ?? (open ? threadKey(open) : null)
  if (range && anchor !== null) {
    const keys = visibleThreads().map(threadKey)
    const from = keys.indexOf(anchor)
    const to = keys.indexOf(key)
    if (from >= 0 && to >= 0) {
      const [start, end] = from < to ? [from, to] : [to, from]
      for (const item of keys.slice(start, end + 1)) selected.add(item)
    } else selected.add(key)
  } else if (selected.has(key)) selected.delete(key)
  else selected.add(key)
  while (selected.size > MAX_MAIL_SELECTION) {
    const first = selected.values().next().value
    if (first === undefined) break
    selected.delete(first)
  }
  selectionAnchor = key
  renderThreads()
}

// ----- Ranger -----

// Ce que dit la ligne fine après une action, selon le nombre de lignes. Par
// personne, une ligne de plusieurs fils le dit : « 12 conversations avec
// Jean archivées ».
function actionLabel(action: MailThreadAction, threads: readonly MailThread[]): string | null {
  const [only] = threads
  const scope =
    listGrouping === 'people' && only && threads.length === 1 && only.threadIds.length > 1
      ? `${String(only.threadIds.length)} conversations avec ${peopleText(
          conversationPeople(only, accountOf(only.accountId))
        )}`
      : null
  return threadActionLabel(action, threads.length, scope)
}

// Refus de Gmail, tel que la ligne fine le dit.
const refusedText = (error: MailErrorKind): string =>
  `Gmail a refusé : ${mailActionErrorMessage(error)}`

// Fils à reprendre plus tard (Annuler, Réessayer) : une actualisation a pu
// remplacer leurs objets dans la liste, ou les en retirer (le main ne garde
// que les fils de la boîte). On reprend ceux de la liste ; un fil qui n'y est
// plus y revient, à sa place parmi les autres (par date).
function listedThreads(threads: readonly MailThread[]): MailThread[] {
  return threads.map((thread) => {
    const found = list.threads.find((other) => threadKey(other) === threadKey(thread))
    if (found) return found
    const index = list.threads.findIndex((other) => other.date < thread.date)
    list.threads.splice(index < 0 ? list.threads.length : index, 0, thread)
    return thread
  })
}

// Applique une action à des fils : tout de suite dans la page, puis chez
// Gmail. Les fils qui quittent la boîte s'effacent, et une ligne fine prend
// la place du premier, avec « Annuler » (undoable). Si Gmail refuse, tout
// revient comme avant, et la raison s'affiche sous le premier fil.
async function runThreadAction(
  threads: readonly MailThread[],
  action: MailThreadAction,
  undoable = true
): Promise<void> {
  const [first] = threads
  if (!first) return
  // La boîte affichée : si on en change avant la réponse de Gmail, son refus
  // n'a plus de place dans la page.
  const shownRequest = requestId
  const before = threads.map((thread) => ({ thread, saved: { ...thread } }))
  for (const thread of threads) Object.assign(thread, applyThreadAction(thread, action))
  const leaving = threads.filter((thread) => !matchesQuery(thread, query))
  for (const thread of leaving) selected.delete(threadKey(thread))
  const open = conversation.current()
  // Le fil ouvert quitte la boîte, ou on le marque non lu : il se ferme
  // (rouvert, il serait de nouveau marqué comme lu).
  if (open && threads.includes(open) && (leaving.includes(open) || action === 'unread')) {
    conversation.close(false)
  }
  conversation.refreshActions()

  const pending = plumeMail.modifyThreads({
    action,
    threads: threads.flatMap(({ accountId, threadIds }) =>
      threadIds.map((threadId) => ({ accountId, threadId }))
    )
  })
  // Réponse de Gmail, une fois arrivée.
  let answer: MailResult<null> | null = null
  void pending.then((result) => {
    answer = result
  })
  const undo = (result: MailResult<null>): void => {
    if (result.ok) void runThreadAction(listedThreads(threads), MAIL_THREAD_UNDO[action], false)
  }
  const label = undoable ? actionLabel(action, threads) : null
  // La ligne fine, à la place de la première conversation partie (ou sous
  // elle, si elle reste dans la boîte). « Annuler » attend la réponse de
  // Gmail : on n'annule que ce qui a été fait. Déjà arrivée, la conversation
  // reprend sa place tout de suite, à la place de la ligne.
  const note =
    label === null
      ? null
      : listNotes.add(
          {
            text: label,
            isUndo: true,
            action: {
              label: 'Annuler',
              run: () => {
                if (answer) undo(answer)
                else void pending.then(undo)
              }
            }
          },
          (leaving[0] ?? first).date
        )
  renderThreadsAnimated(leaving, note?.element)

  const result = await pending
  if (!result.ok) {
    note?.close()
    for (const { thread, saved } of before) Object.assign(thread, saved)
    conversation.refreshActions()
    if (shownRequest === requestId) {
      // Les fils reviennent à leur place, la raison sous le premier.
      listNotes.add(
        {
          text: refusedText(result.error),
          tone: 'error',
          action: {
            label: 'Réessayer',
            run: () => void runThreadAction(listedThreads(threads), action, undoable)
          }
        },
        first.date
      )
    } else showToast({ text: mailActionErrorMessage(result.error), tone: 'error' })
    renderThreadsAnimated([])
    void refresh()
    return
  }
  void updateUnread()
}

// Un classement : ce que devient chaque fil dans la page (change), ce qu'on
// demande au service (requests, dans l'ordre), la phrase de la ligne fine (null :
// aucune), et de quoi le défaire.
interface Filing {
  change: (thread: MailThread) => MailThread
  requests: MailFileRequest[]
  text: string | null
  undo: () => void
  retry: () => void
}

// Classe des fils d'un même compte dans un dossier (PLU-89) : Gmail, des
// libellés ; ailleurs, un déplacement, et « Annuler » renvoie chaque fil d'où il
// venait (boîte de réception, son dossier, ou Archive). Ou, quel que soit leur
// compte, dans l'une des quatre boîtes de la boîte de réception (PLU-136).
function runFiling(
  threads: readonly MailThread[],
  choice: FilingChoice,
  undoable = true
): Promise<void> {
  if ('category' in choice) return runClassifying(threads, choice.category, choice)
  const [first] = threads
  if (!first) return Promise.resolve()
  const threadIds = threads.flatMap(({ threadIds: ids }) => ids)
  // Ce que fait « Annuler » : un classement par endroit d'origine.
  const undoChoices: { threads: MailThread[]; choice: FilingChoice }[] =
    'move' in choice
      ? [...groupBy(threads, originOf)].map(([move, group]) => ({
          threads: group,
          choice: { move, text: () => '' }
        }))
      : [
          {
            threads: [...threads],
            choice: { add: choice.remove, remove: choice.add, text: () => '' }
          }
        ]
  return applyFilingTo(threads, {
    change: (thread) => applyFiling(thread, choice),
    requests: [
      'move' in choice
        ? { accountId: first.accountId, threadIds, move: choice.move }
        : { accountId: first.accountId, threadIds, add: choice.add, remove: choice.remove }
    ],
    text: undoable ? choice.text(threads.length) : null,
    undo: () => {
      for (const item of undoChoices) {
        void runFiling(listedThreads(item.threads), item.choice, false)
      }
    },
    retry: () => void runFiling(listedThreads(threads), choice, undoable)
  })
}

function groupBy(
  threads: readonly MailThread[],
  keyOf: (thread: MailThread) => string
): Map<string, MailThread[]> {
  const groups = new Map<string, MailThread[]>()
  for (const thread of threads) {
    const key = keyOf(thread)
    groups.set(key, [...(groups.get(key) ?? []), thread])
  }
  return groups
}

// D'où vient un fil d'un compte IMAP ou Outlook : la boîte de réception, son
// dossier, ou Archive.
const originOf = (thread: MailThread): string =>
  thread.inInbox ? 'inbox' : (thread.folders[0] ?? 'archive')

// Met des fils dans Principale, Promotions, Réseaux sociaux ou Notifications
// (PLU-136). Un fil archivé ou d'un dossier y revient avec : ces boîtes sont la
// boîte de réception. « Annuler » remet chacun dans sa boîte, et où il était.
function runClassifying(
  threads: readonly MailThread[],
  category: MailCategory,
  choice: FilingChoice
): Promise<void> {
  const before = threads.map((thread) => ({ ...thread }))
  const savedOf = new Map(before.map((thread) => [threadKey(thread), thread]))
  const idsOf = (group: readonly MailThread[]): string[] =>
    group.flatMap(({ threadIds }) => threadIds)
  // Une demande par compte et par boîte (une par boîte d'origine pour annuler).
  const classify = (undo: boolean): MailFileRequest[] =>
    [...groupBy(before, (thread) => `${thread.accountId}/${undo ? thread.category : ''}`)].flatMap(
      ([, group]) => {
        const [first] = group
        if (!first) return []
        const box = undo ? first.category : category
        return [{ accountId: first.accountId, threadIds: idsOf(group), category: box, undo }]
      }
    )
  // Ceux qui n'étaient pas dans la boîte de réception, par compte et par origine.
  const outside = [
    ...groupBy(
      before.filter(({ inInbox }) => !inInbox),
      (thread) => `${thread.accountId}/${originOf(thread)}`
    ).values()
  ]
  const moveInbox = (undo: boolean): MailFileRequest[] =>
    outside.flatMap((group): MailFileRequest[] => {
      const [first] = group
      if (!first) return []
      const target = { accountId: first.accountId, threadIds: idsOf(group) }
      if (accountOf(first.accountId)?.service === 'gmail') {
        return [
          undo
            ? { ...target, add: [], remove: ['INBOX'] }
            : { ...target, add: ['INBOX'], remove: [] }
        ]
      }
      return [{ ...target, move: undo ? originOf(first) : 'inbox' }]
    })
  return applyFilingTo(threads, {
    change: (thread) => {
      const isGmail = accountOf(thread.accountId)?.service === 'gmail'
      const inbox =
        thread.inInbox || isGmail
          ? { ...thread, inInbox: true }
          : applyFiling(thread, { move: 'inbox' })
      return applyFiling(inbox, { category })
    },
    requests: [...classify(false), ...moveInbox(false)],
    text: choice.text(threads.length),
    undo: () => {
      void applyFilingTo(listedThreads(threads), {
        change: (thread) => {
          const saved = savedOf.get(threadKey(thread))
          if (!saved) return thread
          const { category: box, inInbox, folders: places } = saved
          return { ...thread, category: box, inInbox, folders: places }
        },
        requests: [...classify(true), ...moveInbox(true)],
        text: null,
        undo: () => undefined,
        retry: () => void refresh()
      })
    },
    retry: () => void runClassifying(listedThreads(threads), category, choice)
  })
}

// Fait un classement : tout de suite dans la page, puis chez le service, comme
// runThreadAction. Les fils qui quittent la boîte glissent dehors, et la ligne
// fine propose « Annuler ».
async function applyFilingTo(threads: readonly MailThread[], filing: Filing): Promise<void> {
  const [first] = threads
  if (!first) return
  const shownRequest = requestId
  const before = threads.map((thread) => ({ thread, saved: { ...thread } }))
  for (const thread of threads) Object.assign(thread, filing.change(thread))
  const leaving = threads.filter((thread) => !matchesQuery(thread, query))
  for (const thread of leaving) selected.delete(threadKey(thread))
  const open = conversation.current()
  if (open && leaving.includes(open)) conversation.close(false)
  conversation.refreshActions()

  // L'une après l'autre ; la première refusée arrête les suivantes.
  const send = async (): Promise<MailResult<null>> => {
    for (const request of filing.requests) {
      const result = await plumeMail.fileThreads(request)
      if (!result.ok) return result
    }
    return { ok: true, value: null }
  }
  const pending = send()
  let answer: MailResult<null> | null = null
  void pending.then((result) => {
    answer = result
  })
  const undo = (result: MailResult<null>): void => {
    if (result.ok) filing.undo()
  }
  const note =
    filing.text === null
      ? null
      : listNotes.add(
          {
            text: filing.text,
            isUndo: true,
            action: {
              label: 'Annuler',
              run: () => {
                if (answer) undo(answer)
                else void pending.then(undo)
              }
            }
          },
          (leaving[0] ?? first).date
        )
  renderThreadsAnimated(leaving, note?.element)

  const result = await pending
  if (!result.ok) {
    note?.close()
    for (const { thread, saved } of before) Object.assign(thread, saved)
    conversation.refreshActions()
    if (shownRequest === requestId) {
      listNotes.add(
        {
          text: refusedText(result.error),
          tone: 'error',
          action: { label: 'Réessayer', run: filing.retry }
        },
        first.date
      )
    } else showToast({ text: mailActionErrorMessage(result.error), tone: 'error' })
    renderThreadsAnimated([])
    void refresh()
    return
  }
  void updateUnread()
  // Les non lus de chaque dossier ont changé.
  void folders.load(false)
}

// Fils visés par une commande : les fils choisis, sinon celui qui a le
// clavier dans la liste, sinon le fil ouvert.
function targetThreads(): MailThread[] {
  const chosen = selectedThreads()
  if (chosen.length > 0) return chosen
  const focused = threadOfRow(document.activeElement?.closest('[data-thread]'))
  if (focused && threadsList.contains(document.activeElement)) return [focused]
  const open = conversation.current()
  return open ? [open] : []
}

// Commande de la palette, d'un bouton ou d'une touche, sur les fils visés.
async function runCommand(command: ThreadCommand, anchor: Element | null = null): Promise<void> {
  const threads = targetThreads()
  if (command === 'fileTo') {
    // Sous la ligne qui a le clavier, sinon sous le bouton de la conversation.
    const focused = document.activeElement?.closest('[data-thread]')
    const button = document.querySelector('[data-thread-command="fileTo"]')
    const where =
      anchor ??
      (focused && threadsList.contains(focused)
        ? focused
        : button instanceof HTMLElement && button.offsetParent !== null
          ? button
          : null)
    folders.openPicker(
      threads.filter(({ inTrash }) => !inTrash),
      where
    )
  } else if (command === 'archive') {
    await runThreadAction(
      threads.filter(({ inInbox, inTrash }) => inInbox && !inTrash),
      'archive'
    )
  } else if (command === 'trash') {
    // Pas de suppression définitive : rien à faire dans la corbeille.
    await runThreadAction(
      threads.filter(({ inTrash }) => !inTrash),
      'trash'
    )
  } else if (command === 'restore') {
    await runThreadAction(
      threads.filter(({ inTrash }) => inTrash),
      'untrash'
    )
  } else if (command === 'toggleRead') {
    await runThreadAction(threads, threads.some(({ unread }) => unread) ? 'read' : 'unread', false)
  } else {
    await runThreadAction(
      threads,
      threads.some(({ starred }) => !starred) ? 'star' : 'unstar',
      false
    )
  }
}

// Supprimer un message seul, ou le marquer comme non lu (en-tête du vrai mail).
async function runMessageAction(message: MailMessage, action: 'trash' | 'unread'): Promise<void> {
  const open = conversation.current()
  if (!open) return
  const ref = { accountId: open.accountId, messageId: message.id }
  if (action === 'unread') {
    await markMessageUnread(open, ref)
    return
  }
  const pending = plumeMail.modifyMessage({ action: 'trash', message: ref })
  // À la place de la bulle : « Message placé dans la corbeille · Annuler ».
  const note = createNote({
    text: 'Message placé dans la corbeille',
    isUndo: true,
    action: {
      label: 'Annuler',
      run: () => {
        conversation.showMessage(message.id)
        void pending.then(async (result) => {
          if (result.ok) await untrashMessage(open, message, ref)
        })
      }
    },
    onClose: (reason) => {
      if (reason === 'expired') conversation.dropMessage(message.id)
    }
  })
  conversation.hideMessage(message.id, note)
  const result = await pending
  if (result.ok) {
    void refresh()
    return
  }
  // La bulle revient, la raison sous elle.
  const isShown = conversation.current() === open
  if (isShown) conversation.showMessage(message.id)
  const retry = (): void => {
    if (conversation.current() === open) void runMessageAction(message, 'trash')
  }
  if (!isShown || !conversation.messageFailure(message.id, refusedText(result.error), retry)) {
    showToast({ text: mailActionErrorMessage(result.error), tone: 'error' })
  }
}

// « Annuler » : le message sort de la corbeille. Refusé, la raison s'affiche
// sous sa bulle, revenue entre-temps.
async function untrashMessage(
  open: MailThread,
  message: MailMessage,
  ref: { accountId: MailAccountId; messageId: string }
): Promise<void> {
  const result = await plumeMail.modifyMessage({ action: 'untrash', message: ref })
  if (result.ok) {
    void refresh()
    return
  }
  const retry = (): void => void untrashMessage(open, message, ref)
  const isShown =
    conversation.current() === open &&
    conversation.messageFailure(message.id, refusedText(result.error), retry)
  if (!isShown) showToast({ text: mailActionErrorMessage(result.error), tone: 'error' })
}

// « Marquer comme non lu » : la conversation se ferme (rouverte, elle serait
// de nouveau lue) et sa ligne passe en non lu. Refusé, la ligne redevient lue
// et la raison s'affiche sous elle, dans la liste : la bulle n'est plus à
// l'écran.
async function markMessageUnread(
  open: MailThread,
  ref: { accountId: MailAccountId; messageId: string }
): Promise<void> {
  const shownRequest = requestId
  Object.assign(open, applyThreadAction(open, 'unread'))
  if (conversation.current() === open) conversation.close(false)
  renderThreads()
  const result = await plumeMail.modifyMessage({ action: 'unread', message: ref })
  void updateUnread()
  if (result.ok) return
  Object.assign(open, applyThreadAction(open, 'read'))
  if (shownRequest !== requestId || !list.threads.includes(open)) {
    showToast({ text: mailActionErrorMessage(result.error), tone: 'error' })
    return
  }
  listNotes.add(
    {
      text: refusedText(result.error),
      tone: 'error',
      action: { label: 'Réessayer', run: () => void markMessageUnread(open, ref) }
    },
    open.date
  )
  renderThreads()
}

// ----- Écrire -----

// Correspondants déjà vus dans les mails chargés, sans ses propres adresses.
function contacts(): string[] {
  const own = new Set(state.accounts.map(({ email }) => email.toLowerCase()))
  const found = new Map<string, string>()
  const add = (header: string): void => {
    for (const part of splitRecipientList(header)) {
      const recipient = parseRecipient(part)
      if (!recipient) continue
      const key = recipient.email.toLowerCase()
      if (own.has(key)) continue
      // Le nom le plus complet l'emporte.
      const current = found.get(key)
      if (current === undefined || (recipient.name !== '' && !current.includes('<'))) {
        found.set(key, formatRecipient(recipient))
      }
    }
  }
  for (const thread of list.threads) for (const address of thread.addresses) add(address)
  return [...found.values()]
}

// Commande de la palette (ou lien mailto:).
function handleAction(action: MailPageAction): void {
  if (!hasState) {
    waitingActions.push(action)
    return
  }
  // Fenêtre « Ajouter un compte mail » (PLU-73), même sans compte.
  if (action.type === 'addAccount') {
    const account = action.reconnectId === null ? undefined : accountOf(action.reconnectId)
    addAccount.open(account ?? null)
    return
  }
  if (state.accounts.length === 0) return
  if (action.type === 'compose') newMessage.open(action.prefill)
  else if (action.type === 'toggleNav') toggleNav()
  else if (action.type === 'back') goBack()
  else if (action.type === 'openBox') showBox(action.box)
  else if (action.type === 'openThread') openNewMail(action)
  else void runPageCommand(action.type)
}

// ----- Notification d'un nouveau mail (PLU-68) -----

// Mail dont la conversation s'ouvre dès que la liste chargée la contient.
let pendingMail: { accountId: MailAccountId; threadId: string } | null = null

// Ligne de la liste qui contient ce fil Gmail.
const rowOfMail = (mail: { accountId: MailAccountId; threadId: string }): MailThread | undefined =>
  list.threads.find(
    ({ accountId, threadIds }) =>
      accountId === mail.accountId && threadIds.some((id) => threadOfPiece(id) === mail.threadId)
  )

// Commande de la palette (PLU-136) : une boîte, de tous les comptes, sans recherche.
function showBox(box: MailCategory): void {
  if (query.accountId === null && query.folder === box && query.search === '') return
  window.clearTimeout(searchTimer)
  if (search) search.value = ''
  select({ accountId: null, folder: box, unreadOnly: false, search: '' })
}

// Un clic sur la notification : la conversation du mail s'ouvre. Si la liste
// affichée ne la contient pas (autre boîte, recherche), Principale, d'où vient
// toute notification (PLU-136), se charge d'abord pour tous les comptes.
function openNewMail(mail: { accountId: MailAccountId; threadId: string }): void {
  pendingMail = mail
  if (isLoading) return
  if (rowOfMail(mail)) {
    openPending()
    return
  }
  if (search) search.value = ''
  select({ accountId: null, folder: 'primary', unreadOnly: false, search: '' })
}

function openPending(): void {
  const row = pendingMail ? rowOfMail(pendingMail) : undefined
  // Le service n'a pas encore répondu : ce mail arrive peut-être (PLU-140).
  if (!row && list.reading !== null) return
  pendingMail = null
  if (!row) return
  openThread(row)
  rowOf(row)?.scrollIntoView({ block: 'nearest' })
}

async function runPageCommand(command: ThreadPageCommand): Promise<void> {
  // Se désabonner (PLU-79) : la confirmation sous l'objet de la conversation
  // ouverte ; sans lettre d'information ouverte, rien n'a de place où s'afficher.
  if (command === 'unsubscribe') {
    if (!conversation.unsubscribe()) {
      showToast({ text: 'Ouvre une newsletter pour t’en désabonner.' })
    }
    return
  }
  if (command === 'reply' || command === 'replyAll' || command === 'forward') {
    // Un fil de la liste a le clavier sans être ouvert : il s'ouvre d'abord.
    const focused = threadOfRow(document.activeElement?.closest('[data-thread]'))
    if (focused && focused !== conversation.current()) {
      openThread(focused, command)
      return
    }
    conversation.reply(command)
    return
  }
  await runCommand(command)
}

function rowOf(thread: MailThread): HTMLElement | undefined {
  return rows().find(
    (row) =>
      row.dataset['thread'] === thread.id && row.dataset['threadAccount'] === thread.accountId
  )
}

// Fil ouvert à droite, en conversation. Ouvrir un fil le marque comme lu.
const conversation = setupConversation({
  account: accountOf,
  remoteImages: () => state.remoteImages,
  imageSenders: () => state.imageSenders,
  byPeople: () => listGrouping === 'people',
  contacts,
  onRead: (thread) => {
    thread.unread = false
    renderThreads()
    conversation.refreshActions()
    void updateUnread()
  },
  onClose: (thread, restoreFocus) => {
    plumeMail.conversationClosed()
    for (const row of threadsList.querySelectorAll('.is-open')) row.classList.remove('is-open')
    clearBack()
    if (restoreFocus) rowOf(thread)?.focus()
  },
  threadCommand: (command) => {
    const open = conversation.current()
    if (!open) return
    // Les boutons du haut visent le fil ouvert, pas la sélection.
    selected.clear()
    void runCommand(command, document.querySelector(`[data-thread-command="${command}"]`))
  },
  messageAction: (message, action) => {
    void runMessageAction(message, action)
  },
  onSent: () => {
    void refresh()
  },
  openLinked: (thread, messageId) => {
    openLinked(thread, messageId)
  }
})

// Nouveau message, à la place de la conversation.
const newMessage = setupNewMessage({
  accounts: () => state.accounts,
  defaultAccount: () =>
    query.accountId ??
    state.accounts.find(({ needsReconnect }) => !needsReconnect)?.id ??
    state.accounts[0]?.id ??
    null,
  contacts,
  onOpen: () => {
    conversation.close(false)
  },
  onClose: () => {
    if (!conversation.current()) app.classList.remove('is-reading')
  },
  onSent: () => {
    void refresh()
  }
})

// ----- Liens entre un transfert et son original (PLU-67) -----

// Conversations quittées en suivant un lien, la plus récente en dernier :
// Alt+← (ou le bouton retour de la souris) les rouvre. Ouvrir une
// conversation depuis la liste, ou la fermer, vide la pile.
const backStack: { thread: MailThread; byPeople: boolean }[] = []

function setBackStack(): void {
  plumeMail.setCanGoBack(backStack.length > 0)
}

function clearBack(): void {
  if (backStack.length === 0) return
  backStack.length = 0
  setBackStack()
}

// Ouvre une conversation sans passer par la liste : la ligne qui la
// contient est marquée comme ouverte (regroupement par sujet seulement :
// par personne, la ligne réunit bien plus que cette conversation).
function showLinked(thread: MailThread, byPeople: boolean, focusMessage: string | null): void {
  newMessage.close()
  for (const other of threadsList.querySelectorAll('.is-open')) other.classList.remove('is-open')
  const row =
    byPeople === (listGrouping === 'people')
      ? list.threads.find(
          (candidate) =>
            candidate.accountId === thread.accountId &&
            (candidate === thread || candidate.threadIds.includes(thread.id))
        )
      : undefined
  if (row) rowOf(row)?.classList.add('is-open')
  conversation.open(row ?? thread, undefined, { byPeople, focusMessage })
}

// Un clic sur « Tu as transféré ce message à … → » ou sur la carte
// « Mail d'origine » : la conversation liée, par sujet, sur ce message.
function openLinked(thread: MailThread, messageId: string | null): void {
  const current = conversation.current()
  if (current) backStack.push({ thread: current, byPeople: conversation.isByPeople() })
  setBackStack()
  showLinked(thread, false, messageId)
}

// Retour à la conversation quittée par un lien.
function goBack(): void {
  const previous = backStack.pop()
  setBackStack()
  if (previous) showLinked(previous.thread, previous.byPeople, null)
}

// Bouton retour de la souris dans la page : comme Alt+←, s'il y a de quoi revenir.
document.addEventListener('mouseup', (event) => {
  if (event.button !== 3 || backStack.length === 0) return
  event.preventDefault()
  goBack()
})

// Ouvre la conversation d'un fil (et, s'il y a lieu, sa zone de réponse).
function openThread(thread: MailThread, replyMode?: MailPageCommand): void {
  newMessage.close()
  clearBack()
  for (const other of threadsList.querySelectorAll('.is-open')) other.classList.remove('is-open')
  rowOf(thread)?.classList.add('is-open')
  const mode =
    replyMode === 'reply' || replyMode === 'replyAll' || replyMode === 'forward'
      ? replyMode
      : undefined
  conversation.open(thread, mode)
}

// Un clic sur un fil : sa conversation, à droite. Ctrl+clic (Cmd+clic sous
// macOS) et Maj+clic le choisissent sans l'ouvrir.
threadsList.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const row = event.target.closest<HTMLElement>('[data-thread]')
  const thread = threadOfRow(row)
  if (!row || !thread) return
  if (event.ctrlKey || event.metaKey || event.shiftKey) {
    selectRow(thread, event.shiftKey)
    return
  }
  if (selected.size > 0) clearSelection()
  selectionAnchor = threadKey(thread)
  // Le fil déjà ouvert : rien à relire.
  if (row.classList.contains('is-open') && conversation.current()) return
  openThread(thread)
})
// Glisser une conversation (ou celles choisies) sur un dossier de la
// navigation la classe (PLU-89, mail-folders.ts).
threadsList.addEventListener('dragstart', (event) => {
  if (!(event.target instanceof Element)) return
  const thread = threadOfRow(event.target.closest('[data-thread]'))
  if (!thread) return
  const threads = selected.has(threadKey(thread)) ? selectedThreads() : [thread]
  folders.setDragged(threads)
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', thread.subject || '(sans objet)')
  }
})
threadsList.addEventListener('dragend', () => {
  folders.setDragged(null)
})

// Entrée ou Espace sur un fil : comme un clic.
threadsList.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return
  if (!(event.target instanceof HTMLElement) || !event.target.matches('[data-thread]')) return
  event.preventDefault()
  event.target.click()
})

// La liste change de largeur (un fil ouvert, le vrai mail, une fenêtre plus
// étroite) : ses fils changent de hauteur, le fil ouvert est ramené dans la vue.
let listWidth = 0
new ResizeObserver(([entry]) => {
  const width = entry?.contentRect.width ?? 0
  if (width === listWidth) return
  listWidth = width
  threadsList.querySelector('.is-open')?.scrollIntoView({ block: 'nearest' })
}).observe(threadsList)

// Vrai quand on écrit : les touches simples restent au champ. La zone de
// réponse compte tout entière (son « + », son menu, ses destinataires) : une
// lettre tapée là n'archive ni ne supprime rien.
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest('input, textarea, select, .mail-composer--reply') !== null)
  )
}

// ↑ / ↓ (ou J / K) d'un fil à l'autre de la liste.
function moveInList(step: 1 | -1): void {
  const items = rows()
  const active = document.activeElement
  const current = items.findIndex((row) => row === active)
  const start = current >= 0 ? current : items.findIndex((row) => row.classList.contains('is-open'))
  const next = items[start < 0 ? 0 : Math.min(items.length - 1, Math.max(0, start + step))]
  next?.focus()
  next?.scrollIntoView({ block: 'nearest' })
}

// Touches simples de rangement et d'écriture.
const COMMAND_KEYS: Readonly<Record<string, ThreadPageCommand | 'compose'>> = {
  e: 'archive',
  '#': 'trash',
  Delete: 'trash',
  s: 'toggleStar',
  v: 'fileTo',
  r: 'reply',
  a: 'replyAll',
  f: 'forward',
  c: 'compose'
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented) return
  // Ctrl+Maj+B (Cmd+Maj+B sous macOS) : déplier ou replier le rail, même
  // en écrivant (aucun champ ne s'en sert).
  if (
    (IS_MAC ? event.metaKey : event.ctrlKey) &&
    event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === 'b' &&
    !app.hidden
  ) {
    toggleNav()
    event.preventDefault()
    return
  }
  // # s'obtient avec AltGr sur un clavier AZERTY (Ctrl+Alt sous Windows).
  const isAltGraphHash = event.key === '#' && event.getModifierState('AltGraph')
  if ((event.ctrlKey || event.altKey || event.metaKey) && !isAltGraphHash) return
  if (isTyping(event.target)) return
  if (app.hidden) return
  if (event.key === 'Escape' && selected.size > 0) {
    clearSelection()
    event.preventDefault()
    return
  }
  if (event.key === 'Escape' && newMessage.isOpen()) {
    newMessage.close()
    event.preventDefault()
    return
  }
  if (conversation.handleKey(event)) {
    event.preventDefault()
    return
  }
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (key === 'u' && event.shiftKey) void runPageCommand('toggleRead')
  // Z : annule la dernière action encore affichée (ligne fine), comme Gmail.
  else if (key === 'z' && !event.shiftKey) {
    if (!undoLast()) return
  } else if (key === 'ArrowDown' || key === 'j') moveInList(1)
  else if (key === 'ArrowUp' || key === 'k') moveInList(-1)
  else {
    const command = event.shiftKey && key !== '#' ? undefined : COMMAND_KEYS[key]
    if (command === undefined) return
    if (command === 'compose') newMessage.open(null)
    else void runPageCommand(command)
  }
  event.preventDefault()
})

// « Ajouter un compte » (accueil, rail) : la fenêtre « Ajouter un compte mail ».
for (const button of document.querySelectorAll<HTMLElement>('[data-add-account]')) {
  button.addEventListener('click', () => {
    addAccount.open(null)
  })
}
// Icônes des boutons du bas du rail (le libellé ne s'affiche que déplié).
element('[data-nav-action="add"]').prepend(mailIcon('add'))
element('[data-nav-action="settings"]').prepend(mailIcon('settings'))
navToggle.prepend(mailIcon('sidebar'))
navToggle.addEventListener('click', toggleNav)
renderNavToggle()
element('[data-open-settings]').addEventListener('click', plumeMail.openSettings)
const composeButton = element('[data-compose-open]')
composeButton.append(mailIcon('compose'))
composeButton.addEventListener('click', () => {
  newMessage.open(null)
})

// Nouvel état : les comptes ont pu changer (connecté, retiré, renommé). Un
// compte ajouté ou retiré relit la liste ; le compte choisi, s'il a été
// retiré, laisse la place à toutes les boîtes.
function onState(next: MailState): void {
  const before = state.accounts.map(({ id, needsReconnect }) => `${id}${String(needsReconnect)}`)
  const images = `${state.remoteImages} ${state.imageSenders.join(' ')}`
  state = next
  if (images !== `${state.remoteImages} ${state.imageSenders.join(' ')}`) {
    conversation.refreshImages()
  }
  const after = state.accounts.map(({ id, needsReconnect }) => `${id}${String(needsReconnect)}`)
  if (query.accountId !== null && !accountOf(query.accountId)) query.accountId = null
  if (typeof query.folder !== 'string' && !accountOf(query.folder.accountId)) {
    query.folder = 'primary'
  }
  render()
  newMessage.refreshAccounts()
  if (before.join() !== after.join()) void load()
  else if (hasState && state.grouping !== listGrouping) void regroup()
  if (!hasState) {
    hasState = true
    for (const action of waitingActions.splice(0)) handleAction(action)
  }
}

// ----- Liens (PLU-66) -----

// Un lien (du vrai mail ou d'une bulle) demande à s'ouvrir : s'il affiche
// l'adresse d'un autre site que celui où il mène, la page avertit d'abord ;
// sinon il s'ouvre aussitôt dans un onglet.
function linkWarning(url: string): { shown: string; target: string } | null {
  const fromFrame = conversation.linkWarning(url)
  if (fromFrame) return fromFrame
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (link.href !== url) continue
    const shown = link.textContent.trim()
    const target = misleadingLink(shown, url)
    if (target !== null) return { shown, target }
  }
  return null
}

plumeMail.onLinkRequest((url) => {
  const warning = linkWarning(url)
  if (!warning) {
    plumeMail.openLink(url)
    return
  }
  showToast({
    text: `Ce lien mène à ${warning.target}, pas à l’adresse affichée (${warning.shown}).`,
    action: {
      label: 'Ouvrir quand même',
      run: () => {
        plumeMail.openLink(url)
      }
    },
    duration: LINK_WARNING_DURATION_MS,
    tone: 'error'
  })
})

// Adresse du lien survolé, en bas de la page, comme dans un navigateur.
const linkStatus = element('[data-link-status]')
plumeMail.onHoverLink((url) => {
  if (url !== '') linkStatus.textContent = url
  linkStatus.classList.toggle('is-visible', url !== '')
})

plumeMail.onStateChange(onState)
// Abonné avant de demander l'état : le main envoie les commandes en attente
// (lien mailto: qui vient d'ouvrir Plume Mail) dès qu'on le lui demande.
plumeMail.onAction(handleAction)
void plumeMail.getState().then(onState)
