// « Réserver le train samedi #Lisbonne » (PLU-135) : le jour et le projet
// compris dans une ligne. Ce qui n'est pas reconnu reste dans le texte. Testé
// par tasks-phrase.test.ts.

import { fold } from './fold.ts'
import { addDays, capitalize, nextWeekday, WEEKDAYS, type Day } from './tasks-days.ts'
import type { Project, ProjectId } from './tasks.ts'

export interface TaskPhrase {
  text: string
  // undefined : rien de dit, la page garde le sien.
  day?: Day
  projectId?: ProjectId
}

const WEEKDAY = WEEKDAYS.join('|')

// Un jour seul, entre deux espaces : « après-demain » n'est pas « demain ».
const DAY_WORD = new RegExp(
  `(?<=^|\\s)(?:(?:pour|ce) )?(aujourd['’]hui|demain|${WEEKDAY})( prochain)?(?=\\s|[,.!](?:\\s|$)|$)[,.!]?`,
  'giu'
)
// Derrière ces mots, le jour fait partie de la phrase : « la réunion de lundi ».
const PART_OF_TEXT =
  /(?:^|\s)(?:de|du|des|d['’]|le|les|au|aux|à|et|ou|chaque|avant|après|depuis|dès|jusqu['’][àa])$/iu
// De même devant ceux-ci : « samedi 3 janvier », « lundi et mardi ».
const GOES_ON = new RegExp(`^\\s+(?:\\d|ou\\s|(?:et|au|à)\\s+(?:${WEEKDAY})(?:\\s|$))`, 'iu')
// « samedi soir » : le jour est compris, il reste « le soir ».
const MOMENT = /^\s+(matin|midi|après-midi|soir)(?=\s|[,.!]?$)/iu
const MOMENTS: Readonly<Record<string, string>> = {
  matin: 'le matin',
  midi: 'à midi',
  'après-midi': 'l’après-midi',
  soir: 'le soir'
}

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim()

function dayOf(word: string, isNext: boolean, today: Day): Day {
  const name = word.toLowerCase()
  if (name.startsWith('aujourd')) return today
  if (name === 'demain') return addDays(today, 1)
  const day = nextWeekday(
    today,
    WEEKDAYS.findIndex((weekday) => weekday === name)
  )
  // « samedi prochain » dit un samedi : dans une semaine.
  return isNext && day === today ? addDays(day, 7) : day
}

// Le dernier jour de la ligne : c'est là qu'on le dit.
function findDay(line: string, today: Day): { text: string; day: Day } | null {
  for (const found of [...line.matchAll(DAY_WORD)].reverse()) {
    const before = line.slice(0, found.index).trimEnd()
    const after = line.slice(found.index + found[0].length)
    if (PART_OF_TEXT.test(before) || GOES_ON.test(after)) continue
    const rest = after.replace(
      MOMENT,
      (_, moment: string) => ` ${MOMENTS[moment.toLowerCase()] ?? moment}`
    )
    return {
      text: `${before} ${rest}`,
      day: dayOf(found[1] ?? '', found[2] !== undefined, today)
    }
  }
  return null
}

type Named = Pick<Project, 'id' | 'name' | 'isFinished'>

const startsWord = (name: string, start: string): boolean =>
  name.split(/[\s'’.,-]+/).some((word) => word.startsWith(start))

// « #lis » trouve Lisbonne, « #mon voyage » trouve « Mon voyage ».
function findProject(
  line: string,
  projects: readonly Named[]
): { text: string; projectId: ProjectId } | null {
  const open = projects.filter(({ isFinished }) => !isFinished)
  for (const { index } of line.matchAll(/(?<=^|\s)#(?=\S)/g)) {
    const before = line.slice(0, index)
    const rest = line.slice(index + 1)
    // Le nom entier d'abord, le plus long si l'un commence comme l'autre.
    const whole = open
      .filter(({ name }) => {
        const end = rest.slice(name.length)
        return fold(rest.slice(0, name.length)) === fold(name) && /^(?:$|[\s,.!])/.test(end)
      })
      .sort((a, b) => b.name.length - a.name.length)[0]
    if (whole) {
      return {
        text: `${before} ${rest.slice(whole.name.length).replace(/^[,.!]+/, '')}`,
        projectId: whole.id
      }
    }
    const word = /^\S+/.exec(rest)?.[0] ?? ''
    const start = fold(word.replace(/[,.!]+$/, ''))
    if (start.length < 2) continue
    const match =
      open.find(({ name }) => fold(name).startsWith(start)) ??
      open.find(({ name }) => startsWord(fold(name), start))
    if (match) return { text: `${before} ${rest.slice(word.length)}`, projectId: match.id }
  }
  return null
}

export function readPhrase(line: string, today: Day, projects: readonly Named[]): TaskPhrase {
  const project = findProject(line, projects)
  const day = findDay(clean(project?.text ?? line), today)
  const text = clean(day?.text ?? project?.text ?? line)
  // « samedi » seul : c'est le nom de la tâche.
  if (text === '') return { text: capitalize(clean(line)) }
  return {
    text: capitalize(text),
    ...(day && { day: day.day }),
    ...(project && { projectId: project.projectId })
  }
}
