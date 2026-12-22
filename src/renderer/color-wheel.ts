// Cercle de couleurs (PLU-118) : point d'entrée de color-wheel.html, affiché
// par le main dans sa propre vue, au-dessus des pages (case « Personnalisée… »
// des couleurs de la palette, commandes « Couleur personnalisée… »). On y crée
// la couleur d'un espace ou d'un profil en déplaçant une pastille :
// - souris, pavé tactile, doigt : glisser, ou cliquer où l'on veut ;
// - ← → : la teinte ; ↑ ↓ : l'intensité ; avec Maj, d'un plus grand pas ;
// - Entrée ou un clic à côté : garder la couleur ; Échap : rendre celle d'avant.
// Le dessin et les mouvements sont dans color-wheel-scene.ts.
//
// La fenêtre montre la couleur en direct : le même aperçu que la grille de la
// palette (color-grid.ts), sans rien enregistrer avant « Choisir ».

import {
  customColor,
  isSameColor,
  tintOf,
  wheelPlace,
  type CustomColor,
  type TintColor
} from '../shared/custom-color'
import type { ColorWheelRequest, FrameState, PanelRequest } from '../shared/ipc'
import type { Point } from '../shared/motion-origin'
import { createColorPreview } from './color-grid'
import { describeColor, moveByKey } from './color-wheel-math'
import { createWheelScene } from './color-wheel-scene'
import { cancelExit, playExit, setOrigin } from './panel-exit'

function setupColorWheel(): void {
  const { commands, frame, panel: wheelPanel } = window.plume
  const root = document.querySelector<HTMLElement>('#color-wheel')
  const panel = document.querySelector<HTMLElement>('.wheel__panel')
  const disc = document.querySelector<HTMLCanvasElement>('.wheel__disc')
  const live = document.querySelector<HTMLCanvasElement>('.wheel__live')
  const surface = document.querySelector<HTMLElement>('.wheel__surface')
  const recent = document.querySelector<HTMLElement>('.wheel__recent')
  const target = document.querySelector<HTMLElement>('.wheel__target')
  const value = document.querySelector<HTMLElement>('.wheel__value')
  const minis = document.querySelector<HTMLElement>('.wheel__minis')
  const lightMini = document.querySelector<HTMLElement>('.mini--light')
  const darkMini = document.querySelector<HTMLElement>('.mini--dark')
  if (
    !root ||
    !panel ||
    !disc ||
    !live ||
    !surface ||
    !recent ||
    !target ||
    !value ||
    !minis ||
    !lightMini ||
    !darkMini
  ) {
    throw new Error('Éléments du cercle de couleurs introuvables')
  }
  const scene = createWheelScene(disc, live)
  const preview = createColorPreview(commands)

  let isOpen = false
  let openId = 0
  // Pointeur qui déplace la pastille.
  let dragId: number | null = null
  // Espace ou profil à colorer, et sa couleur enregistrée.
  let request: ColorWheelRequest | null = null
  let color: TintColor = 'gray'
  // Place de la couleur sur le cercle : au centre, la teinte est gardée pour
  // le clavier, qui repart ainsi dans la même direction.
  let place: CustomColor = customColor(0, 0)

  // Montre la couleur partout, sauf sur le disque (scene s'en charge) : cadre
  // de la fenêtre, miniatures, texte.
  const show = (next: TintColor): void => {
    if (!request) return
    color = next
    place = wheelPlace(next)
    preview.show(
      request.target === 'space' ? 'space.previewColor' : 'profile.previewColor',
      isSameColor(next, request.color) ? null : next
    )
    const tint = tintOf(next)
    // La couleur d'un profil est celle de sa pastille : le cadre, lui, garde
    // la couleur de l'espace.
    const mini = request.target === 'space' ? tint : tintOf(request.frame)
    lightMini.style.setProperty('--mini-frame', mini.light)
    darkMini.style.setProperty('--mini-frame', mini.dark)
    minis.style.setProperty('--mini-swatch', tint.swatch)
    const description = describeColor(place)
    // Une couleur prête garde son nom : « Jade ».
    value.textContent = typeof next === 'string' ? tint.name : description
    surface.setAttribute('aria-valuenow', String(place.hue))
    surface.setAttribute(
      'aria-valuetext',
      typeof next === 'string' ? `${tint.name}. ${description}` : description
    )
  }

  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    // Échap pendant un glissement : la prochaine ouverture repart de zéro.
    dragId = null
    surface.classList.remove('is-dragging')
    root.classList.remove('is-open')
    const closingId = openId
    playExit(
      root,
      () => !isOpen,
      () => {
        wheelPanel.close(closingId)
      },
      () => {
        scene.close()
      }
    )
  }

  // Le cadre revient en fondu à la couleur d'avant.
  const cancel = (): void => {
    if (!isOpen) return
    preview.stop()
    close()
  }

  // La commande enregistre la couleur et arrête l'aperçu elle-même : le cadre
  // ne repasse pas par l'ancienne.
  const choose = (): void => {
    if (!isOpen || !request) return
    preview.keep()
    close()
    commands.run(request.target === 'space' ? 'space.setColor' : 'profile.setColor', {
      id: request.id,
      color
    })
  }

  const renderRecent = (colors: readonly CustomColor[]): void => {
    recent.hidden = colors.length === 0
    recent.replaceChildren(
      ...colors.map((item) => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'wheel__recent-color'
        button.style.setProperty('--swatch', tintOf(item).swatch)
        button.title = describeColor(item)
        button.setAttribute('aria-label', button.title)
        button.addEventListener('click', () => {
          if (!isOpen) return
          scene.moveTo(item)
          show(item)
        })
        return button
      })
    )
  }

  const open = (next: Extract<PanelRequest, { type: 'open' }>): void => {
    preview.stop()
    openId = next.openId
    request = next.wheel
    isOpen = true
    if (!request) {
      close()
      return
    }
    target.textContent = `${request.target === 'space' ? 'Espace' : 'Profil'} « ${request.name} »`
    renderRecent(request.recent)
    show(request.color)
    // L'animation d'ouverture repart du début, même si le panneau était déjà
    // ouvert. (Lire la taille force le navigateur à prendre en compte le
    // retrait de la classe.)
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    setOrigin(panel, next.origin)
    surface.classList.remove('is-keyboard')
    scene.open(request.color)
    surface.focus()
  }

  // Point de la souris, depuis le centre du disque.
  const pointOf = (event: PointerEvent): Point => {
    const { left, top, width, height } = surface.getBoundingClientRect()
    return { x: event.clientX - left - width / 2, y: event.clientY - top - height / 2 }
  }

  surface.addEventListener('pointerdown', (event) => {
    if (!isOpen || event.button !== 0 || dragId !== null) return
    dragId = event.pointerId
    surface.classList.remove('is-keyboard')
    surface.setPointerCapture(event.pointerId)
    surface.classList.add('is-dragging')
    show(scene.drag(pointOf(event)))
  })
  surface.addEventListener('pointermove', (event) => {
    if (event.pointerId === dragId && isOpen) show(scene.drag(pointOf(event)))
  })
  const endDrag = (event: PointerEvent): void => {
    if (event.pointerId !== dragId) return
    dragId = null
    surface.classList.remove('is-dragging')
    const released = scene.release()
    if (isOpen) show(released)
  }
  surface.addEventListener('pointerup', endDrag)
  surface.addEventListener('lostpointercapture', endDrag)

  // Les pastilles suivent le pointeur des yeux, même hors du disque.
  document.addEventListener('pointermove', (event) => {
    if (isOpen) scene.lookAt(pointOf(event))
  })
  document.documentElement.addEventListener('pointerleave', () => {
    scene.lookAt(null)
  })

  document.addEventListener('keydown', (event) => {
    if (!isOpen || event.ctrlKey || event.altKey || event.metaKey) return
    if (event.key === 'Tab') surface.classList.add('is-keyboard')
    // Un bouton choisi au clavier garde Entrée pour lui.
    const isOnButton = event.target instanceof HTMLButtonElement
    if (event.key === 'Escape') cancel()
    else if (event.key === 'Enter' && !isOnButton) choose()
    else {
      if (dragId !== null) return
      const next = moveByKey(place, event.key, event.shiftKey)
      if (!next) return
      surface.classList.add('is-keyboard')
      scene.moveTo(next)
      show(next)
    }
    event.preventDefault()
  })

  for (const button of document.querySelectorAll<HTMLElement>('[data-action]')) {
    button.addEventListener('click', () => {
      if (button.dataset['action'] === 'choose') choose()
      else cancel()
    })
  }

  // Un clic à côté du panneau garde la couleur.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !panel.contains(event.target)) choose()
  })

  // Le main ferme le panneau (Ctrl+K, un autre panneau…) : rien n'a été
  // choisi, la couleur d'avant revient.
  wheelPanel.onRequest((next) => {
    if (next.type === 'open') open(next)
    else cancel()
  })

  // La fenêtre passe à un autre espace ou à un autre profil (Ctrl+2…) : le
  // cercle, qui montre l'ancien, se ferme.
  frame.onStateChange((state: FrameState) => {
    if (!isOpen || !request) return
    const shown = request.target === 'space' ? state.activeSpaceId : state.activeProfileId
    if (shown !== request.id) cancel()
  })
}

setupColorWheel()
