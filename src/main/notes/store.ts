// Notes d'un dossier choisi (PLU-131) : ce que la page affiche, et ce qui est
// écrit sur le disque. Les fichiers font foi ; leur texte est gardé en mémoire
// pour ouvrir une note et chercher sans attendre le disque.
//
// Règle unique : ne jamais perdre de texte. Une frappe est écrite 300 ms après
// la dernière, un fichier modifié aussi ailleurs garde ses deux versions, et
// ce qui n'a pas pu être écrit attend dans un fichier de secours de Plume.
//
// Sans Electron (corbeille et dossier de données reçus en options), testé par
// store.test.ts.

import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  watch,
  type FSWatcher
} from 'node:fs'
import { extname, join } from 'node:path'
import { fold } from '../../shared/fold.ts'
import { noteExcerpt, noteText } from '../../shared/notes-markdown.ts'
import {
  isNoteId,
  type NoteContent,
  type NoteDraft,
  type NoteFolderId,
  type NoteId,
  type NoteLock,
  type NoteSaved,
  type NotesProblem,
  type NotesResult,
  type NotesState,
  type NoteSummary
} from '../../shared/notes.ts'
import {
  fileNameFor,
  headerTitleFor,
  nameKey,
  noteNameOf,
  titleOf,
  uniqueName,
  UNTITLED
} from './file-names.ts'
import { localIso, readHeader, splitHeader, writeHeader } from './header.ts'
import {
  checkedFile,
  checkedFolder,
  eachLimit,
  errorCode,
  hashOf,
  isRemoteFile,
  NOTES_FOLDER,
  readNote,
  readNoteNow,
  readTree,
  writeAtomic,
  type FoundFile,
  type FoundTree
} from './note-files.ts'

const SAVE_DELAY_MS = 300
// Note rapide : écrite au moins une fois par seconde, même sans pause.
const MAX_JOT_DELAY_MS = 1000
const RETRY_DELAY_MS = 3000
const WATCH_DELAY_MS = 250
// Dossier non surveillé (disque réseau, dossier disparu) : relu de temps en temps.
const POLL_DELAY_MS = 15_000
const CLOUD_RETRY_MS = 60_000
const MAX_UNDO = 20
const EMPTY_REVISION = hashOf('')

interface NoteRecord {
  id: NoteId
  // Identifiant à écrire dans l'en-tête.
  fileId: string
  // Nom exact du sous-dossier, '' sans dossier.
  folder: string
  // Nom exact du fichier, '' tant que la note n'est pas écrite.
  filename: string
  title: string
  created: string
  header: string
  body: string
  revision: string
  // Révisions dont la page peut partir sans conflit : celle du fichier et
  // celles que Plume a lui-même écrites depuis.
  lineage: Set<string>
  mtime: number
  size: number
  lock: NoteLock | null
  // Calculés à la demande.
  excerpt: string | null
  folded: string | null
}

interface RescuedNote {
  root: string
  id: string
  folder: string
  title: string
  created: string
  header: string
  body: string
  base: string
}

export interface NoteStoreOptions {
  // Dossier choisi, qui contient « Notes ».
  root: string
  // Fichier de secours, dans les données de Plume.
  rescuePath: string
  trash: (path: string) => Promise<void>
  onChange: () => void
  onSaved: (saved: NoteSaved) => void
  now?: () => number
}

const pathOf = (folder: string, filename: string): string => `${folder}/${filename}`
const folderIdOf = (name: string): NoteFolderId => (name === '' ? '' : `d-${hashOf(nameKey(name))}`)
const derivedId = (path: string): NoteId => `f-${hashOf(nameKey(path))}`

export class NoteStore {
  readonly #options: NoteStoreOptions
  readonly #now: () => number
  readonly #records = new Map<NoteId, NoteRecord>()
  // Notes disparues du disque sans passer par Plume : une frappe déjà partie
  // les fait revenir.
  readonly #ghosts = new Map<NoteId, NoteRecord>()
  // Identifiant donné à un fichier qui n'en porte pas encore (ou pas encore lu).
  readonly #aliases = new Map<string, NoteId>()
  #folders: string[] = []
  readonly #drafts = new Map<NoteId, { body: string; base: string }>()
  readonly #titles = new Map<NoteId, string>()
  readonly #timers = new Map<NoteId, NodeJS.Timeout>()
  // Notes rapides ouvertes, et depuis quand leur texte attend d'être écrit.
  readonly #jots = new Map<NoteId, number | null>()
  readonly #undo = new Map<number, () => boolean>()
  #undoCount = 0
  #isReady = false
  #isDisposed = false
  #problem: NotesProblem | null = null
  #failures = 0
  // Lecture du dossier en cours, et ce que Plume a changé pendant ce temps.
  #scanning: Promise<void> | null = null
  #shouldScanAgain = false
  readonly #touched = new Set<string>()
  #areFoldersTouched = false
  #watcher: FSWatcher | null = null
  #watchTimer: NodeJS.Timeout | null = null
  readonly #pollTimer: NodeJS.Timeout
  // Fichiers du nuage à lire, le premier d'abord.
  #cloud: NoteId[] = []
  #isReadingCloud = false
  #rescued: RescuedNote[] = []

  constructor(options: NoteStoreOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#rescued = readRescue(options.rescuePath)
    this.#pollTimer = setInterval(() => {
      if (this.#watcher === null) void this.refresh()
    }, POLL_DELAY_MS)
    this.#pollTimer.unref()
  }

  getState(): NotesState {
    return {
      isChosen: true,
      isReady: this.#isReady,
      problem: this.#problem,
      folders: this.#folders.map((name) => ({ id: folderIdOf(name), name })),
      notes: [...this.#records.values()]
        .map((record) => this.#summary(record))
        .sort((a, b) => b.modified - a.modified || (a.id < b.id ? -1 : 1))
    }
  }

  // Texte d'une note, avec ce qui vient d'y être tapé.
  read(id: NoteId): NoteContent | null {
    const record = this.#records.get(id)
    if (record === undefined) return null
    if (record.lock === 'cloud') this.#readCloudFirst(id)
    const draft = this.#drafts.get(id)
    return {
      id,
      title: this.#titles.get(id) ?? record.title,
      body: draft?.body ?? record.body,
      revision: draft?.base ?? record.revision
    }
  }

  search(text: string): NoteId[] {
    const words = fold(text)
      .split(/\s+/)
      .filter((word) => word !== '')
    if (words.length === 0) return [...this.#records.keys()]
    return [...this.#records.values()]
      .filter((record) => {
        record.folded ??= fold(`${record.title}\n${noteText(record.body)}`)
        const { folded } = record
        const draft = this.#drafts.get(record.id)
        const title = this.#titles.get(record.id)
        const pending =
          draft === undefined && title === undefined
            ? ''
            : fold(`${title ?? ''}\n${draft === undefined ? '' : noteText(draft.body)}`)
        return words.every((word) => folded.includes(word) || pending.includes(word))
      })
      .map(({ id }) => id)
  }

  // --- Écriture ---

  create(folderId: NoteFolderId): NotesResult {
    const folder = this.#folderName(folderId) ?? ''
    // Une note encore vide sert à nouveau, plutôt que d'en empiler.
    const empty = [...this.#records.values()].find((record) => this.#isBlank(record))
    const id = empty?.id ?? randomUUID()
    this.#records.set(id, this.#newRecord(id, folder))
    this.#options.onChange()
    return { ok: true, id, undoId: null }
  }

  // Note rapide (PLU-133) : son fichier existe dès le premier caractère, puis
  // suit la frappe, titre compris. Vide, elle n'est créée nulle part. base :
  // comme pour un brouillon, null tant qu'elle n'a jamais été écrite.
  jot(id: NoteId, title: string, body: string, base: string | null): void {
    if (!this.#records.has(id) && !this.#ghosts.has(id)) {
      if (title.trim() === '' && body.trim() === '') return
      this.#records.set(id, this.#newRecord(id, ''))
    }
    this.#drafts.set(id, { body, base: base ?? EMPTY_REVISION })
    this.#titles.set(id, title)
    const now = this.#now()
    const since = this.#jots.get(id) ?? now
    this.#jots.set(id, since)
    if (this.#records.get(id)?.filename === '' && this.#failures === 0) this.#save(id, true)
    else this.#saveSoon(id, Math.max(0, Math.min(SAVE_DELAY_MS, since + MAX_JOT_DELAY_MS - now)))
  }

  // La note rapide se referme. Vrai si elle est gardée ; tout effacée, son
  // fichier part à la corbeille, et rien ne reste dans la liste.
  endJot(id: NoteId, title: string, body: string, base: string | null): boolean {
    const isKept = title.trim() !== '' || body.trim() !== ''
    if (isKept) this.jot(id, title, body, base)
    this.#save(id, true)
    this.#jots.delete(id)
    if (isKept) return true
    const record = this.#records.get(id)
    if (record?.filename === '') {
      this.#forget(id)
      this.#options.onChange()
    } else if (record !== undefined) void this.remove(id)
    return false
  }

  // Notes neuves où rien n'a été écrit, sauf celle qu'on regarde (except) :
  // elles n'ont pas de fichier, et s'oublient.
  dropBlank(except: NoteId | null = null): void {
    const blank = [...this.#records.values()].filter(
      (record) => record.id !== except && this.#isBlank(record)
    )
    for (const { id } of blank) this.#forget(id)
    if (blank.length > 0) this.#options.onChange()
  }

  draft({ id, body, base }: NoteDraft): void {
    if (this.#records.get(id)?.lock != null) return
    if (!this.#records.has(id) && !this.#ghosts.has(id)) return
    this.#drafts.set(id, { body, base })
    this.#saveSoon(id, SAVE_DELAY_MS)
  }

  draftTitle(id: NoteId, title: string): void {
    const record = this.#records.get(id)
    if (record === undefined || record.lock !== null) return
    this.#titles.set(id, title)
  }

  commitTitle(id: NoteId): void {
    if (this.#titles.has(id)) this.#save(id, true)
  }

  // Tout de suite, avant de fermer.
  flush(): void {
    for (const id of new Set([...this.#drafts.keys(), ...this.#titles.keys()])) {
      this.#save(id, true)
    }
  }

  dispose(): void {
    this.flush()
    this.#isDisposed = true
    this.#watcher?.close()
    this.#watcher = null
    clearInterval(this.#pollTimer)
    if (this.#watchTimer !== null) clearTimeout(this.#watchTimer)
    for (const timer of this.#timers.values()) clearTimeout(timer)
    this.#timers.clear()
  }

  move(id: NoteId, folderId: NoteFolderId): NotesResult {
    const record = this.#records.get(id)
    const folder = this.#folderName(folderId)
    if (record === undefined || folder === null) return { ok: false, reason: 'failed' }
    if (record.folder === folder) return { ok: true, id, undoId: null }
    const from = record.folder
    const done = this.#attempt(() => {
      this.#relocate(record, folder)
    })
    if (!done) return { ok: false, reason: 'failed' }
    this.#options.onChange()
    return {
      ok: true,
      id,
      undoId: this.#canUndo(() => {
        const current = this.#records.get(id)
        if (current === undefined || (from !== '' && !this.#folders.includes(from))) return false
        this.#relocate(current, from)
        return true
      })
    }
  }

  async remove(id: NoteId): Promise<NotesResult> {
    this.#save(id, true)
    const record = this.#records.get(id)
    // Ce qui n'a pas pu être écrit ne part pas à la corbeille.
    if (record === undefined || this.#drafts.has(id)) return { ok: false, reason: 'failed' }
    this.#forget(id)
    this.#options.onChange()
    if (record.filename !== '') {
      const path = pathOf(record.folder, record.filename)
      this.#touched.add(path)
      try {
        await this.#options.trash(checkedFile(this.#options.root, record.folder, record.filename))
        this.#touched.add(path)
      } catch (error) {
        console.error('Plume : note pas mise à la corbeille', error)
        this.#records.set(id, record)
        this.#options.onChange()
        return { ok: false, reason: 'failed' }
      }
    }
    // Un fichier jamais lu ne peut pas être récrit : il reste dans la corbeille.
    if (record.lock !== null) return { ok: true, id, undoId: null }
    return {
      ok: true,
      id,
      undoId: this.#canUndo(() => {
        const folder = this.#folders.includes(record.folder) ? record.folder : ''
        const restored = { ...record, folder }
        if (record.filename !== '') {
          const name = this.#freeName(folder, noteNameOf(record.filename) ?? UNTITLED, null)
          this.#write(restored, `${name}.md`, restored.header + restored.body, record.mtime)
        }
        this.#records.set(id, restored)
        return true
      })
    }
  }

  createFolder(name: string): NotesResult {
    if (name.trim() === '') return { ok: false, reason: 'name' }
    const folder = fileNameFor(name)
    if (this.#isFolderTaken(folder)) return { ok: false, reason: 'exists' }
    const done = this.#attempt(() => {
      checkedFolder(this.#options.root, folder, true)
      this.#setFolders([...this.#folders, folder])
    })
    if (!done) return { ok: false, reason: 'failed' }
    this.#options.onChange()
    return { ok: true, id: folderIdOf(folder), undoId: null }
  }

  renameFolder(id: NoteFolderId, name: string): NotesResult {
    const from = this.#folderName(id)
    if (from === null || from === '') return { ok: false, reason: 'failed' }
    if (name.trim() === '') return { ok: false, reason: 'name' }
    const to = fileNameFor(name)
    if (to === from) return { ok: true, id, undoId: null }
    if (nameKey(to) !== nameKey(from) && this.#isFolderTaken(to)) {
      return { ok: false, reason: 'exists' }
    }
    const done = this.#attempt(() => {
      const path = checkedFolder(this.#options.root, from)
      renameSync(path, join(path, '..', to))
      for (const record of this.#records.values()) {
        if (record.folder !== from) continue
        this.#renameAlias(record, to, record.filename)
        record.folder = to
      }
      this.#setFolders(this.#folders.map((folder) => (folder === from ? to : folder)))
    })
    if (!done) return { ok: false, reason: 'failed' }
    this.#options.onChange()
    return { ok: true, id: folderIdOf(to), undoId: null }
  }

  // Ses notes en sortent, puis le dossier part à la corbeille avec ce qu'il
  // contient d'autre (images, sous-dossiers) ; vide, il est simplement retiré.
  async removeFolder(id: NoteFolderId): Promise<NotesResult> {
    const folder = this.#folderName(id)
    if (folder === null || folder === '') return { ok: false, reason: 'failed' }
    this.flush()
    const moved: NoteId[] = []
    const done = this.#attempt(() => {
      for (const record of this.#records.values()) {
        if (record.folder !== folder) continue
        this.#relocate(record, '')
        moved.push(record.id)
      }
    })
    try {
      if (!done) throw new Error('Une note est restée dans le dossier.')
      const path = checkedFolder(this.#options.root, folder)
      this.#areFoldersTouched = true
      try {
        rmdirSync(path)
      } catch {
        await this.#options.trash(path)
      }
      this.#setFolders(this.#folders.filter((name) => name !== folder))
    } catch (error) {
      console.error('Plume : dossier de notes pas supprimé', error)
      this.#options.onChange()
      return { ok: false, reason: 'failed' }
    }
    this.#options.onChange()
    return {
      ok: true,
      id: '',
      undoId: this.#canUndo(() => {
        if (!this.#isFolderTaken(folder)) {
          checkedFolder(this.#options.root, folder, true)
          this.#setFolders([...this.#folders, folder])
        }
        for (const noteId of moved) {
          const record = this.#records.get(noteId)
          if (record?.folder === '') this.#relocate(record, folder)
        }
        return true
      })
    }
  }

  undo(undoId: number): boolean {
    const action = this.#undo.get(undoId)
    this.#undo.delete(undoId)
    if (action === undefined) return false
    let isUndone = false
    this.#attempt(() => {
      isUndone = action()
    })
    this.#options.onChange()
    return isUndone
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
    this.#areFoldersTouched = false
    let tree: FoundTree
    const read = new Map<string, NoteRecord>()
    try {
      tree = await readTree(this.#options.root)
      const known = this.#recordsByPath()
      // Les plus récents d'abord : ce sont les premiers affichés.
      const files = tree.files.sort((a, b) => b.mtime - a.mtime)
      await eachLimit(files, 12, async (file) => {
        const path = pathOf(file.folder, file.filename)
        const record = known.get(path)
        const isSame = record?.mtime === file.mtime && record.size === file.size
        if (isSame && (record.lock !== 'cloud' || file.isRemote)) return
        if (file.isRemote) {
          read.set(path, this.#recordOf(file, { lock: 'cloud' }))
          return
        }
        try {
          read.set(path, this.#recordOf(file, await readNote(this.#options.root, file)))
        } catch (error) {
          // Disparu entre-temps, ou pris par un autre programme : relu bientôt.
          if (errorCode(error) !== 'ENOENT') {
            this.#shouldScanAgain = false
            this.#watchSoon(RETRY_DELAY_MS)
            if (record === undefined) read.set(path, this.#recordOf(file, { lock: 'cloud' }))
          }
        }
      })
    } catch (error) {
      if (this.#isDisposed) return
      // Dossier introuvable : les notes déjà lues restent à l'écran, et rien
      // n'est effacé.
      this.#problem = 'missing'
      this.#isReady = true
      this.#watcher?.close()
      this.#watcher = null
      if (errorCode(error) !== 'ENOENT') console.error('Plume : notes illisibles', error)
      this.#options.onChange()
      return
    }
    if (this.#isClosed()) return
    if (this.#mustScanAgain()) {
      this.#shouldScanAgain = true
      return
    }
    this.#apply(tree, read)
    if (this.#problem === 'missing') this.#problem = null
    this.#isReady = true
    this.#replayRescued()
    this.#startWatching()
    this.#options.onChange()
    void this.#readCloud()
  }

  #apply(tree: FoundTree, read: ReadonlyMap<string, NoteRecord>): void {
    const known = this.#recordsByPath()
    const found = new Set(tree.files.map(({ folder, filename }) => pathOf(folder, filename)))
    // Disparus, sauf ceux que Plume vient d'écrire ou de déplacer.
    for (const [path, record] of known) {
      if (found.has(path) || this.#touched.has(path)) continue
      this.#records.delete(record.id)
      this.#ghosts.set(record.id, record)
      this.#aliases.delete(path)
    }
    for (const { folder, filename } of tree.files) {
      const path = pathOf(folder, filename)
      const fresh = read.get(path)
      if (fresh === undefined || this.#touched.has(path)) continue
      this.#adopt(path, fresh, known.get(path) ?? null)
    }
    this.#folders = sortedFolders(tree.folders)
  }

  // Range une note lue sur le disque. previous : ce que Plume en savait.
  #adopt(path: string, fresh: NoteRecord, previous: NoteRecord | null): void {
    const alias = this.#aliases.get(path)
    let id = previous?.id ?? alias ?? fresh.id
    // Fichier copié dans l'Explorateur : deux fois le même identifiant.
    const other = this.#records.get(id)
    if (other !== undefined && pathOf(other.folder, other.filename) !== path) {
      id = derivedId(path)
      while (this.#records.has(id)) id = derivedId(`${path}#${id}`)
      fresh.fileId = randomUUID()
    }
    if (id !== fresh.fileId) this.#aliases.set(path, id)
    // Même texte (dossier synchronisé, étiquette ajoutée) : aucun conflit.
    if (previous?.revision === fresh.revision && previous.lock === fresh.lock) {
      fresh.lineage = previous.lineage
    }
    this.#ghosts.delete(id)
    this.#records.set(id, { ...fresh, id })
  }

  #recordOf(file: FoundFile, content: { text: string } | { lock: NoteLock }): NoteRecord {
    const { folder, filename, mtime, size } = file
    const text = 'text' in content ? content.text : ''
    const { header, body } = splitHeader(text)
    const values = readHeader(header)
    const written =
      values.created === null
        ? null
        : /[+-]\d\d:?\d\d$/.test(values.created)
          ? values.created
          : localIso(Date.parse(values.created))
    // Un fichier copié est « créé » après sa dernière modification.
    const birth = file.birthtime > 0 ? Math.min(file.birthtime, mtime) : mtime
    const revision = hashOf(body)
    const id = values.id ?? derivedId(pathOf(folder, filename))
    return {
      id,
      fileId: id,
      folder,
      filename,
      title: titleOf(noteNameOf(filename) ?? filename, values.title),
      created: written ?? localIso(birth),
      header,
      body,
      revision,
      lineage: new Set([revision]),
      mtime,
      size,
      lock: 'lock' in content ? content.lock : null,
      excerpt: null,
      folded: null
    }
  }

  // Fichiers du nuage : lus un par un, après les autres. Le système les
  // télécharge, ce qui peut prendre longtemps, sans rien bloquer ici.
  async #readCloud(): Promise<void> {
    for (const { id, lock } of this.#records.values()) {
      if (lock === 'cloud' && !this.#cloud.includes(id)) this.#cloud.push(id)
    }
    if (this.#isReadingCloud) return
    this.#isReadingCloud = true
    for (let id = this.#cloud[0]; id !== undefined; id = this.#cloud[0]) {
      const record = this.#records.get(id)
      try {
        if (record?.lock === 'cloud') await this.#readCloudNote(record)
      } catch {
        // Hors connexion : nouvel essai plus tard.
        this.#cloud = []
        this.#watchSoon(CLOUD_RETRY_MS)
        break
      }
      this.#cloud = this.#cloud.filter((other) => other !== id)
      if (this.#isDisposed) return
    }
    this.#isReadingCloud = false
  }

  async #readCloudNote(record: NoteRecord): Promise<void> {
    const { folder, filename, mtime, size } = record
    const file = { folder, filename, mtime, size, birthtime: 0, isRemote: true }
    const content = await readNote(this.#options.root, file)
    // Déplacée ou supprimée pendant le téléchargement.
    if (this.#isDisposed || this.#records.get(record.id) !== record) return
    if (record.folder !== folder || record.filename !== filename) return
    this.#adopt(pathOf(folder, filename), this.#recordOf(file, content), record)
    this.#options.onChange()
  }

  #readCloudFirst(id: NoteId): void {
    this.#cloud = [id, ...this.#cloud.filter((other) => other !== id)]
    void this.#readCloud()
  }

  #startWatching(): void {
    if (this.#watcher !== null || this.#isDisposed) return
    try {
      const path = join(this.#options.root, NOTES_FOLDER)
      if (!existsSync(path)) return
      // recursive : les sous-dossiers aussi (Windows et macOS).
      const watcher = watch(path, { recursive: true }, (_event, name) => {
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

  // Un dossier a changé pendant la lecture : elle n'est plus la bonne.
  #mustScanAgain(): boolean {
    return this.#areFoldersTouched
  }

  #saveSoon(id: NoteId, delay: number): void {
    if (this.#isDisposed) return
    clearTimeout(this.#timers.get(id))
    this.#timers.set(
      id,
      setTimeout(() => {
        this.#save(id, this.#jots.has(id))
      }, delay)
    )
  }

  // Écrit ce qui attend. Le titre ne renomme le fichier qu'une fois quitté.
  #save(id: NoteId, withTitle: boolean): void {
    clearTimeout(this.#timers.get(id))
    this.#timers.delete(id)
    if (this.#jots.has(id)) this.#jots.set(id, null)
    const ghost = this.#ghosts.get(id)
    if (!this.#records.has(id) && ghost !== undefined && this.#drafts.has(id)) {
      this.#ghosts.delete(id)
      this.#records.set(id, { ...ghost, filename: '', header: ghost.header })
    }
    const record = this.#records.get(id)
    if (record === undefined || record.lock !== null) {
      this.#drafts.delete(id)
      this.#titles.delete(id)
      return
    }
    const draft = this.#drafts.get(id)
    const isNew = record.filename === ''
    const title = withTitle || isNew ? this.#titles.get(id) : undefined
    if (draft === undefined && title === undefined) return
    let otherVersion: string | null
    try {
      otherVersion = this.#saveNow(record, draft, title)
    } catch (error) {
      this.#saveFailed(id, error)
      return
    }
    this.#failures = 0
    const hadProblem = this.#problem !== null
    this.#problem = null
    this.#drafts.delete(id)
    if (title !== undefined) this.#titles.delete(id)
    this.#dropRescued(id)
    this.#options.onSaved({
      id,
      revision: this.#records.get(id)?.revision ?? record.revision,
      otherVersion
    })
    this.#options.onChange()
    if (hadProblem) void this.refresh()
  }

  // Titre de l'autre version gardée à côté, null sans conflit.
  #saveNow(
    record: NoteRecord,
    draft: { body: string; base: string } | undefined,
    newTitle: string | undefined
  ): string | null {
    const current = this.#reread(record)
    const title = newTitle ?? current.title
    const body = draft?.body ?? current.body
    const isNew = current.filename === ''
    if (isNew && title.trim() === '' && body.trim() === '') return null

    let otherVersion: string | null = null
    if (
      draft !== undefined &&
      !isNew &&
      !current.lineage.has(draft.base) &&
      current.body !== body
    ) {
      otherVersion = `${title === '' ? UNTITLED : title} (autre version)`
      this.#writeCopy(current, otherVersion)
    }
    if (!isNew && body === current.body && title === current.title) return otherVersion

    const hasNewName = isNew || title !== current.title
    const oldName = noteNameOf(current.filename)
    const name =
      hasNewName || oldName === null
        ? this.#freeName(current.folder, fileNameFor(title), isNew ? null : current.filename)
        : oldName
    const extension = isNew ? '.md' : extname(current.filename)
    const header = writeHeader(current.header, body, {
      id: current.fileId,
      created: current.created,
      title: headerTitleFor(title, name)
    })
    const base = draft?.base
    // Le texte d'abord, sous l'ancien nom ; puis le nouveau nom.
    const written = { ...current, title, body, header, excerpt: null, folded: null }
    this.#write(written, isNew ? `${name}${extension}` : current.filename, header + body)
    written.revision = hashOf(body)
    // Texte remplacé après un conflit : l'ancien n'est plus un point de départ.
    if (otherVersion !== null) written.lineage = new Set()
    written.lineage.add(written.revision)
    if (base !== undefined) written.lineage.add(base)
    this.#records.set(written.id, written)
    if (!isNew && hasNewName) this.#rename(written, written.folder, `${name}${extension}`)
    return otherVersion
  }

  // Le fichier a-t-il changé depuis sa dernière lecture ? Si oui, le relit.
  #reread(record: NoteRecord): NoteRecord {
    if (record.filename === '') return record
    const path = checkedFile(this.#options.root, record.folder, record.filename)
    const stats = statSync(path, { throwIfNoEntry: false })
    if (stats === undefined) return { ...record, filename: '' }
    if (stats.mtimeMs === record.mtime && stats.size === record.size) return record
    if (isRemoteFile(stats)) throw new Error('Le fichier est reparti dans le nuage.')
    const content = readNoteNow(path)
    if ('lock' in content) throw new Error('Le fichier n’est plus lisible.')
    const fresh = this.#recordOf(
      {
        folder: record.folder,
        filename: record.filename,
        mtime: stats.mtimeMs,
        birthtime: stats.birthtimeMs,
        size: stats.size,
        isRemote: false
      },
      content
    )
    this.#touched.add(pathOf(record.folder, record.filename))
    this.#adopt(pathOf(record.folder, record.filename), fresh, record)
    return this.#records.get(record.id) ?? record
  }

  #writeCopy(record: NoteRecord, title: string): void {
    const id = randomUUID()
    const name = this.#freeName(record.folder, fileNameFor(title), null)
    const header = writeHeader(record.header, record.body, {
      id,
      created: record.created,
      title: headerTitleFor(title, name)
    })
    const copy: NoteRecord = {
      ...record,
      id,
      fileId: id,
      title,
      header,
      lineage: new Set([record.revision]),
      folded: null
    }
    this.#write(copy, `${name}.md`, header + record.body)
    this.#records.set(id, copy)
  }

  #write(record: NoteRecord, filename: string, content: string, modified?: number): void {
    const folder = checkedFolder(this.#options.root, record.folder, record.filename === '')
    const path = checkedFile(this.#options.root, record.folder, filename)
    writeAtomic(path, content, modified)
    const { mtimeMs, size } = statSync(join(folder, filename))
    record.filename = filename
    record.mtime = mtimeMs
    record.size = size
    this.#touched.add(pathOf(record.folder, filename))
    if (record.folder !== '' && !this.#folders.includes(record.folder)) {
      this.#setFolders([...this.#folders, record.folder])
    }
    this.#startWatching()
  }

  #relocate(record: NoteRecord, folder: string): void {
    if (record.filename === '') {
      record.folder = folder
      return
    }
    const name = noteNameOf(record.filename) ?? record.filename
    this.#rename(record, folder, `${this.#freeName(folder, name, null)}${extname(record.filename)}`)
  }

  #rename(record: NoteRecord, folder: string, filename: string): void {
    if (record.folder === folder && record.filename === filename) return
    const from = checkedFile(this.#options.root, record.folder, record.filename)
    const to = checkedFile(this.#options.root, folder, filename)
    renameSync(from, to)
    this.#touched.add(pathOf(record.folder, record.filename))
    this.#touched.add(pathOf(folder, filename))
    this.#renameAlias(record, folder, filename)
    record.folder = folder
    record.filename = filename
  }

  // Un fichier sans identifiant garde celui de la page quand il change de place.
  #renameAlias(record: NoteRecord, folder: string, filename: string): void {
    if (record.filename === '') return
    this.#aliases.delete(pathOf(record.folder, record.filename))
    this.#aliases.set(pathOf(folder, filename), record.id)
  }

  // Nom libre dans ce dossier, sur le disque comme en mémoire. except : le
  // fichier renommé, qui peut garder son nom ou changer ses majuscules.
  #freeName(folder: string, name: string, except: string | null): string {
    const taken = new Set(
      [...this.#records.values()]
        .filter((record) => record.folder === folder && record.filename !== '')
        .map(({ filename }) => nameKey(filename))
    )
    const path = join(this.#options.root, NOTES_FOLDER, folder)
    return uniqueName(name, (candidate) => {
      const filename = `${candidate}.md`
      if (except !== null && nameKey(filename) === nameKey(except)) return false
      return taken.has(nameKey(filename)) || existsSync(join(path, filename))
    })
  }

  #saveFailed(id: NoteId, error: unknown): void {
    this.#failures++
    console.error('Plume : note pas encore enregistrée', error)
    this.#rescue(id)
    const isMissing = !existsSync(this.#options.root)
    // Un premier refus vient souvent d'un antivirus ou de OneDrive, qui
    // tiennent le fichier un instant.
    if (isMissing || this.#failures > 1) {
      this.#problem = isMissing ? 'missing' : 'readOnly'
      this.#options.onChange()
    }
    this.#saveSoon(id, RETRY_DELAY_MS)
  }

  #attempt(action: () => void): boolean {
    try {
      action()
      return true
    } catch (error) {
      console.error('Plume : dossier des notes', error)
      return false
    }
  }

  #canUndo(action: () => boolean): number {
    const id = ++this.#undoCount
    this.#undo.set(id, action)
    const [oldest] = this.#undo.keys()
    if (this.#undo.size > MAX_UNDO && oldest !== undefined) this.#undo.delete(oldest)
    return id
  }

  #forget(id: NoteId): void {
    clearTimeout(this.#timers.get(id))
    this.#timers.delete(id)
    this.#drafts.delete(id)
    this.#titles.delete(id)
    this.#records.delete(id)
    this.#ghosts.delete(id)
  }

  // Note neuve, sans fichier tant que rien n'y est écrit.
  #newRecord(id: NoteId, folder: string): NoteRecord {
    const now = this.#now()
    return {
      id,
      fileId: id,
      folder,
      filename: '',
      title: '',
      created: localIso(now),
      header: '',
      body: '',
      revision: EMPTY_REVISION,
      lineage: new Set([EMPTY_REVISION]),
      mtime: now,
      size: 0,
      lock: null,
      excerpt: null,
      folded: null
    }
  }

  #isBlank({ id, filename }: NoteRecord): boolean {
    const isEmpty = (text: string | undefined): boolean => text === undefined || text.trim() === ''
    return filename === '' && isEmpty(this.#drafts.get(id)?.body) && isEmpty(this.#titles.get(id))
  }

  #summary(record: NoteRecord): NoteSummary {
    record.excerpt ??= noteExcerpt(record.body)
    return {
      id: record.id,
      title: this.#titles.get(record.id) ?? record.title,
      folderId: folderIdOf(record.folder),
      created: record.created,
      modified: record.mtime,
      excerpt: record.excerpt,
      revision: record.revision,
      lock: record.lock
    }
  }

  #recordsByPath(): Map<string, NoteRecord> {
    const records = new Map<string, NoteRecord>()
    for (const record of this.#records.values()) {
      if (record.filename !== '') records.set(pathOf(record.folder, record.filename), record)
    }
    return records
  }

  #folderName(id: NoteFolderId): string | null {
    return id === '' ? '' : (this.#folders.find((name) => folderIdOf(name) === id) ?? null)
  }

  #isFolderTaken(name: string): boolean {
    return (
      this.#folders.some((folder) => nameKey(folder) === nameKey(name)) ||
      existsSync(join(this.#options.root, NOTES_FOLDER, name))
    )
  }

  #setFolders(folders: string[]): void {
    this.#folders = sortedFolders(folders)
    this.#areFoldersTouched = true
  }

  // --- Secours ---

  #rescue(id: NoteId): void {
    const record = this.#records.get(id)
    if (record === undefined) return
    const draft = this.#drafts.get(id)
    this.#rescued = this.#rescued.filter((note) => !this.#isRescued(note, id))
    this.#rescued.push({
      root: this.#options.root,
      id,
      folder: record.folder,
      title: this.#titles.get(id) ?? record.title,
      created: record.created,
      header: record.header,
      body: draft?.body ?? record.body,
      base: draft?.base ?? record.revision
    })
    this.#writeRescue()
  }

  #isRescued(note: RescuedNote, id: NoteId): boolean {
    return note.root === this.#options.root && note.id === id
  }

  #dropRescued(id: NoteId): void {
    const kept = this.#rescued.filter((note) => !this.#isRescued(note, id))
    if (kept.length === this.#rescued.length) return
    this.#rescued = kept
    this.#writeRescue()
  }

  #writeRescue(): void {
    try {
      if (this.#rescued.length === 0) rmSync(this.#options.rescuePath, { force: true })
      else writeAtomic(this.#options.rescuePath, JSON.stringify(this.#rescued))
    } catch (error) {
      console.error('Plume : notes de secours pas enregistrées', error)
    }
  }

  // Au lancement suivant, ce qui n'avait pas pu être écrit reprend le chemin
  // normal, conflit compris.
  #replayRescued(): void {
    for (const note of this.#rescued) {
      const { id } = note
      if (note.root !== this.#options.root || this.#drafts.has(id) || this.#titles.has(id)) continue
      if (!this.#records.has(id)) {
        const folder = this.#folders.includes(note.folder) ? note.folder : ''
        this.#records.set(id, {
          id,
          fileId: id,
          folder,
          filename: '',
          title: note.title,
          created: note.created,
          header: note.header,
          body: '',
          revision: EMPTY_REVISION,
          lineage: new Set([EMPTY_REVISION, note.base]),
          mtime: this.#now(),
          size: 0,
          lock: null,
          excerpt: null,
          folded: null
        })
      } else if (this.#records.get(id)?.lock === 'cloud') continue
      if (note.title !== this.#records.get(id)?.title) this.#titles.set(id, note.title)
      this.#drafts.set(id, { body: note.body, base: note.base })
      this.#saveSoon(id, 0)
    }
  }
}

function sortedFolders(folders: readonly string[]): string[] {
  return [...folders].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
}

function readRescue(path: string): RescuedNote[] {
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return Array.isArray(data) ? data.filter(isRescuedNote) : []
  } catch {
    return []
  }
}

function isRescuedNote(value: unknown): value is RescuedNote {
  if (typeof value !== 'object' || value === null) return false
  const note = value as Record<string, unknown>
  const texts = ['root', 'folder', 'title', 'created', 'header', 'body', 'base']
  return isNoteId(note.id) && texts.every((key) => typeof note[key] === 'string')
}

// Crée « Notes » dans le dossier choisi : le choix échoue tout de suite si
// l'on ne peut pas y écrire.
export function prepareRoot(root: string): boolean {
  try {
    mkdirSync(join(root, NOTES_FOLDER), { recursive: true })
    checkedFolder(root, '')
    return true
  } catch {
    return false
  }
}
