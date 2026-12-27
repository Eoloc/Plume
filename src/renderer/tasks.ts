// Tâches (PLU-135) : la page plume://tasks. Elle montre l'état que lui donne le
// main (projets, tâches, objectifs, jour) et lui demande chaque changement ; le
// main l'écrit en Markdown (src/main/tasks/store.ts). Une coche se voit tout de
// suite, sans attendre sa réponse. Elle ne connaît que des identifiants.

import {
  goalsForTask,
  leftToday,
  MAX_PHRASE_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  MAX_TASK_LENGTH,
  openTasks,
  shownDay,
  tasksOfDay,
  type Goal,
  type Project,
  type ProjectId,
  type Task,
  type TaskFileLock,
  type TaskId,
  type TaskPatch,
  type TasksProblem,
  type TasksResult,
  type TasksState
} from '../shared/tasks'
import { addDays, dayTitle, placedLabel, weekOf, type Day } from '../shared/tasks-days'
import { readPhrase } from '../shared/tasks-phrase'
import { setupNotesMenu, type MenuSection } from './notes-menu'
import { puff } from './notes-motion'
import { setupDaySky, setupNoteSky, type NoteSkyBand } from './notes-sky'
import { setupNotesToast } from './notes-toast'
import { setupCalendar } from './tasks-calendar'
import { editInPlace, projectColor, setText } from './tasks-dom'
import { setupTasksDrag } from './tasks-drag'
import { createDayGoal, createWeekGoal, type GoalRowActions } from './tasks-goals'
import { createProjectEntry, createProjectRow, type ProjectRowActions } from './tasks-projects'
import { createTaskRow, type TaskRowActions } from './tasks-row'
import { setupRows, type Rows } from './tasks-rows'
import { setupTasksWeek } from './tasks-week'

const api = window.plumeTasks

function find<T extends Element>(type: new () => T, name: string): T {
  const element = document.querySelector(`[data-${name}]`)
  if (!(element instanceof type)) throw new Error(`Élément « ${name} » introuvable dans tasks.html`)
  return element
}

const PROBLEMS: Readonly<Record<TasksProblem, string>> = {
  missing:
    'Ton dossier est introuvable. Ce que tu changes est gardé, et le rejoindra dès son retour.',
  readOnly:
    'Ton dossier refuse l’écriture. Ce que tu changes est gardé, et le rejoindra dès que possible.'
}

const LOCKS: Readonly<Record<TaskFileLock, string>> = {
  size: 'Le fichier de ce projet est trop gros pour être modifié ici.',
  encoding: 'Le fichier de ce projet n’est pas en UTF-8\u00a0: Plume n’y touche pas.',
  cloud:
    'Le fichier de ce projet est encore dans le nuage. Il s’ouvrira une fois arrivé sur cet ordinateur.'
}

const FAILED = 'Ça n’a pas marché. Réessaie.'
// Une tâche cochée reste sous les yeux, puis descend sous les autres.
const FRESH_MS = 900
const TASK_STARS = 7
const GOAL_STARS = 9

type View = { kind: 'day'; day: Day } | { kind: 'project'; id: ProjectId } | { kind: 'some' }

const app = find(HTMLElement, 'app')
const welcome = find(HTMLElement, 'welcome')
const scroller = find(HTMLElement, 'view')
const problem = find(HTMLElement, 'problem')
const problemText = find(HTMLElement, 'problem-text')
const goToday = find(HTMLElement, 'go-today')
const goSome = find(HTMLElement, 'go-some')
const todayCount = find(HTMLElement, 'today-count')
const someCount = find(HTMLElement, 'some-count')
const projectDraft = find(HTMLElement, 'project-draft')
const finishedButton = find(HTMLElement, 'finished')
const finishedCount = find(HTMLElement, 'finished-count')
const finishedList = find(HTMLElement, 'rail-finished')
const dayView = find(HTMLElement, 'day')
const dayHeading = find(HTMLElement, 'day-heading')
const goalsSection = find(HTMLElement, 'goals-section')
const goalDraft = find(HTMLElement, 'goal-draft')
const goalHint = find(HTMLElement, 'goal-hint')
const empty = find(HTMLElement, 'empty')
const dayAdd = find(HTMLElement, 'day-add')
const dayInput = find(HTMLInputElement, 'day-input')
const weekGoalDraft = find(HTMLElement, 'week-goal-draft')
const weekGoalHint = find(HTMLElement, 'week-goal-hint')
const pageView = find(HTMLElement, 'page')
const pageTitle = find(HTMLElement, 'page-title')
const pageMore = find(HTMLElement, 'page-more')
const pagePhrase = find(HTMLElement, 'page-phrase')
const pageLocked = find(HTMLElement, 'page-locked')
const pageAdd = find(HTMLElement, 'page-add')
const pageInput = find(HTMLInputElement, 'page-input')
const air = find(HTMLElement, 'air')

// ----- L'état -----

let state: TasksState = {
  isChosen: true,
  isReady: false,
  problem: null,
  today: '',
  projects: [],
  tasks: [],
  goals: []
}
let view: View = { kind: 'day', day: '' }
let monday: Day = ''
let isFinishedShown = false
// Coches de l'instant : leur tâche n'est pas encore descendue.
const fresh = new Map<TaskId, ReturnType<typeof setTimeout>>()
// Changements demandés dont la réponse n'est pas revenue : un état parti avant
// eux ne doit pas les défaire à l'écran.
interface Waiting {
  id: TaskId
  patch: TaskPatch
}
const waiting = new Set<Waiting>()

const projectOf = (id: ProjectId): Project | undefined =>
  state.projects.find((project) => project.id === id)

function patched<Item extends Task | Goal>(item: Item, { text, ...patch }: TaskPatch): Item {
  return { ...item, ...patch, ...(text && { text: text.value }) }
}

function withPatch(source: TasksState, { id, patch }: Waiting): TasksState {
  const change = <Item extends Task | Goal>(items: Item[]): Item[] =>
    items.map((item) => (item.id === id ? patched(item, patch) : item))
  return { ...source, tasks: change(source.tasks), goals: change(source.goals) }
}

// ----- Les morceaux de la page -----

const toast = setupNotesToast()
const menu = setupNotesMenu()
const calendar = setupCalendar()
const sky = setupDaySky(find(HTMLCanvasElement, 'sky'), api.windowControls)
let welcomeSky: NoteSkyBand | null = null

function settle(result: TasksResult, text = ''): boolean {
  if (!result.ok) {
    toast.show(result.reason === 'exists' ? 'Un projet porte déjà ce nom.' : FAILED)
    return false
  }
  const { undoId } = result
  if (text === '') return true
  toast.show(
    text,
    undoId === null
      ? undefined
      : {
          label: 'Annuler',
          run: () => {
            void api.undo(undoId).then((isDone) => {
              if (!isDone) toast.show(FAILED)
            })
          }
        }
  )
  return true
}

// Une action refusée ou perdue ne laisse jamais la page muette.
async function ask(call: Promise<TasksResult>): Promise<TasksResult> {
  try {
    return await call
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

// Change une tâche ou un objectif : à l'écran d'abord, puis dans son fichier.
async function edit(id: TaskId, patch: TaskPatch, text = ''): Promise<void> {
  const change: Waiting = { id, patch }
  waiting.add(change)
  state = withPatch(state, change)
  render()
  const result = await ask(api.edit(id, patch))
  waiting.delete(change)
  if (!settle(result, text)) receive(await api.getState())
}

function checkTask(task: Task, button: HTMLElement): void {
  const isDone = !task.isDone
  clearTimeout(fresh.get(task.id))
  fresh.delete(task.id)
  if (isDone) {
    puff(air, button, projectColor(state.projects, task.projectId), TASK_STARS)
    sky.breeze(0.7)
    const timer = setTimeout(() => {
      fresh.delete(task.id)
      render()
    }, FRESH_MS)
    fresh.set(task.id, timer)
  }
  // Dans « Un jour », ce qui est fait s'en va : de quoi revenir en arrière.
  void edit(task.id, { isDone }, isDone && view.kind === 'some' ? 'C’est fait.' : '')
}

function moveTask(task: Task, day: Day | null): void {
  const { today } = state
  if (shownDay(task, today) === day && !task.isDone) return
  const text = day === addDays(today, 1) ? 'Reporté à demain' : placedLabel(day, today)
  void edit(task.id, { day }, text)
}

const removeItem = (id: TaskId, label: string): void => {
  void ask(api.remove(id)).then((result) => settle(result, label))
}

const writeItem = (item: Task | Goal, value: string): void => {
  void edit(item.id, { text: { value, base: item.text } })
}

const taskActions: TaskRowActions = {
  state: () => state,
  check: checkTask,
  write: writeItem,
  remove: ({ id }) => {
    removeItem(id, 'Tâche supprimée')
  },
  postpone: (task) => {
    moveTask(task, addDays(state.today, 1))
  },
  turnDay: (task) => {
    const { today } = state
    const days = [null, today, addDays(today, 1), addDays(today, 2)]
    const index = days.indexOf(shownDay(task, today))
    // Une date plus lointaine revient à aujourd'hui.
    void edit(task.id, { day: index === -1 ? today : (days[(index + 1) % days.length] ?? null) })
  },
  openProject: (id) => {
    if (projectOf(id)) show({ kind: 'project', id })
  },
  openMenu: openTaskMenu
}

function openTaskMenu(task: Task, event: MouseEvent, from: HTMLElement, write: () => void): void {
  const { today, projects, goals } = state
  const day = shownDay(task, today)
  const tomorrow = addDays(today, 1)
  const placeAt = (label: string, value: Day | null): MenuSection['items'][number] => ({
    label,
    isCurrent: day === value,
    run: () => {
      moveTask(task, value)
    }
  })
  const open = projects.filter(({ isFinished, id }) => !isFinished || id === task.projectId)
  const aims = goalsForTask(goals, task, today)
  const sections: MenuSection[] = [
    { items: [{ label: 'Modifier', run: write }] },
    {
      title: 'Quand',
      items: [
        placeAt('Aujourd’hui', today),
        placeAt('Demain', tomorrow),
        placeAt('Un jour', null),
        {
          label: 'Choisir une date…',
          run: () => {
            calendar.open(from, day, today, (value) => {
              moveTask(task, value)
            })
          }
        }
      ]
    }
  ]
  if (open.length > 0) {
    sections.push({
      title: 'Projet',
      items: [{ id: '', name: 'Sans projet' }, ...open].map(({ id, name }) => ({
        label: name,
        isCurrent: id === task.projectId,
        run: () => {
          placeIn(task, id)
        }
      }))
    })
  }
  if (aims.length > 0) {
    sections.push({
      title: 'Objectif de la semaine',
      items: [{ id: null, text: 'Aucun' }, ...aims].map(({ id, text }) => ({
        label: text,
        isCurrent: id === task.goalId,
        run: () => {
          if (id !== task.goalId) void edit(task.id, { goalId: id })
        }
      }))
    })
  }
  const remove = (): void => {
    taskActions.remove(task)
  }
  sections.push({ items: [{ label: 'Supprimer', run: remove }] })
  menu.open(sections, event, from)
}

function placeIn(task: Task, projectId: ProjectId): void {
  if (projectId === task.projectId) return
  const project = projectOf(projectId)
  const text = project ? `Posé dans ${project.name}` : 'Posé sans projet'
  void edit(task.id, { projectId }, text)
}

const goalActions: GoalRowActions = {
  state: () => state,
  check: (goal, ring) => {
    if (!goal.isDone) {
      puff(air, ring, 'var(--color-accent)', GOAL_STARS)
      sky.gust()
    }
    void edit(goal.id, { isDone: !goal.isDone })
  },
  write: writeItem,
  remove: ({ id }) => {
    removeItem(id, 'Objectif supprimé')
  },
  openMenu: (goal, event, from, write) => {
    const remove = (): void => {
      goalActions.remove(goal)
    }
    const items = [
      { label: 'Modifier', run: write },
      { label: 'Supprimer', run: remove }
    ]
    menu.open([{ items }], event, from)
  }
}

const projectActions: ProjectRowActions = {
  state: () => state,
  open: ({ id }) => {
    show({ kind: 'project', id })
  },
  openMenu: openProjectMenu
}

const goals = setupRows(find(HTMLElement, 'goals'), (goal: Goal) =>
  createDayGoal(goal, goalActions)
)
const dayRows = setupRows(
  find(HTMLElement, 'day-rows'),
  (task: Task) => createTaskRow(task, taskActions, 'day'),
  [dayAdd]
)
const pageRows = setupRows(
  find(HTMLElement, 'page-rows'),
  (task: Task) => createTaskRow(task, taskActions, 'project'),
  [pageAdd]
)
const weekGoals = setupRows(find(HTMLElement, 'week-goals'), (goal: Goal) =>
  createWeekGoal(goal, goalActions)
)
const projectRows = setupRows(find(HTMLElement, 'projects'), (project: Project) =>
  createProjectRow(project, projectActions)
)
const isCurrentProject = ({ id }: Project): boolean => view.kind === 'project' && view.id === id
const setupEntries = (name: string): Rows<Project> =>
  setupRows(find(HTMLElement, name), (project: Project) =>
    createProjectEntry(project, projectActions, isCurrentProject)
  )
const railProjects = setupEntries('rail-projects')
const railFinished = setupEntries('rail-finished')
const week = setupTasksWeek(find(HTMLElement, 'week'), find(HTMLElement, 'week-name'), (day) => {
  show({ kind: 'day', day })
})

// ----- L'affichage -----

// À faire d'abord ; ce qu'on vient de cocher n'a pas encore bougé.
function sorted(tasks: readonly Task[]): Task[] {
  const isDown = ({ id, isDone }: Task): boolean => isDone && !fresh.has(id)
  return [...tasks.filter((task) => !isDown(task)), ...tasks.filter(isDown)]
}

function countLabel(tasks: readonly Task[]): string {
  const done = tasks.filter(({ isDone }) => isDone).length
  return `${String(done)} sur ${String(tasks.length)}`
}

function describeDay(left: number, total: number): string {
  if (left === 0) return total > 0 ? 'Tout est fait.' : 'Rien de prévu.'
  return left === 1 ? 'Encore une chose à faire.' : `${String(left)} choses à faire, à ton rythme.`
}

function renderDay(day: Day, isStill: boolean): void {
  const { today } = state
  const isToday = day === today
  const tasks = tasksOfDay(state, day)
  const left = tasks.filter(({ isDone }) => !isDone).length
  const isAllDone = isToday && tasks.length > 0 && left === 0
  setText(find(HTMLElement, 'day-title'), dayTitle(day, today))
  setText(find(HTMLElement, 'day-sub'), describeDay(left, tasks.length))

  const dayGoals = state.goals.filter((goal) => goal.scope === 'day' && goal.day === day)
  goalsSection.hidden = !isToday && dayGoals.length === 0
  goalHint.hidden = !isToday || dayGoals.length > 0
  goals.sync(dayGoals, isStill)

  setText(dayHeading, isToday ? 'Tâches du jour' : 'Tâches')
  setText(find(HTMLElement, 'day-count'), tasks.length === 0 ? '' : countLabel(tasks))
  // Un jour passé ne se prépare plus.
  dayAdd.hidden = day < today
  dayRows.sync(sorted(tasks), isStill)
  const [title = '', text = ''] = isAllDone
    ? ['Plus rien. Respire.', 'Le reste peut attendre.']
    : isToday
      ? ['La journée est à toi.', 'Rien ne presse.']
      : day < today
        ? ['Rien ce jour-là.', 'Il est passé, tout doucement.']
        : ['Rien ce jour-là.', 'Glisse une tâche sur ce jour pour l’y poser.']
  setText(find(HTMLElement, 'empty-title'), title)
  setText(find(HTMLElement, 'empty-text'), text)
  empty.hidden = left > 0 || !state.isReady
  sky.part(isAllDone)

  week.update(monday, day, state, openTasks(state))
  const aims = state.goals.filter((goal) => goal.scope === 'week' && goal.day === monday)
  weekGoalHint.hidden = aims.length > 0
  weekGoals.sync(aims, isStill)
  const projects = state.projects.filter(({ isFinished }) => !isFinished)
  find(HTMLElement, 'project-hint').hidden = projects.length > 0
  projectRows.sync(projects, isStill)
}

function renderPage(project: Project | null, isStill: boolean): void {
  const tasks = project
    ? state.tasks.filter(({ projectId }) => projectId === project.id)
    : openTasks(state).filter(({ id, day, isDone }) => day === null && (!isDone || fresh.has(id)))
  const left = tasks.filter(({ isDone }) => !isDone).length
  pageView.style.setProperty('--color-project', projectColor(state.projects, project?.id ?? null))
  setText(pageTitle, project?.name ?? 'Un jour')
  setText(
    pagePhrase,
    project
      ? project.phrase || (project.isFinished ? 'Projet terminé.' : 'Une phrase pour ce projet…')
      : 'Sans date, sans pression. Un clic sur «\u00a0Un jour\u00a0» lui en donne une.'
  )
  pagePhrase.classList.toggle('is-editable', project !== null && project.lock === null)
  pageMore.hidden = !project
  setText(find(HTMLElement, 'page-heading'), 'À faire')
  const count = project ? countLabel(tasks) : String(left)
  setText(find(HTMLElement, 'page-count'), left === 0 ? 'Rien en attente' : count)
  const lock = project?.lock ?? null
  pageLocked.hidden = lock === null
  setText(pageLocked, lock === null ? '' : LOCKS[lock])
  pageAdd.hidden = lock !== null || project?.isFinished === true
  pageRows.sync(sorted(tasks), isStill)
}

function renderRail(): void {
  const left = leftToday(state)
  const some = openTasks(state).filter(({ day, isDone }) => day === null && !isDone).length
  setText(todayCount, left === 0 ? '' : String(left))
  setText(someCount, some === 0 ? '' : String(some))
  const isToday = view.kind === 'day' && view.day === state.today
  goToday.classList.toggle('is-current', isToday)
  goSome.classList.toggle('is-current', view.kind === 'some')
  for (const [button, isCurrent] of [
    [goToday, isToday],
    [goSome, view.kind === 'some']
  ] as const) {
    if (isCurrent) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  }
  railProjects.sync(state.projects.filter(({ isFinished }) => !isFinished))
  const finished = state.projects.filter(({ isFinished }) => isFinished)
  finishedButton.hidden = finished.length === 0
  finishedButton.setAttribute('aria-expanded', String(isFinishedShown))
  setText(finishedCount, finished.length === 0 ? '' : String(finished.length))
  finishedList.hidden = finished.length === 0 || !isFinishedShown
  railFinished.sync(finished)
}

// isStill : une autre vue arrive, ses lignes sont déjà à leur place.
function render(isStill = false): void {
  welcome.hidden = state.isChosen
  if (!state.isChosen) {
    app.hidden = true
    sky.hide()
    welcomeSky ??= setupNoteSky(find(HTMLCanvasElement, 'welcome-sky'), api.windowControls)
    welcomeSky.show(new Date().getHours())
    return
  }
  welcomeSky?.hide()
  app.hidden = false
  problem.hidden = state.problem === null
  if (state.problem !== null) setText(problemText, PROBLEMS[state.problem])

  // Le projet affiché a disparu (supprimé, ou son fichier retiré).
  if (view.kind === 'project' && state.isReady && !projectOf(view.id)) {
    view = { kind: 'day', day: state.today }
    isStill = true
  }
  renderRail()
  const isDay = view.kind === 'day'
  dayView.hidden = !isDay
  pageView.hidden = isDay
  if (view.kind === 'day') {
    renderDay(view.day, isStill)
    sky.show()
  } else {
    sky.hide()
    renderPage(view.kind === 'project' ? (projectOf(view.id) ?? null) : null, isStill)
  }
}

function show(next: View): void {
  const isSame = JSON.stringify(next) === JSON.stringify(view)
  view = next
  if (next.kind === 'day') monday = weekOf(next.day)
  if (isSame) {
    render()
    return
  }
  scroller.scrollTop = 0
  render(true)
  // D'un jour à l'autre, ou d'un projet à l'autre, la vue se pose de nouveau.
  const moved =
    next.kind === 'day'
      ? dayView.querySelectorAll('.tasks-day__head, .tasks-day__main')
      : [pageView]
  for (const element of moved) replay(element)
}

// Rejoue l'entrée posée par la feuille de style.
function replay(element: Element): void {
  if (!(element instanceof HTMLElement)) return
  element.style.animationName = 'none'
  element.getBoundingClientRect()
  element.style.animationName = ''
}

function receive(next: TasksState): void {
  const { today, isReady } = state
  state = next
  for (const change of waiting) state = withPatch(state, change)
  // Minuit passé : la journée affichée était celle d'hier, elle suit.
  const isNewDay = next.today !== today
  if (isNewDay && view.kind === 'day' && view.day === today) {
    view = { kind: 'day', day: next.today }
    monday = weekOf(next.today)
  }
  render(!isReady)
}

// ----- Les projets -----

function createProject(): void {
  const options = {
    value: '',
    label: 'Nom du projet',
    maxLength: MAX_PROJECT_NAME_LENGTH,
    placeholder: 'Nom du projet',
    className: 'tasks-field--project'
  }
  editInPlace(projectDraft, options, (name) => {
    if (name === null) return
    void ask(api.createProject(name)).then(async (result) => {
      if (!settle(result) || !result.ok) return
      receive(await api.getState())
      if (!projectOf(result.id)) return
      show({ kind: 'project', id: result.id })
      pageInput.focus()
    })
  })
}

function renameProject(project: Project): void {
  const options = {
    value: project.name,
    label: 'Nom du projet',
    maxLength: MAX_PROJECT_NAME_LENGTH,
    className: 'tasks-title tasks-title--project'
  }
  editInPlace(pageTitle, options, (name) => {
    if (name === null || name === project.name) return
    void ask(api.renameProject(project.id, name)).then((result) => settle(result))
  })
}

function writePhrase(project: Project): void {
  const options = {
    value: project.phrase,
    label: 'Phrase du projet',
    maxLength: MAX_PHRASE_LENGTH,
    placeholder: 'Une phrase pour ce projet…',
    className: 'tasks-page__phrase'
  }
  editInPlace(pagePhrase, options, (phrase) => {
    if (phrase === null || phrase === project.phrase) return
    void ask(api.setPhrase(project.id, phrase)).then((result) => settle(result))
  })
}

function finishProject({ id, name }: Project, isFinished: boolean): void {
  if (isFinished) {
    puff(air, pageView.hidden ? goToday : pageTitle, projectColor(state.projects, id), GOAL_STARS)
  }
  void ask(api.finishProject(id, isFinished)).then((result) => {
    const isDone = settle(result, isFinished ? `${name}, c’est terminé.` : `${name} reprend.`)
    if (isDone && isFinished && view.kind === 'project' && view.id === id) {
      show({ kind: 'day', day: state.today })
    }
  })
}

function openProjectMenu(project: Project, event: MouseEvent, from: HTMLElement): void {
  // Renommer et écrire la phrase se font sur la page du projet.
  const onPage = (run: (project: Project) => void) => (): void => {
    show({ kind: 'project', id: project.id })
    run(project)
  }
  const write = [
    { label: 'Renommer', run: onPage(renameProject) },
    {
      label: project.phrase ? 'Modifier la phrase' : 'Ajouter une phrase',
      run: onPage(writePhrase)
    }
  ]
  const finish = {
    label: project.isFinished ? 'Reprendre le projet' : 'Terminer le projet',
    run: () => {
      finishProject(project, !project.isFinished)
    }
  }
  const remove = {
    label: 'Supprimer',
    isApart: true,
    run: () => {
      void ask(api.removeProject(project.id)).then((result) => settle(result, 'Projet supprimé'))
    }
  }
  menu.open([{ items: project.lock === null ? [...write, finish, remove] : [remove] }], event, from)
}

function shownProject(): Project | undefined {
  return view.kind === 'project' ? projectOf(view.id) : undefined
}

pageTitle.addEventListener('dblclick', () => {
  const project = shownProject()
  if (project?.lock === null) renameProject(project)
})
pagePhrase.addEventListener('click', () => {
  const project = shownProject()
  if (project?.lock === null) writePhrase(project)
})
pageMore.addEventListener('click', (event) => {
  const project = shownProject()
  if (project) openProjectMenu(project, event, pageMore)
})

// ----- Ajouter -----

function setupAdd(input: HTMLInputElement, place: () => { day: Day | null; projectId: ProjectId }) {
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return
    if (event.key === 'Escape') input.blur()
    if (event.key !== 'Enter' || input.value.trim() === '') return
    event.preventDefault()
    const line = input.value
    const phrase = readPhrase(line, state.today, state.projects)
    const here = place()
    const day = phrase.day ?? here.day
    const projectId = phrase.projectId ?? here.projectId
    input.value = ''
    void ask(api.add({ text: phrase.text, day, projectId })).then((result) => {
      // Rangée ailleurs que sous les yeux : on dit où.
      const isAway =
        (view.kind === 'day' && day !== here.day) ||
        (view.kind === 'some' && day !== null) ||
        (view.kind === 'project' && projectId !== here.projectId)
      const project = projectOf(projectId)
      const label =
        view.kind === 'project' && project
          ? `Posé dans ${project.name}`
          : placedLabel(day, state.today)
      const isAdded = settle(result, isAway ? label : '')
      if (!isAdded && input.value === '') input.value = line
    })
  })
}

setupAdd(dayInput, () => ({ day: view.kind === 'day' ? view.day : null, projectId: '' }))
setupAdd(pageInput, () => ({ day: null, projectId: view.kind === 'project' ? view.id : '' }))

function writeGoal(draft: HTMLElement, hint: HTMLElement, scope: Goal['scope']): void {
  const day = scope === 'week' ? monday : view.kind === 'day' ? view.day : state.today
  const options = {
    value: '',
    label: scope === 'week' ? 'Objectif de la semaine' : 'Objectif du jour',
    maxLength: MAX_TASK_LENGTH,
    placeholder: scope === 'week' ? 'Un cap pour la semaine' : 'Ce qui compte aujourd’hui',
    className: scope === 'week' ? 'tasks-field--aim' : 'tasks-field--goal'
  }
  hint.hidden = true
  editInPlace(draft, options, (text) => {
    if (text === null) {
      render()
      return
    }
    void ask(api.addGoal({ text, scope, day })).then((result) => {
      if (!settle(result)) render()
    })
  })
}

for (const button of [find(HTMLElement, 'new-goal'), goalHint]) {
  button.addEventListener('click', () => {
    writeGoal(goalDraft, goalHint, 'day')
  })
}
for (const button of [find(HTMLElement, 'new-week-goal'), weekGoalHint]) {
  button.addEventListener('click', () => {
    writeGoal(weekGoalDraft, weekGoalHint, 'week')
  })
}
for (const button of document.querySelectorAll('[data-new-project]')) {
  button.addEventListener('click', createProject)
}

// ----- Aller d'une vue à l'autre -----

goToday.addEventListener('click', () => {
  show({ kind: 'day', day: state.today })
})
goSome.addEventListener('click', () => {
  show({ kind: 'some' })
})
finishedButton.addEventListener('click', () => {
  isFinishedShown = !isFinishedShown
  render()
})

function turnWeek(next: Day): void {
  monday = next
  render(true)
}
find(HTMLElement, 'week-before').addEventListener('click', () => {
  turnWeek(addDays(monday, -7))
})
find(HTMLElement, 'week-after').addEventListener('click', () => {
  turnWeek(addDays(monday, 7))
})
find(HTMLElement, 'week-name').addEventListener('click', () => {
  turnWeek(weekOf(state.today))
})

// ↑ et ↓ passent d'une ligne à l'autre ; ↓ après la dernière va à la ligne d'ajout.
for (const [name, input] of [
  ['day-rows', dayInput],
  ['page-rows', pageInput]
] as const) {
  const list = find(HTMLElement, name)
  const checks = (): HTMLElement[] => [
    ...list.querySelectorAll<HTMLElement>('.task:not(.is-leaving) .task__check')
  ]
  list.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement) return
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    const row = event.target instanceof Element ? event.target.closest('.task') : null
    if (step === undefined || !row) return
    const all = checks()
    const index = all.findIndex((check) => row.contains(check)) + step
    if (index >= 0) (all[index] ?? input).focus()
    event.preventDefault()
  })
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp') return
    checks().at(-1)?.focus()
    event.preventDefault()
  })
}

setupTasksDrag((id, target) => {
  const task = state.tasks.find((item) => item.id === id)
  if (!task) return
  if (target.kind === 'day') moveTask(task, target.day)
  else if (target.kind === 'project') placeIn(task, target.id)
  else if (target.id !== task.goalId) {
    const goal = state.goals.find((item) => item.id === target.id)
    void edit(id, { goalId: target.id }, goal ? `Compte pour «\u00a0${goal.text}\u00a0»` : '')
  }
})

for (const button of document.querySelectorAll('[data-choose-folder]')) {
  button.addEventListener('click', () => {
    api.chooseFolder()
  })
}

api.onRequest(() => {
  if (!state.isChosen) return
  show({ kind: 'day', day: state.today })
  dayInput.focus()
})
api.onStateChange(receive)
void api.getState().then((first) => {
  view = { kind: 'day', day: first.today }
  monday = weekOf(first.today)
  receive(first)
})
