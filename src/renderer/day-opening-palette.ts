// Accueil du matin (PLU-123) : les teintes de sa scène, lues dans tokens.css
// (data-ciel choisit celles de l'heure). Un canvas ne connaît pas les jetons :
// ils sont lus une fois, avant la première image.

export interface Color {
  rgb: string
  alpha: number
}

// Nuage, du haut vers le bas.
export interface Tint {
  light: Color
  body: Color
  shade: Color
}

export interface Palette {
  isNight: boolean
  sky: readonly [Color, Color, Color]
  cloud: Tint
  farCloud: Tint
  shadow: Color
  wind: Color
  star: Color
  starJoy: Color
  skyStar: Color
  glow: Color
  sun: Color
  sunHalo: Color
  sunLight: Color
  sunLightEdge: Color
  moon: Color
  moonCrater: Color
  moonCraterLight: Color
  moonShade: Color
  moonShadeEdge: Color
  featherTip: Color
  featherMiddle: Color
  featherBase: Color
  featherQuill: Color
  featherShade: Color
  featherBarb: Color
  featherSheen: Color
  down: Color
}

// Couleur écrite pour le canvas, avec sa transparence ou une autre.
export const css = ({ rgb, alpha }: Color, opacity = alpha): string =>
  `rgba(${rgb},${opacity.toFixed(3)})`

// Lit les couleurs de tokens.css telles que `root` les voit : --color-<name>.
export function colorReader(root: HTMLElement): (name: string) => Color {
  const style = getComputedStyle(root)
  const context = document.createElement('canvas').getContext('2d')
  if (!context) throw new Error('Canvas 2D indisponible')
  // Le canvas réécrit toute couleur valide en « #rrggbb » ou « rgba(…) ».
  return (name) => {
    context.fillStyle = '#000000'
    context.fillStyle = style.getPropertyValue(`--color-${name}`).trim()
    const text = context.fillStyle
    if (text.startsWith('#')) {
      const channels = [1, 3, 5].map((start) => parseInt(text.slice(start, start + 2), 16))
      return { rgb: channels.join(','), alpha: 1 }
    }
    const [red = '0', green = '0', blue = '0', alpha = '1'] = text.match(/[\d.]+/g) ?? []
    return { rgb: [red, green, blue].join(','), alpha: Number(alpha) }
  }
}

export function readPalette(root: HTMLElement, isNight: boolean): Palette {
  const color = colorReader(root)
  const tint = (name: string): Tint => ({
    light: color(`${name}-light`),
    body: color(name),
    shade: color(`${name}-shade`)
  })
  return {
    isNight,
    sky: [color('opening-top'), color('opening-middle'), color('opening-bottom')],
    cloud: tint('cloud'),
    farCloud: tint('cloud-far'),
    shadow: color('opening-shadow'),
    wind: color('sky-wind'),
    star: color('opening-star'),
    starJoy: color('opening-star-joy'),
    skyStar: color('sky-star'),
    glow: color('opening-glow'),
    sun: color('sun'),
    sunHalo: color('sun-halo'),
    sunLight: color('opening-sun-light'),
    sunLightEdge: color('sun-light'),
    moon: color('moon'),
    moonCrater: color('moon-crater'),
    moonCraterLight: color('opening-moon-crater-light'),
    moonShade: color('opening-moon-shade'),
    moonShadeEdge: color('opening-moon-shade-edge'),
    featherTip: color('feather-tip'),
    featherMiddle: color('feather-middle'),
    featherBase: color('feather-base'),
    featherQuill: color('opening-quill'),
    featherShade: color('feather-shade'),
    featherBarb: color('opening-barb'),
    featherSheen: color('opening-sheen'),
    down: color('opening-down')
  }
}
