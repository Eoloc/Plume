// Actions des commandes du registre (src/shared/commands.ts). Une commande se
// lance de deux façons, qui aboutissent toutes deux à runCommand :
// - par son raccourci clavier, intercepté ici avant d'atteindre la page ou l'interface ;
// - depuis l'interface, par IPC (boutons, palette).

import { ipcMain } from 'electron'
import { COMMANDS, isCommandId, type CommandArgs, type CommandId } from '../shared/commands'
import type { HistoryEntryId } from '../shared/history'
import { IPC_CHANNELS, MAX_ADDRESS_LENGTH, type TabId } from '../shared/ipc'
import { resolveAddress } from '../shared/address'
import { getBar, type Bar } from './bar'
import { clearHistory, deleteHistoryEntry } from './history'
import { windowFromEvent } from './ipc-guard'
import { getPalette, type Palette } from './palette'
import { getPanels, type Panels } from './panels'
import { getSettings, updateSettings } from './settings'
import { matchShortcut } from './shortcuts'
import { setSpaceColor } from './space-color'
import { getTabManager, type TabManager } from './tabs'
import { setTheme, toggleTheme } from './theme'

// Ce sur quoi agissent les commandes dans une fenêtre.
interface CommandContext {
  tabs: TabManager
  palette: Palette
  bar: Bar
  panels: Panels
}

interface CommandHandler<Arg> {
  // Vérifie l'argument reçu : il peut venir de l'interface, à qui le main ne
  // fait pas confiance aveuglément.
  isValidArg: (arg: unknown) => arg is Arg
  run: (context: CommandContext, arg: Arg) => void
}

function isNothing(arg: unknown): arg is undefined {
  return arg === undefined
}

function isBoolean(arg: unknown): arg is boolean {
  return typeof arg === 'boolean'
}

// Une largeur en pixels ; la barre la ramène ensuite entre ses limites.
function isWidth(arg: unknown): arg is number {
  return typeof arg === 'number' && Number.isFinite(arg)
}

function isAddress(arg: unknown): arg is string {
  return typeof arg === 'string' && arg.length <= MAX_ADDRESS_LENGTH
}

// Un identifiant d'onglet valide est un entier positif ; le gestionnaire
// vérifie ensuite qu'il désigne bien un onglet de la fenêtre.
function isTabId(arg: unknown): arg is TabId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

// De même pour une page de l'historique.
function isHistoryEntryId(arg: unknown): arg is HistoryEntryId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

// Position dans la liste des onglets : un entier positif ou nul ; le
// gestionnaire ramène une position trop grande à la fin de la liste.
function isTabMove(arg: unknown): arg is CommandArgs['tab.move'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, index } = arg as Record<string, unknown>
  return isTabId(id) && Number.isSafeInteger(index) && (index as number) >= 0
}

// Rend un argument facultatif : undefined est aussi accepté.
function optional<T>(isValid: (arg: unknown) => arg is T) {
  return (arg: unknown): arg is T | undefined => arg === undefined || isValid(arg)
}

// L'action de chaque commande. TypeScript exige une entrée par commande du
// registre : on ne peut pas déclarer une commande et oublier son action.
const HANDLERS: { [Id in CommandId]: CommandHandler<CommandArgs[Id]> } = {
  'tab.new': {
    isValidArg: optional(isAddress),
    run: ({ tabs, palette }, address) => {
      // Sans adresse, pas d'onglet vide : la palette s'ouvre, et l'onglet n'est
      // créé qu'une fois l'adresse ou la recherche choisie (comme dans Arc).
      const url = address === undefined ? null : resolveAddress(address, getSettings().searchEngine)
      if (url === null) palette.toggle('newTab')
      else tabs.create({ url, activate: true, openerId: null })
    }
  },
  'tab.close': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) tabs.close(target)
    }
  },
  'tab.activate': {
    isValidArg: isTabId,
    run: ({ tabs }, id) => {
      tabs.activate(id)
    }
  },
  'tab.next': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.activateRelative(1)
    }
  },
  'tab.previous': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.activateRelative(-1)
    }
  },
  'tab.move': {
    isValidArg: isTabMove,
    run: ({ tabs }, { id, index }) => {
      tabs.move(id, index)
    }
  },
  'navigation.go': {
    isValidArg: isAddress,
    run: ({ tabs }, input) => {
      tabs.go(input)
    }
  },
  // La navigation agit toujours sur la page de l'onglet actif.
  'navigation.back': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.getActivePage()?.navigationHistory.goBack()
    }
  },
  'navigation.forward': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.getActivePage()?.navigationHistory.goForward()
    }
  },
  'navigation.reload': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.getActivePage()?.reload()
    }
  },
  'navigation.stop': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.getActivePage()?.stop()
    }
  },
  'palette.open': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('search')
    }
  },
  'palette.openAddress': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('address')
    }
  },
  'settings.open': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.toggle('settings')
    }
  },
  // Le thème est commun à toutes les fenêtres.
  'theme.toggle': {
    isValidArg: isNothing,
    run: () => {
      toggleTheme()
    }
  },
  'theme.choose': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('theme')
    }
  },
  'theme.light': {
    isValidArg: isNothing,
    run: () => {
      setTheme('light')
    }
  },
  'theme.dark': {
    isValidArg: isNothing,
    run: () => {
      setTheme('dark')
    }
  },
  'theme.system': {
    isValidArg: isNothing,
    run: () => {
      setTheme('system')
    }
  },
  // Le moteur de recherche est commun à toutes les fenêtres.
  'search.engine': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('searchEngine')
    }
  },
  'search.engineGoogle': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'google' })
    }
  },
  'search.engineDuckDuckGo': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'duckduckgo' })
    }
  },
  'search.engineBing': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'bing' })
    }
  },
  'search.engineQwant': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'qwant' })
    }
  },
  'search.engineEcosia': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'ecosia' })
    }
  },
  // Pris en compte au prochain démarrage (src/main/index.ts).
  'session.toggleRestore': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ restoreSession: !getSettings().restoreSession })
    }
  },
  'history.open': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.toggle('history')
    }
  },
  'history.clear': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('historyClear')
    }
  },
  // L'historique est commun à toutes les fenêtres.
  'history.clearHour': {
    isValidArg: isNothing,
    run: () => {
      clearHistory('hour')
    }
  },
  'history.clearToday': {
    isValidArg: isNothing,
    run: () => {
      clearHistory('today')
    }
  },
  'history.clearAll': {
    isValidArg: isNothing,
    run: () => {
      clearHistory('all')
    }
  },
  'history.deleteEntry': {
    isValidArg: isHistoryEntryId,
    run: (_context, id) => {
      deleteHistoryEntry(id)
    }
  },
  'history.toggleRecording': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ recordHistory: !getSettings().recordHistory })
    }
  },
  'bar.toggle': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      bar.toggle()
    }
  },
  'bar.resize': {
    isValidArg: isWidth,
    run: ({ bar }, width) => {
      bar.resize(width)
    }
  },
  'bar.peek': {
    isValidArg: isBoolean,
    run: ({ bar }, isPeeking) => {
      bar.peek(isPeeking)
    }
  },
  'bar.position': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('tabPosition')
    }
  },
  'bar.positionLeft': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      void bar.setPosition('left')
    }
  },
  'bar.positionRight': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      void bar.setPosition('right')
    }
  },
  'bar.positionTop': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      void bar.setPosition('top')
    }
  },
  'bar.positionBottom': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      void bar.setPosition('bottom')
    }
  },
  // La couleur de l'espace est commune à toutes les fenêtres.
  'space.color': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('spaceColor')
    }
  },
  'space.colorGray': {
    isValidArg: isNothing,
    run: () => {
      setSpaceColor('gray')
    }
  },
  'space.colorBlue': {
    isValidArg: isNothing,
    run: () => {
      setSpaceColor('blue')
    }
  },
  'space.colorGreen': {
    isValidArg: isNothing,
    run: () => {
      setSpaceColor('green')
    }
  },
  'space.colorViolet': {
    isValidArg: isNothing,
    run: () => {
      setSpaceColor('violet')
    }
  },
  'space.colorRose': {
    isValidArg: isNothing,
    run: () => {
      setSpaceColor('rose')
    }
  },
  'space.colorAmber': {
    isValidArg: isNothing,
    run: () => {
      setSpaceColor('amber')
    }
  }
}

// Lance une commande dans une fenêtre, si son argument est valide.
// Le paramètre Id relie la commande à son action : TypeScript sait ainsi que
// l'argument validé est bien celui qu'attend cette action-là.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
function runCommand<Id extends CommandId>(
  window: Electron.BrowserWindow,
  id: Id,
  arg: unknown
): void {
  const tabs = getTabManager(window)
  const palette = getPalette(window)
  const bar = getBar(window)
  const panels = getPanels(window)
  const handler: CommandHandler<CommandArgs[Id]> = HANDLERS[id]
  if (tabs && palette && bar && panels && handler.isValidArg(arg)) {
    handler.run({ tabs, palette, bar, panels }, arg)
  }
}

// Intercepte les raccourcis du registre avant qu'ils n'atteignent la page ou
// l'interface : ils fonctionnent ainsi quel que soit l'endroit qui a le focus.
// L'action est lancée juste après l'événement : Ctrl+W ferme ainsi la page dont
// il provient sans la détruire en plein traitement. Si la palette est ouverte,
// elle garde ensuite le clavier : Ctrl+Tab change d'onglet sans la fermer.
export function watchShortcuts(
  window: Electron.BrowserWindow,
  webContents: Electron.WebContents
): void {
  webContents.on('before-input-event', (event, input) => {
    const id = matchShortcut(input)
    if (!id) return
    // Même ignorée, une répétition est bloquée : sinon le menu par défaut
    // d'Electron (invisible) la traiterait, et Ctrl+W fermerait la fenêtre.
    event.preventDefault()
    if (input.isAutoRepeat && !COMMANDS[id].repeatable) return
    setImmediate(() => {
      if (window.isDestroyed()) return
      runCommand(window, id, undefined)
      getPalette(window)?.refocus()
    })
  })
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerCommands(): void {
  ipcMain.on(IPC_CHANNELS.commandsRun, (event, id: unknown, arg: unknown) => {
    const window = windowFromEvent(event)
    if (window && isCommandId(id)) runCommand(window, id, arg)
  })
}
