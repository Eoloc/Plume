// En-tête d'un fichier de note (PLU-131), entre deux lignes « --- » en haut du
// fichier, comme le lisent les autres éditeurs de Markdown :
//
//   ---
//   id: 0b6f…
//   cree: 2026-12-25T09:42:00+01:00
//   ---
//
// Les lignes ajoutées par un autre outil (étiquettes…) sont gardées telles
// quelles, dans leur ordre. Sans Electron ni disque, testé par header.test.ts.

import { isNoteId } from '../../shared/notes.ts'

export interface NoteHeader {
  id: string | null
  created: string | null
  // Titre exact, seulement quand le nom du fichier ne suffit pas.
  title: string | null
}

const HEADER =
  /^---[ \t]*(\r\n|\n)((?:(?!---[ \t]*(?:\r|\n|$)).*(?:\r\n|\n))*)---[ \t]*(?:\r\n|\n|$)/
const BOM = String.fromCharCode(0xfeff)
const CREATED = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$/

// Coupe un fichier en deux : l'en-tête (avec ses « --- »), puis le texte.
export function splitHeader(content: string): { header: string; body: string } {
  const start = content.startsWith(BOM) ? BOM.length : 0
  const found = HEADER.exec(content.slice(start))
  // Deux traits horizontaux ne sont pas un en-tête : il a au moins une ligne
  // « nom: valeur », et ne commence pas par une ligne vide.
  const isHeader = found !== null && /^[\w-]+[ \t]*:/.test(found[2] ?? '')
  const end = start + (isHeader ? found[0].length : 0)
  return { header: content.slice(0, end), body: content.slice(end) }
}

// Valeur d'une ligne « nom: valeur », null si elle manque.
export function readField(header: string, name: string): string | null {
  const line = new RegExp(`^${name}[ \\t]*:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(header)
  const value = line?.[1]?.replace(/\r$/, '')
  if (value === undefined || value === '') return null
  if (!value.startsWith('"')) return value.replace(/^'(.*)'$/, '$1')
  try {
    const parsed: unknown = JSON.parse(value)
    return typeof parsed === 'string' ? parsed : null
  } catch {
    return null
  }
}

export function readHeader(header: string): NoteHeader {
  const id = readField(header, 'id')
  const created = readField(header, 'cree')
  return {
    id: isNoteId(id) ? id : null,
    created: created !== null && CREATED.test(created) ? created : null,
    title: readField(header, 'titre')
  }
}

export function writeHeader(header: string, body: string, values: NoteHeader): string {
  return writeFields(header, body, {
    id: values.id,
    cree: values.created,
    titre: values.title === null ? null : JSON.stringify(values.title)
  })
}

// En-tête avec ces valeurs (null : ligne retirée) ; le reste ne change pas.
// Sans en-tête, il est créé.
export function writeFields(
  header: string,
  body: string,
  values: Readonly<Record<string, string | null>>
): string {
  const start = header.startsWith(BOM) ? BOM : ''
  const text = header.slice(start.length)
  const eol = /\r\n|\n/.exec(text === '' ? body : text)?.[0] ?? '\n'
  let lines = text === '' ? [] : text.split(/\r\n|\n/).slice(1)
  const end = lines.findIndex((line) => /^---[ \t]*$/.test(line))
  if (end !== -1) lines = lines.slice(0, end)
  const set = (name: string, value: string | null): void => {
    const index = lines.findIndex((line) => new RegExp(`^${name}[ \\t]*:`).test(line))
    if (value === null) {
      if (index !== -1) lines.splice(index, 1)
    } else if (index === -1) lines.push(`${name}: ${value}`)
    else lines[index] = `${name}: ${value}`
  }
  for (const [name, value] of Object.entries(values)) set(name, value)
  return `${start}${['---', ...lines, '---', ''].join(eol)}`
}

// « 2026-12-25T09:42:00+01:00 » : l'heure d'ici, avec son décalage.
export function localIso(time: number): string {
  const date = new Date(time)
  const offset = -date.getTimezoneOffset()
  const pad = (value: number): string => String(Math.floor(Math.abs(value))).padStart(2, '0')
  const local = new Date(time + offset * 60_000).toISOString().slice(0, 19)
  return `${local}${offset < 0 ? '-' : '+'}${pad(offset / 60)}:${pad(offset % 60)}`
}
