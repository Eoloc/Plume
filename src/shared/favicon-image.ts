// Lecture des images d'icônes de site (PLU-109), avant de les confier à
// l'interface : reconnaître leur format d'après leur contenu, choisir une
// image dans un .ico, nettoyer un SVG. Rien ici ne dépend d'Electron.
//
// Ces fichiers viennent de n'importe quel site et sont lus par le main : tout
// se fait en un seul passage, sans expression régulière qui pourrait revenir
// en arrière sans fin sur un fichier piégé.

export type FaviconFormat =
  | 'image/png'
  | 'image/jpeg'
  | 'image/gif'
  | 'image/webp'
  | 'image/avif'
  | 'image/bmp'
  | 'image/x-icon'
  | 'image/svg+xml'

// Taille d'image recherchée dans un .ico, en pixels.
const ICO_TARGET_SIZE = 32
const ICO_HEADER_SIZE = 6
const ICO_ENTRY_SIZE = 16
// Un SVG commence par sa balise, après au plus une déclaration, des
// commentaires (ceux des éditeurs peuvent être longs) et un DOCTYPE.
const SVG_SEARCH_LENGTH = 4096

function text(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end))
}

// Format d'une image d'après ses premiers octets. Le type annoncé par le
// serveur est ignoré : une page de connexion renvoyée à la place d'une icône
// (HTML) est ainsi écartée, et un .ico servi en « text/plain » accepté.
export function faviconFormat(bytes: Uint8Array): FaviconFormat | null {
  if (text(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (text(bytes, 0, 3) === '\xff\xd8\xff') return 'image/jpeg'
  if (/^GIF8[79]a$/.test(text(bytes, 0, 6))) return 'image/gif'
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP') return 'image/webp'
  if (/^ftypavi[fs]$/.test(text(bytes, 4, 12))) return 'image/avif'
  if (text(bytes, 0, 4) === '\0\0\x01\0') return 'image/x-icon'
  if (text(bytes, 0, 2) === 'BM') return 'image/bmp'
  const start = text(bytes, 0, SVG_SEARCH_LENGTH)
  const isMarkup = /^(?:\xef\xbb\xbf)?\s*</.test(start)
  return isMarkup && /<(?:[\w-]+:)?svg[\s>]/.test(start) && !/<html[\s>]/i.test(start)
    ? 'image/svg+xml'
    : null
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

// Dimensions d'un PNG, lues dans son en-tête sans le décoder ; null si l'en-tête est tronqué.
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null
  const view = viewOf(bytes)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

// Un .ico contient la même icône en plusieurs tailles. On n'en garde qu'une,
// la plus petite qui fait au moins 32 px (sinon la plus grande), avec le plus
// de couleurs : c'est un PNG, renvoyé tel quel, ou une image BMP, renvoyée
// dans un .ico à elle seule. null si le fichier ne contient aucune image valide.
export function pickIcoImage(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < ICO_HEADER_SIZE) return null
  const view = viewOf(bytes)
  const count = view.getUint16(4, true)
  let best: { size: number; depth: number; entry: number; image: Uint8Array } | null = null
  for (let index = 0; index < count; index++) {
    const entry = ICO_HEADER_SIZE + index * ICO_ENTRY_SIZE
    if (entry + ICO_ENTRY_SIZE > bytes.length) break
    // Une largeur de 256 s'écrit 0.
    const size = view.getUint8(entry) || 256
    const depth = view.getUint16(entry + 6, true)
    const length = view.getUint32(entry + 8, true)
    const offset = view.getUint32(entry + 12, true)
    if (length === 0 || offset < ICO_HEADER_SIZE || offset + length > bytes.length) continue
    const isBetter =
      !best ||
      (size === best.size
        ? depth > best.depth
        : best.size < ICO_TARGET_SIZE
          ? size > best.size
          : size >= ICO_TARGET_SIZE && size < best.size)
    if (isBetter) best = { size, depth, entry, image: bytes.subarray(offset, offset + length) }
  }
  if (!best) return null
  if (faviconFormat(best.image) === 'image/png') return best.image

  const start = ICO_HEADER_SIZE + ICO_ENTRY_SIZE
  const single = new Uint8Array(start + best.image.length)
  single.set(bytes.subarray(0, ICO_HEADER_SIZE))
  single.set(bytes.subarray(best.entry, best.entry + ICO_ENTRY_SIZE), ICO_HEADER_SIZE)
  single.set(best.image, start)
  const singleView = viewOf(single)
  singleView.setUint16(4, 1, true)
  singleView.setUint32(ICO_HEADER_SIZE + 12, start, true)
  return single
}

// Éléments retirés d'un SVG avec leur contenu : scripts et contenu HTML.
const FORBIDDEN_ELEMENTS = new Set([
  'script',
  'handler',
  'listener',
  'foreignobject',
  'iframe',
  'embed',
  'object',
  'audio',
  'video'
])
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

// Styles d'un SVG : une ressource externe n'est jamais demandée, seules
// restent les références internes (« url(#degrade) ») et les images intégrées.
function cleanCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(([^()]*)\)/gi, (match, target: string) =>
      /^\s*["']?(?:#|data:image\/)/i.test(target) ? match : 'none'
    )
}

function cleanAttribute(name: string, value: string): string | null {
  const local = name.toLowerCase().replace(/^.*:/, '')
  if (local.startsWith('on')) return null
  if (local === 'href' || local === 'src') {
    return /^\s*(?:#|data:image\/(?:png|jpeg|gif|webp)[;,])/i.test(value) ? value : null
  }
  return cleanCss(value)
}

// Position du « > » qui ferme la balise ouverte à start : ceux entre
// guillemets font partie d'un attribut. -1 si la balise n'est pas fermée.
function tagEnd(svg: string, start: number): number {
  let quote = ''
  for (let index = start; index < svg.length; index++) {
    const char = svg.charAt(index)
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '>') return index
  }
  return -1
}

// SVG d'une icône, sans script, gestionnaire d'événement, contenu HTML ni
// ressource externe. null si ce n'est pas un SVG lisible, ou s'il déclare des entités
// (elles peuvent cacher du contenu). L'interface l'affiche de toute façon dans
// une <img>, où Chromium n'exécute aucun script et ne charge rien : ce
// nettoyage est une seconde barrière.
export function cleanSvg(svg: string): string | null {
  let result = ''
  let position = 0
  // Nombre d'éléments ouverts, au total et dans l'élément interdit en cours
  // (0 en dehors).
  let depth = 0
  let forbiddenDepth = 0
  // La première balise doit être <svg>, avec son espace de noms : Chromium
  // n'affiche pas un SVG sans lui dans une <img>.
  let hasRoot = false

  while (position < svg.length) {
    const open = svg.indexOf('<', position)
    const textEnd = open === -1 ? svg.length : open
    if (forbiddenDepth === 0) result += cleanCss(svg.slice(position, textEnd))
    if (open === -1) break

    // Commentaires et instructions (<?xml …?>, <?xml-stylesheet …?>) : retirés.
    const skipped = svg.startsWith('<!--', open) ? '-->' : svg.startsWith('<?', open) ? '?>' : null
    if (skipped) {
      const end = svg.indexOf(skipped, open)
      if (end === -1) return null
      position = end + skipped.length
      continue
    }
    if (svg.startsWith('<![CDATA[', open)) {
      const end = svg.indexOf(']]>', open)
      if (end === -1) return null
      if (forbiddenDepth === 0) result += `<![CDATA[${cleanCss(svg.slice(open + 9, end))}]]>`
      position = end + 3
      continue
    }
    const end = tagEnd(svg, open)
    if (end === -1) return null
    const tag = svg.slice(open + 1, end)
    position = end + 1
    if (tag.startsWith('!')) {
      if (tag.includes('[')) return null
      continue
    }

    const isClosing = tag.startsWith('/')
    const name = /^\/?([\w:.-]+)/.exec(tag)?.[1]
    if (!name) return null
    const isEmpty = tag.endsWith('/')
    const local = name.toLowerCase().replace(/^.*:/, '')
    if (!hasRoot && local !== 'svg') return null
    if (isClosing) depth -= 1
    else if (!isEmpty) depth += 1
    if (forbiddenDepth > 0) {
      if (isClosing) forbiddenDepth -= 1
      else if (!isEmpty) forbiddenDepth += 1
      continue
    }
    if (FORBIDDEN_ELEMENTS.has(local)) {
      if (isClosing) return null
      if (!isEmpty) forbiddenDepth = 1
      continue
    }
    if (isClosing) {
      result += `</${name}>`
      continue
    }
    let attributes = ''
    for (const [, attribute = '', double, single] of tag
      .slice(name.length)
      .matchAll(/\s([^\s=/"'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const value = double ?? single ?? ''
      if (local === 'svg' && /^xmlns(?::|$)/.test(attribute) && value === SVG_NAMESPACE) {
        hasRoot = true
      }
      const kept = cleanAttribute(attribute, value)
      if (kept === null) continue
      const quote = double === undefined ? "'" : '"'
      attributes += ` ${attribute}=${quote}${kept}${quote}`
    }
    result += `<${name}${attributes}${isEmpty ? '/' : ''}>`
  }
  return hasRoot && depth === 0 ? result.trim() : null
}
