// Voile des pages de la vue partagée (PLU-84) : point d'entrée de
// page-motion.html, affiché par le main dans sa propre vue, sur la zone des
// pages. Il ne fait que dessiner les captures des pages qui changent de
// place (src/main/page-motion.ts, src/shared/page-motion.ts) :
// - start : chaque capture est posée exactement sur sa page, puis le main
//   est prévenu (covered) : il pose les pages à leur nouvelle place, cachées ;
// - play : les captures y vont (move : elle glisse ; resize : le cadre qui
//   la découpe passe d'une place à l'autre ; enter : elle arrive du bord ;
//   leave : elle s'efface), puis le main est prévenu (done) et réaffiche les
//   pages dessous ;
// - clear : les captures s'effacent d'un coup, le main masque le voile
//   (hidden) ; cancel : de même, sans attendre.
// Les durées et les courbes viennent des jetons de tokens.css.

import type { PageMotionRequest } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import type { PageMotionCard } from '../shared/page-motion'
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

function px(value: number): string {
  return `${String(value)}px`
}

function place(element: HTMLElement, { x, y, width, height }: Bounds): void {
  element.style.left = px(x)
  element.style.top = px(y)
  element.style.width = px(width)
  element.style.height = px(height)
}

function union(a: Bounds, b: Bounds): Bounds {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y
  }
}

// Cadre qui ne laisse voir que `rect` d'une carte posée sur `box`, aux
// coins arrondis des pages.
function clipTo(rect: Bounds, box: Bounds, radius: number): string {
  const top = rect.y - box.y
  const left = rect.x - box.x
  const right = box.x + box.width - (rect.x + rect.width)
  const bottom = box.y + box.height - (rect.y + rect.height)
  return `inset(${px(top)} ${px(right)} ${px(bottom)} ${px(left)} round ${px(radius)})`
}

// Carte dessinée, et ce qu'elle fera à « play ».
interface Card {
  element: HTMLElement
  play: () => Animation
}

function setupPageMotion(): void {
  const { pageMotion } = window.plume

  const root = document.querySelector<HTMLElement>('#page-motion')
  if (!root) throw new Error('Voile des pages introuvable')

  const token = (name: string): string =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  // Jeton de durée (« 420ms ») ou de longueur (« 8px »), en nombre.
  const tokenNumber = (name: string): number => Number.parseFloat(token(name)) || 0

  // Numéro de la demande en cours, rappelé au main.
  let currentId = 0
  let cards: Card[] = []
  let imageUrls: string[] = []

  const reset = (): void => {
    for (const { element } of cards) {
      for (const animation of element.getAnimations({ subtree: true })) animation.cancel()
    }
    cards = []
    root.replaceChildren()
    for (const url of imageUrls) URL.revokeObjectURL(url)
    imageUrls = []
  }

  // Capture d'une page, décodée avant d'être montrée.
  const createImage = async (bytes: Uint8Array): Promise<HTMLImageElement> => {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }))
    imageUrls.push(url)
    const image = document.createElement('img')
    image.className = 'page-motion__image'
    image.alt = ''
    image.src = url
    await image.decode().catch(() => undefined)
    return image
  }

  // Construit la carte d'une page, posée à son ancienne place.
  const createCard = (card: PageMotionCard, image: HTMLImageElement | null): Card => {
    const element = document.createElement('div')
    element.className = 'page-motion__card'
    const { kind, from, to } = card
    const pose = token('--ease-pose')
    const duration = tokenNumber('--duree-long')
    const fill = 'forwards'

    if (kind === 'resize') {
      // La capture reste où elle était ; le cadre passe d'une place à l'autre.
      const box = union(from, to)
      const radius = tokenNumber('--content-radius')
      element.classList.add('is-clipped')
      place(element, box)
      const surface = document.createElement('div')
      surface.className = 'page-motion__surface'
      element.append(surface)
      if (image) {
        place(image, { ...from, x: from.x - box.x, y: from.y - box.y })
        element.append(image)
      }
      const start = clipTo(from, box, radius)
      element.style.clipPath = start
      return {
        element,
        play: () =>
          element.animate([{ clipPath: start }, { clipPath: clipTo(to, box, radius) }], {
            duration,
            easing: pose,
            fill
          })
      }
    }

    const bounds = kind === 'leave' ? from : to
    place(element, bounds)
    if (image) {
      place(image, { x: 0, y: 0, width: bounds.width, height: bounds.height })
      element.append(image)
    }
    const shift = `translate(${px(from.x - to.x)}, ${px(from.y - to.y)})`
    switch (kind) {
      case 'move':
        element.style.transform = shift
        return {
          element,
          play: () =>
            element.animate([{ transform: shift }, { transform: 'none' }], {
              duration,
              easing: pose,
              fill
            })
        }
      case 'enter':
        element.style.transform = shift
        element.style.opacity = '0'
        return {
          element,
          play: () =>
            element.animate(
              [
                { transform: shift, opacity: 0 },
                { transform: 'none', opacity: 1 }
              ],
              { duration, easing: pose, fill }
            )
        }
      case 'leave':
        return {
          element,
          play: () =>
            element.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: tokenNumber('--duree-long-sortie'),
              easing: token('--ease-envol'),
              fill
            })
        }
    }
  }

  const start = async (request: Extract<PageMotionRequest, { type: 'start' }>): Promise<void> => {
    reset()
    const { id } = request
    currentId = id
    const images = await Promise.all(
      request.images.map((bytes) => (bytes ? createImage(bytes) : Promise.resolve(null)))
    )
    if (id !== currentId) return
    cards = request.cards.map((card, index) => createCard(card, images[index] ?? null))
    root.replaceChildren(...cards.map(({ element }) => element))
    await nextFrames()
    if (id === currentId) pageMotion.covered(id)
  }

  const play = async (id: number): Promise<void> => {
    if (id !== currentId) return
    const animations = cards.map((card) => card.play())
    const isComplete = await Promise.all(animations.map((animation) => animation.finished)).then(
      () => true,
      () => false
    )
    if (isComplete && id === currentId) pageMotion.done(id)
  }

  // Efface les captures, puis prévient le main, qui masque le voile.
  // Après clear, les pages ont deux images pour se dessiner sous les captures.
  const clear = async (id: number, wait: boolean): Promise<void> => {
    currentId = id
    if (wait) await nextFrames()
    if (id !== currentId) return
    reset()
    await nextFrames()
    if (id === currentId) pageMotion.hidden(id)
  }

  pageMotion.onRequest((request) => {
    switch (request.type) {
      case 'start':
        void start(request)
        break
      case 'play':
        void play(request.id)
        break
      case 'clear':
        void clear(request.id, true)
        break
      case 'cancel':
        void clear(request.id, false)
        break
    }
  })
}

setupPageMotion()
followPageCorners()
