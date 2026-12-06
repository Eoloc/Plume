// Plume Mail : le nouveau message, à la place de la conversation (bouton
// discret en haut de la liste, touche C, « Plume Mail : nouveau message »
// dans la palette, lien mailto:).
//
// Brouillon : quelques secondes après la dernière frappe, le message est
// enregistré chez Gmail (drafts.create, puis drafts.update) : rien n'est
// perdu si l'onglet se ferme, et le brouillon se retrouve dans Gmail. Envoyé,
// il est supprimé par le main ; « Supprimer le brouillon » l'efface tout de suite.

import type { MailAccount, MailAccountId, MailComposePrefill, MailOutgoing } from '../shared/mail'
import { createComposer, type ComposerSnapshot } from './mail-composer'
import { mailIcon } from './mail-icons'
import { newSendId, sendErrorText, sendWithUndo } from './mail-send'
import { showToast } from './mail-toast'

// Attente après la dernière frappe avant d'enregistrer le brouillon.
const DRAFT_DELAY_MS = 3000

export interface NewMessageHost {
  accounts: () => readonly MailAccount[]
  // Compte proposé : celui choisi dans la colonne de gauche, sinon le premier.
  defaultAccount: () => MailAccountId | null
  contacts: () => readonly string[]
  // Le nouveau message prend la place de la conversation (qui se ferme).
  onOpen: () => void
  onClose: () => void
  onSent: () => void
}

export interface NewMessageView {
  open: (prefill: MailComposePrefill | null) => void
  close: () => void
  isOpen: () => boolean
  refreshAccounts: () => void
}

const { plumeMail } = window

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Élément de Plume Mail introuvable : ${selector}`)
  return found
}

export function setupNewMessage(host: NewMessageHost): NewMessageView {
  const app = element('[data-app]')
  const pane = element('[data-compose]')
  const body = element('[data-compose-body]')
  const closeButton = element('[data-compose-close]')
  const discardButton = element('[data-compose-discard]')
  closeButton.replaceChildren(mailIcon('close'))
  discardButton.replaceChildren(mailIcon('trash'))

  // Brouillon chez Gmail : son identifiant et son compte.
  let draft: { id: string; accountId: MailAccountId } | null = null
  let isDirty = false
  let saveTimer: number | undefined
  let saving: Promise<void> = Promise.resolve()

  const composer = createComposer({
    kind: 'new',
    accounts: host.accounts,
    contacts: host.contacts,
    dropZone: pane,
    onSend: () => {
      void send()
    },
    onChange: () => {
      isDirty = true
      composer.setStatus('')
      window.clearTimeout(saveTimer)
      saveTimer = window.setTimeout(() => void saveDraft(), DRAFT_DELAY_MS)
    },
    onModeChange: () => undefined
  })
  body.append(composer.root)

  // Lu par une fonction : la valeur change pendant un enregistrement.
  const hasPendingChanges = (): boolean => isDirty

  function outgoing(): MailOutgoing | null {
    const values = composer.values()
    if (values.accountId === null) return null
    return {
      sendId: newSendId(),
      accountId: values.accountId,
      to: values.to,
      cc: values.cc,
      bcc: values.bcc,
      subject: values.subject,
      text: values.content.text,
      html: values.content.html,
      attachments: values.attachments,
      context: null,
      draftId: draft?.accountId === values.accountId ? draft.id : null
    }
  }

  // Enregistre le brouillon, un seul enregistrement à la fois (sinon deux
  // brouillons pourraient naître de deux frappes rapprochées).
  function saveDraft(): Promise<void> {
    window.clearTimeout(saveTimer)
    saving = saving.then(async () => {
      if (!isDirty || composer.isBlank()) return
      const message = outgoing()
      if (!message) return
      isDirty = false
      // Compte d'envoi changé : le brouillon de l'ancien compte s'efface.
      if (draft && draft.accountId !== message.accountId) {
        plumeMail.deleteDraft({ accountId: draft.accountId, draftId: draft.id })
        draft = null
      }
      composer.setStatus('Enregistrement…')
      const result = await plumeMail.saveDraft(message)
      if (result.ok) {
        draft = { id: result.value, accountId: message.accountId }
        // Une frappe pendant l'enregistrement : un autre suivra.
        composer.setStatus(hasPendingChanges() ? '' : 'Brouillon enregistré')
      } else {
        isDirty = true
        composer.setStatus('Brouillon non enregistré')
      }
    })
    return saving
  }

  function show(): void {
    host.onOpen()
    app.classList.add('is-reading', 'is-composing')
    pane.hidden = false
  }

  function hide(): void {
    window.clearTimeout(saveTimer)
    pane.hidden = true
    app.classList.remove('is-composing')
    host.onClose()
  }

  function open(prefill: MailComposePrefill | null): void {
    // Un message déjà en cours : on le garde (son brouillon est enregistré).
    if (!pane.hidden && !composer.isBlank() && prefill === null) {
      composer.focus()
      return
    }
    if (!pane.hidden && !composer.isBlank()) void saveDraft()
    composer.clear()
    draft = null
    isDirty = false
    composer.refreshAccounts()
    const account = host.defaultAccount()
    if (account) composer.setAccount(account)
    if (prefill) {
      composer.setRecipients(prefill.to, prefill.cc, prefill.bcc)
      composer.setSubject(prefill.subject)
      composer.setBody(prefill.body)
    }
    show()
    composer.focus(prefill?.to ? 'body' : 'to')
  }

  // Fermer garde le brouillon chez Gmail (enregistré tout de suite).
  function close(): void {
    if (pane.hidden) return
    const hasDraft = !composer.isBlank()
    void saveDraft()
    hide()
    if (hasDraft) showToast({ text: 'Brouillon enregistré dans Gmail' })
  }

  async function send(): Promise<void> {
    window.clearTimeout(saveTimer)
    await saving
    const message = outgoing()
    if (!message) return
    const snapshot: ComposerSnapshot = composer.snapshot()
    const sentDraft = draft
    hide()
    composer.clear()
    draft = null
    isDirty = false
    const result = await sendWithUndo(message)
    if (result.status === 'sent') {
      host.onSent()
      return
    }
    // Annulé ou refusé : le message revient tel quel, avec son brouillon.
    if (!pane.hidden && !composer.isBlank()) return
    draft = sentDraft
    composer.restore(snapshot)
    show()
    if (result.status === 'failed') composer.setError(sendErrorText(result))
    composer.focus()
  }

  closeButton.addEventListener('click', close)
  discardButton.addEventListener('click', () => {
    window.clearTimeout(saveTimer)
    void saving.then(() => {
      if (draft) plumeMail.deleteDraft({ accountId: draft.accountId, draftId: draft.id })
      draft = null
    })
    isDirty = false
    composer.clear()
    hide()
    showToast({ text: 'Brouillon supprimé' })
  })
  pane.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      close()
    }
  })
  // L'onglet se ferme ou se cache : le brouillon part tout de suite.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && isDirty) void saveDraft()
  })

  return {
    open,
    close,
    isOpen: () => !pane.hidden,
    refreshAccounts: () => {
      composer.refreshAccounts()
    }
  }
}
