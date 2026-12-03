// Tests du classement des erreurs de mise à jour (update-errors.ts), lancés
// par npm test (lanceur de tests intégré à Node, sans Electron). Les erreurs
// reproduisent celles d'electron-updater et de builder-util-runtime.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { classifyUpdateError, updateErrorDetail } from './update-errors.ts'

// Erreur avec un code, comme newError() de builder-util-runtime.
function codedError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code })
}

// Comme HttpError de builder-util-runtime.
function httpError(statusCode: number): Error {
  return Object.assign(new Error(`${String(statusCode)} Erreur`), {
    name: 'HttpError',
    statusCode,
    code: `HTTP_ERROR_${String(statusCode)}`
  })
}

describe('classifyUpdateError', () => {
  test('dépôt sans release : rien de publié', () => {
    assert.equal(
      classifyUpdateError(codedError('No published versions on GitHub', 'ERR_XML_MISSED_ELEMENT')),
      'noRelease'
    )
    assert.equal(
      classifyUpdateError(
        codedError('No published versions on GitHub', 'ERR_UPDATER_NO_PUBLISHED_VERSIONS')
      ),
      'noRelease'
    )
  })

  test('releases/latest introuvable : rien de publié', () => {
    const error = codedError(
      'Unable to find latest version on GitHub (https://github.com/Eoloc/Plume/releases/latest), please ensure a production release exists: HttpError: 404 Not Found\n    at createHttpError',
      'ERR_UPDATER_LATEST_VERSION_NOT_FOUND'
    )
    assert.equal(classifyUpdateError(error), 'noRelease')
  })

  test('releases/latest enveloppant une erreur réseau : selon cette erreur', () => {
    const offline = codedError(
      'Unable to find latest version on GitHub (…): Error: net::ERR_INTERNET_DISCONNECTED',
      'ERR_UPDATER_LATEST_VERSION_NOT_FOUND'
    )
    assert.equal(classifyUpdateError(offline), 'offline')
    const busy = codedError(
      'Unable to find latest version on GitHub (…): HttpError: 503 Service Unavailable',
      'ERR_UPDATER_LATEST_VERSION_NOT_FOUND'
    )
    assert.equal(classifyUpdateError(busy), 'unreachable')
  })

  test('latest.yml absent de la release : incomplète', () => {
    const error = codedError(
      'Cannot find latest.yml in the latest release artifacts (…): HttpError: 404 Not Found',
      'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND'
    )
    assert.equal(classifyUpdateError(error), 'incomplete')
  })

  test('pas de réseau', () => {
    assert.equal(classifyUpdateError(new Error('net::ERR_INTERNET_DISCONNECTED')), 'offline')
    assert.equal(classifyUpdateError(new Error('net::ERR_NAME_NOT_RESOLVED')), 'offline')
    assert.equal(
      classifyUpdateError(codedError('getaddrinfo ENOTFOUND github.com', 'ENOTFOUND')),
      'offline'
    )
  })

  test('hors ligne selon net.isOnline(), quelle que soit l’erreur', () => {
    assert.equal(classifyUpdateError(new Error('Erreur quelconque'), false), 'offline')
    assert.equal(classifyUpdateError(httpError(500), false), 'offline')
  })

  test('GitHub injoignable : connexion, délai, 5xx', () => {
    assert.equal(classifyUpdateError(new Error('net::ERR_CONNECTION_REFUSED')), 'unreachable')
    assert.equal(classifyUpdateError(new Error('net::ERR_TIMED_OUT')), 'unreachable')
    assert.equal(
      classifyUpdateError(codedError('connect ETIMEDOUT 140.82.121.3:443', 'ETIMEDOUT')),
      'unreachable'
    )
    // AbortSignal.timeout() de la méthode « link ».
    const timeout = Object.assign(new Error('The operation was aborted due to timeout'), {
      name: 'TimeoutError'
    })
    assert.equal(classifyUpdateError(timeout), 'unreachable')
    assert.equal(classifyUpdateError(httpError(500)), 'unreachable')
    assert.equal(classifyUpdateError(httpError(502)), 'unreachable')
  })

  test('limite de requêtes de GitHub (403, 429) : injoignable', () => {
    assert.equal(classifyUpdateError(httpError(403)), 'unreachable')
    assert.equal(classifyUpdateError(httpError(429)), 'unreachable')
  })

  test('404 (releases/latest de la méthode « link ») : rien de publié', () => {
    assert.equal(classifyUpdateError(httpError(404)), 'noRelease')
    // Erreur de la méthode « link » : seulement statusCode.
    const linkError = Object.assign(new Error('releases/latest : 404'), { statusCode: 404 })
    assert.equal(classifyUpdateError(linkError), 'noRelease')
  })

  test('erreur inconnue', () => {
    assert.equal(classifyUpdateError(new Error('sha512 checksum mismatch')), 'unknown')
    assert.equal(classifyUpdateError(httpError(400)), 'unknown')
    assert.equal(classifyUpdateError('texte'), 'unknown')
    assert.equal(classifyUpdateError(null), 'unknown')
  })
})

describe('updateErrorDetail', () => {
  test('message sur une ligne', () => {
    assert.equal(
      updateErrorDetail(new Error('Première ligne\n    seconde  ligne')),
      'Première ligne seconde ligne'
    )
  })

  test('message tronqué à 200 caractères', () => {
    const detail = updateErrorDetail(new Error('x'.repeat(500)))
    assert.equal(detail.length, 200)
    assert.ok(detail.endsWith('…'))
  })

  test('valeur qui n’est pas une erreur', () => {
    assert.equal(updateErrorDetail('hors ligne'), 'hors ligne')
  })
})
