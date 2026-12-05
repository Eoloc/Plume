// Plume Mail : petites icônes SVG des pastilles et des pièces jointes,
// dessinées au trait de la couleur du texte (currentColor). En SVG plutôt
// qu'en glyphe de la police d'icônes de Windows : elles s'affichent aussi
// sous macOS.

const SVG_NS = 'http://www.w3.org/2000/svg'

// Tracés de chaque icône, sur une grille de 16 × 16.
const ICONS = {
  image: [
    'M3.5 2.5h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z',
    'M2.5 11.5 6 8l2.5 2.5L10.5 8.5l3 3',
    'M6.5 5.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0z'
  ],
  attachment: [
    'M11 4.5 6.2 9.3a1.3 1.3 0 0 0 1.8 1.8l5-5a2.6 2.6 0 0 0-3.7-3.7l-5 5a3.9 3.9 0 0 0 5.5 5.5l3.4-3.4'
  ],
  formatting: ['M3.5 12.5 7 3.5h1l3.5 9', 'M5 9h5', 'M2.5 14.5h11'],
  download: ['M8 2.5v8', 'M4.5 7.5 8 11l3.5-3.5', 'M3 13.5h10'],
  close: ['M4 4l8 8', 'M12 4l-8 8'],
  back: ['M10 3.5 5.5 8l4.5 4.5'],
  // Rail des comptes et des boîtes (vrai mail ouvert).
  inbox: ['M2.5 9.5 4 3.5h8l1.5 6v3a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z', 'M2.5 9.5h3l1 1.5h3l1-1.5h3'],
  unread: ['M2.5 4.5h11v7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z', 'M2.5 4.5 8 9l5.5-4.5'],
  sent: ['M13.5 2.5 2.5 7l4.5 2 2 4.5z', 'M13.5 2.5 7 9'],
  all: ['M2.5 5.5 8 3l5.5 2.5L8 8z', 'M2.5 8.5 8 11l5.5-2.5', 'M2.5 11.5 8 14l5.5-2.5'],
  add: ['M8 3.5v9', 'M3.5 8h9'],
  settings: ['M2.5 5h11', 'M2.5 11h11', 'M6 3.5v3', 'M10 9.5v3']
} as const

export type MailIcon = keyof typeof ICONS

export function mailIcon(name: MailIcon): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('mail-icon')
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', d)
    svg.append(path)
  }
  return svg
}
