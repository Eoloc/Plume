// Grille de couleurs (PLU-108), comme un nuancier : une rangée par famille,
// chaque pastille avec son nom. La
// palette l'affiche pour « Couleur de l'espace » et « Couleur du profil »
// (palette.ts), avec l'aperçu en direct de la pastille choisie ; les
// paramètres de Plume Mail pour la couleur d'un compte (settings-mail.ts).

import type { CommandsApi } from '../shared/ipc'
import { DUREE_INSTANT } from '../shared/motion'
import { SPACE_COLOR_FAMILIES, SPACE_COLORS, type SpaceColorId } from '../shared/space-colors'

// Pastille d'une couleur et son nom, à poser dans une case de la grille.
export function createNamedSwatch(color: SpaceColorId): HTMLElement[] {
  const swatch = document.createElement('span')
  swatch.className = 'color-swatch'
  swatch.style.setProperty('--swatch', SPACE_COLORS[color].swatch)
  const name = document.createElement('span')
  name.className = 'color-name'
  name.textContent = SPACE_COLORS[color].name
  return [swatch, name]
}

// Une rangée par famille qui a au moins une couleur, avec les cases données.
export function renderColorFamilies(cells: ReadonlyMap<SpaceColorId, HTMLElement>): HTMLElement[] {
  return SPACE_COLOR_FAMILIES.flatMap(({ id, name }) => {
    const members = [...cells].filter(([color]) => SPACE_COLORS[color].family === id)
    if (members.length === 0) return []
    const row = document.createElement('div')
    row.className = 'color-family'
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', name)
    row.append(...members.map(([, cell]) => cell))
    return [row]
  })
}

type PreviewCommand = 'space.previewColor' | 'profile.previewColor'

export interface ColorPreviewSender {
  // Montre cette couleur ; null : celle qui est enregistrée.
  show: (command: PreviewCommand, color: SpaceColorId | null) => void
  // La palette se ferme sans choix : la couleur d'avant revient.
  stop: () => void
  // La couleur montrée est validée : sa commande, qui part juste après,
  // l'enregistre et arrête l'aperçu elle-même, sans repasser par l'ancienne.
  keep: () => void
}

// Demandes d'aperçu au main. La première part tout de suite ; quand la souris
// traverse la grille, les suivantes sont espacées et seule la dernière compte.
export function createColorPreview(commands: CommandsApi): ColorPreviewSender {
  let command: PreviewCommand = 'space.previewColor'
  let sent: SpaceColorId | null = null
  let wanted: SpaceColorId | null = null
  let timer: number | null = null

  const send = (): void => {
    if (wanted === sent) return
    sent = wanted
    commands.run(command, sent)
    timer = window.setTimeout(() => {
      timer = null
      send()
    }, DUREE_INSTANT)
  }
  const cancelTimer = (): void => {
    if (timer !== null) window.clearTimeout(timer)
    timer = null
  }
  const stop = (): void => {
    cancelTimer()
    wanted = null
    if (sent !== null) commands.run(command, null)
    sent = null
  }

  return {
    show: (next, color) => {
      if (next !== command) stop()
      command = next
      wanted = color
      if (timer === null) send()
    },
    stop,
    keep: () => {
      cancelTimer()
      wanted = null
      sent = null
    }
  }
}
