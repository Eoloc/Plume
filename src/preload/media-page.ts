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
// - suit les éléments audio et vidéo du document dès qu'ils chargent une
//   source, même jamais lancés (PLU-97), et ceux qui jouent hors de la page
//   (new Audio()), en écoutant leurs événements ;
// - choisit l'élément principal (leadElement) : le dernier qu'on a entendu,
//   sinon le plus grand vrai son du document (isSoundElement de
//   src/shared/media.ts, prêté par le preload) : la vidéo d'une page YouTube
//   plutôt qu'un aperçu au survol ou une vidéo de fond muette ;
// - signale tout changement au main, au plus toutes les REPORT_DELAY_MS ;
// - exécute les commandes du lecteur : le gestionnaire de la page s'il y en
//   a un (comme le font les touches multimédia dans Chrome), sinon play(),
//   pause() ou currentTime sur les éléments qui jouaient, ou sur l'élément
//   principal ;
// - applique le volume de l'onglet (PLU-96), que Chromium ne sait pas régler
//   page par page.
//
// Volume de l'onglet, de 0 à 1 :
// - éléments audio et vidéo : la propriété volume est enveloppée. Le volume
//   que demande la page est gardé à part ; l'élément joue au volume de la
//   page multiplié par celui de l'onglet, et la page relit toujours le sien
//   (le curseur de YouTube ou de Spotify ne bouge pas tout seul) ;
// - Web Audio (jeux, certains lecteurs) : ce que la page relie à la sortie
//   d'un AudioContext (destination) passe par un nœud de gain, un par
//   contexte, réglé au volume de l'onglet. destination reste la vraie : la
//   page y lit ce qu'elle veut (maxChannelCount…). Un élément dont le son
//   part dans Web Audio (createMediaElementSource) n'est réglé qu'une fois,
//   par ce gain ;
// - le volume arrive avec le script, demandé au main par un message
//   synchrone avant tout script de la page (MEDIA_PAGE_CHANNELS.getVolume) :
//   un nouveau document ne joue jamais un instant à 100 %. Il ne coûte qu'un
//   aller et retour très court au chargement de chaque document, le main
//   répondant de mémoire. Les changements suivants arrivent par setVolume.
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
import { isSoundElement, MEDIA_PAGE_CHANNELS, type MediaElementFacts } from '../shared/media'

// Les fonctions d'origine de la page (play, pause, setActionHandler…) sont
// prises détachées de leur objet, puis toujours appelées avec Reflect.apply
// sur le bon élément : la règle unbound-method n'a pas lieu d'être ici.
/* eslint-disable @typescript-eslint/unbound-method */

// Observateur ajouté à la page. Cette fonction est recopiée telle quelle dans
// la page : elle ne doit rien utiliser d'extérieur. Elle reçoit la fonction
// qui signale les changements, le volume de l'onglet et la règle qui juge si
// un élément est un vrai son (isSoundElement, exécutée par le preload), et
// renvoie celle qui exécute une commande : une action du lecteur (value : le
// moment où aller, pour seekto), ou 'volume' (value : le nouveau volume de
// l'onglet).
function watchMedia(
  report: (state: unknown) => void,
  initialVolume: unknown,
  judgeSound: unknown
): (action: unknown, value?: unknown) => void {
  // Délai de regroupement des changements (une piste qui change déclenche
  // pause, emptied, métadonnées, play…) avant de les signaler.
  const REPORT_DELAY_MS = 150
  const ACTIONS = ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']
  // Éléments du document examinés au plus pour choisir l'élément principal
  // (une page de vidéos en a parfois des dizaines).
  const MAX_CANDIDATES = 50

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
  const volumeProperty = describe(mediaProto, 'volume')
  const getVolume = volumeProperty?.get
  const setVolume = volumeProperty?.set
  const WeakReference = WeakRef
  // La règle vise une seule signature, dépréciée ; celle appelée ici (un nom de
  // balise) ne l'est pas.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const elementsByTag = Document.prototype.getElementsByTagName
  const boundsOf = Element.prototype.getBoundingClientRect
  const judge =
    typeof judgeSound === 'function' ? (judgeSound as (facts: unknown) => unknown) : null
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

  // Un élément est un vrai son (isSoundElement), d'après ce qu'on en sait.
  const isSound = (element: HTMLMediaElement): boolean => {
    if (!judge) return false
    try {
      return (
        judge({
          hasSource: element.currentSrc !== '' || element.srcObject !== null,
          duration: element.duration,
          isMuted: element.muted,
          isLooping: element.loop,
          hasControls: element.controls,
          wasHeard: heard.has(element)
        }) === true
      )
    } catch {
      return false
    }
  }

  // Élément principal du document, celui que le lecteur lance et dont il
  // montre la position : le dernier entendu s'il est un vrai son, sinon le
  // plus grand vrai son du document (une vidéo YouTube plutôt qu'un aperçu au
  // survol ; un élément audio sans contrôles n'a pas de taille), sinon le
  // dernier entendu (un bruit court, que le lecteur peut tout de même arrêter).
  const leadElement = (): HTMLMediaElement | null => {
    if (lastHeard && isSound(lastHeard)) return lastHeard
    let best: HTMLMediaElement | null = null
    let bestArea = -1
    const elements = ['video', 'audio'].flatMap((tag) => [
      ...apply<Document, [string], HTMLCollectionOf<Element>>(elementsByTag, document, [tag])
    ])
    for (const element of elements.slice(0, MAX_CANDIDATES)) {
      if (!(element instanceof HTMLMediaElement) || !isSound(element)) continue
      const { width, height } = apply<Element, [], DOMRect>(boundsOf, element, [])
      if (width * height > bestArea) {
        best = element
        bestArea = width * height
      }
    }
    return best ?? lastHeard
  }

  // Position dans la piste, en secondes : celle que donne la page, sinon
  // celle de l'élément principal. null pour un direct (durée infinie) ou une
  // piste sans durée connue.
  const readPosition = (
    isPlaying: boolean | null,
    lead: HTMLMediaElement | null
  ): { elapsed: number; duration: number; rate: number } | null => {
    let elapsed: number
    let duration: number
    let rate: number
    if (positionState) {
      ;({ duration, rate } = positionState)
      const running = isPlaying === true ? ((clock() - positionState.at) / 1000) * rate : 0
      elapsed = positionState.position + running
    } else if (lead) {
      elapsed = lead.currentTime
      duration = lead.duration
      rate = lead.playbackRate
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
    const lead = leadElement()
    return {
      isPlaying,
      canControl: lead !== null,
      hasSoundElement: lead !== null && isSound(lead),
      title: metadata?.title ?? '',
      artist: metadata?.artist ?? '',
      artwork: metadata
        ? [...metadata.artwork].map(({ src, sizes }) => ({ src, sizes: sizes ?? '' }))
        : [],
      actions: ACTIONS.filter((action) => handlers.has(action)),
      position: readPosition(isPlaying, lead)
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

  // Volume de l'onglet (PLU-96), et volume demandé par la page pour chaque
  // élément réglé (pour les autres, c'est leur volume réel).
  const clamp = (value: unknown): number =>
    typeof value === 'number' && isFiniteNumber(value) ? Math.min(1, Math.max(0, value)) : 1
  let tabVolume = clamp(initialVolume)
  const pageVolumes = new WeakMap<HTMLMediaElement, number>()
  // Éléments dont le son part dans Web Audio : le gain du contexte les règle.
  const routed = new WeakSet<HTMLMediaElement>()
  // Éléments à régler de nouveau quand le volume de l'onglet change, sans
  // les retenir : une page peut créer des milliers de new Audio().
  const adopted = new WeakSet<HTMLMediaElement>()
  const volumeTargets = new Set<WeakRef<HTMLMediaElement>>()
  const PRUNE_ABOVE = 256

  // Donne à un élément le volume de la page multiplié par celui de l'onglet.
  const applyVolume = (element: HTMLMediaElement): void => {
    if (!getVolume || !setVolume) return
    const real = apply(getVolume, element, []) as number
    const wanted = pageVolumes.get(element) ?? real
    pageVolumes.set(element, wanted)
    const target = routed.has(element) ? wanted : wanted * tabVolume
    if (real !== target) apply(setVolume, element, [target])
  }

  // Règle un élément, maintenant et à chaque changement du volume de l'onglet.
  const adoptVolume = (element: HTMLMediaElement): void => {
    if (!adopted.has(element)) {
      adopted.add(element)
      if (volumeTargets.size >= PRUNE_ABOVE) {
        for (const ref of volumeTargets) if (!ref.deref()) volumeTargets.delete(ref)
      }
      volumeTargets.add(new WeakReference(element))
    }
    applyVolume(element)
  }

  if (volumeProperty && getVolume && setVolume) {
    define(mediaProto, 'volume', {
      ...volumeProperty,
      get: {
        volume(this: HTMLMediaElement) {
          // L'appel d'origine d'abord : sur un objet qui n'est pas un
          // élément, il lève son erreur habituelle.
          const real: unknown = apply(getVolume, this, [])
          return pageVolumes.get(this) ?? real
        }
      }.volume,
      set: {
        volume(this: HTMLMediaElement, value: unknown) {
          // Un nombre valide : l'élément passe directement au volume réel.
          if (typeof value === 'number' && value >= 0 && value <= 1) {
            // Sur un objet qui n'est pas un élément, l'erreur habituelle.
            apply(getVolume, this, [])
            const previous = pageVolumes.get(this)
            pageVolumes.set(this, value)
            try {
              adoptVolume(this)
              return
            } catch {
              if (previous === undefined) pageVolumes.delete(this)
              else pageVolumes.set(this, previous)
            }
          }
          // Sinon le réglage d'origine, qui convertit la valeur ou lève son
          // erreur habituelle (hors de 0..1), puis le volume de l'onglet.
          apply(setVolume, this, [value])
          pageVolumes.delete(this)
          try {
            adoptVolume(this)
          } catch {
            // L'élément garde le volume de la page.
          }
        }
      }.volume
    })
  }

  // Web Audio : un gain par contexte, entre ce que la page relie à la sortie
  // et la vraie sortie. Les contextes hors ligne (OfflineAudioContext)
  // calculent un son sans le jouer : rien à régler.
  const hasWebAudio =
    typeof AudioContext === 'function' &&
    typeof AudioNode === 'function' &&
    typeof AudioDestinationNode === 'function'
  const nodeProto = hasWebAudio ? AudioNode.prototype : null
  const contextProto = hasWebAudio ? AudioContext.prototype : null
  const connect = nodeProto?.connect
  const disconnect = nodeProto?.disconnect
  const contextOf = nodeProto ? describe(nodeProto, 'context')?.get : undefined
  const createGain = contextProto?.createGain
  const createSource = contextProto?.createMediaElementSource
  const gainOf = hasWebAudio ? describe(GainNode.prototype, 'gain')?.get : undefined
  const setParam = hasWebAudio ? describe(AudioParam.prototype, 'value')?.set : undefined
  const gains = new WeakMap<AudioDestinationNode, GainNode>()
  const gainTargets = new Set<WeakRef<GainNode>>()

  const setGain = (gain: GainNode): void => {
    if (gainOf && setParam) apply(setParam, apply(gainOf, gain, []), [tabVolume])
  }

  // Nœud à relier à la place d'une sortie : son gain, créé à la première
  // connexion. Tout autre nœud reste tel quel.
  const outputFor = (target: unknown): unknown => {
    if (!hasWebAudio || !(target instanceof AudioDestinationNode)) return target
    const known = gains.get(target)
    if (known) return known
    if (!contextOf || !createGain || !connect) return target
    const context: unknown = apply(contextOf, target, [])
    if (!(context instanceof AudioContext)) return target
    const gain = apply<AudioContext, [], GainNode>(createGain, context, [])
    apply(connect, gain, [target])
    setGain(gain)
    gains.set(target, gain)
    gainTargets.add(new WeakReference(gain))
    return gain
  }

  if (nodeProto && connect && disconnect) {
    define(nodeProto, 'connect', {
      ...describe(nodeProto, 'connect'),
      value: {
        connect(this: AudioNode) {
          // eslint-disable-next-line prefer-rest-params -- mêmes arguments, sauf la sortie
          const args: unknown[] = [...arguments]
          const destination = args[0]
          try {
            args[0] = outputFor(destination)
          } catch {
            // Le son part directement vers la sortie, sans le volume de l'onglet.
          }
          const result: unknown = apply(connect, this, args)
          // Comme l'original : ce qu'on a relié, pour enchaîner les appels.
          return args[0] === destination ? result : destination
        }
      }.connect
    })
    define(nodeProto, 'disconnect', {
      ...describe(nodeProto, 'disconnect'),
      value: {
        disconnect(this: AudioNode) {
          // eslint-disable-next-line prefer-rest-params -- mêmes arguments, sauf la sortie
          const args: unknown[] = [...arguments]
          const gain = args[0] instanceof AudioDestinationNode ? gains.get(args[0]) : undefined
          if (gain) args[0] = gain
          return apply(disconnect, this, args) as unknown
        }
      }.disconnect
    })
  }

  // Élément dont le son part dans Web Audio : il ne prend plus le volume de
  // l'onglet lui-même, le gain du contexte s'en charge.
  if (contextProto && createSource) {
    define(contextProto, 'createMediaElementSource', {
      ...describe(contextProto, 'createMediaElementSource'),
      value: {
        createMediaElementSource(this: AudioContext, element: unknown) {
          // eslint-disable-next-line prefer-rest-params -- mêmes arguments, tels quels
          const source: unknown = apply(createSource, this, arguments)
          try {
            if (element instanceof HTMLMediaElement) {
              routed.add(element)
              adoptVolume(element)
            }
          } catch {
            // Le volume de l'élément reste tel quel.
          }
          return source
        }
      }.createMediaElementSource
    })
  }

  // Nouveau volume de l'onglet : chaque élément réglé et chaque gain le prend.
  const changeVolume = (value: unknown): void => {
    tabVolume = clamp(value)
    for (const ref of volumeTargets) {
      const element = ref.deref()
      if (element) applyVolume(element)
      else volumeTargets.delete(ref)
    }
    for (const ref of gainTargets) {
      const gain = ref.deref()
      if (gain) setGain(gain)
      else gainTargets.delete(ref)
    }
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
    // Il prend le volume de l'onglet avant de jouer (play()), ou dès son
    // premier événement (lecture automatique).
    try {
      adoptVolume(element)
    } catch {
      // Il joue au volume de la page.
    }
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
  // la fenêtre en phase de capture. Un élément est suivi dès qu'il commence à
  // charger (loadstart) : il prend le volume de l'onglet bien avant de jouer,
  // même en lecture automatique, et, s'il est un vrai son, entre dans le
  // lecteur sans avoir été lancé (PLU-97).
  const onDocumentMedia = (event: Event): void => {
    const element = event.target
    if (!(element instanceof HTMLMediaElement) || known.has(element)) return
    track(element)
    update(element)
  }
  for (const type of ['loadstart', 'durationchange', 'play', 'playing', 'volumechange']) {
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
          hasSoundElement: false,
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

  // Commande du lecteur ; time : le moment où aller (seekto), en secondes,
  // ou le nouveau volume de l'onglet ('volume').
  return (action: unknown, time?: unknown): void => {
    try {
      if (action === 'volume') {
        changeVolume(time)
        return
      }
      if (typeof action !== 'string' || !ACTIONS.includes(action)) return
      if (action === 'seekto' && (typeof time !== 'number' || !isFiniteNumber(time))) return
      const handler = handlers.get(action)
      if (typeof handler === 'function') {
        apply(handler, session, [action === 'seekto' ? { action, seekTime: time } : { action }])
        return
      }
      const lead = leadElement()
      if (action === 'seekto' && lead && typeof time === 'number') {
        lead.currentTime = time
        return
      }
      if (action === 'pause') {
        pausedByPlume = [...playing].filter((element) => !element.paused)
        for (const element of pausedByPlume) apply(pause, element, [])
      } else if (action === 'play') {
        // Les éléments que le lecteur a mis en pause, sinon l'élément
        // principal : le dernier entendu, ou un son jamais lancé.
        const waiting = pausedByPlume.filter((element) => element.paused)
        const targets = waiting.length > 0 ? waiting : lead ? [lead] : []
        pausedByPlume = []
        for (const element of targets) {
          // La lecture peut être refusée (élément vidé entre-temps, page qui
          // l'interdit) : la piste reste en pause, sans erreur.
          track(element)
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
  // Volume de l'onglet, avant tout script de la page (voir plus haut).
  const volume: unknown = ipcRenderer.sendSync(MEDIA_PAGE_CHANNELS.getVolume)
  const run: unknown = contextBridge.executeInMainWorld({
    func: watchMedia,
    args: [
      (state: unknown) => {
        ipcRenderer.send(MEDIA_PAGE_CHANNELS.report, state)
      },
      volume,
      // La règle des vrais sons (src/shared/media.ts), appelée depuis la page
      // à travers le pont : ce qu'elle reçoit est recopié, elle ne voit rien
      // d'autre de la page.
      (facts: MediaElementFacts) => isSoundElement(facts)
    ]
  })
  const send = (action: unknown, value: unknown): void => {
    if (typeof run === 'function') (run as (action: unknown, value: unknown) => void)(action, value)
  }
  ipcRenderer.on(MEDIA_PAGE_CHANNELS.command, (_event, action: unknown, time: unknown) => {
    // Le volume n'arrive que par son propre canal.
    if (action !== 'volume') send(action, time)
  })
  ipcRenderer.on(MEDIA_PAGE_CHANNELS.setVolume, (_event, value: unknown) => {
    send('volume', value)
  })
}
