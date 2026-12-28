// Tests du message sur la version d'Electron (electron-status.ts), lancés par
// npm test : le rouge (« action ») seulement quand une mise à jour de Plume est
// à installer (PLU-119).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { AboutCheck } from './about.ts'
import type { ElectronCheck } from './electron-releases.ts'
import { electronStatus, type ElectronStatus } from './electron-status.ts'
import type { UpdateState, UpdateStatus } from './updates.ts'

const PATCH = { version: '45.6.1', date: '2026-12-10', chrome: '156.0.9000.1' }
const PENDING = { version: '45.8.2', date: '2026-12-18', chrome: '156.0.9100.2' }

const COMING =
  'Une mise à jour de sécurité arrive bientôt avec une prochaine version de Plume. Rien à faire de ton côté.'

// Mots réservés au détail technique, jamais dans une note « info ».
const JARGON = /Electron|Chromium|castlabs|Widevine|\d/

const PLUME_UPDATES: UpdateStatus[] = [
  { type: 'available', version: '0.9.0', url: 'https://example.com' },
  { type: 'downloading', version: '0.9.0', progress: 0.5, background: true },
  { type: 'ready', version: '0.9.0' }
]

function update(
  status: UpdateStatus = { type: 'upToDate' },
  method: UpdateState['method'] = 'install'
): UpdateState {
  return { method, status, checkedAt: null, isVerifying: false }
}

function statusFor(
  electron: Partial<ElectronCheck>,
  state: UpdateState | null = update()
): ElectronStatus {
  const check: AboutCheck = {
    status: 'done',
    electron: {
      patch: null,
      pending: null,
      latestMajor: 47,
      latest: null,
      isSupported: true,
      ...electron
    },
    chromiumDate: null
  }
  return electronStatus({ electron: '45.5.0', check }, state)
}

describe('electronStatus', () => {
  test('cas 1 : Electron plus maintenu, note grise', () => {
    const status = statusFor({ isSupported: false, latestMajor: 48 })
    assert.equal(status.tone, 'info')
    assert.equal(
      status.text,
      'Plume passera bientôt à une version plus récente de son moteur. Rien à faire de ton côté.'
    )
    assert.match(status.detail ?? '', /Electron 45 n’est plus maintenu.*Electron 48\.$/)
    assert.equal(status.command, null)
  })

  test('cas 2 : correctif et mise à jour de Plume, seul cas à régler', () => {
    for (const plume of PLUME_UPDATES) {
      const status = statusFor({ patch: PATCH }, update(plume))
      assert.equal(status.tone, 'action', plume.type)
      assert.match(
        status.text,
        /^Electron 45\.6\.1 .*10 décembre 2026 \(Chromium 156\.0\.9000\.1\)/
      )
      assert.match(status.text, /Installe la mise à jour de Plume ci-dessus/)
      assert.equal(status.detail, null)
      assert.equal(status.command, null)
    }
  })

  test('cas 3 : correctif sans version de Plume, note grise', () => {
    for (const state of [null, update()]) {
      const status = statusFor({ patch: PATCH }, state)
      assert.equal(status.tone, 'info')
      assert.equal(status.text, COMING)
      assert.match(status.detail ?? '', /Electron 45\.6\.1 .*prochaine version de Plume\.$/)
      assert.equal(status.command, null)
    }
  })

  test('cas 3, hors version installée : la commande du développeur reste', () => {
    const status = statusFor({ patch: PATCH }, update({ type: 'idle' }, 'none'))
    assert.equal(status.tone, 'info')
    assert.match(status.command ?? '', /^npm install .*#v45\.6\.1\+wvcus"$/)
  })

  test('cas 4 : castlabs pas encore prêt, note grise', () => {
    // Même avec une mise à jour de Plume : elle n'apporterait pas ce correctif.
    for (const state of [null, update(), ...PLUME_UPDATES.map((plume) => update(plume))]) {
      const status = statusFor({ pending: PENDING }, state)
      assert.equal(status.tone, 'info')
      assert.equal(status.text, COMING)
      assert.match(status.detail ?? '', /Electron 45\.8\.2 .*18 décembre 2026.*castlabs/)
      assert.equal(status.command, null)
    }
  })

  test('les notes grises restent sans jargon', () => {
    for (const electron of [{ isSupported: false }, { patch: PATCH }, { pending: PENDING }]) {
      assert.doesNotMatch(statusFor(electron).text, JARGON)
    }
  })

  test('à jour, vérification en cours ou impossible : rien à signaler', () => {
    assert.deepEqual(statusFor({}), {
      tone: 'ok',
      text: 'Electron est à jour.',
      detail: null,
      command: null
    })
    for (const status of ['checking', 'failed'] as const) {
      assert.equal(electronStatus({ electron: '45.5.0', check: { status } }, null).tone, 'ok')
    }
  })
})
