// Plume Mail : les dossiers de chaque compte dans la page (PLU-89).
//
// - Navigation : une section « Dossiers » sous les boîtes fixes. Dans « Toutes
//   les boîtes », les dossiers sont groupés par compte (pastille de sa
//   couleur) ; un compte choisi ne montre que les siens. Arborescence
//   repliable (chevron, mémorisée), compteur de non lus discret. Rail replié :
//   une seule icône, qui déplie la colonne. Clic droit sur un dossier :
//   « Nouveau sous-dossier… », « Renommer… », « Supprimer… » ; le « + » d'un
//   compte crée un dossier à sa racine.
// - « Classer dans… » (V, bouton au survol d'une ligne, en haut de la
//   conversation, palette) : un petit sélecteur filtrable sous le bouton.
//   Gmail : des cases à cocher (un fil peut avoir plusieurs libellés), et
//   « Archiver aussi » ; on valide par Entrée ou « Appliquer ». IMAP et
//   Outlook : un clic déplace (un dossier est un endroit). Taper un nom qui
//   n'existe pas propose « Nouveau dossier « … » ». En tête, les quatre boîtes
//   de la boîte de réception (PLU-136) : un clic y met la conversation, quel que
//   soit le compte ; une sélection de plusieurs comptes n'a que ces choix.
// - Glisser une conversation de la liste sur un dossier, ou sur l'une de ces
//   quatre boîtes, la classe.
//
// Les dossiers viennent du main (window.plumeMail.folders) ; classer passe
// par la page (mail.ts), qui anime la liste et propose « Annuler ».

import {
  flatFolders,
  folderLabel,
  folderTree,
  isMailCategory,
  isMailFolderName,
  mailActionErrorMessage,
  MAIL_CATEGORIES,
  MAIL_CATEGORY_LABELS,
  MAIL_ERROR_MESSAGES,
  MAX_FOLDER_NAME_LENGTH,
  type MailAccount,
  type MailAccountFolders,
  type MailAccountId,
  type MailBox,
  type MailCategory,
  type MailErrorKind,
  type MailFolderNode,
  type MailFolderRef,
  type MailFolderRequest,
  type MailThread,
  type MailUserFolder
} from '../shared/mail'
import { SPACE_COLORS } from '../shared/space-colors'
import { mailIcon } from './mail-icons'
import { showToast } from './mail-toast'

// Nœuds repliés de l'arborescence (« compte/chemin »), mémorisés.
const COLLAPSED_KEY = 'plume-mail:folders-collapsed'
// Pastilles de dossiers sur une ligne de la liste, au plus (puis « +2 »).
const MAX_CHIPS = 3

const { plumeMail } = window

// Ce qu'on a choisi dans le sélecteur : des libellés à ajouter et retirer
// (Gmail ; INBOX retiré : archiver aussi), un dossier où déplacer, ou l'une des
// quatre boîtes de la boîte de réception (PLU-136). text : ce que dit la ligne
// fine, selon le nombre de conversations.
export type FilingChoice = (
  { add: string[]; remove: string[] } | { move: string } | { category: MailCategory }
) & {
  text: (count: number) => string
}

export interface FoldersHost {
  accounts: () => MailAccount[]
  // Compte affiché (null : toutes les boîtes) et boîte ouverte.
  shownAccount: () => MailAccountId | null
  currentBox: () => MailBox
  open: (folder: MailUserFolder) => void
  // Un dossier a été renommé ou supprimé : la page quitte la boîte si besoin.
  changed: (folder: MailFolderRef) => void
  expandNav: () => void
  file: (threads: readonly MailThread[], choice: FilingChoice) => void
  // La liste des dossiers a changé : la navigation et les lignes se redessinent.
  render: () => void
}

export interface FoldersView {
  // Relit les dossiers (force : sans attendre, sinon une lecture récente sert).
  load: (force: boolean) => Promise<void>
  // Remplit la section « Dossiers » de la navigation.
  renderNav: (container: HTMLElement) => void
  // Un dossier connu, ou undefined.
  folderOf: (accountId: MailAccountId, id: string) => MailUserFolder | undefined
  // Pastilles des libellés Gmail d'une ligne (hors dossier ouvert) ; null s'il n'y en a pas.
  chips: (thread: MailThread) => HTMLElement | null
  // Le sélecteur « Classer dans… », sous anchor (sinon en haut de la liste).
  openPicker: (threads: readonly MailThread[], anchor: Element | null) => void
  // Les quatre boîtes du rail (PLU-136) reçoivent les conversations glissées.
  acceptBoxDrops: (container: HTMLElement) => void
  // Conversations glissées depuis la liste (null : fin du glissement).
  setDragged: (threads: readonly MailThread[] | null) => void
}

// Texte comparé sans accents ni majuscules (filtre du sélecteur).
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const conversations = (count: number): string =>
  count > 1 ? `${String(count)} conversations` : 'Conversation'
const agreed = (count: number, word: string): string => (count > 1 ? `${word}s` : word)

function readCollapsed(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]')
    return new Set(Array.isArray(value) ? value.filter((key) => typeof key === 'string') : [])
  } catch {
    return new Set()
  }
}

export function setupFolders(host: FoldersHost): FoldersView {
  let lists: MailAccountFolders[] = []
  let loading: Promise<void> | null = null
  const collapsed = readCollapsed()
  // Nœuds de la dernière navigation dessinée, par « compte/chemin ».
  const nodes = new Map<string, { account: MailAccount; node: MailFolderNode }>()
  let dragged: readonly MailThread[] | null = null

  const accountOf = (id: MailAccountId): MailAccount | undefined =>
    host.accounts().find((account) => account.id === id)
  const listOf = (id: MailAccountId): MailAccountFolders | undefined =>
    lists.find((list) => list.accountId === id)
  const folderOf = (accountId: MailAccountId, id: string): MailUserFolder | undefined =>
    listOf(accountId)?.folders.find((folder) => folder.id === id)

  async function load(force: boolean): Promise<void> {
    if (host.accounts().length === 0) return
    const run = plumeMail.folders(force).then((next) => {
      lists = next
      host.render()
    })
    loading = run
    try {
      await run
    } finally {
      if (loading === run) loading = null
    }
  }

  const isOpenBox = (folder: MailFolderRef): boolean => {
    const box = host.currentBox()
    return typeof box !== 'string' && box.accountId === folder.accountId && box.id === folder.id
  }

  // ----- Navigation -----

  function nodeRow(account: MailAccount, node: MailFolderNode, depth: number): HTMLElement[] {
    const key = `${account.id}/${node.key}`
    nodes.set(key, { account, node })
    const isLabels = listOf(account.id)?.labels === true
    const row = document.createElement('div')
    row.className = 'mail-folder'
    row.setAttribute('role', 'treeitem')
    row.setAttribute('aria-level', String(depth + 1))
    row.style.setProperty('--mail-folder-depth', String(depth))
    row.dataset['folderKey'] = key
    const hasChildren = node.children.length > 0
    const isCollapsed = collapsed.has(key)
    if (hasChildren) row.setAttribute('aria-expanded', String(!isCollapsed))
    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'mail-folder__toggle'
    toggle.tabIndex = -1
    if (hasChildren) {
      toggle.dataset['folderToggle'] = key
      toggle.title = isCollapsed ? 'Déplier' : 'Replier'
      toggle.setAttribute('aria-label', `${isCollapsed ? 'Déplier' : 'Replier'} ${node.name}`)
      toggle.append(mailIcon('chevron'))
      toggle.classList.toggle('is-collapsed', isCollapsed)
    } else toggle.hidden = true
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'mail-nav__item mail-folder__item'
    item.dataset['folderOpen'] = key
    const folder = node.folder
    const isActive = folder !== null && isOpenBox(folder)
    item.classList.toggle('is-active', isActive)
    item.setAttribute('aria-current', String(isActive))
    item.classList.toggle('is-group', folder === null)
    const icon = mailIcon('folder')
    if (folder?.color) {
      icon.classList.add('is-colored')
      icon.style.setProperty('--mail-folder-color', folder.color)
    }
    const label = document.createElement('span')
    label.className = 'mail-nav__label'
    label.textContent = node.name
    item.append(icon, label)
    if (folder && (folder.unread ?? 0) > 0) {
      const count = document.createElement('span')
      count.className = 'mail-folder__count'
      count.textContent = String(folder.unread)
      count.title = `${String(folder.unread)} non ${agreed(folder.unread ?? 0, 'lu')}`
      item.append(count)
    }
    const where = isLabels ? 'libellé Gmail' : 'dossier'
    item.title =
      folder === null
        ? `${folderLabel(node)} (regroupe des sous-dossiers)`
        : `${folderLabel(node)} · ${where}`
    row.append(toggle, item)
    const children =
      hasChildren && !isCollapsed
        ? node.children.flatMap((child) => nodeRow(account, child, depth + 1))
        : []
    return [row, ...children]
  }

  function addButton(account: MailAccount, label: string): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mail-icon-button mail-folders__add'
    button.title = label
    button.setAttribute('aria-label', label)
    button.dataset['folderCreate'] = account.id
    button.append(mailIcon('add'))
    return button
  }

  function renderNav(container: HTMLElement): void {
    nodes.clear()
    const shown = host.shownAccount()
    const accounts = host
      .accounts()
      .filter((account) => (shown === null || account.id === shown) && !account.needsReconnect)
    const rail = document.createElement('button')
    rail.type = 'button'
    rail.className = 'mail-nav__item mail-folders__rail'
    rail.title = 'Dossiers'
    rail.setAttribute('aria-label', 'Dossiers : déplier la colonne')
    rail.dataset['foldersExpand'] = ''
    rail.classList.toggle('is-active', typeof host.currentBox() !== 'string')
    rail.append(mailIcon('folder'))

    const panel = document.createElement('div')
    panel.className = 'mail-folders__panel'
    const header = document.createElement('div')
    header.className = 'mail-folders__header'
    const title = document.createElement('span')
    title.className = 'mail-folders__title'
    title.textContent = 'Dossiers'
    title.title = 'Tes dossiers ; pour un compte Gmail, ce sont tes libellés Gmail.'
    header.append(title)
    const [only] = accounts
    if (shown !== null && only) header.append(addButton(only, 'Nouveau dossier…'))
    panel.append(header)

    for (const account of accounts) {
      const list = listOf(account.id)
      if (shown === null && accounts.length > 1) {
        const group = document.createElement('div')
        group.className = 'mail-folders__account'
        const dot = document.createElement('span')
        dot.className = 'mail-nav__dot'
        dot.style.setProperty('--mail-account-color', SPACE_COLORS[account.color].swatch)
        const name = document.createElement('span')
        name.className = 'mail-folders__account-name'
        name.textContent = account.name
        name.title = account.email
        group.append(dot, name, addButton(account, `Nouveau dossier dans ${account.name}…`))
        panel.append(group)
      }
      const tree = document.createElement('div')
      tree.className = 'mail-folders__tree'
      tree.setAttribute('role', 'tree')
      tree.setAttribute('aria-label', `Dossiers de ${account.name}`)
      const rows = folderTree(list?.folders ?? []).flatMap((node) => nodeRow(account, node, 0))
      tree.append(...rows)
      if (rows.length === 0) {
        const note = document.createElement('p')
        note.className = 'mail-folders__empty'
        note.textContent =
          list === undefined
            ? loading
              ? 'Je regarde tes dossiers…'
              : ''
            : list.error !== null
              ? 'Dossiers indisponibles pour l’instant.'
              : 'Aucun dossier pour l’instant.'
        if (note.textContent !== '') tree.append(note)
      }
      panel.append(tree)
    }
    container.replaceChildren(rail, panel)
  }

  // ----- Menu contextuel, nom, confirmation -----

  let menu: HTMLElement | null = null

  function closeMenu(): void {
    menu?.remove()
    menu = null
  }

  function showMenu(x: number, y: number, items: { label: string; run: () => void }[]): void {
    closeMenu()
    const element = document.createElement('div')
    element.className = 'mail-menu'
    element.setAttribute('role', 'menu')
    for (const { label, run } of items) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'mail-composer__menu-item'
      item.setAttribute('role', 'menuitem')
      item.textContent = label
      item.addEventListener('click', () => {
        closeMenu()
        run()
      })
      element.append(item)
    }
    document.body.append(element)
    const { width, height } = element.getBoundingClientRect()
    element.style.left = `${String(Math.min(x, window.innerWidth - width - 8))}px`
    element.style.top = `${String(Math.min(y, window.innerHeight - height - 8))}px`
    menu = element
    element.querySelector<HTMLElement>('button')?.focus()
  }

  document.addEventListener(
    'pointerdown',
    (event) => {
      if (menu && !(event.target instanceof Node && menu.contains(event.target))) closeMenu()
    },
    true
  )
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && menu) {
        closeMenu()
        event.preventDefault()
        event.stopPropagation()
      }
    },
    true
  )
  window.addEventListener('blur', closeMenu)

  // Petite fenêtre : un titre, un champ (nom) ou une phrase (confirmation),
  // « Annuler » et le bouton d'action. null : annulée.
  function ask(options: {
    title: string
    text?: string
    name?: string
    confirm: string
    danger?: boolean
  }): Promise<string | null> {
    const dialog = document.createElement('dialog')
    dialog.className = 'mail-add mail-folder-dialog'
    const form = document.createElement('form')
    form.className = 'mail-add__form'
    form.method = 'dialog'
    form.noValidate = true
    const heading = document.createElement('h1')
    heading.className = 'mail-add__title'
    heading.textContent = options.title
    form.append(heading)
    if (options.text !== undefined) {
      const text = document.createElement('p')
      text.className = 'mail-add__hint'
      text.textContent = options.text
      form.append(text)
    }
    const input = document.createElement('input')
    if (options.name !== undefined) {
      const field = document.createElement('label')
      field.className = 'mail-add__field'
      const label = document.createElement('span')
      label.className = 'mail-add__label'
      label.textContent = 'Nom'
      input.className = 'mail-add__input'
      input.value = options.name
      input.maxLength = MAX_FOLDER_NAME_LENGTH
      input.autocomplete = 'off'
      input.spellcheck = false
      field.append(label, input)
      form.append(field)
    }
    const hint = document.createElement('p')
    hint.className = 'mail-add__hint mail-folder-dialog__error'
    hint.hidden = true
    form.append(hint)
    const actions = document.createElement('div')
    actions.className = 'mail-add__actions'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'mail-link'
    cancel.textContent = 'Annuler'
    const confirm = document.createElement('button')
    confirm.type = 'submit'
    confirm.className = `mail-button mail-button--primary${options.danger === true ? ' mail-button--danger' : ''}`
    confirm.textContent = options.confirm
    actions.append(cancel, confirm)
    form.append(actions)
    dialog.append(form)
    document.body.append(dialog)
    return new Promise((resolve) => {
      let result: string | null = null
      cancel.addEventListener('click', () => {
        dialog.close()
      })
      form.addEventListener('submit', (event) => {
        if (options.name === undefined) {
          result = ''
          return
        }
        const name = input.value.trim()
        if (!isMailFolderName(name)) {
          event.preventDefault()
          hint.hidden = false
          hint.textContent =
            name === '' ? 'Donne-lui un nom.' : 'Ce nom ne passe pas : évite « / » et « \\ ».'
          input.focus()
          return
        }
        result = name
      })
      dialog.addEventListener('close', () => {
        dialog.remove()
        resolve(result)
      })
      dialog.showModal()
      if (options.name !== undefined) {
        input.focus()
        input.select()
      } else confirm.focus()
    })
  }

  const errorText = (error: MailErrorKind): string =>
    error === 'folderExists' || error === 'folderName' || error === 'folderNotEmpty'
      ? MAIL_ERROR_MESSAGES[error]
      : mailActionErrorMessage(error)

  async function change(request: MailFolderRequest): Promise<MailUserFolder | null | false> {
    const result = await plumeMail.changeFolder(request)
    if (!result.ok) {
      showToast({ text: errorText(result.error), tone: 'error' })
      return false
    }
    await load(true)
    return result.value
  }

  async function createFolder(
    account: MailAccount,
    parent: MailUserFolder | null,
    initial = ''
  ): Promise<MailUserFolder | null> {
    const name = await ask({
      title: parent ? `Nouveau sous-dossier dans « ${parent.name} »` : 'Nouveau dossier',
      text:
        listOf(account.id)?.labels === true
          ? `Chez Gmail, ce sera un libellé de ${account.email}.`
          : `Dans ${account.email}.`,
      name: initial,
      confirm: 'Créer'
    })
    if (name === null) return null
    const created = await change({
      type: 'create',
      accountId: account.id,
      parentId: parent?.id ?? null,
      name
    })
    return created || null
  }

  async function renameFolder(folder: MailUserFolder): Promise<void> {
    const name = await ask({ title: 'Renommer le dossier', name: folder.name, confirm: 'Renommer' })
    if (name === null || name === folder.name) return
    if ((await change({ type: 'rename', folder, name })) !== false) host.changed(folder)
  }

  async function deleteFolder(account: MailAccount, folder: MailUserFolder): Promise<void> {
    const consequence =
      account.service === 'gmail'
        ? 'Tes mails restent dans Gmail : seul le libellé disparaît.'
        : account.service === 'outlook'
          ? 'Le dossier part avec ses mails dans les Éléments supprimés d’Outlook, d’où tu peux encore le sortir.'
          : 'Plume ne supprime qu’un dossier vide : ses mails seraient effacés pour de bon sur le serveur.'
    const answer = await ask({
      title: `Supprimer « ${folderLabel(folder)} » ?`,
      text: consequence,
      confirm: 'Supprimer',
      danger: true
    })
    if (answer === null) return
    if ((await change({ type: 'delete', folder })) !== false) host.changed(folder)
  }

  // ----- Événements de la navigation -----

  function onNavClick(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return
    if (event.target.closest('[data-folders-expand]')) {
      host.expandNav()
      return
    }
    const create =
      event.target.closest<HTMLElement>('[data-folder-create]')?.dataset['folderCreate']
    if (create !== undefined) {
      const account = accountOf(create)
      if (account) void createFolder(account, null)
      return
    }
    const toggleKey =
      event.target.closest<HTMLElement>('[data-folder-toggle]')?.dataset['folderToggle']
    const openKey = event.target.closest<HTMLElement>('[data-folder-open]')?.dataset['folderOpen']
    const key = toggleKey ?? openKey
    if (key === undefined) return
    const found = nodes.get(key)
    if (!found) return
    if (toggleKey !== undefined || !found.node.folder) {
      if (found.node.children.length === 0) return
      if (collapsed.has(key)) collapsed.delete(key)
      else collapsed.add(key)
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]))
      host.render()
      return
    }
    host.open(found.node.folder)
  }

  function onNavMenu(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return
    const key = event.target.closest<HTMLElement>('[data-folder-key]')?.dataset['folderKey']
    const found = key === undefined ? undefined : nodes.get(key)
    if (!found?.node.folder) return
    event.preventDefault()
    const { account } = found
    const folder = found.node.folder
    showMenu(event.clientX, event.clientY, [
      { label: 'Nouveau sous-dossier…', run: () => void createFolder(account, folder) },
      { label: 'Renommer…', run: () => void renameFolder(folder) },
      { label: 'Supprimer…', run: () => void deleteFolder(account, folder) }
    ])
  }

  // Glisser une conversation sur un dossier de son compte (PLU-89).
  function dropTarget(event: DragEvent): MailUserFolder | null {
    if (!dragged || !(event.target instanceof Element)) return null
    const key = event.target.closest<HTMLElement>('[data-folder-open]')?.dataset['folderOpen']
    const folder = key === undefined ? null : (nodes.get(key)?.node.folder ?? null)
    if (!folder || !dragged.every(({ accountId }) => accountId === folder.accountId)) return null
    return folder
  }

  function clearDropTargets(): void {
    for (const item of document.querySelectorAll('.mail-nav__item.is-drop-target')) {
      item.classList.remove('is-drop-target')
    }
  }

  // Vrai si la conversation est déjà dans cette boîte.
  const isInBox = (thread: MailThread, box: MailCategory): boolean =>
    thread.inInbox && !thread.inTrash && thread.category === box

  // Mettre dans l'une des quatre boîtes (PLU-136).
  const boxChoice = (category: MailCategory): FilingChoice => ({
    category,
    text: (count) =>
      `${conversations(count)} ${agreed(count, 'classée')} dans ${MAIL_CATEGORY_LABELS[category]}`
  })

  // Boîte du rail sous la souris, si l'une des conversations glissées n'y est pas.
  function boxTarget(event: DragEvent): { item: HTMLElement; box: MailCategory } | null {
    if (!dragged || !(event.target instanceof Element)) return null
    const item = event.target.closest<HTMLElement>('[data-folder]')
    const box = item?.dataset['folder']
    if (!item || !isMailCategory(box)) return null
    return dragged.every((thread) => isInBox(thread, box)) ? null : { item, box }
  }

  function acceptBoxDrops(container: HTMLElement): void {
    container.addEventListener('dragover', (event) => {
      const target = boxTarget(event)
      clearDropTargets()
      if (!target) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      target.item.classList.add('is-drop-target')
    })
    container.addEventListener('dragleave', clearDropTargets)
    container.addEventListener('drop', (event) => {
      const target = boxTarget(event)
      clearDropTargets()
      if (!target || !dragged) return
      event.preventDefault()
      host.file(dragged, boxChoice(target.box))
      dragged = null
    })
  }

  function attach(container: HTMLElement): void {
    container.addEventListener('click', onNavClick)
    container.addEventListener('contextmenu', onNavMenu)
    container.addEventListener('dragover', (event) => {
      const folder = dropTarget(event)
      clearDropTargets()
      if (!folder || !(event.target instanceof Element)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      event.target.closest('.mail-folder__item')?.classList.add('is-drop-target')
    })
    container.addEventListener('dragleave', clearDropTargets)
    container.addEventListener('drop', (event) => {
      const folder = dropTarget(event)
      clearDropTargets()
      if (!folder || !dragged) return
      event.preventDefault()
      host.file(dragged, choiceFor(folder))
      dragged = null
    })
  }

  // Classer dans un seul dossier (glisser-déposer, clic dans le sélecteur
  // d'un compte IMAP ou Outlook).
  function choiceFor(folder: MailUserFolder): FilingChoice {
    const name = folderLabel(folder)
    if (listOf(folder.accountId)?.labels === true) {
      return {
        add: [folder.id],
        remove: [],
        text: (count) => `${conversations(count)} ${agreed(count, 'classée')} dans ${name}`
      }
    }
    return {
      move: folder.id,
      text: (count) => `${conversations(count)} ${agreed(count, 'déplacée')} dans ${name}`
    }
  }

  // ----- Pastilles des libellés Gmail -----

  function chips(thread: MailThread): HTMLElement | null {
    if (listOf(thread.accountId)?.labels !== true || thread.folders.length === 0) return null
    const shown = thread.folders
      .map((id) => folderOf(thread.accountId, id))
      .filter((folder): folder is MailUserFolder => folder !== undefined && !isOpenBox(folder))
    if (shown.length === 0) return null
    const box = document.createElement('span')
    box.className = 'mail-thread__labels'
    for (const folder of shown.slice(0, MAX_CHIPS)) {
      const chip = document.createElement('span')
      chip.className = 'mail-thread__label'
      if (folder.color) chip.style.setProperty('--mail-folder-color', folder.color)
      chip.textContent = folder.name
      chip.title = `Libellé Gmail : ${folderLabel(folder)}`
      box.append(chip)
    }
    if (shown.length > MAX_CHIPS) {
      const more = document.createElement('span')
      more.className = 'mail-thread__label mail-thread__label--more'
      more.textContent = `+${String(shown.length - MAX_CHIPS)}`
      more.title = shown
        .slice(MAX_CHIPS)
        .map((folder) => folderLabel(folder))
        .join(', ')
      box.append(more)
    }
    return box
  }

  // ----- Sélecteur « Classer dans… » -----

  let picker: { element: HTMLElement; close: () => void } | null = null

  function closePicker(): void {
    picker?.close()
  }

  async function openPicker(threads: readonly MailThread[], anchor: Element | null): Promise<void> {
    closePicker()
    const [first] = threads
    if (!first) {
      showToast({ text: 'Choisis d’abord une conversation à classer.' })
      return
    }
    // Plusieurs comptes, ou dossiers indisponibles : seulement les quatre
    // boîtes, communes à tous (PLU-136).
    const isOneAccount = threads.every(({ accountId }) => accountId === first.accountId)
    const account = isOneAccount ? accountOf(first.accountId) : undefined
    if (account && !listOf(account.id)) await (loading ?? load(false))
    const list = account ? listOf(account.id) : undefined
    showPicker(threads, account && list?.error === null ? { account, list } : null, anchor)
  }

  function showPicker(
    threads: readonly MailThread[],
    // Le compte des conversations et ses dossiers ; null : aucun dossier à proposer.
    source: { account: MailAccount; list: MailAccountFolders } | null,
    anchor: Element | null
  ): void {
    const userFolders = source?.list.folders ?? []
    const isLabels = source?.list.labels === true
    // Gmail : état de départ de chaque libellé (tous les fils l'ont, certains, aucun).
    const initial = new Map<string, 'all' | 'some' | 'none'>()
    for (const folder of userFolders) {
      const count = threads.filter((thread) => thread.folders.includes(folder.id)).length
      initial.set(folder.id, count === 0 ? 'none' : count === threads.length ? 'all' : 'some')
    }
    const checked = new Map(initial)
    const canArchive = isLabels && threads.some(({ inInbox, inTrash }) => inInbox && !inTrash)

    const element = document.createElement('div')
    element.className = 'mail-picker'
    element.setAttribute('role', 'dialog')
    element.setAttribute('aria-label', 'Classer dans un dossier')
    const search = document.createElement('input')
    search.className = 'mail-picker__search'
    search.type = 'search'
    search.placeholder = 'Classer dans…'
    search.setAttribute('aria-label', search.placeholder)
    search.autocomplete = 'off'
    search.spellcheck = false
    search.maxLength = MAX_FOLDER_NAME_LENGTH
    const options = document.createElement('div')
    options.className = 'mail-picker__list'
    options.setAttribute('role', 'listbox')
    element.append(search, options)
    const archive = document.createElement('label')
    archive.className = 'mail-picker__archive'
    const archiveBox = document.createElement('input')
    archiveBox.type = 'checkbox'
    archive.append(archiveBox, document.createTextNode(' Archiver aussi'))
    const apply = document.createElement('button')
    apply.type = 'button'
    apply.className = 'mail-button mail-button--primary mail-picker__apply'
    apply.textContent = 'Appliquer'
    if (isLabels) {
      const footer = document.createElement('div')
      footer.className = 'mail-picker__footer'
      if (canArchive) footer.append(archive)
      footer.append(apply)
      element.append(footer)
    }

    // Le premier choix utile : la boîte où est déjà la conversation est grisée.
    let active = threads.every((thread) => isInBox(thread, 'primary')) ? 1 : 0
    // Entrées affichées : l'une des quatre boîtes, un dossier, ou « Nouveau
    // dossier « … » ».
    type Entry =
      | { type: 'folder'; folder: MailUserFolder }
      | { type: 'box'; box: MailCategory }
      | { type: 'create'; name: string }
    let entries: Entry[] = []

    const pending = (): { add: string[]; remove: string[] } => {
      const add: string[] = []
      const remove: string[] = []
      for (const [id, state] of checked) {
        const before = initial.get(id)
        if (state === 'all' && before !== 'all') add.push(id)
        if (state === 'none' && before !== 'none') remove.push(id)
      }
      if (archiveBox.checked) remove.push('INBOX')
      return { add, remove }
    }

    function refreshApply(): void {
      const { add, remove } = pending()
      apply.disabled = add.length + remove.length === 0
    }

    function render(): void {
      const filter = plain(search.value.trim())
      const all = flatFolders(userFolders)
      const matches = all.filter((folder) => plain(folderLabel(folder)).includes(filter))
      const isInFolder = (folder: MailUserFolder): boolean =>
        threads.every((thread) => thread.folders.includes(folder.id))
      entries = [
        ...MAIL_CATEGORIES.filter((box) => plain(MAIL_CATEGORY_LABELS[box]).includes(filter)).map(
          (box) => ({ type: 'box', box }) as const
        ),
        ...matches.map((folder) => ({ type: 'folder', folder }) as const)
      ]
      const name = search.value.trim()
      const exists = all.some((folder) => plain(folder.name) === plain(name))
      if (source && name !== '' && !exists && isMailFolderName(name)) {
        entries.push({ type: 'create', name })
      }
      active = Math.min(active, Math.max(0, entries.length - 1))
      options.replaceChildren(
        ...entries.map((entry, index) => {
          const item = document.createElement('button')
          item.type = 'button'
          item.className = 'mail-picker__item'
          item.tabIndex = -1
          item.dataset['index'] = String(index)
          item.classList.toggle('is-active', index === active)
          const text = document.createElement('span')
          text.className = 'mail-picker__label'
          if (entry.type === 'create') {
            item.setAttribute('role', 'option')
            item.append(mailIcon('add'))
            text.textContent = `Nouveau dossier « ${entry.name} »`
          } else if (entry.type === 'box') {
            const { box } = entry
            item.setAttribute('role', 'option')
            item.append(mailIcon(box))
            text.textContent = MAIL_CATEGORY_LABELS[box]
            item.disabled = threads.every((thread) => isInBox(thread, box))
            if (item.disabled) {
              item.title = `${MAIL_CATEGORY_LABELS[box]} · ${threads.length > 1 ? 'elles y sont' : 'elle y est'} déjà`
            }
            // Un filet sépare les boîtes des dossiers.
            const next = entries[index + 1]
            item.classList.toggle('is-last-box', next !== undefined && next.type !== 'box')
          } else {
            const { folder } = entry
            if (filter === '')
              item.style.setProperty('--mail-folder-depth', String(folder.path.length - 1))
            text.textContent = filter === '' ? folder.name : folderLabel(folder)
            item.title = folderLabel(folder)
            if (isLabels) {
              const state = checked.get(folder.id) ?? 'none'
              item.setAttribute('role', 'option')
              item.setAttribute(
                'aria-checked',
                state === 'all' ? 'true' : state === 'some' ? 'mixed' : 'false'
              )
              const box = document.createElement('span')
              box.className = `mail-picker__check is-${state}`
              box.append(mailIcon('check'))
              item.append(box)
            } else {
              const isHere = isInFolder(folder)
              item.setAttribute('role', 'option')
              item.disabled = isHere
              if (isHere) item.title = `${folderLabel(folder)} · elles y sont déjà`
              const icon = mailIcon('folder')
              if (folder.color) icon.style.setProperty('--mail-folder-color', folder.color)
              item.append(icon)
            }
          }
          item.append(text)
          return item
        })
      )
      if (entries.length === 0) {
        const empty = document.createElement('p')
        empty.className = 'mail-picker__empty'
        empty.textContent =
          source && userFolders.length === 0
            ? 'Aucun dossier : tape un nom pour en créer un.'
            : 'Rien de ce nom.'
        options.append(empty)
      }
      refreshApply()
      options.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' })
    }

    function finish(choice: FilingChoice | null): void {
      close()
      if (choice) host.file(threads, choice)
    }

    function applyLabels(): void {
      const { add, remove } = pending()
      if (add.length + remove.length === 0) {
        finish(null)
        return
      }
      const names = (ids: readonly string[]): string =>
        ids
          .filter((id) => id !== 'INBOX')
          .map((id) => userFolders.find((folder) => folder.id === id))
          .filter((folder) => folder !== undefined)
          .map((folder) => folder.name)
          .join(', ')
      const archived = remove.includes('INBOX')
      const onlyAdd = add.length > 0 && remove.every((id) => id === 'INBOX')
      finish({
        add,
        remove,
        text: (count) => {
          const subject = conversations(count)
          if (onlyAdd) {
            const filed = `${subject} ${agreed(count, 'classée')} dans ${names(add)}`
            return archived ? `${filed} et ${agreed(count, 'archivée')}` : filed
          }
          if (add.length === 0 && !archived) {
            return `${subject} ${agreed(count, 'retirée')} de ${names(remove)}`
          }
          if (add.length === 0) return `${subject} ${agreed(count, 'archivée')}`
          return `Dossiers ${count > 1 ? `de ${String(count)} conversations` : 'de la conversation'} mis à jour`
        }
      })
    }

    async function choose(index: number): Promise<void> {
      const entry = entries[index]
      if (!entry) return
      if (entry.type === 'box') {
        const { box } = entry
        finish(threads.every((thread) => isInBox(thread, box)) ? null : boxChoice(box))
        return
      }
      if (entry.type === 'create') {
        close()
        if (!source) return
        const created = await createFolder(source.account, null, entry.name)
        if (created) host.file(threads, choiceFor(created))
        return
      }
      const { folder } = entry
      if (!isLabels) {
        finish(choiceFor(folder))
        return
      }
      const state = checked.get(folder.id) ?? 'none'
      checked.set(folder.id, state === 'all' ? 'none' : 'all')
      active = index
      render()
    }

    options.addEventListener('mousedown', (event) => {
      // Le champ garde le clavier.
      event.preventDefault()
    })
    options.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return
      const index = Number(event.target.closest<HTMLElement>('[data-index]')?.dataset['index'])
      if (Number.isInteger(index)) void choose(index)
    })
    search.addEventListener('input', () => {
      active = 0
      render()
    })
    archiveBox.addEventListener('change', refreshApply)
    apply.addEventListener('click', applyLabels)
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        finish(null)
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        active = Math.max(
          0,
          Math.min(entries.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))
        )
        render()
      } else if (event.key === 'Enter') {
        // Gmail : Entrée applique ce qui est coché, sinon coche et applique
        // le dossier choisi. Ailleurs, déplace vers lui.
        if (isLabels && !apply.disabled) applyLabels()
        else if (isLabels && entries[active]?.type === 'folder') {
          void choose(active).then(applyLabels)
        } else void choose(active)
      } else if (event.key === ' ' && isLabels && event.target !== search) {
        void choose(active)
      } else return
      event.preventDefault()
      event.stopPropagation()
    })

    const onOutside = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || !element.contains(event.target)) finish(null)
    }
    function close(): void {
      document.removeEventListener('pointerdown', onOutside, true)
      window.removeEventListener('blur', onBlur)
      element.remove()
      if (picker?.element === element) picker = null
    }
    const onBlur = (): void => {
      finish(null)
    }
    document.addEventListener('pointerdown', onOutside, true)
    window.addEventListener('blur', onBlur)
    picker = { element, close }

    document.body.append(element)
    render()
    // Sous le bouton (ou en haut de la liste), dans la fenêtre ; il descend
    // de son déclencheur (DA : « ça flotte, puis ça se pose »).
    const box = element.getBoundingClientRect()
    const target = (anchor ?? document.querySelector('[data-threads]'))?.getBoundingClientRect()
    const left = target ? Math.min(target.left, window.innerWidth - box.width - 8) : 8
    const below = target ? (anchor ? target.bottom + 4 : target.top + 8) : 8
    const top =
      below + box.height > window.innerHeight - 8 && target ? target.top - box.height - 4 : below
    element.style.left = `${String(Math.max(8, left))}px`
    element.style.top = `${String(Math.max(8, top))}px`
    search.focus()
  }

  return {
    load,
    renderNav: (container) => {
      if (!container.dataset['foldersReady']) {
        container.dataset['foldersReady'] = 'true'
        attach(container)
      }
      renderNav(container)
    },
    folderOf,
    chips,
    acceptBoxDrops,
    openPicker: (threads, anchor) => {
      void openPicker(threads, anchor)
    },
    setDragged: (threads) => {
      dragged = threads
      if (!threads) clearDropTargets()
    }
  }
}
