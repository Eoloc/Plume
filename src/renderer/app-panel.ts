// Voile du panneau des applications (PLU-82, PLU-131) : point d'entrée de
// app-panel.html, affiché par le main dans sa propre vue, sur la zone des
// pages. Il ne fait que dessiner la carte qui sort de l'icône Mail (ou du bord
// de la barre, pour Notes) ou y rentre (src/main/app-panel.ts) :
// - open : la carte part de l'icône, grandit jusqu'à couvrir le voile en
//   prenant les coins des pages, puis prévient le main (covered), qui pose
//   la page de l'application dessous ;
// - reveal : la page est posée, la carte s'efface en fondu ;
// - close : la capture de la page couvre d'abord tout le voile (covered :
//   le main retire la vue de l'application), puis rentre dans l'icône ;
// - une nouvelle demande pendant une animation repart de l'endroit où en
//   est la carte (docs/DA.md, règle 4).
// Les durées et les courbes viennent des jetons de tokens.css. Avec
// « Réduire les animations », la carte ne bouge plus : elle apparaît et
// disparaît en fondu, à sa place.

import { cardTransform } from '../shared/app-panel'
import type { AppId } from '../shared/apps'
import type { AppPanelRequest } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import { followPageCorners } from './page-corners'

// Position de la carte : sa transformation et le rayon de ses coins.
interface CardFrame {
  transform: string
  borderRadius: string
}

// Où en est la carte quand une nouvelle demande arrive.
interface CardState {
  frame: CardFrame
  // Part du chemin parcouru, de 0 (sur l'icône) à 1 (toute la zone).
  progress: number
  cardOpacity: number
  contentOpacity: number
}

// Une demande qui repart d'une carte presque arrivée dure au moins cette part
// de l'animation complète : assez pour être vue.
const MIN_REVERSE_PART = 0.25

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

function setupAppPanel(): void {
  const { appPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#app-panel')
  const card = document.querySelector<HTMLElement>('.app-panel__card')
  const content = document.querySelector<HTMLElement>('.app-panel__content')
  const image = document.querySelector<HTMLImageElement>('.app-panel__image')
  if (!root || !card || !content || !image) throw new Error('Éléments du panneau introuvables')

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const token = (name: string): string =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  // Jeton de durée (« 420ms ») ou de longueur (« 12px »), en nombre.
  const tokenNumber = (name: string): number => Number.parseFloat(token(name)) || 0

  // Numéro de la demande en cours, rappelé au main.
  let currentId = 0
  let imageUrl: string | null = null
  // Animations en cours de la carte et de son contenu.
  let running: Animation[] = []
  // Icône de la dernière demande : sert à mesurer où en est la carte.
  let lastIcon: Bounds = { x: 0, y: 0, width: 1, height: 1 }

  const fullFrame = (): CardFrame => ({
    transform: 'translate(0px, 0px) scale(1, 1)',
    borderRadius: `${String(tokenNumber('--content-radius'))}px`
  })

  // La carte posée sur l'icône : son rayon, divisé par l'échelle, reste
  // celui d'une icône une fois la carte réduite.
  const iconFrame = (icon: Bounds): CardFrame => {
    const { x, y, scaleX, scaleY } = cardTransform(icon, {
      width: root.clientWidth,
      height: root.clientHeight
    })
    const radius = tokenNumber('--app-panel-icon-radius')
    return {
      transform: `translate(${String(x)}px, ${String(y)}px) scale(${String(scaleX)}, ${String(scaleY)})`,
      borderRadius: `${String(radius / scaleX)}px / ${String(radius / scaleY)}px`
    }
  }

  // Arrête les animations en cours, et renvoie où en était la carte.
  const stop = (): CardState => {
    const style = getComputedStyle(card)
    const [horizontal = '0px', vertical = horizontal] = style.borderTopLeftRadius.split(' ')
    const matrix = new DOMMatrix(style.transform === 'none' ? undefined : style.transform)
    const iconScale = cardTransform(lastIcon, {
      width: root.clientWidth,
      height: root.clientHeight
    }).scaleX
    const progress = iconScale >= 1 ? 1 : (matrix.a - iconScale) / (1 - iconScale)
    const state: CardState = {
      frame: { transform: matrix.toString(), borderRadius: `${horizontal} / ${vertical}` },
      progress: Math.min(1, Math.max(0, progress)),
      cardOpacity: Number(style.opacity),
      contentOpacity: Number(getComputedStyle(content).opacity)
    }
    for (const animation of running) animation.cancel()
    running = []
    return state
  }

  const play = (
    element: HTMLElement,
    keyframes: Keyframe[],
    duration: number,
    easing: string
  ): Animation => {
    const animation = element.animate(keyframes, { duration, easing, fill: 'forwards' })
    running.push(animation)
    return animation
  }

  // Résolue à vrai quand les animations sont terminées, à faux si l'une
  // d'elles a été annulée (une autre demande l'a remplacée).
  const finished = (animations: Animation[]): Promise<boolean> =>
    Promise.all(animations.map((animation) => animation.finished)).then(
      () => true,
      () => false
    )

  // Application et capture de sa page, décodée avant d'être montrée. Sans
  // capture, la carte garde celle de la même application, ou montre son fond.
  const setImage = async (app: AppId, bytes: Uint8Array | null): Promise<void> => {
    if (root.dataset['app'] !== app) {
      root.dataset['app'] = app
      root.classList.remove('has-image')
    }
    if (!bytes) return
    if (imageUrl) URL.revokeObjectURL(imageUrl)
    imageUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }))
    image.src = imageUrl
    root.classList.add('has-image')
    await image.decode().catch(() => undefined)
  }

  // Efface la carte, puis prévient le main, qui masque le voile. L'image
  // gardée par la vue masquée est ainsi vide : l'ancienne carte ne
  // réapparaît pas à la prochaine ouverture.
  const clear = async (id: number): Promise<void> => {
    root.classList.remove('is-open')
    stop()
    await nextFrames()
    if (id === currentId) appPanel.hidden(id)
  }

  const open = async (request: Extract<AppPanelRequest, { type: 'open' }>): Promise<void> => {
    const { id, app, icon, isFresh } = request
    currentId = id
    // Une carte qui s'efface encore (isFresh) ne sert pas de point de départ.
    const isBack = root.classList.contains('is-open') && !isFresh
    if (isFresh) root.classList.remove('is-open')
    const state = stop()
    const from = isBack ? state : null
    lastIcon = icon
    await setImage(app, request.image)
    if (id !== currentId) return
    root.classList.add('is-open')
    const duration = tokenNumber('--duree-long')
    const easing = token('--ease-pose')
    const full = fullFrame()
    let animations: Animation[]
    if (reducedMotion.matches) {
      // Mouvements réduits : la carte apparaît en fondu, à sa place.
      animations = [
        play(
          card,
          [
            { ...full, opacity: from?.cardOpacity ?? 0 },
            { ...full, opacity: 1 }
          ],
          duration,
          easing
        ),
        play(content, [{ opacity: 1 }, { opacity: 1 }], duration, easing)
      ]
    } else if (from) {
      // Elle rentrait : elle repart vers la zone des pages, d'où elle en est.
      const part = Math.max(MIN_REVERSE_PART, 1 - from.progress)
      animations = [
        play(
          card,
          [
            { ...from.frame, opacity: from.cardOpacity },
            { ...full, opacity: 1 }
          ],
          duration * part,
          easing
        ),
        play(content, [{ opacity: from.contentOpacity }, { opacity: 1 }], duration * part, easing)
      ]
    } else {
      // Elle sort de l'icône : elle s'y dessine d'abord, puis grandit ; son
      // contenu n'apparaît qu'en chemin, une fois la carte assez grande.
      animations = [
        play(
          card,
          [
            { ...iconFrame(icon), opacity: 0 },
            { opacity: 1, offset: 0.15 },
            { ...full, opacity: 1 }
          ],
          duration,
          easing
        ),
        play(
          content,
          [
            { opacity: 0 },
            { opacity: 0, offset: 0.2 },
            { opacity: 1, offset: 0.6 },
            { opacity: 1 }
          ],
          duration,
          token('--ease-continu')
        )
      ]
    }
    if ((await finished(animations)) && id === currentId) appPanel.covered(id)
  }

  // La page de l'application est posée sous la carte : la carte s'efface, après
  // avoir laissé à la page le temps de se dessiner.
  const reveal = async (id: number): Promise<void> => {
    if (id !== currentId) return
    await nextFrames()
    if (id !== currentId) return
    const from = stop()
    const full = fullFrame()
    const fade = play(
      card,
      [
        { ...full, opacity: from.cardOpacity },
        { ...full, opacity: 0 }
      ],
      tokenNumber('--duree-instant'),
      token('--ease-envol')
    )
    if ((await finished([fade])) && id === currentId) void clear(id)
  }

  const close = async (request: Extract<AppPanelRequest, { type: 'close' }>): Promise<void> => {
    const { id, app, icon } = request
    currentId = id
    const wasOpen = root.classList.contains('is-open')
    const from = wasOpen ? stop() : null
    lastIcon = icon
    const duration = tokenNumber('--duree-long-sortie')
    const easing = token('--ease-envol')
    const full = fullFrame()
    const start = request.image ? null : from
    if (request.image) {
      // L'application était posée : sa capture la recouvre exactement, puis le
      // main retire sa vue et la page de l'onglet revient dessous.
      await setImage(app, request.image)
      if (id !== currentId) return
      root.classList.add('is-open')
      await nextFrames()
      if (id !== currentId) return
      appPanel.covered(id)
    } else if (!start) {
      void clear(id)
      return
    }
    let animations: Animation[]
    if (reducedMotion.matches) {
      animations = [
        play(
          card,
          [
            { ...full, opacity: start?.cardOpacity ?? 1 },
            { ...full, opacity: 0 }
          ],
          duration,
          easing
        )
      ]
    } else {
      // La carte rentre dans l'icône et s'y fond ; son contenu s'efface en
      // chemin. Si elle sortait, elle y retourne d'où elle en est.
      const part = start ? Math.max(MIN_REVERSE_PART, start.progress) : 1
      animations = [
        play(
          card,
          [
            { ...(start?.frame ?? full), opacity: start?.cardOpacity ?? 1 },
            { opacity: 1, offset: 0.8 },
            { ...iconFrame(icon), opacity: 0 }
          ],
          duration * part,
          easing
        ),
        play(
          content,
          start
            ? [{ opacity: start.contentOpacity }, { opacity: 0, offset: 0.6 }, { opacity: 0 }]
            : [
                { opacity: 1 },
                { opacity: 1, offset: 0.3 },
                { opacity: 0, offset: 0.8 },
                { opacity: 0 }
              ],
          duration * part,
          token('--ease-continu')
        )
      ]
    }
    if ((await finished(animations)) && id === currentId) void clear(id)
  }

  appPanel.onRequest((request) => {
    switch (request.type) {
      case 'open':
        void open(request)
        break
      case 'reveal':
        void reveal(request.id)
        break
      case 'close':
        void close(request)
        break
      case 'cancel':
        currentId = request.id
        void clear(request.id)
        break
    }
  })
}

setupAppPanel()
followPageCorners()
