// Plume de l'icône de Plume (build/icon.svg, PLU-86), dessinée dans
// l'interface : indicateur de chargement des onglets, écran d'accueil. Ses
// couleurs viennent des feuilles de style (styles/feather.css) : le vexille et
// le tuyau prennent la couleur du texte (currentColor), le rachis, le trait
// qui traverse la plume, celle du fond sur lequel elle est posée.

const SVG_NS = 'http://www.w3.org/2000/svg'

// Cadre de la plume dans le dessin de l'icône (512 × 512).
export const FEATHER_VIEW_BOX = '136 100 256 308'

// Le vexille, avec une encoche de chaque côté ; le rachis ; le tuyau. Mêmes
// tracés que build/icon.svg (et la plume de la boîte vide de Plume Mail,
// mail.html), avec l'épaisseur de leurs traits. La grande plume des paramètres
// (sky.ts) les reprend, avec d'autres couleurs.
export const FEATHER_PATHS = {
  vane: 'M378 112 C 318 122 250 166 220 232 C 204 268 198 300 196 334 L 214 318 L 210 344 C 250 338 292 316 318 284 L 292 280 L 334 260 C 360 222 374 170 378 112 Z',
  rachis: 'M362 138 C 312 200 250 272 198 334',
  quill: 'M198 334 L 150 396'
} as const

const PARTS: readonly { part: string; d: string; strokeWidth: number | null }[] = [
  { part: 'vane', d: FEATHER_PATHS.vane, strokeWidth: null },
  { part: 'rachis', d: FEATHER_PATHS.rachis, strokeWidth: 5 },
  { part: 'quill', d: FEATHER_PATHS.quill, strokeWidth: 9 }
]

// Plume décorative (aria-hidden), avec la classe donnée en plus de .feather.
export function createFeather(className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', `feather ${className}`)
  svg.setAttribute('viewBox', FEATHER_VIEW_BOX)
  svg.setAttribute('aria-hidden', 'true')
  for (const { part, d, strokeWidth } of PARTS) {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('class', `feather__${part}`)
    path.setAttribute('d', d)
    if (strokeWidth !== null) path.setAttribute('stroke-width', String(strokeWidth))
    svg.append(path)
  }
  return svg
}
