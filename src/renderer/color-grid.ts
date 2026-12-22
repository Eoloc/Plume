// Grille de couleurs (PLU-108) : une rangée de pastilles par famille. La
// palette l'affiche pour « Couleur de l'espace » et « Couleur du profil »
// (palette.ts), avec l'aperçu en direct de la pastille choisie ; les
// paramètres de Plume Mail pour la couleur d'un compte (settings-mail.ts).

import type { CommandsApi } from '../shared/ipc'
import { DUREE_INSTANT } from '../shared/motion'
import { SPACE_COLOR_FAMILIES, SPACE_COLORS, type SpaceColorId } from '../shared/space-colors'

// Une rangée par famille qui a au moins une couleur : son nom, puis les
// pastilles créées par renderSwatch.
export function renderColorFamilies(
  colors: readonly SpaceColorId[],
  renderSwatch: (color: SpaceColorId) => HTMLElement
): HTMLElement[] {
  return SPACE_COLOR_FAMILIES.flatMap(({ id, name }) => {
    const members = colors.filter((color) => SPACE_COLORS[color].family === id)
    if (members.length === 0) return []
    const row = document.createElement('div')
    row.className = 'color-family'
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', name)
    const label = document.createElement('span')
    label.className = 'color-family__name'
    label.setAttribute('aria-hidden', 'true')
    label.textContent = name
    const swatches = document.createElement('div')
    swatches.className = 'color-family__swatches'
    swatches.append(...members.map(renderSwatch))
    row.append(label, swatches)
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
