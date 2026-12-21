// Tests du mini-lecteur (media.ts), lancés par npm test (lanceur de tests
// intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { COMMANDS } from './commands.ts'
import {
  dismissMedia,
  formatMediaTime,
  hasMediaSound,
  holdMediaArrows,
  isSoundElement,
  MEDIA_ARROWS_HOLD_MS,
  MEDIA_PAUSE_HIDE_MS,
  MIN_SOUND_DURATION_S,
  mediaActionFor,
  mediaElapsed,
  mediaPreviousOf,
  mediaSeekTarget,
  nextMediaExpiry,
  parseMediaReport,
  pickArtwork,
  promoteMedia,
  siteName,
  updateMediaQueue,
  withHeldArrows,
  type MediaEntry,
  type MediaReport
} from './media.ts'

const playing = (id: number) => ({ id, isPlaying: true, isHeard: true, hasSound: true })
const paused = (id: number) => ({ id, isPlaying: false, isHeard: false, hasSound: true })
const silent = (id: number) => ({ id, isPlaying: false, isHeard: false, hasSound: false })
// Un onglet entendu sans son pilotable (Web Audio d'un jeu, bruit court).
const noise = (id: number) => ({ id, isPlaying: false, isHeard: true, hasSound: false })
// Un onglet en réunion (PLU-104), où personne ne parle, ou quelqu'un parle.
const calling = (id: number, isHeard = false) => ({
  id,
  isPlaying: isHeard,
  isHeard,
  hasSound: false,
  inCall: true
})

// Entrée de la file : par défaut, un onglet chargé à 0 sans être lancé.
const entry = (tabId: number, fields: Partial<MediaEntry> = {}): MediaEntry => ({
  tabId,
  addedAt: 0,
  startedAt: null,
  heardAt: null,
  leavesAt: null,
  isDismissed: false,
  chosenAt: null,
  ...fields
})

const ids = (queue: readonly MediaEntry[]): number[] => queue.map(({ tabId }) => tabId)

describe('isSoundElement', () => {
  const video = {
    hasSource: true,
    duration: 240,
    isMuted: false,
    isLooping: false,
    hasControls: false,
    wasHeard: false
  }

  test('une vidéo ou une musique jamais lancée est un son', () => {
    assert.equal(isSoundElement(video), true)
  })

  test('un direct (radio) ou une durée encore inconnue aussi', () => {
    assert.equal(isSoundElement({ ...video, duration: Infinity }), true)
    assert.equal(isSoundElement({ ...video, duration: Number.NaN }), true)
  })

  test('rien sans source', () => {
    assert.equal(isSoundElement({ ...video, hasSource: false }), false)
  })

  test('les vidéos décoratives ne comptent pas', () => {
    // Muette par la page (fond de page, aperçu au survol, pub muette).
    assert.equal(isSoundElement({ ...video, isMuted: true }), false)
    // En boucle sans contrôles (fond de page d'un site vitrine).
    assert.equal(isSoundElement({ ...video, isLooping: true }), false)
    assert.equal(isSoundElement({ ...video, isLooping: true, hasControls: true }), true)
    // Très courte : un bruit d'interface, même entendu.
    assert.equal(isSoundElement({ ...video, duration: MIN_SOUND_DURATION_S - 1 }), false)
    assert.equal(isSoundElement({ ...video, duration: 2, wasHeard: true }), false)
  })

  test('un son déjà entendu reste un son, même coupé ensuite sur le site', () => {
    assert.equal(isSoundElement({ ...video, isMuted: true, wasHeard: true }), true)
  })
})

describe('hasMediaSound', () => {
  const report = { hasSoundElement: false, title: '', actions: [] }

  test('un vrai son, ou une Media Session qui annonce une piste ou la lecture', () => {
    assert.equal(hasMediaSound(report), false)
    assert.equal(hasMediaSound({ ...report, hasSoundElement: true }), true)
    assert.equal(hasMediaSound({ ...report, title: 'Clair de lune' }), true)
    assert.equal(hasMediaSound({ ...report, actions: ['play'] }), true)
    assert.equal(hasMediaSound({ ...report, actions: ['nexttrack'] }), false)
  })
})

describe('updateMediaQueue', () => {
  test('rien ne s’affiche sans onglet en son', () => {
    assert.deepEqual(updateMediaQueue([], [silent(1), silent(2)], 0), [])
  })

  test('un onglet qu’on entend entre dans le lecteur, en lecture', () => {
    assert.deepEqual(updateMediaQueue([], [silent(1), playing(2)], 5), [
      entry(2, { addedAt: 5, startedAt: 5, heardAt: 5 })
    ])
  })

  test('une page chargée avec un son jamais lancé entre aussi, sans être lancée', () => {
    assert.deepEqual(updateMediaQueue([], [paused(1)], 5), [entry(1, { addedAt: 5 })])
  })

  test('une page qui joue sans qu’on l’entende ni avoir de son (vidéo muette) n’entre pas', () => {
    const muted = { id: 1, isPlaying: true, isHeard: false, hasSound: false }
    assert.deepEqual(updateMediaQueue([], [muted], 0), [])
  })

  test('ce qui joue d’abord, le plus récemment lancé en tête', () => {
    const first = updateMediaQueue([], [playing(1), silent(2)], 0)
    assert.deepEqual(ids(updateMediaQueue(first, [playing(1), playing(2)], 10)), [2, 1])
  })

  test('une page chargée ne passe pas devant ce qui joue ou est en pause', () => {
    const queue = [entry(1, { startedAt: 0, heardAt: 0 }), entry(2, { heardAt: 5 })]
    assert.deepEqual(
      ids(updateMediaQueue(queue, [playing(1), paused(2), paused(3)], 10)),
      [1, 2, 3]
    )
  })

  test('en pause : du plus récemment entendu au plus ancien', () => {
    // La musique (1) mise en pause, puis la vidéo (2) lancée et mise en pause.
    let queue = updateMediaQueue([], [playing(1), silent(2)], 0)
    queue = updateMediaQueue(queue, [paused(1), silent(2)], 10)
    queue = updateMediaQueue(queue, [paused(1), playing(2)], 20)
    queue = updateMediaQueue(queue, [paused(1), paused(2)], 30)
    assert.deepEqual(ids(queue), [2, 1])
    assert.deepEqual(
      queue.map(({ heardAt }) => heardAt),
      [30, 10]
    )
    // La musique relancée depuis le lecteur repasse en tête.
    assert.deepEqual(ids(updateMediaQueue(queue, [playing(1), paused(2)], 40)), [1, 2])
  })

  test('jamais lancés : du plus récemment chargé au plus ancien', () => {
    let queue = updateMediaQueue([], [paused(1)], 0)
    queue = updateMediaQueue(queue, [paused(1), paused(2)], 10)
    assert.deepEqual(ids(queue), [2, 1])
  })

  test('un onglet en pause avec un son pilotable reste, même après des heures', () => {
    const queue = [entry(1, { heardAt: 0 })]
    assert.deepEqual(updateMediaQueue(queue, [paused(1)], 10 * 60 * 60 * 1000), queue)
  })

  test('un onglet entendu sans son pilotable part 30 s après s’être tu', () => {
    let queue = updateMediaQueue([], [noise(1)], 0)
    queue = updateMediaQueue(queue, [silent(1)], 100)
    assert.equal(queue[0]?.leavesAt, 100 + MEDIA_PAUSE_HIDE_MS)
    assert.equal(updateMediaQueue(queue, [silent(1)], 100 + MEDIA_PAUSE_HIDE_MS - 1).length, 1)
    assert.deepEqual(updateMediaQueue(queue, [silent(1)], 100 + MEDIA_PAUSE_HIDE_MS), [])
  })

  test('une page jamais lancée qui n’a plus de son part aussitôt', () => {
    assert.deepEqual(updateMediaQueue([entry(1)], [silent(1)], 10), [])
  })

  test('un onglet fermé quitte le lecteur aussitôt, même en lecture', () => {
    const queue = [entry(1, { startedAt: 0, heardAt: 0 }), entry(2, { startedAt: 0, heardAt: 0 })]
    assert.deepEqual(ids(updateMediaQueue(queue, [playing(2)], 0)), [2])
  })

  test('une piste retirée le reste en pause, et revient quand elle rejoue', () => {
    const queue = dismissMedia([entry(1, { heardAt: 0 }), entry(2)], 1)
    assert.equal(queue[0]?.isDismissed, true)
    assert.equal(queue[1]?.isDismissed, false)
    const still = updateMediaQueue(queue, [paused(1), paused(2)], 10)
    assert.equal(still.find(({ tabId }) => tabId === 1)?.isDismissed, true)
    const back = updateMediaQueue(still, [playing(1), paused(2)], 20)
    assert.deepEqual(
      back.map(({ tabId, isDismissed }) => [tabId, isDismissed]),
      [
        [1, false],
        [2, false]
      ]
    )
  })
})

describe('updateMediaQueue : réunions (PLU-104)', () => {
  test('une réunion entre sans son, devant une musique en pause', () => {
    let queue = updateMediaQueue([], [paused(1)], 0)
    queue = updateMediaQueue(queue, [paused(1), calling(2)], 10)
    assert.deepEqual(ids(queue), [2, 1])
    assert.equal(queue[0]?.inCall, true)
    assert.equal(queue[1]?.inCall, undefined)
  })

  test('une musique qui joue reste devant la réunion', () => {
    let queue = updateMediaQueue([], [calling(1)], 0)
    queue = updateMediaQueue(queue, [calling(1), playing(2)], 10)
    assert.deepEqual(ids(queue), [2, 1])
  })

  test('la réunion garde son rang quand les autres parlent ou se taisent', () => {
    let queue = updateMediaQueue([], [playing(1), calling(2)], 0)
    queue = updateMediaQueue(queue, [paused(1), calling(2)], 10)
    queue = updateMediaQueue(queue, [paused(1), calling(2, true)], 20)
    assert.deepEqual(ids(queue), [2, 1])
    queue = updateMediaQueue(queue, [playing(1), calling(2, true)], 30)
    assert.deepEqual(ids(queue), [1, 2])
  })

  test('fin de la réunion : la piste part aussitôt, même entendue', () => {
    let queue = updateMediaQueue([], [calling(1, true)], 0)
    queue = updateMediaQueue(queue, [calling(1)], 10)
    assert.deepEqual(updateMediaQueue(queue, [silent(1)], 20), [])
  })

  test('une réunion ne reste pas retirée', () => {
    const queue = dismissMedia([entry(1, { heardAt: 0 })], 1)
    assert.equal(updateMediaQueue(queue, [calling(1)], 10)[0]?.isDismissed, false)
  })
})

describe('promoteMedia : la piste mise en grand (PLU-105)', () => {
  // La musique (1) mise en pause à 10, puis la vidéo (2) lancée et mise en
  // pause à 30 : la vidéo est en grand, la musique dessous.
  const twoPaused = (): MediaEntry[] => {
    let queue = updateMediaQueue([], [playing(1), silent(2)], 0)
    queue = updateMediaQueue(queue, [paused(1), silent(2)], 10)
    queue = updateMediaQueue(queue, [paused(1), playing(2)], 20)
    return updateMediaQueue(queue, [paused(1), paused(2)], 30)
  }

  test('choisie puis rien : elle passe en tête et y reste', () => {
    let queue = promoteMedia(twoPaused(), 1, 40)
    assert.deepEqual(ids(queue), [1, 2])
    assert.equal(queue[0]?.chosenAt, 40)
    queue = updateMediaQueue(queue, [paused(1), paused(2)], 50)
    assert.deepEqual(ids(queue), [1, 2])
    assert.equal(queue[0]?.chosenAt, 40)
  })

  test('choisie puis une autre piste lancée : celle-ci passe devant, et le choix tombe', () => {
    let queue = promoteMedia(twoPaused(), 1, 40)
    queue = updateMediaQueue(queue, [paused(1), playing(2)], 50)
    assert.deepEqual(ids(queue), [2, 1])
    assert.equal(queue[1]?.chosenAt, null)
    // La vidéo remise en pause : la musique ne revient pas en grand.
    queue = updateMediaQueue(queue, [paused(1), paused(2)], 60)
    assert.deepEqual(ids(queue), [2, 1])
  })

  test('une piste qui jouait déjà avant le choix ne le fait pas tomber', () => {
    let queue = updateMediaQueue([], [playing(1), paused(2)], 0)
    queue = promoteMedia(queue, 2, 10)
    assert.deepEqual(ids(queue), [2, 1])
    queue = updateMediaQueue(queue, [playing(1), paused(2)], 20)
    assert.deepEqual(ids(queue), [2, 1])
  })

  test('une piste jamais lancée passe en tête, devant ce qui joue', () => {
    let queue = updateMediaQueue([], [playing(1), paused(2)], 0)
    assert.deepEqual(ids(queue), [1, 2])
    queue = promoteMedia(queue, 2, 10)
    assert.deepEqual(ids(queue), [2, 1])
    assert.equal(queue[0]?.startedAt, null)
  })

  test('la piste choisie relancée reste en tête, sans que son choix tombe', () => {
    let queue = promoteMedia(twoPaused(), 1, 40)
    queue = updateMediaQueue(queue, [playing(1), paused(2)], 50)
    assert.deepEqual(ids(queue), [1, 2])
    assert.equal(queue[0]?.chosenAt, 40)
  })

  test('deux choix successifs : le second remplace le premier', () => {
    let queue = updateMediaQueue([], [paused(1), paused(2), paused(3)], 0)
    queue = promoteMedia(queue, 1, 10)
    queue = promoteMedia(queue, 2, 20)
    assert.equal(ids(queue)[0], 2)
    assert.deepEqual(
      queue.filter(({ chosenAt }) => chosenAt !== null).map(({ tabId }) => tabId),
      [2]
    )
  })

  test('piste choisie fermée : la file reprend son ordre normal', () => {
    let queue = updateMediaQueue([], [paused(1)], 0)
    queue = updateMediaQueue(queue, [paused(1), paused(2)], 5)
    queue = updateMediaQueue(queue, [paused(1), paused(2), paused(3)], 8)
    assert.deepEqual(ids(queue), [3, 2, 1])
    queue = promoteMedia(queue, 1, 10)
    assert.deepEqual(ids(queue), [1, 3, 2])
    queue = updateMediaQueue(queue, [paused(2), paused(3)], 20)
    assert.deepEqual(ids(queue), [3, 2])
    // Rouverte (ou revenue après une navigation), elle n'est plus choisie.
    queue = updateMediaQueue(queue, [paused(1), paused(2), paused(3)], 30)
    assert.deepEqual(ids(queue), [1, 3, 2])
    assert.equal(queue[0]?.chosenAt, null)
  })

  test('piste choisie retirée (×) : le choix tombe', () => {
    const queue = dismissMedia(promoteMedia(twoPaused(), 1, 40), 1)
    assert.equal(queue.find(({ tabId }) => tabId === 1)?.chosenAt, null)
  })

  test('les voix d’une réunion ne font pas tomber le choix', () => {
    let queue = updateMediaQueue([], [paused(1), calling(2)], 0)
    assert.deepEqual(ids(queue), [2, 1])
    queue = promoteMedia(queue, 1, 10)
    queue = updateMediaQueue(queue, [paused(1), calling(2, true)], 20)
    assert.deepEqual(ids(queue), [1, 2])
  })

  test('un onglet absent de la file : rien ne change', () => {
    const queue = twoPaused()
    assert.deepEqual(promoteMedia(queue, 9, 40), queue)
  })
})

describe('nextMediaExpiry', () => {
  test('aucun onglet sur le départ : rien à prévoir', () => {
    assert.equal(nextMediaExpiry([entry(1, { startedAt: 0 }), entry(2, { heardAt: 0 })], 0), null)
  })

  test('délai jusqu’au départ du premier', () => {
    const queue = [entry(1, { leavesAt: 5000 }), entry(2, { leavesAt: 3000 })]
    assert.equal(nextMediaExpiry(queue, 2000), 1000)
  })

  test('un délai déjà passé vaut zéro', () => {
    assert.equal(nextMediaExpiry([entry(1, { leavesAt: 0 })], 5000), 0)
  })
})

describe('mediaActionFor', () => {
  const track = {
    isPlaying: true,
    canPlayPause: true,
    canPrevious: false,
    canNext: true,
    previousRestarts: false
  }

  test('lecture / pause selon l’état de la piste', () => {
    assert.equal(mediaActionFor(track, 'playPause'), 'pause')
    assert.equal(mediaActionFor({ ...track, isPlaying: false }, 'playPause'), 'play')
  })

  test('rien quand la page ne propose pas la commande', () => {
    assert.equal(mediaActionFor(track, 'previous'), null)
    assert.equal(mediaActionFor(track, 'next'), 'nexttrack')
    assert.equal(mediaActionFor({ ...track, canPlayPause: false }, 'playPause'), null)
  })

  test('précédent : la piste précédente de la page, sauf retour au début', () => {
    assert.equal(mediaActionFor({ ...track, canPrevious: true }, 'previous'), 'previoustrack')
    const restarts = { ...track, canPrevious: true, previousRestarts: true }
    assert.equal(mediaActionFor(restarts, 'previous'), null)
  })
})

describe('mediaPreviousOf', () => {
  test('le gestionnaire de la page d’abord, comme dans les lecteurs de musique', () => {
    assert.equal(mediaPreviousOf(['play', 'previoustrack', 'seekto'], true), 'track')
    assert.equal(mediaPreviousOf(['previoustrack'], false), 'track')
  })

  test('sans piste précédente, retour au début si on peut se déplacer dans la piste', () => {
    // Vidéo YouTube seule : play, pause et seekto, ni précédent ni suivant.
    assert.equal(mediaPreviousOf(['play', 'pause', 'seekto'], true), 'restart')
    assert.equal(mediaPreviousOf([], true), 'restart')
  })

  test('pas de flèche pour un direct ou une piste sans position', () => {
    assert.equal(mediaPreviousOf(['play', 'pause', 'nexttrack'], false), null)
  })
})

describe('holdMediaArrows', () => {
  const arrows = ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'] as const
  const plain = ['play', 'pause', 'seekto'] as const

  test('les flèches que la page retire toutes les deux sont gardées', () => {
    // Nouvelle vidéo d'une playlist YouTube : les gestionnaires partent le temps de la pub.
    assert.deepEqual(holdMediaArrows(null, arrows, plain, 1000), {
      actions: ['previoustrack', 'nexttrack'],
      since: 1000
    })
  })

  test('gardées pendant le délai, même si la page envoie d’autres rapports', () => {
    const hold = { actions: ['nexttrack' as const], since: 1000 }
    assert.equal(holdMediaArrows(hold, plain, plain, 1000 + MEDIA_ARROWS_HOLD_MS - 1), hold)
  })

  test('plus gardées une fois le délai passé', () => {
    const hold = { actions: ['nexttrack' as const], since: 1000 }
    assert.equal(holdMediaArrows(hold, plain, plain, 1000 + MEDIA_ARROWS_HOLD_MS), null)
  })

  test('la page les propose de nouveau : plus rien à garder', () => {
    const hold = { actions: ['previoustrack' as const, 'nexttrack' as const], since: 1000 }
    assert.equal(holdMediaArrows(hold, plain, arrows, 2000), null)
  })

  test('une page qui n’en retire qu’une est crue (fin de la playlist)', () => {
    const last = ['play', 'pause', 'previoustrack'] as const
    assert.equal(holdMediaArrows(null, arrows, last, 1000), null)
  })

  test('rien à garder pour une page qui n’a jamais eu de flèches', () => {
    // Vidéo YouTube seule : nexttrack et previoustrack toujours à null.
    assert.equal(holdMediaArrows(null, plain, plain, 1000), null)
    assert.equal(holdMediaArrows(null, [], plain, 1000), null)
  })
})

describe('withHeldArrows', () => {
  test('les flèches gardées s’ajoutent aux actions de la page, dans l’ordre', () => {
    const report: MediaReport = {
      isPlaying: true,
      canControl: true,
      hasSoundElement: true,
      title: '',
      artist: '',
      artwork: null,
      actions: ['play', 'seekto'],
      position: null,
      shuffle: null,
      repeat: null,
      microphone: null,
      camera: null,
      canHangUp: false,
      fallbackDevices: []
    }
    const held = withHeldArrows(report, { actions: ['nexttrack'], since: 0 })
    assert.deepEqual(held.actions, ['play', 'nexttrack', 'seekto'])
    assert.equal(withHeldArrows(report, null), report)
  })
})

describe('siteName', () => {
  test('le nom du site, sans www', () => {
    assert.equal(siteName('https://www.youtube.com/watch?v=1'), 'youtube.com')
    assert.equal(siteName('https://music.youtube.com/'), 'music.youtube.com')
    assert.equal(siteName('pas une adresse'), '')
  })
})

describe('pickArtwork', () => {
  test('la plus petite pochette assez grande pour le lecteur', () => {
    assert.equal(
      pickArtwork([
        { src: 'https://a.fr/512.jpg', sizes: '512x512' },
        { src: 'https://a.fr/96.jpg', sizes: '96x96' },
        { src: 'https://a.fr/48.jpg', sizes: '48x48' }
      ]),
      'https://a.fr/96.jpg'
    )
  })

  test('sinon la plus grande', () => {
    assert.equal(
      pickArtwork([
        { src: 'https://a.fr/32.jpg', sizes: '32x32' },
        { src: 'https://a.fr/64.jpg', sizes: '64x64' }
      ]),
      'https://a.fr/64.jpg'
    )
  })

  test('seules les images web ou data: sont gardées', () => {
    assert.equal(pickArtwork([{ src: 'file:///C:/secret.png', sizes: '' }]), null)
    assert.equal(pickArtwork([{ src: 'javascript:alert(1)', sizes: '' }]), null)
    assert.equal(
      pickArtwork([{ src: 'data:image/png;base64,AAAA', sizes: '' }]),
      'data:image/png;base64,AAAA'
    )
    assert.equal(pickArtwork([]), null)
  })
})

describe('mediaElapsed', () => {
  const position = { elapsed: 10, duration: 60, rate: 1, at: 1000 }

  test('une piste en pause reste à sa position', () => {
    assert.equal(mediaElapsed(position, false, 9000), 10)
  })

  test('une piste qui joue avance avec le temps, à sa vitesse', () => {
    assert.equal(mediaElapsed(position, true, 3000), 12)
    assert.equal(mediaElapsed({ ...position, rate: 2 }, true, 3000), 14)
  })

  test('sans dépasser la fin de la piste', () => {
    assert.equal(mediaElapsed(position, true, 1000 + 120_000), 60)
  })
})

describe('mediaSeekTarget', () => {
  test('revenir au début', () => {
    assert.equal(mediaSeekTarget('restart', 42, 60), 0)
  })

  test('reculer et avancer de 10 s, sans sortir de la piste', () => {
    assert.equal(mediaSeekTarget('backward', 42, 60), 32)
    assert.equal(mediaSeekTarget('backward', 4, 60), 0)
    assert.equal(mediaSeekTarget('forward', 42, 60), 52)
    assert.equal(mediaSeekTarget('forward', 55, 60), 60)
  })
})

describe('formatMediaTime', () => {
  test('minutes et secondes, heures au-delà d’une heure', () => {
    assert.equal(formatMediaTime(7.9), '0:07')
    assert.equal(formatMediaTime(225), '3:45')
    assert.equal(formatMediaTime(3723), '1:02:03')
    assert.equal(formatMediaTime(Number.NaN), '0:00')
  })
})

describe('parseMediaReport', () => {
  const report = {
    isPlaying: true,
    canControl: true,
    hasSoundElement: true,
    title: '  Clair   de lune ',
    artist: 'Debussy',
    artwork: [{ src: 'https://a.fr/96.jpg', sizes: '96x96' }],
    actions: ['play', 'pause', 'nexttrack', 'seekto', 'stop'],
    position: { elapsed: 12.5, duration: 240, rate: 1 },
    shuffle: 'smart',
    repeat: 'one'
  }

  test('garde ce qui a la bonne forme', () => {
    assert.deepEqual(parseMediaReport(report, 0), {
      isPlaying: true,
      canControl: true,
      hasSoundElement: true,
      title: 'Clair de lune',
      artist: 'Debussy',
      artwork: 'https://a.fr/96.jpg',
      actions: ['play', 'pause', 'nexttrack', 'seekto'],
      position: { elapsed: 12.5, duration: 240, rate: 1, at: 0 },
      shuffle: 'smart',
      repeat: 'one',
      microphone: null,
      camera: null,
      canHangUp: false,
      fallbackDevices: []
    })
  })

  test('micro, caméra et raccrocher d’une réunion (PLU-104)', () => {
    const call = parseMediaReport(
      {
        ...report,
        actions: ['togglemicrophone', 'hangup'],
        microphone: 'off',
        camera: 'on',
        canHangUp: true,
        fallbackDevices: ['camera', 'écran']
      },
      0
    )
    assert.deepEqual(call?.actions, ['togglemicrophone', 'hangup'])
    assert.equal(call.microphone, 'off')
    assert.equal(call.camera, 'on')
    assert.equal(call.canHangUp, true)
    assert.deepEqual(call.fallbackDevices, ['camera'])
    const odd = parseMediaReport({ ...report, microphone: true, camera: 'muet', canHangUp: 1 }, 0)
    assert.equal(odd?.microphone, null)
    assert.equal(odd.camera, null)
    assert.equal(odd.canHangUp, false)
    assert.deepEqual(odd.fallbackDevices, [])
  })

  test('aléatoire et répétition : null sans bouton, ou pour un état inconnu (PLU-103)', () => {
    const parsed = parseMediaReport({ ...report, shuffle: undefined, repeat: 'toujours' }, 0)
    assert.equal(parsed?.shuffle, null)
    assert.equal(parsed.repeat, null)
    assert.equal(parseMediaReport({ ...report, shuffle: 'on', repeat: 'off' }, 0)?.shuffle, 'on')
    assert.equal(parseMediaReport({ ...report, shuffle: 'on', repeat: 'all' }, 0)?.repeat, 'all')
  })

  test('la position est datée de sa réception', () => {
    assert.equal(parseMediaReport(report, 1234)?.position?.at, 1234)
  })

  test('pas de barre de temps pour un direct ou une position invalide', () => {
    const positionOf = (position: unknown) => parseMediaReport({ ...report, position }, 0)?.position
    assert.equal(positionOf(null), null)
    assert.equal(positionOf({ elapsed: 3, duration: Infinity, rate: 1 }), null)
    assert.equal(positionOf({ elapsed: 3, duration: 0, rate: 1 }), null)
    assert.equal(positionOf({ elapsed: 3, duration: 60, rate: 0 }), null)
    assert.equal(positionOf({ elapsed: '3', duration: 60, rate: 1 }), null)
    // Un moment hors de la piste est ramené dans ses bornes.
    assert.equal(positionOf({ elapsed: 90, duration: 60, rate: 1 })?.elapsed, 60)
  })

  test('pas de vrai son sans élément à piloter', () => {
    assert.equal(parseMediaReport({ ...report, canControl: false }, 0)?.hasSoundElement, false)
  })

  test('une page qui ne sait pas si elle joue', () => {
    assert.equal(parseMediaReport({ ...report, isPlaying: null }, 0)?.isPlaying, null)
  })

  test('raccourcit les textes trop longs', () => {
    assert.equal(parseMediaReport({ ...report, title: 'x'.repeat(5000) }, 0)?.title.length, 300)
  })

  test('refuse ce qui n’a pas la forme attendue', () => {
    assert.equal(parseMediaReport(null, 0), null)
    assert.equal(parseMediaReport('lecture', 0), null)
    assert.equal(parseMediaReport({ ...report, isPlaying: 'oui' }, 0), null)
    assert.equal(parseMediaReport({ ...report, hasSoundElement: undefined }, 0), null)
    assert.equal(parseMediaReport({ ...report, title: 42 }, 0), null)
    assert.equal(parseMediaReport({ ...report, actions: 'play' }, 0), null)
    assert.equal(parseMediaReport({ ...report, artwork: 'https://a.fr/a.jpg' }, 0), null)
  })
})

describe('commandes du mini-lecteur', () => {
  test('elles sont dans le registre, sans raccourci', () => {
    for (const id of [
      'media.playPause',
      'media.previous',
      'media.next',
      'media.showTab',
      'media.dismiss',
      'media.promote',
      'media.restart',
      'media.seekBackward',
      'media.seekForward'
    ] as const) {
      assert.deepEqual(COMMANDS[id].shortcuts, [])
    }
  })
})
