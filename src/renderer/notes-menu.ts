// Notes (PLU-131) : le menu d'une note ou d'un dossier (clic droit, touche Menu
// ou Maj+F10). Il éclot sous la souris et s'utilise au clavier : flèches,
// Entrée, Échap. Le clavier revient ensuite d'où il venait.

export interface MenuItem {
  label: string
  // Place actuelle de la note.
  isCurrent?: boolean
  isDanger?: boolean
  // Un trait au-dessus.
  isApart?: boolean
  run: () => void
}

export interface MenuSection {
  // Petit titre au-dessus des entrées.
  title?: string
  items: readonly MenuItem[]
}

export interface NotesMenu {
  open: (sections: readonly MenuSection[], event: MouseEvent, from: HTMLElement) => void
  close: () => void
}

// Marge avec le bord de la page.
const EDGE = 8

export function setupNotesMenu(): NotesMenu {
  const menu = document.createElement('div')
  menu.className = 'notes-menu'
  menu.setAttribute('role', 'menu')
  menu.hidden = true
  document.body.append(menu)
  let origin: HTMLElement | null = null

  const items = (): HTMLElement[] => [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')]

  const close = (isFocusBack = false): void => {
    if (menu.hidden) return
    menu.hidden = true
    menu.replaceChildren()
    if (isFocusBack && origin?.isConnected) origin.focus({ preventScroll: true })
    origin = null
  }

  const createItem = ({ label, isCurrent, isDanger, isApart, run }: MenuItem): HTMLElement => {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'notes-menu__item'
    item.textContent = label
    item.setAttribute('role', isCurrent === undefined ? 'menuitem' : 'menuitemradio')
    if (isCurrent !== undefined) item.setAttribute('aria-checked', String(isCurrent))
    item.classList.toggle('is-danger', isDanger === true)
    item.classList.toggle('is-apart', isApart === true)
    item.tabIndex = -1
    item.addEventListener('pointerenter', () => {
      item.focus({ preventScroll: true })
    })
    item.addEventListener('click', () => {
      close(true)
      run()
    })
    return item
  }

  menu.addEventListener('keydown', (event) => {
    const all = items()
    const index = all.indexOf(document.activeElement as HTMLElement)
    const go = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: -1 }[event.key]
    if (go !== undefined) all.at(go % all.length)?.focus()
    else if (event.key === 'Escape' || event.key === 'Tab') close(true)
    else return
    event.preventDefault()
    event.stopPropagation()
  })
  menu.addEventListener('contextmenu', (event) => {
    event.preventDefault()
  })
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!menu.contains(event.target as Node)) close()
    },
    true
  )
  window.addEventListener('blur', () => {
    close()
  })
  window.addEventListener('resize', () => {
    close()
  })

  return {
    open: (sections, event, from) => {
      event.preventDefault()
      close()
      origin = from
      for (const { title, items: entries } of sections) {
        const group = document.createElement('div')
        group.className = 'notes-menu__group'
        group.setAttribute('role', 'group')
        if (title !== undefined) {
          const label = document.createElement('div')
          label.className = 'notes-menu__title'
          label.textContent = title
          group.setAttribute('aria-label', title)
          group.append(label)
        }
        group.append(...entries.map(createItem))
        menu.append(group)
      }
      menu.hidden = false
      // Au clavier, l'événement n'a pas toujours de position.
      const box = from.getBoundingClientRect()
      const isPlaced = event.clientX > 0 || event.clientY > 0
      const x = isPlaced ? event.clientX : box.left + box.width / 2
      const y = isPlaced ? event.clientY : box.top + box.height / 2
      const left = Math.min(x, window.innerWidth - menu.offsetWidth - EDGE)
      const top = Math.min(y, window.innerHeight - menu.offsetHeight - EDGE)
      menu.style.left = `${String(Math.max(EDGE, left))}px`
      menu.style.top = `${String(Math.max(EDGE, top))}px`
      menu.style.transformOrigin = `${String(x - left)}px ${String(y - top)}px`
      items()[0]?.focus({ preventScroll: true })
    },
    close
  }
}
