// Plume Mail : le texte écrit dans une zone de réponse ou un nouveau message
// (un élément contenteditable), mis en forme simple : gras, italique, liens,
// listes. On en tire deux versions pour l'envoi, le texte brut et un HTML
// propre, en ne gardant que ces éléments : tout le reste (styles, attributs,
// balises collées d'ailleurs) est retiré. Fonctions testées par npm test
// (src/renderer/mail-editor.test.ts), sans le DOM de la page.

import { escapeHtml, safeHref } from '../shared/mail-text.ts'

export interface EditorContent {
  text: string
  html: string
  // Vrai si rien n'a été écrit (espaces et retours à la ligne mis à part).
  isEmpty: boolean
}

const ELEMENT_NODE = 1
const TEXT_NODE = 3
const BLOCKS = new Set(['DIV', 'P', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE'])
const INLINE_TAGS: Readonly<Record<string, string>> = {
  B: 'b',
  STRONG: 'b',
  I: 'i',
  EM: 'i',
  U: 'u'
}

// Texte et HTML produits au fil du parcours.
interface Output {
  text: string
  html: string
}

// Passe à la ligne dans le texte brut, sauf s'il y est déjà (ou au début).
function newLine(output: Output): void {
  if (output.text !== '' && !output.text.endsWith('\n')) output.text += '\n'
}

function walk(node: Node, output: Output, listPrefix: string | null): void {
  if (node.nodeType === TEXT_NODE) {
    const value = (node.nodeValue ?? '').replace(/\u00a0/g, ' ')
    output.text += value
    // Maj+Entrée dans un champ en white-space: pre-wrap : Chromium insère un
    // vrai saut de ligne dans le texte, pas un <br>.
    output.html += escapeHtml(value).replace(/\n/g, '<br>')
    return
  }
  if (node.nodeType !== ELEMENT_NODE) return
  const element = node as Element
  const tag = element.tagName.toUpperCase()
  const children = (prefix: string | null): void => {
    for (const child of element.childNodes) walk(child, output, prefix)
  }
  if (tag === 'BR') {
    output.text += '\n'
    output.html += '<br>'
    return
  }
  const inline = INLINE_TAGS[tag]
  if (inline) {
    output.html += `<${inline}>`
    children(listPrefix)
    output.html += `</${inline}>`
    return
  }
  if (tag === 'A') {
    const href = safeHref(element.getAttribute('href') ?? '')
    const label = element.textContent
    if (!href) {
      children(listPrefix)
      return
    }
    output.html += `<a href="${escapeHtml(href)}">`
    children(listPrefix)
    output.html += '</a>'
    // Texte brut : l'adresse suit le texte du lien, s'il est différent.
    const shown = href.replace(/^mailto:/, '')
    if (label.trim() !== shown && label.trim() !== href) output.text += ` (${shown})`
    return
  }
  if (tag === 'UL' || tag === 'OL') {
    newLine(output)
    output.html += `<${tag.toLowerCase()}>`
    let index = 0
    for (const child of element.childNodes) {
      if (child.nodeType === ELEMENT_NODE && (child as Element).tagName.toUpperCase() === 'LI') {
        index++
        walk(child, output, tag === 'UL' ? '- ' : `${String(index)}. `)
      }
    }
    output.html += `</${tag.toLowerCase()}>`
    newLine(output)
    return
  }
  if (tag === 'LI') {
    newLine(output)
    output.text += listPrefix ?? '- '
    output.html += '<li>'
    children(null)
    output.html += '</li>'
    newLine(output)
    return
  }
  if (BLOCKS.has(tag)) {
    newLine(output)
    output.html += '<div>'
    const before = output.html.length
    children(listPrefix)
    // Ligne vide (un <div><br></div> de Chromium) : elle compte.
    if (output.html.length === before) output.html += '<br>'
    output.html += '</div>'
    newLine(output)
    return
  }
  // Tout autre élément (span, font…) : son contenu seulement.
  children(listPrefix)
}

// Le contenu de la zone d'écriture, en texte brut et en HTML propre.
export function editorContent(root: Element): EditorContent {
  const output: Output = { text: '', html: '' }
  for (const child of root.childNodes) walk(child, output, null)
  const text = output.text.replace(/[ \t]+$/gm, '').replace(/\n+$/, '')
  const isEmpty = text.trim() === ''
  return {
    text,
    html: isEmpty ? '' : `<div dir="ltr">${output.html}</div>`,
    isEmpty
  }
}

// Remplit la zone d'écriture avec un texte brut (lien mailto:), ligne par ligne.
export function setEditorText(root: Element, text: string): void {
  const doc = root.ownerDocument
  const nodes: Node[] = []
  text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .forEach((line, index) => {
      if (index > 0) nodes.push(doc.createElement('br'))
      if (line !== '') nodes.push(doc.createTextNode(line))
    })
  root.replaceChildren(...nodes)
}

// Remplit la zone d’écriture avec un HTML déjà nettoyé par le main (la
// signature d’un compte, PLU-78). DOMParser le lit dans un document à part,
// inerte : rien ne s’y exécute ni ne s’y charge.
export function setEditorHtml(root: Element, html: string): void {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const doc = root.ownerDocument
  root.replaceChildren(...[...parsed.body.childNodes].map((node) => doc.importNode(node, true)))
}

// Ce que fait Entrée dans une zone d'écriture.
// - Réponse (comme une messagerie) : Entrée envoie, Maj+Entrée va à la
//   ligne ; dans une liste à puces, Entrée crée une puce (Chromium le fait
//   lui-même, et sort de la liste sur une puce vide).
// - Nouveau message (plus proche d'un mail) : Entrée va à la ligne.
// Ctrl+Entrée (Cmd+Entrée sous macOS) envoie toujours. Pendant une
// composition IME (accents, japonais…), Entrée appartient à l'IME.
export type EnterAction = 'send' | 'default'

export interface EnterKey {
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing: boolean
}

export function enterAction(
  key: EnterKey,
  options: { sendOnEnter: boolean; inList: boolean; isMac: boolean }
): EnterAction {
  if (key.isComposing) return 'default'
  if (options.isMac ? key.metaKey : key.ctrlKey) return 'send'
  if (!options.sendOnEnter || options.inList) return 'default'
  if (key.shiftKey || key.altKey || key.ctrlKey || key.metaKey) return 'default'
  return 'send'
}
