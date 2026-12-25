// Page d'erreur (PLU-74) : point d'entrée de error.html, posée par le main sur
// une page qui ne s'affiche pas (src/main/page-errors.ts). Elle ne fait
// qu'afficher : chaque bouton lance une commande du registre, qui agit sur la
// page affichée (un clic dans la page d'erreur en fait l'onglet actif).
// - erreur : titre, explication, un ou deux boutons, et sous « Détails » le
//   code de Chromium (plus, pour un certificat invalide, « Continuer vers ce
//   site (dangereux) ») ;
// - page qui ne répond plus : un bandeau « Cette page ne répond pas ·
//   Attendre · Recharger ».
//
// Derrière l'erreur, un bout de ciel (PLU-125, error-sky.ts) : la plume y joue
// ce qui est arrivé à la page, à la place de l'icône. Le message ne l'attend
// jamais. Pas de décor pour le bandeau.

import type { ErrorPageRequest } from '../shared/ipc'
import {
  errorHost,
  pageErrorText,
  UNRESPONSIVE_TEXT,
  type PageErrorAction,
  type PageErrorCommand,
  type PageErrorKind,
  type PageErrorView
} from '../shared/page-errors'
import { commandTitle } from './commands'
import type { TextBox } from './day-opening-cloud'
import type { Point } from './day-opening-math'
import { readPalette } from './day-opening-palette'
import { createErrorSky, ERROR_REST_S, hasErrorScene, SPOT } from './error-sky'
import { cardSpace, setupStage, textBox } from './sky-stage'

interface ErrorLayout {
  kind: PageErrorKind
  width: number
  height: number
  isSmall: boolean
  spot: Point
  texts: TextBox[]
}

function setupErrorPage(): void {
  const { commands, errorPage } = window.plume

  const error = document.querySelector<HTMLElement>('#error')
  const canvas = document.querySelector<HTMLCanvasElement>('.error-sky')
  const content = document.querySelector<HTMLElement>('.error__content')
  const scenePlace = document.querySelector<HTMLElement>('.error__scene')
  const icon = document.querySelector<HTMLElement>('.error__icon')
  const title = document.querySelector<HTMLElement>('.error__title')
  const message = document.querySelector<HTMLElement>('.error__message')
  const buttons = document.querySelector<HTMLElement>('.error__actions')
  const primary = document.querySelector<HTMLButtonElement>('[data-slot="primary"]')
  const secondary = document.querySelector<HTMLButtonElement>('[data-slot="secondary"]')
  const details = document.querySelector<HTMLDetailsElement>('.error__details')
  const code = document.querySelector<HTMLElement>('.error__code')
  const proceed = document.querySelector<HTMLButtonElement>('.error__proceed')
  const banner = document.querySelector<HTMLElement>('#banner')
  const bannerText = document.querySelector<HTMLElement>('.banner__text')
  const waitButton = document.querySelector<HTMLButtonElement>('[data-banner="wait"]')
  const reloadButton = document.querySelector<HTMLButtonElement>('[data-banner="reload"]')
  if (
    !error ||
    !canvas ||
    !content ||
    !scenePlace ||
    !icon ||
    !title ||
    !message ||
    !buttons ||
    !primary ||
    !secondary ||
    !details ||
    !code ||
    !proceed ||
    !banner ||
    !bannerText ||
    !waitButton ||
    !reloadButton
  ) {
    throw new Error('Éléments de la page d’erreur introuvables')
  }

  // Commande de chaque bouton d'erreur, selon l'erreur affichée.
  const actions = new Map<HTMLButtonElement, PageErrorCommand>()

  const setButton = (button: HTMLButtonElement, action: PageErrorAction | null): void => {
    button.hidden = action === null
    if (!action) {
      actions.delete(button)
      return
    }
    actions.set(button, action.command)
    button.textContent = action.label
    // Infobulle : le nom de la commande et son raccourci (« Recharger la page (Ctrl+R) »).
    button.title = commandTitle(action.command)
  }

  for (const button of [primary, secondary]) {
    button.addEventListener('click', () => {
      const command = actions.get(button)
      if (command) commands.run(command)
    })
  }

  proceed.textContent = 'Continuer vers ce site (dangereux)'
  proceed.addEventListener('click', () => {
    commands.run('page.proceedUnsafe')
  })

  bannerText.textContent = UNRESPONSIVE_TEXT
  waitButton.title = commandTitle('page.waitUnresponsive')
  reloadButton.title = commandTitle('navigation.reload')
  waitButton.addEventListener('click', () => {
    commands.run('page.waitUnresponsive')
  })
  reloadButton.addEventListener('click', () => {
    commands.run('navigation.reload')
  })

  // Échap ferme l'aperçu d'un lien, même sur sa page d'erreur ; sur un onglet,
  // la commande ne fait rien.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.ctrlKey || event.shiftKey || event.altKey) return
    commands.run('preview.close')
  })

  // ----- Le décor -----

  let shownKind: PageErrorKind = 'other'

  // Choisit ce que la carte a la place de montrer, puis relève où sont les
  // textes : rien ne passe derrière eux.
  const measure = (isNight: boolean): ErrorLayout | null => {
    const { clientWidth: width, clientHeight: height } = document.documentElement
    const space = cardSpace(width, height)
    let hasScene = space === 'full' && hasErrorScene(shownKind)
    error.classList.toggle('has-sky', space !== 'none')
    error.classList.toggle('has-scene', hasScene)
    // Le message ne tient plus (carte basse, détails ouverts) : il défilerait
    // sans la scène, dessinée derrière lui. L'icône reprend sa place.
    if (hasScene && error.scrollHeight > error.clientHeight) {
      hasScene = false
      error.classList.remove('has-scene')
    }
    canvas.dataset['ciel'] = isNight ? 'nuit' : 'aube'
    if (space === 'none') return null
    const contentBox = textBox(content, error)
    const bottom = hasScene ? textBox(scenePlace, error).bottom : contentBox.bottom
    return {
      kind: shownKind,
      width,
      height,
      isSmall: space === 'small',
      spot: [contentBox.left + SPOT.x, bottom - SPOT.y],
      texts: [icon, title, message, buttons, details]
        .filter((element) => element.offsetHeight > 0)
        .map((element) => textBox(element, error))
    }
  }

  const stage = setupStage<ErrorLayout>({
    canvas,
    watched: [content],
    measure,
    restTime: ERROR_REST_S,
    windowControls: window.plume.windowControls,
    isTextFirst: true,
    build: (layout, { isNight, ...view }) =>
      createErrorSky(canvas, { ...layout, ...view, palette: readPalette(canvas, isNight) })
  })

  // Affiche une erreur. La même page d'erreur peut passer d'une erreur à une
  // autre (Recharger qui échoue autrement) : seule une nouvelle erreur rejoue
  // l'apparition, et les détails se replient.
  let shownKey = ''
  const showError = (view: PageErrorView): void => {
    const { kind, url } = view.error
    const text = pageErrorText(kind, errorHost(url))
    document.body.dataset['mode'] = 'error'
    error.dataset['kind'] = kind
    title.textContent = text.title
    message.textContent = text.message
    setButton(primary, view.primary)
    setButton(secondary, view.secondary)
    details.hidden = view.error.code === null && !view.canProceed
    code.textContent = view.error.code ?? ''
    proceed.hidden = !view.canProceed
    banner.hidden = true
    error.hidden = false
    const key = `${kind} ${url}`
    if (key !== shownKey) {
      shownKey = key
      details.open = false
      error.classList.remove('is-entering')
      error.getBoundingClientRect()
      error.classList.add('is-entering')
      shownKind = kind
      stage.play()
    }
  }

  const showBanner = (): void => {
    shownKey = ''
    document.body.dataset['mode'] = 'banner'
    stage.clear()
    error.hidden = true
    if (!banner.hidden) return
    banner.hidden = false
    banner.classList.remove('is-entering')
    banner.getBoundingClientRect()
    banner.classList.add('is-entering')
  }

  errorPage.onRequest((request: ErrorPageRequest) => {
    if (request.type === 'error') showError(request.view)
    else showBanner()
  })
}

setupErrorPage()
