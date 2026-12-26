// Tâches (PLU-135) : ce que la page plume://tasks peut demander, le nombre de
// la bulle Apps, et le jour qui change. Le travail sur les fichiers est dans
// store.ts ; ici, ce qui touche à Electron : messages vérifiés, corbeille,
// minuit, fermeture.
//
// Les tâches sont communes à tous les profils et à tous les espaces, comme les
// notes. Pas de Tâches dans une fenêtre privée (src/main/tabs.ts, showApp).

import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, powerMonitor, shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc'
import {
  isNewGoal,
  isNewTask,
  isPhrase,
  isProjectId,
  isProjectName,
  isTaskId,
  isTaskPatch,
  leftToday,
  type TasksRequest,
  type TasksResult,
  type TasksState
} from '../../shared/tasks'
import { localDay, untilTomorrow } from '../../shared/tasks-days'
import { chooseAppsFolder, onAppsFolderChange } from '../apps-folder'
import { appWindowFromEvent, sendToAppPages, sendToInterfaces, windowFromEvent } from '../ipc-guard'
import { getSettings } from '../settings'
import { getTabManager } from '../tabs'
import { TaskStore } from './store'

const RESCUE_FILE = 'tasks-rescue.json'
// Plusieurs changements d'affilée (lecture du dossier) : un seul envoi.
const NOTIFY_DELAY_MS = 30
// L'horloge de l'ordinateur peut changer : le jour est revu au moins une fois
// par heure.
const MAX_DAY_WAIT_MS = 60 * 60 * 1000

const FAILED: TasksResult = { ok: false, reason: 'failed' }

let store: TaskStore | null = null
let notifyTimer: NodeJS.Timeout | null = null
let dayTimer: NodeJS.Timeout | null = null
let today = ''
// Dernier nombre envoyé à la bulle.
let sentLeft = 0
// Pages qui écoutent, et demandes arrivées avant.
const readyPages = new WeakSet<Electron.WebContents>()
const waitingRequests = new WeakMap<Electron.WebContents, TasksRequest>()

// Tâches du dossier choisi, lues à leur première utilisation (la page, ou le
// nombre de la bulle). null tant qu'aucun dossier n'est choisi.
function getStore(): TaskStore | null {
  const { appsFolder } = getSettings()
  if (appsFolder === '') return null
  if (!store) {
    store = new TaskStore({
      root: appsFolder,
      rescuePath: join(app.getPath('userData'), RESCUE_FILE),
      trash: (path) => shell.trashItem(path),
      onChange: notifySoon
    })
    void store.refresh()
    checkDay()
  }
  return store
}

function tasksState(): TasksState {
  return (
    getStore()?.getState() ?? {
      isChosen: false,
      isReady: true,
      problem: null,
      today: localDay(Date.now()),
      projects: [],
      tasks: [],
      goals: []
    }
  )
}

function notifySoon(): void {
  notifyTimer ??= setTimeout(() => {
    notifyTimer = null
    const state = tasksState()
    sendToAppPages('tasks', IPC_CHANNELS.tasksStateChanged, state)
    const left = leftToday(state)
    if (left === sentLeft) return
    sentLeft = left
    for (const window of BrowserWindow.getAllWindows()) {
      sendToInterfaces(window, IPC_CHANNELS.tasksLeftChanged, left)
    }
  }, NOTIFY_DELAY_MS)
}

// Le jour change à minuit, Plume ouvert, ou pendant la veille de l'ordinateur.
function checkDay(): void {
  if (!store) return
  const now = Date.now()
  const day = localDay(now)
  if (day !== today) {
    today = day
    notifySoon()
  }
  if (dayTimer !== null) clearTimeout(dayTimer)
  // Une seconde de plus : un minuteur peut sonner un peu trop tôt.
  dayTimer = setTimeout(checkDay, Math.min(untilTomorrow(now) + 1000, MAX_DAY_WAIT_MS))
  dayTimer.unref()
}

// « Nouvelle tâche » : affiche Tâches, le clavier dans la ligne d'ajout.
export function openNewTask(window: Electron.BrowserWindow): void {
  const page = getTabManager(window)?.showApp('tasks') ?? null
  if (!page) return
  if (readyPages.has(page)) page.send(IPC_CHANNELS.tasksRequest, 'new')
  else waitingRequests.set(page, 'new')
}

// Ce que demande la page, une fois l'émetteur vérifié.
function handle(
  channel: string,
  run: (tasks: TaskStore, ...args: unknown[]) => TasksResult | Promise<TasksResult>
): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!appWindowFromEvent('tasks', event)) throw new Error('Émetteur IPC non autorisé')
    const tasks = getStore()
    return tasks ? run(tasks, ...args) : FAILED
  })
}

function closeStore(): void {
  store?.dispose()
  store = null
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupTasks(): void {
  ipcMain.handle(IPC_CHANNELS.tasksGetState, (event) => {
    if (!appWindowFromEvent('tasks', event)) throw new Error('Émetteur IPC non autorisé')
    const page = event.sender
    readyPages.add(page)
    const waiting = waitingRequests.get(page)
    waitingRequests.delete(page)
    if (waiting) {
      setImmediate(() => {
        if (!page.isDestroyed()) page.send(IPC_CHANNELS.tasksRequest, waiting)
      })
    }
    // Les fichiers ont pu changer pendant que la page n'était pas là.
    void getStore()?.refresh()
    return tasksState()
  })
  ipcMain.on(IPC_CHANNELS.tasksChooseFolder, (event) => {
    const window = appWindowFromEvent('tasks', event)
    if (window) void chooseAppsFolder(window)
  })
  // Bulle du bouton Apps : lues à sa première ouverture, jamais au démarrage.
  ipcMain.handle(IPC_CHANNELS.tasksGetLeft, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    sentLeft = leftToday(tasksState())
    return sentLeft
  })
  handle(IPC_CHANNELS.tasksAdd, (tasks, task) => (isNewTask(task) ? tasks.add(task) : FAILED))
  handle(IPC_CHANNELS.tasksAddGoal, (tasks, goal) =>
    isNewGoal(goal) ? tasks.addGoal(goal) : FAILED
  )
  handle(IPC_CHANNELS.tasksEdit, (tasks, id, patch) =>
    isTaskId(id) && isTaskPatch(patch) ? tasks.edit(id, patch) : FAILED
  )
  handle(IPC_CHANNELS.tasksRemove, (tasks, id) => (isTaskId(id) ? tasks.remove(id) : FAILED))
  handle(IPC_CHANNELS.tasksCreateProject, (tasks, name) =>
    isProjectName(name) ? tasks.createProject(name) : FAILED
  )
  handle(IPC_CHANNELS.tasksRenameProject, (tasks, id, name) =>
    isProjectId(id) && isProjectName(name) ? tasks.renameProject(id, name) : FAILED
  )
  handle(IPC_CHANNELS.tasksSetPhrase, (tasks, id, phrase) =>
    isProjectId(id) && isPhrase(phrase) ? tasks.setPhrase(id, phrase) : FAILED
  )
  handle(IPC_CHANNELS.tasksFinishProject, (tasks, id, isFinished) =>
    isProjectId(id) && typeof isFinished === 'boolean'
      ? tasks.finishProject(id, isFinished)
      : FAILED
  )
  handle(IPC_CHANNELS.tasksRemoveProject, (tasks, id) =>
    isProjectId(id) ? tasks.removeProject(id) : FAILED
  )
  ipcMain.handle(IPC_CHANNELS.tasksUndo, (event, id: unknown) => {
    if (!appWindowFromEvent('tasks', event)) throw new Error('Émetteur IPC non autorisé')
    return Number.isSafeInteger(id) && (getStore()?.undo(id as number) ?? false)
  })

  onAppsFolderChange(closeStore, notifySoon)
  powerMonitor.on('resume', checkDay)
  app.on('browser-window-focus', checkDay)
  // Ce qui n'a pas encore pu être écrit l'est, si possible, avant de fermer.
  app.on('browser-window-created', (_event, window) => {
    window.on('close', () => store?.flush())
    // Extinction de Windows : will-quit n'est pas émis.
    window.on('session-end', () => store?.flush())
  })
  app.on('will-quit', closeStore)
}
