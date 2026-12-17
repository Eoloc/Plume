// Tests des onglets inactifs (tab-sleep.ts, PLU-93), lancés par npm test
// (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  asleepNote,
  elapsedLabel,
  parseTabTimes,
  tabRest,
  tidyDelayFromArchiveDelay,
  UsageClock,
  USAGE_STEP_MAX_MS,
  type RestDelays,
  type TabActivity
} from './tab-sleep.ts'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

describe('UsageClock', () => {
  test('un pas normal avance de tout le temps écoulé', () => {
    const clock = new UsageClock(1000, 0)
    assert.equal(clock.tick(MINUTE), 1000 + MINUTE)
    assert.equal(clock.tick(2 * MINUTE), 1000 + 2 * MINUTE)
  })

  test('un grand écart (PC en veille sans prévenir) est plafonné', () => {
    const clock = new UsageClock(0, 0)
    assert.equal(clock.tick(12 * HOUR), USAGE_STEP_MAX_MS)
    // L'horloge repart de là : le pas suivant est normal.
    assert.equal(clock.tick(12 * HOUR + MINUTE), USAGE_STEP_MAX_MS + MINUTE)
  })

  test('now() lit le temps sans faire de pas, plafonné lui aussi', () => {
    const clock = new UsageClock(0, 0)
    assert.equal(clock.now(30 * 1000), 30 * 1000)
    assert.equal(clock.now(DAY), USAGE_STEP_MAX_MS)
    assert.equal(clock.tick(MINUTE), MINUTE)
  })

  test('entre suspend et resume, rien n’avance', () => {
    const clock = new UsageClock(0, 0)
    clock.suspend(MINUTE)
    assert.equal(clock.now(2 * DAY), MINUTE)
    assert.equal(clock.tick(2 * DAY), MINUTE)
    clock.resume(2 * DAY)
    assert.equal(clock.tick(2 * DAY + MINUTE), 2 * MINUTE)
  })

  test('une horloge qui recule ne fait pas reculer le temps d’usage', () => {
    const clock = new UsageClock(5 * MINUTE, 10 * MINUTE)
    assert.equal(clock.tick(0), 5 * MINUTE)
  })
})

describe('tabRest', () => {
  const delays: RestDelays = { sleep: 3 * HOUR, tidy: 7 * DAY }
  const tab = (changes: Partial<TabActivity> = {}): TabActivity => ({
    usage: 10 * DAY,
    lastActiveAt: 10 * DAY,
    asleepAt: null,
    isShown: false,
    isPinned: false,
    isAudible: false,
    hasMedia: false,
    usesCamera: false,
    usesMicrophone: false,
    hasDevTools: false,
    protection: 'normal',
    ...changes
  })

  test('un onglet vu récemment reste actif', () => {
    assert.equal(tabRest(tab({ lastActiveAt: 10 * DAY - HOUR }), delays), 'awake')
  })

  test('après le délai de veille, il est mis en veille', () => {
    assert.equal(tabRest(tab({ lastActiveAt: 10 * DAY - 3 * HOUR }), delays), 'asleep')
  })

  test('en veille, il est rangé après le délai compté depuis la mise en veille', () => {
    const asleep = { lastActiveAt: 0, asleepAt: 10 * DAY - 6 * DAY }
    assert.equal(tabRest(tab(asleep), delays), 'asleep')
    assert.equal(tabRest(tab({ ...asleep, asleepAt: 10 * DAY - 7 * DAY }), delays), 'tidy')
  })

  test('« Jamais » pour la veille : le rangement compte depuis le dernier affichage', () => {
    const never = { sleep: null, tidy: 7 * DAY }
    assert.equal(tabRest(tab({ lastActiveAt: 4 * DAY }), never), 'awake')
    assert.equal(tabRest(tab({ lastActiveAt: 3 * DAY }), never), 'tidy')
  })

  test('« Jamais » pour le rangement : l’onglet reste en veille', () => {
    const never = { sleep: 3 * HOUR, tidy: null }
    assert.equal(tabRest(tab({ lastActiveAt: 0, asleepAt: 0 }), never), 'asleep')
    assert.equal(tabRest(tab({ lastActiveAt: 0 }), { sleep: null, tidy: null }), 'awake')
  })

  test('affiché, épinglé, son, session média, caméra, micro, outils : ni veille ni rangement', () => {
    const old = { lastActiveAt: 0 }
    for (const busy of [
      { isShown: true },
      { isPinned: true },
      { isAudible: true },
      { hasMedia: true },
      { usesCamera: true },
      { usesMicrophone: true },
      { hasDevTools: true }
    ]) {
      assert.equal(tabRest(tab({ ...old, ...busy }), delays), 'awake')
      assert.equal(tabRest(tab({ ...old, ...busy }), { sleep: null, tidy: HOUR }), 'awake')
    }
  })

  test('espace « Ne jamais ranger » : en veille, mais jamais rangé', () => {
    const protectedTab = { lastActiveAt: 0, protection: 'noTidy' as const }
    assert.equal(tabRest(tab(protectedTab), delays), 'asleep')
    assert.equal(tabRest(tab({ ...protectedTab, asleepAt: 0 }), delays), 'asleep')
    assert.equal(tabRest(tab(protectedTab), { sleep: null, tidy: HOUR }), 'awake')
  })

  test('espace « Ne jamais mettre en veille » : ni veille ni rangement', () => {
    const protectedTab = { lastActiveAt: 0, protection: 'noSleep' as const }
    assert.equal(tabRest(tab(protectedTab), delays), 'awake')
    // Déjà en veille avant la protection : il redevient actif.
    assert.equal(tabRest(tab({ ...protectedTab, asleepAt: 0 }), delays), 'awake')
  })
})

describe('tidyDelayFromArchiveDelay', () => {
  test('« 7d » et « never » sont gardés, « 12h » et « 24h » passent à 7 jours', () => {
    assert.equal(tidyDelayFromArchiveDelay('7d'), '7d')
    assert.equal(tidyDelayFromArchiveDelay('never'), 'never')
    assert.equal(tidyDelayFromArchiveDelay('12h'), '7d')
    assert.equal(tidyDelayFromArchiveDelay('24h'), '7d')
    assert.equal(tidyDelayFromArchiveDelay(undefined), '7d')
  })
})

describe('asleepNote', () => {
  test('dit depuis combien de temps l’onglet n’a pas été regardé', () => {
    assert.equal(asleepNote(0, 2 * DAY + HOUR), 'En veille, pas regardé depuis 2 jours')
    assert.equal(elapsedLabel(HOUR), '1 heure')
    assert.equal(elapsedLabel(5 * MINUTE), '5 minutes')
    assert.equal(elapsedLabel(10 * 1000), 'moins d’une minute')
  })
})

describe('parseTabTimes', () => {
  const now = 1_800_000_000_000

  test('session d’avant PLU-93 : vu à l’instant, l’heure réelle sert à l’infobulle', () => {
    assert.deepEqual(parseTabTimes({ lastActiveAt: now - 2 * DAY }, null, now), {
      lastActiveAt: 0,
      asleepAt: null,
      lastSeenAt: now - 2 * DAY
    })
    assert.deepEqual(parseTabTimes({}, null, now), {
      lastActiveAt: 0,
      asleepAt: null,
      lastSeenAt: now
    })
  })

  test('nouvelle session : les instants d’usage sont repris', () => {
    const data = { lastActiveAt: 5 * HOUR, asleepAt: 8 * HOUR, lastSeenAt: now - DAY }
    assert.deepEqual(parseTabTimes(data, 10 * HOUR, now), {
      lastActiveAt: 5 * HOUR,
      asleepAt: 8 * HOUR,
      lastSeenAt: now - DAY
    })
  })

  test('un instant dans le futur ou invalide est ramené à maintenant', () => {
    const data = { lastActiveAt: 20 * HOUR, asleepAt: 'hier', lastSeenAt: now + DAY }
    assert.deepEqual(parseTabTimes(data, 10 * HOUR, now), {
      lastActiveAt: 10 * HOUR,
      asleepAt: null,
      lastSeenAt: now
    })
  })
})
