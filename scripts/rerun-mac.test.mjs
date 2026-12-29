// Tests de la relance automatique du Mac (rerun-mac.mjs), lancés par npm test
// (lanceur de tests intégré à Node).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { decide, MAX_RERUNS } from './rerun-mac.mjs'

const run = { conclusion: 'failure', run_attempt: 1, run_number: 94 }
const windows = { name: 'Publication / Installeur Windows', conclusion: 'success' }
const mac = {
  name: 'Publication / Image disque macOS / Image disque macOS',
  conclusion: 'cancelled',
  runner_name: ''
}

describe('decide', () => {
  test('Mac annulé sans machine : relance', () => {
    assert.equal(decide(run, [windows, mac], [run]).rerun, true)
    assert.equal(decide(run, [{ ...mac, name: 'Image disque macOS' }], []).rerun, true)
  })

  test('trois relances, pas une de plus', () => {
    assert.equal(decide({ ...run, run_attempt: MAX_RERUNS }, [mac], []).rerun, true)
    assert.equal(decide({ ...run, run_attempt: MAX_RERUNS + 1 }, [mac], []).rerun, false)
  })

  test('exécution réussie ou annulée (à la main, push plus récent) : rien', () => {
    assert.equal(decide({ ...run, conclusion: 'success' }, [windows], []).rerun, false)
    assert.equal(decide({ ...run, conclusion: 'cancelled' }, [mac], []).rerun, false)
  })

  test('vrai échec, du Mac ou de Windows : rien', () => {
    const macRouge = { ...mac, conclusion: 'failure', runner_name: 'GitHub Actions 1' }
    assert.equal(decide(run, [windows, macRouge], []).rerun, false)
    assert.equal(decide(run, [{ ...windows, conclusion: 'failure' }, mac], []).rerun, false)
  })

  test('Mac annulé en cours de construction : rien', () => {
    const enCours = { ...mac, runner_name: 'GitHub Actions 1' }
    assert.equal(decide(run, [windows, enCours], []).rerun, false)
  })

  test('exécution plus récente : rien, sauf si elle a été sautée', () => {
    const plusRecente = { run_number: 95, conclusion: null, html_url: 'https://exemple' }
    assert.equal(decide(run, [mac], [plusRecente, run]).rerun, false)
    const sautee = { ...plusRecente, conclusion: 'skipped' }
    assert.equal(decide(run, [mac], [sautee, run]).rerun, true)
  })
})
