// Tests du mini-lecteur (media.ts), lancés par npm test (lanceur de tests
// intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { COMMANDS } from './commands.ts'
import {
  formatMediaTime,
  MEDIA_PAUSE_HIDE_MS,
  mediaActionFor,
  mediaElapsed,
  mediaSeekTarget,
  nextMediaExpiry,
  parseMediaReport,
  pickArtwork,
  siteName,
  updateMediaQueue,
  type MediaEntry
} from './media.ts'

const playing = (id: number) => ({ id, isPlaying: true, isHeard: true })
const silent = (id: number) => ({ id, isPlaying: false, isHeard: false })

describe('updateMediaQueue', () => {
  test('rien ne s’affiche tant qu’aucun onglet n’a joué de son', () => {
    assert.deepEqual(updateMediaQueue([], [silent(1), silent(2)], 0), [])
  })

  test('un onglet qu’on entend entre dans le lecteur', () => {
    assert.deepEqual(updateMediaQueue([], [silent(1), playing(2)], 0), [
      { tabId: 2, pausedAt: null }
    ])
  })

  test('une page qui joue sans qu’on l’entende (vidéo muette) n’entre pas', () => {
    assert.deepEqual(updateMediaQueue([], [{ id: 1, isPlaying: true, isHeard: false }], 0), [])
  })

  test('le dernier onglet à se mettre à jouer passe en tête', () => {
    const first = updateMediaQueue([], [playing(1), silent(2)], 0)
    assert.deepEqual(
      updateMediaQueue(first, [playing(1), playing(2)], 10).map(({ tabId }) => tabId),
      [2, 1]
    )
  })

  test('un onglet qui reprend après une pause repasse en tête', () => {
    const queue: MediaEntry[] = [
      { tabId: 2, pausedAt: null },
      { tabId: 1, pausedAt: 5 }
    ]
    assert.deepEqual(updateMediaQueue(queue, [playing(1), playing(2)], 10), [
      { tabId: 1, pausedAt: null },
      { tabId: 2, pausedAt: null }
    ])
  })

  test('un onglet en pause garde sa place et retient le moment de sa pause', () => {
    const queue: MediaEntry[] = [
      { tabId: 1, pausedAt: null },
      { tabId: 2, pausedAt: null }
    ]
    assert.deepEqual(updateMediaQueue(queue, [silent(1), playing(2)], 100), [
      { tabId: 1, pausedAt: 100 },
      { tabId: 2, pausedAt: null }
    ])
    // Le moment de la pause ne bouge plus ensuite.
    assert.deepEqual(updateMediaQueue([{ tabId: 1, pausedAt: 100 }], [silent(1)], 200), [
      { tabId: 1, pausedAt: 100 }
    ])
  })

  test('un onglet en pause depuis 30 s quitte le lecteur', () => {
    const queue: MediaEntry[] = [{ tabId: 1, pausedAt: 0 }]
    assert.equal(updateMediaQueue(queue, [silent(1)], MEDIA_PAUSE_HIDE_MS - 1).length, 1)
    assert.deepEqual(updateMediaQueue(queue, [silent(1)], MEDIA_PAUSE_HIDE_MS), [])
  })

  test('un onglet fermé quitte le lecteur aussitôt, même en lecture', () => {
    const queue: MediaEntry[] = [
      { tabId: 1, pausedAt: null },
      { tabId: 2, pausedAt: null }
    ]
    assert.deepEqual(updateMediaQueue(queue, [playing(2)], 0), [{ tabId: 2, pausedAt: null }])
  })
})

describe('nextMediaExpiry', () => {
  test('aucun onglet en pause : rien à prévoir', () => {
    assert.equal(nextMediaExpiry([{ tabId: 1, pausedAt: null }], 0), null)
  })

  test('délai jusqu’au retrait du premier onglet en pause', () => {
    const queue: MediaEntry[] = [
      { tabId: 1, pausedAt: 1000 },
      { tabId: 2, pausedAt: 500 }
    ]
    assert.equal(nextMediaExpiry(queue, 2000), MEDIA_PAUSE_HIDE_MS - 1500)
  })

  test('un délai déjà passé vaut zéro', () => {
    assert.equal(nextMediaExpiry([{ tabId: 1, pausedAt: 0 }], MEDIA_PAUSE_HIDE_MS * 2), 0)
  })
})

describe('mediaActionFor', () => {
  const track = { isPlaying: true, canPlayPause: true, canPrevious: false, canNext: true }

  test('lecture / pause selon l’état de la piste', () => {
    assert.equal(mediaActionFor(track, 'playPause'), 'pause')
    assert.equal(mediaActionFor({ ...track, isPlaying: false }, 'playPause'), 'play')
  })

  test('rien quand la page ne propose pas la commande', () => {
    assert.equal(mediaActionFor(track, 'previous'), null)
    assert.equal(mediaActionFor(track, 'next'), 'nexttrack')
    assert.equal(mediaActionFor({ ...track, canPlayPause: false }, 'playPause'), null)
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
    title: '  Clair   de lune ',
    artist: 'Debussy',
    artwork: [{ src: 'https://a.fr/96.jpg', sizes: '96x96' }],
    actions: ['play', 'pause', 'nexttrack', 'seekto', 'stop'],
    position: { elapsed: 12.5, duration: 240, rate: 1 }
  }

  test('garde ce qui a la bonne forme', () => {
    assert.deepEqual(parseMediaReport(report, 0), {
      isPlaying: true,
      canControl: true,
      title: 'Clair de lune',
      artist: 'Debussy',
      artwork: 'https://a.fr/96.jpg',
      actions: ['play', 'pause', 'nexttrack', 'seekto'],
      position: { elapsed: 12.5, duration: 240, rate: 1, at: 0 }
    })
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
      'media.restart',
      'media.seekBackward',
      'media.seekForward'
    ] as const) {
      assert.deepEqual(COMMANDS[id].shortcuts, [])
    }
  })
})
