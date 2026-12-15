// Script du mini-lecteur dans les pages web (PLU-90, src/main/media.ts),
// ajouté à toutes les sessions de pages et chargé dans chaque document :
// celui de l'onglet et ceux de ses iframes (une vidéo intégrée à un autre site).
//
// Electron ne donne au main aucun moyen de piloter la Media Session d'une
// page (lecture, pause, piste suivante…) : seule la page la connaît. Ce
// script ajoute donc au monde de la page, avant tout script de celle-ci
// (contextBridge.executeInMainWorld, au tout début du document), un petit
// observateur qui :
// - retient les gestionnaires que la page donne à
//   navigator.mediaSession.setActionHandler (lecture, pause, précédent,
//   suivant, aller à un moment) et lit ses métadonnées (titre, artiste,
//   pochette) et sa position (setPositionState) ;
// - suit les éléments audio et vidéo qui jouent, même hors de la page
//   (new Audio()), en écoutant leurs événements play et pause ;
// - signale tout changement au main, au plus toutes les REPORT_DELAY_MS ;
// - exécute les commandes du lecteur : le gestionnaire de la page s'il y en
//   a un (comme le font les touches multimédia dans Chrome), sinon play(),
//   pause() ou currentTime sur les éléments qui jouaient.
//
// Rien de ce que fait la page ne change : les fonctions d'origine sont
// toujours appelées, avec les mêmes arguments, et leurs erreurs restent les
// siennes ; une erreur de l'observateur, elle, ne sort jamais vers la page.
//
// Sécurité : comme tout preload, ce script s'exécute isolé et sandboxé. La
// page ne reçoit que des fonctions JavaScript qui ne lisent que ce qu'elle
// voit déjà. La fonction qui signale les changements au main reste enfermée
// dans l'observateur ; une page qui la détournerait ne pourrait que décrire
// autrement ce qu'elle joue, et le main vérifie chaque rapport
// (parseMediaReport). Rien ne s'exécute dans les pages de Plume (plume://).

import { contextBridge, ipcRenderer } from 'electron'
import { MEDIA_PAGE_CHANNELS } from '../shared/media'

// Les fonctions d'origine de la page (play, pause, setActionHandler…) sont
// prises détachées de leur objet, puis toujours appelées avec Reflect.apply
// sur le bon élément : la règle unbound-method n'a pas lieu d'être ici.
/* eslint-disable @typescript-eslint/unbound-method */

// Observateur ajouté à la page. Cette fonction est recopiée telle quelle dans
// la page : elle ne doit rien utiliser d'extérieur. Elle reçoit la fonction
// qui signale les changements, et renvoie celle qui exécute une commande.
function watchMedia(report: (state: unknown) => void): (action: unknown, time?: unknown) => void {
  // Délai de regroupement des changements (une piste qui change déclenche
  // pause, emptied, métadonnées, play…) avant de les signaler.
  const REPORT_DELAY_MS = 150
  const ACTIONS = ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']

  // Fonctions d'origine, prises avant tout script de la page : une page qui
  // les remplacerait ensuite ne change rien à l'observateur.
  const apply = Reflect.apply
  const describe = Object.getOwnPropertyDescriptor
  const define = Object.defineProperty
  const stringify = JSON.stringify
  const schedule = window.setTimeout.bind(window)
  const listen = EventTarget.prototype.addEventListener
  const then = Promise.prototype.then
  const clock = performance.now.bind(performance)
  const isFiniteNumber = Number.isFinite
  const mediaProto = HTMLMediaElement.prototype
  const play = mediaProto.play
  const pause = mediaProto.pause
  const session = 'mediaSession' in navigator ? navigator.mediaSession : null
  const sessionProto = session ? MediaSession.prototype : null
  const metadataProperty = sessionProto ? describe(sessionProto, 'metadata') : undefined
  const playbackProperty = sessionProto ? describe(sessionProto, 'playbackState') : undefined

  // Gestionnaires de la Media Session, par action.
  const handlers = new Map<string, unknown>()
  // Éléments suivis, ceux qui jouent, et ceux qu'on a entendus : un élément
  // muet (vidéo décorative en fond de page) ne compte pas comme du son.
  const known = new WeakSet<HTMLMediaElement>()
  const playing = new Set<HTMLMediaElement>()
  const heard = new WeakSet<HTMLMediaElement>()
  // Dernier élément entendu, et ceux que le lecteur a mis en pause : la
  // lecture reprend sur eux.
  let lastHeard: HTMLMediaElement | null = null
  let pausedByPlume: HTMLMediaElement[] = []
  // Dernière position donnée par la page (setPositionState), avec le moment
  // où elle l'a donnée ; null si elle n'en donne pas.
  let positionState: { duration: number; rate: number; position: number; at: number } | null = null
  let isScheduled = false
  let lastReport = ''

  const ignore = (): void => undefined

  // Position dans la piste, en secondes : celle que donne la page, sinon
  // celle de l'élément entendu. null pour un direct (durée infinie) ou une
  // piste sans durée connue.
  const readPosition = (
    isPlaying: boolean | null
  ): { elapsed: number; duration: number; rate: number } | null => {
    let elapsed: number
    let duration: number
    let rate: number
    if (positionState) {
      ;({ duration, rate } = positionState)
      const running = isPlaying === true ? ((clock() - positionState.at) / 1000) * rate : 0
      elapsed = positionState.position + running
    } else if (lastHeard) {
      elapsed = lastHeard.currentTime
      duration = lastHeard.duration
      rate = lastHeard.playbackRate
    } else {
      return null
    }
    if (!isFiniteNumber(duration) || duration <= 0 || !isFiniteNumber(elapsed)) return null
    const round = (value: number): number => Math.round(value * 10) / 10
    return {
      elapsed: round(Math.min(Math.max(elapsed, 0), duration)),
      duration: round(duration),
      rate: isFiniteNumber(rate) && rate > 0 ? rate : 1
    }
  }

  const read = (): unknown => {
    const metadata = (session && metadataProperty?.get?.call(session)) as MediaMetadata | null
    const state = (session && playbackProperty?.get?.call(session)) as string | undefined
    const isElementPlaying = [...playing].some(
      (element) => !element.paused && !element.ended && heard.has(element)
    )
    // Sans élément entendu (son produit autrement, ou dans une iframe), on
    // s'en remet à ce que la page dit de sa lecture ; null : on ne sait pas.
    const isPlaying =
      lastHeard !== null
        ? isElementPlaying
        : state === 'playing'
          ? true
          : state === 'paused'
            ? false
            : null
    return {
      isPlaying,
      canControl: lastHeard !== null,
      title: metadata?.title ?? '',
      artist: metadata?.artist ?? '',
      artwork: metadata
        ? [...metadata.artwork].map(({ src, sizes }) => ({ src, sizes: sizes ?? '' }))
        : [],
      actions: ACTIONS.filter((action) => handlers.has(action)),
      position: readPosition(isPlaying)
    }
  }

  const flush = (): void => {
    isScheduled = false
    try {
      const state = read()
      const text = stringify(state)
      if (text === lastReport) return
      lastReport = text
      report(state)
    } catch {
      // La page a pu rendre ses métadonnées illisibles : rien à signaler.
    }
  }

  const changed = (): void => {
    if (isScheduled) return
    isScheduled = true
    schedule(flush, REPORT_DELAY_MS)
  }

  // Un élément commence ou cesse de jouer, change de volume…
  const update = (element: HTMLMediaElement): void => {
    if (!element.paused && !element.ended) {
      playing.add(element)
      if (!element.muted) {
        heard.add(element)
        lastHeard = element
      }
    } else {
      playing.delete(element)
    }
    changed()
  }

  const onMediaEvent = (event: Event): void => {
    if (event.currentTarget instanceof HTMLMediaElement) update(event.currentTarget)
  }

  const track = (element: HTMLMediaElement): void => {
    if (known.has(element)) return
    known.add(element)
    // La position n'est signalée qu'à ses sauts (lecture, pause, déplacement,
    // nouvelle durée, autre vitesse) : la barre la fait avancer elle-même.
    for (const type of [
      'play',
      'playing',
      'pause',
      'ended',
      'emptied',
      'volumechange',
      'seeked',
      'durationchange',
      'ratechange'
    ]) {
      apply(listen, element, [type, onMediaEvent])
    }
  }

  // Éléments de la page : leurs événements ne remontent pas, mais passent par
  // la fenêtre en phase de capture.
  const onDocumentMedia = (event: Event): void => {
    const element = event.target
    if (!(element instanceof HTMLMediaElement) || known.has(element)) return
    track(element)
    update(element)
  }
  for (const type of ['play', 'playing', 'volumechange']) {
    apply(listen, window, [type, onDocumentMedia, true])
  }

  // Éléments hors de la page (new Audio()) : on les découvre quand la page
  // les lance. play() reste celle d'origine, appelée de la même façon.
  define(mediaProto, 'play', {
    ...describe(mediaProto, 'play'),
    value: {
      play(this: HTMLMediaElement) {
        try {
          if (this instanceof HTMLMediaElement) track(this)
        } catch {
          // Rien ne doit empêcher la lecture.
        }
        // eslint-disable-next-line prefer-rest-params -- mêmes arguments, tels quels
        return apply(play, this, arguments) as Promise<void>
      }
    }.play
  })

  if (session && sessionProto) {
    const setActionHandler = sessionProto.setActionHandler
    define(sessionProto, 'setActionHandler', {
      ...describe(sessionProto, 'setActionHandler'),
      value: {
        setActionHandler(this: MediaSession, action: unknown, handler: unknown) {
          // L'appel d'origine d'abord : une action inconnue lève son erreur
          // habituelle, et rien n'est retenu.
          // eslint-disable-next-line prefer-rest-params -- mêmes arguments, tels quels
          const result: unknown = apply(setActionHandler, this, arguments)
          if (this === session && typeof action === 'string' && ACTIONS.includes(action)) {
            if (typeof handler === 'function') handlers.set(action, handler)
            else handlers.delete(action)
            changed()
          }
          return result
        }
      }.setActionHandler
    })

    // Nouvelles métadonnées, nouvel état de lecture : à signaler.
    const watchSetter = (proto: object, name: string): void => {
      const property = describe(proto, name)
      const set = property?.set
      if (!property || !set) return
      define(proto, name, {
        ...property,
        set: {
          [name](this: unknown, value: unknown) {
            apply(set, this, [value])
            changed()
          }
        }[name]
      })
    }
    watchSetter(sessionProto, 'metadata')
    watchSetter(sessionProto, 'playbackState')

    // Position donnée par la page : retenue avec le moment où elle l'a donnée.
    const setPositionState = sessionProto.setPositionState
    if (typeof setPositionState === 'function') {
      define(sessionProto, 'setPositionState', {
        ...describe(sessionProto, 'setPositionState'),
        value: {
          setPositionState(this: MediaSession, state?: MediaPositionState) {
            // L'appel d'origine d'abord : une position invalide lève son
            // erreur habituelle, et rien n'est retenu.
            // eslint-disable-next-line prefer-rest-params -- mêmes arguments, tels quels
            const result: unknown = apply(setPositionState, this, arguments)
            if (this === session) {
              positionState =
                state?.duration === undefined
                  ? null
                  : {
                      duration: state.duration,
                      rate: state.playbackRate ?? 1,
                      position: state.position ?? 0,
                      at: clock()
                    }
              changed()
            }
            return result
          }
        }.setPositionState
      })
    }
    // Métadonnées changées sur place (metadata.title = …).
    if (typeof MediaMetadata === 'function') {
      for (const name of ['title', 'artist', 'album', 'artwork']) {
        watchSetter(MediaMetadata.prototype, name)
      }
    }
  }

  // La page s'en va : elle ne joue plus rien. Revenue de l'historique
  // (bouton Précédent), elle se signale de nouveau.
  apply(listen, window, [
    'pagehide',
    () => {
      lastReport = ''
      try {
        report({
          isPlaying: false,
          canControl: false,
          title: '',
          artist: '',
          artwork: [],
          actions: [],
          position: null
        })
      } catch {
        // Le main ne reçoit plus rien : la page est déjà partie.
      }
    }
  ])
  apply(listen, window, ['pageshow', changed])

  // Commande du lecteur ; time : le moment où aller (seekto), en secondes.
  return (action: unknown, time?: unknown): void => {
    try {
      if (typeof action !== 'string' || !ACTIONS.includes(action)) return
      if (action === 'seekto' && (typeof time !== 'number' || !isFiniteNumber(time))) return
      const handler = handlers.get(action)
      if (typeof handler === 'function') {
        apply(handler, session, [action === 'seekto' ? { action, seekTime: time } : { action }])
        return
      }
      if (action === 'seekto' && lastHeard && typeof time === 'number') {
        lastHeard.currentTime = time
        return
      }
      if (action === 'pause') {
        pausedByPlume = [...playing].filter((element) => !element.paused)
        for (const element of pausedByPlume) apply(pause, element, [])
      } else if (action === 'play') {
        const waiting = pausedByPlume.filter((element) => element.paused)
        const targets = waiting.length > 0 ? waiting : lastHeard ? [lastHeard] : []
        pausedByPlume = []
        for (const element of targets) {
          // La lecture peut être refusée (élément vidé entre-temps) : rien à faire.
          void apply(then, apply(play, element, []), [undefined, ignore])
        }
      }
    } catch {
      // Le gestionnaire de la page a échoué : c'est son affaire, pas celle du lecteur.
    }
  }
}

/* eslint-enable @typescript-eslint/unbound-method */

if (location.protocol === 'https:' || location.protocol === 'http:') {
  const run: unknown = contextBridge.executeInMainWorld({
    func: watchMedia,
    args: [
      (state: unknown) => {
        ipcRenderer.send(MEDIA_PAGE_CHANNELS.report, state)
      }
    ]
  })
  ipcRenderer.on(MEDIA_PAGE_CHANNELS.command, (_event, action: unknown, time: unknown) => {
    if (typeof run === 'function') (run as (action: unknown, time: unknown) => void)(action, time)
  })
}
