// Plume Mail : la signature d'un compte (PLU-78), en fonctions pures (sans
// Electron ni DOM), testées par npm test (src/main/mail/mail-signature.test.ts).
//
// Elle s'écrit dans Paramètres > Mail avec la même mise en forme simple que
// le compositeur (gras, italique, souligné, lien, liste), ou se reprend de
// Gmail. Le main ne garde et n'envoie qu'un HTML nettoyé ici : seuls ces
// éléments restent, sans aucun attribut (sauf l'adresse d'un lien http,
// https ou mailto) ; tout le reste (styles, images, scripts, tableaux) part,
// son texte gardé. La version texte de l'envoi en est tirée.
//
// Ce fichier n'importe que des fonctions sans dépendance : Node le charge
// tel quel pour les tests.

import { decodeEntities } from './mail-list.ts'
import { escapeHtml, safeHref } from './mail-text.ts'

// Taille maximale d'une signature (son HTML nettoyé) : quelques Ko.
export const MAX_MAIL_SIGNATURE_LENGTH = 8 * 1024

// Signature d'un compte : son HTML nettoyé (vide : pas de signature) et si
// elle s'ajoute aussi aux réponses et aux transferts.
export interface MailSignature {
  html: string
  withReplies: boolean
}

export const EMPTY_MAIL_SIGNATURE: MailSignature = { html: '', withReplies: true }

// Éléments gardés, sous leur nom simple (strong devient b, p devient div…).
const KEPT_TAGS: Readonly<Record<string, string>> = {
  b: 'b',
  strong: 'b',
  i: 'i',
  em: 'i',
  u: 'u',
  a: 'a',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  div: 'div',
  p: 'div',
  tr: 'div',
  h1: 'div',
  h2: 'div',
  h3: 'div',
  h4: 'div',
  h5: 'div',
  h6: 'div',
  blockquote: 'div',
  pre: 'div'
}
// Éléments retirés avec tout leur contenu.
const DROPPED_TAGS = new Set(['script', 'style', 'head', 'title', 'template', 'noscript'])
// Une cellule de tableau : une espace après, pour ne pas coller les mots.
const CELL_TAGS = new Set(['td', 'th'])

// Balises, commentaires et texte d'un HTML, dans l'ordre.
const TOKEN =
  /<!--[\s\S]*?-->|<[!?][^>]*>|<(\/?)([a-z][a-z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>|<|[^<]+/gi

// Commentaire, <!DOCTYPE …> ou <?xml …?> : rien à garder.
const isSkipped = (token: string): boolean => token.startsWith('<!') || token.startsWith('<?')

// Adresse d'un lien (attribut href, entre guillemets ou non) ; null s'il n'y
// en a pas, ou qu'elle n'est ni http, ni https, ni mailto.
function hrefOf(attributes: string): string | null {
  const match = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attributes)
  const raw = match?.[1] ?? match?.[2] ?? match?.[3]
  return raw === undefined ? null : safeHref(decodeEntities(raw))
}

// HTML nettoyé d'une signature : les éléments simples, bien fermés, le texte
// échappé. Les espaces et retours à la ligne du code HTML n'en font qu'une.
export function sanitizeSignatureHtml(html: string): string {
  const open: string[] = []
  let output = ''
  // Dans un élément retiré avec son contenu : son nom.
  let dropping: string | null = null
  for (const match of html.matchAll(TOKEN)) {
    const [token, closing = '', rawName = '', attributes = ''] = match
    const name = rawName.toLowerCase()
    if (dropping !== null) {
      if (closing === '/' && name === dropping) dropping = null
      continue
    }
    if (isSkipped(token)) continue
    if (name === '') {
      // Texte (ou « < » seul) : décodé, puis échappé.
      output += escapeHtml(decodeEntities(token).replace(/[ \t\r\n\f]+/g, ' '))
      continue
    }
    if (closing === '' && DROPPED_TAGS.has(name) && !attributes.trimEnd().endsWith('/')) {
      dropping = name
      continue
    }
    if (name === 'br') {
      if (closing === '') output += '<br>'
      continue
    }
    if (CELL_TAGS.has(name)) {
      if (closing === '/') output += ' '
      continue
    }
    const tag = KEPT_TAGS[name]
    if (tag === undefined) continue
    if (closing === '/') {
      // Ferme l'élément et ceux restés ouverts dedans ; une fermeture sans
      // ouverture est ignorée.
      const index = open.lastIndexOf(tag)
      if (index === -1) continue
      for (const inner of open.splice(index).reverse()) output += `</${inner}>`
      continue
    }
    if (tag === 'a') {
      const href = hrefOf(attributes)
      // Un lien sans adresse acceptée : son texte seulement.
      if (href === null) continue
      output += `<a href="${escapeHtml(href)}">`
    } else {
      output += `<${tag}>`
    }
    open.push(tag)
  }
  for (const tag of open.reverse()) output += `</${tag}>`
  return output.trim()
}

// Version texte d'une signature nettoyée : retours à la ligne aux <br> et
// aux blocs, puces « - » et numéros des listes, adresse d'un lien après son
// texte s'il est différent.
export function signatureText(html: string): string {
  let text = ''
  const lists: { ordered: boolean; count: number }[] = []
  const links: { href: string; start: number }[] = []
  const newLine = (): void => {
    if (text !== '' && !text.endsWith('\n')) text += '\n'
  }
  for (const match of html.matchAll(TOKEN)) {
    const [token, closing = '', rawName = '', attributes = ''] = match
    const name = rawName.toLowerCase()
    if (name === '') {
      if (!isSkipped(token)) text += decodeEntities(token).replace(/\xa0/g, ' ')
      continue
    }
    const isClosing = closing === '/'
    if (name === 'br') {
      if (!isClosing) text += '\n'
    } else if (name === 'div') {
      newLine()
    } else if (name === 'ul' || name === 'ol') {
      newLine()
      if (isClosing) lists.pop()
      else lists.push({ ordered: name === 'ol', count: 0 })
    } else if (name === 'li') {
      newLine()
      const list = lists.at(-1)
      if (!isClosing) {
        if (list) list.count++
        text += list?.ordered ? `${String(list.count)}. ` : '- '
      }
    } else if (name === 'a') {
      if (!isClosing) {
        const href = hrefOf(attributes)
        if (href !== null) links.push({ href, start: text.length })
        continue
      }
      const link = links.pop()
      if (!link) continue
      const label = text.slice(link.start).trim()
      const shown = link.href.replace(/^mailto:/, '')
      if (label !== shown && label !== link.href) text += ` (${shown})`
    }
  }
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Vrai si la signature n'a aucun texte.
export function isSignatureEmpty(html: string): boolean {
  return signatureText(html) === ''
}

// Retire les <div> qui enveloppent toute la signature (HTML nettoyé) :
// l'éditeur en ajoute un à chaque enregistrement, ils s'empileraient.
function unwrapDivs(html: string): string {
  let current = html
  while (current.startsWith('<div>') && current.endsWith('</div>')) {
    // L'enveloppe ne se ferme qu'à la toute fin ?
    let depth = 0
    let closesAtEnd = true
    for (const match of current.matchAll(/<(\/?)div>/g)) {
      depth += match[1] === '/' ? -1 : 1
      if (depth === 0 && match.index + match[0].length < current.length) {
        closesAtEnd = false
        break
      }
    }
    if (!closesAtEnd) break
    current = current.slice('<div>'.length, -'</div>'.length)
  }
  return current
}

// Tirets du début (« -- », « — ») : le séparateur est ajouté à l'envoi
// (mime.ts), une signature qui l'a déjà (reprise de Gmail, tapée à la main)
// ne le doublerait pas.
const LEADING_DASHES = '\\s*(?:-{2,}|—|–)\\s*'

function withoutLeadingDashes(html: string): string {
  return html
    .replace(new RegExp(`^${LEADING_DASHES}<br>`), '')
    .replace(new RegExp(`^<div>${LEADING_DASHES}</div>`), '')
    .replace(new RegExp(`^<div>${LEADING_DASHES}<br>`), '<div>')
    .trim()
}

// HTML de la signature tel qu'on l'enregistre et l'envoie : nettoyé, sans
// enveloppe inutile ni séparateur au début.
export function signatureBody(html: string): string {
  return unwrapDivs(withoutLeadingDashes(unwrapDivs(sanitizeSignatureHtml(html))))
}

// Signature prête à garder : HTML nettoyé, vide s'il n'a aucun texte ; null
// si elle est trop longue.
export function cleanSignatureHtml(html: string): string | null {
  const clean = signatureBody(html)
  if (clean.length > MAX_MAIL_SIGNATURE_LENGTH) return null
  return isSignatureEmpty(clean) ? '' : clean
}

// Signature lue dans le fichier des comptes (elle vient du disque) : celle
// par défaut si elle manque ou est invalide.
export function parseSignature(value: unknown): MailSignature {
  if (typeof value !== 'object' || value === null) return EMPTY_MAIL_SIGNATURE
  const { html, withReplies } = value as Record<string, unknown>
  const clean = typeof html === 'string' ? cleanSignatureHtml(html) : ''
  return { html: clean ?? '', withReplies: withReplies !== false }
}

// Signature venue d'une interface (paramètres, nouveau message) : un texte
// pas trop long. Le main la nettoie de toute façon.
export function isSignatureInput(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 4 * MAX_MAIL_SIGNATURE_LENGTH
}
