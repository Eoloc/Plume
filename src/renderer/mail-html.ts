// Plume Mail : nettoyage du HTML d'un message et repérage de son historique
// cité, sur un document déjà analysé par un vrai analyseur HTML (DOMParser
// dans la page, linkedom dans les tests : src/renderer/mail-html.test.ts).
//
// Ces fonctions ne touchent qu'au document reçu, jamais à la page : elles
// tournent aussi sous Node, pour les tests (npm test).

import { misleadingLink } from '../shared/mail-safety.ts'
import { isTrackingPixel, safeHref } from '../shared/mail-text.ts'

// Balises retirées avec leur contenu : tout ce qui exécute du code, charge
// une autre page, envoie un formulaire ou change l'adresse du document.
const REMOVED = [
  'script',
  'base',
  'meta[http-equiv]',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'portal',
  'link:not([rel~="stylesheet"])',
  'input',
  'button',
  'select',
  'textarea'
].join(', ')
// Balises retirées, leur contenu gardé (un formulaire autour d'une lettre
// d'information, par exemple).
const UNWRAPPED = 'form'
// Attributs qui contiennent une adresse.
const URL_ATTRIBUTES = ['href', 'src', 'action', 'formaction', 'xlink:href', 'background', 'poster']

// Adresse distante : http(s), ou sans protocole (//exemple.fr/image.png).
export const isRemote = (value: string): boolean => /^\s*(https?:)?\/\//i.test(value)

// Vrai pour une adresse qu'un message peut garder dans cet attribut : une
// ancre (#), une image intégrée (cid:), une image en data:image/… (src
// seulement), une adresse du web ou mailto:. Le reste (javascript:,
// vbscript:, data:text/html, file:…) est refusé.
export function isAllowedUrl(attribute: string, value: string): boolean {
  const trimmed = value.trim()
  return (
    trimmed.startsWith('#') ||
    trimmed.toLowerCase().startsWith('cid:') ||
    (attribute === 'src' && /^data:image\//i.test(trimmed)) ||
    isRemote(trimmed) ||
    safeHref(trimmed) !== null
  )
}

// Retire les attributs qui exécutent du code (on…) ou mènent ailleurs que
// sur le web.
function cleanAttributes(node: Element): void {
  for (const { name, value } of [...node.attributes]) {
    const lower = name.toLowerCase()
    if (lower.startsWith('on')) node.removeAttribute(name)
    else if (URL_ATTRIBUTES.includes(lower) && !isAllowedUrl(lower, value)) {
      node.removeAttribute(name)
    }
  }
}

// Nettoie le HTML d'un message avant son affichage dans l'iframe du vrai
// mail : balises et attributs dangereux retirés, liens ouverts dans un nouvel
// onglet sans dire d'où ils viennent. L'iframe (sans scripts) et sa politique
// de sécurité restent les vraies barrières : ce nettoyage en est une de plus.
export function cleanMailDocument(doc: Document): void {
  for (const node of doc.querySelectorAll(REMOVED)) node.remove()
  for (const node of doc.querySelectorAll(UNWRAPPED)) node.replaceWith(...node.childNodes)
  for (const node of doc.querySelectorAll('*')) cleanAttributes(node)
  for (const link of doc.querySelectorAll('a, area')) {
    link.setAttribute('target', '_blank')
    link.setAttribute('rel', 'noopener noreferrer')
  }
}

// Retire les pixels espions (PLU-66) : les images distantes invisibles (1 × 1,
// très petites ou masquées par leur style, isTrackingPixel) qui ne servent
// qu'à dire à l'expéditeur quand et où le message a été ouvert. Ils partent
// quel que soit le réglage des images ; les images de domaines de pistage
// connus sont, elles, bloquées par le main (src/main/mail/session.ts).
// Renvoie le nombre de pixels retirés.
export function removeTrackingPixels(doc: Document): number {
  let removed = 0
  for (const image of doc.querySelectorAll('img')) {
    const src = image.getAttribute('src') ?? ''
    const srcset = image.getAttribute('srcset') ?? ''
    if (!isRemote(src) && !srcset.includes('//')) continue
    const isPixel = isTrackingPixel(
      image.getAttribute('width') ?? '',
      image.getAttribute('height') ?? '',
      image.getAttribute('style') ?? ''
    )
    if (!isPixel) continue
    image.remove()
    removed++
  }
  return removed
}

// Liens trompeurs du document (PLU-66) : pour chaque adresse dont un lien
// affiche l'adresse d'un autre site (texte « https://www.banque.fr », lien
// vers autre-site.fr), le texte affiché et le site où il mène vraiment.
// L'iframe du vrai mail n'a pas de script : c'est la page qui retrouve ainsi,
// quand le main lui signale l'ouverture d'un lien, ce que ce lien affichait.
export function misleadingLinks(doc: Document): Map<string, { shown: string; target: string }> {
  const found = new Map<string, { shown: string; target: string }>()
  for (const link of doc.querySelectorAll('a[href], area[href]')) {
    const href = safeHref(link.getAttribute('href') ?? '')
    const shown = link.textContent.trim()
    const target = href === null ? null : misleadingLink(shown, href)
    if (href !== null && target !== null) found.set(href, { shown, target })
  }
  return found
}

// Début de l'historique cité, tel que la messagerie le marque dans le HTML :
// l'élément et tout ce qui le suit sont la réponse précédente.
export const QUOTE_STARTS = [
  '#appendonsend',
  '#divRplyFwdMsg',
  '#mail-editor-reference-message-container',
  'div.gmail_quote',
  '.gmail_quote_container',
  '.moz-cite-prefix',
  '.yahoo_quoted'
]
// Citation d'Apple Mail et de Thunderbird : l'élément seul.
export const CITE_QUOTE = 'blockquote[type="cite"]'
// Message transféré : son contenu est le message lui-même, il reste.
export const FORWARDED = /^\s*-+\s*(forwarded message|message transféré)/i

// Nœuds de l'historique qui commence à start, dans l'ordre du document : le
// trait qu'Outlook met avant l'en-tête du message cité, start, puis tout ce
// qui le suit jusqu'à la fin du corps.
export function quotedNodes(start: Element, body: HTMLElement): ChildNode[] {
  const nodes: ChildNode[] = []
  const previous = start.previousElementSibling
  if (previous?.tagName === 'HR') nodes.push(previous)
  nodes.push(start)
  let current: Element = start
  while (current !== body && current.parentElement) {
    for (let next = current.nextSibling; next; next = next.nextSibling) nodes.push(next)
    current = current.parentElement
  }
  return nodes
}

// Classe du repli de l'historique, mise en forme par l'iframe du vrai mail
// (src/renderer/mail-frame.ts).
export const QUOTE_CLASS = 'plume-quote'

// Replie un historique cité derrière « ··· ». C'est une balise <details> :
// elle se déplie au clic sans aucun script (l'iframe n'en exécute pas).
function fold(doc: Document, nodes: readonly ChildNode[]): void {
  const [first] = nodes
  if (!first) return
  const details = doc.createElement('details')
  details.className = QUOTE_CLASS
  const summary = doc.createElement('summary')
  summary.textContent = '···'
  summary.title = "Afficher l'historique"
  summary.setAttribute('aria-label', "Afficher l'historique")
  details.append(summary)
  first.before(details)
  details.append(...nodes)
}

// Vrai si un historique a quelque chose à montrer (texte ou image).
const hasContent = (nodes: readonly ChildNode[]): boolean =>
  nodes.some(
    (node) =>
      (node.textContent ?? '').trim() !== '' ||
      (node.nodeType === 1 && (node as Element).querySelector('img') !== null) ||
      node.nodeName === 'IMG'
  )

// Replie l'historique cité d'une réponse, comme Gmail : la réponse précédente
// (marquée par Gmail, Outlook, Thunderbird, Yahoo…) et les citations d'Apple
// Mail. Vrai si quelque chose a été replié.
export function foldQuotes(doc: Document): boolean {
  const { body } = doc
  let isFolded = false
  const start = [...body.querySelectorAll(QUOTE_STARTS.join(', '))].find(
    (candidate) => !FORWARDED.test(candidate.textContent)
  )
  if (start) {
    const nodes = quotedNodes(start, body)
    if (hasContent(nodes)) {
      fold(doc, nodes)
      isFolded = true
    }
  }
  for (const quote of body.querySelectorAll(CITE_QUOTE)) {
    // Déjà replié, ou dans une autre citation qui le sera.
    if (quote.closest(`.${QUOTE_CLASS}`) || quote.parentElement?.closest(CITE_QUOTE)) continue
    if (!hasContent([quote])) continue
    fold(doc, [quote])
    isFolded = true
  }
  return isFolded
}
