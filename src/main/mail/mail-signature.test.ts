// Tests de la signature d'un compte (src/shared/mail-signature.ts, PLU-78) :
// nettoyage du HTML, version texte, lecture du fichier des comptes. Lancés
// par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  cleanSignatureHtml,
  isSignatureEmpty,
  MAX_MAIL_SIGNATURE_LENGTH,
  parseSignature,
  sanitizeSignatureHtml,
  signatureText
} from '../../shared/mail-signature.ts'

describe('sanitizeSignatureHtml', () => {
  test('garde la mise en forme simple, sans attribut', () => {
    assert.equal(
      sanitizeSignatureHtml(
        '<div dir="ltr" style="color:red"><strong>Alex</strong> <em>Asousa</em><br><u>Pro</u></div>'
      ),
      '<div><b>Alex</b> <i>Asousa</i><br><u>Pro</u></div>'
    )
  })

  test('retire scripts, styles, images et événements, garde le texte', () => {
    assert.equal(
      sanitizeSignatureHtml(
        '<style>b{color:red}</style><script>alert(1)</script>' +
          '<span onclick="x()">Alex</span><img src="https://pixel.exemple/t.gif" onerror="x()">' +
          '<!-- commentaire --><font face="Arial">Lyon</font>'
      ),
      'AlexLyon'
    )
  })

  test('liens : http, https et mailto seulement, adresse échappée', () => {
    assert.equal(
      sanitizeSignatureHtml('<a href="https://plume.app/?a=1&amp;b=2" target="_blank">Site</a>'),
      '<a href="https://plume.app/?a=1&amp;b=2">Site</a>'
    )
    assert.equal(
      sanitizeSignatureHtml('<a href="mailto:alex@exemple.fr">Écrire</a>'),
      '<a href="mailto:alex@exemple.fr">Écrire</a>'
    )
    assert.equal(sanitizeSignatureHtml('<a href="javascript:alert(1)">Piège</a>'), 'Piège')
    assert.equal(sanitizeSignatureHtml("<a href='data:text/html,x'>Piège</a>"), 'Piège')
  })

  test('texte échappé, entités décodées une seule fois', () => {
    assert.equal(
      sanitizeSignatureHtml('Dupont &amp; fils &lt;script&gt; &eacute;'),
      'Dupont &amp; fils &lt;script&gt; &amp;eacute;'
    )
    assert.equal(sanitizeSignatureHtml('a < b'), 'a &lt; b')
  })

  test('balises mal fermées : fermées dans l’ordre, fermetures orphelines ignorées', () => {
    assert.equal(sanitizeSignatureHtml('<b><i>Alex</b></div>'), '<b><i>Alex</i></b>')
    assert.equal(sanitizeSignatureHtml('<ul><li>Un<li>Deux'), '<ul><li>Un<li>Deux</li></li></ul>')
  })

  test('tableaux : le texte des cellules, séparé, une ligne par rangée', () => {
    assert.equal(
      sanitizeSignatureHtml(
        '<table><tr><td>Alex</td><td>Asousa</td></tr><tr><td>06 00 00 00 00</td></tr></table>'
      ),
      '<div>Alex Asousa </div><div>06 00 00 00 00 </div>'
    )
  })

  test('espaces du code HTML réunies', () => {
    assert.equal(
      sanitizeSignatureHtml('<div>\n  Alex\n  Asousa\n</div>'),
      '<div> Alex Asousa </div>'
    )
  })
})

describe('signatureText', () => {
  test('lignes, puces, numéros et adresses des liens', () => {
    const html = sanitizeSignatureHtml(
      '<div><b>Alex</b> Asousa</div><div>Data &amp; automatisation</div>' +
        '<div><a href="https://plume.app">plume.app</a> · <a href="https://exemple.fr">Site</a></div>' +
        '<ul><li>Lyon</li><li>Paris</li></ul><ol><li>Un</li><li>Deux</li></ol>'
    )
    assert.equal(
      signatureText(html),
      [
        'Alex Asousa',
        'Data & automatisation',
        'plume.app (https://plume.app/) · Site (https://exemple.fr/)',
        '- Lyon',
        '- Paris',
        '1. Un',
        '2. Deux'
      ].join('\n')
    )
  })

  test('lien mailto : l’adresse sans « mailto: », pas répétée si c’est le texte', () => {
    assert.equal(
      signatureText('<a href="mailto:alex@exemple.fr">alex@exemple.fr</a>'),
      'alex@exemple.fr'
    )
  })

  test('retours à la ligne et espaces insécables', () => {
    assert.equal(signatureText('<div>Alex<br>06&nbsp;00</div><div><br></div>'), 'Alex\n06 00')
  })
})

describe('signature d’un compte', () => {
  test('vide : sans texte, ou rien que des retours à la ligne', () => {
    assert.equal(isSignatureEmpty(''), true)
    assert.equal(isSignatureEmpty('<div><br></div>'), true)
    assert.equal(cleanSignatureHtml('<div dir="ltr"><br></div>'), '')
    assert.equal(isSignatureEmpty('<b>Alex</b>'), false)
  })

  test('tirets du début retirés, ceux du texte gardés', () => {
    assert.equal(cleanSignatureHtml('-- <br><b>Alex</b>'), '<b>Alex</b>')
    assert.equal(cleanSignatureHtml('<div dir="ltr">--<br>Alex</div>'), 'Alex')
    assert.equal(cleanSignatureHtml('<div>—</div><div>Alex</div>'), 'Alex')
    assert.equal(cleanSignatureHtml('Alex -- Lyon'), 'Alex -- Lyon')
  })

  test('les enveloppes de l’éditeur ne s’empilent pas d’un enregistrement à l’autre', () => {
    assert.equal(
      cleanSignatureHtml('<div dir="ltr"><div><b>Alex</b><br>Lyon</div></div>'),
      '<b>Alex</b><br>Lyon'
    )
    assert.equal(
      cleanSignatureHtml('<div>Alex</div><div>Lyon</div>'),
      '<div>Alex</div><div>Lyon</div>'
    )
    assert.equal(
      cleanSignatureHtml('<div><div>Alex</div><div>Lyon</div></div>'),
      '<div>Alex</div><div>Lyon</div>'
    )
  })

  test('trop longue : refusée', () => {
    assert.equal(cleanSignatureHtml('a'.repeat(MAX_MAIL_SIGNATURE_LENGTH + 1)), null)
    assert.equal(
      cleanSignatureHtml('a'.repeat(MAX_MAIL_SIGNATURE_LENGTH)),
      'a'.repeat(MAX_MAIL_SIGNATURE_LENGTH)
    )
  })

  test('lue du fichier : absente, invalide ou à nettoyer', () => {
    assert.deepEqual(parseSignature(undefined), { html: '', withReplies: true })
    assert.deepEqual(parseSignature('Alex'), { html: '', withReplies: true })
    assert.deepEqual(
      parseSignature({ html: '<script>x</script><b>Alex</b>', withReplies: false }),
      {
        html: '<b>Alex</b>',
        withReplies: false
      }
    )
  })
})
