// Voile de l'aperçu d'un lien : point d'entrée de preview.html, affiché par le
// main dans sa propre vue, sur la zone des pages. Il assombrit les pages, fait
// apparaître la carte de l'aperçu, puis prévient le main, qui y pose la page
// du lien. Il ne fait qu'afficher : fermer l'aperçu ou le garder en onglet
// passe par les commandes (preview.close, preview.openInTab).
// - clic à côté de la carte, Échap : fermer ;
// - boutons au-dessus de la carte : ouvrir dans un onglet, fermer.
//
// Mouvement (PLU-84, docs/DA.md) : ouverte d'un clic sur un lien, la carte
// sort du point du clic et y retourne à la fermeture, avec la capture de la
// page ; ouverte dans un onglet, la capture s'étend jusqu'à la zone des
// pages, où le main pose l'onglet. En mouvements réduits, des fondus.

import { COMMANDS } from '../shared/commands'
import type { Bounds } from '../shared/layout'
import type { PreviewRequest } from '../shared/ipc'
import type { Point } from '../shared/motion-origin'
import { labelButton } from './commands'
import { createFeather } from './feather'
import { followPageCorners } from './page-corners'

// Attend deux images : ce qui vient de changer est dessiné à l'écran.
function nextFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve()
      })
    })
  })
}

type Phase = 'closed' | 'open' | 'leaving' | 'expanded'

function setupPreview(): void {
  const { commands, preview } = window.plume

  const root = document.querySelector<HTMLElement>('#preview')
  const card = document.querySelector<HTMLElement>('.preview__card')
  const domain = document.querySelector<HTMLElement>('.preview__domain')
  const image = document.querySelector<HTMLImageElement>('.preview__image')
  const openInTabButton = document.querySelector<HTMLButtonElement>('[data-preview="open-in-tab"]')
  document.querySelector('.preview__loader')?.append(createFeather('feather--loading'))
  const closeButton = document.querySelector<HTMLButtonElement>('[data-preview="close"]')
  if (!root || !card || !domain || !image || !openInTabButton || !closeButton) {
    throw new Error("Éléments de l'aperçu introuvables")
  }
  // Libellés et infobulles tirés du registre de commandes. Échap n'est pas
  // un raccourci du registre (src/shared/commands.ts) : on l'ajoute à la main.
  labelButton(openInTabButton, 'preview.openInTab')
  labelButton(closeButton, 'preview.close')
  closeButton.title = `${COMMANDS['preview.close'].label} (Échap)`

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const token = (name: string): string =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  // Jeton de durée (« 260ms »), de longueur ou de taille, en nombre.
  const tokenNumber = (name: string): number => Number.parseFloat(token(name)) || 0

  // Numéro de l'ouverture en cours, rappelé au main.
  let openId = 0
  // open : l'aperçu est affiché ; leaving : il part (fermé, ou ouvert dans
  // un onglet) ; expanded : sa carte couvre la zone des pages, le main y
  // pose l'onglet puis demande la fermeture ; closed : le voile est effacé.
  let phase: Phase = 'closed'
  // La phase, relue après une attente (await) : elle a pu changer entre-temps.
  const isPhase = (expected: Phase): boolean => phase === expected
  // Point du clic sur le lien, d'où la carte est sortie.
  let origin: Point | null = null
  let cardBounds: Bounds = { x: 0, y: 0, width: 0, height: 0 }
  let imageUrl: string | null = null
  // Animations du voile et des boutons pendant l'ouverture dans un onglet,
  // gardées jusqu'à l'effacement du voile.
  let veilAnimations: Animation[] = []

  // La carte et ses boutons se placent d'après l'emplacement envoyé par le
  // main, celui où il pose la page du lien.
  const placeCard = (bounds: Bounds): void => {
    cardBounds = bounds
    const { x, y, width, height } = bounds
    root.style.setProperty('--card-x', `${String(x)}px`)
    root.style.setProperty('--card-y', `${String(y)}px`)
    root.style.setProperty('--card-width', `${String(width)}px`)
    root.style.setProperty('--card-height', `${String(height)}px`)
  }

  // Fin des apparitions et disparitions en cours (aucune avec les mouvements
  // réduits). L'indicateur de chargement, qui tourne sans fin, n'est pas attendu.
  const animationsFinished = (): Promise<unknown> =>
    Promise.all(
      root
        .getAnimations({ subtree: true })
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished)
    ).catch(() => undefined)

  const stopCard = (): void => {
    for (const animation of card.getAnimations()) animation.cancel()
    card.style.transformOrigin = ''
  }

  const stopAll = (): void => {
    stopCard()
    for (const animation of veilAnimations) animation.cancel()
    veilAnimations = []
  }

  // Transformation qui pose la carte, petite, sur le point du clic.
  const atLink = (point: Point): string => {
    const x = point.x - (cardBounds.x + cardBounds.width / 2)
    const y = point.y - (cardBounds.y + cardBounds.height / 2)
    const scale = String(tokenNumber('--preview-link-enter-scale') || 1)
    return `translate(${String(x)}px, ${String(y)}px) scale(${scale})`
  }

  // Capture de la page, décodée avant d'être montrée sur la carte.
  const setImage = async (bytes: Uint8Array): Promise<void> => {
    if (imageUrl) URL.revokeObjectURL(imageUrl)
    imageUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }))
    image.src = imageUrl
    root.classList.add('has-image')
    await image.decode().catch(() => undefined)
  }

  const open = (request: Extract<PreviewRequest, { type: 'open' }>): void => {
    phase = 'open'
    openId = request.openId
    origin = request.origin
    const openingId = openId
    domain.textContent = request.domain
    placeCard(request.card)
    stopAll()
    root.classList.remove('has-image')
    // L'animation d'apparition repart du début. (Lire la taille force le
    // navigateur à prendre en compte le retrait des classes.)
    root.classList.remove('is-open', 'is-entering', 'is-closing', 'is-from-link')
    root.getBoundingClientRect()
    const fromLink = origin !== null && !reducedMotion.matches
    root.classList.toggle('is-from-link', fromLink)
    root.classList.add('is-open', 'is-entering')
    // Elle sort du lien cliqué : petite sur le point du clic, puis à sa place.
    if (fromLink && origin) {
      card.animate(
        [
          { opacity: 0, transform: atLink(origin) },
          { opacity: 1, offset: 0.3 },
          { opacity: 1, transform: 'none' }
        ],
        { duration: tokenNumber('--duree-moyen'), easing: token('--ease-pose') }
      )
    }
    // La carte est apparue : le main peut y poser la page.
    void animationsFinished().then(() => {
      if (phase === 'open' && openId === openingId) preview.revealed(openingId)
    })
  }

  // Le voile est effacé, puis le main est prévenu et le masque. L'image
  // gardée par la vue masquée est ainsi vide, et l'ancien aperçu ne
  // réapparaît pas à la prochaine ouverture.
  const clear = async (closingId: number): Promise<void> => {
    await nextFrames()
    if (phase === 'open' || openId !== closingId) return
    phase = 'closed'
    root.classList.remove('is-open', 'is-entering', 'is-closing', 'is-from-link', 'has-image')
    stopAll()
    domain.textContent = ''
    image.removeAttribute('src')
    if (imageUrl) URL.revokeObjectURL(imageUrl)
    imageUrl = null
    await nextFrames()
    if (isPhase('closed') && openId === closingId) preview.hidden(closingId)
  }

  // Le voile s'efface en fondu. Avec la capture de la page, la carte
  // retourne au lien (ou se replie sur place) : le main retire la page dès
  // la capture posée (covered).
  const close = async (request: Extract<PreviewRequest, { type: 'close' }>): Promise<void> => {
    const closingId = openId
    // Ouvert dans un onglet : l'onglet est posé, le voile s'efface d'un coup.
    if (phase === 'expanded') {
      void clear(closingId)
      return
    }
    if (phase !== 'open') return
    phase = 'leaving'
    if (request.image) {
      await setImage(request.image)
      await nextFrames()
      if (!isPhase('leaving') || openId !== closingId) return
      preview.covered(closingId)
    }
    root.classList.remove('is-entering')
    root.classList.add('is-closing')
    if (request.image) {
      const from = getComputedStyle(card).transform
      stopCard()
      const start = { opacity: 1, transform: from === 'none' ? 'none' : from }
      // Elle retourne au lien et ne s'efface qu'en y arrivant ; sans lien,
      // elle se replie sur place en s'effaçant.
      const keyframes =
        request.origin && !reducedMotion.matches
          ? [start, { opacity: 1, offset: 0.7 }, { opacity: 0, transform: atLink(request.origin) }]
          : [start, { opacity: 0, transform: `scale(${token('--preview-enter-scale') || '1'})` }]
      card.animate(keyframes, {
        duration: tokenNumber('--duree-moyen-sortie'),
        easing: token('--ease-envol'),
        fill: 'forwards'
      })
    }
    await animationsFinished()
    if (isPhase('leaving') && openId === closingId) void clear(closingId)
  }

  // « Ouvrir dans un onglet » : la capture de la page prend sa place sur la
  // carte (covered : le main crée l'onglet, caché), puis la carte s'étend
  // jusqu'à la zone des pages en prenant leurs coins, et le voile s'efface ;
  // le main montre alors l'onglet (revealed) et demande la fermeture.
  const expand = async (bytes: Uint8Array): Promise<void> => {
    if (phase !== 'open') return
    phase = 'leaving'
    const expandingId = openId
    await setImage(bytes)
    await nextFrames()
    if (!isPhase('leaving') || openId !== expandingId) return
    preview.covered(expandingId)
    root.classList.remove('is-entering')
    stopCard()
    const duration = tokenNumber('--duree-moyen')
    const easing = token('--ease-pose')
    const { x, y, width, height } = cardBounds
    const scaleX = width > 0 ? root.clientWidth / width : 1
    const scaleY = height > 0 ? root.clientHeight / height : 1
    // Rayon des pages, divisé par l'échelle : il reste celui des pages une
    // fois la carte étendue.
    const radius = tokenNumber('--content-radius')
    const full = {
      transform: `translate(${String(-x)}px, ${String(-y)}px) scale(${String(scaleX)}, ${String(scaleY)})`,
      borderRadius: `${String(radius / scaleX)}px / ${String(radius / scaleY)}px`
    }
    card.style.transformOrigin = '0 0'
    // En mouvements réduits, la carte reste en place : le voile s'efface
    // autour d'elle, puis l'onglet apparaît.
    const grow = reducedMotion.matches
      ? card.animate([{ opacity: 1 }, { opacity: 1 }], { duration })
      : card.animate([{ transform: 'none' }, full], { duration, easing, fill: 'forwards' })
    // Le voile et les boutons s'effacent pendant ce temps.
    const fade = [{ opacity: 1 }, { opacity: 0 }]
    const timing: KeyframeAnimationOptions = { duration, easing, fill: 'forwards' }
    veilAnimations = [root.animate(fade, { ...timing, pseudoElement: '::before' })]
    const actions = document.querySelector<HTMLElement>('.preview__actions')
    if (actions) veilAnimations.push(actions.animate(fade, timing))
    await Promise.all([grow, ...veilAnimations].map((animation) => animation.finished)).catch(
      () => undefined
    )
    if (!isPhase('leaving') || openId !== expandingId) return
    phase = 'expanded'
    preview.revealed(expandingId)
  }

  // Un clic sur le voile, à côté de la carte, ferme l'aperçu.
  root.addEventListener('click', (event) => {
    if (event.target === root && phase === 'open') commands.run('preview.close')
  })

  // Le voile a le clavier tant que la page n'est pas posée sur la carte.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || phase !== 'open') return
    event.preventDefault()
    commands.run('preview.close')
  })

  // Les boutons agissent sans garder le clavier : il va ensuite à la page.
  for (const button of [openInTabButton, closeButton]) {
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
  }
  openInTabButton.addEventListener('click', () => {
    commands.run('preview.openInTab')
  })
  closeButton.addEventListener('click', () => {
    commands.run('preview.close')
  })

  preview.onRequest((request) => {
    switch (request.type) {
      case 'open':
        open(request)
        break
      case 'layout':
        placeCard(request.card)
        break
      case 'close':
        void close(request)
        break
      case 'expand':
        void expand(request.image)
        break
    }
  })
}

setupPreview()
followPageCorners()
