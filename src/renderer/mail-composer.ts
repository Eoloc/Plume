// Plume Mail : la zone d'écriture, en deux formes.
//
// - Réponse (kind 'reply', PLU-63) : en bas de la conversation, comme une
//   messagerie. Une ligne toujours prête : « + » à gauche, le champ
//   « Message… » qui grandit avec le texte, l'envoi rond à droite. Entrée
//   envoie, Maj+Entrée va à la ligne. Au-dessus, discrètes : les pièces
//   jointes en pastilles, « À Jean Dupont » (un clic déplie À / Cc / Cci) et,
//   si on l'a demandée, la barre de mise en forme. Le menu « + » range le
//   reste : Répondre / Répondre à tous / Transférer, Joindre un fichier,
//   Mise en forme. Dans une conversation « Par personne » (PLU-64), il propose
//   aussi « Nouveau sujet » : un nouveau mail aux mêmes personnes, avec un
//   objet à saisir au-dessus du champ.
// - Nouveau message (kind 'new') : compte d'envoi, À / Cc / Cci, objet,
//   texte, barre de mise en forme et Envoyer. Plus proche d'un mail : Entrée
//   va à la ligne, Ctrl+Entrée envoie.
//
// Les deux ont la même mise en forme simple (gras, italique, lien, liste ;
// Ctrl+B et Ctrl+I toujours actifs), les pièces jointes (glisser-déposer
// d'un fichier, coller une image) et Ctrl+Entrée (Cmd+Entrée sous macOS)
// pour envoyer. Les adresses tapées sont complétées à partir des
// correspondants déjà vus dans les mails chargés. Rien de ce qui est collé
// n'arrive tel quel : seul le texte brut est inséré, et l'envoi ne garde
// qu'un HTML propre (mail-editor.ts).
//
// Signature du compte (PLU-78) :
// - nouveau message : sous le texte, en gris, après « -- », modifiable pour
//   ce mail seulement ; « Retirer pour ce mail » la retire (« Ajouter la
//   signature » la remet). Changer de compte d'envoi change la signature.
// - réponse (et transfert, nouveau sujet, écrits au même endroit) : elle
//   n'encombre pas le champ ; « + signature », près de l'envoi, dit qu'elle
//   sera ajoutée à l'envoi, et un clic la retire pour ce mail. Réponses et
//   transferts ne l'ont que si le compte le demande (« Ajouter aussi aux
//   réponses et transferts »).
// Le main la place sous le texte, avant l'historique cité (mime.ts).

import { formatBytes } from '../shared/downloads'
import { fold } from '../shared/fold'
import {
  MAIL_SEND_ERROR_MESSAGES,
  MAX_MAIL_ATTACHMENTS,
  MAX_MAIL_ATTACHMENTS_BYTES,
  type MailAccount,
  type MailAccountId,
  type MailAttachmentInput,
  type MailPart,
  type MailSignature
} from '../shared/mail'
import {
  parseRecipient,
  parseRecipients,
  recipientsSummary,
  splitRecipientList
} from '../shared/mail-compose'
import { escapeHtml, safeHref } from '../shared/mail-text'
import {
  editorContent,
  enterAction,
  setEditorHtml,
  setEditorText,
  type EditorContent
} from './mail-editor'
import { mailIcon, type MailIcon } from './mail-icons'

export type ReplyMode = 'reply' | 'replyAll' | 'forward' | 'newSubject'

// Correspondants proposés au plus pendant la saisie d'une adresse.
const MAX_SUGGESTIONS = 6
const IS_MAC = /Mac/i.test(navigator.platform)
const SEND_SHORTCUT = IS_MAC ? '⌘+Entrée' : 'Ctrl+Entrée'
// Barre de mise en forme d'une réponse affichée (choix mémorisé).
const FORMAT_BAR_KEY = 'plume-mail-format-bar'

const MODE_LABELS: Readonly<Record<ReplyMode, string>> = {
  reply: 'Répondre',
  replyAll: 'Répondre à tous',
  forward: 'Transférer',
  newSubject: 'Nouveau sujet'
}

const MODE_ICONS: Readonly<Record<ReplyMode, MailIcon>> = {
  reply: 'reply',
  replyAll: 'replyAll',
  forward: 'forward',
  newSubject: 'compose'
}

const PLACEHOLDERS: Readonly<Record<ReplyMode, string>> = {
  reply: 'Message…',
  replyAll: 'Message à tous…',
  forward: 'Ajouter un message…',
  newSubject: 'Message…'
}

interface Attachment extends MailAttachmentInput {
  id: number
}

export interface ComposerOptions {
  kind: 'reply' | 'new'
  // Comptes proposés pour l'envoi (nouveau message).
  accounts: () => readonly MailAccount[]
  // Correspondants déjà vus (« Jean Dupont <jean@x.fr> »).
  contacts: () => readonly string[]
  // Zone où l'on peut déposer un fichier (la conversation, le nouveau message).
  dropZone: HTMLElement
  onSend: () => void
  // Quelque chose a changé (brouillon à enregistrer).
  onChange: () => void
  // Réponse : on a choisi Répondre, Répondre à tous ou Transférer.
  onModeChange: (mode: ReplyMode) => void
}

// Ce qui a été écrit, à confier au main.
export interface ComposerValues {
  accountId: MailAccountId | null
  to: string
  cc: string
  bcc: string
  subject: string
  content: EditorContent
  attachments: MailAttachmentInput[]
  // Pièces jointes du message transféré qu'on garde.
  forwardParts: string[]
  // Signature à ajouter à l'envoi, en HTML ; null : aucune (retirée, ou le
  // compte n'en a pas).
  signature: string | null
}

// Copie de tout ce qui a été écrit, pour le remettre (envoi annulé).
export interface ComposerSnapshot {
  accountId: MailAccountId | null
  to: string
  cc: string
  bcc: string
  subject: string
  body: Node[]
  attachments: Attachment[]
  forwardParts: MailPart[]
  mode: ReplyMode
  // Signature telle qu'elle était : son texte (nouveau message), retirée ou non.
  signature: Node[]
  signatureAccount: MailAccountId | null
  signatureSource: string
  signatureEdited: boolean
  signatureOff: boolean
}

export interface Composer {
  root: HTMLElement
  // Donne le clavier au texte (ou au premier destinataire s'il est vide).
  focus: (target?: 'body' | 'to' | 'subject') => void
  values: () => ComposerValues
  setRecipients: (to: string, cc: string, bcc?: string) => void
  setSubject: (subject: string) => void
  setBody: (text: string) => void
  setAccount: (id: MailAccountId) => void
  // Réponse : la signature du compte de la conversation (null : aucune).
  setSignature: (signature: MailSignature | null) => void
  // Réponse : le choix affiché ; « Répondre à tous » n'est proposé que s'il
  // change quelque chose, « Nouveau sujet » que « Par personne ».
  setMode: (mode: ReplyMode, canReplyAll: boolean, canNewSubject?: boolean) => void
  mode: () => ReplyMode
  setForwardParts: (parts: readonly MailPart[]) => void
  snapshot: () => ComposerSnapshot
  restore: (snapshot: ComposerSnapshot) => void
  clear: () => void
  setError: (text: string | null) => void
  // Message envoyé, figé pendant le délai d'annulation, avec sa ligne d'envoi.
  setSending: (line: HTMLElement | null) => void
  setStatus: (text: string) => void
  // Rien d'écrit : ni texte, ni pièce jointe (les destinataires préremplis
  // d'une réponse ne comptent pas).
  isBlank: () => boolean
  refreshAccounts: () => void
}

function button(
  className: string,
  icon: MailIcon | null,
  label: string,
  title: string = label
): HTMLButtonElement {
  const item = document.createElement('button')
  item.type = 'button'
  item.className = className
  item.title = title
  item.setAttribute('aria-label', label)
  if (icon) item.append(mailIcon(icon))
  return item
}

// Une ligne de champ : son libellé (« À », « Objet »), puis le champ.
function fieldRow(label: string, input: HTMLElement): HTMLElement {
  const row = document.createElement('div')
  row.className = 'mail-composer__field'
  const text = document.createElement('label')
  text.className = 'mail-composer__label'
  text.textContent = label
  if (input.id === '') input.id = `mail-field-${Math.random().toString(36).slice(2)}`
  text.htmlFor = input.id
  row.append(text, input)
  return row
}

function textInput(placeholder: string, label: string): HTMLInputElement {
  const input = document.createElement('input')
  input.type = 'text'
  input.className = 'mail-composer__input'
  input.placeholder = placeholder
  input.setAttribute('aria-label', label)
  input.autocomplete = 'off'
  input.spellcheck = false
  return input
}

// Met en forme le texte sélectionné. document.execCommand est dite dépréciée,
// mais c'est toujours la seule façon de modifier un texte contenteditable en
// gardant l'annulation (Ctrl+Z) ; Chromium la prend entièrement en charge.
function format(command: string, value?: string): void {
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  document.execCommand(command, false, value)
}

const validMimeType = (type: string): string =>
  /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(type) ? type : 'application/octet-stream'

export function createComposer(options: ComposerOptions): Composer {
  const isReply = options.kind === 'reply'
  let mode: ReplyMode = 'reply'
  let canReplyAll = false
  let canNewSubject = false
  let attachments: Attachment[] = []
  let forwardParts: MailPart[] = []
  let nextAttachmentId = 0
  // Réponse : champs À / Cc / Cci dépliés (sinon, « À Jean Dupont »).
  let fieldsOpen = false
  let formatBarShown = localStorage.getItem(FORMAT_BAR_KEY) === 'true'
  // Message envoyé, en attente pendant le délai d'annulation : figé (PLU-71).
  let isSending = false
  // Signature (PLU-78). Réponse : celle du compte de la conversation.
  // Nouveau message : le compte dont elle vient, son HTML d'origine, et si
  // on l'a modifiée pour ce mail. signatureOff : retirée pour ce mail.
  let replySignature: MailSignature | null = null
  let signatureAccount: MailAccountId | null = null
  let signatureSource = ''
  let signatureEdited = false
  let signatureOff = false

  const root = document.createElement('form')
  root.className = `mail-composer mail-composer--${options.kind}`
  root.noValidate = true
  root.addEventListener('submit', (event) => {
    event.preventDefault()
  })

  // ----- Champs -----
  const fields = document.createElement('div')
  fields.className = 'mail-composer__fields'
  const accountSelect = document.createElement('select')
  accountSelect.className = 'mail-composer__input mail-composer__select'
  accountSelect.setAttribute('aria-label', "Compte d'envoi")
  const to = textInput('Destinataires', 'Destinataires')
  const cc = textInput('', 'Copie (Cc)')
  const bcc = textInput('', 'Copie cachée (Cci)')
  const subject = textInput('Objet', 'Objet')
  subject.spellcheck = true
  const toRow = fieldRow('À', to)
  const ccRow = fieldRow('Cc', cc)
  const bccRow = fieldRow('Cci', bcc)
  const showCopies = document.createElement('button')
  showCopies.type = 'button'
  showCopies.className = 'mail-link mail-composer__copies'
  showCopies.textContent = 'Cc Cci'
  showCopies.title = 'Ajouter des destinataires en copie'
  toRow.append(showCopies)
  ccRow.hidden = true
  bccRow.hidden = true
  if (!isReply) fields.append(fieldRow('De', accountSelect))
  fields.append(toRow, ccRow, bccRow)
  // Réponse : l'objet ne s'affiche que pour un nouveau sujet.
  const subjectRow = fieldRow('Objet', subject)
  if (!isReply) fields.append(subjectRow)
  subjectRow.hidden = isReply

  showCopies.addEventListener('click', () => {
    ccRow.hidden = false
    bccRow.hidden = false
    showCopies.hidden = true
    cc.focus()
  })

  // Réponse : à qui elle part, sur une ligne discrète ; un clic déplie les
  // champs.
  const recipients = document.createElement('button')
  recipients.type = 'button'
  recipients.className = 'mail-composer__recipients'
  recipients.title = 'Modifier les destinataires'
  const recipientsLabel = document.createElement('span')
  recipientsLabel.className = 'mail-composer__recipients-text'
  recipients.append(recipientsLabel, mailIcon('chevron'))
  recipients.addEventListener('click', () => {
    fieldsOpen = true
    renderRecipients()
    to.focus()
  })

  // ----- Pièces jointes -----
  const attachmentList = document.createElement('ul')
  attachmentList.className = 'mail-composer__attachments'
  attachmentList.setAttribute('aria-label', 'Pièces jointes')
  attachmentList.hidden = true

  // ----- Texte -----
  const box = document.createElement('div')
  box.className = 'mail-composer__box'
  const editor = document.createElement('div')
  editor.className = 'mail-composer__editor is-empty'
  editor.contentEditable = 'true'
  editor.spellcheck = true
  editor.setAttribute('role', 'textbox')
  editor.setAttribute('aria-multiline', 'true')
  editor.setAttribute('aria-label', 'Message')
  editor.dataset['placeholder'] = isReply ? PLACEHOLDERS.reply : 'Votre message'

  // Signature d’un nouveau message : « -- », son texte (modifiable pour ce
  // mail), « Retirer pour ce mail ».
  const signatureRow = document.createElement('div')
  signatureRow.className = 'mail-composer__signature'
  signatureRow.hidden = true
  const signaturePrefix = document.createElement('span')
  signaturePrefix.className = 'mail-composer__signature-prefix'
  signaturePrefix.textContent = '--'
  signaturePrefix.setAttribute('aria-hidden', 'true')
  const signatureEditor = document.createElement('div')
  signatureEditor.className = 'mail-composer__signature-text'
  signatureEditor.contentEditable = 'true'
  signatureEditor.spellcheck = true
  signatureEditor.setAttribute('role', 'textbox')
  signatureEditor.setAttribute('aria-multiline', 'true')
  signatureEditor.setAttribute('aria-label', 'Signature de ce mail')
  const signatureRemove = document.createElement('button')
  signatureRemove.type = 'button'
  signatureRemove.className = 'mail-link mail-composer__signature-remove'
  signatureRemove.textContent = 'Retirer pour ce mail'
  signatureRow.append(signaturePrefix, signatureEditor, signatureRemove)
  // Retirée : de quoi la remettre, dans la barre du bas.
  const signatureRestore = document.createElement('button')
  signatureRestore.type = 'button'
  signatureRestore.className = 'mail-link'
  signatureRestore.textContent = 'Ajouter la signature'
  signatureRestore.hidden = true
  // Réponse : « + signature », près de l’envoi.
  const signatureToggle = document.createElement('button')
  signatureToggle.type = 'button'
  signatureToggle.className = 'mail-link mail-composer__signature-toggle'
  signatureToggle.textContent = '+ signature'
  signatureToggle.hidden = true

  // Lien : l'adresse se tape dans une petite ligne sous le texte.
  const linkRow = document.createElement('div')
  linkRow.className = 'mail-composer__link'
  linkRow.hidden = true
  const linkInput = textInput('https://…', 'Adresse du lien')
  const linkOk = document.createElement('button')
  linkOk.type = 'button'
  linkOk.className = 'mail-link'
  linkOk.textContent = 'Ajouter le lien'
  linkRow.append(linkInput, linkOk)

  const tools = document.createElement('div')
  tools.className = 'mail-composer__tools'
  tools.setAttribute('role', 'toolbar')
  tools.setAttribute('aria-label', 'Mise en forme')
  const bold = button('mail-icon-button', 'bold', 'Gras', `Gras (${IS_MAC ? '⌘' : 'Ctrl'}+B)`)
  const italic = button(
    'mail-icon-button',
    'italic',
    'Italique',
    `Italique (${IS_MAC ? '⌘' : 'Ctrl'}+I)`
  )
  const link = button('mail-icon-button', 'link', 'Lien')
  const list = button('mail-icon-button', 'list', 'Liste à puces')
  const attach = button('mail-icon-button', 'attachment', 'Joindre un fichier')
  tools.append(bold, italic, link, list)
  const status = document.createElement('span')
  status.className = 'mail-composer__status'
  status.setAttribute('aria-live', 'polite')
  const send = isReply
    ? button('mail-composer__send-round', 'sent', 'Envoyer', 'Envoyer (Entrée)')
    : button('mail-button mail-button--primary mail-composer__send', 'sent', 'Envoyer')
  if (!isReply) {
    send.title = `Envoyer (${SEND_SHORTCUT})`
    const sendText = document.createElement('span')
    sendText.textContent = 'Envoyer'
    send.append(sendText)
  }

  // Réponse : « + » (le menu), le champ, l'envoi rond.
  const plus = button('mail-composer__plus', 'add', 'Plus d’options')
  plus.setAttribute('aria-haspopup', 'menu')
  plus.setAttribute('aria-expanded', 'false')
  const menu = document.createElement('div')
  menu.className = 'mail-composer__menu'
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', 'Options de la réponse')
  menu.hidden = true

  const error = document.createElement('p')
  error.className = 'mail-composer__error'
  error.setAttribute('role', 'alert')
  error.hidden = true

  const fileInput = document.createElement('input')
  fileInput.type = 'file'
  fileInput.multiple = true
  fileInput.hidden = true

  // Nouveau message : la barre sous le texte (mise en forme, pièce jointe,
  // Envoyer), que la ligne d'envoi remplace pendant le délai d'annulation.
  const bar = document.createElement('div')
  bar.className = 'mail-composer__bar'
  const sendingSlot = document.createElement('div')
  sendingSlot.className = 'mail-composer__sending'
  sendingSlot.hidden = true

  if (isReply) {
    const line = document.createElement('div')
    line.className = 'mail-composer__line'
    box.append(editor)
    line.append(plus, box, signatureToggle, send, menu)
    tools.hidden = !formatBarShown
    subjectRow.classList.add('mail-composer__subject')
    root.append(
      attachmentList,
      recipients,
      fields,
      subjectRow,
      tools,
      linkRow,
      line,
      sendingSlot,
      error,
      fileInput
    )
    fields.hidden = true
  } else {
    tools.append(attach)
    bar.append(tools, signatureRestore, status, send)
    box.append(editor, signatureRow, linkRow, bar, sendingSlot)
    root.append(fields, attachmentList, box, error, fileInput)
  }

  // ----- Suggestions d'adresses -----

  function attachSuggestions(input: HTMLInputElement): void {
    const listbox = document.createElement('ul')
    listbox.className = 'mail-suggest'
    listbox.setAttribute('role', 'listbox')
    listbox.hidden = true
    input.parentElement?.append(listbox)
    input.setAttribute('role', 'combobox')
    input.setAttribute('aria-autocomplete', 'list')
    input.setAttribute('aria-expanded', 'false')
    let items: string[] = []
    let active = -1

    const tokenStart = (): number =>
      Math.max(input.value.lastIndexOf(','), input.value.lastIndexOf(';')) + 1

    const hide = (): void => {
      items = []
      active = -1
      listbox.hidden = true
      input.setAttribute('aria-expanded', 'false')
    }

    const render = (): void => {
      listbox.replaceChildren(
        ...items.map((item, index) => {
          const option = document.createElement('li')
          option.className = 'mail-suggest__item'
          option.setAttribute('role', 'option')
          option.setAttribute('aria-selected', String(index === active))
          option.classList.toggle('is-active', index === active)
          option.textContent = item
          option.addEventListener('mousedown', (event) => {
            // Le champ garde le clavier.
            event.preventDefault()
            choose(item)
          })
          return option
        })
      )
      listbox.hidden = items.length === 0
      input.setAttribute('aria-expanded', String(items.length > 0))
    }

    const choose = (item: string): void => {
      const start = tokenStart()
      input.value = `${input.value.slice(0, start)}${start > 0 ? ' ' : ''}${item}, `
      hide()
      input.focus()
      options.onChange()
    }

    input.addEventListener('input', () => {
      const text = fold(input.value.slice(tokenStart()).trim())
      if (text === '') {
        hide()
        return
      }
      const typed = new Set(
        splitRecipientList(input.value).map((part) => parseRecipient(part)?.email.toLowerCase())
      )
      items = options
        .contacts()
        .filter(
          (contact) =>
            fold(contact).includes(text) && !typed.has(parseRecipient(contact)?.email.toLowerCase())
        )
        .slice(0, MAX_SUGGESTIONS)
      active = items.length > 0 ? 0 : -1
      render()
    })
    input.addEventListener('keydown', (event) => {
      if (listbox.hidden) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1
        active = (active + step + items.length) % items.length
        render()
        event.preventDefault()
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        const item = items[active]
        if (item === undefined) return
        choose(item)
        event.preventDefault()
      } else if (event.key === 'Escape') {
        hide()
        event.preventDefault()
        event.stopPropagation()
      }
    })
    input.addEventListener('blur', hide)
  }

  for (const input of [to, cc, bcc]) attachSuggestions(input)

  // ----- Pièces jointes -----

  const totalBytes = (): number =>
    attachments.reduce((sum, { data }) => sum + data.byteLength, 0) +
    forwardParts.reduce((sum, { size }) => sum + size, 0)

  function attachmentChip(name: string, size: number, remove: () => void): HTMLElement {
    const item = document.createElement('li')
    item.className = 'mail-composer__attachment'
    item.append(mailIcon('attachment'))
    const label = document.createElement('span')
    label.className = 'mail-composer__attachment-name'
    label.textContent = name
    label.title = name
    const weight = document.createElement('span')
    weight.className = 'mail-composer__attachment-size'
    weight.textContent = formatBytes(size)
    const drop = button('mail-composer__attachment-remove', 'close', `Retirer ${name}`)
    drop.addEventListener('click', () => {
      remove()
      renderAttachments()
      update()
      options.onChange()
    })
    item.append(label, weight, drop)
    return item
  }

  function renderAttachments(): void {
    attachmentList.replaceChildren(
      ...forwardParts.map((part) =>
        attachmentChip(part.filename || 'Pièce jointe', part.size, () => {
          forwardParts = forwardParts.filter((other) => other !== part)
        })
      ),
      ...attachments.map((file) =>
        attachmentChip(file.name, file.data.byteLength, () => {
          attachments = attachments.filter((other) => other !== file)
        })
      )
    )
    attachmentList.hidden = attachments.length + forwardParts.length === 0
  }

  async function addFiles(files: Iterable<File>): Promise<void> {
    setError(null)
    for (const file of files) {
      if (attachments.length + forwardParts.length >= MAX_MAIL_ATTACHMENTS) break
      if (totalBytes() + file.size > MAX_MAIL_ATTACHMENTS_BYTES) {
        setError(MAIL_SEND_ERROR_MESSAGES.tooLarge)
        continue
      }
      const data = new Uint8Array(await file.arrayBuffer())
      attachments.push({
        id: nextAttachmentId++,
        name: file.name || 'piece-jointe',
        mimeType: validMimeType(file.type),
        data
      })
    }
    renderAttachments()
    update()
    options.onChange()
  }

  attach.addEventListener('click', () => {
    fileInput.click()
  })
  fileInput.addEventListener('change', () => {
    void addFiles([...(fileInput.files ?? [])])
    fileInput.value = ''
  })

  // Un fichier glissé sur la zone : il devient une pièce jointe (et la page
  // ne l'ouvre pas).
  const hasFiles = (event: DragEvent): boolean =>
    event.dataTransfer?.types.includes('Files') ?? false
  options.dropZone.addEventListener('dragover', (event) => {
    if (!hasFiles(event) || !root.isConnected || root.closest('[hidden]') || isSending) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    root.classList.add('is-dropping')
  })
  options.dropZone.addEventListener('dragleave', (event) => {
    if (!options.dropZone.contains(event.relatedTarget as Node | null)) {
      root.classList.remove('is-dropping')
    }
  })
  options.dropZone.addEventListener('drop', (event) => {
    if (!hasFiles(event) || root.closest('[hidden]') || isSending) return
    event.preventDefault()
    root.classList.remove('is-dropping')
    void addFiles([...(event.dataTransfer?.files ?? [])])
  })
  // Une image collée n'importe où dans la zone (une bulle a le clavier, par
  // exemple) devient aussi une pièce jointe ; le champ gère son propre
  // collage, plus bas.
  options.dropZone.addEventListener('paste', (event) => {
    if (event.defaultPrevented || root.closest('[hidden]') || isSending) return
    const files = [...(event.clipboardData?.files ?? [])]
    if (files.length === 0) return
    event.preventDefault()
    void addFiles(files)
  })

  // ----- Texte et mise en forme -----

  // Les boutons de mise en forme ne prennent pas le clavier au texte : la
  // sélection reste en place.
  for (const tool of [bold, italic, link, list]) {
    tool.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
  }
  // Champ où l’on écrit : la signature si elle a la sélection, sinon le texte.
  function activeField(): HTMLElement {
    const node = getSelection()?.anchorNode ?? null
    return node !== null && signatureEditor.contains(node) ? signatureEditor : editor
  }

  bold.addEventListener('click', () => {
    activeField().focus()
    format('bold')
  })
  italic.addEventListener('click', () => {
    activeField().focus()
    format('italic')
  })
  list.addEventListener('click', () => {
    activeField().focus()
    format('insertUnorderedList')
  })

  let savedRange: Range | null = null
  let linkField: HTMLElement = editor
  link.addEventListener('click', () => {
    linkField = activeField()
    const selection = getSelection()
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    savedRange =
      range && linkField.contains(range.commonAncestorContainer) ? range.cloneRange() : null
    linkRow.hidden = false
    linkInput.value = ''
    linkInput.focus()
  })
  const applyLink = (): void => {
    const href = safeHref(
      /^[a-z][a-z0-9+.-]*:/i.test(linkInput.value.trim())
        ? linkInput.value.trim()
        : `https://${linkInput.value.trim()}`
    )
    linkRow.hidden = true
    linkField.focus()
    const selection = getSelection()
    if (savedRange && selection) {
      selection.removeAllRanges()
      selection.addRange(savedRange)
    }
    if (!href || linkInput.value.trim() === '') return
    if (!savedRange || savedRange.collapsed) {
      const text = escapeHtml(href.replace(/^mailto:/, ''))
      format('insertHTML', `<a href="${escapeHtml(href)}">${text}</a>`)
    } else {
      format('createLink', href)
    }
    update()
    options.onChange()
  }
  linkOk.addEventListener('click', applyLink)
  linkInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      applyLink()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      linkRow.hidden = true
      linkField.focus()
    }
  })

  for (const field of [editor, signatureEditor]) {
    // Coller : le texte brut seulement ; une image collée devient une pièce jointe.
    field.addEventListener('paste', (event) => {
      event.preventDefault()
      const files = [...(event.clipboardData?.files ?? [])]
      if (files.length > 0) {
        void addFiles(files)
        return
      }
      format('insertText', event.clipboardData?.getData('text/plain') ?? '')
    })
    // Rien ne se dépose dans le texte lui-même, sinon le HTML du glisser.
    field.addEventListener('drop', (event) => {
      if (!hasFiles(event)) event.preventDefault()
    })
  }

  // Le curseur est-il dans une liste à puces du texte ?
  function isInList(): boolean {
    const node = getSelection()?.anchorNode ?? null
    const element = node instanceof Element ? node : (node?.parentElement ?? null)
    return element !== null && editor.contains(element) && element.closest('li') !== null
  }

  // Entrée : envoyer ou aller à la ligne (enterAction, mail-editor.ts).
  // Ailleurs que dans le texte (destinataires, objet), seul Ctrl+Entrée envoie.
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.defaultPrevented) return
    const inEditor = event.target === editor
    const action = enterAction(event, {
      sendOnEnter: isReply && inEditor,
      inList: inEditor && isInList(),
      isMac: IS_MAC
    })
    if (action !== 'send') return
    event.preventDefault()
    trySend()
  })

  // Nouveau sujet : Entrée dans l'objet passe au message.
  subject.addEventListener('keydown', (event) => {
    if (!isReply || event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey) {
      return
    }
    event.preventDefault()
    editor.focus()
  })

  // ----- Menu « + » (réponse) -----

  function menuItem(
    role: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox',
    icon: MailIcon,
    label: string,
    checked: boolean | null,
    action: () => void
  ): HTMLButtonElement {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'mail-composer__menu-item'
    item.setAttribute('role', role)
    item.tabIndex = -1
    const text = document.createElement('span')
    text.className = 'mail-composer__menu-label'
    text.textContent = label
    item.append(mailIcon(icon), text)
    if (checked !== null) {
      item.setAttribute('aria-checked', String(checked))
      const mark = mailIcon('check')
      mark.classList.add('mail-composer__menu-check')
      item.append(mark)
    }
    item.addEventListener('click', () => {
      closeMenu(false)
      action()
    })
    return item
  }

  function menuItems(): HTMLButtonElement[] {
    return [...menu.querySelectorAll<HTMLButtonElement>('.mail-composer__menu-item')]
  }

  function openMenu(): void {
    const separator = document.createElement('div')
    separator.className = 'mail-composer__menu-separator'
    separator.setAttribute('role', 'separator')
    const modeItems = (['reply', 'replyAll', 'forward', 'newSubject'] as const)
      .filter((item) => item !== 'replyAll' || canReplyAll || mode === 'replyAll')
      .filter((item) => item !== 'newSubject' || canNewSubject || mode === 'newSubject')
      .map((item) =>
        menuItem('menuitemradio', MODE_ICONS[item], MODE_LABELS[item], item === mode, () => {
          if (item !== mode) options.onModeChange(item)
          else editor.focus()
        })
      )
    menu.replaceChildren(
      ...modeItems,
      separator,
      menuItem('menuitem', 'attachment', 'Joindre un fichier', null, () => {
        fileInput.click()
      }),
      menuItem('menuitemcheckbox', 'formatting', 'Mise en forme', formatBarShown, () => {
        formatBarShown = !formatBarShown
        localStorage.setItem(FORMAT_BAR_KEY, String(formatBarShown))
        tools.hidden = !formatBarShown
        if (!formatBarShown) linkRow.hidden = true
        editor.focus()
      })
    )
    menu.hidden = false
    plus.setAttribute('aria-expanded', 'true')
    plus.classList.add('is-active')
    menuItems()[0]?.focus()
  }

  function closeMenu(returnFocus: boolean): void {
    if (menu.hidden) return
    menu.hidden = true
    plus.setAttribute('aria-expanded', 'false')
    plus.classList.remove('is-active')
    if (returnFocus) plus.focus()
  }

  plus.addEventListener('click', () => {
    if (menu.hidden) openMenu()
    else closeMenu(true)
  })
  menu.addEventListener('keydown', (event) => {
    const items = menuItems()
    const index = items.findIndex((item) => item === document.activeElement)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1
      items[(index + step + items.length) % items.length]?.focus()
    } else if (event.key === 'Home' || event.key === 'End') {
      items.at(event.key === 'Home' ? 0 : -1)?.focus()
    } else if (event.key === 'Escape') {
      closeMenu(true)
    } else {
      if (event.key === 'Tab') closeMenu(false)
      return
    }
    event.preventDefault()
    event.stopPropagation()
  })
  // Un clic ailleurs ferme le menu.
  document.addEventListener('pointerdown', (event) => {
    const target = event.target as Node | null
    if (!menu.hidden && !menu.contains(target) && !plus.contains(target)) closeMenu(false)
  })
  // Envoyer d'un clic laisse le clavier au champ, prêt pour la suite.
  if (isReply) {
    send.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
  }

  // Réponse : « À Jean Dupont », ou les champs dépliés (Transférer, adresse
  // à corriger, ou un clic sur la ligne).
  function renderRecipients(): void {
    if (!isReply) return
    const summary = recipientsSummary(to.value, cc.value, mode === 'replyAll')
    // Personne à qui répondre : les champs, pour en ajouter.
    const open = fieldsOpen || summary === ''
    recipientsLabel.textContent = summary
    recipients.hidden = open
    fields.hidden = !open
  }

  // ----- État -----

  const recipientsText = (): string => [to.value, cc.value, bcc.value].join(',')

  function canSend(): boolean {
    const hasRecipients = splitRecipientList(recipientsText()).length > 0
    const hasContent =
      !editorContent(editor).isEmpty || attachments.length > 0 || (isReply && mode === 'forward')
    // Un nouveau sujet a besoin de son objet.
    const hasSubject = !isReply || mode !== 'newSubject' || subject.value.trim() !== ''
    return hasRecipients && hasContent && hasSubject
  }

  function update(): void {
    editor.classList.toggle('is-empty', editorContent(editor).isEmpty)
    send.disabled = !canSend()
  }

  // Nouveau message envoyé (PLU-71) : pendant le délai d'annulation, il
  // reste affiché, grisé et figé, et la ligne d'envoi (« Envoi dans 5 s ·
  // Annuler ») prend la place des boutons ; null : il redevient modifiable.
  function setSending(line: HTMLElement | null): void {
    isSending = line !== null
    root.classList.toggle('is-sending', isSending)
    for (const part of [fields, attachmentList, editor, signatureRow, linkRow, recipients]) {
      part.inert = isSending
    }
    bar.hidden = isSending
    sendingSlot.hidden = !isSending
    sendingSlot.replaceChildren(...(line ? [line] : []))
  }

  function setError(text: string | null): void {
    error.hidden = text === null
    error.textContent = text ?? ''
  }

  function trySend(): void {
    if (isSending) return
    if (isReply && mode === 'newSubject' && subject.value.trim() === '') {
      subject.focus()
      return
    }
    if (!canSend()) return
    for (const input of [to, cc, bcc]) {
      if (parseRecipients(input.value) === null) {
        setError(MAIL_SEND_ERROR_MESSAGES.invalidRecipients)
        if (input !== to) {
          ccRow.hidden = false
          bccRow.hidden = false
        }
        fieldsOpen = true
        renderRecipients()
        input.focus()
        return
      }
    }
    setError(null)
    options.onSend()
  }

  send.addEventListener('click', trySend)
  root.addEventListener('input', (event) => {
    if (event.target === linkInput) return
    update()
    options.onChange()
  })
  accountSelect.addEventListener('change', () => {
    syncSignature()
    options.onChange()
  })

  // ----- Signature -----

  const accountSignature = (id: MailAccountId | null): MailSignature | null =>
    options.accounts().find((account) => account.id === id)?.signature ?? null

  // Nouveau message : la signature du compte d’envoi quand il change, ou
  // quand elle a changé dans les paramètres sans avoir été modifiée ici.
  function syncSignature(): void {
    if (isReply) return
    const id = accountSelect.value || null
    const html = accountSignature(id)?.html ?? ''
    if (id === signatureAccount && (signatureEdited || html === signatureSource)) return
    signatureAccount = id
    signatureSource = html
    signatureEdited = false
    setEditorHtml(signatureEditor, html)
    renderSignature()
  }

  // Réponse : « + signature » si le compte en a une et l’ajoute à ce genre
  // de mail (un nouveau sujet est un nouveau mail : toujours).
  const replyHasSignature = (): boolean =>
    replySignature !== null &&
    replySignature.html !== '' &&
    (mode === 'newSubject' || replySignature.withReplies)

  function renderSignature(): void {
    if (isReply) {
      signatureToggle.hidden = !replyHasSignature()
      signatureToggle.classList.toggle('is-off', signatureOff)
      signatureToggle.setAttribute('aria-pressed', String(!signatureOff))
      signatureToggle.title = signatureOff
        ? 'Sans signature pour ce mail : cliquer pour l’ajouter'
        : 'La signature du compte sera ajoutée à l’envoi : cliquer pour la retirer de ce mail'
      return
    }
    const hasSignature = signatureSource !== ''
    signatureRow.hidden = !hasSignature || signatureOff
    signatureRestore.hidden = !hasSignature || !signatureOff
    box.classList.toggle('has-signature', !signatureRow.hidden)
  }

  // Signature à envoyer, en HTML ; null : aucune.
  function signatureValue(): string | null {
    if (signatureOff) return null
    if (isReply) return replyHasSignature() ? (replySignature?.html ?? null) : null
    if (signatureSource === '') return null
    const content = editorContent(signatureEditor)
    return content.isEmpty ? null : content.html
  }

  signatureEditor.addEventListener('input', () => {
    signatureEdited = true
  })
  signatureRemove.addEventListener('click', () => {
    signatureOff = true
    renderSignature()
    editor.focus()
    options.onChange()
  })
  signatureRestore.addEventListener('click', () => {
    signatureOff = false
    renderSignature()
    signatureEditor.focus()
    options.onChange()
  })
  // Réponse : le clavier reste dans le champ.
  signatureToggle.addEventListener('mousedown', (event) => {
    event.preventDefault()
  })
  signatureToggle.addEventListener('click', () => {
    signatureOff = !signatureOff
    renderSignature()
    options.onChange()
  })

  function isBlank(): boolean {
    return (
      editorContent(editor).isEmpty &&
      attachments.length === 0 &&
      (isReply || (to.value.trim() === '' && subject.value.trim() === ''))
    )
  }

  function refreshAccounts(): void {
    const current = accountSelect.value
    accountSelect.replaceChildren(
      ...options.accounts().map((account) => {
        const option = document.createElement('option')
        option.value = account.id
        option.textContent = `${account.name} · ${account.email}`
        return option
      })
    )
    if (options.accounts().some(({ id }) => id === current)) accountSelect.value = current
    syncSignature()
  }

  function setRecipients(toValue: string, ccValue: string, bccValue = ''): void {
    to.value = toValue
    cc.value = ccValue
    bcc.value = bccValue
    const hasCopies = ccValue.trim() !== '' || bccValue.trim() !== ''
    ccRow.hidden = !hasCopies
    bccRow.hidden = !hasCopies
    showCopies.hidden = hasCopies
    renderRecipients()
    update()
  }

  // Réponse : le choix affiché (Répondre, Répondre à tous, Transférer).
  function applyMode(next: ReplyMode): void {
    mode = next
    editor.dataset['placeholder'] = PLACEHOLDERS[next]
    fieldsOpen = next === 'forward'
    if (isReply) subjectRow.hidden = next !== 'newSubject'
    renderRecipients()
    renderSignature()
  }

  function clear(): void {
    to.value = ''
    cc.value = ''
    bcc.value = ''
    subject.value = ''
    editor.replaceChildren()
    attachments = []
    forwardParts = []
    ccRow.hidden = true
    bccRow.hidden = true
    showCopies.hidden = false
    linkRow.hidden = true
    status.textContent = ''
    signatureEditor.replaceChildren()
    signatureAccount = null
    signatureSource = ''
    signatureEdited = false
    signatureOff = false
    renderSignature()
    setError(null)
    renderAttachments()
    closeMenu(false)
    fieldsOpen = false
    renderRecipients()
    update()
  }

  update()

  return {
    root,
    focus: (target = 'body') => {
      if (target === 'subject') {
        subjectRow.hidden = false
        subject.focus()
        return
      }
      if (target === 'to' || (to.value.trim() === '' && !isReply)) {
        fieldsOpen = true
        renderRecipients()
        to.focus()
        return
      }
      editor.focus()
      // Le curseur va à la fin du texte.
      const selection = getSelection()
      selection?.selectAllChildren(editor)
      selection?.collapseToEnd()
    },
    values: () => ({
      accountId: isReply ? null : accountSelect.value || null,
      to: to.value,
      cc: cc.value,
      bcc: bcc.value,
      subject: subject.value,
      content: editorContent(editor),
      attachments: attachments.map(({ name, mimeType, data }) => ({ name, mimeType, data })),
      forwardParts: forwardParts.map(({ partId }) => partId),
      signature: signatureValue()
    }),
    setRecipients,
    setSubject: (value) => {
      subject.value = value
    },
    setBody: (text) => {
      setEditorText(editor, text)
      update()
    },
    setAccount: (id) => {
      refreshAccounts()
      accountSelect.value = id
      syncSignature()
    },
    setSignature: (signature) => {
      replySignature = signature
      renderSignature()
    },
    setMode: (next, replyAllUseful, newSubjectAllowed = false) => {
      canReplyAll = replyAllUseful
      canNewSubject = newSubjectAllowed
      applyMode(next)
      if (next !== 'forward') {
        forwardParts = []
        renderAttachments()
      }
      update()
    },
    mode: () => mode,
    setForwardParts: (parts) => {
      forwardParts = [...parts]
      renderAttachments()
      update()
    },
    snapshot: () => ({
      accountId: accountSelect.value || null,
      to: to.value,
      cc: cc.value,
      bcc: bcc.value,
      subject: subject.value,
      body: [...editor.childNodes].map((node) => node.cloneNode(true)),
      attachments: [...attachments],
      forwardParts: [...forwardParts],
      mode,
      signature: [...signatureEditor.childNodes].map((node) => node.cloneNode(true)),
      signatureAccount,
      signatureSource,
      signatureEdited,
      signatureOff
    }),
    restore: (saved) => {
      if (saved.accountId !== null) accountSelect.value = saved.accountId
      to.value = saved.to
      cc.value = saved.cc
      bcc.value = saved.bcc
      subject.value = saved.subject
      editor.replaceChildren(...saved.body)
      attachments = [...saved.attachments]
      forwardParts = [...saved.forwardParts]
      // La signature revient telle qu’elle était, retirée ou non (PLU-78).
      signatureEditor.replaceChildren(...saved.signature)
      signatureAccount = saved.signatureAccount
      signatureSource = saved.signatureSource
      signatureEdited = saved.signatureEdited
      signatureOff = saved.signatureOff
      renderSignature()
      const hasCopies = saved.cc.trim() !== '' || saved.bcc.trim() !== ''
      ccRow.hidden = !hasCopies
      bccRow.hidden = !hasCopies
      showCopies.hidden = hasCopies
      // Le message revient tel qu'il était (Répondre à tous, Transférer…).
      if (isReply) applyMode(saved.mode)
      renderAttachments()
      update()
    },
    clear,
    setSending,
    setError,
    setStatus: (text) => {
      status.textContent = text
    },
    isBlank,
    refreshAccounts
  }
}
