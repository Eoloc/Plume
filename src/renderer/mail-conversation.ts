// Plume Mail : le fil ouvert, en conversation, et le vrai mail d'un message.
//
// - Conversation : une bulle par message, comme dans une messagerie
//   instantanée. Les messages du compte lui-même sont à droite, les autres à
//   gauche ; ceux qui se suivent du même expéditeur sont regroupés. Une bulle
//   ne montre que le nouveau texte (mail-content.ts), replié au-delà d'une
//   douzaine de lignes, et des pastilles (images, pièces jointes, mise en
//   forme) qui invitent à ouvrir le vrai mail.
// - Vrai mail : un clic sur une bulle partage la zone de lecture, la
//   conversation à gauche, le message à droite, dans une iframe isolée
//   (mail-frame.ts) ; la liste des fils reste visible à côté. On tire l'écart
//   entre les deux pour changer leur part, mémorisée. Un autre fil choisi
//   pendant ce temps s'ouvre directement : le vrai mail reste en place, vide,
//   le temps de lire le fil, puis montre son message ou se referme. Dans une
//   fenêtre étroite, le message recouvre la conversation (bouton retour).
//
// Tout ce qui vient d'un message est inséré comme du texte ou construit
// élément par élément ; son HTML ne va que dans l'iframe.

import { formatBytes } from '../shared/downloads'
import { clampSplitRatio } from '../shared/layout'
import {
  MAIL_ERROR_MESSAGES,
  type MailAccount,
  type MailAccountId,
  type MailConversation,
  type MailMessage,
  type MailPart,
  type MailPartRef,
  type MailThread
} from '../shared/mail'
import { displayName, emailAddress, splitAddresses } from '../shared/mail-list'
import { countLabel, initials } from '../shared/mail-text'
import { SPACE_COLORS } from '../shared/space-colors'
import { renderLines, summarize, type MessageSummary } from './mail-content'
import { frameDocument, type InlineImages } from './mail-frame'
import { mailIcon, type MailIcon } from './mail-icons'

// Part de la conversation quand le vrai mail est ouvert, mémorisée par la page.
const SPLIT_RATIO_KEY = 'plume-mail:conversation-ratio'
const DEFAULT_SPLIT_RATIO = 0.4
// Pièce jointe image au-delà de laquelle aucune miniature n'est demandée.
const MAX_THUMBNAIL_BYTES = 4 * 1024 * 1024

// Ce que la conversation demande au reste de la page.
export interface ConversationHost {
  account: (id: MailAccountId) => MailAccount | undefined
  askRemoteImages: () => boolean
  // Le fil vient d'être lu : la liste et le titre de l'onglet se mettent à jour.
  onRead: (thread: MailThread) => void
  // La conversation s'est fermée ; restoreFocus : par Échap ou ✕, la liste
  // reprend alors le clavier.
  onClose: (thread: MailThread, restoreFocus: boolean) => void
}

export interface ConversationView {
  open: (thread: MailThread) => void
  // restoreFocus : rendre le clavier à la liste (faux quand on change de boîte
  // ou qu'on tape une recherche).
  close: (restoreFocus: boolean) => void
  current: () => MailThread | null
  // Le réglage des images distantes a changé.
  refreshImages: () => void
  // Échap, ↑ / ↓ et Entrée dans la conversation ; vrai si la touche a servi.
  handleKey: (event: KeyboardEvent) => boolean
}

const { plumeMail } = window

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Élément de Plume Mail introuvable : ${selector}`)
  return found
}

const isSameDay = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString()

// Heure d'une bulle : l'heure aujourd'hui, sinon le jour et l'heure.
function bubbleTime(time: number): string {
  const date = new Date(time)
  const hour = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  if (isSameDay(date, new Date())) return hour
  const day = date.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' })
  })
  return `${day}, ${hour}`
}

const fullDate = (time: number): string =>
  new Date(time).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' })

const senderName = (message: MailMessage): string =>
  message.isOwn ? 'Moi' : displayName(message.from) || '(expéditeur inconnu)'

// Extension affichée à la place d'une miniature (« PDF », « DOCX »).
function extensionOf(part: MailPart): string {
  const extension = /\.([a-z0-9]{1,5})$/i.exec(part.filename)?.[1]
  return (extension ?? part.mimeType.split('/')[1] ?? '').slice(0, 4).toUpperCase() || '—'
}

function chip(icon: MailIcon, label: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'mail-chip'
  button.dataset['openMessage'] = ''
  button.title = 'Voir le mail'
  const text = document.createElement('span')
  text.textContent = label
  button.append(mailIcon(icon), text)
  return button
}

function iconButton(button: HTMLElement, icon: MailIcon): void {
  button.replaceChildren(mailIcon(icon))
}

export function setupConversation(host: ConversationHost): ConversationView {
  const app = element('[data-app]')
  const reading = element('[data-reading]')
  const pane = element('[data-conversation]')
  const subject = element('[data-conversation-subject]')
  const meta = element('[data-conversation-meta]')
  const messagesBox = element('[data-conversation-messages]')
  const handle = element('[data-split-handle]')
  const viewer = element('[data-viewer]')
  const viewerSubject = element('[data-viewer-subject]')
  const viewerFields = element('[data-viewer-fields]')
  const attachmentsList = element('[data-viewer-attachments]')
  const notice = element('[data-viewer-notice]')
  const frameElement = element('[data-viewer-frame]')
  if (!(frameElement instanceof HTMLIFrameElement)) throw new Error('Cadre du message introuvable')
  let frame: HTMLIFrameElement = frameElement
  const closeButton = element('[data-conversation-close]')
  const viewerClose = element('[data-viewer-close]')
  const viewerBack = element('[data-viewer-back]')
  iconButton(closeButton, 'close')
  iconButton(viewerClose, 'close')
  iconButton(viewerBack, 'back')

  let thread: MailThread | null = null
  let conversation: MailConversation | null = null
  // Numéros de la dernière lecture et du dernier vrai mail ouvert : une
  // réponse arrivée après qu'on est passé à autre chose est ignorée.
  let readId = 0
  let viewId = 0
  let viewed: { message: MailMessage; images: InlineImages } | null = null
  // Messages dont on a demandé les images distantes (réglage « demander »).
  const remoteShown = new Set<string>()

  const storedRatio = Number(localStorage.getItem(SPLIT_RATIO_KEY))
  let ratio = Number.isFinite(storedRatio) && storedRatio > 0 ? storedRatio : DEFAULT_SPLIT_RATIO
  app.style.setProperty('--mail-conversation-ratio', String(ratio))

  const refOf = (message: MailMessage, part: MailPart): MailPartRef | null =>
    conversation
      ? { accountId: conversation.accountId, messageId: message.id, partId: part.partId }
      : null

  const bubbles = (): HTMLElement[] => [
    ...messagesBox.querySelectorAll<HTMLElement>('[data-message]')
  ]

  function statusLine(text: string): HTMLElement {
    const line = document.createElement('p')
    line.className = 'mail-list__status'
    line.textContent = text
    return line
  }

  function bubble(message: MailMessage, summary: MessageSummary, isGrouped: boolean): HTMLElement {
    const article = document.createElement('article')
    article.className = 'mail-bubble'
    article.classList.toggle('is-own', message.isOwn)
    article.classList.toggle('is-grouped', isGrouped)
    article.tabIndex = 0
    article.setAttribute('role', 'listitem')
    article.dataset['message'] = message.id
    const name = senderName(message)
    article.setAttribute('aria-label', `${name}, ${fullDate(message.date)}`)

    if (!isGrouped) {
      const header = document.createElement('div')
      header.className = 'mail-bubble__meta'
      if (!message.isOwn) {
        const avatar = document.createElement('span')
        avatar.className = 'mail-bubble__avatar'
        avatar.textContent = initials(name)
        avatar.setAttribute('aria-hidden', 'true')
        header.append(avatar)
      }
      const nameLabel = document.createElement('span')
      nameLabel.className = 'mail-bubble__name'
      nameLabel.textContent = name
      nameLabel.title = message.from
      const time = document.createElement('time')
      time.className = 'mail-bubble__time'
      time.dateTime = new Date(message.date).toISOString()
      time.textContent = bubbleTime(message.date)
      time.title = fullDate(message.date)
      header.append(nameLabel, time)
      article.append(header)
    }

    const body = document.createElement('div')
    body.className = 'mail-bubble__body'
    body.title = isGrouped ? fullDate(message.date) : ''
    const chips: HTMLButtonElement[] = []
    if (summary.images > 0) chips.push(chip('image', countLabel(summary.images, 'image', 'images')))
    if (summary.attachments > 0) {
      chips.push(
        chip('attachment', countLabel(summary.attachments, 'pièce jointe', 'pièces jointes'))
      )
    }
    if (summary.isFormatted) chips.push(chip('formatting', 'Mise en forme'))

    if (summary.lines.length > 0) {
      const text = document.createElement('div')
      text.className = 'mail-bubble__text is-folded'
      text.append(renderLines(summary.lines))
      const more = document.createElement('button')
      more.type = 'button'
      more.className = 'mail-link mail-bubble__more'
      more.dataset['more'] = ''
      more.textContent = 'Afficher plus'
      more.hidden = true
      body.append(text, more)
    } else if (chips.length === 0) {
      body.append(statusLine('(message vide)'))
    }
    if (chips.length > 0) {
      article.classList.add('has-chips')
      const row = document.createElement('div')
      row.className = 'mail-bubble__chips'
      row.append(...chips)
      const hint = document.createElement('span')
      hint.className = 'mail-bubble__hint'
      hint.textContent = 'Voir le mail'
      body.append(row, hint)
    }
    article.append(body)
    return article
  }

  // Les longs messages se replient : « Afficher plus » n'apparaît que si le
  // texte dépasse vraiment la hauteur repliée.
  function foldLongTexts(): void {
    for (const text of messagesBox.querySelectorAll<HTMLElement>('.mail-bubble__text')) {
      const more = text.nextElementSibling
      if (!(more instanceof HTMLElement)) continue
      const overflows = text.scrollHeight > text.clientHeight + 1
      text.classList.toggle('is-folded', overflows)
      more.hidden = !overflows
    }
  }

  function renderConversation(current: MailConversation): void {
    const summaries = current.messages.map(summarize)
    messagesBox.replaceChildren(
      ...current.messages.map((message, index) => {
        const previous = current.messages[index - 1]
        const isGrouped =
          previous !== undefined &&
          previous.isOwn === message.isOwn &&
          emailAddress(previous.from) === emailAddress(message.from)
        return bubble(message, summaries[index] as MessageSummary, isGrouped)
      })
    )
    requestAnimationFrame(() => {
      foldLongTexts()
      // Comme une messagerie : on arrive sur le dernier message.
      messagesBox.scrollTop = messagesBox.scrollHeight
      bubbles().at(-1)?.focus({ preventScroll: true })
    })
    // Fil d'un seul message mis en forme (lettre d'information…) : le vrai
    // mail s'ouvre tout de suite.
    const [only] = current.messages
    const [onlySummary] = summaries
    if (
      current.messages.length === 1 &&
      only &&
      onlySummary &&
      (only.isNewsletter || onlySummary.isFormatted)
    ) {
      void openViewer(only)
    } else if (!viewer.hidden) {
      // Laissé ouvert pendant la lecture d'un autre fil (open) : il se referme.
      closeViewer(false)
    }
  }

  function open(next: MailThread): void {
    // Vrai mail ouvert : il garde sa place, vide, sans que les colonnes
    // bougent, jusqu'à ce que le nouveau fil soit lu (renderConversation).
    if (viewer.hidden) closeViewer(false)
    else clearViewer()
    thread = next
    conversation = null
    remoteShown.clear()
    const id = ++readId
    const account = host.account(next.accountId)
    app.classList.add('is-reading')
    pane.hidden = false
    subject.textContent = next.subject || '(sans objet)'
    meta.textContent = [countLabel(next.messageCount, 'message', 'messages'), account?.name ?? '']
      .filter((part) => part !== '')
      .join(' · ')
    messagesBox.replaceChildren(statusLine('Chargement…'))
    void plumeMail.conversation({ accountId: next.accountId, threadId: next.id }).then((result) => {
      if (id !== readId) return
      if (!result.ok) {
        closeViewer(false)
        messagesBox.replaceChildren(statusLine(MAIL_ERROR_MESSAGES[result.error]))
        return
      }
      conversation = result.value
      renderConversation(result.value)
      if (next.unread) host.onRead(next)
    })
  }

  function close(restoreFocus: boolean): void {
    const closed = thread
    closeViewer(false)
    readId++
    thread = null
    conversation = null
    app.classList.remove('is-reading')
    pane.hidden = true
    messagesBox.replaceChildren()
    if (closed) host.onClose(closed, restoreFocus)
  }

  // ----- Vrai mail -----

  function field(label: string, value: string): HTMLElement[] {
    const term = document.createElement('dt')
    term.textContent = label
    const detail = document.createElement('dd')
    detail.textContent = value
    detail.title = value
    return [term, detail]
  }

  function renderFields(message: MailMessage): void {
    const account = conversation ? host.account(conversation.accountId) : undefined
    const people = (header: string): string => splitAddresses(header).join(', ')
    const items = [
      ...field('De', message.from),
      ...field('À', people(message.to) || '—'),
      ...(message.cc.trim() === '' ? [] : field('Cc', people(message.cc))),
      ...field('Date', fullDate(message.date))
    ]
    if (account) {
      const [term, detail] = field('Compte', `${account.name} · ${account.email}`)
      if (term && detail) {
        const dot = document.createElement('span')
        dot.className = 'mail-nav__dot'
        dot.style.setProperty('--mail-account-color', SPACE_COLORS[account.color].swatch)
        detail.prepend(dot)
        items.push(term, detail)
      }
    }
    viewerFields.replaceChildren(...items)
  }

  function attachmentRow(message: MailMessage, part: MailPart): HTMLElement {
    const ref = refOf(message, part)
    const row = document.createElement('li')
    row.className = 'mail-attachment'
    const thumb = document.createElement('span')
    thumb.className = 'mail-attachment__thumb'
    thumb.textContent = extensionOf(part)
    if (ref && part.mimeType.startsWith('image/') && part.size <= MAX_THUMBNAIL_BYTES) {
      const id = viewId
      void plumeMail.image(ref).then((data) => {
        if (!data || id !== viewId) return
        const image = document.createElement('img')
        image.alt = ''
        image.src = data
        thumb.replaceChildren(image)
      })
    }
    const text = document.createElement('span')
    text.className = 'mail-attachment__text'
    const name = document.createElement('span')
    name.className = 'mail-attachment__name'
    name.textContent = part.filename || 'Pièce jointe'
    name.title = part.filename
    const size = document.createElement('span')
    size.className = 'mail-attachment__size'
    size.textContent = formatBytes(part.size)
    text.append(name, size)
    const download = document.createElement('button')
    download.type = 'button'
    download.className = 'mail-icon-button'
    download.title = `Télécharger ${part.filename}`
    download.setAttribute('aria-label', `Télécharger ${part.filename}`)
    download.append(mailIcon('download'))
    download.addEventListener('click', () => {
      if (ref) plumeMail.download(ref)
    })
    row.append(thumb, text, download)
    return row
  }

  // Chaque message s'affiche dans une iframe neuve, son contenu posé avant
  // qu'elle n'entre dans la page : Chromium place une iframe sandbox dans
  // un processus à part, et deux contenus donnés coup sur coup à la même
  // iframe la laissent parfois blanche. null : une iframe vide.
  function replaceFrame(html: string | null): void {
    const next = frame.cloneNode(false)
    if (!(next instanceof HTMLIFrameElement)) return
    next.removeAttribute('srcdoc')
    if (html !== null) next.srcdoc = html
    frame.replaceWith(next)
    frame = next
  }

  function renderFrame(): void {
    if (!viewed) return
    const { message, images } = viewed
    const showRemote = !host.askRemoteImages() || remoteShown.has(message.id)
    const { html, hasHiddenImages } = frameDocument(message, images, showRemote)
    replaceFrame(html)
    notice.hidden = !hasHiddenImages
  }

  // Images intégrées du message (cid:), lues par le main.
  async function inlineImages(message: MailMessage): Promise<InlineImages> {
    const images = new Map<string, string>()
    await Promise.all(
      message.parts.map(async (part) => {
        const ref = refOf(message, part)
        if (!ref || !part.isInline || part.contentId === null) return
        const data = await plumeMail.image(ref)
        if (data) images.set(part.contentId.toLowerCase(), data)
      })
    )
    return images
  }

  async function openViewer(message: MailMessage): Promise<void> {
    const id = ++viewId
    viewed = null
    app.classList.add('is-viewing')
    viewer.hidden = false
    handle.hidden = false
    for (const item of bubbles()) {
      item.classList.toggle('is-viewed', item.dataset['message'] === message.id)
    }
    viewerSubject.textContent = message.subject || conversation?.subject || '(sans objet)'
    renderFields(message)
    const attachments = message.parts.filter(({ isInline }) => !isInline)
    attachmentsList.replaceChildren(...attachments.map((part) => attachmentRow(message, part)))
    attachmentsList.hidden = attachments.length === 0
    notice.hidden = true
    // Une carte vide le temps de lire les images intégrées.
    replaceFrame(null)
    const images = await inlineImages(message)
    if (id !== viewId) return
    viewed = { message, images }
    renderFrame()
  }

  // Le vrai mail vidé, sans se fermer : en-tête, pièces jointes et carte vides.
  function clearViewer(): void {
    viewId++
    viewed = null
    viewerSubject.textContent = ''
    viewerFields.replaceChildren()
    attachmentsList.replaceChildren()
    attachmentsList.hidden = true
    notice.hidden = true
    replaceFrame(null)
  }

  function closeViewer(focusBubble: boolean): void {
    const shown = viewed?.message.id ?? null
    viewId++
    viewed = null
    app.classList.remove('is-viewing')
    viewer.hidden = true
    handle.hidden = true
    replaceFrame(null)
    for (const item of bubbles()) item.classList.remove('is-viewed')
    if (focusBubble && shown !== null) {
      bubbles()
        .find((item) => item.dataset['message'] === shown)
        ?.focus()
    }
  }

  const messageOf = (id: string | undefined): MailMessage | undefined =>
    conversation?.messages.find((message) => message.id === id)

  messagesBox.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    // Un lien s'ouvre dans un nouvel onglet (le main le capte), sans ouvrir le mail.
    if (event.target.closest('a')) return
    const more = event.target.closest<HTMLElement>('[data-more]')
    if (more) {
      const text = more.previousElementSibling
      const isFolded = text?.classList.toggle('is-folded') ?? false
      more.textContent = isFolded ? 'Afficher plus' : 'Afficher moins'
      return
    }
    // Du texte sélectionné à la souris : on le laisse, sans ouvrir le mail.
    if (!event.target.closest('[data-open-message]') && getSelection()?.toString()) return
    const item = event.target.closest<HTMLElement>('[data-message]')
    const message = messageOf(item?.dataset['message'])
    if (message) void openViewer(message)
  })

  closeButton.addEventListener('click', () => {
    close(true)
  })
  viewerClose.addEventListener('click', () => {
    closeViewer(true)
  })
  viewerBack.addEventListener('click', () => {
    closeViewer(true)
  })
  element('[data-viewer-show-images]').addEventListener('click', () => {
    if (!viewed) return
    remoteShown.add(viewed.message.id)
    renderFrame()
  })

  // Écart entre la conversation et le vrai mail : on le tire pour changer
  // leur part de la zone de lecture, gardée pour la prochaine fois. Les
  // largeurs minimales viennent des design tokens (elles changent avec la
  // largeur de la fenêtre) ; mail.css les applique aussi au redimensionnement.
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    handle.classList.add('is-dragging')
    document.documentElement.classList.add('is-resizing')
    const bounds = reading.getBoundingClientRect()
    const style = getComputedStyle(app)
    const minConversation = parseFloat(style.getPropertyValue('--mail-conversation-min-width'))
    const minViewer = parseFloat(style.getPropertyValue('--mail-viewer-min-width'))
    const onMove = (move: PointerEvent): void => {
      const min = minConversation / bounds.width
      const max = 1 - minViewer / bounds.width
      const wanted = clampSplitRatio((move.clientX - bounds.left) / bounds.width)
      ratio = Math.min(Math.max(wanted, min), Math.max(min, max))
      app.style.setProperty('--mail-conversation-ratio', String(ratio))
    }
    const onUp = (): void => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      handle.classList.remove('is-dragging')
      document.documentElement.classList.remove('is-resizing')
      localStorage.setItem(SPLIT_RATIO_KEY, String(ratio))
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  })

  function handleKey(event: KeyboardEvent): boolean {
    if (event.key === 'Escape') {
      if (!viewer.hidden) {
        closeViewer(true)
        return true
      }
      if (thread) {
        close(true)
        return true
      }
      return false
    }
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !messagesBox.contains(active)) return false
    const items = bubbles()
    const current = active.closest<HTMLElement>('[data-message]')
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const index = current ? items.indexOf(current) : -1
      const next = items[event.key === 'ArrowDown' ? index + 1 : Math.max(0, index - 1)]
      next?.focus()
      next?.scrollIntoView({ block: 'nearest' })
      return true
    }
    if (event.key === 'Enter' && current === active) {
      const message = messageOf(current.dataset['message'])
      if (message) void openViewer(message)
      return true
    }
    return false
  }

  return {
    open,
    close,
    current: () => thread,
    refreshImages: renderFrame,
    handleKey
  }
}
