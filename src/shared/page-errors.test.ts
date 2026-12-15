// Tests du classement des erreurs de page (page-errors.ts), lancés par npm
// test (lanceur de tests intégré à Node, sans Electron). Les codes et noms
// sont ceux que donne l'événement did-fail-load d'Electron.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  classifyCrash,
  classifyLoadError,
  ERR_ABORTED,
  errorCode,
  errorHost,
  pageErrorActions,
  pageErrorText,
  type PageErrorKind
} from './page-errors.ts'

describe('classifyLoadError', () => {
  test('navigation annulée : rien à afficher', () => {
    assert.equal(classifyLoadError(ERR_ABORTED, 'ERR_ABORTED'), null)
    assert.equal(classifyLoadError(-3, 'ERR_ABORTED', false), null)
  })

  test('pas de connexion', () => {
    assert.equal(classifyLoadError(-106, 'ERR_INTERNET_DISCONNECTED'), 'offline')
    assert.equal(classifyLoadError(-21, 'ERR_NETWORK_CHANGED'), 'offline')
  })

  test('hors ligne, un site introuvable ou injoignable l’est faute de réseau', () => {
    assert.equal(classifyLoadError(-105, 'ERR_NAME_NOT_RESOLVED', false), 'offline')
    assert.equal(classifyLoadError(-118, 'ERR_CONNECTION_TIMED_OUT', false), 'offline')
    assert.equal(classifyLoadError(-102, 'ERR_CONNECTION_REFUSED', false), 'offline')
  })

  test('site introuvable', () => {
    assert.equal(classifyLoadError(-105, 'ERR_NAME_NOT_RESOLVED'), 'notFound')
    // Avec le préfixe, comme dans un message d'erreur.
    assert.equal(classifyLoadError(-105, 'net::ERR_NAME_NOT_RESOLVED'), 'notFound')
  })

  test('site injoignable ou trop lent', () => {
    assert.equal(classifyLoadError(-102, 'ERR_CONNECTION_REFUSED'), 'unreachable')
    assert.equal(classifyLoadError(-109, 'ERR_ADDRESS_UNREACHABLE'), 'unreachable')
    assert.equal(classifyLoadError(-324, 'ERR_EMPTY_RESPONSE'), 'unreachable')
    assert.equal(classifyLoadError(-118, 'ERR_CONNECTION_TIMED_OUT'), 'timeout')
    assert.equal(classifyLoadError(-7, 'ERR_TIMED_OUT'), 'timeout')
  })

  test('trop de redirections, page bloquée', () => {
    assert.equal(classifyLoadError(-310, 'ERR_TOO_MANY_REDIRECTS'), 'redirects')
    assert.equal(classifyLoadError(-20, 'ERR_BLOCKED_BY_CLIENT'), 'blocked')
  })

  test('certificat invalide, même hors ligne', () => {
    assert.equal(classifyLoadError(-201, 'ERR_CERT_DATE_INVALID'), 'certificate')
    assert.equal(classifyLoadError(-202, 'ERR_CERT_AUTHORITY_INVALID', false), 'certificate')
    assert.equal(classifyLoadError(-200, 'ERR_CERT_COMMON_NAME_INVALID'), 'certificate')
  })

  test('autre erreur', () => {
    assert.equal(classifyLoadError(-320, 'ERR_INVALID_RESPONSE'), 'other')
    assert.equal(classifyLoadError(-312, 'ERR_UNSAFE_PORT'), 'other')
  })
})

describe('classifyCrash', () => {
  test('arrêt normal : rien à afficher', () => {
    assert.equal(classifyCrash('clean-exit'), null)
  })

  test('manque de mémoire', () => {
    assert.equal(classifyCrash('oom'), 'oom')
    assert.equal(classifyCrash('memory-eviction'), 'oom')
  })

  test('plantage', () => {
    for (const reason of ['crashed', 'killed', 'abnormal-exit', 'launch-failed']) {
      assert.equal(classifyCrash(reason), 'crashed')
    }
  })
})

describe('errorCode, errorHost', () => {
  test('code affiché avec son préfixe, une seule fois', () => {
    assert.equal(errorCode('ERR_NAME_NOT_RESOLVED'), 'net::ERR_NAME_NOT_RESOLVED')
    assert.equal(errorCode('net::ERR_NAME_NOT_RESOLVED'), 'net::ERR_NAME_NOT_RESOLVED')
  })

  test('nom du site, sans www', () => {
    assert.equal(errorHost('https://www.exemple.fr/page?q=1'), 'exemple.fr')
    assert.equal(errorHost('http://localhost:5173/'), 'localhost')
    assert.equal(errorHost('plume://mail'), 'plume://mail')
    assert.equal(errorHost('pas une adresse'), 'pas une adresse')
  })
})

describe('pageErrorText', () => {
  const kinds: PageErrorKind[] = [
    'offline',
    'notFound',
    'unreachable',
    'timeout',
    'redirects',
    'certificate',
    'blocked',
    'other',
    'crashed',
    'oom'
  ]

  test('chaque erreur a un titre et une explication', () => {
    for (const kind of kinds) {
      const { title, message } = pageErrorText(kind, 'exemple.fr')
      assert.ok(title.length > 0, kind)
      assert.ok(message.length > 0, kind)
    }
  })

  test('titres demandés', () => {
    assert.equal(pageErrorText('offline', 'exemple.fr').title, 'Pas de connexion Internet')
    assert.equal(pageErrorText('notFound', 'exemple.fr').title, 'Ce site est introuvable')
    assert.equal(pageErrorText('certificate', 'exemple.fr').title, 'Connexion non sécurisée')
    assert.equal(pageErrorText('crashed', 'exemple.fr').title, 'Cette page a planté')
    assert.match(pageErrorText('oom', 'exemple.fr').title, /mémoire/)
  })

  test('le site concerné est nommé', () => {
    assert.match(pageErrorText('notFound', 'exemple.fr').message, /«\u00a0exemple\.fr\u00a0»/)
    assert.match(pageErrorText('unreachable', 'exemple.fr').message, /exemple\.fr/)
  })
})

describe('pageErrorActions', () => {
  test('site introuvable : rechercher, puis recharger', () => {
    const { primary, secondary } = pageErrorActions('notFound', 'exemple.fr', true, 'tab.close')
    assert.deepEqual(primary, { command: 'page.searchAddress', label: 'Rechercher « exemple.fr »' })
    assert.deepEqual(secondary, { command: 'navigation.reload', label: 'Recharger' })
  })

  test('certificat invalide : retour, ou fermer sans page précédente', () => {
    assert.deepEqual(pageErrorActions('certificate', 'exemple.fr', true, 'tab.close'), {
      primary: { command: 'navigation.back', label: 'Retour' },
      secondary: null
    })
    assert.equal(
      pageErrorActions('certificate', 'exemple.fr', false, 'tab.close').primary.command,
      'tab.close'
    )
    assert.equal(
      pageErrorActions('certificate', 'exemple.fr', false, 'preview.close').primary.command,
      'preview.close'
    )
  })

  test('autres erreurs et plantages : recharger', () => {
    for (const kind of [
      'offline',
      'unreachable',
      'timeout',
      'redirects',
      'crashed',
      'oom'
    ] as const) {
      const { primary, secondary } = pageErrorActions(kind, 'exemple.fr', true, 'tab.close')
      assert.equal(primary.command, 'navigation.reload', kind)
      assert.equal(secondary, null, kind)
    }
  })
})
