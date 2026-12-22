// Tests de la lecture des icônes de sites (favicon-image.ts), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { cleanSvg, faviconFormat, pickIcoImage, pngSize } from './favicon-image.ts'

const bytes = (text: string): Uint8Array =>
  Uint8Array.from(text, (character) => character.charCodeAt(0))

const PNG_START = '\x89PNG\r\n\x1a\n'
const NAMESPACE = 'xmlns="http://www.w3.org/2000/svg"'

// Fichier .ico : une entrée par image (taille, couleurs, contenu).
function ico(images: { size: number; depth: number; data: Uint8Array }[]): Uint8Array {
  const start = 6 + images.length * 16
  const total = images.reduce((sum, { data }) => sum + data.length, start)
  const file = new Uint8Array(total)
  const view = new DataView(file.buffer)
  view.setUint16(2, 1, true)
  view.setUint16(4, images.length, true)
  let offset = start
  for (const [index, { size, depth, data }] of images.entries()) {
    const entry = 6 + index * 16
    file[entry] = size % 256
    file[entry + 1] = size % 256
    view.setUint16(entry + 6, depth, true)
    view.setUint32(entry + 8, data.length, true)
    view.setUint32(entry + 12, offset, true)
    file.set(data, offset)
    offset += data.length
  }
  return file
}

describe('faviconFormat', () => {
  test('reconnaît les images à leur contenu', () => {
    assert.equal(faviconFormat(bytes(`${PNG_START}…`)), 'image/png')
    assert.equal(faviconFormat(bytes('\xff\xd8\xff\xe0')), 'image/jpeg')
    assert.equal(faviconFormat(bytes('GIF89a…')), 'image/gif')
    assert.equal(faviconFormat(bytes('RIFF0000WEBPVP8 ')), 'image/webp')
    assert.equal(faviconFormat(bytes('\0\0\x01\0\x01\0')), 'image/x-icon')
    assert.equal(faviconFormat(bytes(`<svg ${NAMESPACE}/>`)), 'image/svg+xml')
    assert.equal(
      faviconFormat(bytes(`\xef\xbb\xbf<?xml version="1.0"?>\n<!-- x -->\n<svg ${NAMESPACE}/>`)),
      'image/svg+xml'
    )
  })

  test("écarte ce qui n'en est pas une (page de connexion, fichier vide)", () => {
    assert.equal(faviconFormat(bytes('<!doctype html><html><svg></svg></html>')), null)
    assert.equal(faviconFormat(bytes('{"error":"401"}')), null)
    assert.equal(faviconFormat(new Uint8Array()), null)
  })
})

test('pngSize lit les dimensions sans décoder', () => {
  const header = bytes(`${PNG_START}\0\0\0\rIHDR\0\0\x01\0\0\0\0\x40`)
  assert.deepEqual(pngSize(header), { width: 256, height: 64 })
  assert.equal(pngSize(header.subarray(0, 20)), null)
})

describe('pickIcoImage', () => {
  const png = bytes(`${PNG_START}contenu`)

  test('la plus petite image de 32 px ou plus', () => {
    const file = ico([
      { size: 16, depth: 32, data: bytes('seize') },
      { size: 256, depth: 32, data: bytes('grande') },
      { size: 32, depth: 32, data: png }
    ])
    assert.deepEqual(pickIcoImage(file), png)
  })

  test('sinon la plus grande, avec le plus de couleurs, seule dans un .ico', () => {
    const file = ico([
      { size: 16, depth: 4, data: bytes('16 couleurs') },
      { size: 16, depth: 32, data: bytes('millions') }
    ])
    assert.deepEqual(pickIcoImage(file), ico([{ size: 16, depth: 32, data: bytes('millions') }]))
  })

  test('fichier tronqué ou menteur : rien', () => {
    const file = ico([{ size: 32, depth: 32, data: png }])
    assert.equal(pickIcoImage(file.subarray(0, file.length - 1)), null)
    assert.equal(pickIcoImage(bytes('\0\0\x01\0\xff\xff')), null)
  })
})

describe('cleanSvg', () => {
  test('garde un dessin, ses styles, ses dégradés et son texte', () => {
    const svg =
      `<svg ${NAMESPACE} viewBox="0 0 8 8"><style>@media (prefers-color-scheme: dark) { path { fill: #fff } }</style>` +
      `<path d='M0 0h8' fill="url(#a)"/><use href="#b"/><text y=".9em">🔥</text></svg>`
    assert.equal(cleanSvg(svg), svg)
  })

  test('retire la déclaration, le DOCTYPE et les commentaires', () => {
    const svg = `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "a" "b"><!-- <svg> --><svg ${NAMESPACE}/>`
    assert.equal(cleanSvg(svg), `<svg ${NAMESPACE}/>`)
  })

  test('retire scripts, contenu HTML et gestionnaires', () => {
    const svg =
      `<svg ${NAMESPACE} onload="alert(1)"><script><![CDATA[alert("<b>")]]></script><SCRIPT href="x"/>` +
      `<x:script>a</x:script><foreignObject><div><p>a</p></div></foreignObject><g ONCLICK='b'/></svg>`
    assert.equal(cleanSvg(svg), `<svg ${NAMESPACE}><g/></svg>`)
  })

  test('retire les ressources externes', () => {
    const svg =
      `<svg ${NAMESPACE}><style>@import "https://e.fr/a.css"; a { fill: url(https://e.fr/b) }</style>` +
      `<image xlink:href="https://e.fr/c.png"/><a href="javascript:d"/><g fill="url('//e.fr/e')"/></svg>`
    const cleaned = cleanSvg(svg) ?? ''
    assert.doesNotMatch(cleaned, /e\.fr|javascript/)
    assert.match(cleaned, /<image\/><a\/><g fill="none"\/>/)
  })

  test("refuse les entités, un fichier incomplet, et ce qui n'est pas un SVG", () => {
    assert.equal(cleanSvg(`<!DOCTYPE svg [<!ENTITY a "b">]><svg ${NAMESPACE}/>`), null)
    assert.equal(cleanSvg(`<svg ${NAMESPACE}><script>`), null)
    assert.equal(cleanSvg(`<svg ${NAMESPACE}`), null)
    assert.equal(cleanSvg(`<svg ${NAMESPACE}><g></svg>`), null)
    assert.equal(cleanSvg('<svg><path/></svg>'), null)
    assert.equal(cleanSvg(`<div><svg ${NAMESPACE}/></div>`), null)
  })

  test('reste rapide sur un fichier piégé', () => {
    const size = 256 * 1024
    const start = performance.now()
    for (const part of ['<!--', '<g ', 'a', ' a', 'url(', '@import', '<g a="', ' ']) {
      cleanSvg(`<svg ${NAMESPACE} ${part.repeat(size / part.length)}`)
      cleanSvg(`<svg ${NAMESPACE}>${part.repeat(size / part.length)}`)
      cleanSvg(`<svg ${NAMESPACE} ${part.repeat(size / part.length)}">`)
    }
    assert.ok(performance.now() - start < 2000)
  })
})
