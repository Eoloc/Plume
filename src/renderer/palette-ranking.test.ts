// Tests du classement de la palette (palette-ranking.ts, PLU-130), lancés par
// npm test : la recherche web est 1re ou 2e, une fonction de Plume ne passe
// devant que si le texte la nomme, l'historique vient en dessous.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { COMMANDS, type CommandId } from '../shared/commands.ts'
import { fold } from '../shared/fold.ts'
import { fuzzyMatch } from './fuzzy.ts'
import {
  keptIndex,
  namedCommand,
  rankResults,
  type FoundResult,
  type ResultKind
} from './palette-ranking.ts'

const IDS = (Object.keys(COMMANDS) as CommandId[]).filter((id) => !COMMANDS[id].hiddenInPalette)

const found = (kind: ResultKind, score = 1, result: string = kind): FoundResult<string> => ({
  kind,
  score,
  result
})

describe('namedCommand', () => {
  const NAMED: Readonly<Record<string, CommandId>> = {
    'mise à jour': 'update.check',
    'mise à j': 'update.check',
    maj: 'update.check',
    MAJ: 'update.check',
    paramètres: 'settings.open',
    parametres: 'settings.open',
    param: 'settings.open',
    historique: 'history.open',
    histo: 'history.open',
    'vider l’historique': 'history.clear',
    favoris: 'bookmark.list',
    'marque-pages': 'bookmark.list',
    téléchargements: 'download.list',
    'mot de passe': 'passwords.open',
    'mots de passe': 'passwords.open',
    raccourcis: 'shortcuts.show',
    'bloqueur de pub': 'adblock.settings',
    mail: 'mail.open',
    notes: 'notes.open',
    tâches: 'tasks.open',
    taches: 'tasks.open',
    'to-do': 'tasks.open',
    todo: 'tasks.open',
    'to do list': 'tasks.open',
    thème: 'theme.choose',
    'thème s': 'theme.dark',
    'thème sombre': 'theme.dark',
    'mode sombre': 'theme.dark',
    'mode clair': 'theme.light',
    imprimer: 'page.print',
    devtools: 'page.inspect',
    'navigation privée': 'window.newPrivate',
    'à propos': 'app.about',
    'navigateur par défaut': 'defaultBrowser.set',
    'nouvel onglet': 'tab.new',
    'nouvelle note': 'notes.new',
    'nouvelle tâche': 'tasks.new'
  }
  for (const [text, id] of Object.entries(NAMED)) {
    test(`« ${text} » nomme « ${COMMANDS[id].label} »`, () => {
      assert.equal(namedCommand(text, IDS), id)
    })
  }

  for (const text of ["fermer l'onglet", 'fermer l’onglet', 'Fermer l‘onglet']) {
    test(`« ${text} » : l’apostrophe ne compte pas`, () => {
      assert.equal(namedCommand(text, IDS), 'tab.close')
    })
  }

  for (const text of [
    'g2a',
    'musique',
    'vidéo',
    'site',
    'page',
    'chrome',
    'google',
    'windows 11',
    'télé',
    'mot de passe oublié',
    'raccourcis clavier windows',
    'para',
    '?',
    ''
  ]) {
    test(`« ${text} » est une recherche`, () => {
      assert.equal(namedCommand(text, IDS), null)
    })
  }

  test('une commande indisponible ne compte pas', () => {
    assert.equal(
      namedCommand(
        'mail',
        IDS.filter((id) => id !== 'mail.open')
      ),
      null
    )
  })

  test('un nom ne désigne qu’une commande', () => {
    for (const id of IDS) {
      for (const name of COMMANDS[id].names ?? []) assert.equal(namedCommand(name, IDS), id, name)
    }
  })
})

describe('rankResults', () => {
  test('l’adresse, la fonction, la recherche, les favoris, le reste, puis le passé', () => {
    const kinds: ResultKind[] = [
      'address',
      'named',
      'search',
      'bookmark',
      'current',
      'closedTab',
      'archivedTab',
      'history'
    ]
    assert.deepEqual(rankResults(kinds.toReversed().map((kind) => found(kind))), kinds)
  })

  test('un meilleur score ne fait pas changer de famille', () => {
    assert.deepEqual(
      rankResults([found('history', 1), found('current', 0.75), found('bookmark', 0.8)]),
      ['bookmark', 'current', 'history']
    )
  })

  test('dans une famille, le score puis l’ordre reçu', () => {
    assert.deepEqual(
      rankResults([
        found('current', 0.8, 'a'),
        found('current', 0.9, 'b'),
        found('current', 0.8, 'c')
      ]),
      ['b', 'a', 'c']
    )
  })

  test('ce qui n’est trouvé que lettre par lettre vient après l’historique', () => {
    assert.deepEqual(
      rankResults([
        found('bookmark', 0.5),
        found('history'),
        found('search'),
        found('current', 0.6)
      ]),
      ['search', 'history', 'current', 'bookmark']
    )
  })

  test('l’arrivée de l’historique ne change rien au-dessus de lui', () => {
    const before = [
      found('search'),
      found('bookmark'),
      found('current'),
      found('current', 0.3, 'x')
    ]
    assert.deepEqual(rankResults(before), ['search', 'bookmark', 'current', 'x'])
    assert.deepEqual(rankResults([...before, found('history')]), [
      'search',
      'bookmark',
      'current',
      'history',
      'x'
    ])
  })
})

describe('keptIndex', () => {
  const tab = { action: { type: 'tab', tabId: 1 } }
  const page = { action: { type: 'url', url: 'https://www.g2a.com/' } }
  const search = { action: { type: 'url', url: 'https://www.google.com/search?q=g2a' } }

  test('le résultat choisi le reste quand d’autres arrivent au-dessus', () => {
    assert.equal(keptIndex([search, tab], 1, [search, page, tab]), 2)
    assert.equal(keptIndex([search, tab], 0, [search, page, tab]), 0)
  })

  test('un résultat disparu laisse sa place au suivant', () => {
    assert.equal(keptIndex([search, tab, page], 1, [search, page]), 1)
    assert.equal(keptIndex([search, tab], 1, [search]), 0)
    assert.equal(keptIndex([], 0, []), 0)
  })
})

describe('fuzzyMatch', () => {
  test('les apostrophes se valent, sans décaler les lettres à surligner', () => {
    const label = COMMANDS['tab.close'].label
    for (const text of ["l'onglet", 'l’onglet']) {
      const match = fuzzyMatch(fold(text), label)
      assert.equal(match?.positions.map((position) => label.charAt(position)).join(''), 'l’onglet')
      assert.ok(match.score >= 0.75)
    }
  })
})
