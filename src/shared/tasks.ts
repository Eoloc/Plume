// Tâches (PLU-135) : types et contrat entre la page plume://tasks
// (src/renderer/tasks.ts, son preload src/preload/tasks.ts) et le main
// (src/main/tasks/), avec les règles communes aux deux : ce qui est à faire un
// jour donné, ce qui a suivi depuis hier. La page ne connaît que des
// identifiants, jamais un chemin : le main seul lit et écrit les fichiers.

import type { WindowState } from './ipc'
import { addDays, daysBetween, isDay, isMonday, weekOf, type Day } from './tasks-days.ts'

export type TaskId = string
// Projet d'une tâche ; '' : « Sans projet ».
export type ProjectId = string

export const MAX_TASK_LENGTH = 500
export const MAX_PROJECT_NAME_LENGTH = 80
export const MAX_PHRASE_LENGTH = 200
// Teintes des projets (--color-notes-folder-0 à 3).
export const PROJECT_COLORS = 4

export interface Task {
  id: TaskId
  text: string
  isDone: boolean
  // Jour écrit dans le fichier, null : « un jour ». Une tâche pas faite reste
  // à son jour d'origine : c'est l'affichage qui la fait suivre (shownDay).
  day: Day | null
  projectId: ProjectId
  // Objectif de la semaine qui la regroupe.
  goalId: TaskId | null
}

export interface Goal {
  id: TaskId
  text: string
  isDone: boolean
  // D'un jour, ou de la semaine qui commence ce lundi.
  scope: 'day' | 'week'
  day: Day
}

// Pourquoi un fichier ne se modifie pas : trop gros, pas en UTF-8, ou encore
// dans le nuage (OneDrive, iCloud Drive).
export type TaskFileLock = 'size' | 'encoding' | 'cloud'

export interface Project {
  id: ProjectId
  name: string
  // Une phrase, sous son nom.
  phrase: string
  // De 0 à PROJECT_COLORS - 1.
  color: number
  isFinished: boolean
  lock: TaskFileLock | null
}

export type TasksProblem = 'missing' | 'readOnly'

export interface TasksState {
  // Faux tant qu'aucun dossier n'est choisi (première ouverture).
  isChosen: boolean
  // Faux pendant la première lecture du dossier.
  isReady: boolean
  problem: TasksProblem | null
  // Le jour qu'il est ici : il change à minuit sans que rien ne soit écrit.
  today: Day
  // Du plus ancien au plus récent.
  projects: Project[]
  // Dans l'ordre des fichiers.
  tasks: Task[]
  goals: Goal[]
}

export interface NewTask {
  text: string
  day: Day | null
  projectId: ProjectId
}

export interface NewGoal {
  text: string
  scope: Goal['scope']
  day: Day
}

// Ce qui change dans une tâche ou un objectif. base : le texte dont la page est
// partie ; s'il a changé ailleurs entre-temps, les deux sont gardés.
export interface TaskPatch {
  text?: { value: string; base: string }
  isDone?: boolean
  day?: Day | null
  projectId?: ProjectId
  goalId?: TaskId | null
}

// Réponse à une action : de quoi l'annuler (undo), ou pourquoi elle n'a pas eu lieu.
export type TasksResult =
  | { ok: true; id: string; undoId: number | null }
  | { ok: false; reason: 'exists' | 'name' | 'failed' }

// Demande du main à la page : « Nouvelle tâche » (palette).
export type TasksRequest = 'new'

export interface TasksApi {
  getState: () => Promise<TasksState>
  onStateChange: (listener: (state: TasksState) => void) => () => void
  // Ouvre le choix d'un dossier du système.
  chooseFolder: () => void
  add: (task: NewTask) => Promise<TasksResult>
  addGoal: (goal: NewGoal) => Promise<TasksResult>
  // Une tâche ou un objectif.
  edit: (id: TaskId, patch: TaskPatch) => Promise<TasksResult>
  remove: (id: TaskId) => Promise<TasksResult>
  createProject: (name: string) => Promise<TasksResult>
  renameProject: (id: ProjectId, name: string) => Promise<TasksResult>
  setPhrase: (id: ProjectId, phrase: string) => Promise<TasksResult>
  finishProject: (id: ProjectId, isFinished: boolean) => Promise<TasksResult>
  // Son fichier part à la corbeille, avec ses tâches.
  removeProject: (id: ProjectId) => Promise<TasksResult>
  undo: (undoId: number) => Promise<boolean>
  onRequest: (listener: (request: TasksRequest) => void) => () => void
  // État de la fenêtre : le ciel ne bouge que si on le regarde.
  windowControls: {
    getState: () => Promise<WindowState>
    onStateChange: (listener: (state: WindowState) => void) => () => void
  }
}

// ----- Ce que la page envoie, vérifié par le main -----

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

export function isTaskId(value: unknown): value is TaskId {
  return typeof value === 'string' && /^[\w-]{1,64}$/.test(value)
}

export function isProjectId(value: unknown): value is ProjectId {
  return value === '' || isTaskId(value)
}

export function isProjectName(value: unknown): value is string {
  return isText(value, MAX_PROJECT_NAME_LENGTH)
}

export function isPhrase(value: unknown): value is string {
  return isText(value, MAX_PHRASE_LENGTH)
}

export function isNewTask(value: unknown): value is NewTask {
  if (!isObject(value)) return false
  const { text, day, projectId } = value
  return isText(text, MAX_TASK_LENGTH) && (day === null || isDay(day)) && isProjectId(projectId)
}

export function isNewGoal(value: unknown): value is NewGoal {
  if (!isObject(value)) return false
  const { text, scope, day } = value
  return (
    isText(text, MAX_TASK_LENGTH) &&
    isDay(day) &&
    (scope === 'day' || (scope === 'week' && isMonday(day)))
  )
}

export function isTaskPatch(value: unknown): value is TaskPatch {
  if (!isObject(value)) return false
  const { text, isDone, day, projectId, goalId } = value
  const isTextChange =
    isObject(text) && isText(text.value, MAX_TASK_LENGTH) && typeof text.base === 'string'
  return (
    (text === undefined || isTextChange) &&
    (isDone === undefined || typeof isDone === 'boolean') &&
    (day === undefined || day === null || isDay(day)) &&
    (projectId === undefined || isProjectId(projectId)) &&
    (goalId === undefined || goalId === null || isTaskId(goalId))
  )
}

// ----- Ce qui est à faire, et quand -----

type Dated = Pick<Task, 'day' | 'isDone'>

// Jour où une tâche se montre : pas faite, elle suit jusqu'à aujourd'hui.
export function shownDay({ day, isDone }: Dated, today: Day): Day | null {
  return day !== null && !isDone && day < today ? today : day
}

// Écrit doucement à côté d'une tâche qui a suivi. Jamais un nombre de jours.
export function sinceLabel(task: Dated, today: Day, weekday: (day: Day) => string): string {
  const { day, isDone } = task
  if (day === null || isDone || day >= today) return ''
  const days = daysBetween(day, today)
  if (days === 1) return 'depuis hier'
  return days < 7 ? `depuis ${weekday(day)}` : 'depuis un moment'
}

type Shown = Pick<TasksState, 'tasks' | 'projects' | 'today'>

// Tâches en cours : celles d'un projet terminé ne sont plus à faire.
export function openTasks({ tasks, projects }: Shown): Task[] {
  const finished = new Set(projects.filter(({ isFinished }) => isFinished).map(({ id }) => id))
  return tasks.filter(({ isDone, projectId }) => isDone || !finished.has(projectId))
}

export function tasksOfDay(state: Shown, day: Day): Task[] {
  return openTasks(state).filter((task) => shownDay(task, state.today) === day)
}

// Le nombre de la bulle Apps, et de la colonne de gauche.
export function leftToday(state: Shown): number {
  return tasksOfDay(state, state.today).filter(({ isDone }) => !isDone).length
}

// Prochaine tâche d'un projet : la plus proche, puis celles sans date.
export function nextTask(tasks: readonly Task[], projectId: ProjectId): Task | null {
  let next: Task | null = null
  for (const task of tasks) {
    if (task.projectId !== projectId || task.isDone) continue
    if (next === null || (task.day ?? '9') < (next.day ?? '9')) next = task
  }
  return next
}

export interface GoalProgress {
  done: number
  total: number
}

// Avancement d'un objectif de la semaine. Sans tâche, il se coche lui-même.
export function goalProgress(goal: Goal, tasks: readonly Task[]): GoalProgress {
  const all = tasks.filter(({ goalId }) => goalId === goal.id)
  if (all.length === 0) return { done: goal.isDone ? 1 : 0, total: 0 }
  return { done: all.filter(({ isDone }) => isDone).length, total: all.length }
}

// Objectifs où ranger une tâche : ceux de sa semaine, ou de celle-ci.
export function goalsForTask(goals: readonly Goal[], task: Dated, today: Day): Goal[] {
  const week = weekOf(shownDay(task, today) ?? today)
  return goals.filter((goal) => goal.scope === 'week' && goal.day === week)
}

export function weekDays(monday: Day): Day[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}
