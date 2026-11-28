// Section « À propos » de la page des paramètres (settings.ts) : versions de
// Plume, d'Electron et de Chromium, la date de sortie de ce Chromium et si
// Electron est à jour. La comparaison aux versions publiées est faite par le
// main (src/main/about.ts) à chaque ouverture de la page, au plus une fois par heure.

import type { AboutCheck, AboutState } from '../shared/about'

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' })

// « 24 novembre 2026 », pour une date AAAA-MM-JJ.
function formatDate(date: string): string {
  const time = Date.parse(`${date}T00:00:00Z`)
  return Number.isNaN(time) ? date : DATE_FORMAT.format(time)
}

function chromiumDateLabel(check: AboutCheck): string {
  if (check.status !== 'done' || check.chromiumDate === null) return 'Moteur de rendu'
  return `Sorti le ${formatDate(check.chromiumDate)}`
}

// État d'Electron en une phrase ; outdated : une mise à jour est nécessaire.
function statusLabel(state: AboutState): { text: string; outdated: boolean } {
  const { check } = state
  if (check.status === 'checking') {
    return { text: 'Vérification des mises à jour…', outdated: false }
  }
  if (check.status === 'failed' || check.electron === null) {
    return { text: 'Impossible de vérifier les versions publiées d’Electron.', outdated: false }
  }
  const { patch, isSupported, latestMajor } = check.electron
  const major = state.electron.split('.')[0] ?? state.electron
  if (!isSupported) {
    return {
      text: `Electron ${major} n’est plus maintenu (dernière version : ${String(latestMajor)}) : ses failles ne sont plus corrigées.`,
      outdated: true
    }
  }
  if (patch) {
    return {
      text: `Electron ${patch.version} est disponible (Chromium ${patch.chrome}, ${formatDate(patch.date)}) : à installer pour les correctifs de sécurité.`,
      outdated: true
    }
  }
  return { text: 'Electron est à jour.', outdated: false }
}

export interface AboutSettings {
  // La page s'ouvre ; showSection : sur la section « À propos ».
  open: (showSection: boolean) => void
}

export function setupAboutSettings(panel: HTMLElement): AboutSettings {
  const { about } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-about-section]')
  const field = (name: string): HTMLElement => {
    const element = panel.querySelector<HTMLElement>(`[data-about="${name}"]`)
    if (!element) throw new Error('Éléments de « À propos » introuvables')
    return element
  }
  const plume = field('plume')
  const electron = field('electron')
  const chromium = field('chromium')
  const chromiumDate = field('chromium-date')
  const status = field('status')
  if (!section) throw new Error('Éléments de « À propos » introuvables')

  const render = (state: AboutState): void => {
    plume.textContent = state.plume
    electron.textContent = state.electron
    chromium.textContent = state.chromium
    chromiumDate.textContent = chromiumDateLabel(state.check)
    const { text, outdated } = statusLabel(state)
    status.textContent = text
    status.classList.toggle('is-outdated', outdated)
  }

  about.onStateChange(render)

  return {
    open: (showSection) => {
      // Chaque ouverture redemande l'état : le main compare alors la version
      // d'Electron aux versions publiées, s'il ne l'a pas fait depuis une heure.
      void about.getState().then(render)
      if (!showSection) return
      section.scrollIntoView({ block: 'start' })
      section.focus({ preventScroll: true })
    }
  }
}
