// Petits bonheurs (PLU-124) : leurs teintes, lues dans tokens.css. La plume, le
// nuage et le vent ont celles de l'accueil du matin (day-opening-palette.ts),
// que choisit data-ciel, posé sur le canvas ; s'y ajoute ce qui n'existe que
// dans la barre : l'étoile, la gerbe, le panier et les onglets.

import { colorReader, readPalette, type Color, type Palette } from './day-opening-palette.ts'

export interface JoyPalette extends Palette {
  // Gerbe : trois teintes, à tour de rôle.
  sparks: readonly [Color, Color, Color]
  // Étoile d'un nouveau favori, de son reflet à son bord.
  bloomLight: Color
  bloom: Color
  bloomShade: Color
  // Panier d'un téléchargement : le fond, puis le bord de devant, de haut en bas.
  basketBack: Color
  basketTop: Color
  basketBottom: Color
  // Contour de la plume neuve, avant ses couleurs.
  outline: Color
}

export function readJoyPalette(canvas: HTMLCanvasElement, isNight: boolean): JoyPalette {
  canvas.dataset['ciel'] = isNight ? 'nuit' : 'aube'
  const color = colorReader(canvas)
  return {
    ...readPalette(canvas, isNight),
    sparks: [color('joy-spark'), color('joy-spark-rose'), color('joy-spark-light')],
    bloomLight: color('joy-bloom-light'),
    bloom: color('joy-bloom'),
    bloomShade: color('joy-bloom-shade'),
    basketBack: color('joy-basket-back'),
    basketTop: color('joy-basket-top'),
    basketBottom: color('joy-basket-bottom'),
    outline: color('feather-outline')
  }
}
