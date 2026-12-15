// Section « Mail » de la page des paramètres (settings.ts), ouverte par
// « Paramètres de Plume Mail » : les comptes Gmail, Outlook et IMAP connectés,
// chacun avec son nom court (« Perso », « Pro »), sa couleur, « Reconnecter »
// si Google ou Microsoft a refusé son jeton, et « Retirer » ; puis l'ID client
// et le code secret du client OAuth de Google, et l'ID d'application de
// Microsoft (PLU-49). Ils partent au main (commandes mail.setClient et
// mail.setOutlookClient), qui les enregistre chiffrés : la page ne les reçoit
// jamais en retour, elle sait seulement qu'ils sont renseignés. Une fenêtre
// privée n'affiche pas la section.
//
// « Signature » déplie, sous la ligne d'un compte, sa signature (PLU-78,
// settings-mail-signature.ts).

import type { CommandId } from '../shared/commands'
import {
  isMailAccountId,
  isMailClientValue,
  MAIL_SERVICE_NAMES,
  MAX_MAIL_ACCOUNT_NAME_LENGTH,
  type MailAccount,
  type MailAccountsState
} from '../shared/mail'
import { isSpaceColorId, SPACE_COLORS, type SpaceColorId } from '../shared/space-colors'
import { commandTitle } from './commands'
import { signaturePanel } from './settings-mail-signature'

export interface MailSettings {
  // La page s'ouvre ; showSection : sur la section « Mail ».
  open: (showSection: boolean) => void
}

const COLOR_NAMES: Readonly<Record<SpaceColorId, string>> = {
  gray: 'Gris',
  blue: 'Bleu',
  green: 'Vert',
  violet: 'Violet',
  rose: 'Rose',
  amber: 'Ambre'
}

function button(label: string, action: string, id: string, command: CommandId): HTMLElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'button button--small'
  element.textContent = label
  element.title = commandTitle(command)
  element.dataset['mailAction'] = action
  element.dataset['mailAccount'] = id
  return element
}

// Ligne d'un compte : sa couleur (un choix parmi celles des espaces), son nom
// court, modifiable sur place, son adresse et ses boutons ; dessous, sa
// signature si on l'a dépliée (hasSignatureOpen).
function accountRow(account: MailAccount, hasSignatureOpen: boolean): HTMLElement {
  const row = document.createElement('div')
  row.className = 'mail-account'
  row.setAttribute('role', 'listitem')
  row.dataset['mailAccountRow'] = account.id
  row.style.setProperty('--mail-account-color', SPACE_COLORS[account.color].swatch)

  const colors = document.createElement('div')
  colors.className = 'mail-account__colors'
  colors.setAttribute('role', 'radiogroup')
  colors.setAttribute('aria-label', `Couleur de ${account.email}`)
  for (const [color, { swatch }] of Object.entries(SPACE_COLORS)) {
    if (!isSpaceColorId(color)) continue
    const option = document.createElement('button')
    option.type = 'button'
    option.className = 'mail-account__color'
    option.setAttribute('role', 'radio')
    option.setAttribute('aria-checked', String(color === account.color))
    option.title = COLOR_NAMES[color]
    option.style.setProperty('--swatch', swatch)
    option.dataset['mailAction'] = 'color'
    option.dataset['mailAccount'] = account.id
    option.dataset['value'] = color
    colors.append(option)
  }

  const text = document.createElement('div')
  text.className = 'mail-account__text'
  const name = document.createElement('input')
  name.className = 'mail-account__name'
  name.type = 'text'
  name.value = account.name
  name.maxLength = MAX_MAIL_ACCOUNT_NAME_LENGTH
  name.spellcheck = false
  name.setAttribute('aria-label', `Nom court de ${account.email}`)
  name.title = 'Nom court affiché par Plume Mail'
  name.dataset['mailAccount'] = account.id
  // L'adresse vient de Google ou de Microsoft : jamais interprétée comme du HTML.
  const email = document.createElement('span')
  email.className = 'setting__hint'
  const service = MAIL_SERVICE_NAMES[account.service]
  email.textContent = account.needsReconnect
    ? `${account.email} · ${service} · connexion refusée`
    : `${account.email} · ${service}`
  text.append(name, email)

  const actions = document.createElement('div')
  actions.className = 'setting__actions'
  const signature = button('Signature', 'signature', account.id, 'mail.signature')
  signature.setAttribute('aria-expanded', String(hasSignatureOpen))
  actions.append(signature)
  if (account.needsReconnect) {
    actions.append(button('Reconnecter', 'reconnect', account.id, 'mail.reconnect'))
  }
  actions.append(button('Retirer', 'remove', account.id, 'mail.removeAccount'))
  row.append(colors, text, actions)
  if (hasSignatureOpen) row.append(signaturePanel(account))
  return row
}

export function setupMailSettings(panel: HTMLElement): MailSettings {
  const { commands, frame, mailAccounts } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-mail-section]')
  const summary = panel.querySelector<HTMLElement>('[data-mail-summary]')
  const list = panel.querySelector<HTMLElement>('[data-mail-accounts]')
  const clientStatus = panel.querySelector<HTMLElement>('[data-mail-client-status]')
  const clientId = panel.querySelector<HTMLInputElement>('[data-mail-client-id]')
  const clientSecret = panel.querySelector<HTMLInputElement>('[data-mail-client-secret]')
  const save = panel.querySelector<HTMLButtonElement>('[data-mail-client-save]')
  const outlookStatus = panel.querySelector<HTMLElement>('[data-mail-outlook-status]')
  const outlookId = panel.querySelector<HTMLInputElement>('[data-mail-outlook-id]')
  const outlookSave = panel.querySelector<HTMLButtonElement>('[data-mail-outlook-save]')
  if (
    !section ||
    !summary ||
    !list ||
    !clientStatus ||
    !clientId ||
    !clientSecret ||
    !save ||
    !outlookStatus ||
    !outlookId ||
    !outlookSave
  ) {
    throw new Error('Éléments de la section « Mail » introuvables')
  }
  save.title = commandTitle('mail.setClient')
  outlookSave.title = commandTitle('mail.setOutlookClient')

  let state: MailAccountsState = {
    hasClient: false,
    hasOutlookClient: false,
    encryption: true,
    accounts: []
  }
  // Comptes dont la signature est dépliée.
  const openSignatures = new Set<string>()

  const render = (): void => {
    const count = state.accounts.length
    summary.textContent =
      count === 0
        ? 'Pas encore de compte : ajoutes-en un pour réunir tes boîtes dans Plume Mail.'
        : `${String(count)} compte${count > 1 ? 's' : ''} connecté${count > 1 ? 's' : ''} : leurs boîtes de réception sont réunies dans Plume Mail.`
    // Un nom ou une signature en cours de modification n'est pas remplacé
    // sous les doigts.
    const editing = document.activeElement
    const isEditing =
      editing instanceof HTMLElement &&
      list.contains(editing) &&
      (editing instanceof HTMLInputElement || editing.isContentEditable)
    if (!isEditing) {
      list.replaceChildren(
        ...state.accounts.map((account) => accountRow(account, openSignatures.has(account.id)))
      )
    }
    clientStatus.textContent = !state.encryption
      ? 'Le chiffrement du système est indisponible : rien ne peut être enregistré.'
      : state.hasClient
        ? 'Identifiants enregistrés (chiffrés). En coller de nouveaux les remplace.'
        : 'À renseigner avant de connecter un compte Gmail.'
    outlookStatus.textContent = !state.encryption
      ? 'Le chiffrement du système est indisponible : rien ne peut être enregistré.'
      : state.hasOutlookClient
        ? 'ID d’application enregistré (chiffré). En coller un nouveau le remplace.'
        : 'À renseigner avant de connecter un compte Outlook ou Microsoft 365.'
  }

  const updateSave = (): void => {
    save.disabled = !isMailClientValue(clientId.value) || !isMailClientValue(clientSecret.value)
  }
  clientId.addEventListener('input', updateSave)
  clientSecret.addEventListener('input', updateSave)

  // Les identifiants partent au main, puis les champs se vident : la page ne
  // garde pas le code secret.
  const saveClient = (): void => {
    if (save.disabled) return
    commands.run('mail.setClient', {
      clientId: clientId.value.trim(),
      clientSecret: clientSecret.value.trim()
    })
    clientId.value = ''
    clientSecret.value = ''
    updateSave()
  }
  save.addEventListener('click', saveClient)
  for (const field of [clientId, clientSecret]) {
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') saveClient()
    })
  }

  // ID d'application de Microsoft : même chemin, un seul champ.
  outlookId.addEventListener('input', () => {
    outlookSave.disabled = !isMailClientValue(outlookId.value)
  })
  const saveOutlookClient = (): void => {
    if (outlookSave.disabled) return
    commands.run('mail.setOutlookClient', { clientId: outlookId.value.trim() })
    outlookId.value = ''
    outlookSave.disabled = true
  }
  outlookSave.addEventListener('click', saveOutlookClient)
  outlookId.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') saveOutlookClient()
  })

  list.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const target = event.target.closest<HTMLElement>('[data-mail-action]')
    const id = target?.dataset['mailAccount']
    if (!target || !isMailAccountId(id)) return
    const { mailAction: action, value } = target.dataset
    if (action === 'signature') {
      if (!openSignatures.delete(id)) openSignatures.add(id)
      render()
      // Dépliée : le clavier va à son éditeur.
      list
        .querySelector<HTMLElement>(`[data-mail-account-row="${id}"] .mail-signature__editor`)
        ?.focus()
    } else if (action === 'reconnect') commands.run('mail.reconnect', id)
    else if (action === 'remove') commands.run('mail.removeAccount', id)
    else if (action === 'color' && isSpaceColorId(value)) {
      commands.run('mail.colorAccount', { id, color: value })
    }
  })

  // Nouveau nom court : à la sortie du champ, ou avec Entrée. Vide, l'ancien revient.
  const rename = (input: HTMLInputElement): void => {
    const id = input.dataset['mailAccount']
    const account = state.accounts.find((other) => other.id === id)
    if (!account || !isMailAccountId(id)) return
    const name = input.value.trim()
    if (name === '' || name === account.name) {
      input.value = account.name
      return
    }
    commands.run('mail.renameAccount', { id, name })
  }
  list.addEventListener('focusout', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.matches('.mail-account__name')) {
      rename(event.target)
      // Le nom fixé, la liste reprend l'état du main.
      requestAnimationFrame(render)
    }
  })
  list.addEventListener('keydown', (event) => {
    if (
      event.key === 'Enter' &&
      event.target instanceof HTMLInputElement &&
      event.target.matches('.mail-account__name')
    ) {
      event.target.blur()
    }
  })

  frame.onStateChange(({ isPrivate }) => {
    section.hidden = isPrivate
  })
  void frame.getState().then(({ isPrivate }) => {
    section.hidden = isPrivate
  })
  const onChange = (next: MailAccountsState): void => {
    state = next
    render()
  }
  mailAccounts.onStateChange(onChange)
  void mailAccounts.getState().then(onChange)

  return {
    open: (showSection) => {
      if (!showSection || section.hidden) return
      section.scrollIntoView({ block: 'start' })
      // Le seul champ encore vide, s'il n'y en a qu'un.
      if (state.hasClient === state.hasOutlookClient) section.focus({ preventScroll: true })
      else if (!state.hasClient) clientId.focus({ preventScroll: true })
      else outlookId.focus({ preventScroll: true })
    }
  }
}
