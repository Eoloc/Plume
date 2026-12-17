// Liste des comptes d'un site : point d'entrée de autofill.html, affichée par
// le main dans sa propre vue, sous le champ identifiant ou mot de passe où
// l'on vient de cliquer. Elle ne montre que les identifiants : choisir un
// compte demande au main de remplir le formulaire (commande
// passwords.autofill), c'est lui qui envoie le mot de passe à la page. Sur un
// champ de création de compte, elle propose un mot de passe fort. Sur une page
// non chiffrée (http), un avertissement précède les comptes.
// Souris : survol pour choisir, clic pour remplir. Clavier (↓ dans le champ
// lui donne la liste) : ↑ ↓ pour choisir, Entrée pour remplir, Échap pour fermer.

import type { AutofillRequest } from '../shared/ipc'
import { usernameLabel, type AutofillState, type PasswordId } from '../shared/passwords'
import { cancelExit, playExit } from './panel-exit'
import { setIcon, type IconName } from './icons'

const ICON_KEY = 'key'
const ICON_STRONG = 'lock-closed'
const ICON_WARNING = 'warning'
const ICON_MANAGE = 'settings'

// Ce que fait une ligne : remplir avec un compte, avec le mot de passe fort
// proposé, ou ouvrir les mots de passe dans les paramètres.
type AutofillChoice =
  { type: 'account'; id: PasswordId } | { type: 'suggestion' } | { type: 'manage' }

function renderRow(
  choice: AutofillChoice,
  icon: IconName,
  title: string,
  detail: string,
  index: number
): HTMLElement {
  const row = document.createElement('div')
  row.className = 'autofill-row'
  row.id = `autofill-row-${String(index)}`
  row.setAttribute('role', 'option')
  row.dataset['index'] = String(index)
  if (choice.type === 'manage') row.classList.add('autofill-row--manage')

  const iconElement = document.createElement('span')
  iconElement.className = 'autofill-row__icon'
  iconElement.setAttribute('aria-hidden', 'true')
  setIcon(iconElement, icon)
  // Identifiants et mot de passe proposé : jamais interprétés comme du HTML.
  const titleElement = document.createElement('span')
  titleElement.className = 'autofill-row__title'
  titleElement.textContent = title
  row.append(iconElement, titleElement)
  if (detail !== '') {
    const detailElement = document.createElement('span')
    detailElement.className = 'autofill-row__detail'
    if (choice.type === 'suggestion') detailElement.classList.add('autofill-row__detail--secret')
    detailElement.textContent = detail
    row.append(detailElement)
  }
  return row
}

function setupAutofill(): void {
  const { commands, autofill } = window.plume

  const root = document.querySelector<HTMLElement>('#autofill')
  const card = document.querySelector<HTMLElement>('.autofill__card')
  if (!root || !card) throw new Error('Éléments de la liste des comptes introuvables')

  let state: AutofillState | null = null
  let openId = 0
  let isOpen = false
  // Lignes qu'on peut choisir, dans l'ordre, et ce que fait chacune.
  let rows: HTMLElement[] = []
  let choices: AutofillChoice[] = []
  let selected = -1

  const select = (index: number): void => {
    if (rows.length === 0) return
    const next = ((index % rows.length) + rows.length) % rows.length
    rows[selected]?.classList.remove('is-selected')
    selected = next
    const row = rows[selected]
    row?.classList.add('is-selected')
    row?.scrollIntoView({ block: 'nearest' })
    card.setAttribute('aria-activedescendant', row?.id ?? '')
  }

  const choose = (index: number): void => {
    const choice = choices[index]
    if (!state || !choice) return
    if (choice.type === 'manage') {
      autofill.dismiss(openId)
      commands.run('passwords.open')
      return
    }
    commands.run('passwords.autofill', {
      id: state.id,
      choice: choice.type === 'account' ? choice.id : null
    })
  }

  const render = (current: AutofillState): void => {
    choices = [
      ...current.accounts.map(({ id }): AutofillChoice => ({ type: 'account', id })),
      ...(current.suggestion === null ? [] : [{ type: 'suggestion' } as const]),
      { type: 'manage' }
    ]
    const accounts = document.createElement('div')
    accounts.className = 'autofill__accounts'
    rows = choices.map((choice, index) => {
      switch (choice.type) {
        case 'account': {
          const username = current.accounts[index]?.username ?? ''
          return renderRow(choice, ICON_KEY, usernameLabel(username), '••••••••', index)
        }
        case 'suggestion':
          return renderRow(
            choice,
            ICON_STRONG,
            'Utiliser un mot de passe fort',
            current.suggestion ?? '',
            index
          )
        case 'manage':
          return renderRow(choice, ICON_MANAGE, 'Gérer les mots de passe', '', index)
      }
    })
    accounts.append(...rows.filter((_row, index) => choices[index]?.type === 'account'))
    const parts: HTMLElement[] = []
    if (current.isInsecure) {
      const warning = document.createElement('div')
      warning.className = 'autofill__warning'
      const icon = document.createElement('span')
      icon.className = 'autofill-row__icon'
      icon.setAttribute('aria-hidden', 'true')
      setIcon(icon, ICON_WARNING)
      const text = document.createElement('span')
      text.className = 'autofill-row__title'
      text.textContent = 'Page non chiffrée (http)'
      warning.title = 'Page non chiffrée : le mot de passe peut être intercepté sur le réseau.'
      warning.append(icon, text)
      parts.push(warning)
    }
    if (current.accounts.length > 0) parts.push(accounts)
    parts.push(...rows.filter((_row, index) => choices[index]?.type !== 'account'))
    card.replaceChildren(...parts)
    selected = -1
  }

  const open = (request: Extract<AutofillRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    state = request.autofill
    render(state)
    // Au clavier (↓ dans le champ), le premier choix est déjà sélectionné.
    if (request.focus) select(0)
    // L'animation d'apparition repart du début. (Lire la taille force le
    // navigateur à prendre en compte le retrait de la classe.)
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
  }

  // La liste remonte vers son champ en s'envolant, son contenu est vidé une
  // fois effacée, puis le main masque la vue (panel-exit.ts).
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    state = null
    root.classList.remove('is-open')
    rows = []
    choices = []
    const closingId = openId
    playExit(
      root,
      () => !isOpen,
      () => {
        autofill.hidden(closingId)
      },
      () => {
        card.replaceChildren()
      }
    )
  }

  const rowIndex = (target: EventTarget | null): number | null => {
    if (!(target instanceof Element)) return null
    const index = target.closest<HTMLElement>('.autofill-row')?.dataset['index']
    return index === undefined ? null : Number(index)
  }
  card.addEventListener('mousemove', (event) => {
    const index = rowIndex(event.target)
    if (index !== null && index !== selected) select(index)
  })
  card.addEventListener('mousedown', (event) => {
    event.preventDefault()
  })
  card.addEventListener('click', (event) => {
    const index = rowIndex(event.target)
    if (index !== null) choose(index)
  })

  document.addEventListener('keydown', (event) => {
    switch (event.key) {
      case 'ArrowDown':
        select(selected + 1)
        break
      case 'ArrowUp':
        select(selected - 1)
        break
      case 'Enter':
        choose(selected)
        break
      case 'Escape':
        autofill.dismiss(openId)
        break
      default:
        return
    }
    event.preventDefault()
  })

  autofill.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })
}

setupAutofill()
