// Script des pages web (onglets), distinct du preload des interfaces de Plume
// (src/preload/index.ts). Il ne sert qu'au gestionnaire de mots de passe
// (src/main/passwords.ts) :
// - un clic dans un champ identifiant ou mot de passe est signalé au main,
//   avec l'emplacement du champ, pour afficher la liste des comptes du site ;
// - l'envoi d'un formulaire de connexion est signalé avec l'identifiant et le
//   mot de passe saisis, pour proposer de les enregistrer ;
// - les champs sont remplis quand le main le demande, après un choix de
//   l'utilisateur dans l'interface de Plume (jamais tout seuls).
//
// Sécurité : comme tout preload, il s'exécute dans un monde isolé
// (contextIsolation) et sandboxé. La page partage le DOM avec lui, mais ne
// voit ni ses variables ni ipcRenderer, et il ne lui expose rien (aucun
// contextBridge). Il n'agit que dans le document principal de la page,
// jamais dans une iframe : aucun formulaire d'un autre site intégré à la page
// ne peut être rempli. Seuls les gestes réels de l'utilisateur comptent
// (event.isTrusted) : un script de la page ne peut pas simuler un clic pour se
// faire proposer les comptes. Le main, lui, se fie à l'origine réelle du
// document qui envoie, pas à ce que dit ce script.

import { ipcRenderer } from 'electron'
import {
  WEB_PAGE_CHANNELS,
  type FieldRect,
  type FillMessage,
  type LoginFieldMessage,
  type LoginSubmittedMessage
} from '../shared/web-page'

// Délais après l'envoi d'un formulaire auxquels on regarde s'il a quitté la
// page : un site qui ne recharge pas la page (application web) la change
// ainsi une fois connecté. Le main, lui, suit les changements de page.
const GONE_CHECK_DELAYS_MS = [500, 1500, 3000, 6000]

// Un même envoi peut être vu deux fois (Entrée puis l'envoi du formulaire) :
// on ne le signale qu'une fois dans ce délai.
const RESUBMIT_DELAY_MS = 1000

// Nombre de parents remontés depuis un bouton, hors formulaire, pour trouver
// le champ mot de passe qu'il envoie (sites sans balise <form>).
const MAX_BUTTON_DEPTH = 6

// Formulaire de connexion : son champ identifiant (s'il en a un) et ses
// champs mot de passe, dans l'ordre de la page.
interface LoginForm {
  username: HTMLInputElement | null
  passwords: HTMLInputElement[]
}

function isVisible(input: HTMLInputElement): boolean {
  return (
    input.isConnected &&
    !input.disabled &&
    input.getClientRects().length > 0 &&
    getComputedStyle(input).visibility !== 'hidden'
  )
}

function isPasswordInput(element: unknown): element is HTMLInputElement {
  return element instanceof HTMLInputElement && element.type === 'password'
}

// Champ qui peut porter un identifiant : texte, adresse e-mail ou téléphone.
function isUsernameInput(element: unknown): element is HTMLInputElement {
  return (
    element instanceof HTMLInputElement &&
    (element.type === 'text' || element.type === 'email' || element.type === 'tel')
  )
}

// Vrai si le champ porte ce mot dans son attribut autocomplete
// (« username », « new-password »…).
function hasAutocomplete(input: HTMLInputElement, token: string): boolean {
  return (input.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).includes(token)
}

// Formulaire de connexion d'un champ : les champs visibles de son <form>, ou
// de la page s'il n'est dans aucun. L'identifiant est le champ marqué
// autocomplete="username", sinon le dernier champ texte avant le premier mot
// de passe. null si ce n'est pas un formulaire de connexion.
function loginFormOf(field: HTMLInputElement): LoginForm | null {
  const scope: ParentNode = field.form ?? document
  const inputs = [...scope.querySelectorAll('input')].filter(isVisible)
  const passwords = inputs.filter(isPasswordInput)
  const tagged = inputs.find(
    (input) => isUsernameInput(input) && hasAutocomplete(input, 'username')
  )
  const [firstPassword] = passwords
  if (!firstPassword && !tagged) return null
  const before = firstPassword
    ? inputs.slice(0, inputs.indexOf(firstPassword)).filter(isUsernameInput)
    : []
  return { username: tagged ?? before.at(-1) ?? null, passwords }
}

// Formulaire de connexion dont le champ fait partie comme identifiant ou mot
// de passe ; null pour tout autre champ.
function loginFormFor(field: unknown): LoginForm | null {
  if (!(field instanceof HTMLInputElement) || !isVisible(field)) return null
  const form = loginFormOf(field)
  if (!form) return null
  return isPasswordInput(field) || form.username === field ? form : null
}

// Premier champ de connexion visible de la page : celui qu'on remplit depuis
// la palette, sans champ choisi.
function firstLoginField(): HTMLInputElement | null {
  const inputs = [...document.querySelectorAll('input')].filter(isVisible)
  return (
    inputs.find(isPasswordInput) ??
    inputs.find((input) => isUsernameInput(input) && hasAutocomplete(input, 'username')) ??
    null
  )
}

function rectOf(input: HTMLInputElement): FieldRect {
  const { left, top, width, height } = input.getBoundingClientRect()
  return { x: left, y: top, width, height }
}

// Identifiant et mot de passe saisis. Avec plusieurs champs mot de passe
// (création de compte, changement de mot de passe), c'est le nouveau qui
// compte : celui marqué new-password, sinon le deuxième (après l'ancien, ou
// avant sa confirmation). Mot de passe vide : seul l'identifiant est saisi.
function credentialsOf(form: LoginForm): LoginSubmittedMessage | null {
  const username = form.username?.value.trim() ?? ''
  const filled = form.passwords.filter((input) => input.value !== '')
  const newPassword = filled.find((input) => hasAutocomplete(input, 'new-password'))
  const password = (newPassword ?? filled[1] ?? filled[0])?.value ?? ''
  if (password === '' && username === '') return null
  return { username, password }
}

// Champ du formulaire de connexion choisi en dernier, tant que la liste des
// comptes peut s'afficher sous lui.
let activeField: HTMLInputElement | null = null
// Dernier envoi signalé, pour ne pas le signaler deux fois.
let lastSubmit = { key: '', at: 0 }

function showAccounts(field: HTMLInputElement, openList: boolean): void {
  activeField = field
  const message: LoginFieldMessage = {
    rect: rectOf(field),
    isNewPassword: isPasswordInput(field) && hasAutocomplete(field, 'new-password'),
    openList
  }
  ipcRenderer.send(WEB_PAGE_CHANNELS.loginField, message)
}

function hideAccounts(): void {
  if (!activeField) return
  activeField = null
  ipcRenderer.send(WEB_PAGE_CHANNELS.loginFieldLeft)
}

// Signale l'envoi d'un formulaire de connexion, puis guette sa disparition
// (connexion réussie sans changer de page).
function submit(form: LoginForm): void {
  const credentials = credentialsOf(form)
  if (!credentials) return
  const key = `${credentials.username}\n${credentials.password}`
  const now = Date.now()
  if (key === lastSubmit.key && now - lastSubmit.at < RESUBMIT_DELAY_MS) return
  lastSubmit = { key, at: now }
  ipcRenderer.send(WEB_PAGE_CHANNELS.loginSubmitted, credentials)

  const field = form.passwords[0] ?? form.username
  if (!field || credentials.password === '') return
  let isGone = false
  for (const delay of GONE_CHECK_DELAYS_MS) {
    setTimeout(() => {
      if (isGone || (field.isConnected && isVisible(field))) return
      isGone = true
      ipcRenderer.send(WEB_PAGE_CHANNELS.loginFormGone)
    }, delay)
  }
}

// Formulaire de connexion qu'envoie un bouton : celui de son <form> s'il en
// est le bouton d'envoi, sinon (sites sans <form>) celui du premier champ mot
// de passe trouvé en remontant ses parents.
function formOfButton(button: Element): LoginForm | null {
  const isSubmitButton =
    (button instanceof HTMLButtonElement && button.type === 'submit') ||
    (button instanceof HTMLInputElement && (button.type === 'submit' || button.type === 'image'))
  const ownForm =
    button instanceof HTMLButtonElement || button instanceof HTMLInputElement ? button.form : null
  if (ownForm) {
    if (!isSubmitButton) return null
    const field = [...ownForm.querySelectorAll('input')].find(
      (input) => isVisible(input) && (isPasswordInput(input) || hasAutocomplete(input, 'username'))
    )
    return field ? loginFormOf(field) : null
  }
  let parent = button.parentElement
  for (let depth = 0; parent && depth < MAX_BUTTON_DEPTH; depth++) {
    const field = [...parent.querySelectorAll('input[type="password"]')].find(
      (input): input is HTMLInputElement => isPasswordInput(input) && isVisible(input)
    )
    if (field) return loginFormOf(field)
    parent = parent.parentElement
  }
  return null
}

// Donne une valeur à un champ comme si on l'avait tapée : la page (React,
// Vue…) est prévenue par les événements input et change.
function fillInput(input: HTMLInputElement, value: string): void {
  input.focus()
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function fill(message: FillMessage): void {
  // La page a changé de site entre-temps : rien n'est rempli.
  if (window.location.origin !== message.origin) return
  const field = activeField && isVisible(activeField) ? activeField : firstLoginField()
  const form = field ? loginFormOf(field) : null
  activeField = null
  if (!field || !form) return
  if (message.isGenerated) {
    // Le champ choisi et ceux qui le suivent (la confirmation), pas l'ancien
    // mot de passe qui le précède.
    const start = Math.max(0, form.passwords.indexOf(field))
    for (const input of form.passwords.slice(start)) fillInput(input, message.password)
    return
  }
  if (message.username !== null && form.username) fillInput(form.username, message.username)
  const [password] = form.passwords
  if (password) fillInput(password, message.password)
}

// Suit les champs de connexion de la page.
function watchLoginForms(): void {
  // Clic : dans un champ de connexion, la liste des comptes s'affiche dessous ;
  // ailleurs, elle disparaît. Un clic sur un bouton d'envoi signale le formulaire.
  window.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return
      const form = loginFormFor(event.target)
      if (form && event.target instanceof HTMLInputElement) {
        showAccounts(event.target, false)
        return
      }
      if (event.target !== activeField) hideAccounts()
      const button = event.target.closest(
        'button, input[type="submit"], input[type="image"], [role="button"]'
      )
      const sent = button ? formOfButton(button) : null
      if (sent) submit(sent)
    },
    true
  )

  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted) return
      const form = loginFormFor(event.target)
      if (!form || !(event.target instanceof HTMLInputElement)) return
      if (event.key === 'ArrowDown' && !event.altKey && !event.ctrlKey && !event.shiftKey) {
        showAccounts(event.target, true)
      } else if (event.key === 'Escape') {
        hideAccounts()
      } else if (event.key === 'Enter') {
        submit(form)
      }
    },
    true
  )

  // Saisie dans le champ : la liste s'efface, comme dans Chrome.
  window.addEventListener(
    'input',
    (event) => {
      if (event.isTrusted && event.target === activeField) hideAccounts()
    },
    true
  )

  window.addEventListener(
    'submit',
    (event) => {
      if (!event.isTrusted || !(event.target instanceof HTMLFormElement)) return
      const field = [...event.target.querySelectorAll('input')].find(
        (input) =>
          isVisible(input) && (isPasswordInput(input) || hasAutocomplete(input, 'username'))
      )
      const form = field ? loginFormOf(field) : null
      if (form) submit(form)
    },
    true
  )

  // Le clavier part sur un autre champ de la page : la liste disparaît. S'il
  // part vers la liste elle-même (une autre vue de Plume), la page n'a plus le
  // focus et la liste reste.
  window.addEventListener(
    'focusout',
    (event) => {
      if (event.target !== activeField) return
      setTimeout(() => {
        if (document.hasFocus() && document.activeElement !== activeField) hideAccounts()
      }, 0)
    },
    true
  )

  // La page défile ou change de taille : le champ bouge, la liste disparaît.
  window.addEventListener('scroll', hideAccounts, { capture: true, passive: true })
  window.addEventListener('resize', hideAccounts, { passive: true })

  ipcRenderer.on(WEB_PAGE_CHANNELS.fill, (_event, message: FillMessage) => {
    fill(message)
  })
}

// Iframes comprises, les scripts des pages sont chargés dans chaque document
// (src/main/tabs.ts) : celui-ci n'agit que dans le document principal.
if (window === window.top) watchLoginForms()
