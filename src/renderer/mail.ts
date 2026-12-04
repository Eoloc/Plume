// Plume Mail : point d'entrée de mail.html, la page plume://mail ouverte dans
// un onglet. Elle ne voit ni jeton ni identifiant : elle demande au main
// (window.plumeMail, src/preload/mail.ts) les comptes, les fils et les
// messages, et lui confie tout le reste (connexion d'un compte, paramètres).
//
// - À gauche : « Toutes les boîtes », puis chaque compte avec sa couleur ; en
//   dessous, les boîtes (réception, non lus, envoyés, tous les messages).
// - Au centre : la recherche (syntaxe de Gmail), puis les fils de tous les
//   comptes choisis, du plus récent au plus ancien, chargés au défilement.
// - À droite : le dernier message du fil choisi, en texte brut (la vraie
//   lecture arrive avec PLU-47).
//
// Fraîcheur : la liste est lue à l'ouverture, puis le main est interrogé
// toutes les 60 s tant que la page est affichée ; il ne relit que ce qui a
// changé. Hors ligne, la page le dit et attend le retour du réseau, sans
// réessayer en boucle. Tout texte venu d'un message est inséré comme du texte
// (textContent), jamais comme du HTML.

import {
  MAIL_ERROR_MESSAGES,
  MAIL_FOLDER_LABELS,
  MAIL_FOLDERS,
  type MailAccount,
  type MailAccountId,
  type MailErrorKind,
  type MailList,
  type MailListQuery,
  type MailState,
  type MailThread
} from '../shared/mail'
import { SPACE_COLORS } from '../shared/space-colors'

// Intervalle entre deux demandes de changements, page affichée.
const REFRESH_INTERVAL_MS = 60 * 1000
// Attente après la dernière frappe dans la recherche.
const SEARCH_DELAY_MS = 400
// Distance du bas de la liste à partir de laquelle les fils suivants se chargent.
const LOAD_MORE_MARGIN_PX = 600
// Nombre d'expéditeurs affichés pour un fil, avant « … ».
const MAX_SENDERS = 3
// Glyphe « fermer » de la police d'icônes de Windows.
const ICON_CLOSE = ''

const { plumeMail } = window

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Élément de Plume Mail introuvable : ${selector}`)
  return found
}

const app = element('[data-app]')
const welcome = element('[data-welcome]')
const accountsNav = element('[data-accounts]')
const foldersNav = element('[data-folders]')
const search = document.querySelector<HTMLInputElement>('[data-search]')
if (!search) throw new Error('Recherche de Plume Mail introuvable')
const banners = element('[data-banners]')
const welcomeBanners = element('[data-welcome-banners]')
const threadsList = element('[data-threads]')
const status = element('[data-status]')
const reader = element('[data-reader]')
const readerSubject = element('[data-reader-subject]')
const readerMeta = element('[data-reader-meta]')
const readerText = element('[data-reader-text]')
const readerClose = element('[data-reader-close]')
readerClose.textContent = ICON_CLOSE

let state: MailState = {
  hasClient: false,
  encryption: true,
  accounts: [],
  connection: { isPending: false, error: null }
}
let query: MailListQuery = { accountId: null, folder: 'inbox', search: '' }
let list: MailList = { threads: [], hasMore: false, errors: [] }
let isLoading = false
let isLoadingMore = false
// Numéro de la dernière demande : une réponse plus ancienne, arrivée en
// retard (on a changé de boîte entre-temps), est ignorée.
let requestId = 0
let lastLoadAt = 0
// Fil affiché à droite, et numéro de sa lecture (même principe).
let openThread: MailThread | null = null
let readId = 0

const accountOf = (id: MailAccountId): MailAccount | undefined =>
  state.accounts.find((account) => account.id === id)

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
    item.title = account.email
    if (account.needsReconnect) {
      const reconnect = document.createElement('span')
      reconnect.className = 'mail-nav__warning'
      reconnect.textContent = 'Reconnecter'
      reconnect.dataset['reconnect'] = account.id
      reconnect.title = 'Google ne reconnaît plus la connexion de ce compte'
      item.append(reconnect)
    }
    return item
  })
  accountsNav.replaceChildren(all, ...accounts)

  foldersNav.replaceChildren(
    ...MAIL_FOLDERS.map((folder) => {
      const item = navItem(MAIL_FOLDER_LABELS[folder], query.folder === folder, null)
      item.dataset['folder'] = folder
      item.querySelector('.mail-nav__dot')?.remove()
      return item
    })
  )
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
  return error === 'noClient' || error === 'invalidClient'
    ? { label: 'Ouvrir les paramètres', run: plumeMail.openSettings }
    : { label: 'Réessayer', run: plumeMail.addAccount }
}

// Connexion d'un compte en cours, ou qui vient d'échouer.
function connectionBanners(): HTMLElement[] {
  const { connection } = state
  if (connection.isPending) {
    return [
      banner('Connexion à Google dans un nouvel onglet…', 'info', {
        label: 'Ouvrir dans le navigateur du système',
        run: plumeMail.openInBrowser
      })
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
        : error === 'noClient' || error === 'invalidClient'
          ? { label: 'Ouvrir les paramètres', run: plumeMail.openSettings }
          : null
    items.push(banner(`${account.name} : ${MAIL_ERROR_MESSAGES[error]}`, 'error', action))
  }
  banners.replaceChildren(...items)
  welcomeBanners.replaceChildren(...connectionBanners())
}

function threadRow(thread: MailThread): HTMLElement {
  const account = accountOf(thread.accountId)
  const row = document.createElement('button')
  row.type = 'button'
  row.className = 'mail-thread'
  row.setAttribute('role', 'listitem')
  row.classList.toggle('is-unread', thread.unread)
  row.classList.toggle(
    'is-open',
    openThread?.id === thread.id && openThread.accountId === thread.accountId
  )
  row.dataset['thread'] = thread.id
  row.dataset['threadAccount'] = thread.accountId
  if (account) row.style.setProperty('--mail-account-color', SPACE_COLORS[account.color].swatch)

  const people =
    query.folder === 'sent'
      ? `À : ${thread.recipients.join(', ')}`
      : thread.senders.length > MAX_SENDERS
        ? `${thread.senders.slice(0, MAX_SENDERS).join(', ')}…`
        : thread.senders.join(', ')

  const top = document.createElement('div')
  top.className = 'mail-thread__top'
  const senders = document.createElement('span')
  senders.className = 'mail-thread__senders'
  senders.textContent = people
  top.append(senders)
  if (thread.messageCount > 1) {
    const count = document.createElement('span')
    count.className = 'mail-thread__count'
    count.textContent = String(thread.messageCount)
    count.title = `${String(thread.messageCount)} messages`
    top.append(count)
  }
  const date = document.createElement('time')
  date.className = 'mail-thread__date'
  date.dateTime = new Date(thread.date).toISOString()
  date.textContent = formatDate(thread.date)
  date.title = new Date(thread.date).toLocaleString('fr-FR')
  top.append(date)

  const subject = document.createElement('span')
  subject.className = 'mail-thread__subject'
  subject.textContent = thread.subject || '(sans objet)'
  const snippet = document.createElement('span')
  snippet.className = 'mail-thread__snippet'
  snippet.textContent = thread.snippet
  row.append(top, subject, snippet)
  if (account && state.accounts.length > 1) row.title = account.email
  return row
}

function renderThreads(): void {
  threadsList.replaceChildren(...list.threads.map(threadRow))
  if (isLoading && list.threads.length === 0) status.textContent = 'Chargement…'
  else if (list.threads.length === 0 && list.errors.length === 0) {
    status.textContent = query.search === '' ? 'Aucun message ici.' : 'Aucun message trouvé.'
  } else if (isLoadingMore) status.textContent = 'Chargement…'
  else status.textContent = ''
}

function render(): void {
  const hasAccounts = state.accounts.length > 0
  app.hidden = !hasAccounts
  welcome.hidden = hasAccounts
  renderNav()
  renderBanners()
  renderThreads()
}

// Les fils suivants se chargent tant que la liste ne remplit pas la page, ou
// quand on approche de son bas.
function fillIfNeeded(): void {
  const { scrollTop, clientHeight, scrollHeight } = threadsList
  if (scrollTop + clientHeight >= scrollHeight - LOAD_MORE_MARGIN_PX) void loadMore()
}

function applyList(next: MailList): void {
  list = next
  render()
  requestAnimationFrame(fillIfNeeded)
}

async function load(): Promise<void> {
  if (state.accounts.length === 0) return
  const id = ++requestId
  isLoading = true
  isLoadingMore = false
  renderThreads()
  const next = await plumeMail.list(query)
  if (id !== requestId) return
  isLoading = false
  lastLoadAt = Date.now()
  threadsList.scrollTop = 0
  applyList(next)
}

async function loadMore(): Promise<void> {
  if (!list.hasMore || isLoading || isLoadingMore) return
  const id = requestId
  isLoadingMore = true
  renderThreads()
  const next = await plumeMail.more()
  isLoadingMore = false
  if (id !== requestId) return
  applyList(next)
}

async function refresh(): Promise<void> {
  if (state.accounts.length === 0 || isLoading || isLoadingMore) return
  const id = requestId
  lastLoadAt = Date.now()
  const next = await plumeMail.refresh()
  if (id !== requestId || next === null) return
  applyList(next)
}

const isOffline = (): boolean => list.errors.some(({ error }) => error === 'offline')

// Toutes les 60 s, page affichée et réseau présent : les changements.
setInterval(() => {
  if (document.visibilityState === 'visible' && !isOffline()) void refresh()
}, REFRESH_INTERVAL_MS)
// L'onglet réaffiché après plus de 60 s : tout de suite.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return
  if (Date.now() - lastLoadAt >= REFRESH_INTERVAL_MS && !isOffline()) void refresh()
})
// Retour du réseau : la liste est relue une fois.
window.addEventListener('online', () => {
  if (isOffline()) void load()
})
// « Plume Mail : actualiser » (palette).
plumeMail.onRefreshRequest(() => {
  void load()
})

function select(next: Partial<MailListQuery>): void {
  query = { ...query, ...next }
  closeReader()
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
  if (accountId !== query.accountId) select({ accountId })
})

foldersNav.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const folder = event.target.closest<HTMLElement>('[data-folder]')?.dataset['folder']
  const chosen = MAIL_FOLDERS.find((other) => other === folder)
  if (chosen && chosen !== query.folder) select({ folder: chosen })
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

function closeReader(): void {
  openThread = null
  readId++
  reader.hidden = true
  for (const row of threadsList.querySelectorAll('.is-open')) row.classList.remove('is-open')
}

// Un clic sur un fil : son dernier message, en texte brut, à droite.
threadsList.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const row = event.target.closest<HTMLElement>('[data-thread]')
  const thread = list.threads.find(
    ({ id, accountId }) =>
      id === row?.dataset['thread'] && accountId === row.dataset['threadAccount']
  )
  if (!row || !thread) return
  openThread = thread
  const id = ++readId
  for (const other of threadsList.querySelectorAll('.is-open')) other.classList.remove('is-open')
  row.classList.add('is-open')
  reader.hidden = false
  readerSubject.textContent = thread.subject || '(sans objet)'
  readerMeta.textContent = ''
  readerText.textContent = 'Chargement…'
  void plumeMail.message({ accountId: thread.accountId, threadId: thread.id }).then((result) => {
    if (id !== readId) return
    if (!result.ok) {
      readerText.textContent = MAIL_ERROR_MESSAGES[result.error]
      return
    }
    const { from, to, date, text } = result.value
    readerMeta.textContent = `De ${from}\nÀ ${to}\n${new Date(date).toLocaleString('fr-FR')}`
    readerText.textContent = text || '(message vide)'
  })
})

readerClose.addEventListener('click', closeReader)
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !reader.hidden) {
    event.preventDefault()
    closeReader()
  }
})

for (const button of document.querySelectorAll('[data-add-account]')) {
  button.addEventListener('click', plumeMail.addAccount)
}
element('[data-open-settings]').addEventListener('click', plumeMail.openSettings)

// Nouvel état : les comptes ont pu changer (connecté, retiré, renommé). Un
// compte ajouté ou retiré relit la liste ; le compte choisi, s'il a été
// retiré, laisse la place à toutes les boîtes.
function onState(next: MailState): void {
  const before = state.accounts.map(({ id, needsReconnect }) => `${id}${String(needsReconnect)}`)
  state = next
  const after = state.accounts.map(({ id, needsReconnect }) => `${id}${String(needsReconnect)}`)
  if (query.accountId !== null && !accountOf(query.accountId)) query.accountId = null
  render()
  if (before.join() !== after.join()) void load()
}

plumeMail.onStateChange(onState)
void plumeMail.getState().then(onState)
