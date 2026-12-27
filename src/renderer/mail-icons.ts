// Plume Mail : petites icônes SVG des pastilles et des pièces jointes,
// dessinées au trait de la couleur du texte (currentColor). En SVG plutôt
// qu'en glyphe de la police d'icônes de Windows : elles s'affichent aussi
// sous macOS.

const SVG_NS = 'http://www.w3.org/2000/svg'

const PEOPLE = [
  'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  'M1.5 13.5a4.5 4.5 0 0 1 9 0',
  'M10.5 2.7a2.5 2.5 0 0 1 0 4.6',
  'M12 9.4a4.5 4.5 0 0 1 2.5 4.1'
] as const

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
  // Rail des comptes et des boîtes, et son bouton pour le déplier.
  sidebar: [
    'M3.5 3h9a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z',
    'M6.5 3v10'
  ],
  // Les quatre boîtes de la boîte de réception (PLU-136) : un bac, une
  // étiquette, deux personnes, une cloche.
  primary: [
    'M2.5 9.5 4 3.5h8l1.5 6v3a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z',
    'M2.5 9.5h3l1 1.5h3l1-1.5h3'
  ],
  promotions: [
    'M8.5 2.5h4a1 1 0 0 1 1 1v4L7.5 13.5a1 1 0 0 1-1.4 0L2.5 9.9a1 1 0 0 1 0-1.4z',
    'M10.75 5.25h.01'
  ],
  social: PEOPLE,
  updates: ['M4 11.5V7a4 4 0 0 1 8 0v4.5', 'M2.5 11.5h11', 'M6.75 13.75h2.5'],
  unread: ['M2.5 4.5h11v7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z', 'M2.5 4.5 8 9l5.5-4.5'],
  sent: ['M13.5 2.5 2.5 7l4.5 2 2 4.5z', 'M13.5 2.5 7 9'],
  all: ['M2.5 5.5 8 3l5.5 2.5L8 8z', 'M2.5 8.5 8 11l5.5-2.5', 'M2.5 11.5 8 14l5.5-2.5'],
  add: ['M8 3.5v9', 'M3.5 8h9'],
  settings: ['M2.5 5h11', 'M2.5 11h11', 'M6 3.5v3', 'M10 9.5v3'],
  // Ranger : archiver, corbeille, restaurer, lu (enveloppe ouverte), suivre.
  trash: [
    'M3 4.5h10',
    'M6.5 4.5v-1a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1',
    'M4.5 4.5l.6 8.1a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.1'
  ],
  archive: ['M2.5 3.5h11v3h-11z', 'M3.5 6.5v6a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-6', 'M6.5 9h3'],
  restore: ['M3.5 6.5h6a3 3 0 0 1 0 6h-3', 'M6 4 3.5 6.5 6 9'],
  read: ['M2.5 7 8 3l5.5 4v5.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z', 'M2.5 7 8 10.5 13.5 7'],
  star: ['M8 2.5l1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8-2.8-2.6 3.8-.5z'],
  // Écrire : répondre, répondre à tous, transférer, nouveau message.
  reply: ['M6.5 4 3 7.5 6.5 11', 'M3 7.5h6a4 4 0 0 1 4 4v1'],
  replyAll: ['M8 4 4.5 7.5 8 11', 'M5 4 1.5 7.5 5 11', 'M4.5 7.5H10a4 4 0 0 1 4 4v1'],
  forward: ['M9.5 4 13 7.5 9.5 11', 'M13 7.5H7a4 4 0 0 0-4 4v1'],
  compose: ['M10.5 3l2.5 2.5-7 7H3.5V10z', 'M9 4.5 11.5 7'],
  // Mise en forme : gras, italique, lien, liste à puces.
  bold: ['M4.5 3h4a2.5 2.5 0 0 1 0 5h-4z', 'M4.5 8h4.5a2.5 2.5 0 0 1 0 5H4.5z'],
  italic: ['M7 3h5', 'M4 13h5', 'M9.5 3l-3 10'],
  link: [
    'M6.5 9.5l3-3',
    'M7 5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1',
    'M9 11l-1 1a2.5 2.5 0 0 1-3.5-3.5l1-1'
  ],
  list: ['M6 4h7.5', 'M6 8h7.5', 'M6 12h7.5', 'M3 4h.01', 'M3 8h.01', 'M3 12h.01'],
  // Regrouper la liste (PLU-64) : par sujet (une bulle), par personne (deux personnes).
  subject: [
    'M3.5 2.5h9a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7.5l-3 2.5v-2.5h-1a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z',
    'M5.5 5.5h5',
    'M5.5 7.5h3'
  ],
  people: PEOPLE,
  // Ligne de réponse : coche d'un choix du menu « + », destinataires à déplier.
  check: ['M3.5 8.5 6.5 11.5 12.5 4.5'],
  // Avertissement (expéditeur non vérifié, fichier à risque) : un triangle.
  alert: ['M8 2.5 14 13H2z', 'M8 6.5v3', 'M8 11.25v.01'],
  chevron: ['M4.5 6.5 8 10l3.5-3.5'],
  // Dossiers (PLU-89) : un dossier, pour « Classer dans… » et la navigation.
  folder: ['M2.5 4.5a1 1 0 0 1 1-1h3l1.5 1.5h4.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z']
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
