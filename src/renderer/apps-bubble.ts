// Bulle du bouton Apps (PLU-132) : point d'entrée de apps-bubble.html, affichée
// par le main dans sa propre vue, sous le bouton. Elle montre les applications
// de la liste (src/shared/apps.ts), chacune avec son symbole. Un clic sur
// l'une l'affiche, ou la range si elle l'est déjà, et la bulle reste : un fond
// glisse jusqu'à l'application affichée. Quand se fermer, c'est le main qui le
// décide (src/main/apps-bubble.ts) : lui seul voit la souris passer du bouton
// à la bulle, qui sont dans deux vues. En bas, « Note rapide » (PLU-133).
//
// Pour un lecteur d'écran, c'est un menu ; flèches, Début, Fin et Entrée.

import { APPS, type AppEntry, type AppId } from '../shared/apps'
import { COMMANDS } from '../shared/commands'
import type { AppsBubbleRequest, TabsState } from '../shared/ipc'
import { tasksLeftText, unreadBadgeText, unreadLabel, unreadTitle } from '../shared/mail-badge'
import type { Point } from '../shared/motion-origin'
import { createAppSymbol } from './app-symbols'
import { commandShortcutKeys, withShortcut } from './commands'
import { createIcon } from './icons'
import { renderMailBadge, watchMailUnread } from './mail-unread'
import { cancelExit, playExit, setOrigin } from './panel-exit'
import { passMouseAround } from './pass-mouse'

function setupAppsBubble(): void {
  const { appsBubble, commands, tabs, tasksLeft } = window.plume

  const root = document.querySelector<HTMLElement>('#apps')
  const card = document.querySelector<HTMLElement>('.apps__card')
  const highlight = document.querySelector<HTMLElement>('.apps__highlight')
  if (!root || !card || !highlight) throw new Error('Éléments de la bulle Apps introuvables')

  let isOpen = false
  // Numéro de la dernière ouverture, rappelé au main une fois la bulle effacée.
  let openId = 0
  let shownApp: AppId | null = null

  // ----- Les applications -----

  // Pastille d'un symbole : les mails non lus, les tâches du jour qui restent.
  const createBadge = (icon: HTMLElement): HTMLElement => {
    const badge = document.createElement('span')
    badge.className = 'mail-badge'
    badge.hidden = true
    badge.setAttribute('aria-hidden', 'true')
    icon.append(badge)
    return badge
  }
  let showTasksLeft: (left: number) => void = () => undefined

  const createTile = ({ id, label, command, counter }: AppEntry, index: number): HTMLElement => {
    const tile = document.createElement('button')
    tile.type = 'button'
    tile.className = 'apps__tile app-tile'
    tile.setAttribute('role', 'menuitemcheckbox')
    tile.setAttribute('aria-label', label)
    tile.title = withShortcut(label, command)
    tile.tabIndex = -1
    tile.dataset['app'] = id
    tile.style.setProperty('--apps-index', String(index))

    const icon = document.createElement('span')
    icon.className = 'apps__icon'
    icon.append(createAppSymbol(id))
    const name = document.createElement('span')
    name.textContent = label
    tile.append(icon, name)

    if (counter === 'mailUnread') {
      const badge = createBadge(icon)
      watchMailUnread((unread) => {
        renderMailBadge(badge, unread)
        const count = unread.count ?? 0
        tile.setAttribute('aria-label', unreadLabel(label, count, unread.needsReconnect))
        tile.title = unreadTitle(count, unread.needsReconnect, withShortcut(label, command))
      })
    }
    if (counter === 'tasksLeft') {
      const badge = createBadge(icon)
      showTasksLeft = (left) => {
        const text = unreadBadgeText(left)
        badge.hidden = text === ''
        if (badge.textContent !== text) badge.textContent = text
        const full = left === 0 ? '' : tasksLeftText(left)
        tile.setAttribute('aria-label', full === '' ? label : `${label}, ${full}`)
        tile.title = [withShortcut(label, command), full].filter((part) => part !== '').join('\n')
      }
    }

    tile.addEventListener('click', (event) => {
      // Cliquée, le clavier va à l'application : on peut y écrire tout de
      // suite. Choisie avec Entrée, il reste à la bulle, pour les flèches.
      if (event.detail > 0) appsBubble.release()
      commands.run(command)
    })
    return tile
  }
  const tiles = APPS.map(createTile)
  card.style.setProperty('--apps-count', String(APPS.length))
  tasksLeft.onChange((left) => {
    showTasksLeft(left)
  })

  // Tout en bas, la note rapide (PLU-133) : elle sort elle aussi du bouton.
  const quick = document.createElement('button')
  quick.type = 'button'
  quick.className = 'apps__quick'
  quick.setAttribute('role', 'menuitem')
  quick.tabIndex = -1
  const keys = document.createElement('kbd')
  keys.textContent = commandShortcutKeys('notes.quick').join(' ')
  quick.append(createIcon('edit'), COMMANDS['notes.quick'].label, keys)
  quick.addEventListener('click', () => {
    commands.run('notes.quick', 'apps')
  })
  card.append(...tiles, quick)
  // Ce qu'on parcourt au clavier.
  const items = [...tiles, quick]

  // Le fond glisse d'une application à l'autre ; venu de rien, il apparaît à
  // sa place.
  const onTabs = (state: TabsState): void => {
    if (state.shownApp === shownApp) return
    highlight.classList.toggle('is-gliding', shownApp !== null && state.shownApp !== null)
    shownApp = state.shownApp
    highlight.classList.toggle('is-shown', shownApp !== null)
    const index = APPS.findIndex(({ id }) => id === shownApp)
    if (index >= 0) highlight.style.setProperty('--apps-index', String(index))
    for (const tile of tiles) {
      tile.setAttribute('aria-checked', String(tile.dataset['app'] === shownApp))
    }
  }
  for (const tile of tiles) tile.setAttribute('aria-checked', 'false')
  tabs.onStateChange(onTabs)
  void tabs.getState().then(onTabs)

  // ----- Au clavier (Échap est au main, où que soit le clavier) -----

  const focusTile = (index: number): void => {
    items.at(index % items.length)?.focus()
  }
  card.addEventListener('keydown', (event) => {
    const current = items.findIndex((item) => item === document.activeElement)
    const steps: Record<string, number> = {
      ArrowRight: current + 1,
      ArrowDown: current + 1,
      ArrowLeft: current < 0 ? -1 : current - 1,
      ArrowUp: current < 0 ? -1 : current - 1,
      Home: 0,
      End: -1,
      Tab: event.shiftKey ? (current < 0 ? -1 : current - 1) : current + 1
    }
    const target = steps[event.key]
    if (target === undefined) return
    event.preventDefault()
    focusTile(target)
  })

  // ----- Ce qui tombe sur l'ombre va à ce qu'il y a dessous -----

  passMouseAround(
    ({ target }) => !isOpen || !(target instanceof Node) || !card.contains(target),
    appsBubble.mouse
  )
  document.addEventListener('contextmenu', (event) => {
    event.preventDefault()
  })

  // ----- Ouverture et fermeture -----

  const show = (request: Extract<AppsBubbleRequest, { type: 'show' }>): void => {
    openId = request.openId
    isOpen = true
    // Les fichiers de Tâches ne sont lus qu'à la première ouverture.
    void tasksLeft.get().then((left) => {
      showTasksLeft(left)
    })
    // Rouverte pendant sa sortie, elle reprend sa place aussitôt.
    cancelExit(root)
    root.classList.toggle('is-above', request.isAbove)
    root.classList.add('is-open')
    move(request.origin)
    // Ouverte au clavier, l'application affichée (ou la première) est choisie ;
    // à la souris, aucune, mais les flèches marchent.
    if (request.isKeyboard)
      focusTile(
        Math.max(
          0,
          APPS.findIndex(({ id }) => id === shownApp)
        )
      )
    else card.focus()
  }
  const move = (origin: Point): void => {
    setOrigin(card, origin)
  }
  const hide = (): void => {
    if (!isOpen) return
    isOpen = false
    const closing = openId
    playExit(
      root,
      () => !isOpen && openId === closing,
      () => {
        appsBubble.hidden(closing)
      },
      () => {
        root.classList.remove('is-open')
      }
    )
  }
  appsBubble.onRequest((request) => {
    if (request.type === 'show') show(request)
    else if (request.type === 'move') move(request.origin)
    else hide()
  })
}

setupAppsBubble()
