// Actions des commandes du registre (src/shared/commands.ts). Une commande se
// lance de deux façons, qui aboutissent toutes deux à runCommand :
// - par son raccourci clavier, intercepté ici avant d'atteindre la page ou l'interface ;
// - depuis l'interface, par IPC (boutons, barre d'adresse, bientôt la palette).

import { ipcMain } from 'electron'
import { COMMANDS, isCommandId, type CommandArgs, type CommandId } from '../shared/commands'
import { IPC_CHANNELS, MAX_ADDRESS_LENGTH, type TabId } from '../shared/ipc'
import { resolveAddress } from './address'
import { windowFromEvent } from './ipc-guard'
import { matchShortcut } from './shortcuts'
import { getTabManager, type TabManager } from './tabs'

interface CommandHandler<Arg> {
  // Vérifie l'argument reçu : il peut venir de l'interface, à qui le main ne
  // fait pas confiance aveuglément.
  isValidArg: (arg: unknown) => arg is Arg
  run: (tabs: TabManager, arg: Arg) => void
}

function isNothing(arg: unknown): arg is undefined {
  return arg === undefined
}

function isAddress(arg: unknown): arg is string {
  return typeof arg === 'string' && arg.length <= MAX_ADDRESS_LENGTH
}

// Un identifiant d'onglet valide est un entier positif ; le gestionnaire
// vérifie ensuite qu'il désigne bien un onglet de la fenêtre.
function isTabId(arg: unknown): arg is TabId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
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
    run: (tabs, address) => {
      const url = address === undefined ? null : resolveAddress(address)
      tabs.create({ url, activate: true, openerId: null })
    }
  },
  'tab.close': {
    isValidArg: optional(isTabId),
    run: (tabs, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) tabs.close(target)
    }
  },
  'tab.activate': {
    isValidArg: isTabId,
    run: (tabs, id) => {
      tabs.activate(id)
    }
  },
  'tab.next': {
    isValidArg: isNothing,
    run: (tabs) => {
      tabs.activateRelative(1)
    }
  },
  'tab.previous': {
    isValidArg: isNothing,
    run: (tabs) => {
      tabs.activateRelative(-1)
    }
  },
  'navigation.go': {
    isValidArg: isAddress,
    run: (tabs, input) => {
      tabs.go(input)
    }
  },
  // La navigation agit toujours sur la page de l'onglet actif.
  'navigation.back': {
    isValidArg: isNothing,
    run: (tabs) => {
      tabs.getActivePage()?.navigationHistory.goBack()
    }
  },
  'navigation.forward': {
    isValidArg: isNothing,
    run: (tabs) => {
      tabs.getActivePage()?.navigationHistory.goForward()
    }
  },
  'navigation.reload': {
    isValidArg: isNothing,
    run: (tabs) => {
      tabs.getActivePage()?.reload()
    }
  },
  'navigation.stop': {
    isValidArg: isNothing,
    run: (tabs) => {
      tabs.getActivePage()?.stop()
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
  const handler: CommandHandler<CommandArgs[Id]> = HANDLERS[id]
  if (tabs && handler.isValidArg(arg)) handler.run(tabs, arg)
}

// Intercepte les raccourcis du registre avant qu'ils n'atteignent la page ou
// l'interface : ils fonctionnent ainsi quel que soit l'endroit qui a le focus.
// L'action est lancée juste après l'événement : Ctrl+W ferme ainsi la page dont
// il provient sans la détruire en plein traitement.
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
      if (!window.isDestroyed()) runCommand(window, id, undefined)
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
