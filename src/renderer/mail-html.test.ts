// Tests du nettoyage du HTML des messages et du repli de l'historique cité
// (src/renderer/mail-html.ts), lancés par npm test. Node n'a pas de DOM :
// linkedom (dépendance de développement seulement) analyse le HTML comme le
// ferait DOMParser dans la page. Les exemples sont piégés exprès.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { DOMParser as LinkedomParser } from 'linkedom'
import {
  cleanMailDocument,
  foldQuotes,
  isAllowedUrl,
  misleadingLinks,
  QUOTE_CLASS,
  removeTrackingPixels
} from './mail-html.ts'

function parse(html: string): Document {
  return new LinkedomParser().parseFromString(
    `<!doctype html><html><head></head><body>${html}</body></html>`,
    'text/html'
  ) as unknown as Document
}

function cleaned(html: string): Document {
  const doc = parse(html)
  cleanMailDocument(doc)
  return doc
}

const bodyOf = (doc: Document): string => doc.body.innerHTML

describe('cleanMailDocument', () => {
  test('garde la mise en forme du message', () => {
    const html =
      '<p><b>gras</b> <i>italique</i> <u>souligné</u> <s>barré</s> ' +
      '<span style="background-color:yellow">surligné</span> <font color="red">rouge</font></p>' +
      '<ul><li>un</li></ul><table border="1"><tr><td>A</td><td>B</td></tr></table>' +
      '<img src="https://exemple.fr/logo.png" alt="logo">'
    const doc = cleaned(html)
    for (const selector of ['b', 'i', 'u', 's', 'span[style]', 'font', 'li', 'td', 'img[src]']) {
      assert.ok(doc.querySelector(selector), selector)
    }
  })

  test('retire les scripts, même déguisés', () => {
    const doc = cleaned(
      '<script>alert(1)</script><SCRIPT src="https://x.fr/a.js"></SCRIPT>' +
        '<svg><script>alert(2)</script></svg><p>texte</p>'
    )
    assert.equal(doc.querySelectorAll('script').length, 0)
    assert.match(bodyOf(doc), /texte/)
    assert.doesNotMatch(bodyOf(doc), /alert/)
  })

  test('retire les attributs on…, quelle que soit leur casse', () => {
    const doc = cleaned(
      '<img src="x" onerror="alert(1)"><div OnMouseOver="alert(2)" onclick=alert(3)>a</div>' +
        '<body onload="alert(4)"><svg onload="alert(5)"></svg>'
    )
    for (const node of doc.querySelectorAll('*')) {
      for (const { name } of node.attributes) assert.ok(!/^on/i.test(name), name)
    }
  })

  test('retire cadres, objets, plugins, <base>, <meta http-equiv> et liens non feuilles de style', () => {
    const doc = cleaned(
      '<iframe src="https://x.fr"></iframe><frameset><frame src="https://x.fr"></frameset>' +
        '<object data="x.swf"></object><embed src="x.swf"><applet code="x"></applet>' +
        '<base href="https://piege.fr/"><meta http-equiv="refresh" content="0;url=https://piege.fr">' +
        '<link rel="icon" href="https://x.fr/i.ico"><link rel="prefetch" href="https://x.fr">' +
        '<link rel="stylesheet" href="https://x.fr/style.css"><meta name="viewport" content="width=600">'
    )
    for (const selector of ['iframe', 'frame', 'object', 'embed', 'applet', 'base']) {
      assert.equal(doc.querySelector(selector), null, selector)
    }
    assert.equal(doc.querySelector('meta[http-equiv]'), null)
    assert.equal(doc.querySelectorAll('link').length, 1)
    assert.ok(doc.querySelector('link[rel="stylesheet"]'))
    assert.ok(doc.querySelector('meta[name="viewport"]'))
  })

  test('retire le formulaire et ses champs, garde son texte', () => {
    const doc = cleaned(
      '<form action="https://piege.fr/vol" method="post"><p>Votre avis</p>' +
        '<input name="mdp" type="password"><textarea>t</textarea><select><option>a</option></select>' +
        '<button formaction="javascript:alert(1)">Envoyer</button></form>'
    )
    for (const selector of ['form', 'input', 'textarea', 'select', 'button']) {
      assert.equal(doc.querySelector(selector), null, selector)
    }
    assert.match(bodyOf(doc), /Votre avis/)
  })

  test('refuse javascript:, vbscript: et data: hors images', () => {
    const doc = cleaned(
      '<a id="a" href="javascript:alert(1)">a</a>' +
        '<a id="b" href=" JaVaScRiPt:alert(1)">b</a>' +
        '<a id="c" href="java&#x09;script:alert(1)">c</a>' +
        '<a id="d" href="vbscript:msgbox(1)">d</a>' +
        '<a id="e" href="data:text/html,<script>alert(1)</script>">e</a>' +
        '<img id="f" src="data:text/html;base64,PHNjcmlwdD4=">' +
        '<svg><a id="g" xlink:href="javascript:alert(1)"><text>g</text></a></svg>' +
        '<table id="h" background="javascript:alert(1)"><tr><td>h</td></tr></table>'
    )
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      assert.equal(doc.getElementById(id)?.getAttribute('href'), null, id)
    }
    assert.equal(doc.getElementById('f')?.getAttribute('src'), null)
    assert.equal(doc.getElementById('g')?.getAttribute('xlink:href'), null)
    assert.equal(doc.getElementById('h')?.getAttribute('background'), null)
  })

  test('garde les liens du web, mailto:, les ancres, cid: et les images data:', () => {
    const doc = cleaned(
      '<a id="a" href="https://exemple.fr/page">a</a><a id="b" href="mailto:jean@exemple.fr">b</a>' +
        '<a id="c" href="#haut">c</a><img id="d" src="cid:image001@01D9">' +
        '<img id="e" src="data:image/png;base64,iVBORw0KGgo=">'
    )
    assert.equal(doc.getElementById('a')?.getAttribute('href'), 'https://exemple.fr/page')
    assert.equal(doc.getElementById('b')?.getAttribute('href'), 'mailto:jean@exemple.fr')
    assert.equal(doc.getElementById('c')?.getAttribute('href'), '#haut')
    assert.equal(doc.getElementById('d')?.getAttribute('src'), 'cid:image001@01D9')
    assert.match(doc.getElementById('e')?.getAttribute('src') ?? '', /^data:image\/png/)
  })

  test('ouvre chaque lien dans un nouvel onglet, sans référent', () => {
    const doc = cleaned(
      '<a href="https://exemple.fr" target="_self">a</a><map><area href="https://x.fr"></map>'
    )
    for (const link of doc.querySelectorAll('a, area')) {
      assert.equal(link.getAttribute('target'), '_blank')
      assert.equal(link.getAttribute('rel'), 'noopener noreferrer')
    }
  })
})

describe('isAllowedUrl', () => {
  test('accepte le web et refuse le reste', () => {
    assert.ok(isAllowedUrl('href', 'https://exemple.fr'))
    assert.ok(isAllowedUrl('src', '//cdn.exemple.fr/a.png'))
    assert.ok(isAllowedUrl('src', 'data:image/gif;base64,R0lG'))
    assert.ok(!isAllowedUrl('href', 'data:image/gif;base64,R0lG'))
    assert.ok(!isAllowedUrl('href', 'file:///C:/Windows/win.ini'))
    assert.ok(!isAllowedUrl('href', 'plume://mail'))
    assert.ok(!isAllowedUrl('href', '  javascript:alert(1)'))
  })
})

// Texte visible du document, historique replié exclu.
function visibleText(doc: Document): string {
  const copy = doc.body.cloneNode(true) as HTMLElement
  for (const details of copy.querySelectorAll(`.${QUOTE_CLASS}`)) details.remove()
  return copy.textContent.replace(/\s+/g, ' ').trim()
}

function folded(html: string): { doc: Document; isFolded: boolean } {
  const doc = parse(html)
  const isFolded = foldQuotes(doc)
  return { doc, isFolded }
}

describe('foldQuotes', () => {
  test('replie la réponse citée de Gmail derrière « ··· »', () => {
    const { doc, isFolded } = folded(
      '<div dir="ltr">Merci, <b>parfait</b>.</div><br>' +
        '<div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">' +
        'Le jeu. 4 déc. 2026 à 10:12, Jean &lt;jean@exemple.fr&gt; a écrit :<br></div>' +
        '<blockquote class="gmail_quote">On se voit jeudi ?</blockquote></div>'
    )
    assert.ok(isFolded)
    const details = doc.querySelector(`details.${QUOTE_CLASS}`)
    assert.ok(details)
    assert.equal(details.querySelector('summary')?.textContent, '···')
    assert.match(details.textContent, /On se voit jeudi/)
    assert.equal(visibleText(doc), 'Merci, parfait.')
  })

  test("replie l'historique d'Outlook, trait et suite compris", () => {
    const { doc, isFolded } = folded(
      '<div class="WordSection1"><p>Bonjour, voici le devis.</p></div>' +
        '<hr><div id="divRplyFwdMsg"><b>De :</b> Jean<br><b>Envoyé :</b> jeudi</div>' +
        '<div><p>Pouvez-vous m’envoyer le devis ?</p></div>'
    )
    assert.ok(isFolded)
    assert.equal(visibleText(doc), 'Bonjour, voici le devis.')
    const details = doc.querySelector(`details.${QUOTE_CLASS}`)
    assert.ok(details?.querySelector('hr'))
    assert.match(details?.textContent ?? '', /envoyer le devis/)
  })

  test("replie les citations d'Apple Mail, une seule fois si elles s'imbriquent", () => {
    const { doc, isFolded } = folded(
      '<div>Oui !</div><div>Le 4 déc. 2026 à 10:12, Jean a écrit :</div>' +
        '<blockquote type="cite"><div>Ça marche ?</div>' +
        '<blockquote type="cite">Première question</blockquote></blockquote>'
    )
    assert.ok(isFolded)
    assert.equal(doc.querySelectorAll(`details.${QUOTE_CLASS}`).length, 1)
    // L'annonce « … a écrit : » reste visible, la citation est repliée.
    assert.match(visibleText(doc), /^Oui !\s*Le 4 déc\. 2026 à 10:12, Jean a écrit :$/)
  })

  test('ne replie pas un message transféré', () => {
    const { doc, isFolded } = folded(
      '<div>Pour info</div><div class="gmail_quote">---------- Forwarded message ---------<br>' +
        'De : Jean<br><p>Le contenu transféré</p></div>'
    )
    assert.ok(!isFolded)
    assert.match(visibleText(doc), /Le contenu transféré/)
  })

  test('ne fait rien sans historique, ni pour un historique vide', () => {
    assert.ok(!folded('<p>Un message tout simple.</p>').isFolded)
    assert.ok(!folded('<p>Texte</p><div class="gmail_quote"> </div>').isFolded)
  })
})

describe('removeTrackingPixels', () => {
  test('retire les pixels espions distants, garde les vraies images', () => {
    const doc = cleaned(
      '<img src="https://suivi.exemple.fr/o.gif" width="1" height="1">' +
        '<img src="https://suivi.exemple.fr/p.gif" style="display:none">' +
        '<img src="//suivi.exemple.fr/q.gif" style="width:0;height:0">' +
        '<img src="https://exemple.fr/photo.jpg" width="600" height="400" alt="photo">'
    )
    assert.equal(removeTrackingPixels(doc), 3)
    const images = [...doc.querySelectorAll('img')]
    assert.deepEqual(
      images.map((image) => image.getAttribute('src')),
      ['https://exemple.fr/photo.jpg']
    )
  })

  test('ne touche pas aux images intégrées, même minuscules', () => {
    const doc = cleaned('<img src="cid:puce@x" width="1" height="1">')
    assert.equal(removeTrackingPixels(doc), 0)
    assert.equal(doc.querySelectorAll('img').length, 1)
  })
})

describe('misleadingLinks', () => {
  test("repère un lien dont le texte affiche l'adresse d'un autre site", () => {
    const doc = cleaned(
      '<a href="https://autre-site.fr/login">https://www.banque.fr</a>' +
        '<a href="https://www.banque.fr/compte">https://www.banque.fr</a>' +
        '<a href="https://autre-site.fr/">Mon compte</a>'
    )
    assert.deepEqual(
      [...misleadingLinks(doc)],
      [['https://autre-site.fr/login', { shown: 'https://www.banque.fr', target: 'autre-site.fr' }]]
    )
  })
})
