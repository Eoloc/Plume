// Les symboles des applications de Plume (PLU-132, docs/DA.md « Les symboles
// des applications ») : trois petits ciels identiques, un nuage en bas, un
// objet au trait lavande et une touche de rose aube. Mail : l'enveloppe de la
// plume factrice ; Notes : une feuille où la plume écrit ; Tâches (PLU-135) :
// une lune cochée. Aucun n'a de visage.
//
// Couleurs, thèmes et animations sont dans styles/app-symbols.css : au survol
// de l'élément .app-tile qui le contient, le symbole s'anime une fois.

import type { AppId } from '../shared/apps'
import { ENVELOPE_PATHS } from './envelope.ts'
import { FEATHER_PATHS } from './feather.ts'
import { STAR_PATH } from './sky.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'

export type AppSymbolName = AppId | 'tasks'

type Attributes = Readonly<Record<string, string | number>>

function shape(tag: string, attributes: Attributes, ...children: Element[]): SVGElement {
  const element = document.createElementNS(SVG_NS, tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
  element.append(...children)
  return element
}

const path = (className: string, d: string): SVGElement => shape('path', { class: className, d })

const star = (className: string, transform: string): SVGElement =>
  shape('path', { class: className, d: STAR_PATH, transform })

const cloud = (className: string, bumps: readonly (readonly [number, number, number])[]) =>
  shape('g', { class: className }, ...bumps.map(([cx, cy, r]) => shape('circle', { cx, cy, r })))

// Les dégradés se désignent par leur id, unique dans la page.
let lastId = 0
function gradient(
  id: string,
  direction: Attributes,
  stops: readonly (readonly [string, number])[]
): SVGElement {
  return shape(
    'linearGradient',
    { id, ...direction },
    ...stops.map(([className, offset]) => shape('stop', { class: className, offset }))
  )
}

// L'objet de chaque symbole, dans le cadre de 48 × 48. `fill` : le dégradé qui
// lui est propre (la plume, la lune).
const OBJECTS: Readonly<Record<AppSymbolName, (fill: string) => SVGElement[]>> = {
  mail: () => [
    shape(
      'g',
      { class: 'app-symbol__object app-symbol__envelope' },
      shape(
        'g',
        { transform: 'translate(9 11.25) scale(1.25)' },
        path('app-symbol__paper', ENVELOPE_PATHS.paper),
        path('app-symbol__line app-symbol__flap', ENVELOPE_PATHS.flap),
        path('app-symbol__joy app-symbol__seal', ENVELOPE_PATHS.seal)
      )
    )
  ],
  notes: (fill) => [
    shape(
      'g',
      { class: 'app-symbol__object app-symbol__sheet' },
      path(
        'app-symbol__paper',
        'M15.5 8.5h13a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4h-13a4 4 0 0 1-4-4v-20a4 4 0 0 1 4-4z'
      ),
      path('app-symbol__line app-symbol__writing', 'M16 15q1.5-1.8 3 0t3 0 3 0 3 0'),
      path('app-symbol__line app-symbol__writing', 'M16 20.5q1.5-1.8 3 0t3 0 3 0 3 0'),
      path('app-symbol__line app-symbol__writing', 'M16 26q1.5-1.8 3 0t3 0')
    ),
    shape(
      'g',
      { class: 'app-symbol__pen' },
      shape(
        'g',
        { transform: 'translate(21 11.5) scale(0.078) translate(-136 -100)' },
        shape('path', { class: 'app-symbol__vane', d: FEATHER_PATHS.vane, fill }),
        path('app-symbol__quill', FEATHER_PATHS.rachis),
        path('app-symbol__quill', FEATHER_PATHS.quill)
      )
    )
  ],
  tasks: (fill) => [
    shape(
      'g',
      { class: 'app-symbol__object app-symbol__moon' },
      shape('circle', { class: 'app-symbol__disc', cx: 24, cy: 22.5, r: 13, fill }),
      shape('circle', { class: 'app-symbol__crater', cx: 17.5, cy: 16.5, r: 2.3 }),
      shape('circle', { class: 'app-symbol__crater', cx: 31.5, cy: 28.5, r: 1.9 }),
      shape('circle', { class: 'app-symbol__crater', cx: 20, cy: 31, r: 1.2 }),
      path('app-symbol__line app-symbol__check', 'M18.2 23l4.2 4.2 7.8-9')
    ),
    path('app-symbol__joy app-symbol__spark', STAR_PATH)
  ]
}

// Dessin décoratif : le nom de l'application est écrit dessous.
export function createAppSymbol(name: AppSymbolName): SVGSVGElement {
  lastId += 1
  const sky = `app-sky-${String(lastId)}`
  const own = `app-object-${String(lastId)}`
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'app-symbol')
  svg.setAttribute('viewBox', '0 0 48 48')
  svg.setAttribute('aria-hidden', 'true')
  const gradients = [
    gradient(sky, { x1: 0, y1: 0, x2: 0, y2: 1 }, [
      ['app-symbol__sky-top', 0],
      ['app-symbol__sky-middle', 0.55],
      ['app-symbol__sky-bottom', 1]
    ])
  ]
  if (name === 'notes') {
    gradients.push(
      gradient(own, { x1: 1, y1: 0, x2: 0, y2: 1 }, [
        ['app-symbol__feather-tip', 0],
        ['app-symbol__feather-middle', 0.35],
        ['app-symbol__feather-base', 1]
      ])
    )
  }
  if (name === 'tasks') {
    gradients.push(
      gradient(own, { x1: 0, y1: 0, x2: 1, y2: 1 }, [
        ['app-symbol__moon-light', 0],
        ['app-symbol__moon-shade', 1]
      ])
    )
  }
  svg.append(
    shape('defs', {}, ...gradients),
    shape('rect', { width: 48, height: 48, fill: `url(#${sky})` }),
    star('app-symbol__star', 'translate(9 10) scale(0.22)'),
    star('app-symbol__star', 'translate(40 17) scale(0.15)'),
    cloud('app-symbol__cloud app-symbol__cloud--far', [
      [6, 42, 8],
      [18, 44, 7],
      [34, 40, 8.5],
      [45, 43, 7]
    ]),
    ...OBJECTS[name](`url(#${own})`),
    cloud('app-symbol__cloud', [
      [1, 48, 8],
      [12, 46, 7.5],
      [24, 48, 8],
      [36, 46, 7.5],
      [47, 48, 8]
    ])
  )
  return svg
}
