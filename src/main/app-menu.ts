// Menu de l'application, sous macOS seulement : la barre des menus en haut de
// l'écran (Plume, Édition, Fenêtre, Aide). Sous Windows, Plume n'affiche aucun menu.
//
// Le menu Édition n'est pas décoratif : sous macOS, couper, copier, coller et
// tout sélectionner (Cmd+X, Cmd+C, Cmd+V, Cmd+A) passent par ses entrées.
// Sans lui, ces raccourcis ne font rien, ni dans les pages ni dans la palette.
//
// Les entrées propres à Plume lancent une commande du registre dans la
// fenêtre au premier plan. Leur raccourci est affiché sans être enregistré
// auprès du menu (registerAccelerator: false) : c'est watchShortcuts
// (src/main/commands.ts) qui l'intercepte, comme partout ailleurs.

import { app, Menu, type MenuItemConstructorOptions } from 'electron'
import { commandShortcuts, COMMANDS, type CommandId } from '../shared/commands'
import { runCommand } from './commands'

// Entrée qui lance une commande du registre, avec son raccourci.
// openWindow : la fenêtre au premier plan, ou une nouvelle s'il n'y en a plus.
function commandItem(
  label: string,
  id: CommandId,
  openWindow: () => Electron.BrowserWindow
): MenuItemConstructorOptions {
  const shortcut = commandShortcuts(id, true)[0]
  return {
    label,
    // Même notation que les raccourcis du registre (CmdOrCtrl+,).
    ...(shortcut ? { accelerator: shortcut, registerAccelerator: false } : {}),
    click: () => {
      runCommand(openWindow(), id, undefined)
    }
  }
}

// À appeler une fois au démarrage. openWindow : voir commandItem.
export function setupAppMenu(openWindow: () => Electron.BrowserWindow): void {
  if (process.platform !== 'darwin') return
  const template: MenuItemConstructorOptions[] = [
    {
      // Sous macOS, le premier menu porte toujours le nom de l'application.
      label: app.name,
      submenu: [
        commandItem(COMMANDS['app.about'].label, 'app.about', openWindow),
        commandItem(COMMANDS['update.check'].label + '…', 'update.check', openWindow),
        { type: 'separator' },
        commandItem('Réglages…', 'settings.open', openWindow),
        { type: 'separator' },
        { role: 'services', label: 'Services' },
        { type: 'separator' },
        { role: 'hide', label: `Masquer ${app.name}` },
        { role: 'hideOthers', label: 'Masquer les autres' },
        { role: 'unhide', label: 'Tout afficher' },
        { type: 'separator' },
        { role: 'quit', label: `Quitter ${app.name}` }
      ]
    },
    {
      label: 'Édition',
      submenu: [
        { role: 'undo', label: 'Annuler' },
        { role: 'redo', label: 'Rétablir' },
        { type: 'separator' },
        { role: 'cut', label: 'Couper' },
        { role: 'copy', label: 'Copier' },
        { role: 'paste', label: 'Coller' },
        { role: 'pasteAndMatchStyle', label: 'Coller et adapter le style' },
        { role: 'delete', label: 'Supprimer' },
        { role: 'selectAll', label: 'Tout sélectionner' }
      ]
    },
    {
      // macOS y ajoute la liste des fenêtres ouvertes.
      role: 'windowMenu',
      label: 'Fenêtre',
      submenu: [
        { role: 'minimize', label: 'Placer dans le Dock' },
        { role: 'zoom', label: 'Réduire/agrandir' },
        { role: 'togglefullscreen', label: 'Plein écran' },
        { type: 'separator' },
        { role: 'front', label: 'Tout ramener au premier plan' }
      ]
    },
    {
      // macOS y ajoute son champ de recherche dans les menus.
      role: 'help',
      label: 'Aide',
      submenu: [commandItem(COMMANDS['shortcuts.show'].label, 'shortcuts.show', openWindow)]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
