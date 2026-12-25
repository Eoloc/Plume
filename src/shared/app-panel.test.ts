// Tests du panneau des applications (app-panel.ts), lancés par npm test (lanceur
// de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { TabPosition } from './layout.ts'
import {
  appOrigin,
  cardTransform,
  iconOrigin,
  nextAppPanel,
  withoutMailTabs,
  type AppPanelEvent,
  type AppPanelPhase
} from './app-panel.ts'

// Enchaîne des événements depuis une étape ; renvoie l'étape d'arrivée et
// les actions menées.
function run(phase: AppPanelPhase, events: AppPanelEvent[]): [AppPanelPhase, string[]] {
  const actions: string[] = []
  let current = phase
  for (const event of events) {
    const next = nextAppPanel(current, event)
    current = next.phase
    actions.push(next.action)
  }
  return [current, actions]
}

describe('nextAppPanel', () => {
  test('ouvrir : la carte sort de l’icône, puis la page de Plume Mail est posée', () => {
    assert.deepEqual(run('hidden', ['open', 'covered']), ['shown', ['grow', 'reveal']])
  })

  test('fermer : capture de la page, puis la carte rentre dans l’icône', () => {
    assert.deepEqual(run('shown', ['close', 'captured', 'finished']), [
      'hidden',
      ['capture', 'shrink', 'hide']
    ])
  })

  test('un clic pendant l’ouverture la fait repartir vers l’icône', () => {
    assert.deepEqual(run('hidden', ['open', 'close', 'finished']), [
      'hidden',
      ['grow', 'shrinkBack', 'hide']
    ])
  })

  test('un clic pendant la fermeture fait repartir la carte vers la zone des pages', () => {
    assert.deepEqual(run('shown', ['close', 'captured', 'open', 'covered']), [
      'shown',
      ['capture', 'shrink', 'growBack', 'reveal']
    ])
  })

  test('rouvrir pendant la capture garde Plume Mail affiché, sans animation', () => {
    assert.deepEqual(run('shown', ['close', 'open', 'captured']), [
      'shown',
      ['capture', 'keep', 'none']
    ])
  })

  test('une demande déjà satisfaite ne fait rien', () => {
    assert.deepEqual(nextAppPanel('shown', 'open'), { phase: 'shown', action: 'none' })
    assert.deepEqual(nextAppPanel('opening', 'open'), { phase: 'opening', action: 'none' })
    assert.deepEqual(nextAppPanel('hidden', 'close'), { phase: 'hidden', action: 'none' })
    assert.deepEqual(nextAppPanel('closing', 'close'), { phase: 'closing', action: 'none' })
  })

  test('un signal du voile en retard (animation remplacée) est ignoré', () => {
    assert.deepEqual(nextAppPanel('closing', 'covered'), { phase: 'closing', action: 'none' })
    assert.deepEqual(nextAppPanel('opening', 'finished'), { phase: 'opening', action: 'none' })
    assert.deepEqual(nextAppPanel('hidden', 'captured'), { phase: 'hidden', action: 'none' })
  })
})

describe('passer d’une application à l’autre', () => {
  test('la nouvelle carte sort par-dessus l’ancienne page, qui reste dessous', () => {
    assert.deepEqual(run('shown', ['switch', 'covered', 'close', 'captured', 'finished']), [
      'hidden',
      ['grow', 'reveal', 'capture', 'shrink', 'hide']
    ])
    assert.deepEqual(run('shown', ['close', 'switch', 'captured']), [
      'opening',
      ['capture', 'grow', 'none']
    ])
  })

  test('pendant une animation, la carte repart d’où elle en est', () => {
    assert.deepEqual(run('hidden', ['open', 'switch', 'covered']), [
      'shown',
      ['grow', 'growBack', 'reveal']
    ])
    assert.deepEqual(run('shown', ['close', 'captured', 'switch', 'covered']), [
      'shown',
      ['capture', 'shrink', 'growBack', 'reveal']
    ])
  })
})

describe('appOrigin', () => {
  const area = { x: 240, y: 8, width: 1000, height: 700 }

  test('Notes sort du bord de la barre, dans ses quatre positions', () => {
    const at = (position: TabPosition): [number, number] => {
      const { x, y } = appOrigin('notes', null, position, area)
      return [x, y]
    }
    assert.deepEqual(at('left'), [0, 334])
    assert.deepEqual(at('right'), [968, 334])
    assert.deepEqual(at('top'), [484, 0])
    assert.deepEqual(at('bottom'), [484, 668])
  })

  test('Plume Mail sort toujours de son icône', () => {
    const icon = { x: 300, y: 50, width: 32, height: 32 }
    assert.deepEqual(appOrigin('mail', icon, 'left', area), iconOrigin(icon, area))
  })
})

describe('iconOrigin', () => {
  const area = { x: 240, y: 8, width: 1000, height: 700 }

  test('icône posée sur la page (barre qui ressort) : à sa place, en coordonnées de la zone', () => {
    assert.deepEqual(iconOrigin({ x: 300, y: 50, width: 32, height: 32 }, area), {
      x: 60,
      y: 42,
      width: 32,
      height: 32
    })
  })

  test('barre à gauche : l’icône est ramenée au bord gauche de la zone, à sa hauteur', () => {
    assert.deepEqual(iconOrigin({ x: 150, y: 20, width: 32, height: 32 }, area), {
      x: 0,
      y: 12,
      width: 32,
      height: 32
    })
  })

  test('barre en bas, masquée hors de la fenêtre : ramenée au bord bas', () => {
    assert.deepEqual(iconOrigin({ x: 600, y: 900, width: 32, height: 32 }, area), {
      x: 360,
      y: 668,
      width: 32,
      height: 32
    })
  })

  test('barre à droite : ramenée au bord droit', () => {
    assert.deepEqual(iconOrigin({ x: 1300, y: 20, width: 32, height: 32 }, area), {
      x: 968,
      y: 12,
      width: 32,
      height: 32
    })
  })

  test('icône inconnue : coin haut gauche de la zone', () => {
    assert.deepEqual(iconOrigin(null, area), { x: 0, y: 0, width: 32, height: 32 })
  })
})

describe('cardTransform', () => {
  test('ramène la carte sur l’icône', () => {
    assert.deepEqual(
      cardTransform({ x: 20, y: 10, width: 50, height: 35 }, { width: 1000, height: 700 }),
      { x: 20, y: 10, scaleX: 0.05, scaleY: 0.05 }
    )
  })

  test('zone vide (fenêtre réduite) : pas de division par zéro', () => {
    assert.deepEqual(
      cardTransform({ x: 0, y: 0, width: 32, height: 32 }, { width: 0, height: 0 }),
      {
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1
      }
    )
  })
})

describe('withoutMailTabs', () => {
  const isMail = (url: string): boolean => url.startsWith('plume://mail')
  const tab = (url: string, pinnedUrl: string | null = null) => ({
    history: { entries: [{ url, title: '' }], index: 0 },
    favicon: null,
    pinnedUrl,
    lastActiveAt: 0
  })
  const site = (name: string) => tab(`https://${name}.fr/`)

  test('une session sans Plume Mail est gardée telle quelle', () => {
    const saved = { tabs: [site('a'), site('b')], activeIndex: 1, splits: [] }
    assert.equal(withoutMailTabs(saved, isMail), saved)
  })

  test('l’onglet Plume Mail disparaît, l’onglet actif reste le même', () => {
    const a = site('a')
    const b = site('b')
    const result = withoutMailTabs(
      { tabs: [tab('plume://mail'), a, b], activeIndex: 2, splits: [] },
      isMail
    )
    assert.deepEqual(result, { tabs: [a, b], activeIndex: 1, splits: [] })
  })

  test('Plume Mail actif : l’onglet suivant prend sa place, sinon le précédent', () => {
    const a = site('a')
    const b = site('b')
    assert.equal(
      withoutMailTabs({ tabs: [a, tab('plume://mail'), b], activeIndex: 1, splits: [] }, isMail)
        ?.activeIndex,
      1
    )
    assert.equal(
      withoutMailTabs({ tabs: [a, b, tab('plume://mail')], activeIndex: 2, splits: [] }, isMail)
        ?.activeIndex,
      1
    )
  })

  test('Plume Mail épinglé disparaît aussi', () => {
    const a = site('a')
    const result = withoutMailTabs(
      { tabs: [tab('plume://mail', 'plume://mail'), a], activeIndex: 0, splits: [] },
      isMail
    )
    assert.deepEqual(result, { tabs: [a], activeIndex: 0, splits: [] })
  })

  test('les vues partagées suivent leurs onglets ; celle avec Plume Mail est défaite', () => {
    const [a, b, c, d] = [site('a'), site('b'), site('c'), site('d')]
    const result = withoutMailTabs(
      {
        tabs: [a, tab('plume://mail'), b, c, d],
        activeIndex: 0,
        splits: [
          { tabs: [0, 1], ratio: 0.5 },
          { tabs: [3, 4], ratio: 0.4 }
        ]
      },
      isMail
    )
    assert.deepEqual(result, {
      tabs: [a, b, c, d],
      activeIndex: 0,
      splits: [{ tabs: [2, 3], ratio: 0.4 }]
    })
  })

  test('un espace qui n’avait que Plume Mail n’a plus d’onglet', () => {
    assert.equal(
      withoutMailTabs({ tabs: [tab('plume://mail')], activeIndex: 0, splits: [] }, isMail),
      null
    )
  })
})
