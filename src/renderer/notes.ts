// Notes (PLU-131) : la page plume://notes. Elle montre l'état que lui donne le
// main (dossiers, notes) et lui envoie ce qu'on écrit, à chaque frappe ; le
// main l'enregistre (src/main/notes/store.ts). Elle ne connaît que des
// identifiants. L'éditeur est dans notes-editor.ts, le ciel dans notes-sky.ts.

import {
  hourOf,
  noteCreatedLabel,
  type NoteFolder,
  type NoteFolderId,
  type NoteId,
  type NoteLock,
  type NotesProblem,
  type NotesResult,
  type NotesState,
  type NoteSummary
} from '../shared/notes'
import { setupNotesDrag } from './notes-drag'
import { setupNoteEditor } from './notes-editor'
import { setupNotesList } from './notes-list'
import { setupNotesMenu, type MenuItem } from './notes-menu'
import { duration, pose, puff } from './notes-motion'
import { setupNotesRail } from './notes-rail'
import { setupNoteSky, setupThumbnails, type NoteSkyBand } from './notes-sky'
import { setupNotesToast } from './notes-toast'
import { acceptTitleWord, leaveTitle, setupFocus } from './notes-spelling'
import { prefersReducedMotion } from './sky'

const api = window.plumeNotes

function find<T extends Element>(type: new () => T, name: string): T {
  const element = document.querySelector(`[data-${name}]`)
  if (!(element instanceof type)) throw new Error(`Élément « ${name} » introuvable dans notes.html`)
  return element
}

const app = find(HTMLElement, 'app')
const welcome = find(HTMLElement, 'welcome')
const rail = find(HTMLElement, 'rail')
const view = find(HTMLElement, 'view')
const search = find(HTMLInputElement, 'search')
const empty = find(HTMLElement, 'empty')
const article = find(HTMLElement, 'note')
const page = find(HTMLElement, 'page')
const created = find(HTMLElement, 'created')
const folderChoice = find(HTMLSelectElement, 'folder-choice')
const titleField = find(HTMLTextAreaElement, 'title')
const locked = find(HTMLElement, 'locked')
const body = find(HTMLElement, 'body')
const problem = find(HTMLElement, 'problem')
const problemText = find(HTMLElement, 'problem-text')
const air = find(HTMLElement, 'air')

const PROBLEMS: Readonly<Record<NotesProblem, string>> = {
  missing:
    'Ton dossier de notes est introuvable. Ce que tu écris est gardé, et le rejoindra dès son retour.',
  readOnly:
    'Ton dossier de notes refuse l’écriture. Ce que tu écris est gardé, et le rejoindra dès que possible.'
}

const LOCKS: Readonly<Record<NoteLock | 'unread', string>> = {
  size: 'Ce fichier est trop gros pour être ouvert ici.',
  encoding: 'Ce fichier n’est pas en UTF-8 : Plume n’y touche pas.',
  cloud: 'Cette note est encore dans le nuage. Elle s’ouvrira une fois arrivée sur cet ordinateur.',
  unread: 'Cette note ne s’ouvre pas pour l’instant.'
}

// Une note de plus : le vent se lève juste après l'arrivée du texte.
const GUST_DELAY_MS = 120
// Lignes d'une note qui se posent l'une après l'autre.
const MAX_CASCADE = 12

// ----- L'état -----

let state: NotesState = { isChosen: true, isReady: false, problem: null, folders: [], notes: [] }
// Dossier affiché, null pour toutes les notes.
let folder: NoteFolderId | null = null
// Notes trouvées, null sans recherche.
let found: ReadonlySet<NoteId> | null = null
let currentId: NoteId | null = null
// Révision dont part ce qu'on écrit, et vrai tant que ce n'est pas enregistré.
let base = ''
let isPending = false
let isTitleTouched = false
// Note ouverte pour de bon (son texte est là).
let isLoaded = false
let openCount = 0
// Note créée, attendue dans la liste.
let awaited: { id: NoteId; isNew: boolean } | null = null

const noteOf = (id: NoteId | null): NoteSummary | undefined =>
  state.notes.find((note) => note.id === id)
const folderOf = (id: NoteFolderId): NoteFolder | undefined =>
  state.folders.find((item) => item.id === id)
const visibleNotes = (): NoteSummary[] =>
  state.notes.filter(
    ({ id, folderId }) => (folder === null || folderId === folder) && (found?.has(id) ?? true)
  )

// ----- Les morceaux de la page -----

const toast = setupNotesToast()
const menu = setupNotesMenu()
const thumbnails = setupThumbnails(find(HTMLElement, 'list'))
thumbnails.add(find(HTMLCanvasElement, 'empty-sky'), empty, 22, 41)
const sky = setupNoteSky(find(HTMLCanvasElement, 'note-sky'), api.windowControls)
let welcomeSky: NoteSkyBand | null = null

const focusTitle = setupFocus(titleField, api.spelling)
const editor = setupNoteEditor({
  root: body,
  frame: page,
  onChange: (text) => {
    if (currentId === null || !isLoaded) return
    isPending = true
    api.draft({ id: currentId, body: text, base })
  },
  onType: () => {
    sky.breeze(0.13)
  },
  onCheck: (check) => {
    sky.breeze(0.8)
    puff(air, check, 'var(--color-accent)', 7)
  },
  onLeaveTop: focusTitle,
  openLink: api.openLink,
  spelling: api.spelling
})
api.spelling.onChange((change) => {
  if (change.type === 'word') acceptTitleWord(titleField, change.word)
})

const list = setupNotesList({
  root: find(HTMLElement, 'list'),
  thumbnails,
  onOpen: (id) => {
    void openNote(id)
  },
  onMenu: openNoteMenu,
  onRemove: (id) => {
    void removeNote(id)
  },
  onGrab: (id, row, event) => {
    drag.grab(id, row, event)
  }
})

const folders = setupNotesRail({
  root: find(HTMLElement, 'folders'),
  onOpen: openFolder,
  onMenu: openFolderMenu
})

const drag = setupNotesDrag({
  air,
  titleOf: (id) => nameOf(noteOf(id)),
  folderAt: (x, y, id) => {
    const row = document
      .elementsFromPoint(x, y)
      .map((element) => element.closest<HTMLElement>('.notes-folder[data-folder]'))
      .find((element) => element !== null)
    const target = row?.dataset['folder']
    return target === undefined || target === noteOf(id)?.folderId ? null : target
  },
  mouthOf: (id) => folders.rowOf(id)?.querySelector('.notes-drawn-folder') ?? null,
  onHold: (id) => {
    list.setHeld(id)
  },
  onTarget: folders.setTarget,
  onDrop: (id, folderId) => {
    void moveNote(id, folderId, true)
  }
})

const nameOf = (note: NoteSummary | undefined): string =>
  note === undefined || note.title === '' ? 'Sans titre' : note.title

// ----- Montrer -----

function render(): void {
  const isWelcome = !state.isChosen
  welcome.hidden = !isWelcome
  app.hidden = isWelcome
  if (isWelcome) {
    const now = new Date()
    welcomeSky ??= setupNoteSky(find(HTMLCanvasElement, 'welcome-sky'), api.windowControls)
    welcomeSky.show(now.getHours() + now.getMinutes() / 60)
    return
  }
  welcomeSky?.hide()
  problem.hidden = state.problem === null
  if (state.problem) problemText.textContent = PROBLEMS[state.problem]
  if (folder !== null && !folderOf(folder)) folder = null
  folders.update(state.folders, state.notes, folder)
  renderList()
}

function renderList(): void {
  const notes = visibleNotes()
  list.update({ notes, folders: state.folders, current: currentId, isAll: folder === null })
  empty.hidden = notes.length > 0 || !state.isReady
}

// En-tête de la note ouverte : date, dossier, titre.
function renderHeader(note: NoteSummary): void {
  created.textContent = noteCreatedLabel(note.created, Date.now())
  const options = [{ id: '', name: 'Sans dossier' }, ...state.folders]
  const key = JSON.stringify(options)
  if (folderChoice.dataset['key'] !== key) {
    folderChoice.dataset['key'] = key
    folderChoice.replaceChildren(...options.map(({ id, name }) => new Option(name, id)))
  }
  folderChoice.value = note.folderId
  if (!isTitleTouched && document.activeElement !== titleField) titleField.value = note.title
}

function showLock(reason: NoteLock | 'unread' | null): void {
  locked.hidden = reason === null
  body.hidden = reason !== null
  titleField.readOnly = reason !== null
  folderChoice.disabled = reason !== null
  if (reason) locked.textContent = LOCKS[reason]
}

// Les lignes d'une note se posent l'une après l'autre.
function settleLines(): void {
  const isStill = prefersReducedMotion()
  const lines = [...page.children].flatMap((element) =>
    element === body ? [...body.children].slice(0, MAX_CASCADE) : [element]
  )
  lines.forEach((line, index) => {
    line.animate(
      [
        { opacity: 0, transform: isStill ? 'none' : 'translateY(14px)' },
        { opacity: 1, transform: 'none' }
      ],
      {
        duration: duration('--duree-long'),
        delay: isStill ? 0 : Math.min(index, MAX_CASCADE) * duration('--cascade-notes'),
        easing: pose(),
        fill: 'backwards'
      }
    )
  })
}

// ----- Ouvrir une note -----

// Ce qui est écrit part avant de changer de note ; le main l'a déjà reçu.
function leaveNote(): void {
  if (currentId !== null && isTitleTouched) api.commitTitle(currentId)
  isTitleTouched = false
}

async function openNote(id: NoteId, isNew = false): Promise<void> {
  const note = noteOf(id)
  if (!note) return
  if (id === currentId && isLoaded) {
    if (isNew) focusTitle()
    return
  }
  leaveNote()
  const isFirst = currentId === null
  currentId = id
  isLoaded = false
  isPending = false
  openCount += 1
  const count = openCount
  renderList()
  article.hidden = false
  // Le ciel part tout de suite ; le texte n'attend pas qu'il arrive.
  sky.show(hourOf(note.created))
  if (isNew) setTimeout(sky.gust, GUST_DELAY_MS)
  const content = note.lock ? null : await api.read(id)
  if (count !== openCount) return
  const now = noteOf(id) ?? note
  showLock(content ? null : (now.lock ?? 'unread'))
  base = content?.revision ?? ''
  editor.open(content?.body ?? '')
  isLoaded = content !== null
  titleField.value = now.title
  renderHeader(now)
  view.scrollTop = 0
  if (!isFirst || isNew) settleLines()
  if (isNew) focusTitle()
}

function closeNote(): void {
  currentId = null
  isLoaded = false
  isPending = false
  isTitleTouched = false
  openCount += 1
  article.hidden = true
  editor.close()
  sky.hide()
}

// Le fichier a changé ailleurs (Bloc-notes, autre ordinateur) : la note
// ouverte se met à jour, sauf si l'on vient d'écrire. Le main garde alors les
// deux versions.
async function reloadIfChanged(): Promise<void> {
  const note = noteOf(currentId)
  if (!note) return
  if (!isLoaded) {
    // Le fichier vient d'arriver du nuage.
    if (!note.lock && !locked.hidden) {
      const id = note.id
      currentId = null
      await openNote(id)
    }
    return
  }
  if (note.lock || isPending || note.revision === base) return
  const count = openCount
  const content = await api.read(note.id)
  // Écrit entre-temps : cette lecture n'est plus la bonne.
  if (!content || count !== openCount || hasStartedWriting() || content.revision === base) return
  base = content.revision
  editor.reload(content.body)
}

const hasStartedWriting = (): boolean => isPending

function onState(next: NotesState): void {
  const isOther = next.isChosen !== state.isChosen
  state = next
  render()
  if (!state.isChosen) {
    if (currentId !== null) closeNote()
    return
  }
  if (isOther) folders.update(state.folders, state.notes, folder)
  if (awaited && noteOf(awaited.id)) {
    const { id, isNew } = awaited
    awaited = null
    if (isNew) void openNote(id, isNew)
    else showNote(id)
    return
  }
  const note = noteOf(currentId)
  if (note) {
    renderHeader(note)
    void reloadIfChanged()
    return
  }
  // La note ouverte n'est plus là ; tant que le dossier est introuvable, on
  // garde ce qui est à l'écran.
  if (currentId !== null && (!state.isReady || state.problem === 'missing')) return
  const next_ = visibleNotes()[0]
  if (next_) void openNote(next_.id)
  else if (currentId !== null) closeNote()
}

// ----- Les actions -----

const FAILURES: Readonly<Record<'exists' | 'name' | 'failed', string>> = {
  exists: 'Ce nom est déjà pris.',
  name: 'Ce nom ne convient pas à un dossier.',
  failed: 'Ça n’a pas marché. Réessaie dans un instant.'
}

// Vrai si l'action a eu lieu ; sinon, dit pourquoi.
function succeeded(result: NotesResult): result is Extract<NotesResult, { ok: true }> {
  if (!result.ok) toast.show(FAILURES[result.reason])
  return result.ok
}

function sayUndoable(text: string, undoId: number | null, onUndone?: () => void): void {
  if (undoId === null) {
    toast.show(text)
    return
  }
  toast.show(text, {
    label: 'Annuler',
    run: () => {
      void api.undo(undoId).then((isUndone) => {
        if (isUndone) onUndone?.()
        else toast.show('Trop tard pour annuler.')
      })
    }
  })
}

async function newNote(): Promise<void> {
  if (!state.isChosen) return
  leaveNote()
  if (search.value !== '') {
    search.value = ''
    found = null
  }
  const result = await api.create(folder ?? '')
  if (!succeeded(result) || result.id === null) return
  if (noteOf(result.id)) await openNote(result.id, true)
  else awaited = { id: result.id, isNew: true }
}

async function moveNote(id: NoteId, folderId: NoteFolderId, isDropped = false): Promise<void> {
  if (noteOf(id)?.folderId === folderId) return
  const result = await api.move(id, folderId)
  if (!succeeded(result)) return
  const target = folderOf(folderId)
  sayUndoable(target ? `Rangé dans ${target.name}` : 'Sorti de son dossier', result.undoId)
  const row = folders.rowOf(folderId)
  if (!isDropped || !row) return
  folders.gulp(folderId)
  const mouth = row.querySelector('.notes-drawn-folder')
  if (mouth) puff(air, mouth, getComputedStyle(row).getPropertyValue('--color-folder'), 5)
}

async function removeNote(id: NoteId): Promise<void> {
  const note = noteOf(id)
  if (!note) return
  const notes = visibleNotes()
  const index = notes.findIndex((item) => item.id === id)
  const hadFocus = list.rowOf(id) === document.activeElement
  if (id === currentId) leaveNote()
  const result = await api.remove(id)
  if (!succeeded(result)) return
  sayUndoable(`« ${nameOf(note)} » est à la corbeille.`, result.undoId, () => {
    if (noteOf(id)) void openNote(id)
    else awaited = { id, isNew: false }
  })
  if (id !== currentId) return
  const next = notes[index + 1] ?? notes[index - 1]
  if (!next) {
    closeNote()
    return
  }
  await openNote(next.id)
  if (hadFocus) list.rowOf(next.id)?.focus()
}

// Une note demandée d'ailleurs se voit aussi dans la liste, quels que soient le
// dossier et la recherche affichés.
function showNote(id: NoteId): void {
  if (folder !== null && noteOf(id)?.folderId !== folder) folder = null
  if (search.value !== '') {
    search.value = ''
    found = null
  }
  render()
  void openNote(id)
}

function openFolder(id: NoteFolderId | null): void {
  folder = id
  render()
  const notes = visibleNotes()
  if (notes.some((note) => note.id === currentId)) return
  if (notes[0]) void openNote(notes[0].id)
}

async function createFolder(): Promise<NoteFolderId | null> {
  const name = await folders.askName(null)
  if (name === null) return null
  const result = await api.createFolder(name)
  return succeeded(result) ? result.id : null
}

async function renameFolder(target: NoteFolder): Promise<void> {
  const name = await folders.askName(target)
  if (name === null) return
  const result = await api.renameFolder(target.id, name)
  // Le dossier renommé peut changer d'identifiant.
  if (succeeded(result) && folder === target.id && result.id !== null) folder = result.id
}

async function removeFolder(target: NoteFolder): Promise<void> {
  const count = state.notes.filter(({ folderId }) => folderId === target.id).length
  const result = await api.removeFolder(target.id)
  if (!succeeded(result)) return
  const rest =
    count === 0 ? '' : count === 1 ? ' Sa note est toujours là.' : ' Ses notes sont toujours là.'
  sayUndoable(`Dossier « ${target.name} » supprimé.${rest}`, result.undoId)
}

function openNoteMenu(id: NoteId, event: MouseEvent, from: HTMLElement): void {
  const note = noteOf(id)
  if (!note) return
  const places: MenuItem[] = [{ id: '', name: 'Sans dossier' }, ...state.folders].map(
    ({ id: folderId, name }) => ({
      label: name,
      isCurrent: folderId === note.folderId,
      run: () => {
        void moveNote(id, folderId)
      }
    })
  )
  places.push({
    label: 'Nouveau dossier…',
    run: () => {
      void createFolder().then((folderId) => {
        if (folderId !== null) void moveNote(id, folderId)
      })
    }
  })
  menu.open(
    [
      ...(note.lock ? [] : [{ title: 'Ranger dans', items: places }]),
      {
        items: [
          {
            label: 'Supprimer',
            isDanger: true,
            run: () => {
              void removeNote(id)
            }
          }
        ]
      }
    ],
    event,
    from
  )
}

function openFolderMenu(target: NoteFolder | null, event: MouseEvent, from: HTMLElement): void {
  const create: MenuItem = {
    label: 'Nouveau dossier',
    run: () => {
      void createFolder()
    }
  }
  const own: MenuItem[] = target
    ? [
        {
          label: 'Renommer',
          run: () => {
            void renameFolder(target)
          }
        },
        {
          label: 'Supprimer',
          isDanger: true,
          run: () => {
            void removeFolder(target)
          }
        }
      ]
    : []
  menu.open([{ items: [create] }, ...(target ? [{ items: own }] : [])], event, from)
}

// ----- La recherche -----

let searchCount = 0

async function runSearch(): Promise<void> {
  searchCount += 1
  const count = searchCount
  const text = search.value.trim()
  const ids = text === '' ? null : await api.search(text)
  if (count !== searchCount) return
  found = ids && new Set(ids)
  renderList()
}

search.addEventListener('input', () => {
  void runSearch()
})
search.addEventListener('keydown', (event) => {
  const first = visibleNotes()[0]
  if (event.key === 'Escape' && search.value !== '') {
    event.preventDefault()
    search.value = ''
    void runSearch()
  } else if ((event.key === 'Enter' || event.key === 'ArrowDown') && first) {
    event.preventDefault()
    void openNote(first.id)
    list.rowOf(first.id)?.focus()
  }
})

// ----- Le titre -----

titleField.addEventListener('input', () => {
  // Un titre tient sur une ligne, même collé.
  const title = titleField.value.replace(/\s*[\r\n]+\s*/g, ' ')
  if (title !== titleField.value) titleField.value = title
  if (currentId === null) return
  isTitleTouched = true
  api.draftTitle(currentId, title)
  list.setTitle(currentId, title)
  sky.breeze(0.13)
})
titleField.addEventListener('keydown', (event) => {
  if (event.isComposing || document.activeElement !== titleField) return
  const isEnd = titleField.selectionStart === titleField.value.length
  if (event.key !== 'Enter' && !(event.key === 'ArrowDown' && isEnd)) return
  event.preventDefault()
  leaveTitle(titleField, () => {
    editor.focus('start')
  })
})
titleField.addEventListener('blur', leaveNote)

// ----- Le reste de la page -----

folderChoice.addEventListener('change', () => {
  if (currentId !== null) void moveNote(currentId, folderChoice.value)
})
find(HTMLElement, 'new-note').addEventListener('click', () => {
  void newNote()
})
for (const button of document.querySelectorAll('[data-choose-folder]')) {
  button.addEventListener('click', api.chooseFolder)
}
rail.addEventListener('contextmenu', (event) => {
  if (event.target === rail) openFolderMenu(null, event, rail)
})
// Sous la dernière ligne, un clic continue la note.
view.addEventListener('mousedown', (event) => {
  if (!isLoaded || (event.target !== view && event.target !== article && event.target !== page)) {
    return
  }
  if (event.clientY < body.getBoundingClientRect().bottom) return
  event.preventDefault()
  editor.focus('end')
})
// Un fichier lâché ici n'ouvre rien.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (event) => {
    if (!event.defaultPrevented && !body.contains(event.target as Node)) event.preventDefault()
  })
}
// « Aujourd’hui » a pu devenir « Hier » pendant que Notes était fermé.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) render()
})

api.onSaved(({ id, revision, otherVersion }) => {
  if (id === currentId) {
    base = revision
    isPending = false
    void reloadIfChanged()
  }
  if (otherVersion !== null) {
    toast.show(`Cette note a aussi changé ailleurs. L’autre version est dans « ${otherVersion} ».`)
  }
})
api.onStateChange(onState)
api.onRequest((request) => {
  if (request === 'new') void newNote()
  else if (noteOf(request.open)) showNote(request.open)
  else awaited = { id: request.open, isNew: false }
})
void api.getState().then(onState)
