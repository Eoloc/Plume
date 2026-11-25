// Demande d'autorisation d'un site : point d'entrée de permission.html,
// affichée par le main dans sa propre vue, en haut à gauche de la page. Elle
// ne fait qu'afficher la demande et transmettre la réponse (commande
// permissions.answer) : autoriser une fois, toujours autoriser, refuser, ou
// ignorer (×, ou Échap si elle a le clavier).
// Elle ne prend jamais le clavier d'elle-même, et ignore les clics pendant un
// court instant après son apparition : un site ne peut pas faire cliquer
// l'utilisateur dessus par surprise.

import type { PermissionPromptRequest } from '../shared/ipc'
import {
  permissionAction,
  type PermissionAnswer,
  type PermissionKind,
  type PermissionPromptState
} from '../shared/permissions'

// Délai pendant lequel les boutons ignorent les clics, après l'apparition.
const ARM_DELAY_MS = 500

// Icônes Segoe Fluent Icons de chaque autorisation.
const KIND_ICONS: Readonly<Record<PermissionKind, string>> = {
  camera: '',
  microphone: '',
  geolocation: '',
  notifications: '',
  clipboard: '',
  openExternal: ''
}

function isAnswer(value: unknown): value is PermissionAnswer {
  return value === 'once' || value === 'always' || value === 'deny' || value === 'dismiss'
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
  const onceButton = document.querySelector<HTMLElement>('[data-answer="once"]')
  const alwaysButton = document.querySelector<HTMLElement>('[data-answer="always"]')
  if (!root || !card || !icon || !site || !action || !onceButton || !alwaysButton) {
    throw new Error('Éléments de la demande introuvables')
  }

  let prompt: PermissionPromptState | null = null
  let openId = 0
  let isOpen = false
  // Moment à partir duquel un clic compte.
  let armedAt = 0

  const open = (request: Extract<PermissionPromptRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    prompt = request.prompt
    const [firstKind = 'camera'] = prompt.kinds
    icon.textContent = KIND_ICONS[firstKind]
    // Le nom du site vient du main (son origine) : jamais interprété comme du HTML.
    site.textContent = prompt.site
    site.title = prompt.site
    action.textContent = describe(prompt)
    // Fenêtre privée : rien n'est mémorisé, « Autoriser une fois » devient le
    // bouton principal.
    alwaysButton.hidden = prompt.isPrivate
    onceButton.classList.toggle('permission__button--primary', prompt.isPrivate)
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
    prompt = null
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

  const answer = (value: PermissionAnswer): void => {
    if (!prompt) return
    commands.run('permissions.answer', { id: prompt.id, answer: value })
  }

  card.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || performance.now() < armedAt) return
    const value = event.target.closest<HTMLElement>('[data-answer]')?.dataset['answer']
    if (isAnswer(value)) answer(value)
  })

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    answer('dismiss')
  })

  permissionPrompt.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close(request.animate)
  })
}

setupPermissionPrompt()
