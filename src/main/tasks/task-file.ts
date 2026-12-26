// Un fichier de Tâches (PLU-135), en Markdown lisible sans Plume :
//
//   ---
//   cree: 2026-12-25T09:42:00+01:00
//   ---
//   Quatre jours fin janvier.
//
//   - [ ] Réserver le train @2026-12-26
//   - [x] Acheter les billets ^k3f9
//
// Une ligne « - [ ] » est une tâche, « @ » son jour (« @2026-S52 » : la semaine,
// pour un objectif), « ^k3f9 » le lien avec l'objectif de la semaine qui porte
// la même marque. La première ligne de texte est la phrase du projet. Tout le
// reste est gardé tel quel, à sa place, au caractère près.
//
// Un fichier lu ne change jamais : chaque changement (applyChange) en rend un
// nouveau, et peut donc être refait sur le même fichier modifié ailleurs. Sans
// Electron ni disque, testé par task-file.test.ts.

import { randomUUID } from 'node:crypto'
import { isDay, weekCode, weekOfCode, type Day } from '../../shared/tasks-days.ts'
import { readField, splitHeader, writeFields } from '../notes/header.ts'

export interface TaskLine {
  id: string
  // « - [ », avec son retrait.
  lead: string
  // « ] » et ce qui le sépare du texte.
  gap: string
  text: string
  isDone: boolean
  day: Day | null
  // Lundi de la semaine d'un objectif.
  week: Day | null
  mark: string | null
}

export interface FileLine {
  raw: string
  // Fin de ligne, '' à la fin du fichier.
  eol: string
  // null : une ligne que Plume garde sans la comprendre.
  task: TaskLine | null
}

export interface TaskFile {
  // En-tête du fichier, avec ses « --- ».
  header: string
  lines: readonly FileLine[]
}

export const EMPTY_FILE: TaskFile = { header: '', lines: [] }

const TASK = /^(\s*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\][ \t]+)(\S.*)$/
const FENCE = /^\s*(?:```|~~~)/

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim()

function readTask(raw: string): TaskLine | null {
  const [, lead = '', box = ' ', gap = '', rest = ''] = TASK.exec(raw) ?? []
  if (lead === '') return null
  const task: TaskLine = {
    id: randomUUID(),
    lead,
    gap,
    text: rest.trimEnd(),
    isDone: box !== ' ',
    day: null,
    week: null,
    mark: null
  }
  // Le jour et la marque sont à la fin, dans n'importe quel ordre.
  for (;;) {
    const [, text = '', sign = '', value = ''] = /^(.*\S)\s+([@^])(\S+)$/.exec(task.text) ?? []
    if (sign === '^' && task.mark === null && /^[a-z0-9]{3,12}$/i.test(value)) task.mark = value
    else if (sign === '@' && task.day === null && task.week === null) {
      if (isDay(value)) task.day = value
      else task.week = weekOfCode(value)
      if (task.day === null && task.week === null) return task
    } else return task
    task.text = text
  }
}

function writeTask(task: TaskLine, box = task.isDone ? 'x' : ' '): string {
  const { lead, gap, text, day, week, mark } = task
  return [
    `${lead}${box}${gap}${text}`,
    ...(day === null ? [] : [`@${day}`]),
    ...(week === null ? [] : [`@${weekCode(week)}`]),
    ...(mark === null ? [] : [`^${mark}`])
  ].join(' ')
}

export function readTaskFile(content: string): TaskFile {
  const { header, body } = splitHeader(content)
  let isInCode = false
  const lines = (body.match(/[^\n]*\n|[^\n]+$/g) ?? []).map((line): FileLine => {
    const [, raw = '', eol = ''] = /^([^]*?)(\r?\n|)$/.exec(line) ?? []
    if (FENCE.test(raw)) isInCode = !isInCode
    return { raw, eol, task: isInCode ? null : readTask(raw) }
  })
  return { header, lines }
}

export function writeTaskFile({ header, lines }: TaskFile): string {
  return header + lines.map(({ raw, eol }) => raw + eol).join('')
}

export function tasksOf({ lines }: TaskFile): TaskLine[] {
  return lines.flatMap(({ task }) => (task ? [task] : []))
}

// Le fichier relu garde les identifiants de ce qui n'a pas changé : la même
// ligne d'abord, puis le même texte. Deux tâches identiques se suivent dans
// l'ordre, jamais l'une pour l'autre.
export function keepIds(known: TaskFile, fresh: TaskFile): TaskFile {
  const lines = [...fresh.lines]
  const left = new Set(known.lines.filter(({ task }) => task !== null))
  const done = new Set<number>()
  for (const keyOf of [
    ({ raw }: FileLine) => raw,
    ({ task }: FileLine) => (task === null ? '' : flat(task.text))
  ]) {
    const ids = new Map<string, FileLine[]>()
    for (const line of left) ids.set(keyOf(line), [...(ids.get(keyOf(line)) ?? []), line])
    lines.forEach((line, index) => {
      if (line.task === null || done.has(index)) return
      const same = ids.get(keyOf(line))?.shift()
      if (!same?.task) return
      left.delete(same)
      done.add(index)
      lines[index] = { ...line, task: { ...line.task, id: same.task.id } }
    })
  }
  return { ...fresh, lines }
}

// ----- La phrase du projet -----

const isPlain = (raw: string): boolean =>
  !/^\s*(?:[#>|`~]|[-*+](?:\s|$)|[-*_]{3}|\d+[.)]\s)/.test(raw)

// Rang de la ligne qui la porte, -1 sans phrase : avant les tâches, après un
// éventuel titre.
function phraseIndex({ lines }: TaskFile): number {
  const index = lines.findIndex(({ raw, task }) => task !== null || !/^\s*(?:#.*)?$/.test(raw))
  const line = lines[index]
  return line?.task === null && isPlain(line.raw) ? index : -1
}

export function phraseOf(file: TaskFile): string {
  return file.lines[phraseIndex(file)]?.raw.trim() ?? ''
}

// Un signe du Markdown au début en ferait autre chose qu'une phrase.
export function cleanPhrase(text: string): string {
  let phrase = flat(text)
  while (phrase !== '' && !isPlain(phrase)) phrase = phrase.slice(1).trimStart()
  return phrase
}

function setPhrase(file: TaskFile, value: string): TaskFile {
  const phrase = cleanPhrase(value)
  const index = phraseIndex(file)
  const lines = [...file.lines]
  const current = lines[index]
  if (current !== undefined) {
    if (phrase !== '') lines[index] = { ...current, raw: phrase }
    else lines.splice(index, lines[index + 1]?.raw.trim() === '' ? 2 : 1)
  } else if (phrase !== '') {
    const eol = eolOf(file)
    const space = lines.length === 0 || lines[0]?.raw.trim() === '' ? [] : [blank(eol)]
    lines.unshift({ raw: phrase, eol, task: null }, ...space)
  }
  return { ...file, lines }
}

// ----- Les changements -----

// Retrouve une ligne dans un fichier relu, où les identifiants sont neufs :
// son texte exact, et son rang parmi les lignes identiques.
export interface LineKey {
  raw: string
  rank: number
}

export interface TaskChange {
  text?: { value: string; base: string }
  isDone?: boolean
  day?: Day | null
  mark?: string | null
}

export type FileChange =
  | { kind: 'add'; id: string; raw: string; index: number | null }
  | { kind: 'edit'; id: string; key: LineKey; change: TaskChange }
  | { kind: 'remove'; id: string; key: LineKey }
  | { kind: 'phrase'; value: string }
  | { kind: 'header'; values: Readonly<Record<string, string | null>> }

const eolOf = ({ header, lines }: TaskFile): string =>
  lines.find(({ eol }) => eol !== '')?.eol ?? /\r\n|\n/.exec(header)?.[0] ?? '\n'

const blank = (eol: string): FileLine => ({ raw: '', eol, task: null })

// Ligne d'une tâche neuve. Le texte est relu comme il le sera du fichier.
export function newTaskRaw(task: Partial<Omit<TaskLine, 'text'>> & { text: string }): string {
  return writeTask({
    id: '',
    lead: '- [',
    gap: '] ',
    isDone: false,
    day: null,
    week: null,
    mark: null,
    ...task,
    text: flat(task.text)
  })
}

export function keyOf({ lines }: TaskFile, id: string): LineKey | null {
  const index = lines.findIndex(({ task }) => task?.id === id)
  const raw = lines[index]?.raw
  if (raw === undefined) return null
  return { raw, rank: lines.slice(0, index).filter((line) => line.raw === raw).length }
}

function find({ lines }: TaskFile, id: string, key: LineKey): number {
  const known = lines.findIndex(({ task }) => task?.id === id)
  if (known !== -1) return known
  const indexesOf = (isSame: (line: FileLine) => boolean): number[] =>
    lines.flatMap((line, index) => (line.task !== null && isSame(line) ? [index] : []))
  const same = indexesOf(({ raw }) => raw === key.raw)
  if (same.length > 0) return same[Math.min(key.rank, same.length - 1)] ?? -1
  // Son jour ou sa case a changé ailleurs : le même texte, s'il est seul.
  const text = readTask(key.raw)?.text
  const alike = indexesOf(({ task }) => task?.text === text)
  return alike.length === 1 ? (alike[0] ?? -1) : -1
}

function insert(file: TaskFile, id: string, raw: string, index: number | null): TaskFile | null {
  const task = readTask(raw)
  if (task === null) return null
  const eol = eolOf(file)
  const lines = [...file.lines]
  // À la suite des autres tâches, sinon tout en bas.
  const last = lines.findLastIndex((line) => line.task !== null)
  const at = Math.min(index ?? (last === -1 ? lines.length : last + 1), lines.length)
  const before = lines[at - 1]
  if (before?.eol === '') lines[at - 1] = { ...before, eol }
  const isFirst = last === -1 && before !== undefined && before.raw.trim() !== ''
  lines.splice(at, 0, ...(isFirst ? [blank(eol)] : []), { raw, eol, task: { ...task, id } })
  return { ...file, lines }
}

function edit(file: TaskFile, id: string, key: LineKey, change: TaskChange): TaskFile | null {
  const index = find(file, id, key)
  const line = file.lines[index]
  const typed = change.text && flat(change.text.value)
  if (!line?.task) {
    // Supprimée ou récrite ailleurs : ce qui vient d'être tapé n'est pas perdu.
    const before = readTask(key.raw)
    if (typed === undefined || typed === '' || before === null) return null
    return insert(file, id, newTaskRaw({ ...before, text: typed }), null)
  }
  const { task } = line
  // Récrite des deux côtés : les deux textes sont gardés.
  if (
    change.text !== undefined &&
    typed !== undefined &&
    typed !== task.text &&
    task.text !== change.text.base
  ) {
    return insert(file, randomUUID(), newTaskRaw({ ...task, text: typed }), index + 1)
  }
  const next: TaskLine = {
    ...task,
    ...(typed !== undefined && typed !== '' && { text: typed }),
    ...(change.isDone !== undefined && { isDone: change.isDone }),
    ...(change.day !== undefined && { day: change.day }),
    ...(change.mark !== undefined && { mark: change.mark })
  }
  const box = next.isDone === task.isDone ? line.raw.charAt(task.lead.length) : undefined
  const raw = writeTask(next, box)
  const lines = [...file.lines]
  lines[index] = { ...line, raw, task: { ...(readTask(raw) ?? next), id: task.id } }
  return { ...file, lines }
}

// Le fichier après ce changement, null s'il n'y a plus rien à changer.
export function applyChange(file: TaskFile, change: FileChange): TaskFile | null {
  switch (change.kind) {
    case 'add':
      return insert(file, change.id, change.raw, change.index)
    case 'edit':
      return edit(file, change.id, change.key, change.change)
    case 'remove': {
      const index = find(file, change.id, change.key)
      return index === -1 ? null : { ...file, lines: file.lines.toSpliced(index, 1) }
    }
    case 'phrase':
      return setPhrase(file, change.value)
    case 'header': {
      const body = writeTaskFile({ ...file, header: '' })
      return { ...file, header: writeFields(file.header, body, change.values) }
    }
  }
}

export function headerField({ header }: TaskFile, name: string): string | null {
  return readField(header, name)
}
