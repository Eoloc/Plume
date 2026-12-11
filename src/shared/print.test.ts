// Tests de l'impression et de l'enregistrement en PDF (print.ts), lancés par
// npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { isPrintableUrl, MAX_PDF_NAME_LENGTH, pdfFilename } from './print.ts'

describe('isPrintableUrl', () => {
  test('une page web s’imprime', () => {
    assert.equal(isPrintableUrl('https://exemple.fr/article'), true)
    assert.equal(isPrintableUrl('http://exemple.fr'), true)
  })

  test('ni onglet vide, ni Plume Mail, ni code source', () => {
    assert.equal(isPrintableUrl(''), false)
    assert.equal(isPrintableUrl('plume://mail'), false)
    assert.equal(isPrintableUrl('view-source:https://exemple.fr'), false)
    assert.equal(isPrintableUrl('file:///C:/secret.txt'), false)
  })
})

describe('pdfFilename', () => {
  const url = 'https://www.exemple.fr/article'

  test('le titre de la page, suivi de .pdf', () => {
    assert.equal(pdfFilename('Recette des crêpes', url), 'Recette des crêpes.pdf')
  })

  test('les caractères refusés par Windows deviennent des espaces', () => {
    assert.equal(
      pdfFilename('Prix : 10 € / mois | "Offre" <web>?*', url),
      'Prix 10 € mois Offre web.pdf'
    )
    assert.equal(pdfFilename('C:\\Windows\\system32', url), 'C Windows system32.pdf')
  })

  test('caractères de contrôle et d’inversion du sens de lecture retirés', () => {
    assert.equal(pdfFilename('rapport\u202Efdp.exe', url), 'rapport fdp.exe.pdf')
    assert.equal(pdfFilename('ligne 1\nligne 2\t!', url), 'ligne 1 ligne 2 !.pdf')
  })

  test('ni point ni espace au début ou à la fin', () => {
    assert.equal(pdfFilename('  ...Titre...  ', url), 'Titre.pdf')
  })

  test('sans titre, le site de la page', () => {
    assert.equal(pdfFilename('', url), 'exemple.fr.pdf')
    assert.equal(pdfFilename('  ///  ', 'https://docs.exemple.fr'), 'docs.exemple.fr.pdf')
  })

  test('sans titre ni site, « page »', () => {
    assert.equal(pdfFilename('', 'adresse invalide'), 'page.pdf')
    assert.equal(pdfFilename('...', ''), 'page.pdf')
  })

  test('noms réservés par Windows', () => {
    assert.equal(pdfFilename('CON', url), 'CON (page).pdf')
    assert.equal(pdfFilename('lpt1', url), 'lpt1 (page).pdf')
    assert.equal(pdfFilename('nul.txt', url), 'nul.txt (page).pdf')
    assert.equal(pdfFilename('Console', url), 'Console.pdf')
    assert.equal(pdfFilename('COM10', url), 'COM10.pdf')
  })

  test('titre trop long coupé, sans couper un emoji', () => {
    const name = pdfFilename(`${'a'.repeat(MAX_PDF_NAME_LENGTH - 1)}😀😀`, url)
    assert.equal(name, `${'a'.repeat(MAX_PDF_NAME_LENGTH - 1)}😀.pdf`)
  })
})
