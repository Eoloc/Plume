// Page historique : point d'entrée de history.html, affichée par le main dans
// sa propre vue, au-dessus des pages (Ctrl+H). Elle liste les pages visitées,
// de la plus récente à la plus ancienne, groupées par jour (celui de leur
// dernière visite), et les filtre au fil de la frappe. La liste arrive du main
// par portions, chargées au fil du défilement : elle reste immédiate, même
// avec des dizaines de milliers de pages.
// Tout se fait au clavier, comme dans la palette :
// - taper : filtrer ; ↑ ↓ (ou Tab, Maj+Tab) : choisir une page ;
// - Entrée : l'ouvrir ; Alt+Entrée : l'ouvrir dans un nouvel onglet ;
// - Maj+Suppr : la retirer de l'historique ; Échap : fermer.
// La page ne modifie rien elle-même : elle passe par les commandes du registre.

import { formatAddress } from '../shared/address'
import { COMMANDS } from '../shared/commands'
import type { HistoryEntry, HistoryList } from '../shared/history'
import type { PanelRequest } from '../shared/ipc'
import { commandTitle } from './commands'
import { cancelExit, cascadeRows, playExit, setOrigin } from './panel-exit'
import { setIcon } from './icons'

const ICON_GLOBE = 'globe'
const ICON_DELETE = 'dismiss'

// Distance au bas de la liste (en pixels) à partir de laquelle on charge la suite.
const LOAD_MORE_MARGIN = 400

const DAY_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long'
})
const DAY_YEAR_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric'
})
const TIME_FORMAT = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

function startOfDay(time: number): number {
  const day = new Date(time)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

// « Aujourd'hui », « Hier », « Lundi 23 novembre » (avec l'année si ce n'est
// pas l'année en cours).
function dayLabel(dayStart: number): string {
  const today = startOfDay(Date.now())
  if (dayStart === today) return 'Aujourd’hui'
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  if (dayStart === yesterday.getTime()) return 'Hier'
  const date = new Date(dayStart)
  const format = date.getFullYear() === new Date().getFullYear() ? DAY_FORMAT : DAY_YEAR_FORMAT
  const label = format.format(date)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

// Une page de la liste. Le titre et l'adresse viennent des sites visités : ils
// ne sont jamais interprétés comme du HTML (textContent seulement).
function renderRow(entry: HistoryEntry, index: number): HTMLElement {
  const row = document.createElement('div')
  row.className = 'history-row'
  row.id = `history-row-${String(index)}`
  row.setAttribute('role', 'option')
  row.dataset['index'] = String(index)

  // Comme dans la palette : l'icône du site remplace le globe une fois chargée.
  const icon = document.createElement('span')
  icon.className = 'history-row__icon'
  icon.setAttribute('aria-hidden', 'true')
  setIcon(icon, ICON_GLOBE)
  if (entry.favicon) {
    const favicon = document.createElement('img')
    favicon.className = 'history-row__favicon'
    favicon.alt = ''
    favicon.referrerPolicy = 'no-referrer'
    favicon.src = entry.favicon
    if (favicon.complete && favicon.naturalWidth > 0) {
      icon.replaceChildren(favicon)
    } else {
      favicon.addEventListener('load', () => {
        icon.replaceChildren(favicon)
      })
    }
  }

  const address = formatAddress(entry.url)
  const text = document.createElement('span')
  text.className = 'history-row__text'
  const title = document.createElement('span')
  title.className = 'history-row__title'
  title.textContent = entry.title || address
  const detail = document.createElement('span')
  detail.className = 'history-row__detail'
  detail.textContent = address
  text.append(title, detail)

  const time = document.createElement('span')
  time.className = 'history-row__time'
  time.textContent = TIME_FORMAT.format(entry.lastVisit)

  // Visible au survol et sur la page choisie ; au clavier : Maj+Suppr.
  const remove = document.createElement('button')
  remove.className = 'history-row__delete'
  remove.type = 'button'
  remove.tabIndex = -1
  setIcon(remove, ICON_DELETE)
  remove.setAttribute('aria-label', COMMANDS['history.deleteEntry'].label)
  remove.title = `${COMMANDS['history.deleteEntry'].label} (Maj+Suppr)`

  row.append(icon, text, time, remove)
  return row
}

function setupHistory(): void {
  const { commands, history, panel: historyPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#history')
  const panel = document.querySelector<HTMLElement>('.history__panel')
  const input = document.querySelector<HTMLInputElement>('.history__input')
  const list = document.querySelector<HTMLElement>('.history__list')
  const empty = document.querySelector<HTMLElement>('.history__empty')
  const clear = document.querySelector<HTMLElement>('.history__clear')
  if (!root || !panel || !input || !list || !empty || !clear) {
    throw new Error("Éléments de l'historique introuvables")
  }
  clear.title = commandTitle('history.clear')

  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0
  // Pages chargées, dans l'ordre de la liste, et leurs lignes.
  let entries: HistoryEntry[] = []
  let rows: HTMLElement[] = []
  let hasMore = false
  let isLoading = false
  // Ouverture : les premières pages, une fois chargées, arrivent en cascade.
  let cascadePending = false
  // Numéro de la liste en cours (nouvelle recherche, réouverture) : la réponse
  // d'une demande faite pour une liste précédente est ignorée.
  let listId = 0
  let selected = 0

  const select = (index: number): void => {
    if (rows.length === 0) return
    // On repart de l'autre bout de la liste après la dernière page.
    const next = ((index % rows.length) + rows.length) % rows.length
    rows[selected]?.classList.remove('is-selected')
    selected = next
    const row = rows[selected]
    row?.classList.add('is-selected')
    row?.scrollIntoView({ block: 'nearest' })
    input.setAttribute('aria-activedescendant', row?.id ?? '')
  }

  // Affiche les pages chargées, groupées par jour.
  const render = (): void => {
    const groups: HTMLElement[] = []
    let group: HTMLElement | null = null
    let groupDay = -1
    rows = entries.map((entry, index) => {
      const day = startOfDay(entry.lastVisit)
      if (!group || day !== groupDay) {
        groupDay = day
        group = document.createElement('div')
        group.className = 'history__group'
        group.setAttribute('role', 'group')
        const title = document.createElement('div')
        title.className = 'history__day'
        title.id = `history-day-${String(day)}`
        title.textContent = dayLabel(day)
        group.setAttribute('aria-labelledby', title.id)
        group.append(title)
        groups.push(group)
      }
      const row = renderRow(entry, index)
      group.append(row)
      return row
    })
    list.replaceChildren(...groups)
    list.hidden = entries.length === 0
    if (cascadePending && rows.length > 0) {
      cascadePending = false
      cascadeRows(rows)
    }
    // Message seulement une fois la liste chargée et vide.
    const text = input.value.trim()
    empty.hidden = entries.length > 0 || isLoading
    empty.textContent =
      text === ''
        ? 'Ton historique est encore une page blanche.'
        : `Rien dans ton historique pour « ${text} ».`
    selected = Math.min(selected, rows.length - 1)
    select(selected)
  }

  // Charge la portion suivante de la liste, à partir de la dernière page affichée.
  const loadMore = (): void => {
    if (isLoading) return
    isLoading = true
    const requestListId = listId
    const last = entries.at(-1)
    void history
      .list({
        text: input.value.trim(),
        after: last ? { lastVisit: last.lastVisit, id: last.id } : null
      })
      .catch((): HistoryList => ({ entries: [], hasMore: false }))
      .then((page) => {
        if (requestListId !== listId || !isOpen) return
        isLoading = false
        entries = [...entries, ...page.entries]
        hasMore = page.hasMore
        render()
        fillView()
      })
  }

  // Charge la suite quand le bas de la liste approche (ou si elle ne remplit
  // pas encore le panneau).
  const fillView = (): void => {
    const remaining = list.scrollHeight - list.scrollTop - list.clientHeight
    if (hasMore && remaining < LOAD_MORE_MARGIN) loadMore()
  }

  // Nouvelle liste (ouverture, recherche modifiée) : l'ancienne reste affichée
  // jusqu'à l'arrivée de la nouvelle, sans clignotement.
  const reload = (): void => {
    listId += 1
    isLoading = false
    entries = []
    hasMore = false
    selected = 0
    list.scrollTop = 0
    loadMore()
  }

  const open = (request: Extract<PanelRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    input.value = ''
    reload()
    // L'animation d'ouverture repart du début, même si la page était déjà ouverte.
    // (Lire la taille force le navigateur à prendre en compte le retrait de la classe.)
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    setOrigin(panel, request.origin)
    // Les premières pages arriveront en cascade.
    cascadePending = true
    input.focus()
  }

  // La page repart en s'envolant, son contenu est vidé une fois effacée,
  // puis le main la masque (panel-exit.ts).
  const close = (): void => {
    if (!isOpen) return
    isOpen = false
    root.classList.remove('is-open')
    listId += 1
    entries = []
    rows = []
    const closingId = openId
    playExit(
      root,
      () => !isOpen,
      () => {
        historyPanel.close(closingId)
      },
      () => {
        input.value = ''
        list.replaceChildren()
        empty.hidden = true
      }
    )
  }

  // La page se ferme d'abord, puis la commande part : la page web s'ouvre
  // dans l'onglet actif, ou dans un nouvel onglet.
  const openEntry = (entry: HistoryEntry | undefined, inNewTab: boolean): void => {
    if (!entry) return
    close()
    if (inNewTab) commands.run('tab.new', entry.url)
    else commands.run('navigation.go', entry.url)
  }

  // Retire la page de l'historique et de la liste ; la suivante prend sa place.
  const deleteEntry = (index: number): void => {
    const entry = entries[index]
    if (!entry) return
    commands.run('history.deleteEntry', entry.id)
    entries = entries.filter((other) => other !== entry)
    selected = index
    const scrollTop = list.scrollTop
    render()
    list.scrollTop = scrollTop
    fillView()
  }

  input.addEventListener('input', reload)

  input.addEventListener('keydown', (event) => {
    switch (event.key) {
      case 'ArrowDown':
        select(selected + 1)
        break
      case 'ArrowUp':
        select(selected - 1)
        break
      case 'Tab':
        select(selected + (event.shiftKey ? -1 : 1))
        break
      case 'Enter':
        openEntry(entries[selected], event.altKey)
        break
      case 'Delete':
        // Suppr seul efface du texte dans le champ ; Maj+Suppr retire la page.
        if (!event.shiftKey) return
        deleteEntry(selected)
        break
      default:
        return
    }
    event.preventDefault()
  })

  // Souris : survol pour choisir, clic pour ouvrir (clic du milieu ou
  // Ctrl+clic : dans un nouvel onglet). Le clavier reste dans le champ.
  const rowIndex = (target: EventTarget | null): number | null => {
    if (!(target instanceof Element)) return null
    const index = target.closest<HTMLElement>('.history-row')?.dataset['index']
    return index === undefined ? null : Number(index)
  }
  list.addEventListener('mousemove', (event) => {
    const index = rowIndex(event.target)
    if (index !== null && index !== selected) select(index)
  })
  list.addEventListener('mousedown', (event) => {
    event.preventDefault()
  })
  list.addEventListener('click', (event) => {
    const index = rowIndex(event.target)
    if (index === null) return
    if (event.target instanceof Element && event.target.closest('.history-row__delete')) {
      deleteEntry(index)
    } else {
      openEntry(entries[index], event.ctrlKey || event.altKey)
    }
  })
  list.addEventListener('auxclick', (event) => {
    const index = rowIndex(event.target)
    if (event.button === 1 && index !== null) openEntry(entries[index], true)
  })
  list.addEventListener('scroll', fillView, { passive: true })

  // « Effacer… » ouvre la palette sur les périodes à effacer ; la page se ferme.
  clear.addEventListener('click', () => {
    commands.run('history.clear')
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  })

  // Un clic à côté du panneau ferme la page.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !panel.contains(event.target)) close()
  })

  historyPanel.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })
}

setupHistory()
