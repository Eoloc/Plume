// Paramètres > Général, « Note rapide partout » (PLU-133) : le raccourci qui
// ouvre la note rapide par-dessus n'importe quel logiciel. Un clic sur lui, et
// les prochaines touches le remplacent ; « Couper » s'en passe. Déjà pris par un
// autre logiciel, c'est dit ici.
//
// Pendant qu'on choisit, les raccourcis de Plume se taisent (le main est
// prévenu) : toutes les touches arrivent à cette page.

import { commandShortcuts, COMMANDS, type CommandId } from '../shared/commands'
import {
  DEFAULT_QUICK_SHORTCUT,
  formatQuickShortcut,
  readShortcut,
  type QuickShortcutState,
  type ReadShortcut
} from '../shared/quick-shortcut'
import { parseShortcut } from '../shared/shortcuts'
import { IS_MAC } from './platform'

const ABOUT = 'Ouvre une note rapide par-dessus n’importe quel logiciel, tant que Plume est ouvert.'

export interface QuickShortcutSetting {
  // La page s'ouvre : l'autre logiciel a pu rendre le raccourci depuis.
  refresh: () => void
}

// Commande de Plume qui a déjà ces touches, null sinon.
function commandWith(shortcut: string): CommandId | null {
  const held = shortcut.split('+')
  const key = held.at(-1)
  const ids = Object.keys(COMMANDS) as CommandId[]
  return (
    ids.find((id) =>
      commandShortcuts(id, IS_MAC).some((own) => {
        const parsed = parseShortcut(own, IS_MAC)
        return (
          parsed.key.toUpperCase() === key &&
          parsed.control === held.includes('Ctrl') &&
          parsed.alt === held.includes('Alt') &&
          parsed.shift === held.includes('Shift') &&
          parsed.meta === held.includes('Super')
        )
      })
    ) ?? null
  )
}

function refusal(read: ReadShortcut): string {
  switch (read.type) {
    case 'character':
      return `Ces touches écrivent « ${read.character} » : tu ne pourrais plus le taper. Essaies-en d’autres.`
    case 'tooShort':
      return 'Il faut au moins deux touches à tenir, comme Ctrl et Alt, puis une lettre.'
    default:
      return 'Termine par une lettre, un chiffre ou une touche F1 à F24.'
  }
}

export function setupQuickShortcut(panel: HTMLElement): QuickShortcutSetting {
  const { commands, frame, quickShortcut } = window.plume

  const row = panel.querySelector<HTMLElement>('[data-quick-shortcut]')
  const hint = panel.querySelector<HTMLElement>('[data-quick-shortcut-hint]')
  const button = panel.querySelector<HTMLButtonElement>('[data-quick-shortcut-record]')
  const off = panel.querySelector<HTMLButtonElement>('[data-quick-shortcut-off]')
  if (!row || !hint || !button || !off) throw new Error('Raccourci de la note rapide introuvable')

  let state: QuickShortcutState = { shortcut: '', isTaken: false }
  let isRecording = false

  const render = (): void => {
    if (isRecording) return
    const name = formatQuickShortcut(state.shortcut, IS_MAC)
    button.textContent = state.shortcut === '' ? 'Choisir…' : name
    button.setAttribute(
      'aria-label',
      state.shortcut === '' ? 'Choisir un raccourci' : `${name}. Changer le raccourci`
    )
    off.hidden = state.shortcut === ''
    row.toggleAttribute('data-taken', state.isTaken)
    if (state.isTaken) {
      hint.textContent = `${name} est déjà pris par un autre logiciel. Choisis d’autres touches.`
    } else if (state.shortcut === '') hint.textContent = `${ABOUT} Coupé pour l’instant.`
    else hint.textContent = ABOUT
  }
  const update = (next: QuickShortcutState): void => {
    state = next
    render()
  }

  const stop = (): void => {
    if (!isRecording) return
    isRecording = false
    quickShortcut.record(false)
    render()
  }
  const start = (): void => {
    isRecording = true
    quickShortcut.record(true)
    button.textContent = 'Appuie sur les touches…'
    off.hidden = true
    row.removeAttribute('data-taken')
    hint.textContent = `Par exemple ${formatQuickShortcut(DEFAULT_QUICK_SHORTCUT, IS_MAC)}. Échap pour ne rien changer.`
  }

  button.addEventListener('click', () => {
    if (isRecording) stop()
    else start()
  })
  button.addEventListener('blur', stop)
  off.addEventListener('click', () => {
    commands.run('notes.setQuickShortcut', '')
  })
  button.addEventListener('keydown', (event) => {
    if (!isRecording) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      stop()
      return
    }
    if (event.repeat) return
    const read = readShortcut({
      key: event.key,
      // Dépréciée, mais seule à donner la lettre du clavier utilisé quand Alt
      // change le caractère : c'est celle que le système compare.
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      keyCode: event.keyCode,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      isAltGraph: event.getModifierState('AltGraph')
    })
    if (read.type === 'waiting') {
      const keys = read.keys.map((key) => formatQuickShortcut(key, IS_MAC))
      button.textContent = keys.length === 0 ? 'Appuie sur les touches…' : `${keys.join('+')}+…`
      return
    }
    if (read.type !== 'shortcut') {
      hint.textContent = refusal(read)
      return
    }
    const command = commandWith(read.shortcut)
    if (command !== null) {
      hint.textContent = `Plume s’en sert déjà pour « ${COMMANDS[command].label} ». Essaies-en d’autres.`
      return
    }
    isRecording = false
    // Le main répond par le nouvel état : pris ou non.
    commands.run('notes.setQuickShortcut', read.shortcut)
  })
  // Une touche tenue seule puis relâchée : rien n'est encore choisi. Et la
  // barre d'espace, à son relâchement, ne reclique pas sur le bouton.
  button.addEventListener('keyup', (event) => {
    if (!isRecording) return
    event.preventDefault()
    button.textContent = 'Appuie sur les touches…'
  })

  const showForFrame = ({ isPrivate }: { isPrivate: boolean }): void => {
    row.hidden = isPrivate
  }
  frame.onStateChange(showForFrame)
  void frame.getState().then(showForFrame)
  quickShortcut.onStateChange(update)

  return {
    refresh: () => {
      void quickShortcut.getState().then(update)
    }
  }
}
