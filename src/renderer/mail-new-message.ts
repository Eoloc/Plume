// Plume Mail : le nouveau message, à la place de la conversation (bouton
// discret en haut de la liste, touche C, « Plume Mail : nouveau message »
// dans la palette, lien mailto:).
//
// Brouillon : quelques secondes après la dernière frappe, le message est
// enregistré chez Gmail (drafts.create, puis drafts.update) : rien n'est
// perdu si l'onglet se ferme, et le brouillon se retrouve dans Gmail. Envoyé,
// il est supprimé par le main ; « Supprimer le brouillon » l'efface tout de suite.
//
// Envoi (PLU-71) : pendant le délai d'annulation, le message reste affiché,
// grisé et figé, avec « Envoi dans 5 s · Annuler » à la place des boutons.
// « Annuler » le rend modifiable tel quel ; parti, le panneau se ferme et la
// liste s'actualise (la bulle apparaît dans la conversation ouverte). Fermer
// le panneau entre-temps n'arrête pas l'envoi : « Nouveau message » le rouvre
// tel quel, tant qu'il n'est pas parti.
//
// Fermer le panneau ou supprimer le brouillon le dit à côté du bouton
// « Nouveau message » (PLU-72, mail-note.ts), quelques secondes :
// « Brouillon enregistré · Rouvrir » (rouvre ce brouillon) ou « Brouillon
// supprimé » (Gmail l'efface pour de bon : rien à annuler).

import type {
  MailAccount,
  MailAccountId,
  MailComposePrefill,
  MailOutgoing,
  MailSendResult
} from '../shared/mail'
import { createComposer, type ComposerSnapshot } from './mail-composer'
import { mailIcon } from './mail-icons'
import { newSendId, sendErrorText, sendWithUndo } from './mail-send'
import { createNote, type Note } from './mail-note'
import type { SendStatus } from './mail-send-status'

// Attente après la dernière frappe avant d'enregistrer le brouillon.
const DRAFT_DELAY_MS = 3000
// « Brouillon enregistré · Rouvrir », à côté du bouton « Nouveau message ».
const DRAFT_NOTE_MS = 5000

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
  const noteBox = element('[data-compose-note]')
  closeButton.replaceChildren(mailIcon('close'))
  discardButton.replaceChildren(mailIcon('trash'))

  // Brouillon chez Gmail : son identifiant et son compte.
  let draft: { id: string; accountId: MailAccountId } | null = null
  let isDirty = false
  let saveTimer: number | undefined
  let saving: Promise<void> = Promise.resolve()
  // Envoi en cours (délai d'annulation, puis Gmail) : le panneau montre le
  // message figé. detached : un autre message a pris sa place (mailto:
  // pendant l'envoi) ; l'envoi continue sans panneau.
  let sending: {
    status: SendStatus<MailSendResult>
    snapshot: ComposerSnapshot
    detached: boolean
  } | null = null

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

  // Ligne affichée à côté du bouton « Nouveau message ».
  let note: Note | null = null

  function showNote(text: string, action?: { label: string; run: () => void }): void {
    note?.close()
    note = createNote({ text, action, durationMs: DRAFT_NOTE_MS })
    noteBox.replaceChildren(note.element)
  }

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
      draftId: draft?.accountId === values.accountId ? draft.id : null,
      // Le brouillon garde la signature, comme l’envoi (PLU-78).
      signature: values.signature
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

  // Figé pendant l'envoi : le message, et « Supprimer le brouillon ».
  function setSending(line: HTMLElement | null): void {
    composer.setSending(line)
    discardButton.toggleAttribute('disabled', line !== null)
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
    note?.close()
    if (sending && !sending.detached) {
      // Le message en cours d'envoi revient, toujours annulable.
      if (prefill === null) {
        if (pane.hidden) show()
        sending.status.focus()
        return
      }
      // Un autre message à écrire : celui-ci part sans son panneau.
      sending.detached = true
      setSending(null)
      composer.clear()
      draft = null
    }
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
    // En cours d'envoi : le panneau se cache, l'envoi continue.
    if (sending && !sending.detached) {
      hide()
      return
    }
    const hasDraft = !composer.isBlank()
    void saveDraft()
    hide()
    if (hasDraft) {
      showNote('Brouillon enregistré', {
        label: 'Rouvrir',
        run: () => {
          reopen()
        }
      })
    }
  }

  // « Rouvrir » : le brouillon qu'on vient de fermer revient tel quel (il
  // n'a pas quitté le panneau caché, ni son identifiant chez Gmail).
  function reopen(): void {
    if (!pane.hidden || composer.isBlank()) return
    show()
    composer.focus()
  }

  async function send(): Promise<void> {
    window.clearTimeout(saveTimer)
    await saving
    const message = outgoing()
    if (!message || sending) return
    isDirty = false
    const status = sendWithUndo(message)
    const current = { status, snapshot: composer.snapshot(), detached: false }
    const sentDraft = draft
    sending = current
    setSending(status.line)
    status.focus()
    const result = await status.result
    if (sending === current) sending = null
    if (result.status === 'sent') host.onSent()
    if (current.detached) {
      // Un autre message a pris le panneau. Refusé, celui-ci y revient
      // seulement si le panneau est libre (sinon, son brouillon reste dans
      // Gmail).
      if (result.status !== 'failed' || sending || !composer.isBlank()) return
      draft = sentDraft
      composer.restore(current.snapshot)
      composer.setError(sendErrorText(result))
      show()
      composer.focus()
      return
    }
    if (result.status === 'sent') {
      // « Trop tard : le message est parti » reste lisible un instant.
      if (status.isLate()) await status.finished
      setSending(null)
      composer.clear()
      draft = null
      if (!pane.hidden) hide()
      return
    }
    // Annulé ou refusé : le message redevient modifiable tel quel, avec son
    // brouillon.
    setSending(null)
    if (result.status === 'failed') composer.setError(sendErrorText(result))
    if (pane.hidden) show()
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
    showNote('Brouillon supprimé')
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
