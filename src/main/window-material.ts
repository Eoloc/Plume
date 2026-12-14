// Matière de la fenêtre (PLU-86, docs/DA.md). Sous Windows 11, le fond de la
// fenêtre est Mica : la matière du système, qui laisse deviner le fond
// d'écran, flouté et très atténué, derrière le cadre. Le cadre de Plume
// (src/renderer/main.ts) y pose alors la teinte de l'espace en
// semi-transparence. Ailleurs (Windows 10, macOS, Linux), le fond reste la
// teinte pleine de l'espace (src/main/space-color.ts).
//
// Mica n'est peint par Windows que derrière les zones transparentes de la
// fenêtre : son fond doit donc rester transparent, et l'interface du cadre
// aussi (elle l'est déjà autour des pages).

import { release } from 'node:os'
import type { BrowserWindowConstructorOptions } from 'electron'

// Première version de Windows 11 où Electron sait poser Mica
// (backgroundMaterial) : la 22H2, numéro de build 22621.
const MICA_MIN_BUILD = 22_621

// Fond d'une fenêtre sous Mica : transparent, pour laisser voir la matière.
const MICA_BACKGROUND = '#00000000'

// Vrai si Windows sait peindre Mica derrière la fenêtre. os.release() donne
// « 10.0.22631 » sous Windows 11 23H2 (Windows 11 garde le numéro 10.0).
function supportsMica(): boolean {
  if (process.platform !== 'win32') return false
  const build = Number(release().split('.')[2])
  return Number.isInteger(build) && build >= MICA_MIN_BUILD
}

const HAS_MICA = supportsMica()

// Fenêtres de Plume posées sur Mica (pas les fenêtres surgissantes des sites).
const micaWindows = new WeakSet<Electron.BrowserWindow>()

// Options d'une fenêtre de Plume : Mica et un fond transparent là où Windows
// le permet, rien ailleurs (le fond est alors la teinte de l'espace, posée
// par space-color.ts avant l'affichage).
export function windowMaterialOptions(): BrowserWindowConstructorOptions {
  return HAS_MICA ? { backgroundMaterial: 'mica', backgroundColor: MICA_BACKGROUND } : {}
}

// À appeler juste après la création d'une fenêtre de Plume.
export function watchWindowMaterial(window: Electron.BrowserWindow): void {
  if (HAS_MICA) micaWindows.add(window)
}

export function hasMica(window: Electron.BrowserWindow): boolean {
  return micaWindows.has(window)
}

// Fond d'une fenêtre : transparent sous Mica, sinon la teinte pleine donnée.
export function windowBackground(window: Electron.BrowserWindow, color: string): string {
  return hasMica(window) ? MICA_BACKGROUND : color
}
