// Plume Mail : le « vrai mail », avec sa mise en forme, ses images et ses
// liens. Un message est du contenu étranger : il s'affiche dans une iframe
// sandbox (mail.html) qui reçoit le document préparé ici en srcdoc.
//
// Trois barrières, chacune suffisante pour les scripts :
// - l'iframe est sandbox sans allow-scripts ni allow-same-origin : aucun
//   script ne s'y exécute, et son contenu n'a accès ni à la page ni à son
//   API (window.plumeMail) ;
// - le document porte sa propre politique de sécurité (CSP) : rien d'autre
//   que des images, des styles et des polices ;
// - les balises dangereuses ou inutiles (<script>, <form>, <meta
//   http-equiv>, <base>, <iframe>, <object>…) et les attributs on… sont
//   retirés avant l'affichage (cleanMailDocument, src/renderer/mail-html.ts,
//   testé).
//
// Pixels espions (PLU-66) : les images distantes invisibles sont retirées
// quel que soit le réglage des images (removeTrackingPixels), et le main
// bloque celles des domaines de pistage connus.
//
// Les liens s'ouvrent dans un nouvel onglet de Plume : chacun reçoit
// target="_blank" (une balise <base target> serait refusée par la politique
// de la page, base-uri 'none', dont l'iframe hérite), et la fenêtre
// surgissante est captée par le main, qui demande à la page de l'ouvrir :
// la page avertit d'abord si le lien affiche l'adresse d'un autre site
// (misleadingLinks). Toute autre navigation de l'iframe est refusée par le
// main (src/main/mail/session.ts).
//
// L'historique cité d'une réponse est replié derrière « ··· », comme dans
// Gmail : une balise <details>, qui se déplie au clic sans script.

import type { MailMessage } from '../shared/mail'
import { textToHtml } from '../shared/mail-text'
import { parseMailHtml } from './mail-content'
import {
  cleanMailDocument,
  foldQuotes,
  isRemote,
  misleadingLinks,
  QUOTE_CLASS,
  removeTrackingPixels
} from './mail-html'

// Politique de sécurité du message : images, styles et polices, rien d'autre.
// Sans les images distantes (réglage « demander »), seules les images
// intégrées (data:) se chargent, et aucun style ni police distants.
const CSP_REMOTE =
  "default-src 'none'; img-src data: https:; style-src 'unsafe-inline' https:; font-src data: https:"
const CSP_LOCAL = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"

// Style de départ du message, posé avant le sien : texte noir sur fond blanc
// (une carte claire, même en thème sombre, pour respecter ses couleurs), dans
// la police du système. Le document de l'iframe ne voit pas les design
// tokens de Plume : ces valeurs sont celles de la carte claire de tokens.css.
const BASE_STYLE =
  'html{background:#fff;color:#1c1c21;color-scheme:light}' +
  'body{margin:0;padding:16px 20px;font-family:"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif;' +
  'font-size:14px;line-height:1.5;overflow-wrap:break-word}' +
  'a{color:#2563eb}' +
  'blockquote{margin:0 0 0 8px;padding-left:12px;border-left:2px solid #d4d4d8}' +
  // Historique replié : une petite pastille « ··· » qui le déplie.
  `.${QUOTE_CLASS}{margin:12px 0 0}` +
  `.${QUOTE_CLASS}>summary{display:inline-block;padding:0 8px;border-radius:999px;` +
  'background:#e9e9ee;color:#55555f;font:700 12px/16px system-ui,sans-serif;letter-spacing:1px;' +
  'list-style:none;cursor:pointer;user-select:none}' +
  `.${QUOTE_CLASS}>summary::-webkit-details-marker{display:none}` +
  `.${QUOTE_CLASS}>summary:hover{background:#dedee5;color:#1c1c21}` +
  `.${QUOTE_CLASS}>summary:focus-visible{outline:2px solid #2563eb;outline-offset:2px}` +
  `.${QUOTE_CLASS}[open]>summary{margin-bottom:8px}`

// Images intégrées du message, par Content-ID (en minuscules), en adresses data:.
export type InlineImages = ReadonlyMap<string, string>

export interface FrameDocument {
  html: string
  // Vrai : le message a des images distantes qui n'ont pas été affichées.
  hasHiddenImages: boolean
  // Liens trompeurs du message, par adresse (misleadingLinks).
  links: Map<string, { shown: string; target: string }>
}

function element(doc: Document, tag: string, attributes: Record<string, string>): HTMLElement {
  const created = doc.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value)
  return created
}

// Document du vrai mail, prêt pour l'attribut srcdoc de l'iframe.
// showRemote : afficher les images distantes ; images : les images intégrées.
export function frameDocument(
  message: MailMessage,
  images: InlineImages,
  showRemote: boolean
): FrameDocument {
  const isText = message.html.trim() === ''
  const doc = parseMailHtml(isText ? textToHtml(message.text) : message.html)
  cleanMailDocument(doc)
  removeTrackingPixels(doc)
  if (!isText) foldQuotes(doc)

  let hasHiddenImages = false
  for (const node of doc.querySelectorAll('*')) {
    // Images distantes, réglage « demander » : retirées (la CSP les
    // bloquerait de toute façon), et « Images masquées » s'affiche.
    if (!showRemote) {
      for (const name of ['src', 'srcset', 'background']) {
        const value = node.getAttribute(name)
        if (value !== null && (isRemote(value) || (name === 'srcset' && value.includes('//')))) {
          node.removeAttribute(name)
          hasHiddenImages = true
        }
      }
      if (/url\(\s*['"]?\s*(https?:)?\/\//i.test(node.getAttribute('style') ?? '')) {
        hasHiddenImages = true
      }
    }
  }
  if (!showRemote) {
    const sheets = [...doc.querySelectorAll('style')].map(({ textContent }) => textContent)
    const hasRemoteStyle =
      doc.querySelector('link[rel~="stylesheet"]') !== null ||
      sheets.some((sheet) => /url\(\s*['"]?\s*(https?:)?\/\//i.test(sheet))
    if (hasRemoteStyle) hasHiddenImages = true
  }

  // Images intégrées : cid:<Content-ID> devient l'image lue par le main.
  for (const image of doc.querySelectorAll('img[src]')) {
    const src = image.getAttribute('src') ?? ''
    if (!/^cid:/i.test(src.trim())) continue
    const data = images.get(src.trim().slice(4).toLowerCase())
    if (data) image.setAttribute('src', data)
    else image.removeAttribute('src')
  }

  const { head } = doc
  head.prepend(
    element(doc, 'meta', {
      'http-equiv': 'Content-Security-Policy',
      content: showRemote ? CSP_REMOTE : CSP_LOCAL
    }),
    element(doc, 'meta', { name: 'referrer', content: 'no-referrer' }),
    Object.assign(doc.createElement('style'), { textContent: BASE_STYLE })
  )
  return {
    html: `<!doctype html>${doc.documentElement.outerHTML}`,
    hasHiddenImages,
    links: misleadingLinks(doc)
  }
}
