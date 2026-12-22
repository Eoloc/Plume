// Section « Mots de passe » de la page des paramètres (settings.ts) : les
// comptes du profil de l'espace affiché, une recherche par site ou
// identifiant, et pour chaque compte : afficher le mot de passe, le copier
// (il quitte le presse-papiers au bout de 30 secondes), modifier l'identifiant
// et le mot de passe, supprimer (un second clic confirme). Puis les sites
// « Jamais pour ce site », qu'on peut retirer de la liste.
// Les comptes arrivent du main sans leur mot de passe : il n'est demandé
// (passwords.reveal) que pour l'afficher ou le modifier, et oublié à la
// fermeture de la page. Toute modification passe par les commandes du registre.
// Avant de le donner ou de le copier, le main demande Windows Hello ou Touch
// ID (PLU-120) : après un refus, rien ne change ici. Le réglage qui le demande
// est en haut de la section.

import { fold } from '../shared/fold'
import {
  MAX_PASSWORD_LENGTH,
  MAX_USERNAME_LENGTH,
  usernameLabel,
  VAULT_STATUS_MESSAGES,
  type PasswordId,
  type PasswordsState,
  type SavedPassword
} from '../shared/passwords'
import { formatSite, isSiteOrigin } from '../shared/permissions'
import type { VerificationMethod, VerificationState } from '../shared/user-verification'
import { commandTitle } from './commands'
import { IS_MAC } from './platform'
import { setIcon, type IconName } from './icons'

const ICON_SHOW = 'eye'
const ICON_HIDE = 'eye-off'
const ICON_COPY = 'copy'
const ICON_COPIED = 'checkmark'
const ICON_EDIT = 'edit'
const ICON_DELETE = 'delete'

const MASKED_PASSWORD = '••••••••'
// Durée de « Copié » sur le bouton, et délai pour confirmer une suppression.
const COPIED_FEEDBACK_MS = 1500
const DELETE_CONFIRM_MS = 3000

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric'
})

type PasswordAction = 'reveal' | 'copy' | 'edit' | 'delete' | 'cancel'

function isPasswordAction(value: unknown): value is PasswordAction {
  return (
    value === 'reveal' ||
    value === 'copy' ||
    value === 'edit' ||
    value === 'delete' ||
    value === 'cancel'
  )
}

// Compte en cours de modification, avec ce qui a été saisi.
interface Draft {
  id: PasswordId
  username: string
  password: string
}

function iconButton(action: PasswordAction, icon: IconName, label: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'icon-action'
  button.dataset['passwordAction'] = action
  setIcon(button, icon)
  button.setAttribute('aria-label', label)
  button.title = label
  return button
}

// Ce qui protège les mots de passe : la clé de chiffrement est gardée par le système.
const ENCRYPTION_NOTE = IS_MAC
  ? 'Chiffrés avec le trousseau de macOS.'
  : 'Chiffrés avec ta session Windows.'

// Nom du réglage : ce que demande cet ordinateur.
const VERIFICATION_LABELS: Readonly<Record<VerificationMethod, string>> = {
  windowsHello: 'Demander Windows Hello',
  touchId: 'Demander Touch ID',
  macPassword: 'Demander le mot de passe du Mac'
}

// Sous le réglage : ce qu'il fait, ou pourquoi il ne peut rien protéger.
function verificationHint({ status }: VerificationState): string {
  if (status === 'missing') {
    return 'Il manque un fichier à Plume pour ouvrir Windows Hello : tes mots de passe restent masqués. Réinstalle Plume pour le retrouver.'
  }
  if (status === 'ready') return 'Avant d’afficher, copier ou exporter un mot de passe.'
  return IS_MAC
    ? 'Ajoute un mot de passe à ta session macOS pour protéger l’affichage de tes mots de passe.'
    : 'Configure Windows Hello dans Windows pour protéger l’affichage de tes mots de passe.'
}

// « 3 comptes · profil Travail », ou pourquoi le coffre n'est pas disponible.
function summaryOf(state: PasswordsState): string {
  if (state.status !== 'ready') return VAULT_STATUS_MESSAGES[state.status]
  const count = state.entries.length
  const profile = state.profile === null ? 'ce profil' : `profil ${state.profile}`
  if (count === 0) {
    return `Rien pour l’instant (${profile}) : Plume te propose d’enregistrer ceux que tu saisis sur les sites.`
  }
  return `${String(count)} compte${count > 1 ? 's' : ''} · ${profile}. ${ENCRYPTION_NOTE}`
}

export interface PasswordSettings {
  // La page s'ouvre (section : elle s'ouvre sur les mots de passe).
  open: (showSection: boolean) => void
  // La page se ferme : les mots de passe affichés sont oubliés.
  close: () => void
  // Échap pendant une modification : elle est annulée (vrai si c'était le cas).
  cancelEdit: () => boolean
}

export function setupPasswordSettings(panel: HTMLElement): PasswordSettings {
  const { commands, passwords } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-passwords-section]')
  const summary = panel.querySelector<HTMLElement>('[data-passwords-summary]')
  const body = panel.querySelector<HTMLElement>('[data-passwords]')
  const search = panel.querySelector<HTMLInputElement>('[data-passwords-search]')
  const list = panel.querySelector<HTMLElement>('[data-passwords-list]')
  const neverSaved = panel.querySelector<HTMLElement>('[data-never-saved]')
  const neverList = panel.querySelector<HTMLElement>('[data-never-saved-list]')
  const verification = panel.querySelector<HTMLElement>('[data-verification]')
  const verificationLabel = panel.querySelector<HTMLElement>('[data-verification-label]')
  const verificationText = panel.querySelector<HTMLElement>('[data-verification-hint]')
  if (
    !section ||
    !summary ||
    !body ||
    !search ||
    !list ||
    !neverSaved ||
    !neverList ||
    !verification ||
    !verificationLabel ||
    !verificationText
  ) {
    throw new Error('Éléments des mots de passe introuvables')
  }

  let state: PasswordsState | null = null
  // Mots de passe affichés en clair, le temps que la page reste ouverte.
  const revealed = new Map<PasswordId, string>()
  let draft: Draft | null = null
  let copiedId: PasswordId | null = null
  let copiedTimer = 0
  let deletingId: PasswordId | null = null
  let deletingTimer = 0

  const renderEntry = (entry: SavedPassword): HTMLElement => {
    const row = document.createElement('div')
    row.className = 'password-entry'
    row.setAttribute('role', 'listitem')
    row.dataset['passwordId'] = String(entry.id)

    const text = document.createElement('div')
    text.className = 'password-entry__text'
    // Site et identifiant viennent des sites : jamais interprétés comme du HTML.
    const site = document.createElement('span')
    site.className = 'password-entry__site'
    site.textContent = formatSite(entry.origin)
    site.title = entry.origin
    const username = document.createElement('span')
    username.className = 'password-entry__username'
    username.textContent = usernameLabel(entry.username)
    username.title = `Enregistré le ${DATE_FORMAT.format(entry.createdAt)}${
      entry.lastUsedAt === null ? '' : `, utilisé le ${DATE_FORMAT.format(entry.lastUsedAt)}`
    }`
    text.append(site, username)

    if (draft?.id === entry.id) {
      row.classList.add('is-editing')
      const form = document.createElement('form')
      form.className = 'password-entry__form'
      const usernameField = document.createElement('input')
      usernameField.className = 'password-field'
      usernameField.name = 'username'
      usernameField.placeholder = 'Identifiant'
      usernameField.setAttribute('aria-label', 'Identifiant')
      usernameField.autocomplete = 'off'
      usernameField.spellcheck = false
      usernameField.maxLength = MAX_USERNAME_LENGTH
      usernameField.value = draft.username
      const passwordField = document.createElement('input')
      passwordField.className = 'password-field password-field--secret'
      passwordField.name = 'password'
      passwordField.type = 'password'
      passwordField.placeholder = 'Mot de passe'
      passwordField.setAttribute('aria-label', 'Mot de passe')
      passwordField.autocomplete = 'off'
      passwordField.required = true
      passwordField.maxLength = MAX_PASSWORD_LENGTH
      passwordField.value = draft.password
      const cancel = document.createElement('button')
      cancel.type = 'button'
      cancel.className = 'button button--small'
      cancel.dataset['passwordAction'] = 'cancel'
      cancel.textContent = 'Annuler'
      const save = document.createElement('button')
      save.type = 'submit'
      save.className = 'button button--small button--primary'
      save.textContent = 'Enregistrer'
      save.title = commandTitle('passwords.update')
      form.append(usernameField, passwordField, cancel, save)
      row.append(text, form)
      return row
    }

    const secret = document.createElement('span')
    secret.className = 'password-entry__secret'
    const plain = revealed.get(entry.id)
    secret.textContent = plain ?? MASKED_PASSWORD
    secret.classList.toggle('is-revealed', plain !== undefined)

    const actions = document.createElement('div')
    actions.className = 'password-entry__actions'
    const isCopied = copiedId === entry.id
    actions.append(
      plain === undefined
        ? iconButton('reveal', ICON_SHOW, 'Afficher le mot de passe')
        : iconButton('reveal', ICON_HIDE, 'Masquer le mot de passe'),
      iconButton(
        'copy',
        isCopied ? ICON_COPIED : ICON_COPY,
        isCopied
          ? 'Copié : effacé du presse-papiers dans 30 secondes'
          : commandTitle('passwords.copy')
      ),
      iconButton('edit', ICON_EDIT, commandTitle('passwords.update'))
    )
    if (deletingId === entry.id) {
      const confirm = document.createElement('button')
      confirm.type = 'button'
      confirm.className = 'button button--small button--danger'
      confirm.dataset['passwordAction'] = 'delete'
      confirm.textContent = 'Supprimer ?'
      confirm.title = 'Cliquer de nouveau pour supprimer ce compte'
      actions.append(confirm)
    } else {
      actions.append(iconButton('delete', ICON_DELETE, commandTitle('passwords.delete')))
    }
    if (isCopied || deletingId === entry.id) actions.classList.add('is-visible')
    row.append(text, secret, actions)
    return row
  }

  // Liste des comptes qui contiennent le texte cherché. Le clavier reste sur
  // le bouton ou le champ qu'il occupait, malgré la liste recréée.
  const render = (): void => {
    if (!state) return
    summary.textContent = summaryOf(state)
    body.hidden = state.status !== 'ready' || state.entries.length === 0
    const active = document.activeElement
    const focus =
      active instanceof HTMLElement && list.contains(active)
        ? {
            id: active.closest<HTMLElement>('[data-password-id]')?.dataset['passwordId'],
            action: active.dataset['passwordAction'],
            name: active instanceof HTMLInputElement ? active.name : undefined
          }
        : null

    const query = fold(search.value.trim())
    const entries = state.entries.filter(
      (entry) =>
        query === '' || fold(`${formatSite(entry.origin)} ${entry.username}`).includes(query)
    )
    if (entries.length > 0) {
      list.replaceChildren(...entries.map(renderEntry))
    } else {
      const empty = document.createElement('p')
      empty.className = 'setting__hint passwords__empty'
      empty.textContent = `Rien ne correspond à « ${search.value.trim()} ».`
      list.replaceChildren(empty)
    }

    neverSaved.hidden = state.neverSaved.length === 0
    neverList.replaceChildren(
      ...state.neverSaved.map((origin) => {
        const row = document.createElement('div')
        row.className = 'password-entry'
        row.setAttribute('role', 'listitem')
        const site = document.createElement('span')
        site.className = 'password-entry__site'
        site.textContent = formatSite(origin)
        site.title = origin
        const allow = document.createElement('button')
        allow.type = 'button'
        allow.className = 'button button--small'
        allow.dataset['neverRemove'] = origin
        allow.textContent = 'Retirer'
        allow.title = commandTitle('passwords.allowSite')
        row.append(site, allow)
        return row
      })
    )

    if (focus?.id !== undefined) {
      const row = list.querySelector<HTMLElement>(`[data-password-id="${focus.id}"]`)
      const target =
        (focus.name
          ? row?.querySelector<HTMLElement>(`input[name="${focus.name}"]`)
          : row?.querySelector<HTMLElement>(`[data-password-action="${focus.action ?? ''}"]`)) ??
        row?.querySelector<HTMLElement>('[data-password-action]')
      ;(target ?? search).focus()
    }
  }

  const reveal = (id: PasswordId): void => {
    if (revealed.delete(id)) {
      render()
      return
    }
    void passwords.reveal(id).then((password) => {
      if (password === null) return
      revealed.set(id, password)
      render()
    })
  }

  const startEdit = (id: PasswordId): void => {
    const entry = state?.entries.find((other) => other.id === id)
    if (!entry) return
    void passwords.reveal(id).then((password) => {
      if (password === null) return
      draft = { id, username: entry.username, password }
      render()
      list
        .querySelector<HTMLInputElement>(
          `[data-password-id="${String(id)}"] input[name="password"]`
        )
        ?.focus()
    })
  }

  const stopEdit = (): void => {
    const id = draft?.id
    draft = null
    render()
    list
      .querySelector<HTMLElement>(
        `[data-password-id="${String(id)}"] [data-password-action="edit"]`
      )
      ?.focus()
  }

  const remove = (id: PasswordId): void => {
    window.clearTimeout(deletingTimer)
    if (deletingId !== id) {
      // Premier clic : le bouton demande confirmation, quelques secondes.
      deletingId = id
      deletingTimer = window.setTimeout(() => {
        deletingId = null
        render()
      }, DELETE_CONFIRM_MS)
      render()
      return
    }
    deletingId = null
    revealed.delete(id)
    commands.run('passwords.delete', id)
  }

  // Le mot de passe est dans le presse-papiers : le main ne le dit qu'une
  // fois la copie faite.
  const showCopied = (id: PasswordId): void => {
    copiedId = id
    window.clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => {
      copiedId = null
      render()
    }, COPIED_FEEDBACK_MS)
    render()
  }

  section.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const allowed = event.target.closest<HTMLElement>('[data-never-remove]')?.dataset['neverRemove']
    if (isSiteOrigin(allowed)) {
      commands.run('passwords.allowSite', allowed)
      return
    }
    const button = event.target.closest<HTMLElement>('[data-password-action]')
    const action = button?.dataset['passwordAction']
    const id = Number(button?.closest<HTMLElement>('[data-password-id]')?.dataset['passwordId'])
    if (!isPasswordAction(action) || !Number.isSafeInteger(id)) return
    switch (action) {
      case 'reveal':
        reveal(id)
        break
      case 'copy':
        commands.run('passwords.copy', id)
        break
      case 'edit':
        startEdit(id)
        break
      case 'delete':
        remove(id)
        break
      case 'cancel':
        stopEdit()
        break
    }
  })

  // Saisie dans le formulaire de modification : gardée si la liste est recréée.
  list.addEventListener('input', (event) => {
    if (!draft || !(event.target instanceof HTMLInputElement)) return
    if (event.target.name === 'username') draft.username = event.target.value
    if (event.target.name === 'password') draft.password = event.target.value
  })
  list.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!draft || draft.password === '') return
    const { id, username, password } = draft
    revealed.delete(id)
    commands.run('passwords.update', { id, username, password })
    stopEdit()
  })

  search.addEventListener('input', render)

  const onPasswordsChange = (next: PasswordsState): void => {
    state = next
    const ids = new Set(next.entries.map(({ id }) => id))
    for (const id of revealed.keys()) if (!ids.has(id)) revealed.delete(id)
    if (draft && !ids.has(draft.id)) draft = null
    render()
  }
  passwords.onStateChange(onPasswordsChange)
  void passwords.getState().then(onPasswordsChange)
  passwords.onCopied(showCopied)
  // Session verrouillée, ordinateur en veille.
  passwords.onHide(() => {
    revealed.clear()
    render()
  })

  // Relu à chaque ouverture : Windows Hello a pu être configuré entre-temps.
  const renderVerification = async (): Promise<void> => {
    const current = await passwords.getVerification()
    verification.hidden = current.method === null
    if (current.method === null) return
    verificationLabel.textContent = VERIFICATION_LABELS[current.method]
    verificationText.textContent = verificationHint(current)
  }

  return {
    open: (showSection) => {
      render()
      void renderVerification()
      if (!showSection) return
      section.scrollIntoView({ block: 'start' })
      if (body.hidden) section.focus({ preventScroll: true })
      else search.focus({ preventScroll: true })
    },
    close: () => {
      revealed.clear()
      draft = null
      deletingId = null
      search.value = ''
      render()
    },
    cancelEdit: () => {
      if (!draft) return false
      stopEdit()
      return true
    }
  }
}
