// Restauration de session : les onglets ouverts de chaque espace (avec leur
// historique de navigation), leur ordre, l'onglet actif, les vues partagées,
// l'espace affiché, le dernier espace affiché de chaque profil et Plume Mail
// (s'il est affiché) sont enregistrés dans le fichier
// session.json du dossier de données de Plume (%APPDATA%\Plume sous Windows),
// puis rouverts au démarrage suivant, si le réglage « Restaurer la session »
// est activé (src/main/index.ts). Les onglets épinglés, eux, sont toujours
// rouverts : sans restauration, sur leur page d'origine.
//
// Le fichier est réécrit peu après chaque changement des onglets, et une
// dernière fois à la fermeture : même après un plantage, la session perdue se
// limite à la dernière seconde. Son format et sa relecture sont dans
// session-format.ts.
//
// Plusieurs fenêtres (PLU-137) : toutes sont dans le même fichier, qu'un seul
// endroit écrit (save, ici). Quitter Plume et fermer une fenêtre sont deux
// choses :
// - quitter (Ctrl+Q, mise à jour, arrêt de Windows) enregistre toutes les
//   fenêtres d'un coup, avant que la première ne se ferme, puis n'écrit plus
//   rien (prepareQuit) ;
// - fermer une fenêtre pendant qu'une autre reste ouverte la retire du
//   fichier : ses onglets passent à l'autre (src/main/tab-windows.ts) ;
// - fermer la dernière la laisse dans le fichier, pour le prochain démarrage.
//
// Onglets inactifs (PLU-93, src/shared/tab-sleep.ts) : la session garde aussi
// l'horloge d'usage (src/main/usage-clock.ts), le dernier affichage de chaque
// onglet et sa mise en veille sur cette horloge, et son dernier affichage en
// heure réelle. Au démarrage, l'horloge reprend où elle en était : le temps
// passé Plume fermé ne compte pas. Une session d'avant PLU-93 (lastActiveAt
// en heure réelle, sans horloge) est convertie sans rien mettre en veille ni
// ranger : chaque onglet compte comme vu à l'instant.
//
// Volume des onglets (PLU-96) : chaque onglet garde le sien ; une session
// d'avant n'en a pas, ses onglets reviennent à 100 %.
//
// Favori d'un onglet (PLU-111) : l'adresse du favori depuis lequel il a été
// ouvert, pour qu'un clic sur ce favori y revienne même après un redémarrage.
//
// Note à côté de la page (PLU-134) : son identifiant, son côté et sa part. Son
// texte est dans le dossier de Notes.

import { app, type BrowserWindow } from 'electron'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  parseSession,
  serializeSession,
  type SavedSession,
  type SavedWindow
} from './session-format'
import { getSpaces } from './spaces'
import type { TabManager } from './tabs'
import { startUsageClock, usageNow } from './usage-clock'
import { savedStateOf } from './window-state'
import { normalWindows } from './windows'

// Délai entre un changement et son enregistrement. Une page déclenche souvent
// plusieurs changements d'affilée (navigation, titre, icône) : ils sont
// enregistrés en une seule écriture.
const SAVE_DELAY_MS = 1000
// « Fermer toutes les fenêtres » (barre des tâches de Windows) les ferme l'une
// après l'autre, sans quitter Plume : fermées en moins de temps que cela,
// elles reviennent toutes au prochain démarrage.
const CLOSE_ALL_MS = 1500
// Plume tourne encore si longtemps après avoir annoncé qu'il quittait :
// quelque chose l'a retenu (installeur en échec), la session s'enregistre de nouveau.
const QUIT_TIMEOUT_MS = 20_000

// Fenêtres enregistrées, avec leurs onglets.
const sources = new Map<Electron.BrowserWindow, TabManager>()
// Fenêtres de la dernière session pas encore rouvertes : elles restent dans le
// fichier jusque-là.
let waiting: SavedWindow[] = []
// Contenu du dernier enregistrement : rien n'est réécrit s'il n'a pas changé.
let lastSaved: string | null = null
let timer: NodeJS.Timeout | null = null
let isQuittingPlume = false
// Session juste avant la dernière fermeture d'une fenêtre qui en laissait une autre.
let beforeClose: { content: string; at: number } | null = null

function sessionPath(): string {
  return join(app.getPath('userData'), 'session.json')
}

// Lit la session enregistrée ; null s'il n'y en a pas ou si le fichier est
// illisible. L'horloge d'usage démarre à la valeur enregistrée (à zéro sans
// session, ou pour une session d'avant PLU-93).
export function loadSession(): SavedSession | null {
  let session: SavedSession | null = null
  try {
    session = parseSession(JSON.parse(readFileSync(sessionPath(), 'utf8')), getSpaces())
  } catch {
    // Pas de fichier, ou un contenu qui n'est pas du JSON.
  }
  startUsageClock(session?.usageClock ?? 0)
  return session
}

// Fenêtres de la session que Plume va rouvrir après la première.
export function setWaitingWindows(windows: readonly SavedWindow[]): void {
  waiting = [...windows]
}

// La prochaine à rouvrir : elle quitte la liste, à l'appelant de la créer aussitôt.
export function takeWaitingWindow(): SavedWindow | null {
  return waiting.shift() ?? null
}

// Vrai dès que Plume quitte : une fenêtre qui se ferme n'est alors pas une
// fenêtre qu'on ferme.
export function isQuitting(): boolean {
  return isQuittingPlume
}

function sessionContent(): string {
  const open = normalWindows().flatMap((window): SavedWindow[] => {
    const tabs = sources.get(window)
    return tabs ? [{ ...tabs.getSession(), placement: savedStateOf(window) }] : []
  })
  return serializeSession({ windows: [...open, ...waiting], usageClock: usageNow() })
}

function save(): void {
  if (timer) clearTimeout(timer)
  timer = null
  // Plus aucune fenêtre : le dernier enregistrement, fait à sa fermeture, reste.
  if (isQuittingPlume || sources.size === 0) return
  write(sessionContent())
}

function write(content: string): void {
  if (content === lastSaved) return
  writeSession(content)
  lastSaved = content
}

// Enregistre bientôt la session : un onglet, ou la place d'une fenêtre, a changé.
export function saveSoon(): void {
  if (!isQuittingPlume) timer ??= setTimeout(save, SAVE_DELAY_MS)
}

// Plume quitte, ou va redémarrer sur une mise à jour : la session est
// enregistrée avec toutes ses fenêtres, tant qu'elles sont là.
export function prepareQuit(): void {
  if (isQuittingPlume) return
  save()
  isQuittingPlume = true
  setTimeout(() => {
    isQuittingPlume = false
    saveSoon()
  }, QUIT_TIMEOUT_MS).unref()
}

// Enregistre les onglets d'une fenêtre normale à chaque changement. onClose :
// appelée quand on la ferme alors qu'une autre reste ouverte (heir), pour lui
// passer ses onglets.
export function watchSession(
  window: BrowserWindow,
  tabs: TabManager,
  onClose: (heir: TabManager) => void
): void {
  sources.set(window, tabs)
  tabs.onStateChange(saveSoon)
  saveSoon()
  // Arrêt de Windows ou fermeture de la session : Plume n'a pas le temps de
  // quitter normalement (before-quit n'arrive pas).
  if (process.platform === 'win32') window.on('session-end', prepareQuit)
  // « close » arrive avant la destruction de la fenêtre : les pages sont
  // encore là, on peut lire leur historique.
  window.on('close', () => {
    if (isQuittingPlume) return
    const heir = normalWindows().flatMap((other) =>
      other === window ? [] : (sources.get(other) ?? [])
    )[0]
    if (heir) {
      const isFirstClosed = !beforeClose || Date.now() - beforeClose.at > CLOSE_ALL_MS
      if (isFirstClosed) beforeClose = { content: sessionContent(), at: Date.now() }
      onClose(heir)
      sources.delete(window)
      save()
    } else {
      save()
      if (beforeClose && Date.now() - beforeClose.at <= CLOSE_ALL_MS) write(beforeClose.content)
      sources.delete(window)
    }
  })
}

app.on('before-quit', prepareQuit)

// L'écriture est synchrone : le fichier ne fait que quelques kilo-octets, et
// une écriture qui se terminerait après la fermeture de la fenêtre serait
// perdue. On écrit d'abord un fichier temporaire, puis on le renomme : en cas
// de plantage en pleine écriture, l'ancien fichier reste intact.
function writeSession(content: string): void {
  const path = sessionPath()
  const temporaryPath = `${path}.tmp`
  try {
    writeFileSync(temporaryPath, content, 'utf8')
    renameSync(temporaryPath, path)
  } catch (error) {
    console.error("Plume : impossible d'enregistrer la session", error)
  }
}
