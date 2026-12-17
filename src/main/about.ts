// Section « À propos » des paramètres (commande « À propos de Plume ») :
// versions de Plume, d'Electron, de Chromium et de Widevine, et si Electron
// est à jour.
//
// Plume embarque le Chromium figé dans sa version d'Electron : chaque faille
// corrigée dans Chrome reste ouverte tant qu'on ne monte pas de version. Pour
// le voir d'un coup d'œil, la section compare la version utilisée à celles
// publiées par Electron (releases.json) et par castlabs, dont Plume utilise
// l'Electron avec Widevine (PLU-94, src/shared/electron-releases.ts). Ces
// requêtes partent seulement quand la page des paramètres s'ouvre, au plus une
// fois par heure : rien au démarrage.

import { app, BrowserWindow, ipcMain, net } from 'electron'
import type { AboutCheck, AboutState } from '../shared/about'
import {
  checkElectron,
  chromiumReleaseDate,
  ECS_RELEASES_URL,
  ELECTRON_RELEASES_URL,
  parseEcsReleases,
  parseReleases
} from '../shared/electron-releases'
import { IPC_CHANNELS } from '../shared/ipc'
import { blockedThisMonth } from './adblock-stats'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { onWidevineChange, widevineState } from './widevine'

const CHECK_INTERVAL_MS = 60 * 60 * 1000
const CHECK_TIMEOUT_MS = 15_000

let check: AboutCheck = { status: 'checking' }
// Heure de la dernière comparaison réussie ; 0 : jamais.
let checkedAt = 0
let isChecking = false

function aboutState(): AboutState {
  return {
    plume: app.getVersion(),
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    widevine: widevineState(),
    check,
    blockedThisMonth: blockedThisMonth()
  }
}

function notifyState(): void {
  const state = aboutState()
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.aboutStateChanged, state)
  }
}

// Les cookies ne sont pas envoyés : la requête ne dit rien de plus que
// l'adresse IP et la version de Chromium.
async function fetchJson(url: string): Promise<unknown> {
  const response = await net.fetch(url, {
    credentials: 'omit',
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`${url} : ${String(response.status)}`)
  return response.json()
}

async function compareToReleases(): Promise<void> {
  isChecking = true
  try {
    const [official, ecs] = await Promise.all([
      fetchJson(ELECTRON_RELEASES_URL),
      fetchJson(ECS_RELEASES_URL)
    ])
    const releases = parseReleases(official)
    check = {
      status: 'done',
      electron: checkElectron(process.versions.electron, releases, parseEcsReleases(ecs, releases)),
      chromiumDate: chromiumReleaseDate(process.versions.chrome, releases)
    }
    checkedAt = Date.now()
  } catch (error) {
    console.error("Plume : impossible de lire les versions publiées d'Electron", error)
    // Un échec n'efface pas un résultat déjà obtenu.
    if (check.status !== 'done') check = { status: 'failed' }
  } finally {
    isChecking = false
  }
  notifyState()
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function setupAbout(): void {
  onWidevineChange(notifyState)
  ipcMain.handle(IPC_CHANNELS.aboutGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    if (!isChecking && Date.now() - checkedAt > CHECK_INTERVAL_MS) {
      if (check.status === 'failed') check = { status: 'checking' }
      void compareToReleases()
    }
    return aboutState()
  })
}
