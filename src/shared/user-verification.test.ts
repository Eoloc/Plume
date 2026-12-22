// Tests de la vérification avant de montrer un mot de passe
// (user-verification.ts, PLU-120), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  allowsAccess,
  canBeAsked,
  createVerificationGate,
  VERIFICATION_GRACE_MS,
  verificationResult,
  type VerificationGate,
  type VerificationResult
} from './user-verification.ts'

// Porte avec une horloge réglable et un système qui répond toujours pareil.
function setup(): {
  gate: VerificationGate
  clock: { now: number }
  asked: () => number
  ask: (result: VerificationResult) => () => Promise<VerificationResult>
} {
  const clock = { now: 1000 }
  let count = 0
  return {
    gate: createVerificationGate(() => clock.now),
    clock,
    asked: () => count,
    ask: (result) => () => {
      count++
      return Promise.resolve(result)
    }
  }
}

// Fenêtre du système restée ouverte, jusqu'à resolve.
function pendingAnswer(): {
  promise: Promise<VerificationResult>
  resolve: (result: VerificationResult) => void
} {
  let resolve: (result: VerificationResult) => void = () => undefined
  const promise = new Promise<VerificationResult>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe('réponses du système', () => {
  test('rien de configuré : on ne demande pas', () => {
    for (const answer of [
      'deviceNotPresent',
      'notConfiguredForUser',
      'disabledByPolicy',
      'unsupported'
    ]) {
      assert.equal(canBeAsked(answer), false, answer)
    }
  })

  test('dans le doute, on demande', () => {
    for (const answer of ['available', 'deviceBusy', 'unknown', 'error 0x80070005', undefined]) {
      assert.equal(canBeAsked(answer), true, String(answer))
    }
  })

  test('tout ce qui n’est pas une réussite est un refus', () => {
    assert.equal(verificationResult('verified'), 'verified')
    for (const answer of [
      'canceled',
      'retriesExhausted',
      'deviceBusy',
      'deviceNotPresent',
      'notConfiguredForUser',
      'disabledByPolicy',
      'error 0x80070005',
      '',
      undefined
    ]) {
      assert.equal(verificationResult(answer), 'refused', String(answer))
    }
  })

  test('Windows sans cette fonction : indisponible', () => {
    assert.equal(verificationResult('unsupported'), 'unavailable')
  })

  test('un refus ne montre jamais rien, contrairement à « indisponible »', () => {
    assert.equal(allowsAccess('verified'), true)
    assert.equal(allowsAccess('unavailable'), true)
    assert.equal(allowsAccess('refused'), false)
  })
})

describe('createVerificationGate', () => {
  test('une réussite vaut 60 secondes, pas une de plus', async () => {
    assert.equal(VERIFICATION_GRACE_MS, 60_000)
    const { gate, clock, asked, ask } = setup()
    assert.equal(await gate.request(ask('verified')), 'verified')
    clock.now += 59_999
    assert.equal(await gate.request(ask('refused')), 'verified')
    assert.equal(asked(), 1)
    // S'en servir ne prolonge pas le délai.
    clock.now += 1
    assert.equal(await gate.request(ask('refused')), 'refused')
    assert.equal(asked(), 2)
  })

  test('toujours redemandé pour l’export, même juste après une réussite', async () => {
    const { gate, asked, ask } = setup()
    await gate.request(ask('verified'))
    assert.equal(await gate.request(ask('refused'), true), 'refused')
    assert.equal(asked(), 2)
  })

  test('un export vérifié sert ensuite à afficher', async () => {
    const { gate, asked, ask } = setup()
    await gate.request(ask('verified'), true)
    assert.equal(await gate.request(ask('refused')), 'verified')
    assert.equal(asked(), 1)
  })

  test('ni un refus ni « indisponible » n’ouvrent de délai', async () => {
    const { gate, asked, ask } = setup()
    assert.equal(await gate.request(ask('refused')), 'refused')
    assert.equal(await gate.request(ask('unavailable')), 'unavailable')
    assert.equal(await gate.request(ask('refused')), 'refused')
    assert.equal(asked(), 3)
  })

  test('session verrouillée : le délai s’arrête', async () => {
    const { gate, asked, ask } = setup()
    await gate.request(ask('verified'))
    gate.reset()
    assert.equal(await gate.request(ask('refused')), 'refused')
    assert.equal(asked(), 2)
  })

  test('session verrouillée pendant la demande : elle ne compte plus', async () => {
    const { gate, asked, ask } = setup()
    const answer = pendingAnswer()
    const request = gate.request(() => answer.promise)
    gate.reset()
    answer.resolve('verified')
    assert.equal(await request, 'refused')
    assert.equal(await gate.request(ask('refused')), 'refused')
    assert.equal(asked(), 1)
  })

  test('une seule demande à la fois : la seconde est refusée', async () => {
    const { gate, asked, ask } = setup()
    const answer = pendingAnswer()
    const first = gate.request(() => answer.promise)
    assert.equal(await gate.request(ask('verified')), 'refused')
    assert.equal(await gate.request(ask('verified'), true), 'refused')
    assert.equal(asked(), 0)
    answer.resolve('verified')
    assert.equal(await first, 'verified')
  })

  test('une erreur est un refus, et n’empêche pas la demande suivante', async () => {
    const { gate, ask } = setup()
    assert.equal(await gate.request(() => Promise.reject(new Error('panne'))), 'refused')
    assert.equal(await gate.request(ask('verified')), 'verified')
  })
})
