// Paramètres > Mail : la signature d'un compte (PLU-78), dépliée sous sa
// ligne par le bouton « Signature ». Un petit éditeur avec la même mise en
// forme simple que le compositeur de Plume Mail (gras, italique, lien), vide
// par défaut ; « Ajouter aussi aux réponses et transferts » (activé par
// défaut) ; pour un compte Gmail, « Reprendre la signature de Gmail ».
// Elle part au main (commande mail.setSignature) quand on quitte l'éditeur ;
// le main la nettoie et l'enregistre avec le compte (mail-accounts.json).

import { MAX_MAIL_SIGNATURE_LENGTH, type MailAccount } from '../shared/mail'
import { escapeHtml, safeHref } from '../shared/mail-text'
import { commandTitle } from './commands'
import { editorContent, setEditorHtml } from './mail-editor'

// Met en forme le texte sélectionné (voir format, mail-composer.ts).
function format(command: string, value?: string): void {
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  document.execCommand(command, false, value)
}

function smallButton(label: string, title: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'button button--small'
  button.textContent = label
  button.title = title
  return button
}

export function signaturePanel(account: MailAccount): HTMLElement {
  const { commands } = window.plume
  const panel = document.createElement('div')
  panel.className = 'mail-signature'

  const tools = document.createElement('div')
  tools.className = 'mail-signature__tools'
  tools.setAttribute('role', 'toolbar')
  tools.setAttribute('aria-label', 'Mise en forme de la signature')
  const bold = smallButton('G', 'Gras')
  bold.classList.add('mail-signature__bold')
  bold.setAttribute('aria-label', 'Gras')
  const italic = smallButton('I', 'Italique')
  italic.classList.add('mail-signature__italic')
  italic.setAttribute('aria-label', 'Italique')
  const link = smallButton('Lien', 'Lien')
  tools.append(bold, italic, link)

  const editor = document.createElement('div')
  editor.className = 'mail-signature__editor'
  editor.contentEditable = 'true'
  editor.spellcheck = true
  editor.setAttribute('role', 'textbox')
  editor.setAttribute('aria-multiline', 'true')
  editor.setAttribute('aria-label', `Signature de ${account.email}`)
  editor.dataset['placeholder'] = 'Votre signature (vide : aucune)'
  setEditorHtml(editor, account.signature.html)

  // Lien : l'adresse se tape dans une petite ligne sous l'éditeur.
  const linkRow = document.createElement('div')
  linkRow.className = 'mail-signature__link'
  linkRow.hidden = true
  const linkInput = document.createElement('input')
  linkInput.className = 'passwords__search mail-signature__link-input'
  linkInput.type = 'text'
  linkInput.placeholder = 'https://…'
  linkInput.setAttribute('aria-label', 'Adresse du lien')
  linkInput.spellcheck = false
  const linkOk = smallButton('Ajouter le lien', 'Ajouter le lien')
  linkRow.append(linkInput, linkOk)

  const error = document.createElement('span')
  error.className = 'setting__hint mail-signature__error'
  error.setAttribute('role', 'alert')
  error.hidden = true

  const footer = document.createElement('div')
  footer.className = 'mail-signature__footer'
  const repliesLabel = document.createElement('span')
  repliesLabel.className = 'setting__hint'
  repliesLabel.id = `mail-signature-replies-${account.id}`
  repliesLabel.textContent = 'Ajouter aussi aux réponses et transferts'
  const replies = document.createElement('button')
  replies.type = 'button'
  replies.className = 'switch'
  replies.setAttribute('role', 'switch')
  replies.setAttribute('aria-checked', String(account.signature.withReplies))
  replies.setAttribute('aria-labelledby', repliesLabel.id)
  footer.append(replies, repliesLabel)
  // Gmail seulement : Microsoft Graph ne donne pas la signature d'Outlook.
  if (account.service === 'gmail') {
    const fromGmail = smallButton(
      'Reprendre la signature de Gmail',
      commandTitle('mail.importGmailSignature')
    )
    fromGmail.classList.add('mail-signature__gmail')
    fromGmail.addEventListener('click', () => {
      commands.run('mail.importGmailSignature', account.id)
    })
    footer.append(fromGmail)
  }
  panel.append(tools, editor, linkRow, error, footer)

  // Enregistre la signature (le main la nettoie) ; trop longue, elle ne part pas.
  const save = (): void => {
    const { html } = editorContent(editor)
    const isTooLong = html.length > MAX_MAIL_SIGNATURE_LENGTH
    error.hidden = !isTooLong
    error.textContent = isTooLong ? 'Signature trop longue : elle n’est pas enregistrée.' : ''
    if (isTooLong) return
    commands.run('mail.setSignature', {
      id: account.id,
      html,
      withReplies: replies.getAttribute('aria-checked') === 'true'
    })
  }

  // Les boutons de mise en forme laissent la sélection en place.
  for (const tool of [bold, italic, link, linkOk]) {
    tool.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
  }
  bold.addEventListener('click', () => {
    editor.focus()
    format('bold')
  })
  italic.addEventListener('click', () => {
    editor.focus()
    format('italic')
  })

  let savedRange: Range | null = null
  link.addEventListener('click', () => {
    const selection = getSelection()
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    savedRange = range && editor.contains(range.commonAncestorContainer) ? range.cloneRange() : null
    linkRow.hidden = false
    linkInput.value = ''
    linkInput.focus()
  })
  const applyLink = (): void => {
    const typed = linkInput.value.trim()
    const href = safeHref(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`)
    linkRow.hidden = true
    editor.focus()
    const selection = getSelection()
    if (savedRange && selection) {
      selection.removeAllRanges()
      selection.addRange(savedRange)
    }
    if (!href || typed === '') return
    if (!savedRange || savedRange.collapsed) {
      const text = escapeHtml(href.replace(/^mailto:/, ''))
      format('insertHTML', `<a href="${escapeHtml(href)}">${text}</a>`)
    } else {
      format('createLink', href)
    }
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
      editor.focus()
    }
  })

  // Coller : le texte brut seulement (rien d'autre n'arrive tel quel).
  editor.addEventListener('paste', (event) => {
    event.preventDefault()
    format('insertText', event.clipboardData?.getData('text/plain') ?? '')
  })
  editor.addEventListener('drop', (event) => {
    event.preventDefault()
  })
  editor.addEventListener('focusout', save)
  replies.addEventListener('click', () => {
    replies.setAttribute('aria-checked', String(replies.getAttribute('aria-checked') !== 'true'))
    save()
  })
  return panel
}
