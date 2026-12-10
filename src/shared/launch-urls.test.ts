// Tests de l'extraction des adresses de la ligne de commande (launch-urls.ts),
// lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { extractLaunchUrls, parseLaunchUrl } from './launch-urls.ts'

const EXE = 'C:\\Users\\alex\\AppData\\Local\\Programs\\Plume\\Plume.exe'

describe('extractLaunchUrls', () => {
  test('lien cliqué ailleurs : commande inscrite « Plume.exe -- "%1" »', () => {
    assert.deepEqual(extractLaunchUrls([EXE, '--', 'https://exemple.fr/page?q=1']), [
      'https://exemple.fr/page?q=1'
    ])
  })

  test('adresse http, normalisée', () => {
    assert.deepEqual(extractLaunchUrls([EXE, '--', 'HTTP://Exemple.FR']), ['http://exemple.fr/'])
  })

  test('plusieurs adresses : toutes, dans l’ordre', () => {
    assert.deepEqual(extractLaunchUrls([EXE, '--', 'https://a.fr/', 'https://b.fr/']), [
      'https://a.fr/',
      'https://b.fr/'
    ])
  })

  test('options ajoutées par Chromium à la seconde instance : ignorées', () => {
    assert.deepEqual(
      extractLaunchUrls([
        EXE,
        '--allow-file-access-from-files',
        '--original-process-start-time=13377777777777777',
        '--',
        'https://exemple.fr/'
      ]),
      ['https://exemple.fr/']
    )
  })

  test('jamais d’option de Chromium, même avec une adresse en valeur', () => {
    assert.deepEqual(
      extractLaunchUrls([
        EXE,
        '--gpu-launcher=calc.exe',
        '--renderer-cmd-prefix=https://exemple.fr/',
        '-https://exemple.fr/',
        '/https://exemple.fr/'
      ]),
      []
    )
  })

  test('« -- » seul, sans adresse : rien', () => {
    assert.deepEqual(extractLaunchUrls([EXE, '--']), [])
  })

  test('l’exécutable n’est jamais une adresse', () => {
    assert.deepEqual(extractLaunchUrls(['https://exemple.fr/']), [])
  })

  test('chemins et dossier de l’application (développement) : ignorés', () => {
    assert.deepEqual(
      extractLaunchUrls([EXE, '.', 'C:\\Users\\alex\\page.html', '\\\\serveur\\partage\\a.pdf']),
      []
    )
  })

  test('autres protocoles refusés : javascript:, file:, data:, plume:, mailto:', () => {
    assert.deepEqual(
      extractLaunchUrls([
        EXE,
        '--',
        'javascript:alert(1)',
        'file:///C:/Windows/win.ini',
        'data:text/html,<script>alert(1)</script>',
        'plume://mail',
        'mailto:alex@exemple.fr'
      ]),
      []
    )
  })

  test('texte qui n’est pas une adresse : ignoré', () => {
    assert.deepEqual(extractLaunchUrls([EXE, '--', 'exemple.fr', 'https://', '']), [])
  })

  test('espaces autour de l’adresse retirés', () => {
    assert.deepEqual(extractLaunchUrls([EXE, '--', '  https://exemple.fr/  ']), [
      'https://exemple.fr/'
    ])
  })
})

describe('parseLaunchUrl', () => {
  test('lien reçu par open-url (macOS)', () => {
    assert.equal(parseLaunchUrl('https://exemple.fr/a b'), 'https://exemple.fr/a%20b')
  })

  test('option ou autre protocole : null', () => {
    assert.equal(parseLaunchUrl('--inspect=9229'), null)
    assert.equal(parseLaunchUrl('file:///etc/passwd'), null)
    assert.equal(parseLaunchUrl('javascript:alert(1)'), null)
  })
})
