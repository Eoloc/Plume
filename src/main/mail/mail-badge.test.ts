// Tests de l'icône Mail de la barre (src/shared/mail-badge.ts) : texte de la
// pastille, nom lu par les lecteurs d'écran et infobulle, lancés par npm test
// (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  mailButtonLabel,
  mailButtonTitle,
  unreadBadgeText,
  unreadText
} from '../../shared/mail-badge.ts'

const SHORTCUT_TITLE = 'Plume Mail (Ctrl+Maj+M)'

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

describe('mailButtonLabel', () => {
  test('le nom seul sans non lus', () => {
    assert.equal(mailButtonLabel(0, false), 'Plume Mail')
  })

  test('le nombre exact de conversations non lues, même au-delà de 99', () => {
    assert.equal(mailButtonLabel(3, false), 'Plume Mail, 3 conversations non lues')
    assert.equal(mailButtonLabel(150, false), 'Plume Mail, 150 conversations non lues')
  })

  test('un compte à reconnecter', () => {
    assert.equal(mailButtonLabel(0, true), 'Plume Mail, un compte Gmail doit être reconnecté')
    assert.equal(
      mailButtonLabel(2, true),
      'Plume Mail, un compte Gmail doit être reconnecté, 2 conversations non lues'
    )
  })
})

describe('mailButtonTitle', () => {
  test('le nom et le raccourci, puis le nombre de non lus', () => {
    assert.equal(mailButtonTitle(0, false, SHORTCUT_TITLE), SHORTCUT_TITLE)
    assert.equal(
      mailButtonTitle(1, false, SHORTCUT_TITLE),
      `${SHORTCUT_TITLE}\n1 conversation non lue`
    )
  })

  test('l’alerte d’un compte à reconnecter en premier', () => {
    assert.equal(
      mailButtonTitle(0, true, SHORTCUT_TITLE),
      `Un compte Gmail doit être reconnecté\n${SHORTCUT_TITLE}`
    )
  })
})
