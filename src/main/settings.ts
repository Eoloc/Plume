// Réglages de Plume (src/shared/settings.ts) : moteur de recherche, thème,
// style des contrôles de la fenêtre, position des onglets, restauration de la session, historique,
// téléchargements, mise en veille et rangement des onglets inactifs, ce qu'ouvre Entrée dans la palette, niveau du bloqueur de publicités, mises à jour,
// place des outils de développement, accueil du matin, retour haptique du pavé tactile (macOS), Windows Hello ou Touch ID avant de montrer un mot de passe. Ils sont enregistrés dans le fichier settings.json du
// dossier de données de Plume (%APPDATA%\Plume sous Windows), communs à toutes
// les fenêtres, et envoyés à toutes les interfaces à chaque changement. Les
// interfaces ne les modifient que par les commandes du registre, dont le main
// vérifie l'argument.

import { BrowserWindow, ipcMain } from 'electron'
import { isAbsolute } from 'node:path'
import { isAdblockLevel } from '../shared/adblock'
import { IPC_CHANNELS } from '../shared/ipc'
import { isDevToolsDock, isTabPosition } from '../shared/layout'
import {
  DEFAULT_SETTINGS,
  isFirstName,
  isMailGrouping,
  isMailImageSender,
  isMailRemoteImages,
  isPaletteEnter,
  isSearchEngineId,
  isSleepDelay,
  isThemeSetting,
  isTidyDelay,
  isWindowControlsSetting,
  MAX_MAIL_IMAGE_SENDERS,
  type Settings
} from '../shared/settings'
import { isQuickShortcut } from '../shared/quick-shortcut'
import { tidyDelayFromArchiveDelay } from '../shared/tab-sleep'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { readSettings, writeSettings } from './settings-file'

const SETTINGS_FILE = 'settings.json'
// Longueur maximale du chemin du dossier de téléchargement (celle de Windows,
// chemins longs compris).
export const MAX_FOLDER_PATH_LENGTH = 32_767

let settings: Settings = { ...DEFAULT_SETTINGS }

// Le fichier vient du disque : une valeur absente ou invalide reprend sa
// valeur par défaut. Avant settings.json, le thème et la position des onglets
// avaient leur propre fichier : on les reprend au premier démarrage.
function loadSettings(): Settings {
  const data = readSettings(SETTINGS_FILE) ?? {
    theme: readSettings('theme.json')?.['source'],
    tabPosition: readSettings('bar.json')?.['position']
  }
  const {
    searchEngine,
    theme,
    windowControlsStyle,
    tabPosition,
    restoreSession,
    recordHistory,
    downloadFolder,
    appsFolder,
    quickNoteShortcut,
    askDownloadLocation,
    sleepDelay,
    tidyDelay,
    archiveDelay,
    paletteEnter,
    adblockLevel,
    autoInstallUpdates,
    devToolsDock,
    mailRemoteImages,
    mailAskRemoteImages,
    mailImageSenders,
    mailGrouping,
    mailSound,
    mailNewsletterSound,
    mailNotifications,
    mailBarIcon,
    firstName,
    dayOpening,
    trackpadHaptics,
    verifyBeforePasswords
  } = data
  return {
    searchEngine: isSearchEngineId(searchEngine) ? searchEngine : DEFAULT_SETTINGS.searchEngine,
    theme: isThemeSetting(theme) ? theme : DEFAULT_SETTINGS.theme,
    windowControlsStyle: isWindowControlsSetting(windowControlsStyle)
      ? windowControlsStyle
      : DEFAULT_SETTINGS.windowControlsStyle,
    tabPosition: isTabPosition(tabPosition) ? tabPosition : DEFAULT_SETTINGS.tabPosition,
    restoreSession:
      typeof restoreSession === 'boolean' ? restoreSession : DEFAULT_SETTINGS.restoreSession,
    recordHistory:
      typeof recordHistory === 'boolean' ? recordHistory : DEFAULT_SETTINGS.recordHistory,
    downloadFolder: isFolderPath(downloadFolder) ? downloadFolder : DEFAULT_SETTINGS.downloadFolder,
    appsFolder: isFolderPath(appsFolder) ? appsFolder : DEFAULT_SETTINGS.appsFolder,
    quickNoteShortcut: isQuickShortcut(quickNoteShortcut)
      ? quickNoteShortcut
      : DEFAULT_SETTINGS.quickNoteShortcut,
    askDownloadLocation:
      typeof askDownloadLocation === 'boolean'
        ? askDownloadLocation
        : DEFAULT_SETTINGS.askDownloadLocation,
    sleepDelay: isSleepDelay(sleepDelay) ? sleepDelay : DEFAULT_SETTINGS.sleepDelay,
    // Avant PLU-93, un seul délai d'archivage (archiveDelay) : il devient le
    // délai de rangement, au moins 7 jours (src/shared/tab-sleep.ts).
    tidyDelay: isTidyDelay(tidyDelay) ? tidyDelay : tidyDelayFromArchiveDelay(archiveDelay),
    paletteEnter: isPaletteEnter(paletteEnter) ? paletteEnter : DEFAULT_SETTINGS.paletteEnter,
    adblockLevel: isAdblockLevel(adblockLevel) ? adblockLevel : DEFAULT_SETTINGS.adblockLevel,
    autoInstallUpdates:
      typeof autoInstallUpdates === 'boolean'
        ? autoInstallUpdates
        : DEFAULT_SETTINGS.autoInstallUpdates,
    devToolsDock: isDevToolsDock(devToolsDock) ? devToolsDock : DEFAULT_SETTINGS.devToolsDock,
    // Avant PLU-66, un simple interrupteur : « demander » (vrai) le reste.
    mailRemoteImages: isMailRemoteImages(mailRemoteImages)
      ? mailRemoteImages
      : mailAskRemoteImages === true
        ? 'ask'
        : DEFAULT_SETTINGS.mailRemoteImages,
    mailImageSenders: Array.isArray(mailImageSenders)
      ? [...new Set(mailImageSenders.filter(isMailImageSender))].slice(0, MAX_MAIL_IMAGE_SENDERS)
      : DEFAULT_SETTINGS.mailImageSenders,
    mailGrouping: isMailGrouping(mailGrouping) ? mailGrouping : DEFAULT_SETTINGS.mailGrouping,
    mailSound: typeof mailSound === 'boolean' ? mailSound : DEFAULT_SETTINGS.mailSound,
    mailNewsletterSound:
      typeof mailNewsletterSound === 'boolean'
        ? mailNewsletterSound
        : DEFAULT_SETTINGS.mailNewsletterSound,
    mailNotifications:
      typeof mailNotifications === 'boolean'
        ? mailNotifications
        : DEFAULT_SETTINGS.mailNotifications,
    mailBarIcon: typeof mailBarIcon === 'boolean' ? mailBarIcon : DEFAULT_SETTINGS.mailBarIcon,
    firstName: isFirstName(firstName) ? firstName.trim() : DEFAULT_SETTINGS.firstName,
    dayOpening: typeof dayOpening === 'boolean' ? dayOpening : DEFAULT_SETTINGS.dayOpening,
    trackpadHaptics:
      typeof trackpadHaptics === 'boolean' ? trackpadHaptics : DEFAULT_SETTINGS.trackpadHaptics,
    verifyBeforePasswords:
      typeof verifyBeforePasswords === 'boolean'
        ? verifyBeforePasswords
        : DEFAULT_SETTINGS.verifyBeforePasswords
  }
}

// Un dossier choisi (téléchargements, Notes) : un chemin complet (C:\…), jamais relatif.
export function isFolderPath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_FOLDER_PATH_LENGTH && isAbsolute(value)
}

// À appeler une seule fois au démarrage, avant tout autre module qui lit les réglages.
export function setupSettings(): void {
  settings = loadSettings()
  ipcMain.handle(IPC_CHANNELS.settingsGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return settings
  })
}

export function getSettings(): Readonly<Settings> {
  return settings
}

// Modifie des réglages, les enregistre et prévient les interfaces. Les valeurs
// doivent déjà être vérifiées (c'est le rôle des commandes).
export function updateSettings(changes: Partial<Settings>): void {
  const next = { ...settings, ...changes }
  if ((Object.keys(next) as (keyof Settings)[]).every((key) => next[key] === settings[key])) return
  settings = next
  writeSettings(SETTINGS_FILE, settings)
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.settingsStateChanged, settings)
  }
}
