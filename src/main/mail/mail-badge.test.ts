// Tests de la pastille du bouton Apps (src/shared/mail-badge.ts) : texte de la
// pastille, nom lu par les lecteurs d'écran et infobulle, lancés par npm test
// (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { unreadBadgeText, unreadLabel, unreadText, unreadTitle } from '../../shared/mail-badge.ts'

const SHORTCUT_TITLE = 'Mail (Ctrl+Maj+M)'

describe('unreadBadgeText', () => {
  test('rien à zéro', () => {
    assert.equal(unreadBadgeText(0), '')
  })

  test('le nombre, jusqu’à 99', () => {
    assert.equal(unreadBadgeText(1), '1')
    assert.equal(unreadBadgeText(99), '99')
  })

  test('« 99+ » au-delà', () => {
    assert.equal(unreadBadgeText(100), '99+')
    assert.equal(unreadBadgeText(4321), '99+')
  })
})

describe('unreadText', () => {
  test('singulier et pluriel', () => {
    assert.equal(unreadText(0), '')
    assert.equal(unreadText(1), '1 conversation non lue')
    assert.equal(unreadText(3), '3 conversations non lues')
  })
})

describe('unreadLabel', () => {
  test('le nom seul sans non lus', () => {
    assert.equal(unreadLabel('Applications', 0, false), 'Applications')
  })

  test('le nombre de conversations non lues, « plus de 99 » au-delà', () => {
    assert.equal(unreadLabel('Applications', 3, false), 'Applications, 3 conversations non lues')
    assert.equal(
      unreadLabel('Applications', 150, false),
      'Applications, plus de 99 conversations non lues'
    )
  })

  test('un compte à reconnecter', () => {
    assert.equal(
      unreadLabel('Applications', 0, true),
      'Applications, un compte Gmail doit être reconnecté'
    )
    assert.equal(
      unreadLabel('Applications', 2, true),
      'Applications, un compte Gmail doit être reconnecté, 2 conversations non lues'
    )
  })
})

describe('unreadTitle', () => {
  test('le nom et le raccourci, puis le nombre de non lus', () => {
    assert.equal(unreadTitle(0, false, SHORTCUT_TITLE), SHORTCUT_TITLE)
    assert.equal(unreadTitle(1, false, SHORTCUT_TITLE), `${SHORTCUT_TITLE}\n1 conversation non lue`)
  })

  test('l’alerte d’un compte à reconnecter en premier', () => {
    assert.equal(
      unreadTitle(0, true, SHORTCUT_TITLE),
      `Un compte Gmail doit être reconnecté\n${SHORTCUT_TITLE}`
    )
  })
})
