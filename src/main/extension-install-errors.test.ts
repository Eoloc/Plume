// Tests des messages d'échec d'une installation d'extension
// (extension-install-errors.ts), lancés par npm test (lanceur de tests
// intégré à Node, sans Electron). Les erreurs reproduisent celles du fetch de
// Node, de Chromium et d'extension-crx.ts.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  errorDetail,
  installErrorFailure,
  installFailureMessage,
  installLogLine,
  offersDirectInstall,
  storeResultOf,
  type InstallFailure
} from './extension-install-errors.ts'

const FAILURES: InstallFailure[] = [
  'install_in_progress',
  'invalid_id',
  'manifest_error',
  'manifest_v2',
  'already_enabled',
  'disabled',
  'page_changed',
  'download_error',
  'install_error',
  'unknown_error'
]

// Comme le fetch de Node : « fetch failed », la vraie cause dans cause.
function fetchError(message: string, code: string): Error {
  return new TypeError('fetch failed', { cause: Object.assign(new Error(message), { code }) })
}

describe('installFailureMessage', () => {
  test('chaque échec a un message en français, jamais « undefined »', () => {
    for (const failure of FAILURES) {
      const message = installFailureMessage(failure, 'Keeper')
      assert.ok(message.length > 20, failure)
      assert.doesNotMatch(message, /undefined|null/, failure)
    }
  })

  test('un code inconnu (ou celui de la bibliothèque) a quand même un message', () => {
    for (const code of ['icon_error', 'blacklisted', '', 'toString']) {
      const message = installFailureMessage(code, 'Keeper')
      assert.match(message, /« Keeper » a échoué/)
      assert.match(message, /journal des extensions/)
    }
  })

  test('le nom de l’extension est cité, son identifiant sans nom', () => {
    assert.match(
      installFailureMessage('already_enabled', 'Keeper'),
      /^« Keeper » est déjà installée et activée/
    )
    assert.match(installFailureMessage('install_in_progress', '  '), /« cette extension »/)
  })

  test('désactivée dans Plume : dit où la réactiver', () => {
    assert.match(
      installFailureMessage('disabled', 'Keeper'),
      /désactivée dans ce profil : réactive-la dans Paramètres > Extensions/
    )
  })

  test('le détail de l’erreur suit le message des téléchargements et des installations', () => {
    assert.match(
      installFailureMessage('download_error', 'Keeper', 'fetch failed : getaddrinfo ENOTFOUND'),
      /Vérifie ta connexion, puis réessaie\. \(fetch failed : getaddrinfo ENOTFOUND\)$/
    )
    assert.match(
      installFailureMessage('install_error', 'Keeper', 'Invalid CRX format'),
      /n’a pas pu être installée\. \(Invalid CRX format\)$/
    )
    assert.doesNotMatch(installFailureMessage('page_changed', 'Keeper', 'x'), /\(x\)/)
  })
})

describe('certificat refusé (PLU-142)', () => {
  test('le message parle d’un logiciel qui inspecte les connexions, puis donne le détail', () => {
    for (const detail of [
      'net::ERR_CERT_AUTHORITY_INVALID',
      'net::ERR_PROXY_CERTIFICATE_INVALID',
      'fetch failed : unable to get local issuer certificate'
    ]) {
      assert.equal(installErrorFailure(detail), 'download_error', detail)
      const message = installFailureMessage('download_error', 'Keeper', detail)
      assert.match(message, /Un antivirus, un VPN ou un proxy inspecte peut-être tes connexions/)
      assert.ok(message.endsWith(`les serveurs de Google. (${detail})`), message)
    }
  })

  test('pas pour une autre panne du réseau', () => {
    for (const detail of [
      'net::ERR_INTERNET_DISCONNECTED',
      'net::ERR_PROXY_CONNECTION_FAILED',
      'Réponse HTTP 404 de clients2.google.com',
      'timeout : le serveur ne répond plus'
    ]) {
      assert.equal(installErrorFailure(detail), 'download_error', detail)
      assert.doesNotMatch(installFailureMessage('download_error', 'Keeper', detail), /antivirus/)
    }
  })

  test('un paquet refusé n’est pas une panne du réseau', () => {
    for (const detail of [
      'Paquet CRX refusé (signature invalide)',
      'Paquet CRX illisible (format)'
    ]) {
      assert.equal(installErrorFailure(detail), 'install_error', detail)
    }
  })
})

describe('offersDirectInstall', () => {
  test('plan B après un échec du store, pas pour une extension déjà là ou refusée', () => {
    const offered = FAILURES.filter(offersDirectInstall)
    assert.deepEqual(offered, [
      'manifest_error',
      'page_changed',
      'download_error',
      'install_error',
      'unknown_error'
    ])
  })
})

describe('storeResultOf', () => {
  test('les codes que la bibliothèque renvoyait à la page', () => {
    assert.equal(storeResultOf('install_in_progress'), 'install_in_progress')
    assert.equal(storeResultOf('manifest_error'), 'manifest_error')
    assert.equal(storeResultOf('download_error'), 'install_error')
    assert.equal(storeResultOf('install_error'), 'install_error')
    assert.equal(storeResultOf('disabled'), 'unknown_error')
    assert.equal(storeResultOf('page_changed'), 'unknown_error')
  })

  test('un code inconnu devient unknown_error', () => {
    assert.equal(storeResultOf('bidon'), 'unknown_error')
    assert.equal(storeResultOf('constructor'), 'unknown_error')
  })
})

describe('errorDetail et installErrorFailure', () => {
  test('le fetch de Node : la cause et son code sont gardés', () => {
    const detail = errorDetail(fetchError('getaddrinfo ENOTFOUND clients2.google.com', 'ENOTFOUND'))
    assert.equal(detail, 'fetch failed : getaddrinfo ENOTFOUND clients2.google.com')
    assert.equal(installErrorFailure(detail), 'download_error')
  })

  test('certificat refusé (antivirus qui inspecte HTTPS, proxy) : téléchargement', () => {
    const detail = errorDetail(
      fetchError('self-signed certificate in certificate chain', 'SELF_SIGNED_CERT_IN_CHAIN')
    )
    assert.match(detail, /\[SELF_SIGNED_CERT_IN_CHAIN\]$/)
    assert.equal(installErrorFailure(detail), 'download_error')
  })

  test('Google refuse le paquet : téléchargement', () => {
    assert.equal(
      installErrorFailure(errorDetail(new Error('Réponse HTTP 204 de clients2.google.com'))),
      'download_error'
    )
  })

  test('paquet illisible ou refusé par Electron : installation', () => {
    assert.equal(installErrorFailure(errorDetail(new Error('Invalid CRX format'))), 'install_error')
    assert.equal(
      installErrorFailure(errorDetail(new Error('Manifest file is missing or unreadable'))),
      'install_error'
    )
  })

  test('une seule ligne, tronquée', () => {
    const detail = errorDetail(new Error(`ligne 1\n${'x'.repeat(500)}`))
    assert.doesNotMatch(detail, /\n/)
    assert.equal(detail.length, 300)
    assert.ok(detail.endsWith('…'))
    assert.equal(errorDetail('texte'), 'texte')
  })
})

describe('installLogLine', () => {
  const at = new Date(2026, 11, 21, 14, 3, 7)

  test('une installation réussie', () => {
    assert.equal(
      installLogLine(at, {
        profile: 'commun',
        id: 'bfogiafebfohielmmehodmfbbebbbpei',
        name: 'Keeper',
        source: 'store',
        outcome: 'installée'
      }),
      '2026-12-21 14:03:07  commun  bfogiafebfohielmmehodmfbbebbbpei  Keeper  store  installée'
    )
  })

  test('un échec, avec son code et son message sur la même ligne', () => {
    assert.equal(
      installLogLine(at, {
        profile: 'profil-travail',
        id: 'bfogiafebfohielmmehodmfbbebbbpei',
        name: 'Password\nManager',
        source: 'palette',
        outcome: 'échec',
        failure: 'download_error',
        message: 'Téléchargement impossible\n(fetch failed)'
      }),
      '2026-12-21 14:03:07  profil-travail  bfogiafebfohielmmehodmfbbebbbpei  Password Manager  palette  échec  download_error  Téléchargement impossible (fetch failed)'
    )
  })
})
