// Tâches d'un dossier choisi (PLU-135) : un fichier Markdown par projet, plus
// « Sans projet.md » et « Objectifs.md ». Les fichiers font foi, comme dans
// Notes (src/main/notes/store.ts), avec les mêmes règles : écriture sûre,
// changement venu d'ailleurs, rien de perdu.
//
// Ici, rien n'est tapé longtemps : chaque action est un petit changement
// (task-file.ts), écrit tout de suite. Si le fichier a changé ailleurs entre-
// temps, il est relu et le changement est refait dessus, sur sa ligne à lui.
// S'il ne peut pas être écrit, il attend, y compris dans un fichier de secours
// de Plume, et recommence.
//
// Sans Electron (corbeille et dossier de données reçus en options), testé par
// store.test.ts.

import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, statSync, watch } from 'node:fs'
import { join } from 'node:path'
import {
  PROJECT_COLORS,
  type Goal,
  type NewGoal,
  type NewTask,
  type Project,
  type ProjectId,
  type Task,
  type TaskFileLock,
  type TaskId,
  type TaskPatch,
  type TasksProblem,
  type TasksResult,
  type TasksState
} from '../../shared/tasks.ts'
import { localDay, type Day } from '../../shared/tasks-days.ts'
import { fileNameFor, headerTitleFor, nameKey, noteNameOf, titleOf } from '../notes/file-names.ts'
import { localIso } from '../notes/header.ts'
import {
  checkedFile,
  checkedFolder,
  eachLimit,
  errorCode,
  hashOf,
  isPlainName,
  isRemoteFile,
  readNote,
  readNoteNow,
  readTree,
  TASKS_FOLDER,
  writeAtomic,
  type FoundFile,
  type FoundTree
} from '../notes/note-files.ts'
import {
  applyChange,
  EMPTY_FILE,
  headerField,
  keepIds,
  keyOf,
  newTaskRaw,
  phraseOf,
  readTaskFile,
  tasksOf,
  writeTaskFile,
  type FileChange,
  type TaskChange,
  type TaskFile,
  type TaskLine
} from './task-file.ts'

const RETRY_DELAY_MS = 3000
const WATCH_DELAY_MS = 250
// Dossier non surveillé (disque réseau, dossier disparu) : relu de temps en temps.
const POLL_DELAY_MS = 15_000
const CLOUD_RETRY_MS = 60_000
const MAX_UNDO = 20

const NO_PROJECT = 'Sans projet.md'
const GOALS = 'Objectifs.md'
const RESERVED = new Set([NO_PROJECT, GOALS].map(nameKey))

const FAILED: TasksResult = { ok: false, reason: 'failed' }

interface TaskRecord {
  id: ProjectId
  // Nom exact du fichier.
  filename: string
  // 0 tant que le fichier n'existe pas.
  mtime: number
  size: number
  birthtime: number
  lock: TaskFileLock | null
  // Le fichier tel qu'il est sur le disque, puis avec ce qui reste à écrire.
  disk: TaskFile
  file: TaskFile
  pending: FileChange[]
}

interface RescuedChanges {
  root: string
  filename: string
  changes: FileChange[]
}

export interface TaskStoreOptions {
  // Dossier choisi, qui contient « Tâches ».
  root: string
  // Fichier de secours, dans les données de Plume.
  rescuePath: string
  trash: (path: string) => Promise<void>
  onChange: () => void
  now?: () => number
}

export class TaskStore {
  readonly #options: TaskStoreOptions
  readonly #now: () => number
  // Par nom de fichier (nameKey).
  readonly #records = new Map<string, TaskRecord>()
  // Jour d'avant d'une tâche cochée avec du retard : décochée, elle le reprend.
  readonly #daysBefore = new Map<TaskId, Day>()
  readonly #undo = new Map<number, () => boolean>()
  #undoCount = 0
  #isReady = false
  #isDisposed = false
  #problem: TasksProblem | null = null
  #failures = 0
  #scanning: Promise<void> | null = null
  #shouldScanAgain = false
  // Fichiers changés par Plume pendant une lecture du dossier.
  readonly #touched = new Set<string>()
  #watcher: ReturnType<typeof watch> | null = null
  // Dossier surveillé : recréé (une sauvegarde remise en place), Windows
  // continue de surveiller l'ancien sans rien dire.
  #watchedKey = ''
  #watchTimer: NodeJS.Timeout | null = null
  #retryTimer: NodeJS.Timeout | null = null
  readonly #pollTimer: NodeJS.Timeout
  #isReadingCloud = false
  #rescued: RescuedChanges[]

  constructor(options: TaskStoreOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
    this.#rescued = readRescue(options.rescuePath)
    this.#pollTimer = setInterval(() => {
      if (this.#watcher === null || this.#folderKey() !== this.#watchedKey) void this.refresh()
    }, POLL_DELAY_MS)
    this.#pollTimer.unref()
  }

  getState(): TasksState {
    const goalLines = tasksOf(this.#records.get(nameKey(GOALS))?.file ?? EMPTY_FILE)
    const goalIds = new Map(
      goalLines.flatMap(({ mark, id }) => (mark === null ? [] : [[mark, id]]))
    )
    const projects = this.#projects()
    return {
      isChosen: true,
      isReady: this.#isReady,
      problem: this.#problem,
      today: this.#today(),
      projects: projects.map((record) => this.#projectOf(record)),
      // Sans projet à la fin : une tâche ajoutée se pose au-dessus de la ligne
      // où elle vient d'être écrite.
      tasks: [...projects, this.#records.get(nameKey(NO_PROJECT))].flatMap((record) =>
        record === undefined
          ? []
          : tasksOf(record.file).map((line): Task => {
              const { id, text, isDone, day, mark } = line
              const goalId = mark === null ? null : (goalIds.get(mark) ?? null)
              return { id, text, isDone, day, projectId: record.id, goalId }
            })
      ),
      goals: goalLines.flatMap(({ id, text, isDone, day, week }): Goal[] => {
        const goalDay = week ?? day
        if (goalDay === null) return []
        return [{ id, text, isDone, scope: week === null ? 'day' : 'week', day: goalDay }]
      })
    }
  }

  // --- Tâches et objectifs ---

  add({ text, day, projectId }: NewTask): TasksResult {
    const filename = this.#fileOf(projectId)
    if (filename === null || text.trim() === '') return FAILED
    return this.#addLine(filename, newTaskRaw({ text, day }))
  }

  addGoal({ text, scope, day }: NewGoal): TasksResult {
    if (text.trim() === '') return FAILED
    const raw = newTaskRaw(scope === 'day' ? { text, day } : { text, week: day, mark: newMark() })
    return this.#addLine(GOALS, raw)
  }

  edit(id: TaskId, patch: TaskPatch): TasksResult {
    const found = this.#find(id)
    if (found === null) return FAILED
    const { record, line } = found
    const change = this.#changeOf(record, line, patch)
    if (change === null) return FAILED
    const key = keyOf(record.file, id)
    if (key === null) return FAILED
    const { text, isDone, day, mark } = line
    const from = record.id
    const hasChange = Object.keys(change).length > 0
    if (hasChange && !this.#change(record.filename, { kind: 'edit', id, key, change })) {
      return FAILED
    }
    const to = patch.projectId ?? from
    if (to !== from && !this.#move(id, to)) return FAILED
    return {
      ok: true,
      id,
      undoId: this.#canUndo(() => {
        const current = this.#find(id)
        if (current === null) return false
        if (current.record.id !== from) this.#move(id, from)
        const place = this.#find(id)
        const undoKey = place && keyOf(place.record.file, id)
        if (!place || !undoKey) return false
        return this.#change(place.record.filename, {
          kind: 'edit',
          id,
          key: undoKey,
          change: { text: { value: text, base: place.line.text }, isDone, day, mark }
        })
      })
    }
  }

  remove(id: TaskId): TasksResult {
    const found = this.#find(id)
    const key = found && keyOf(found.record.file, id)
    if (!found || !key) return FAILED
    const { filename, file } = found.record
    const index = file.lines.findIndex(({ task }) => task?.id === id)
    if (!this.#change(filename, { kind: 'remove', id, key })) return FAILED
    return {
      ok: true,
      id,
      undoId: this.#canUndo(() => this.#change(filename, { kind: 'add', id, raw: key.raw, index }))
    }
  }

  // --- Projets ---

  createProject(name: string): TasksResult {
    const checked = this.#checkName(name, null)
    if (!checked.ok) return checked.result
    const { filename, title } = checked
    const color = this.#freeColor()
    const values = {
      cree: localIso(this.#now()),
      couleur: String(color),
      titre: titleField(title, filename)
    }
    if (!this.#change(filename, { kind: 'header', values })) return FAILED
    return { ok: true, id: this.#records.get(nameKey(filename))?.id ?? '', undoId: null }
  }

  renameProject(id: ProjectId, name: string): TasksResult {
    const record = this.#projectById(id)
    if (record === null) return FAILED
    const checked = this.#checkName(name, record.filename)
    if (!checked.ok) return checked.result
    const { filename, title } = checked
    try {
      // Tout est écrit sous l'ancien nom avant de le changer.
      this.#write(record)
      if (filename !== record.filename) {
        renameSync(this.#pathOf(record.filename), this.#pathOf(filename))
        this.#touched.add(nameKey(record.filename))
        this.#touched.add(nameKey(filename))
        this.#records.delete(nameKey(record.filename))
        record.filename = filename
        this.#records.set(nameKey(filename), record)
      }
    } catch (error) {
      console.error('Plume : projet pas renommé', error)
      return FAILED
    }
    const titre = titleField(title, filename)
    if (titre !== headerRaw(record)) {
      this.#change(filename, { kind: 'header', values: { titre } })
    }
    this.#options.onChange()
    return { ok: true, id, undoId: null }
  }

  setPhrase(id: ProjectId, phrase: string): TasksResult {
    const record = this.#projectById(id)
    if (record === null) return FAILED
    if (phraseOf(record.file) === phrase.trim()) return { ok: true, id, undoId: null }
    const isDone = this.#change(record.filename, { kind: 'phrase', value: phrase })
    return isDone ? { ok: true, id, undoId: null } : FAILED
  }

  finishProject(id: ProjectId, isFinished: boolean): TasksResult {
    const record = this.#projectById(id)
    if (record === null) return FAILED
    const { filename } = record
    const finish = (isIt: boolean): boolean =>
      this.#change(filename, {
        kind: 'header',
        values: { termine: isIt ? this.#today() : null }
      })
    if (!finish(isFinished)) return FAILED
    return { ok: true, id, undoId: this.#canUndo(() => finish(!isFinished)) }
  }

  async removeProject(id: ProjectId): Promise<TasksResult> {
    const record = this.#projectById(id)
    if (record === null) return FAILED
    const { filename } = record
    const key = nameKey(filename)
    try {
      // Ce qui n'a pas pu être écrit ne part pas à la corbeille.
      this.#write(record)
      this.#records.delete(key)
      this.#touched.add(key)
      this.#options.onChange()
      await this.#options.trash(this.#pathOf(filename))
      this.#touched.add(key)
    } catch (error) {
      console.error('Plume : projet pas mis à la corbeille', error)
      this.#records.set(key, record)
      this.#options.onChange()
      return FAILED
    }
    // Un fichier jamais lu ne peut pas être récrit : il reste dans la corbeille.
    if (record.lock !== null) return { ok: true, id, undoId: null }
    return {
      ok: true,
      id,
      undoId: this.#canUndo(() => {
        if (this.#records.has(key) || existsSync(this.#pathOf(filename))) return false
        this.#records.set(key, { ...record, disk: EMPTY_FILE, mtime: 0, size: 0 })
        this.#save(filename)
        return true
      })
    }
  }

  undo(undoId: number): boolean {
    const action = this.#undo.get(undoId)
    this.#undo.delete(undoId)
    if (action === undefined) return false
    try {
      return action()
    } catch (error) {
      console.error('Plume : tâches, annulation impossible', error)
      return false
    } finally {
      this.#options.onChange()
    }
  }

  // --- Écriture ---

  // Tout de suite, avant de fermer.
  flush(): void {
    for (const { filename, pending } of [...this.#records.values()]) {
      if (pending.length > 0) this.#save(filename)
    }
  }

  dispose(): void {
    this.flush()
    this.#isDisposed = true
    this.#watcher?.close()
    this.#watcher = null
    clearInterval(this.#pollTimer)
    if (this.#watchTimer !== null) clearTimeout(this.#watchTimer)
    if (this.#retryTimer !== null) clearTimeout(this.#retryTimer)
  }

  // Fait ce changement, et l'écrit. Faux s'il n'a plus de sens.
  #change(filename: string, change: FileChange): boolean {
    const key = nameKey(filename)
    const known = this.#records.get(key)
    if (known?.lock === 'size' || known?.lock === 'encoding') return false
    const record = known ?? this.#newRecord(filename)
    const file = applyChange(record.file, change)
    if (file === null) return false
    record.file = file
    record.pending.push(change)
    this.#records.set(key, record)
    this.#save(filename)
    this.#options.onChange()
    return true
  }

  // Écrit ce qui attend dans ce fichier, ou recommencera.
  #save(filename: string): void {
    const record = this.#records.get(nameKey(filename))
    if (record === undefined) return
    try {
      this.#write(record)
    } catch (error) {
      this.#saveFailed(record, error)
      return
    }
    this.#dropRescued(record.filename)
    if (this.#failures === 0) return
    this.#failures = 0
    this.#problem = null
    this.#options.onChange()
    void this.refresh()
  }

  #write(record: TaskRecord): void {
    const { filename } = record
    checkedFolder(this.#options.root, '', true, TASKS_FOLDER)
    const path = this.#pathOf(filename)
    const stats = statSync(path, { throwIfNoEntry: false })
    if (stats === undefined) {
      if (record.mtime !== 0) this.#adopt(record, EMPTY_FILE)
    } else if (stats.mtimeMs !== record.mtime || stats.size !== record.size) {
      if (isRemoteFile(stats)) throw new Error('Le fichier est dans le nuage.')
      const content = readNoteNow(path)
      if ('lock' in content) throw new Error('Le fichier n’est plus lisible.')
      this.#adopt(record, readTaskFile(content.text))
      record.birthtime = birthOf(stats.birthtimeMs, stats.mtimeMs)
      record.lock = null
    }
    const text = writeTaskFile(record.file)
    this.#touched.add(nameKey(filename))
    // Supprimé ailleurs, et plus rien à y mettre.
    if (stats === undefined && text === '') {
      this.#records.delete(nameKey(filename))
      return
    }
    if (stats === undefined || text !== writeTaskFile(record.disk)) writeAtomic(path, text)
    const { mtimeMs, size } = statSync(path)
    Object.assign(record, { mtime: mtimeMs, size, disk: record.file, pending: [] })
    this.#startWatching()
  }

  // Le fichier a changé ailleurs : ce qui attend est refait dessus.
  #adopt(record: TaskRecord, fresh: TaskFile): void {
    record.disk = keepIds(record.disk, fresh)
    record.file = record.pending.reduce(
      (file, change) => applyChange(file, change) ?? file,
      record.disk
    )
  }

  #saveFailed(record: TaskRecord, error: unknown): void {
    this.#failures++
    console.error('Plume : tâches pas encore enregistrées', error)
    this.#rescue(record)
    const isMissing = !existsSync(this.#options.root)
    // Un premier refus vient souvent d'un antivirus ou de OneDrive, qui
    // tiennent le fichier un instant.
    if (isMissing || (this.#failures > 1 && record.lock !== 'cloud')) {
      this.#problem = isMissing ? 'missing' : 'readOnly'
      this.#options.onChange()
    }
    if (this.#isDisposed) return
    this.#retryTimer ??= setTimeout(() => {
      this.#retryTimer = null
      this.flush()
    }, RETRY_DELAY_MS)
  }

  // --- Lecture du dossier ---

  // Relit le dossier : seuls les fichiers dont la date ou la taille a changé
  // sont lus. Une seule lecture à la fois.
  refresh(): Promise<void> {
    if (this.#isDisposed) return Promise.resolve()
    if (this.#scanning !== null) {
      this.#shouldScanAgain = true
      return this.#scanning
    }
    this.#scanning = this.#scan().finally(() => {
      this.#scanning = null
      if (this.#shouldScanAgain) {
        this.#shouldScanAgain = false
        void this.refresh()
      }
    })
    return this.#scanning
  }

  async #scan(): Promise<void> {
    this.#touched.clear()
    let tree: FoundTree
    const read = new Map<FoundFile, TaskFile | TaskFileLock>()
    try {
      tree = await readTree(this.#options.root, TASKS_FOLDER)
      await eachLimit(tree.files, 8, async (file) => {
        const record = this.#records.get(nameKey(file.filename))
        const isSame = record?.mtime === file.mtime && record.size === file.size
        if (isSame && (record.lock !== 'cloud' || file.isRemote)) return
        if (file.isRemote) {
          read.set(file, 'cloud')
          return
        }
        try {
          read.set(file, await this.#read(file))
        } catch (error) {
          // Disparu entre-temps, ou pris par un autre programme : relu bientôt.
          if (errorCode(error) !== 'ENOENT') this.#watchSoon(RETRY_DELAY_MS)
        }
      })
    } catch (error) {
      if (this.#isDisposed) return
      // Dossier introuvable : les tâches déjà lues restent à l'écran.
      this.#problem = 'missing'
      this.#isReady = true
      this.#watcher?.close()
      this.#watcher = null
      if (errorCode(error) !== 'ENOENT') console.error('Plume : tâches illisibles', error)
      this.#options.onChange()
      return
    }
    if (this.#isClosed()) return
    const found = new Set(tree.files.map(({ filename }) => nameKey(filename)))
    for (const [key, { pending }] of this.#records) {
      if (!found.has(key) && !this.#touched.has(key) && pending.length === 0) {
        this.#records.delete(key)
      }
    }
    for (const [file, content] of read) {
      if (!this.#touched.has(nameKey(file.filename))) this.#take(file, content)
    }
    if (this.#problem === 'missing') this.#problem = null
    this.#replayRescued()
    this.#isReady = true
    this.#startWatching()
    this.#options.onChange()
    void this.#readCloud()
  }

  async #read(file: FoundFile): Promise<TaskFile | TaskFileLock> {
    const content = await readNote(this.#options.root, file, TASKS_FOLDER)
    return 'lock' in content ? content.lock : readTaskFile(content.text)
  }

  #take(file: FoundFile, content: TaskFile | TaskFileLock): void {
    const { filename, mtime, size, birthtime } = file
    const key = nameKey(filename)
    const record = this.#records.get(key) ?? this.#newRecord(filename)
    const isLocked = typeof content === 'string'
    this.#adopt(record, isLocked ? EMPTY_FILE : content)
    Object.assign(record, {
      filename,
      mtime,
      size,
      birthtime: birthOf(birthtime, mtime),
      lock: isLocked ? content : null
    })
    this.#records.set(key, record)
    if (record.pending.length > 0 && !isLocked) this.#save(filename)
  }

  // Fichiers du nuage : lus un par un, après les autres. Le système les
  // télécharge, sans rien bloquer ici.
  async #readCloud(): Promise<void> {
    if (this.#isReadingCloud) return
    this.#isReadingCloud = true
    for (const record of [...this.#records.values()]) {
      if (record.lock !== 'cloud') continue
      const { filename, mtime, size, birthtime } = record
      const file = { folder: '', filename, mtime, size, birthtime, isRemote: true }
      try {
        const content = await this.#read(file)
        // Renommé ou écrit pendant le téléchargement.
        if (this.#isClosed() || record.mtime !== mtime || record.filename !== filename) continue
        this.#take(file, content)
        this.#options.onChange()
      } catch {
        // Hors connexion : nouvel essai plus tard.
        this.#watchSoon(CLOUD_RETRY_MS)
        break
      }
    }
    this.#isReadingCloud = false
  }

  #folderKey(): string {
    try {
      const { ino, birthtimeMs } = statSync(join(this.#options.root, TASKS_FOLDER))
      return `${String(ino)} ${String(birthtimeMs)}`
    } catch {
      return ''
    }
  }

  #startWatching(): void {
    if (this.#isDisposed) return
    const key = this.#folderKey()
    if (this.#watcher !== null && key === this.#watchedKey) return
    this.#watcher?.close()
    this.#watcher = null
    this.#watchedKey = key
    if (key === '') return
    try {
      const path = join(this.#options.root, TASKS_FOLDER)
      const watcher = watch(path, (_event, name) => {
        if (name === null || !name.endsWith('.tmp')) this.#watchSoon(WATCH_DELAY_MS)
      })
      watcher.on('error', () => {
        watcher.close()
        if (this.#watcher === watcher) this.#watcher = null
        this.#watchSoon(WATCH_DELAY_MS)
      })
      this.#watcher = watcher
    } catch {
      this.#watcher = null
    }
  }

  #watchSoon(delay: number): void {
    if (this.#isDisposed) return
    if (this.#watchTimer !== null) clearTimeout(this.#watchTimer)
    this.#watchTimer = setTimeout(() => {
      this.#watchTimer = null
      void this.refresh()
    }, delay)
  }

  // --- Intérieur ---

  // Fermé pendant une attente : TypeScript croit la valeur inchangée.
  #isClosed(): boolean {
    return this.#isDisposed
  }

  #today(): Day {
    return localDay(this.#now())
  }

  #pathOf(filename: string): string {
    return checkedFile(this.#options.root, '', filename, TASKS_FOLDER)
  }

  #newRecord(filename: string): TaskRecord {
    return {
      id: nameKey(filename) === nameKey(NO_PROJECT) ? '' : randomUUID(),
      filename,
      mtime: 0,
      size: 0,
      birthtime: this.#now(),
      lock: null,
      disk: EMPTY_FILE,
      file: EMPTY_FILE,
      pending: []
    }
  }

  #addLine(filename: string, raw: string): TasksResult {
    const id = randomUUID()
    if (!this.#change(filename, { kind: 'add', id, raw, index: null })) return FAILED
    return { ok: true, id, undoId: null }
  }

  // Ce que demande la page, tel qu'il s'écrit dans le fichier.
  #changeOf(record: TaskRecord, line: TaskLine, patch: TaskPatch): TaskChange | null {
    const { text, isDone, day, goalId } = patch
    const change: TaskChange = {
      ...(text !== undefined && { text }),
      ...(isDone !== undefined && { isDone }),
      ...(day !== undefined && { day })
    }
    // Une tâche qui a suivi est faite aujourd'hui, pas le jour où elle était prévue.
    if (isDone !== undefined && day === undefined && nameKey(record.filename) !== nameKey(GOALS)) {
      const today = this.#today()
      const before = this.#daysBefore.get(line.id)
      if (isDone && line.day !== null && line.day < today) {
        this.#daysBefore.set(line.id, line.day)
        change.day = today
      } else if (!isDone && before !== undefined) {
        this.#daysBefore.delete(line.id)
        if (line.day === today) change.day = before
      }
    }
    if (goalId === undefined) return change
    const mark = goalId === null ? null : this.#markOf(goalId)
    return goalId !== null && mark === null ? null : { ...change, mark }
  }

  // Marque d'un objectif, écrite si le fichier n'en avait pas encore.
  #markOf(goalId: TaskId): string | null {
    const found = this.#find(goalId)
    if (found === null || nameKey(found.record.filename) !== nameKey(GOALS)) return null
    if (found.line.mark !== null) return found.line.mark
    const key = keyOf(found.record.file, goalId)
    const mark = newMark()
    const isWritten =
      key !== null && this.#change(GOALS, { kind: 'edit', id: goalId, key, change: { mark } })
    return isWritten ? mark : null
  }

  // Ajoutée à son nouveau projet avant de quitter l'ancien : une coupure entre
  // les deux la laisse en double, jamais perdue.
  #move(id: TaskId, projectId: ProjectId): boolean {
    const found = this.#find(id)
    const filename = this.#fileOf(projectId)
    const key = found && keyOf(found.record.file, id)
    if (!found || !key || filename === null) return false
    if (!this.#change(filename, { kind: 'add', id, raw: key.raw.trimStart(), index: null }))
      return false
    return this.#change(found.record.filename, { kind: 'remove', id, key })
  }

  #find(id: TaskId): { record: TaskRecord; line: TaskLine } | null {
    for (const record of this.#records.values()) {
      const line = tasksOf(record.file).find((task) => task.id === id)
      if (line) return { record, line }
    }
    return null
  }

  #projects(): TaskRecord[] {
    const born = (record: TaskRecord): number => {
      const written = Date.parse(headerField(record.file, 'cree') ?? '')
      return Number.isNaN(written) ? record.birthtime : written
    }
    return [...this.#records.values()]
      .filter(({ filename }) => !RESERVED.has(nameKey(filename)))
      .sort((a, b) => born(a) - born(b) || (a.filename < b.filename ? -1 : 1))
  }

  #projectById(id: ProjectId): TaskRecord | null {
    return this.#projects().find((record) => record.id === id) ?? null
  }

  #projectOf(record: TaskRecord): Project {
    const { id, filename, file, lock } = record
    return {
      id,
      name: titleOf(noteNameOf(filename) ?? filename, headerField(file, 'titre')) || filename,
      phrase: phraseOf(file),
      color: colorOf(record),
      isFinished: headerField(file, 'termine') !== null,
      lock
    }
  }

  // Fichier d'un projet, null s'il n'existe plus.
  #fileOf(projectId: ProjectId): string | null {
    return projectId === '' ? NO_PROJECT : (this.#projectById(projectId)?.filename ?? null)
  }

  // La teinte la moins portée par les projets en cours.
  #freeColor(): number {
    const counts = Array.from({ length: PROJECT_COLORS }, () => 0)
    for (const record of this.#projects()) {
      const color = colorOf(record)
      if (headerField(record.file, 'termine') === null) counts[color] = (counts[color] ?? 0) + 1
    }
    return counts.indexOf(Math.min(...counts))
  }

  // except : le fichier renommé, qui peut garder son nom ou changer ses majuscules.
  #checkName(
    name: string,
    except: string | null
  ): { ok: true; filename: string; title: string } | { ok: false; result: TasksResult } {
    const title = name.replace(/\s+/g, ' ').trim()
    if (title === '') return { ok: false, result: { ok: false, reason: 'name' } }
    const filename = `${fileNameFor(title)}.md`
    const key = nameKey(filename)
    const isSame = except !== null && key === nameKey(except)
    const isTaken =
      RESERVED.has(key) ||
      this.#records.has(key) ||
      existsSync(join(this.#options.root, TASKS_FOLDER, filename))
    if (isTaken && !isSame) return { ok: false, result: { ok: false, reason: 'exists' } }
    return { ok: true, filename, title }
  }

  #canUndo(action: () => boolean): number {
    const id = ++this.#undoCount
    this.#undo.set(id, action)
    const [oldest] = this.#undo.keys()
    if (this.#undo.size > MAX_UNDO && oldest !== undefined) this.#undo.delete(oldest)
    return id
  }

  // --- Secours ---

  #rescue({ filename, pending }: TaskRecord): void {
    this.#rescued = this.#rescued.filter((item) => !this.#isRescued(item, filename))
    this.#rescued.push({ root: this.#options.root, filename, changes: pending })
    this.#writeRescue()
  }

  #isRescued({ root, filename }: RescuedChanges, name: string): boolean {
    return root === this.#options.root && nameKey(filename) === nameKey(name)
  }

  #dropRescued(filename: string): void {
    const kept = this.#rescued.filter((item) => !this.#isRescued(item, filename))
    if (kept.length === this.#rescued.length) return
    this.#rescued = kept
    this.#writeRescue()
  }

  #writeRescue(): void {
    try {
      if (this.#rescued.length === 0) rmSync(this.#options.rescuePath, { force: true })
      else writeAtomic(this.#options.rescuePath, JSON.stringify(this.#rescued))
    } catch (error) {
      console.error('Plume : tâches de secours pas enregistrées', error)
    }
  }

  // Au lancement suivant, ce qui n'avait pas pu être écrit reprend le chemin normal.
  #replayRescued(): void {
    if (this.#isReady) return
    for (const { root, filename, changes } of [...this.#rescued]) {
      if (root !== this.#options.root) continue
      const key = nameKey(filename)
      const record = this.#records.get(key) ?? this.#newRecord(filename)
      try {
        record.pending = [...changes, ...record.pending]
        this.#adopt(record, record.disk)
        this.#records.set(key, record)
        this.#save(filename)
      } catch (error) {
        console.error('Plume : tâches de secours illisibles', error)
      }
    }
  }
}

const newMark = (): string => randomUUID().replaceAll('-', '').slice(0, 6)

// Un fichier copié est « créé » après sa dernière modification.
const birthOf = (birthtime: number, mtime: number): number =>
  birthtime > 0 ? Math.min(birthtime, mtime) : mtime

// Titre à garder dans l'en-tête, quand le nom du fichier ne peut pas l'écrire.
function titleField(title: string, filename: string): string | null {
  const exact = headerTitleFor(title, noteNameOf(filename) ?? filename)
  return exact === null ? null : JSON.stringify(exact)
}

function headerRaw({ file }: TaskRecord): string | null {
  const title = headerField(file, 'titre')
  return title === null ? null : JSON.stringify(title)
}

// Teinte écrite dans l'en-tête ; sinon la même pour un même nom.
function colorOf({ file, filename }: TaskRecord): number {
  const written = Number(headerField(file, 'couleur') ?? Number.NaN)
  if (Number.isInteger(written) && written >= 0) return written % PROJECT_COLORS
  return parseInt(hashOf(nameKey(filename)).slice(0, 6), 16) % PROJECT_COLORS
}

function readRescue(path: string): RescuedChanges[] {
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return Array.isArray(data) ? data.filter(isRescued) : []
  } catch {
    return []
  }
}

const KINDS = new Set(['add', 'edit', 'remove', 'phrase', 'header'])

function isRescued(value: unknown): value is RescuedChanges {
  if (typeof value !== 'object' || value === null) return false
  const { root, filename, changes } = value as Record<string, unknown>
  return (
    typeof root === 'string' &&
    typeof filename === 'string' &&
    isPlainName(filename) &&
    Array.isArray(changes) &&
    changes.every(
      (change: unknown) =>
        typeof change === 'object' &&
        change !== null &&
        KINDS.has((change as Record<string, unknown>)['kind'] as string)
    )
  )
}
