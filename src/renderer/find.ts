// Barre de recherche dans la page : point d'entrée de find.html, affichée par
// le main dans sa propre vue, en haut à droite de la page. Elle ne fait que
// saisir et afficher : la recherche est faite par le main (commandes find.*).
// - frappe : la recherche repart du début ;
// - Entrée, Maj+Entrée (ou F3, Maj+F3) : résultat suivant, précédent ;
// - Échap : fermer.

import { COMMANDS } from '../shared/commands'
import type { FindRequest, FindResult } from '../shared/ipc'
import { labelButton } from './commands'

// « 3 sur 12 », « Aucun résultat », ou rien tant qu'aucune recherche n'a abouti.
function formatResult(text: string, result: FindResult | null): string {
  if (text === '' || result === null) return ''
  if (result.total === 0) return 'Introuvable ici'
  return `${String(result.active)} sur ${String(result.total)}`
}

function setupFind(): void {
  const { commands, find } = window.plume

  const root = document.querySelector<HTMLElement>('#find')
  const bar = document.querySelector<HTMLElement>('.find__bar')
  const input = document.querySelector<HTMLInputElement>('.find__input')
  const count = document.querySelector<HTMLElement>('.find__count')
  const previousButton = document.querySelector<HTMLButtonElement>('[data-find="previous"]')
  const nextButton = document.querySelector<HTMLButtonElement>('[data-find="next"]')
  const closeButton = document.querySelector<HTMLButtonElement>('[data-find="close"]')
  if (!root || !bar || !input || !count || !previousButton || !nextButton || !closeButton) {
    throw new Error('Éléments de la recherche introuvables')
  }
  // Libellés et infobulles tirés du registre de commandes.
  const label = COMMANDS['find.open'].label
  bar.setAttribute('aria-label', label)
  input.setAttribute('aria-label', label)
  input.placeholder = label
  labelButton(previousButton, 'find.previous')
  labelButton(nextButton, 'find.next')
  labelButton(closeButton, 'find.close')

  let result: FindResult | null = null
  // Numéro de l'ouverture en cours, rappelé au main une fois la barre effacée.
  let openId = 0
  let isOpen = false

  const render = (): void => {
    count.textContent = formatResult(input.value, result)
    count.classList.toggle('is-empty', result?.total === 0 && input.value !== '')
    const hasResults = (result?.total ?? 0) > 0
    previousButton.disabled = !hasResults
    nextButton.disabled = !hasResults
  }

  const open = (request: Extract<FindRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    input.value = request.text
    result = request.result
    render()
    root.classList.remove('is-closing')
    // L'animation d'apparition repart du début. (Lire la taille force le
    // navigateur à prendre en compte le retrait de la classe.)
    root.classList.remove('is-open', 'is-entering')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    if (request.animate) root.classList.add('is-entering')
    input.focus()
    // Le texte repris de la recherche précédente est sélectionné : il
    // suffit de taper pour le remplacer.
    if (request.animate) input.select()
  }

  // La barre s'efface (en fondu si animate), puis le main est prévenu et la
  // masque : l'image gardée par la vue masquée est ainsi vide, et l'ancien
  // contenu ne réapparaît pas à la prochaine ouverture.
  const close = (animate: boolean): void => {
    if (!isOpen) return
    isOpen = false
    const closingId = openId
    const clear = (): void => {
      // Rouverte entre-temps : on ne la ferme pas.
      if (isOpen) return
      root.classList.remove('is-open', 'is-entering', 'is-closing')
      input.value = ''
      result = null
      render()
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!isOpen) find.hidden(closingId)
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
    void Promise.all(bar.getAnimations().map((animation) => animation.finished))
      .catch(() => undefined)
      .then(clear)
  }

  // Le décompte précédent reste affiché jusqu'au nouveau (quasi immédiat) :
  // il ne clignote pas à chaque frappe.
  input.addEventListener('input', () => {
    render()
    commands.run('find.query', input.value)
  })

  input.addEventListener('keydown', (event) => {
    switch (event.key) {
      case 'Enter':
        commands.run(event.shiftKey ? 'find.previous' : 'find.next')
        break
      case 'Escape':
        commands.run('find.close')
        break
      default:
        return
    }
    event.preventDefault()
  })

  // Les boutons agissent sans prendre le clavier au champ.
  for (const button of [previousButton, nextButton, closeButton]) {
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
  }
  previousButton.addEventListener('click', () => {
    commands.run('find.previous')
  })
  nextButton.addEventListener('click', () => {
    commands.run('find.next')
  })
  closeButton.addEventListener('click', () => {
    commands.run('find.close')
  })

  find.onRequest((request) => {
    switch (request.type) {
      case 'open':
        open(request)
        break
      case 'result':
        result = request.result
        render()
        break
      case 'focus':
        input.focus()
        input.select()
        break
      case 'close':
        close(request.animate)
        break
    }
  })
}

setupFind()
