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
// La pastille d'un compte déplie, sous sa ligne, la grille des couleurs
// (color-grid.ts, PLU-108). « Signature » déplie, sous la ligne d'un compte, sa signature (PLU-78,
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
import { formatBytes } from '../shared/downloads'
import { isSpaceColorId, SPACE_COLOR_IDS, SPACE_COLORS } from '../shared/space-colors'
import { createNamedSwatch, renderColorFamilies } from './color-grid'
import { commandTitle } from './commands'
import { signaturePanel } from './settings-mail-signature'

export interface MailSettings {
  // La page s'ouvre ; showSection : sur la section « Mail ».
  open: (showSection: boolean) => void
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

// Bouton d'une couleur : celle d'un compte, ou l'une de celles proposées.
function colorButton(action: string, account: MailAccount, content: HTMLElement[]): HTMLElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'mail-account__color'
  element.dataset['mailAction'] = action
  element.dataset['mailAccount'] = account.id
  element.append(...content)
  return element
}

// Couleurs proposées pour un compte : celles des espaces, par famille.
function colorPanel(account: MailAccount): HTMLElement {
  const panel = document.createElement('div')
  panel.className = 'mail-account__colors'
  panel.setAttribute('role', 'radiogroup')
  panel.setAttribute('aria-label', `Couleur de ${account.email}`)
  const cells = new Map(
    SPACE_COLOR_IDS.map((color) => {
      const option = colorButton('color', account, createNamedSwatch(color))
      option.setAttribute('role', 'radio')
      option.setAttribute('aria-checked', String(color === account.color))
      option.dataset['value'] = color
      return [color, option]
    })
  )
  panel.append(...renderColorFamilies(cells))
  return panel
}

// Ligne d'un compte : sa couleur, son nom court, modifiable sur place, son
// adresse et ses boutons ; dessous, les couleurs proposées et sa signature si
// on les a dépliées.
function accountRow(
  account: MailAccount,
  hasColorsOpen: boolean,
  hasSignatureOpen: boolean
): HTMLElement {
  const row = document.createElement('div')
  row.className = 'mail-account'
  row.setAttribute('role', 'listitem')
  row.dataset['mailAccountRow'] = account.id
  row.style.setProperty('--mail-account-color', SPACE_COLORS[account.color].swatch)

  const color = colorButton('colors', account, createNamedSwatch(account.color).slice(0, 1))
  color.title = `${commandTitle('mail.colorAccount')} (${SPACE_COLORS[account.color].name})`
  color.setAttribute('aria-label', color.title)
  color.setAttribute('aria-expanded', String(hasColorsOpen))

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
  row.append(color, text, actions)
  if (hasColorsOpen) row.append(colorPanel(account))
  if (hasSignatureOpen) row.append(signaturePanel(account))
  return row
}

export function setupMailSettings(panel: HTMLElement): MailSettings {
  const { commands, frame, mailAccounts } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-mail-section]')
  const summary = panel.querySelector<HTMLElement>('[data-mail-summary]')
  const list = panel.querySelector<HTMLElement>('[data-mail-accounts]')
  const cacheSize = panel.querySelector<HTMLElement>('[data-mail-cache-size]')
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
    !cacheSize ||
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
  // Comptes dont les couleurs, ou la signature, sont dépliées.
  const openColors = new Set<string>()
  const openSignatures = new Set<string>()

  // Place des mails gardés sur le PC (PLU-141), relue à l'ouverture et après un vidage.
  const updateCacheSize = async (): Promise<void> => {
    const { bytes, conversations } = await mailAccounts.getCacheSize()
    const count = conversations.toLocaleString('fr-FR')
    cacheSize.textContent = `${formatBytes(bytes)}, ${count} conversation${conversations > 1 ? 's' : ''}. `
  }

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
        ...state.accounts.map((account) =>
          accountRow(account, openColors.has(account.id), openSignatures.has(account.id))
        )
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
    } else if (action === 'colors') {
      if (!openColors.delete(id)) openColors.add(id)
      render()
      // La liste est refaite : le clavier reste sur la pastille.
      list
        .querySelector<HTMLElement>(`[data-mail-account-row="${id}"] [data-mail-action="colors"]`)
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
    void updateCacheSize()
  }
  mailAccounts.onStateChange(onChange)
  void mailAccounts.getState().then(onChange)

  return {
    open: (showSection) => {
      void updateCacheSize()
      if (!showSection || section.hidden) return
      section.scrollIntoView({ block: 'start' })
      // Le seul champ encore vide, s'il n'y en a qu'un.
      if (state.hasClient === state.hasOutlookClient) section.focus({ preventScroll: true })
      else if (!state.hasClient) clientId.focus({ preventScroll: true })
      else outlookId.focus({ preventScroll: true })
    }
  }
}
