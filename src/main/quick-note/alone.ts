// La note rapide par-dessus un autre logiciel (PLU-133) : la même carte, seule,
// en bas à droite de l'écran où est la souris. Une vue ne peut vivre que dans
// une fenêtre de Plume, qui passerait devant ; elle a donc sa propre
// BrowserWindow : transparente, sans cadre, toujours au-dessus, absente de la
// barre des tâches, créée d'avance et cachée.
//
// Refermée, la note se plie et s'efface sur place, et le clavier est déjà
// revenu au logiciel d'avant.

import { app, BrowserWindow, screen } from 'electron'
import { isWebUrl } from '../../shared/address'
import { placeQuickNote, quickNoteView } from '../../shared/quick-note'
import { formatQuickShortcut } from '../../shared/quick-shortcut'
import { watchNoteMenu } from '../context-menu'
import { interfacePreferences } from '../interface-page'
import { registerInterface } from '../ipc-guard'
import { openMailto } from '../mail/mailto'
import { getSettings } from '../settings'
import { matchShortcut } from '../shortcuts'
import { getTabManager } from '../tabs'
import { watchWindowState } from '../window-controls'
import { QuickCard } from './card'

const TRANSPARENT = '#00000000'
const IS_MAC = process.platform === 'darwin'

let isQuitting = false
app.on('before-quit', () => {
  isQuitting = true
})

export interface LoneNote {
  readonly isOpen: boolean
  toggle: () => void
  // La fenêtre est créée d'avance, pour s'ouvrir tout de suite.
  prepare: () => void
  // La dernière fenêtre de Plume est fermée : celle-ci ne le garde pas ouvert.
  destroy: () => void
}

// normalWindow : fenêtre de Plume où ouvrir le lien d'une note, null sans.
export function createLoneNote(normalWindow: () => Electron.BrowserWindow | null): LoneNote {
  let current: { window: BrowserWindow; card: QuickCard } | null = null

  const create = (): { window: BrowserWindow; card: QuickCard } => {
    const window = new BrowserWindow({
      title: 'Note rapide',
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: TRANSPARENT,
      hasShadow: false,
      thickFrame: false,
      roundedCorners: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // Ni dans Alt+Tab sous Windows, ni Plume au premier plan sur un Mac.
      type: IS_MAC ? 'panel' : 'toolbar',
      webPreferences: { ...interfacePreferences(null), backgroundThrottling: false }
    })
    window.removeMenu()
    window.setAlwaysOnTop(true, 'screen-saver')
    if (IS_MAC) {
      window.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: true,
        skipTransformProcessType: true
      })
    }
    registerInterface(window, window.webContents)
    watchWindowState(window)
    watchNoteMenu(window, window.webContents)
    window.webContents.on('before-input-event', (event, input) => {
      const id = matchShortcut(input)
      if (id === null) return
      // Les raccourcis de Plume n'agissent sur aucune page d'ici.
      event.preventDefault()
      if (id === 'notes.quick' && !input.isAutoRepeat) setImmediate(close)
    })
    // Alt+F4 la referme comme Échap ; quitter Plume la ferme pour de bon.
    window.on('close', (event) => {
      if (isQuitting) return
      event.preventDefault()
      close()
    })
    const card = new QuickCard(window.webContents, {
      move: (bounds, docked) => {
        if (!window.isDestroyed()) window.setBounds(quickNoteView(bounds, docked))
      },
      onClose: close,
      onLanded: () => undefined,
      onHidden: () => {
        if (!window.isDestroyed()) window.hide()
      },
      onMouse: () => undefined,
      onMouseThrough: (isThrough) => {
        window.setIgnoreMouseEvents(isThrough, { forward: true })
      },
      openLink: (url) => {
        const target = normalWindow()
        if (!target) return
        if (isWebUrl(url)) getTabManager(target)?.openFromApp(url)
        else openMailto(target, url)
        if (target.isMinimized()) target.restore()
        target.focus()
      }
    })
    window.on('closed', () => {
      card.finish()
      if (current?.window === window) current = null
    })
    return { window, card }
  }

  const prepare = (): { window: BrowserWindow; card: QuickCard } => (current ??= create())

  const open = (): void => {
    const { window, card } = prepare()
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    card.open({
      area: workArea,
      card: placeQuickNote(workArea),
      origin: 'corner',
      passage: '',
      keys: formatQuickShortcut(getSettings().quickNoteShortcut, IS_MAC),
      isAlone: true
    })
    window.setIgnoreMouseEvents(false)
    window.show()
    window.focus()
    window.webContents.focus()
  }

  function close(): void {
    if (!current?.card.isOpen) return
    const { window, card } = current
    // Le clavier revient au logiciel d'avant, sauf si on y est déjà. Windows
    // le donne à la fenêtre juste dessous : la carte quitte donc un instant
    // l'étage des fenêtres toujours au-dessus, où est aussi la barre des tâches.
    if (window.isFocused()) {
      window.setAlwaysOnTop(false)
      window.blur()
      window.setAlwaysOnTop(true, 'screen-saver')
    }
    window.setIgnoreMouseEvents(true)
    card.close(null)
  }

  return {
    get isOpen() {
      return current?.card.isOpen ?? false
    },
    toggle: () => {
      if (current?.card.isOpen) close()
      else open()
    },
    prepare: () => {
      prepare()
    },
    destroy: () => {
      current?.window.destroy()
    }
  }
}
