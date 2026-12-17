// Page des téléchargements : point d'entrée de downloads.html, affichée par le
// main dans sa propre vue, au-dessus des pages (Ctrl+J). Elle liste les
// fichiers téléchargés, du plus récent au plus ancien, avec la progression de
// ceux en cours, et suit la liste que le main lui renvoie à chaque changement.
// Tout se fait au clavier :
// - ↑ ↓ (ou Tab, Maj+Tab) : choisir un fichier ;
// - Entrée : l'ouvrir ; Maj+Entrée : l'afficher dans son dossier ;
// - Espace : mettre en pause ou reprendre ;
// - Suppr : annuler le téléchargement en cours, ou retirer le fichier de la liste ;
// - Échap : fermer.
// La page ne modifie rien elle-même : elle passe par les commandes du registre.

import { formatDomain } from '../shared/address'
import { COMMANDS, isCommandId } from '../shared/commands'
import {
  canRunDownloadAction,
  downloadProgress,
  formatBytes,
  isActiveDownload,
  type Download,
  type DownloadId
} from '../shared/downloads'
import type { PanelRequest } from '../shared/ipc'
import { commandTitle } from './commands'
import { cancelExit, cascadeRows, playExit, setOrigin } from './panel-exit'
import { setIcon, type IconName } from './icons'

// Boutons d'une ligne : chacun lance la commande du même nom sur son fichier.
type RowCommand =
  | 'download.pause'
  | 'download.resume'
  | 'download.cancel'
  | 'download.showInFolder'
  | 'download.remove'

function isRowCommand(value: unknown): value is RowCommand {
  return (
    value === 'download.pause' ||
    value === 'download.resume' ||
    value === 'download.cancel' ||
    value === 'download.showInFolder' ||
    value === 'download.remove'
  )
}

// Icônes des boutons d'une ligne.
const ROW_ICONS: Readonly<Record<RowCommand, IconName>> = {
  'download.pause': 'pause',
  'download.resume': 'play',
  'download.cancel': 'dismiss',
  'download.showInFolder': 'folder-open',
  'download.remove': 'dismiss'
}
const ICON_FILE = 'document'
const ICON_FAILED = 'warning'

const TIME_FORMAT = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const PERCENT_FORMAT = new Intl.NumberFormat('fr-FR', {
  style: 'percent',
  maximumFractionDigits: 0
})

// Boutons proposés pour un fichier, selon son état.
function rowCommands(download: Download): RowCommand[] {
  if (download.state === 'progressing') return ['download.pause', 'download.cancel']
  if (download.state === 'paused') return ['download.resume', 'download.cancel']
  const commands: RowCommand[] = []
  if (canRunDownloadAction('resume', download)) commands.push('download.resume')
  if (canRunDownloadAction('showInFolder', download)) commands.push('download.showInFolder')
  commands.push('download.remove')
  return commands
}

// Heure de fin pour un fichier d'aujourd'hui, sinon sa date.
function formatEnd(time: number): string {
  const isToday = new Date(time).toDateString() === new Date().toDateString()
  return isToday ? TIME_FORMAT.format(time) : DATE_FORMAT.format(time)
}

// « 5,1 Mo sur 12 Mo », ou « 5,1 Mo » si la taille est inconnue.
function formatReceived(download: Download): string {
  const received = formatBytes(download.receivedBytes)
  return download.totalBytes > 0 ? `${received} sur ${formatBytes(download.totalBytes)}` : received
}

// Ligne de précision sous le nom du fichier.
function rowDetail(download: Download): string {
  const site = formatDomain(download.url)
  switch (download.state) {
    case 'progressing': {
      const progress = downloadProgress(download)
      const percent = progress === null ? '' : `${PERCENT_FORMAT.format(progress)} · `
      return `${percent}${formatReceived(download)} · ${site}`
    }
    case 'paused':
      return `En pause · ${formatReceived(download)}`
    case 'completed':
      if (download.isMissing) return 'Fichier supprimé ou déplacé'
      return [
        formatBytes(download.totalBytes || download.receivedBytes),
        site,
        formatEnd(download.endTime ?? download.startTime)
      ].join(' · ')
    case 'cancelled':
      return `Annulé · ${site}`
    case 'interrupted':
      return download.canResume
        ? `Interrompu · ${formatReceived(download)}`
        : `Interrompu, sans reprise possible · ${site}`
  }
}

// Éléments d'une ligne, gardés d'un rendu à l'autre : pendant un
// téléchargement, seuls le texte et la barre de progression changent, sans
// recréer la ligne (la barre glisse au lieu de sauter).
interface Row {
  root: HTMLElement
  icon: HTMLElement
  name: HTMLElement
  detail: HTMLElement
  progress: HTMLElement
  actions: HTMLElement
  // Boutons affichés, pour ne les recréer qu'à un changement d'état.
  commandsKey: string
}

function createRow(id: DownloadId): Row {
  const root = document.createElement('div')
  root.className = 'download-row'
  root.id = `download-row-${String(id)}`
  root.setAttribute('role', 'option')
  root.dataset['id'] = String(id)

  const icon = document.createElement('span')
  icon.className = 'download-row__icon'
  icon.setAttribute('aria-hidden', 'true')

  const text = document.createElement('span')
  text.className = 'download-row__text'
  const name = document.createElement('span')
  name.className = 'download-row__name'
  const detail = document.createElement('span')
  detail.className = 'download-row__detail'
  const track = document.createElement('span')
  track.className = 'download-row__track'
  track.setAttribute('aria-hidden', 'true')
  const progress = document.createElement('span')
  progress.className = 'download-row__progress'
  track.append(progress)
  text.append(name, detail, track)

  const actions = document.createElement('span')
  actions.className = 'download-row__actions'

  root.append(icon, text, actions)
  return { root, icon, name, detail, progress, actions, commandsKey: '' }
}

// Met une ligne à jour. Le nom et l'adresse viennent des sites : ils ne sont
// jamais interprétés comme du HTML (textContent seulement).
function updateRow(row: Row, download: Download): void {
  const { root } = row
  const isFailed =
    download.state === 'interrupted' || (download.state === 'completed' && download.isMissing)
  root.dataset['state'] = download.state
  root.classList.toggle('is-failed', isFailed)
  root.classList.toggle('is-indeterminate', downloadProgress(download) === null)
  const icon = isFailed ? ICON_FAILED : ICON_FILE
  setIcon(row.icon, icon)
  if (row.name.textContent !== download.filename) row.name.textContent = download.filename
  const detail = rowDetail(download)
  if (row.detail.textContent !== detail) row.detail.textContent = detail
  root.title = `${download.path}\n${download.url}`
  row.progress.style.setProperty('--download-progress', String(downloadProgress(download) ?? 0))

  const commands = rowCommands(download)
  const commandsKey = commands.join(' ')
  if (commandsKey === row.commandsKey) return
  row.commandsKey = commandsKey
  row.actions.replaceChildren(
    ...commands.map((id) => {
      const button = document.createElement('button')
      button.className = 'download-row__action'
      button.type = 'button'
      button.tabIndex = -1
      button.dataset['command'] = id
      setIcon(button, ROW_ICONS[id])
      button.setAttribute('aria-label', COMMANDS[id].label)
      button.title = COMMANDS[id].label
      return button
    })
  )
}

function setupDownloads(): void {
  const { commands, downloads, panel: downloadsPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#downloads')
  const panel = document.querySelector<HTMLElement>('.downloads__panel')
  const list = document.querySelector<HTMLElement>('.downloads__list')
  const empty = document.querySelector<HTMLElement>('.downloads__empty')
  const clear = document.querySelector<HTMLButtonElement>(
    '.downloads__button[data-command="download.clearList"]'
  )
  if (!root || !panel || !list || !empty || !clear) {
    throw new Error('Éléments de la page des téléchargements introuvables')
  }
  // Infobulle des boutons de l'en-tête : le libellé de leur commande.
  for (const button of document.querySelectorAll<HTMLElement>('.downloads__button')) {
    const id = button.dataset['command']
    if (isCommandId(id)) button.title = commandTitle(id)
  }

  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0
  let state: Download[] = []
  const rows = new Map<DownloadId, Row>()
  // Fichier choisi : il le reste quand la liste change (nouveau téléchargement en tête…).
  let selectedId: DownloadId | null = null

  const select = (id: DownloadId | null, scroll = true): void => {
    if (selectedId !== null) rows.get(selectedId)?.root.classList.remove('is-selected')
    selectedId = id
    const row = id === null ? undefined : rows.get(id)
    row?.root.classList.add('is-selected')
    if (scroll) row?.root.scrollIntoView({ block: 'nearest' })
    list.setAttribute('aria-activedescendant', row?.root.id ?? '')
  }

  // Fichier à `offset` places du fichier choisi, en repartant de l'autre bout.
  const selectRelative = (offset: number): void => {
    const count = state.length
    if (count === 0) return
    const index = Math.max(
      0,
      state.findIndex((download) => download.id === selectedId)
    )
    select(state[(((index + offset) % count) + count) % count]?.id ?? null)
  }

  const render = (): void => {
    const ids = new Set(state.map((download) => download.id))
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.root.remove()
        rows.delete(id)
      }
    }
    const ordered = state.map((download) => {
      let row = rows.get(download.id)
      if (!row) {
        row = createRow(download.id)
        rows.set(download.id, row)
      }
      updateRow(row, download)
      return row.root
    })
    // Les lignes ne sont déplacées que si l'ordre a changé (nouveau
    // téléchargement) : déplacer une ligne interromprait sa barre de progression.
    const current = [...list.children]
    if (current.length !== ordered.length || ordered.some((row, index) => current[index] !== row)) {
      list.replaceChildren(...ordered)
    }
    list.hidden = state.length === 0
    empty.hidden = state.length > 0
    // Rien à effacer tant que tous les fichiers sont en cours.
    clear.disabled = state.every(isActiveDownload)
    // Le fichier choisi a disparu de la liste : le premier prend sa place.
    if (selectedId === null || !ids.has(selectedId)) select(state[0]?.id ?? null, false)
  }

  const selectedDownload = (): Download | undefined =>
    state.find((download) => download.id === selectedId)

  const open = (request: Extract<PanelRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    // La page s'ouvre sur le téléchargement le plus récent.
    list.scrollTop = 0
    select(state[0]?.id ?? null)
    // L'animation d'ouverture repart du début, même si la page était déjà ouverte.
    // (Lire la taille force le navigateur à prendre en compte le retrait de la classe.)
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    setOrigin(panel, request.origin)
    // Les premiers fichiers arrivent en cascade.
    cascadeRows(list.children as HTMLCollectionOf<HTMLElement>)
    list.focus()
  }

  // La page repart en s'envolant, puis le main la masque (panel-exit.ts).
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    root.classList.remove('is-open')
    const closingId = openId
    playExit(
      root,
      () => !isOpen,
      () => {
        downloadsPanel.close(closingId)
      }
    )
  }

  // Ouvrir le fichier ferme la page : il s'ouvre dans son application.
  const openFile = (download: Download | undefined): void => {
    if (!download || !canRunDownloadAction('open', download)) return
    close()
    commands.run('download.open', download.id)
  }

  document.addEventListener('keydown', (event) => {
    if (!isOpen) return
    const download = selectedDownload()
    switch (event.key) {
      case 'ArrowDown':
        selectRelative(1)
        break
      case 'ArrowUp':
        selectRelative(-1)
        break
      case 'Tab':
        selectRelative(event.shiftKey ? -1 : 1)
        break
      case 'Enter':
        if (event.shiftKey) {
          if (download) commands.run('download.showInFolder', download.id)
        } else {
          openFile(download)
        }
        break
      case ' ':
        if (download?.state === 'progressing') commands.run('download.pause', download.id)
        else if (download) commands.run('download.resume', download.id)
        break
      case 'Delete':
        if (download && isActiveDownload(download)) commands.run('download.cancel', download.id)
        else if (download) commands.run('download.remove', download.id)
        break
      case 'Escape':
        close()
        break
      default:
        return
    }
    event.preventDefault()
  })

  // Souris : survol pour choisir, clic pour ouvrir le fichier ; les boutons
  // d'une ligne lancent leur commande. Le clavier reste sur la liste.
  const rowId = (target: EventTarget | null): DownloadId | null => {
    if (!(target instanceof Element)) return null
    const id = target.closest<HTMLElement>('.download-row')?.dataset['id']
    return id === undefined ? null : Number(id)
  }
  list.addEventListener('mousemove', (event) => {
    const id = rowId(event.target)
    if (id !== null && id !== selectedId) select(id, false)
  })
  list.addEventListener('mousedown', (event) => {
    event.preventDefault()
  })
  list.addEventListener('click', (event) => {
    const id = rowId(event.target)
    if (id === null || !(event.target instanceof Element)) return
    const command = event.target.closest<HTMLElement>('[data-command]')?.dataset['command']
    if (isRowCommand(command)) commands.run(command, id)
    else openFile(state.find((download) => download.id === id))
  })

  // Boutons de l'en-tête : ouvrir le dossier, effacer la liste. Ils ne
  // prennent pas le clavier, qui reste sur la liste.
  for (const button of document.querySelectorAll<HTMLElement>('.downloads__button')) {
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
    button.addEventListener('click', () => {
      const id = button.dataset['command']
      if (id === 'download.openFolder' || id === 'download.clearList') commands.run(id)
    })
  }

  // Un clic à côté du panneau ferme la page.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !panel.contains(event.target)) close()
  })

  downloadsPanel.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })

  const onChange = (next: Download[]): void => {
    state = next
    render()
  }
  downloads.onStateChange(onChange)
  void downloads.getState().then(onChange)
}

setupDownloads()
