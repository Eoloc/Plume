// Mini-lecteur de la barre (PLU-90), comme celui d'Arc : juste au-dessus de
// « Nouvel onglet » dans la barre latérale, à droite des onglets dans la
// barre horizontale. Il montre les sons des onglets de la fenêtre, quel que
// soit l'espace affiché : pochette (ou icône du site), titre et artiste (ou
// titre de la page et nom du site), et un point de la couleur de son espace
// quand ce n'est pas l'espace affiché. Un clic sur le titre affiche l'onglet.
//
// Tous les sons (PLU-97) : ce qui joue, ce qui est en pause et ce qui a été
// chargé sans jamais être lancé, dans l'ordre de la file du main
// (src/shared/media.ts). La première piste est en grand : boutons précédent
// et suivant (si la page les propose), lecture / pause, volume, barre de
// temps (media-timeline.ts). Les autres sont empilées derrière sa pochette,
// comme des cartes, avec leur nombre (« +2 ») ; la pile se déploie en liste
// au survol du lecteur (barre latérale) ou d'un clic sur le nombre, et se
// replie quand on quitte la barre. Chaque ligne a sa lecture / pause et,
// au survol, son curseur de volume : une musique en pause se relance d'un
// clic, sans changer d'espace, et passe alors en grand.
//
// Ligne des boutons stable (PLU-102) : lecture / pause et volume (de largeur
// fixe) restent centrés sous le titre, seules les flèches vont et viennent
// selon ce que propose la page : elles apparaissent et disparaissent en
// fondu, et les autres boutons glissent vers leur nouvelle place. Sans piste
// précédente, la flèche précédent revient au début de la piste.
//
// États d'un coup d'œil : un petit égaliseur sur la pochette de ce qui joue,
// une pochette estompée pour ce qui est en pause, un bouton lecture mis en
// avant pour ce qui n'a jamais été lancé. × (au survol) ou Suppr retire une
// piste en pause du lecteur, jusqu'à ce qu'elle rejoue (commande media.dismiss).
//
// Volume de l'onglet (PLU-96) : dans la barre latérale, le curseur à côté du
// haut-parleur (volume-slider.ts), qui passe sur sa propre ligne quand la
// barre est trop étroite ; le haut-parleur montre le niveau, et la molette
// dessus monte ou baisse le son. Dans la barre horizontale, où ni l'un ni
// l'autre n'a la place, la molette sur le lecteur règle le volume et la
// bulle du volume le montre (volume-bubble.ts).
//
// Lecture aléatoire et répétition (PLU-103) : quand le site les propose, une
// petite pilule sort de derrière la pochette au survol de la piste en grand,
// et un badge sur la pochette montre un mode actif (media-mode-pill.ts) ;
// rien ne change de place dans le lecteur. Clic droit sur une piste : les
// mêmes réglages dans un menu (commande media.menu).

import type { FrameState, TabId, TabsState } from '../shared/ipc'
import type { MediaTrack } from '../shared/media'
import { SPACE_COLORS } from '../shared/space-colors'
import type { SpaceId } from '../shared/spaces'
import { muteToggleLabel, TAB_VOLUME_STEP, volumeIcon, volumeLabel } from '../shared/tab-audio'
import { commandTitle, labelButton, withShortcut } from './commands'
import { createModePill } from './media-mode-pill'
import { createMediaTimeline } from './media-timeline'
import { leave, readMotion, slideFrom, type Motion } from './tab-motion'
import type { VolumeBubble } from './volume-bubble'
import { createVolumeSlider, createWheelSteps, type VolumeSlider } from './volume-slider'

// Le bouton lecture / pause change d'icône dès le clic : on garde ce choix
// le temps que la page réponde, au plus ce délai, puis l'état du main reprend
// la main.
const OPTIMISTIC_MS = 1000
// Survol du lecteur avant que la pile ne se déploie (un passage rapide de la
// souris ne l'ouvre pas), et sortie de la barre avant qu'elle ne se replie.
const EXPAND_DELAY_MS = 250
const COLLAPSE_DELAY_MS = 400
// Pochettes des autres pistes visibles derrière celle en grand.
const STACK_SIZE = 2
// Barres de l'égaliseur d'une piste qui joue.
const EQUALIZER_BARS = 3

// Éléments d'une piste : la piste en grand, ou une ligne de la liste.
interface TrackView {
  root: HTMLElement
  art: HTMLImageElement
  artUrl: string | null
  titleText: HTMLElement
  artist: HTMLElement
  info: HTMLButtonElement
  playPause: HTMLButtonElement
  dismiss: HTMLButtonElement
  // Curseur de volume d'une ligne (celui de la piste en grand est à part).
  slider: VolumeSlider | null
}

function createButton(className: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.className = `media-player__button ${className}`
  button.type = 'button'
  button.tabIndex = -1
  return button
}

// Image d'une pochette, qui n'apparaît qu'une fois chargée (sinon le fond de
// sa boîte : une note de musique, ou une carte vide dans la pile).
function createImage(box: HTMLElement): HTMLImageElement {
  const image = document.createElement('img')
  image.alt = ''
  image.draggable = false
  // Le site ne voit pas d'où vient la demande de sa pochette.
  image.referrerPolicy = 'no-referrer'
  image.addEventListener('load', () => {
    box.classList.add('has-image')
  })
  image.addEventListener('error', () => {
    box.classList.remove('has-image')
  })
  return image
}

// Change l'image d'une pochette, sans clignoter si elle est déjà en cache.
function setImage(image: HTMLImageElement, url: string | null): void {
  const box = image.parentElement
  box?.classList.remove('has-image')
  if (url) image.src = url
  else image.removeAttribute('src')
  if (url && image.complete && image.naturalWidth > 0) box?.classList.add('has-image')
}

// Pochette, avec l'égaliseur (piste qui joue) et le point de l'espace dans
// ses coins.
function createArt(): { box: HTMLElement; image: HTMLImageElement } {
  const box = document.createElement('span')
  box.className = 'media-player__art'
  box.setAttribute('aria-hidden', 'true')
  const image = createImage(box)
  const equalizer = document.createElement('span')
  equalizer.className = 'media-player__equalizer'
  for (let index = 0; index < EQUALIZER_BARS; index += 1) {
    equalizer.append(document.createElement('span'))
  }
  const dot = document.createElement('span')
  dot.className = 'media-player__space'
  box.append(image, equalizer, dot)
  return { box, image }
}

function createTrackView(className: string, cover: HTMLElement | null): TrackView {
  const root = document.createElement('div')
  root.className = className
  const { box, image } = createArt()

  // Pochette, titre et artiste : un clic affiche l'onglet. Le titre trop
  // long défile au survol (media-player.css).
  const info = document.createElement('button')
  info.className = 'media-player__info'
  info.type = 'button'
  const text = document.createElement('span')
  text.className = 'media-player__text'
  const title = document.createElement('span')
  title.className = 'media-player__title'
  const titleText = document.createElement('span')
  titleText.className = 'media-player__title-text'
  title.append(titleText)
  const artist = document.createElement('span')
  artist.className = 'media-player__artist'
  text.append(title, artist)
  // La piste en grand pose sa pochette sur la pile des autres.
  cover?.append(box)
  info.append(cover ?? box, text)

  const playPause = createButton('media-player__play')
  const dismiss = createButton('media-player__dismiss')
  labelButton(dismiss, 'media.dismiss')
  root.append(info, playPause)
  return {
    root,
    art: image,
    artUrl: null,
    titleText,
    artist,
    info,
    playPause,
    dismiss,
    slider: null
  }
}

// Remplit une vue avec sa piste.
function fillTrack(
  view: TrackView,
  track: MediaTrack,
  isPlaying: boolean,
  shownSpaceId: SpaceId | null,
  spaceColor: (id: SpaceId) => string | null
): void {
  const { root } = view
  root.dataset['tabId'] = String(track.tabId)
  // Joue, en pause, ou jamais lancé.
  root.classList.toggle('is-playing', isPlaying)
  root.classList.toggle('is-paused', !isPlaying && track.hasStarted)
  root.classList.toggle('is-fresh', !isPlaying && !track.hasStarted)
  if (view.titleText.textContent !== track.title) view.titleText.textContent = track.title
  if (view.artist.textContent !== track.artist) view.artist.textContent = track.artist
  const showTab = commandTitle('media.showTab')
  view.info.title = track.artist
    ? `${track.title}\n${track.artist}\n${showTab}`
    : `${track.title}\n${showTab}`
  view.info.setAttribute('aria-label', `${track.title}, ${track.artist}. ${showTab}`)

  // Point de l'espace d'origine, s'il n'est pas affiché.
  const color =
    track.spaceId !== null && track.spaceId !== shownSpaceId ? spaceColor(track.spaceId) : null
  root.classList.toggle('is-elsewhere', color !== null)
  if (color) root.style.setProperty('--media-space-swatch', color)

  if (track.artwork !== view.artUrl) {
    view.artUrl = track.artwork
    setImage(view.art, track.artwork)
  }

  view.playPause.hidden = !track.canPlayPause
  view.playPause.setAttribute('aria-label', isPlaying ? 'Pause' : 'Lecture')
  view.playPause.title = commandTitle('media.playPause')
  // Ce qui joue reste dans le lecteur : on le met d'abord en pause.
  view.dismiss.hidden = isPlaying
  view.slider?.update(track.tabId, track.volume, track.isMuted)
}

// volume : la bulle du volume, pour la molette sur le lecteur de la barre horizontale.
export function setupMediaPlayer(bar: HTMLElement, volume: VolumeBubble): void {
  const { commands, frame, tabs } = window.plume

  const player = bar.querySelector<HTMLElement>('.media-player')
  if (!player) throw new Error('Emplacement du mini-lecteur introuvable')

  // Liste des autres pistes, puis la piste en grand.
  const others = document.createElement('div')
  others.className = 'media-player__others'
  others.hidden = true

  // Pile : les pochettes des pistes suivantes, derrière celle en grand.
  const cover = document.createElement('span')
  cover.className = 'media-player__cover'
  const stack = Array.from({ length: STACK_SIZE }, () => {
    const card = document.createElement('span')
    card.className = 'media-player__card'
    card.setAttribute('aria-hidden', 'true')
    card.hidden = true
    const image = createImage(card)
    card.append(image)
    return { card, image, url: null as string | null }
  })
  // La plus lointaine d'abord : chaque carte se pose sur la précédente.
  cover.append(...stack.map(({ card }) => card).reverse())

  const main = createTrackView('media-player__main', cover)
  const previous = createButton('media-player__previous')
  const next = createButton('media-player__next')
  const mute = createButton('media-player__mute')
  const more = document.createElement('button')
  more.className = 'media-player__more'
  more.type = 'button'
  more.tabIndex = -1
  labelButton(previous, 'media.previous')
  labelButton(next, 'media.next')
  // Les boutons se rangent sous le titre dans la barre latérale, à sa
  // suite dans la barre horizontale (media-player.css).
  // Haut-parleur et curseur du volume, au bout de la ligne des boutons ; ×
  // (retirer la piste) au bout de la ligne du titre, pour que la ligne des
  // boutons reste centrée.
  const setVolume = (tabId: TabId, level: number): void => {
    // Le curseur montre lui-même le niveau : pas de bulle.
    volume.quiet(tabId)
    commands.run('tab.setVolume', { id: tabId, volume: level })
  }
  const slider = createVolumeSlider(setVolume)
  const volumeGroup = document.createElement('div')
  volumeGroup.className = 'media-player__volume'
  volumeGroup.append(mute, slider.root)
  const controls = document.createElement('div')
  controls.className = 'media-player__controls'
  controls.append(previous, main.playPause, next, volumeGroup)
  const timeline = createMediaTimeline((tabId, time) => {
    commands.run('media.seek', { id: tabId, time })
  })
  main.root.append(main.dismiss, more, timeline.root, controls)
  player.append(others, main.root)
  // Pilule de l'aléatoire et de la répétition, rangée après le titre (Tab
  // y entre), et badge sur la pochette en grand.
  const modes = createModePill(
    main.root,
    main.art.parentElement ?? main.info,
    main.info,
    (kind, tabId) => {
      commands.run(kind === 'shuffle' ? 'media.shuffle' : 'media.repeat', tabId)
    }
  )

  let tracks: MediaTrack[] = []
  let shownSpaceId: SpaceId | null = null
  let spaceColors = new Map<SpaceId, string>()
  let isExpanded = false
  let shownTabId: number | null = null
  // Lignes de la liste, par onglet.
  const rows = new Map<TabId, TrackView>()
  // Lecture / pause choisie au clic, le temps que la page réponde.
  let optimistic: { tabId: number; isPlaying: boolean; until: number } | null = null
  let expandTimer: number | undefined
  let collapseTimer: number | undefined

  const spaceColor = (id: SpaceId): string | null => spaceColors.get(id) ?? null
  const isHorizontal = (): boolean =>
    document.documentElement.dataset['orientation'] === 'horizontal'

  const isPlaying = (track: MediaTrack): boolean => {
    if (optimistic?.tabId !== track.tabId || Date.now() > optimistic.until) return track.isPlaying
    if (optimistic.isPlaying === track.isPlaying) {
      optimistic = null
      return track.isPlaying
    }
    return optimistic.isPlaying
  }

  // Le lecteur s'efface en s'envolant, puis disparaît de la barre ; une
  // piste qui arrive pendant ce temps le fait revenir aussitôt.
  const hide = (): void => {
    if (player.hidden || player.classList.contains('is-leaving')) return
    player.classList.add('is-leaving')
  }
  player.addEventListener('animationend', (event) => {
    if (event.target === player && event.animationName === 'media-player-leave') {
      player.hidden = true
      player.classList.remove('is-leaving')
    }
  })

  // Flèche affichée, ou qui arrive : pas une flèche cachée ni qui s'efface.
  const isArrowShown = (arrow: HTMLButtonElement): boolean =>
    !arrow.hidden && !arrow.classList.contains('is-leaving')

  // Flèche qui s'efface : elle sort du flux là où on la voyait (rect), pour
  // que les autres boutons glissent aussitôt vers leur place, puis se cache.
  const fadeOut = (arrow: HTMLButtonElement, rect: DOMRect, motion: Motion): void => {
    const box = controls.getBoundingClientRect()
    arrow.classList.add('is-leaving')
    arrow.style.left = `${String(rect.left - box.left)}px`
    arrow.style.top = `${String(rect.top - box.top)}px`
    const fade = arrow.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: motion.courtSortie,
      easing: motion.envol,
      fill: 'forwards'
    })
    fade.onfinish = () => {
      fade.cancel()
      arrow.hidden = true
      arrow.classList.remove('is-leaving')
      arrow.style.left = ''
      arrow.style.top = ''
    }
  }

  // Affiche ou cache les flèches précédent et suivant (PLU-102) : en fondu,
  // les autres éléments du lecteur glissant vers leur nouvelle place (dans
  // la barre horizontale, « +1 » et les autres pistes, à leur suite). En
  // mouvements réduits, une flèche qui part disparaît aussitôt.
  const setArrows = (canPrevious: boolean, canNext: boolean): void => {
    const changes = new Map([
      [previous, canPrevious],
      [next, canNext]
    ])
    for (const [arrow, shown] of changes) if (isArrowShown(arrow) === shown) changes.delete(arrow)
    if (changes.size === 0) return
    const motion = readMotion()
    // Éléments visibles avant et après : ils glissent.
    const before = new Map<HTMLElement, DOMRect>()
    for (const element of [...controls.children, more, others]) {
      if (!(element instanceof HTMLElement) || element.classList.contains('is-leaving')) continue
      const rect = element.getBoundingClientRect()
      if (rect.width > 0) before.set(element, rect)
    }
    for (const [arrow, shown] of changes) {
      const rect = before.get(arrow)
      before.delete(arrow)
      for (const animation of arrow.getAnimations()) animation.cancel()
      if (shown) {
        arrow.classList.remove('is-leaving')
        arrow.style.left = ''
        arrow.style.top = ''
        arrow.hidden = false
        if (!motion.still) {
          arrow.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: motion.court,
            easing: motion.pose
          })
        }
      } else if (rect && !motion.reduced && !motion.still) {
        fadeOut(arrow, rect, motion)
      } else {
        arrow.hidden = true
      }
    }
    slideFrom(before, motion)
  }

  // Déploie la pile en liste, ou la replie.
  const setExpanded = (expanded: boolean): void => {
    window.clearTimeout(expandTimer)
    window.clearTimeout(collapseTimer)
    if (expanded === isExpanded) return
    isExpanded = expanded
    more.setAttribute('aria-expanded', String(expanded))
    player.classList.toggle('is-expanded', expanded)
    if (expanded) {
      others.hidden = false
      others.classList.remove('is-collapsing')
    } else if (!others.hidden) {
      others.classList.add('is-collapsing')
    }
  }
  others.addEventListener('animationend', (event) => {
    if (event.target === others && event.animationName === 'media-player-others-leave') {
      others.hidden = true
      others.classList.remove('is-collapsing')
    }
  })

  const createRow = (): TrackView => {
    const view = createTrackView('media-player__row', null)
    // Curseur de volume de la ligne, à la place de l'artiste au survol.
    view.slider = createVolumeSlider(setVolume)
    view.root.append(view.slider.root, view.dismiss)
    return view
  }

  // Lignes de la liste, dans l'ordre de la file : la plus proche de la piste
  // en grand est la suivante. Celles qui changent de place y glissent, celles
  // qui partent s'effacent (tab-motion.ts).
  const renderOthers = (rest: readonly MediaTrack[]): void => {
    const isShown = !others.hidden
    const motion = readMotion()
    const before = new Map<HTMLElement, DOMRect>()
    if (isShown)
      for (const view of rows.values()) before.set(view.root, view.root.getBoundingClientRect())
    const wanted = new Set(rest.map(({ tabId }) => tabId))
    for (const [tabId, view] of rows) {
      if (wanted.has(tabId)) continue
      rows.delete(tabId)
      const rect = before.get(view.root)
      before.delete(view.root)
      if (rect) leave(view.root, rect, others, motion, null)
      else view.root.remove()
    }
    rest.forEach((track, index) => {
      let view = rows.get(track.tabId)
      if (!view) {
        view = createRow()
        rows.set(track.tabId, view)
      }
      // Les lignes arrivent l'une après l'autre quand la pile se déploie.
      view.root.style.setProperty('--media-row-index', String(Math.min(index, 7)))
      fillTrack(view, track, isPlaying(track), shownSpaceId, spaceColor)
      const at = others.children[index] ?? null
      if (at !== view.root) others.insertBefore(view.root, at)
    })
    if (isShown) slideFrom(before, motion)
  }

  // Pile derrière la pochette en grand : les pochettes des pistes suivantes.
  const renderStack = (rest: readonly MediaTrack[]): void => {
    stack.forEach((entry, index) => {
      const track = rest[index]
      entry.card.hidden = !track
      const url = track?.artwork ?? null
      if (track && url !== entry.url) {
        entry.url = url
        setImage(entry.image, url)
      }
    })
  }

  const render = (): void => {
    const [track, ...rest] = tracks
    if (!track) {
      setExpanded(false)
      hide()
      timeline.update(null, false)
      slider.update(null, 1, false)
      modes.update(null)
      shownTabId = null
      return
    }
    if (player.hidden || player.classList.contains('is-leaving')) {
      player.classList.remove('is-leaving')
      player.hidden = false
    }
    // Nouvelle piste en grand : sa pochette quitte la pile pour passer
    // devant, l'ancienne repart dessous, et son titre arrive en douceur.
    if (shownTabId !== null && shownTabId !== track.tabId) {
      main.info.classList.add('is-swapping')
      // Déjà jouée pour la piste précédente : elle repart du début.
      for (const animation of main.info.getAnimations({ subtree: true })) {
        if (!(animation instanceof CSSAnimation) || !animation.animationName.includes('swap')) {
          continue
        }
        animation.currentTime = 0
        animation.play()
      }
    }
    shownTabId = track.tabId
    const playing = isPlaying(track)
    fillTrack(main, track, playing, shownSpaceId, spaceColor)
    timeline.update(track, playing)
    modes.update(track)

    setArrows(track.canPrevious, track.canNext)
    // Sans piste précédente, la flèche revient au début de la piste.
    labelButton(previous, track.previousRestarts ? 'media.restart' : 'media.previous')
    mute.dataset['muted'] = String(track.isMuted)
    mute.dataset['volume'] = volumeIcon(track.isMuted, track.volume)
    const muteLabel = muteToggleLabel(track.isMuted)
    const level = volumeLabel(track.volume)
    mute.setAttribute('aria-label', `${muteLabel}. ${level}`)
    mute.title = `${level}\n${withShortcut(muteLabel, 'tab.toggleMute')}`
    slider.update(track.tabId, track.volume, track.isMuted)

    player.classList.toggle('has-others', rest.length > 0)
    more.hidden = rest.length === 0
    more.textContent = `+${String(rest.length)}`
    more.title = rest.length === 1 ? 'Un autre son' : `${String(rest.length)} autres sons`
    if (rest.length === 0) setExpanded(false)
    renderStack(rest)
    renderOthers(rest)
  }

  // Survol du lecteur (barre latérale) : la pile se déploie. Elle se replie
  // quand on quitte la barre, qu'on l'ait ouverte au survol ou d'un clic.
  player.addEventListener('pointerenter', () => {
    window.clearTimeout(collapseTimer)
    if (isExpanded || tracks.length < 2 || isHorizontal()) return
    expandTimer = window.setTimeout(() => {
      setExpanded(true)
    }, EXPAND_DELAY_MS)
  })
  player.addEventListener('pointerleave', () => {
    window.clearTimeout(expandTimer)
  })
  bar.addEventListener('pointerleave', () => {
    if (!isExpanded) return
    collapseTimer = window.setTimeout(() => {
      setExpanded(false)
    }, COLLAPSE_DELAY_MS)
  })
  bar.addEventListener('pointerenter', () => {
    window.clearTimeout(collapseTimer)
  })

  // Molette (PLU-96) : ±5 % par cran, sur le haut-parleur dans la barre
  // latérale (le curseur gère la sienne), sur tout le lecteur dans la barre
  // horizontale, où la bulle du volume montre le niveau.
  const wheelSteps = createWheelSteps()
  main.root.addEventListener(
    'wheel',
    (event) => {
      const track = tracks[0]
      if (!track || !(event.target instanceof Element)) return
      const horizontal = isHorizontal()
      if (!horizontal && !mute.contains(event.target)) return
      event.preventDefault()
      const steps = wheelSteps(event)
      if (steps === 0) return
      const delta = steps * TAB_VOLUME_STEP
      if (horizontal) volume.step(track.tabId, delta)
      else volume.quiet(track.tabId)
      commands.run('tab.setVolume', { id: track.tabId, delta })
    },
    { passive: false }
  )

  // Titre trop long : il défile au survol, sur la distance qui dépasse.
  player.addEventListener('pointerover', (event) => {
    if (!(event.target instanceof Element)) return
    const info = event.target.closest('.media-player__info')
    const title = info?.querySelector<HTMLElement>('.media-player__title')
    if (!title) return
    const distance = title.scrollWidth - title.clientWidth
    title.classList.toggle('is-overflowing', distance > 0)
    title.style.setProperty('--media-title-distance', String(Math.max(0, distance)))
  })

  // Piste de la ligne (ou de la piste en grand) d'un élément du lecteur.
  const trackOf = (element: Element): MediaTrack | undefined => {
    const row = element.closest<HTMLElement>('[data-tab-id]')
    const tabId = Number(row?.dataset['tabId'])
    return tracks.find((candidate) => candidate.tabId === tabId)
  }

  // Boutons : la piste visée est celle de leur ligne.
  player.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const button = event.target.closest('button')
    if (button === more) {
      setExpanded(!isExpanded)
      return
    }
    const track = button ? trackOf(button) : undefined
    if (!button || !track) return
    if (button.classList.contains('media-player__info')) {
      commands.run('media.showTab', track.tabId)
    } else if (button.classList.contains('media-player__play')) {
      optimistic = {
        tabId: track.tabId,
        isPlaying: !isPlaying(track),
        until: Date.now() + OPTIMISTIC_MS
      }
      render()
      commands.run('media.playPause', track.tabId)
    } else if (button.classList.contains('media-player__dismiss')) {
      commands.run('media.dismiss', track.tabId)
    } else if (button === previous) {
      commands.run('media.previous', track.tabId)
    } else if (button === next) {
      commands.run('media.next', track.tabId)
    } else if (button === mute) {
      commands.run('tab.toggleMute', track.tabId)
    }
  })

  // Clic droit sur une piste : son menu (aléatoire, répétition…), affiché
  // par le main.
  player.addEventListener('contextmenu', (event) => {
    if (!(event.target instanceof Element)) return
    const track = trackOf(event.target)
    if (!track) return
    event.preventDefault()
    commands.run('media.menu', track.tabId)
  })

  // Suppr sur une piste (son titre a le focus) : elle quitte le lecteur.
  player.addEventListener('keydown', (event) => {
    if (event.key !== 'Delete' || !(event.target instanceof Element)) return
    const track = trackOf(event.target)
    if (!track || isPlaying(track)) return
    event.preventDefault()
    commands.run('media.dismiss', track.tabId)
  })

  const onTabs = (state: TabsState): void => {
    tracks = state.media
    render()
  }

  const onFrame = (state: FrameState): void => {
    shownSpaceId = state.activeSpaceId
    spaceColors = new Map(state.spaces.map(({ id, color }) => [id, SPACE_COLORS[color].swatch]))
    if (tracks.length > 0) render()
  }

  frame.onStateChange(onFrame)
  void frame.getState().then(onFrame)
  tabs.onStateChange(onTabs)
  void tabs.getState().then(onTabs)
}
