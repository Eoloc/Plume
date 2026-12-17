// Mini-lecteur de la barre (PLU-90), comme celui d'Arc : juste au-dessus de
// « Nouvel onglet » dans la barre latérale, à droite des onglets dans la
// barre horizontale. Il montre la piste qui joue (ou vient d'être mise en
// pause) dans un onglet de la fenêtre, quel que soit l'espace affiché :
// pochette (ou icône du site), titre et artiste (ou titre de la page et nom
// du site), et un point de la couleur de son espace quand ce n'est pas
// l'espace affiché. Boutons : précédent et suivant (si la page les propose),
// lecture / pause, couper le son. Un clic sur le titre affiche l'onglet.
//
// Plusieurs onglets en son : le plus récent est affiché, un « +1 » déroule
// les autres (en liste dans la barre latérale, en pastilles dans la barre
// horizontale). Sous le titre, la barre de temps (media-timeline.ts) : un
// clic ou un glissement va à un autre moment de la piste. Le main tient la
// file (src/main/tabs.ts) ; un onglet en pause la quitte au bout de 30 s, un
// onglet fermé aussitôt.
//
// Volume de l'onglet (PLU-96) : dans la barre latérale, le curseur à côté du
// haut-parleur (volume-slider.ts), qui passe sur sa propre ligne quand la
// barre est trop étroite ; le haut-parleur montre le niveau, et la molette
// dessus monte ou baisse le son. Dans la barre horizontale, où ni l'un ni
// l'autre n'a la place, la molette sur le lecteur règle le volume et la
// bulle du volume le montre (volume-bubble.ts).

import type { FrameState, TabsState } from '../shared/ipc'
import type { MediaTrack } from '../shared/media'
import { SPACE_COLORS } from '../shared/space-colors'
import type { SpaceId } from '../shared/spaces'
import { muteToggleLabel, TAB_VOLUME_STEP, volumeIcon, volumeLabel } from '../shared/tab-audio'
import { commandTitle, labelButton, withShortcut } from './commands'
import { createMediaTimeline } from './media-timeline'
import type { VolumeBubble } from './volume-bubble'
import { createVolumeSlider, createWheelSteps } from './volume-slider'

// Le bouton lecture / pause change d'icône dès le clic : on garde ce choix
// le temps que la page réponde, au plus ce délai, puis l'état du main reprend
// la main.
const OPTIMISTIC_MS = 1000

// Éléments d'une piste : la ligne principale, ou une ligne de la liste « +1 ».
interface TrackView {
  root: HTMLElement
  art: HTMLImageElement
  artUrl: string | null
  title: HTMLElement
  titleText: HTMLElement
  artist: HTMLElement | null
  info: HTMLButtonElement
  playPause: HTMLButtonElement
}

function createButton(className: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.className = `media-player__button ${className}`
  button.type = 'button'
  button.tabIndex = -1
  return button
}

// Pochette, avec le point de l'espace dans son coin. Elle n'apparaît qu'une
// fois chargée : sinon, une note de musique.
function createArt(): { box: HTMLElement; image: HTMLImageElement } {
  const box = document.createElement('span')
  box.className = 'media-player__art'
  box.setAttribute('aria-hidden', 'true')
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
  const dot = document.createElement('span')
  dot.className = 'media-player__space'
  box.append(image, dot)
  return { box, image }
}

function createTrackView(className: string, withArtist: boolean): TrackView {
  const root = document.createElement('div')
  root.className = className
  const { box, image } = createArt()

  // Pochette, titre (et artiste) : un clic affiche l'onglet. Le titre trop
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
  text.append(title)
  let artist: HTMLElement | null = null
  if (withArtist) {
    artist = document.createElement('span')
    artist.className = 'media-player__artist'
    text.append(artist)
  }
  info.append(box, text)

  const playPause = createButton('media-player__play')
  root.append(info, playPause)
  return { root, art: image, artUrl: null, title, titleText, artist, info, playPause }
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
  root.classList.toggle('is-playing', isPlaying)
  if (view.titleText.textContent !== track.title) view.titleText.textContent = track.title
  if (view.artist && view.artist.textContent !== track.artist) {
    view.artist.textContent = track.artist
  }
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
    const box = view.art.parentElement
    box?.classList.remove('has-image')
    if (track.artwork) view.art.src = track.artwork
    else view.art.removeAttribute('src')
    // Déjà en cache : tout de suite, sans clignotement.
    if (track.artwork && view.art.complete && view.art.naturalWidth > 0) {
      box?.classList.add('has-image')
    }
  }

  view.playPause.hidden = !track.canPlayPause
  const label = isPlaying ? 'Pause' : 'Lecture'
  view.playPause.setAttribute('aria-label', label)
  view.playPause.title = commandTitle('media.playPause')
}

// volume : la bulle du volume, pour la molette sur le lecteur de la barre horizontale.
export function setupMediaPlayer(bar: HTMLElement, volume: VolumeBubble): void {
  const { commands, frame, tabs } = window.plume

  const player = bar.querySelector<HTMLElement>('.media-player')
  if (!player) throw new Error('Emplacement du mini-lecteur introuvable')

  // Liste des autres pistes (« +1 »), puis la piste affichée.
  const others = document.createElement('div')
  others.className = 'media-player__others'
  others.hidden = true

  const main = createTrackView('media-player__main', true)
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
  // Haut-parleur et curseur du volume, au bout de la ligne des boutons.
  const slider = createVolumeSlider((tabId, level) => {
    // Le curseur montre lui-même le niveau : pas de bulle.
    volume.quiet(tabId)
    commands.run('tab.setVolume', { id: tabId, volume: level })
  })
  const volumeGroup = document.createElement('div')
  volumeGroup.className = 'media-player__volume'
  volumeGroup.append(mute, slider.root)
  const controls = document.createElement('div')
  controls.className = 'media-player__controls'
  controls.append(previous, main.playPause, next, volumeGroup)
  const timeline = createMediaTimeline((tabId, time) => {
    commands.run('media.seek', { id: tabId, time })
  })
  main.root.append(more, timeline.root, controls)
  player.append(others, main.root)

  let tracks: MediaTrack[] = []
  let shownSpaceId: SpaceId | null = null
  let spaceColors = new Map<SpaceId, string>()
  let isExpanded = false
  let renderedOthers = ''
  let shownTabId: number | null = null
  // Lecture / pause choisie au clic, le temps que la page réponde.
  let optimistic: { tabId: number; isPlaying: boolean; until: number } | null = null

  const spaceColor = (id: SpaceId): string | null => spaceColors.get(id) ?? null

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

  const setExpanded = (expanded: boolean): void => {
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

  const renderOthers = (rest: readonly MediaTrack[]): void => {
    const key = JSON.stringify(rest.map(({ tabId }) => tabId))
    if (key !== renderedOthers) {
      renderedOthers = key
      others.replaceChildren(
        ...rest.map((_, index) => {
          const view = createTrackView('media-player__row', false)
          // Les lignes arrivent l'une après l'autre (8 au plus).
          view.root.style.setProperty('--media-row-index', String(Math.min(index, 7)))
          return view.root
        })
      )
    }
    rest.forEach((track, index) => {
      const row = others.children[index]
      if (!(row instanceof HTMLElement)) return
      const view = viewOf(row)
      if (view) fillTrack(view, track, isPlaying(track), shownSpaceId, spaceColor)
    })
  }

  // Vue d'une ligne de la liste, retrouvée d'après ses éléments.
  const viewOf = (row: HTMLElement): TrackView | null => {
    const art = row.querySelector<HTMLImageElement>('.media-player__art img')
    const title = row.querySelector<HTMLElement>('.media-player__title')
    const titleText = row.querySelector<HTMLElement>('.media-player__title-text')
    const info = row.querySelector<HTMLButtonElement>('.media-player__info')
    const playPause = row.querySelector<HTMLButtonElement>('.media-player__play')
    if (!art || !title || !titleText || !info || !playPause) return null
    return {
      root: row,
      art,
      artUrl: art.getAttribute('src'),
      title,
      titleText,
      artist: null,
      info,
      playPause
    }
  }

  const render = (): void => {
    const [track, ...rest] = tracks
    if (!track) {
      setExpanded(false)
      hide()
      timeline.update(null, false)
      slider.update(null, 1, false)
      shownTabId = null
      return
    }
    if (player.hidden || player.classList.contains('is-leaving')) {
      player.classList.remove('is-leaving')
      player.hidden = false
    }
    // Nouvelle piste en tête : son titre arrive en douceur.
    if (shownTabId !== null && shownTabId !== track.tabId) {
      main.info.classList.add('is-swapping')
      // Déjà jouée pour la piste précédente : elle repart du début.
      for (const animation of main.info.getAnimations({ subtree: true })) {
        animation.currentTime = 0
        animation.play()
      }
    }
    shownTabId = track.tabId
    fillTrack(main, track, isPlaying(track), shownSpaceId, spaceColor)
    timeline.update(track, isPlaying(track))

    previous.hidden = !track.canPrevious
    next.hidden = !track.canNext
    mute.dataset['muted'] = String(track.isMuted)
    mute.dataset['volume'] = volumeIcon(track.isMuted, track.volume)
    const muteLabel = muteToggleLabel(track.isMuted)
    const level = volumeLabel(track.volume)
    mute.setAttribute('aria-label', `${muteLabel}. ${level}`)
    mute.title = `${level}\n${withShortcut(muteLabel, 'tab.toggleMute')}`
    slider.update(track.tabId, track.volume, track.isMuted)

    more.hidden = rest.length === 0
    more.textContent = `+${String(rest.length)}`
    more.title =
      rest.length === 1
        ? 'Un autre onglet joue du son'
        : `${String(rest.length)} autres onglets jouent du son`
    if (rest.length === 0) setExpanded(false)
    renderOthers(rest)
  }

  // Molette (PLU-96) : ±5 % par cran, sur le haut-parleur dans la barre
  // latérale (le curseur gère la sienne), sur tout le lecteur dans la barre
  // horizontale, où la bulle du volume montre le niveau.
  const wheelSteps = createWheelSteps()
  main.root.addEventListener(
    'wheel',
    (event) => {
      const track = tracks[0]
      if (!track || !(event.target instanceof Element)) return
      const isHorizontal = document.documentElement.dataset['orientation'] === 'horizontal'
      if (!isHorizontal && !mute.contains(event.target)) return
      event.preventDefault()
      const steps = wheelSteps(event)
      if (steps === 0) return
      const delta = steps * TAB_VOLUME_STEP
      if (isHorizontal) volume.step(track.tabId, delta)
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

  // Boutons : la piste visée est celle de leur ligne.
  player.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const button = event.target.closest('button')
    const row = button?.closest<HTMLElement>('[data-tab-id]')
    if (button === more) {
      setExpanded(!isExpanded)
      return
    }
    const tabId = Number(row?.dataset['tabId'])
    const track = tracks.find((candidate) => candidate.tabId === tabId)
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
    } else if (button === previous) {
      commands.run('media.previous', track.tabId)
    } else if (button === next) {
      commands.run('media.next', track.tabId)
    } else if (button === mute) {
      commands.run('tab.toggleMute', track.tabId)
    }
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
