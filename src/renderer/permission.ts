// Demande d'autorisation d'un site : point d'entrée de permission.html,
// affichée par le main dans sa propre vue, en haut à gauche de la page. Elle
// ne fait qu'afficher la demande et transmettre la réponse (commande
// permissions.answer) : autoriser une fois, toujours autoriser, refuser, ou
// ignorer (×, ou Échap si elle a le clavier).
// La même carte affiche l'invite qui suit une connexion : « Enregistrer le mot
// de passe ? » (ou « Mettre à jour le mot de passe ? »), avec Enregistrer,
// Jamais pour ce site et Pas maintenant (×, Échap) ; la réponse part par la
// commande passwords.answer.
// Elle ne prend jamais le clavier d'elle-même, et ignore les clics pendant un
// court instant après son apparition : un site ne peut pas faire cliquer
// l'utilisateur dessus par surprise.

import type { PermissionPromptRequest } from '../shared/ipc'
import {
  isPasswordPromptAnswer,
  usernameLabel,
  type PasswordPromptAnswer,
  type PasswordPromptState
} from '../shared/passwords'
import {
  isPermissionAnswer,
  permissionAction,
  type PermissionAnswer,
  type PermissionKind,
  type PermissionPromptState
} from '../shared/permissions'
import { setIcon, type IconName } from './icons'

// Délai pendant lequel les boutons ignorent les clics, après l'apparition.
const ARM_DELAY_MS = 500

// Icône de chaque autorisation.
const KIND_ICONS: Readonly<Record<PermissionKind, IconName>> = {
  camera: 'video',
  microphone: 'mic',
  geolocation: 'location',
  notifications: 'alert',
  clipboard: 'clipboard-paste',
  openExternal: 'open'
}

// Clé : l'invite d'un mot de passe.
const PASSWORD_ICON = 'key'

// Les trois boutons, de gauche à droite (le dernier est le bouton principal),
// pour une demande d'autorisation puis pour l'invite d'un mot de passe.
const PERMISSION_BUTTONS: readonly { answer: PermissionAnswer; label: string }[] = [
  { answer: 'deny', label: 'Refuser' },
  { answer: 'once', label: 'Autoriser une fois' },
  { answer: 'always', label: 'Toujours autoriser' }
]

function passwordButtons(
  prompt: PasswordPromptState
): readonly { answer: PasswordPromptAnswer; label: string }[] {
  return [
    { answer: 'never', label: 'Jamais pour ce site' },
    { answer: 'later', label: 'Pas maintenant' },
    { answer: 'save', label: prompt.isUpdate ? 'Mettre à jour' : 'Enregistrer' }
  ]
}

// « veut utiliser la caméra et le micro », « veut ouvrir une application (mailto:) ».
function describe(prompt: PermissionPromptState): string {
  const action = `veut ${permissionAction(prompt.kinds)}`
  return prompt.externalProtocol ? `${action} (lien ${prompt.externalProtocol}:)` : action
}

function setupPermissionPrompt(): void {
  const { commands, permissionPrompt } = window.plume

  const root = document.querySelector<HTMLElement>('#permission')
  const card = document.querySelector<HTMLElement>('.permission__card')
  const icon = document.querySelector<HTMLElement>('.permission__icon')
  const site = document.querySelector<HTMLElement>('.permission__site')
  const action = document.querySelector<HTMLElement>('.permission__action')
  const dismiss = document.querySelector<HTMLElement>('.permission__dismiss')
  const buttons = [...document.querySelectorAll<HTMLElement>('.permission__actions button')]
  if (!root || !card || !icon || !site || !action || !dismiss || buttons.length !== 3) {
    throw new Error('Éléments de la demande introuvables')
  }

  // Demande d'autorisation ou invite d'un mot de passe affichée.
  let shown:
    | { type: 'permission'; prompt: PermissionPromptState }
    | { type: 'password'; prompt: PasswordPromptState }
    | null = null
  let openId = 0
  let isOpen = false
  // Moment à partir duquel un clic compte.
  let armedAt = 0

  // Libellés et réponses des trois boutons.
  const setButtons = (choices: readonly { answer: string; label: string }[]): void => {
    buttons.forEach((button, index) => {
      const choice = choices[index]
      button.dataset['answer'] = choice?.answer ?? ''
      button.textContent = choice?.label ?? ''
    })
  }

  const open = (
    request: Extract<PermissionPromptRequest, { type: 'open' | 'openPassword' }>
  ): void => {
    isOpen = true
    openId = request.openId
    const [neverButton, laterButton, mainButton] = buttons
    if (request.type === 'open') {
      const { prompt } = request
      shown = { type: 'permission', prompt }
      const [firstKind = 'camera'] = prompt.kinds
      setIcon(icon, KIND_ICONS[firstKind])
      // Le nom du site vient du main (son origine) : jamais interprété comme du HTML.
      site.textContent = prompt.site
      site.title = prompt.site
      action.textContent = describe(prompt)
      action.title = ''
      setButtons(PERMISSION_BUTTONS)
      dismiss.title = 'Ignorer (refusé cette fois, le site pourra redemander)'
      dismiss.setAttribute('aria-label', 'Ignorer')
      // Fenêtre privée : rien n'est mémorisé, « Autoriser une fois » devient le
      // bouton principal.
      if (mainButton) mainButton.hidden = prompt.isPrivate
      laterButton?.classList.toggle('permission__button--primary', prompt.isPrivate)
      neverButton?.classList.remove('permission__button--quiet')
    } else {
      const { prompt } = request
      shown = { type: 'password', prompt }
      setIcon(icon, PASSWORD_ICON)
      site.textContent = prompt.isUpdate
        ? 'Mettre à jour le mot de passe ?'
        : 'Enregistrer le mot de passe ?'
      site.title = ''
      // L'identifiant et le site viennent de la page : jamais interprétés comme du HTML.
      action.textContent = `${usernameLabel(prompt.username)} sur ${prompt.site}`
      action.title = action.textContent
      setButtons(passwordButtons(prompt))
      dismiss.title = 'Pas maintenant'
      dismiss.setAttribute('aria-label', 'Pas maintenant')
      if (mainButton) mainButton.hidden = false
      laterButton?.classList.remove('permission__button--primary')
      // « Jamais pour ce site » reste discret.
      neverButton?.classList.add('permission__button--quiet')
    }
    // Une demande qui revient avec son onglet a déjà été vue : pas de délai.
    armedAt = request.animate ? performance.now() + ARM_DELAY_MS : 0
    root.classList.remove('is-closing')
    // L'animation d'apparition repart du début. (Lire la taille force le
    // navigateur à prendre en compte le retrait de la classe.)
    root.classList.remove('is-open', 'is-entering')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    if (request.animate) root.classList.add('is-entering')
  }

  // Comme la barre de recherche : la demande s'efface (en fondu si animate),
  // puis le main est prévenu et masque la vue.
  const close = (animate: boolean): void => {
    if (!isOpen) return
    isOpen = false
    shown = null
    const closingId = openId
    const clear = (): void => {
      // Une autre demande s'affiche entre-temps : on la laisse.
      if (isOpen) return
      root.classList.remove('is-open', 'is-entering', 'is-closing')
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!isOpen) permissionPrompt.hidden(closingId)
        })
      })
    }
    if (!animate) {
      clear()
      return
    }
    root.classList.remove('is-entering')
    root.classList.add('is-closing')
    // Sans animation (mouvements réduits), la liste est vide : effacement immédiat.
    void Promise.all(card.getAnimations().map((animation) => animation.finished))
      .catch(() => undefined)
      .then(clear)
  }

  // Réponse donnée par un bouton (data-answer), ou par × et Échap (« dismiss »).
  const answer = (value: string | undefined): void => {
    if (shown?.type === 'permission' && isPermissionAnswer(value)) {
      commands.run('permissions.answer', { id: shown.prompt.id, answer: value })
    } else if (shown?.type === 'password') {
      const given = value === 'dismiss' ? 'later' : value
      if (isPasswordPromptAnswer(given)) {
        commands.run('passwords.answer', { id: shown.prompt.id, answer: given })
      }
    }
  }

  card.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || performance.now() < armedAt) return
    answer(event.target.closest<HTMLElement>('[data-answer]')?.dataset['answer'])
  })

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    answer('dismiss')
  })

  permissionPrompt.onRequest((request) => {
    if (request.type === 'close') close(request.animate)
    else open(request)
  })
}

setupPermissionPrompt()
