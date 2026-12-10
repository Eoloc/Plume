// Plume Mail (PLU-73) : lit un message brut (RFC 5322 et MIME), tel qu'un
// serveur IMAP le donne, et le présente comme l'API de Gmail présente un
// message en format full : un arbre de parties, avec leurs en-têtes décodés
// (mots encodés RFC 2047), leur type, leur nom de fichier et leur contenu
// décodé (base64, quoted-printable), en base64url. Le reste de Plume Mail
// (src/main/mail/gmail.ts : texte, HTML, pièces jointes) le lit alors comme un
// message de Gmail. Fonctions pures, sans Electron, testées par npm test
// (src/main/mail/mime-read.test.ts).
//
// Les parties sont numérotées comme en IMAP (« 1 », « 1.2 ») ; message/rfc822
// reste une seule partie (une pièce jointe .eml).

// Mêmes formes que GmailHeader et GmailPart (src/main/mail/gmail.ts).
export interface MimeHeader {
  name: string
  value: string
}

export interface MimePart {
  partId?: string
  mimeType?: string
  filename?: string
  headers?: MimeHeader[]
  body?: { data?: string; size?: number; attachmentId?: string }
  parts?: MimePart[]
}

// Profondeur et nombre de parties au plus (un message piégé ne doit pas
// faire tourner Plume en rond).
const MAX_DEPTH = 12
const MAX_PARTS = 500

// Texte dans un jeu de caractères ; repli sur UTF-8, puis latin-1.
export function decodeCharset(bytes: Uint8Array, charset: string): string {
  const name = charset.trim().toLowerCase() || 'utf-8'
  try {
    return new TextDecoder(name === 'us-ascii' ? 'windows-1252' : name).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

// Octets d'un texte quoted-printable.
export function decodeQuotedPrintable(text: string): Buffer {
  const clean = text.replace(/=\r?\n/g, '')
  const bytes: number[] = []
  for (let index = 0; index < clean.length; index++) {
    const char = clean.charCodeAt(index)
    if (char === 0x3d && /^[0-9a-f]{2}$/i.test(clean.slice(index + 1, index + 3))) {
      bytes.push(parseInt(clean.slice(index + 1, index + 3), 16))
      index += 2
    } else {
      bytes.push(char & 0xff)
    }
  }
  return Buffer.from(bytes)
}

// Valeur d'en-tête avec ses mots encodés (« =?UTF-8?B?…?= ») décodés. Les
// blancs entre deux mots encodés disparaissent (RFC 2047, 6.2).
export function decodeWords(value: string): string {
  return value
    .replace(/(=\?[^?\s]+\?[bq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bq]\?)/gi, '$1')
    .replace(
      /=\?([^?\s]+)\?([bq])\?([^?\s]*)\?=/gi,
      (_match, charset: string, encoding: string, text: string) => {
        const bytes =
          encoding.toLowerCase() === 'b'
            ? Buffer.from(text, 'base64')
            : decodeQuotedPrintable(text.replace(/_/g, ' '))
        // « UTF-8*fr » : la langue (RFC 2231) est ignorée.
        return decodeCharset(bytes, charset.split('*')[0] ?? '')
      }
    )
}

// Octets bruts d'en-têtes (8 bits sans encodage) : UTF-8 s'ils en sont, sinon latin-1.
function rawText(bytes: Buffer): string {
  const text = bytes.toString('utf8')
  return text.includes('�') ? bytes.toString('latin1') : text
}

// En-têtes d'un bloc : lignes repliées réunies, valeurs décodées.
export function parseHeaders(block: string): MimeHeader[] {
  const headers: MimeHeader[] = []
  for (const line of block.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && headers.length > 0) {
      const last = headers[headers.length - 1] as MimeHeader
      last.value += ` ${line.trim()}`
      continue
    }
    const colon = line.indexOf(':')
    if (colon <= 0) continue
    headers.push({ name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() })
  }
  return headers.map(({ name, value }) => ({ name, value: decodeWords(value) }))
}

const headerOf = (headers: readonly MimeHeader[], name: string): string => {
  const lower = name.toLowerCase()
  return headers.find((header) => header.name.toLowerCase() === lower)?.value ?? ''
}

// Paramètres d'un en-tête structuré (Content-Type, Content-Disposition), noms
// en minuscules ; les paramètres RFC 2231 (name*=, name*0*=…) sont réunis et
// décodés.
export function headerParams(value: string): { value: string; params: Map<string, string> } {
  const params = new Map<string, string>()
  const parts: { name: string; index: number; encoded: boolean; text: string }[] = []
  const [main = '', ...rest] = value.match(/(?:[^;"]|"(?:[^"\\]|\\.)*")+/g) ?? []
  for (const item of rest) {
    const eq = item.indexOf('=')
    if (eq <= 0) continue
    const rawName = item.slice(0, eq).trim().toLowerCase()
    let text = item.slice(eq + 1).trim()
    if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
      text = text.slice(1, -1).replace(/\\(.)/g, '$1')
    }
    const match = /^([^*]+)(?:\*(\d+))?(\*)?$/.exec(rawName)
    if (!match) continue
    parts.push({
      name: match[1] ?? rawName,
      index: match[2] === undefined ? -1 : Number(match[2]),
      encoded: match[3] !== undefined,
      text
    })
  }
  const names = [...new Set(parts.map(({ name }) => name))]
  for (const name of names) {
    const pieces = parts.filter((part) => part.name === name)
    const plain = pieces.find((part) => part.index === -1 && !part.encoded)
    const extended = pieces.filter((part) => part.index !== -1 || part.encoded)
    if (extended.length === 0) {
      params.set(name, decodeWords(plain?.text ?? ''))
      continue
    }
    extended.sort((a, b) => a.index - b.index)
    let charset = 'utf-8'
    const bytes: Buffer[] = []
    extended.forEach((part, position) => {
      let text = part.text
      if (part.encoded) {
        if (position === 0) {
          const quote = /^([^']*)'[^']*'(.*)$/.exec(text)
          if (quote) {
            charset = quote[1] || 'utf-8'
            text = quote[2] ?? ''
          }
        }
        bytes.push(
          Buffer.from(
            text.replace(/%([0-9a-f]{2})/gi, (_m, hex: string) =>
              String.fromCharCode(parseInt(hex, 16))
            ),
            'latin1'
          )
        )
      } else {
        bytes.push(Buffer.from(text, 'utf8'))
      }
    })
    params.set(name, decodeCharset(Buffer.concat(bytes), charset))
  }
  return { value: main.trim().toLowerCase(), params }
}

// Sépare les en-têtes du corps.
function splitMessage(raw: Buffer): { head: Buffer; body: Buffer } {
  const crlf = raw.indexOf('\r\n\r\n')
  const lf = raw.indexOf('\n\n')
  if (crlf === -1 && lf === -1) return { head: raw, body: Buffer.alloc(0) }
  if (crlf !== -1 && (lf === -1 || crlf < lf)) {
    return { head: raw.subarray(0, crlf), body: raw.subarray(crlf + 4) }
  }
  return { head: raw.subarray(0, lf), body: raw.subarray(lf + 2) }
}

// Corps d'une partie, décodé selon son Content-Transfer-Encoding.
function decodeBody(body: Buffer, encoding: string): Buffer {
  const name = encoding.trim().toLowerCase()
  if (name === 'base64')
    return Buffer.from(body.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64')
  if (name === 'quoted-printable') return decodeQuotedPrintable(body.toString('latin1'))
  return body
}

// Parties d'un corps multipart, séparées par leur frontière. Une dernière
// partie sans frontière de fin (message tronqué) est gardée.
function splitMultipart(body: Buffer, boundary: string): Buffer[] {
  const marker = Buffer.from(`--${boundary}`, 'latin1')
  const parts: Buffer[] = []
  let start = -1
  let position = 0
  while (position <= body.length) {
    const found = body.indexOf(marker, position)
    if (found === -1) break
    const atLineStart = found === 0 || body[found - 1] === 0x0a
    if (!atLineStart) {
      position = found + marker.length
      continue
    }
    if (start !== -1) {
      // Retire le saut de ligne qui précède la frontière.
      let end = found
      if (body[end - 1] === 0x0a) end--
      if (body[end - 1] === 0x0d) end--
      parts.push(body.subarray(start, Math.max(start, end)))
    }
    const isEnd = body[found + marker.length] === 0x2d && body[found + marker.length + 1] === 0x2d
    if (isEnd) return parts
    const lineEnd = body.indexOf('\n', found)
    if (lineEnd === -1) return parts
    start = lineEnd + 1
    position = start
  }
  if (start !== -1 && start < body.length) parts.push(body.subarray(start))
  return parts
}

// Partie d'un message (ou le message lui-même), avec ses enfants.
function parsePart(raw: Buffer, partId: string, depth: number, count: { parts: number }): MimePart {
  count.parts++
  const { head, body } = splitMessage(raw)
  const headers = parseHeaders(rawText(head))
  const contentType = headerParams(headerOf(headers, 'Content-Type') || 'text/plain')
  const disposition = headerParams(headerOf(headers, 'Content-Disposition'))
  const mimeType = contentType.value.includes('/') ? contentType.value : 'text/plain'
  const filename = disposition.params.get('filename') ?? contentType.params.get('name') ?? ''
  const part: MimePart = { partId, mimeType, filename: filename.trim(), headers }
  const boundary = contentType.params.get('boundary') ?? ''
  if (mimeType.startsWith('multipart/') && boundary !== '') {
    const children = depth < MAX_DEPTH ? splitMultipart(body, boundary) : []
    part.parts = []
    children.forEach((child, index) => {
      if (count.parts >= MAX_PARTS) return
      const childId = partId === '' ? String(index + 1) : `${partId}.${String(index + 1)}`
      part.parts?.push(parsePart(child, childId, depth + 1, count))
    })
    part.body = { size: 0 }
    return part
  }
  const decoded = decodeBody(body, headerOf(headers, 'Content-Transfer-Encoding'))
  if (mimeType === 'message/rfc822' && part.filename === '') {
    part.filename = 'message.eml'
  }
  part.body = { data: decoded.toString('base64url'), size: decoded.byteLength }
  return part
}

// Le message entier ; un message non multipart est sa propre partie « 1 »,
// comme en IMAP.
export function parseMessage(raw: Buffer): MimePart {
  const root = parsePart(raw, '', 0, { parts: 0 })
  if (!root.parts) root.partId = '1'
  return root
}

// Partie d'un message par son numéro ; null si elle n'existe pas.
export function findPartById(root: MimePart, partId: string): MimePart | null {
  if (root.partId === partId) return root
  for (const child of root.parts ?? []) {
    const found = findPartById(child, partId)
    if (found) return found
  }
  return null
}

// Texte d'une partie (son contenu décodé, dans son jeu de caractères).
export function partText(part: MimePart): string {
  const data = part.body?.data
  if (data === undefined) return ''
  const charset = headerParams(headerOf(part.headers ?? [], 'Content-Type')).params.get('charset')
  return decodeCharset(Buffer.from(data, 'base64url'), charset ?? 'utf-8')
}

// Première partie de texte d'un type (text/plain, text/html), hors pièces jointes.
export function textPart(root: MimePart, mimeType: string): MimePart | null {
  if (root.mimeType === mimeType && !root.filename && root.body?.data !== undefined) {
    const disposition = headerOf(root.headers ?? [], 'Content-Disposition').toLowerCase()
    if (!disposition.startsWith('attachment')) return root
  }
  for (const child of root.parts ?? []) {
    const found = textPart(child, mimeType)
    if (found) return found
  }
  return null
}

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
}

// Extrait d'un message pour la liste : le début de son texte (ou de son
// HTML, sans les balises), sur une ligne.
export function snippetOf(root: MimePart, max = 200): string {
  const plain = textPart(root, 'text/plain')
  let text = plain ? partText(plain) : ''
  if (text.trim() === '') {
    const html = textPart(root, 'text/html')
    text = html
      ? partText(html)
          .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
          .replace(/<[^>]*>/g, ' ')
          .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (entity, name: string) => {
            const code = name.startsWith('#x')
              ? parseInt(name.slice(2), 16)
              : name.startsWith('#')
                ? Number(name.slice(1))
                : -1
            if (code === -1) return HTML_ENTITIES[name.toLowerCase()] ?? entity
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '
          })
      : ''
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
}
