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
//   page par page ;
// - lit et pilote la lecture aléatoire et la répétition du site (PLU-103),
//   que la Media Session ignore : voir plus bas.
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
// Lecture aléatoire et répétition (PLU-103, src/shared/media-modes.ts) :
// - dans un document qui a une Media Session (gestionnaires lecture,
//   suivant…), l'observateur cherche les boutons du site : d'abord par les
//   sélecteurs connus du site (MEDIA_MODE_HINTS), sinon parmi les boutons
//   accessibles du document, ceux dont le nom parle d'aléatoire ou de
//   répétition et qui sont tout près des flèches précédent / suivant du site
//   (la barre de son lecteur, pas un bouton « Lecture aléatoire » en tête
//   d'une playlist) ;
// - un bouton caché ou désactivé ne compte pas ; leur état est lu par
//   readModeButton (prêté par le preload, comme isSoundElement) ;
// - un MutationObserver limité à ces boutons (leurs attributs) et à leur
//   parent (un bouton remplacé) signale tout changement, un clic dans la page
//   compris ; une recherche dans tout le document n'a lieu qu'au plus une
//   fois par seconde, quand un bouton manque ou a disparu ;
// - les commandes 'shuffle' et 'repeat' cliquent le bouton du site (click(),
//   dans le monde de la page), puis l'état est relu : Plume suit le cycle du
//   site. Un clic refusé ne change rien, l'état reste celui du site.
//
// Réunions (PLU-104, src/shared/media-call.ts) :
// - getUserMedia est enveloppée : l'observateur garde (sans les retenir) les
//   pistes de micro et de caméra que la page obtient, et leurs copies
//   (clone) ; il suit leur fin (ended) et leur réglage enabled ;
// - setMicrophoneActive / setCameraActive de la Media Session sont
//   enveloppées : ce que la page dit de son micro et de sa caméra ;
// - le document est en réunion tant qu'une de ces pistes est vivante, que la
//   page dit son micro ou sa caméra actifs, ou qu'elle a un gestionnaire
//   togglemicrophone / togglecamera ;
// - l'état de chaque périphérique vient, dans l'ordre, de la Media Session,
//   des boutons du site (trouvés comme ceux de l'aléatoire, readCallButton,
//   seulement dans un document qui a obtenu le micro ou la caméra), sinon
//   des pistes elles-mêmes ;
// - les commandes togglemicrophone / togglecamera appellent le gestionnaire
//   de la page, sinon cliquent le bouton du site, sinon (repli Plume)
//   règlent enabled sur les pistes vivantes : du silence, une image noire,
//   sans quitter la réunion. hangup n'appelle que le gestionnaire de la page.
// - Plume ne lit jamais le son ni l'image : aucune analyse, rien d'envoyé
//   au main que ces états.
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
import { callHintFor, readCallButton, type CallDevice } from '../shared/media-call'
import { modeHintFor, readModeButton, type MediaModeKind } from '../shared/media-modes'

// Les fonctions d'origine de la page (play, pause, setActionHandler…) sont
// prises détachées de leur objet, puis toujours appelées avec Reflect.apply
// sur le bon élément : la règle unbound-method n'a pas lieu d'être ici.
/* eslint-disable @typescript-eslint/unbound-method */

// Observateur ajouté à la page. Cette fonction est recopiée telle quelle dans
// la page : elle ne doit rien utiliser d'extérieur. Elle reçoit la fonction
// qui signale les changements, le volume de l'onglet, la règle qui juge si
// un élément est un vrai son (isSoundElement, exécutée par le preload), celle
// qui lit l'état d'un bouton d'aléatoire ou de répétition (readModeButton) et
// les sélecteurs connus du site (null sans), puis, de même, celle qui lit
// l'état d'un bouton du micro ou de la caméra (readCallButton) et leurs
// sélecteurs connus, et renvoie celle qui exécute une commande : une action
// du lecteur (value : le moment où aller, pour seekto), 'shuffle' ou
// 'repeat' (cliquer le bouton du site), ou 'volume' (value : le nouveau
// volume de l'onglet).
function watchMedia(
  report: (state: unknown) => void,
  initialVolume: unknown,
  judgeSound: unknown,
  judgeMode: unknown,
  modeHint: unknown,
  judgeCall: unknown,
  callHint: unknown
): (action: unknown, value?: unknown) => void {
  // Délai de regroupement des changements (une piste qui change déclenche
  // pause, emptied, métadonnées, play…) avant de les signaler.
  const REPORT_DELAY_MS = 150
  // Actions de lecture, puis celles d'une réunion (PLU-104).
  const PLAYBACK_ACTIONS = ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']
  const ACTIONS = [...PLAYBACK_ACTIONS, 'togglemicrophone', 'togglecamera', 'hangup']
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
  const judgeButton =
    typeof judgeMode === 'function'
      ? (judgeMode as (facts: unknown, kind: unknown) => unknown)
      : null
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
      position: readPosition(isPlaying, lead),
      ...readModes(),
      ...readCall()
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

  // Lecture aléatoire et répétition du site (PLU-103, voir plus haut).
  // Recherche dans tout le document au plus une fois par MODE_SCAN_MS ;
  // sans bouton trouvé, nouvel essai toutes les MODE_RETRY_MS, MODE_RETRIES
  // fois (la barre du lecteur du site arrive parfois après sa Media Session).
  const MODE_SCAN_MS = 1000
  const MODE_RETRY_MS = 2000
  const MODE_RETRIES = 5
  // État relu ce délai après un clic, si le site ne l'a pas encore signalé.
  const MODE_SETTLE_MS = 600
  // Boutons examinés au plus, et remontées au plus d'un bouton jusqu'à la
  // barre du lecteur (l'élément qui contient aussi les flèches du site).
  const MAX_MODE_CANDIDATES = 600
  const MODE_BAR_DEPTH = 6
  const MODE_BUTTONS =
    'button, [role="button"], [role="checkbox"], [role="switch"], tp-yt-paper-icon-button'
  // Flèches précédent / suivant du site : elles désignent la barre de son lecteur.
  const ARROW_LABEL = /suivant|next|pr[ée]c[ée]dent|previous/i
  const MODE_ATTRIBUTES = [
    'aria-label',
    'aria-checked',
    'aria-pressed',
    'aria-disabled',
    'title',
    'class',
    'disabled',
    'hidden'
  ]
  // Comme getElementsByTagName : la règle vise des signatures dépréciées,
  // pas celles appelées ici (un sélecteur).
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const queryAll = Document.prototype.querySelectorAll
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const queryOne = Document.prototype.querySelector
  const attributeOf = Element.prototype.getAttribute
  const containsNode = Node.prototype.contains
  const textOf = describe(Node.prototype, 'textContent')?.get
  const clickElement = HTMLElement.prototype.click
  const Observer = MutationObserver
  const observe = Observer.prototype.observe
  const unobserve = Observer.prototype.disconnect
  const hint =
    typeof modeHint === 'object' && modeHint !== null ? (modeHint as Record<string, unknown>) : null
  type ModeKind = 'shuffle' | 'repeat'
  const MODE_KINDS: ModeKind[] = ['shuffle', 'repeat']
  const modeButtons: Record<ModeKind, HTMLElement | null> = { shuffle: null, repeat: null }
  let modeScanAt = Number.NEGATIVE_INFINITY
  let modeRetries = 0
  let modeObserver: MutationObserver | null = null

  const attr = (element: Element, name: string): string | null =>
    apply<Element, [string], string | null>(attributeOf, element, [name])

  // Nom accessible d'un bouton : aria-label, sinon title, sinon son texte.
  const labelOf = (element: Element): string => {
    const text = textOf ? (apply(textOf, element, []) as string | null) : null
    const label = attr(element, 'aria-label') ?? attr(element, 'title') ?? text ?? ''
    return label.replace(/\s+/g, ' ').trim().slice(0, 200)
  }

  // Un bouton qu'on voit et qu'on peut cliquer.
  const isUsable = (element: HTMLElement): boolean => {
    if (!element.isConnected) return false
    if ((element as HTMLButtonElement).disabled || attr(element, 'aria-disabled') === 'true') {
      return false
    }
    return typeof element.checkVisibility === 'function'
      ? element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      : element.getClientRects().length > 0
  }

  // État d'un bouton (readModeButton) : { kind, state }, null si ce n'en est pas un.
  const readButton = (
    element: HTMLElement,
    kind: ModeKind | null
  ): { kind: ModeKind; state: string } | null => {
    if (!judgeButton) return null
    try {
      const result = judgeButton(
        {
          label: labelOf(element),
          checked: attr(element, 'aria-checked'),
          pressed: attr(element, 'aria-pressed'),
          className: attr(element, 'class') ?? ''
        },
        kind
      )
      if (typeof result !== 'object' || result === null) return null
      const { kind: found, state } = result as Record<string, unknown>
      return (found === 'shuffle' || found === 'repeat') && typeof state === 'string'
        ? { kind: found, state }
        : null
    } catch {
      return null
    }
  }

  // Barre du lecteur d'un bouton : son plus proche ancêtre qui contient
  // aussi une flèche du site, au plus MODE_BAR_DEPTH remontées plus haut,
  // rendue par sa profondeur dans le document (plus elle est profonde, plus
  // la barre est resserrée autour des flèches). null au-delà, ou si c'est la
  // page entière (un bouton « Lecture aléatoire » en tête d'une playlist).
  const barDepth = (element: Element, arrows: readonly Element[]): number | null => {
    let node = element.parentElement
    for (let step = 1; node && step <= MODE_BAR_DEPTH; step += 1) {
      const ancestor = node
      if (arrows.some((arrow) => apply<Node, [Node], boolean>(containsNode, ancestor, [arrow]))) {
        if (ancestor === document.body || ancestor === document.documentElement) return null
        let depth = 0
        for (let up = ancestor.parentElement; up; up = up.parentElement) depth += 1
        return depth
      }
      node = node.parentElement
    }
    return null
  }

  // Suit les boutons trouvés : leurs attributs, et leur parent (un bouton
  // remplacé par le site).
  const watchModes = (): void => {
    modeObserver ??= new Observer(changed)
    apply(unobserve, modeObserver, [])
    for (const kind of MODE_KINDS) {
      const element = modeButtons[kind]
      if (!element) continue
      apply(observe, modeObserver, [
        element,
        { attributes: true, attributeFilter: MODE_ATTRIBUTES }
      ])
      if (element.parentElement) {
        apply(observe, modeObserver, [element.parentElement, { childList: true }])
      }
    }
  }

  // Cherche les boutons du site : ses sélecteurs connus, puis les boutons
  // accessibles du document, au plus près de ses flèches.
  const findModes = (): void => {
    modeScanAt = clock()
    const found: Record<ModeKind, HTMLElement | null> = { shuffle: null, repeat: null }
    for (const kind of MODE_KINDS) {
      const selector = hint?.[kind]
      if (typeof selector !== 'string') continue
      try {
        const element: unknown = apply(queryOne, document, [selector])
        if (element instanceof HTMLElement && isUsable(element)) found[kind] = element
      } catch {
        // Sélecteur refusé : la recherche générique prend le relais.
      }
    }
    if (!found.shuffle || !found.repeat) {
      const buttons = [...(apply(queryAll, document, [MODE_BUTTONS]) as NodeListOf<Element>)]
        .slice(0, MAX_MODE_CANDIDATES)
        .filter((element): element is HTMLElement => element instanceof HTMLElement)
      const arrows = buttons.filter(
        (element) => ARROW_LABEL.test(labelOf(element)) && isUsable(element)
      )
      // Celui de la barre la plus resserrée autour des flèches, pour chaque
      // genre que les indices du site n'ont pas trouvé.
      const best: Record<ModeKind, number> = {
        shuffle: found.shuffle ? Infinity : -1,
        repeat: found.repeat ? Infinity : -1
      }
      for (const element of arrows.length > 0 ? buttons : []) {
        const result = readButton(element, null)
        if (!result) continue
        const depth = barDepth(element, arrows)
        if (depth === null || depth <= best[result.kind] || !isUsable(element)) continue
        best[result.kind] = depth
        found[result.kind] = element
      }
    }
    const isSame = MODE_KINDS.every((kind) => found[kind] === modeButtons[kind])
    modeButtons.shuffle = found.shuffle
    modeButtons.repeat = found.repeat
    if (found.shuffle || found.repeat) modeRetries = 0
    if (!isSame) watchModes()
  }

  // État des boutons du site, pour le rapport : null pour un bouton absent,
  // caché ou désactivé. Seuls les documents qui ont une Media Session les
  // cherchent (une simple vidéo n'a ni aléatoire ni répétition).
  const readModes = (): { shuffle: string | null; repeat: string | null } => {
    const modes: { shuffle: string | null; repeat: string | null } = {
      shuffle: null,
      repeat: null
    }
    if (!PLAYBACK_ACTIONS.some((action) => handlers.has(action)) || !judgeButton) return modes
    const isStale = MODE_KINDS.some((kind) => {
      const element = modeButtons[kind]
      return !element || !isUsable(element)
    })
    if (isStale && clock() - modeScanAt >= MODE_SCAN_MS) findModes()
    for (const kind of MODE_KINDS) {
      const element = modeButtons[kind]
      const result = element && isUsable(element) ? readButton(element, kind) : null
      modes[kind] = result?.kind === kind ? result.state : null
    }
    if (!modes.shuffle && !modes.repeat && modeRetries < MODE_RETRIES) {
      modeRetries += 1
      schedule(changed, MODE_RETRY_MS)
    }
    return modes
  }

  const forgetModes = (): void => {
    modeButtons.shuffle = null
    modeButtons.repeat = null
    modeScanAt = Number.NEGATIVE_INFINITY
    modeRetries = 0
    if (modeObserver) apply(unobserve, modeObserver, [])
  }

  // Clique le bouton du site (retrouvé s'il a disparu), puis relit son état :
  // le site décide du nouvel état, Plume le suit.
  const pressMode = (kind: ModeKind): void => {
    let element = modeButtons[kind]
    if (!element || !isUsable(element)) {
      findModes()
      element = modeButtons[kind]
    }
    if (element && isUsable(element)) apply(clickElement, element, [])
    changed()
    schedule(changed, MODE_SETTLE_MS)
  }

  // Réunions (PLU-104, voir plus haut).
  type CallKind = 'microphone' | 'camera'
  const CALL_KINDS: CallKind[] = ['microphone', 'camera']
  const TOGGLE_OF: Record<CallKind, string> = {
    microphone: 'togglemicrophone',
    camera: 'togglecamera'
  }
  const TRACK_KIND_OF: Record<CallKind, string> = { microphone: 'audio', camera: 'video' }
  const CALL_ATTRIBUTES = [
    'aria-label',
    'aria-pressed',
    'aria-checked',
    'aria-disabled',
    'data-is-muted',
    'title',
    'class',
    'disabled',
    'hidden'
  ]
  const judgeCallButton =
    typeof judgeCall === 'function'
      ? (judgeCall as (facts: unknown, kind: unknown) => unknown)
      : null
  const callHints =
    typeof callHint === 'object' && callHint !== null ? (callHint as Record<string, unknown>) : null
  const hasTracks = typeof MediaStreamTrack === 'function' && typeof MediaStream === 'function'
  const trackProto = hasTracks ? MediaStreamTrack.prototype : null
  const kindOf = trackProto ? describe(trackProto, 'kind')?.get : undefined
  const readyStateOf = trackProto ? describe(trackProto, 'readyState')?.get : undefined
  const enabledProperty = trackProto ? describe(trackProto, 'enabled') : undefined
  const getEnabled = enabledProperty?.get
  const setEnabled = enabledProperty?.set
  const cloneTrack = trackProto?.clone
  const getTracks = hasTracks ? MediaStream.prototype.getTracks : undefined
  // Pistes de micro et de caméra obtenues par la page, sans les retenir.
  const callTracks = new Set<WeakRef<MediaStreamTrack>>()
  const knownTracks = new WeakSet<MediaStreamTrack>()
  // Ce que la page dit de son micro et de sa caméra (setMicrophoneActive,
  // setCameraActive) ; null tant qu'elle n'a rien dit.
  const sessionActive: Record<CallKind, boolean | null> = { microphone: null, camera: null }
  // Le document a obtenu le micro ou la caméra : on peut chercher les
  // boutons du site.
  let hasCallTracks = false
  const callButtons: Record<CallKind, HTMLElement | null> = { microphone: null, camera: null }
  let callScanAt = Number.NEGATIVE_INFINITY
  let callObserver: MutationObserver | null = null

  // Retient une piste de micro ou de caméra, et suit sa fin.
  const adoptTrack = (track: unknown): void => {
    if (!hasTracks || !(track instanceof MediaStreamTrack) || knownTracks.has(track)) return
    knownTracks.add(track)
    callTracks.add(new WeakReference(track))
    hasCallTracks = true
    apply(listen, track, ['ended', changed])
    changed()
  }

  // État des pistes vivantes d'un périphérique : 'on' si l'une est active,
  // 'off' si toutes sont coupées (enabled = false), null sans piste vivante.
  const tracksOf = (kind: CallKind): MediaStreamTrack[] => {
    const tracks: MediaStreamTrack[] = []
    if (!kindOf || !readyStateOf) return tracks
    for (const ref of callTracks) {
      const track = ref.deref()
      if (!track) {
        callTracks.delete(ref)
        continue
      }
      if (apply(readyStateOf, track, []) !== 'live') continue
      if (apply(kindOf, track, []) === TRACK_KIND_OF[kind]) tracks.push(track)
    }
    return tracks
  }
  const trackState = (kind: CallKind): string | null => {
    const tracks = tracksOf(kind)
    if (tracks.length === 0 || !getEnabled) return null
    return tracks.some((track) => apply(getEnabled, track, []) === true) ? 'on' : 'off'
  }

  // État d'un bouton du site (readCallButton) : { kind, state, score }.
  const readCallFacts = (
    element: HTMLElement,
    kind: CallKind | null
  ): { kind: CallKind; state: string; score: number } | null => {
    if (!judgeCallButton) return null
    try {
      const result = judgeCallButton(
        {
          label: labelOf(element),
          pressed: attr(element, 'aria-pressed'),
          checked: attr(element, 'aria-checked'),
          muted: attr(element, 'data-is-muted')
        },
        kind
      )
      if (typeof result !== 'object' || result === null) return null
      const { kind: found, state, score } = result as Record<string, unknown>
      return (found === 'microphone' || found === 'camera') &&
        (state === 'on' || state === 'off') &&
        typeof score === 'number'
        ? { kind: found, state, score }
        : null
    } catch {
      return null
    }
  }

  // Suit les boutons trouvés : leurs attributs, et leur parent (un bouton
  // remplacé par le site).
  const watchCallButtons = (): void => {
    callObserver ??= new Observer(changed)
    apply(unobserve, callObserver, [])
    for (const kind of CALL_KINDS) {
      const element = callButtons[kind]
      if (!element) continue
      apply(observe, callObserver, [
        element,
        { attributes: true, attributeFilter: CALL_ATTRIBUTES }
      ])
      if (element.parentElement) {
        apply(observe, callObserver, [element.parentElement, { childList: true }])
      }
    }
  }

  // Cherche les boutons du micro et de la caméra : les sélecteurs connus du
  // site, puis les boutons accessibles du document ; pour chaque
  // périphérique, celui qui dit le plus clairement son état (le premier
  // trouvé, à égalité).
  const findCallButtons = (): void => {
    callScanAt = clock()
    const found: Record<CallKind, HTMLElement | null> = { microphone: null, camera: null }
    for (const kind of CALL_KINDS) {
      const selector = callHints?.[kind]
      if (typeof selector !== 'string') continue
      try {
        const element: unknown = apply(queryOne, document, [selector])
        if (element instanceof HTMLElement && isUsable(element)) found[kind] = element
      } catch {
        // Sélecteur refusé : la recherche générique prend le relais.
      }
    }
    if (!found.microphone || !found.camera) {
      const best: Record<CallKind, number> = {
        microphone: found.microphone ? Infinity : 0,
        camera: found.camera ? Infinity : 0
      }
      const buttons = [...(apply(queryAll, document, [MODE_BUTTONS]) as NodeListOf<Element>)]
      for (const element of buttons.slice(0, MAX_MODE_CANDIDATES)) {
        if (!(element instanceof HTMLElement)) continue
        const result = readCallFacts(element, null)
        if (!result || result.score <= best[result.kind] || !isUsable(element)) continue
        best[result.kind] = result.score
        found[result.kind] = element
      }
    }
    const isSame = CALL_KINDS.every((kind) => found[kind] === callButtons[kind])
    callButtons.microphone = found.microphone
    callButtons.camera = found.camera
    if (!isSame) watchCallButtons()
  }

  // Bouton du site d'un périphérique (retrouvé s'il a disparu, au plus une
  // fois par MODE_SCAN_MS), null sans.
  const callButtonOf = (kind: CallKind, force = false): HTMLElement | null => {
    if (!hasCallTracks || !judgeCallButton) return null
    const isStale = CALL_KINDS.some((other) => {
      const element = callButtons[other]
      return !element || !isUsable(element)
    })
    if (isStale && (force || clock() - callScanAt >= MODE_SCAN_MS)) findCallButtons()
    const element = callButtons[kind]
    return element && isUsable(element) ? element : null
  }

  // Micro et caméra, pour le rapport. Hors réunion, rien.
  const readCall = (): {
    microphone: string | null
    camera: string | null
    canHangUp: boolean
    fallbackDevices: string[]
  } => {
    const idle = { microphone: null, camera: null, canHangUp: false, fallbackDevices: [] }
    const live = { microphone: trackState('microphone'), camera: trackState('camera') }
    const isInCall =
      live.microphone !== null ||
      live.camera !== null ||
      sessionActive.microphone === true ||
      sessionActive.camera === true ||
      handlers.has('togglemicrophone') ||
      handlers.has('togglecamera')
    if (!isInCall) return idle
    const states: Record<CallKind, string | null> = { microphone: null, camera: null }
    const fallbackDevices: string[] = []
    for (const kind of CALL_KINDS) {
      // La page a dit l'état (Media Session), sinon son bouton, sinon les
      // pistes ; un périphérique que la page peut piloter, mais dont on ne
      // sait rien, est coupé.
      const said = sessionActive[kind]
      const hasHandler = handlers.has(TOGGLE_OF[kind])
      if (hasHandler || said !== null) {
        states[kind] =
          said === null ? (live[kind] ?? (hasHandler ? 'off' : null)) : said ? 'on' : 'off'
        continue
      }
      const button = callButtonOf(kind)
      const result = button ? readCallFacts(button, kind) : null
      if (result) {
        states[kind] = result.state
        continue
      }
      states[kind] = live[kind]
      if (live[kind] !== null) fallbackDevices.push(kind)
    }
    return {
      microphone: states.microphone,
      camera: states.camera,
      canHangUp: handlers.has('hangup'),
      fallbackDevices
    }
  }

  // Coupe ou rétablit un périphérique sans gestionnaire de la page : le
  // bouton du site, sinon (repli Plume) les pistes vivantes elles-mêmes.
  const toggleDevice = (kind: CallKind): void => {
    const button = callButtonOf(kind, true)
    if (button) {
      apply(clickElement, button, [])
    } else if (setEnabled) {
      const enable = trackState(kind) !== 'on'
      for (const track of tracksOf(kind)) apply(setEnabled, track, [enable])
    }
    changed()
    schedule(changed, MODE_SETTLE_MS)
  }

  // getUserMedia : les pistes obtenues sont suivies. L'appel reste celui
  // d'origine, sa promesse aussi (refus compris).
  const devicesProto = typeof MediaDevices === 'function' ? MediaDevices.prototype : null
  const getUserMedia = devicesProto?.getUserMedia
  if (devicesProto && getUserMedia && getTracks) {
    define(devicesProto, 'getUserMedia', {
      ...describe(devicesProto, 'getUserMedia'),
      value: {
        getUserMedia(this: MediaDevices) {
          // eslint-disable-next-line prefer-rest-params -- mêmes arguments, tels quels
          const result: unknown = apply(getUserMedia, this, arguments)
          try {
            if (result instanceof Promise) {
              void apply(then, result, [
                (stream: unknown) => {
                  try {
                    if (!(stream instanceof MediaStream)) return
                    for (const track of apply(getTracks, stream, [])) adoptTrack(track)
                  } catch {
                    // Les pistes restent à la page, sans suivi.
                  }
                },
                ignore
              ])
            }
          } catch {
            // Rien ne doit gêner la page.
          }
          return result
        }
      }.getUserMedia
    })
  }

  // Copie d'une piste suivie (la page envoie souvent une copie à ses
  // correspondants) : suivie elle aussi.
  if (trackProto && cloneTrack) {
    define(trackProto, 'clone', {
      ...describe(trackProto, 'clone'),
      value: {
        clone(this: MediaStreamTrack) {
          // eslint-disable-next-line prefer-rest-params -- mêmes arguments, tels quels
          const copy: unknown = apply(cloneTrack, this, arguments)
          try {
            if (knownTracks.has(this)) adoptTrack(copy)
          } catch {
            // La copie reste à la page, sans suivi.
          }
          return copy
        }
      }.clone
    })
  }

  // La page coupe ou rétablit elle-même une piste suivie : à signaler.
  if (trackProto && enabledProperty && getEnabled && setEnabled) {
    define(trackProto, 'enabled', {
      ...enabledProperty,
      set: {
        enabled(this: MediaStreamTrack, value: unknown) {
          apply(setEnabled, this, [value])
          if (knownTracks.has(this)) changed()
        }
      }.enabled
    })
  }

  // Ce que la page dit de son micro et de sa caméra (Media Session).
  if (session && sessionProto) {
    for (const [kind, name] of [
      ['microphone', 'setMicrophoneActive'],
      ['camera', 'setCameraActive']
    ] as const) {
      const property = describe(sessionProto, name)
      const original: unknown = property?.value
      if (!property || typeof original !== 'function') continue
      define(sessionProto, name, {
        ...property,
        value: {
          [name](this: MediaSession, active: unknown) {
            // L'appel d'origine d'abord : il lève ses erreurs habituelles.
            // eslint-disable-next-line prefer-rest-params -- mêmes arguments, tels quels
            const result: unknown = apply(original as () => unknown, this, arguments)
            if (this === session) {
              sessionActive[kind] = Boolean(active)
              changed()
            }
            return result
          }
        }[name]
      })
    }
  }

  const forgetCall = (): void => {
    callButtons.microphone = null
    callButtons.camera = null
    callScanAt = Number.NEGATIVE_INFINITY
    if (callObserver) apply(unobserve, callObserver, [])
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
      forgetModes()
      forgetCall()
      try {
        report({
          isPlaying: false,
          canControl: false,
          hasSoundElement: false,
          title: '',
          artist: '',
          artwork: [],
          actions: [],
          position: null,
          shuffle: null,
          repeat: null,
          microphone: null,
          camera: null,
          canHangUp: false,
          fallbackDevices: []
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
      if (action === 'shuffle' || action === 'repeat') {
        pressMode(action)
        return
      }
      if (typeof action !== 'string' || !ACTIONS.includes(action)) return
      if (action === 'seekto' && (typeof time !== 'number' || !isFiniteNumber(time))) return
      const handler = handlers.get(action)
      if (typeof handler === 'function') {
        apply(handler, session, [action === 'seekto' ? { action, seekTime: time } : { action }])
        return
      }
      // Réunion sans gestionnaire : le bouton du site, sinon le repli Plume ;
      // raccrocher n'existe qu'avec le gestionnaire de la page.
      if (action === 'togglemicrophone' || action === 'togglecamera') {
        toggleDevice(action === 'togglemicrophone' ? 'microphone' : 'camera')
        return
      }
      if (action === 'hangup') return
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
      (facts: MediaElementFacts) => isSoundElement(facts),
      // La lecture des boutons d'aléatoire et de répétition (PLU-103,
      // src/shared/media-modes.ts), de même : ce que la page envoie est
      // vérifié avant d'être lu.
      (facts: unknown, kind: unknown) => {
        if (typeof facts !== 'object' || facts === null) return null
        const { label, checked, pressed, className } = facts as Record<string, unknown>
        const text = (value: unknown): string | null =>
          typeof value === 'string' ? value.slice(0, 300) : null
        return readModeButton(
          {
            label: text(label) ?? '',
            checked: text(checked),
            pressed: text(pressed),
            className: text(className) ?? ''
          },
          kind === 'shuffle' || kind === 'repeat' ? (kind satisfies MediaModeKind) : null
        )
      },
      // Sélecteurs connus du site, recopiés dans la page.
      modeHintFor(location.hostname),
      // La lecture des boutons du micro et de la caméra (PLU-104,
      // src/shared/media-call.ts), de même, et leurs sélecteurs connus.
      (facts: unknown, kind: unknown) => {
        if (typeof facts !== 'object' || facts === null) return null
        const { label, pressed, checked, muted } = facts as Record<string, unknown>
        const text = (value: unknown): string | null =>
          typeof value === 'string' ? value.slice(0, 300) : null
        return readCallButton(
          {
            label: text(label) ?? '',
            pressed: text(pressed),
            checked: text(checked),
            muted: text(muted)
          },
          kind === 'microphone' || kind === 'camera' ? (kind satisfies CallDevice) : null
        )
      },
      callHintFor(location.hostname)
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
