// Tests de l'ordre des feuilles de style (PLU-129), lancés par npm test. Dans
// la version construite, une feuille chargée par plusieurs pages part dans un
// fichier à part, et sa place par rapport au CSS de la page n'est pas
// garantie. Deux règles de même poids qui se contredisent sur un même élément
// donneraient alors un résultat différent dans npm run dev et une fois Plume
// installé : on les refuse. Node n'applique pas le CSS : on lit les règles, et
// on les essaie sur les éléments des pages et sur ceux que crée le code.
//
// Prudent : l'état (.is-…, :hover), les parents et les @media sont ignorés.
// Deux règles signalées à tort s'écartent en rendant l'une plus précise, ou
// avec APART plus bas.

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { parseHTML } from 'linkedom'

const RENDERER = new URL('./', import.meta.url)
const read = (path: string): string => readFileSync(new URL(path, RENDERER), 'utf8')

interface Rule {
  sheet: string
  selector: string
  weight: string
  // Dernier élément du sélecteur, sans son état : « .tab__loader ».
  target: string
  // Pour une simple balise (« .extension-icon img »), l'élément qui la contient.
  parent: string | null
  pseudoElement: string
  declarations: Map<string, string>
}

// Coupe aux séparateurs qui ne sont ni entre parenthèses ni entre crochets.
function splitOutside(text: string, separator: RegExp): string[] {
  const parts = ['']
  let depth = 0
  for (const char of text) {
    if ('(['.includes(char)) depth++
    if (')]'.includes(char)) depth--
    if (depth === 0 && separator.test(char)) parts.push('')
    else parts.push((parts.pop() ?? '') + char)
  }
  return parts.map((part) => part.trim()).filter((part) => part !== '')
}

// Poids d'un sélecteur (identifiants, classes, balises), comme le navigateur :
// :is(), :not() et :has() valent leur argument le plus lourd, :where() rien.
function weigh(selector: string): [number, number, number] {
  const total: [number, number, number] = [0, 0, 0]
  const add = (weight: readonly number[]): void => {
    weight.forEach((value, index) => (total[index as 0 | 1 | 2] += value))
  }
  let rest = selector.replace(/\[[^\]]*\]/g, () => {
    total[1]++
    return ''
  })
  const functions = /:(is|not|has|where)\(((?:[^()]|\([^()]*\))*)\)/g
  rest = rest.replace(functions, (_, name: string, list: string) => {
    const weights = splitOutside(list, /,/).map(weigh)
    weights.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])
    if (name !== 'where') add(weights[0] ?? [])
    return ''
  })
  const count = (pattern: RegExp): number => {
    const found = rest.match(pattern)?.length ?? 0
    rest = rest.replace(pattern, ' ')
    return found
  }
  total[2] += count(/::[\w-]+(\([^)]*\))?/g)
  total[1] += count(/:[\w-]+(\([^)]*\))?/g) + count(/\.[\w-]+/g)
  total[0] += count(/#[\w-]+/g)
  total[2] += count(/[a-z][\w-]*/gi)
  return total
}

// Un élément du sélecteur, sans son état ni son pseudo-élément.
function withoutState(compound: string): string {
  const kept = compound
    .replace(/:root/g, 'html')
    .replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '')
    .replace(/::?(?!is\()[\w-]+(\([^)]*\))?/g, '')
    .replace(/\.is-[\w-]+/g, '')
    // Un choix où il ne reste rien accepte tout : :is(.is-active, .is-dragging).
    .replace(/:is\((?:[^()]*,)?\s*(?:,[^()]*)?\)/g, '')
  return kept === '' ? '*' : kept
}

function toRule(sheet: string, selector: string, declarations: Map<string, string>): Rule {
  const compounds = splitOutside(selector, /[\s>+~]/)
  const last = compounds.at(-1) ?? ''
  const target = withoutState(last)
  const parent = compounds.at(-2)
  return {
    sheet,
    selector,
    weight: weigh(selector).join(','),
    target,
    parent: parent !== undefined && /^[a-z]\w*$/.test(target) ? withoutState(parent) : null,
    pseudoElement: /::[\w-]+/.exec(last)?.[0] ?? '',
    declarations
  }
}

// Règles d'une feuille, celles des @media comprises, sans les @keyframes.
function parseRules(sheet: string, css: string): Rule[] {
  const rules: Rule[] = []
  const visit = (text: string): void => {
    let start = 0
    for (let open = text.indexOf('{'); open !== -1; open = text.indexOf('{', start)) {
      let close = open + 1
      for (let depth = 1; depth > 0; close++) {
        assert.ok(close < text.length, `${sheet} : accolade non fermée`)
        if (text[close] === '{') depth++
        if (text[close] === '}') depth--
      }
      // Après un éventuel @import, qui n'a pas d'accolades.
      const prelude = (text.slice(start, open).split(';').at(-1) ?? '').trim()
      const body = text.slice(open + 1, close - 1)
      start = close
      if (/^@(media|supports)/.test(prelude)) visit(body)
      if (prelude.startsWith('@')) continue
      const declarations = new Map(
        splitOutside(body, /;/).map((line) => {
          const colon = line.indexOf(':')
          const value = line.slice(colon + 1).replace(/\s+/g, ' ')
          return [line.slice(0, colon).trim(), value.trim()] as const
        })
      )
      for (const selector of splitOutside(prelude, /,/)) {
        rules.push(toRule(sheet, selector, declarations))
      }
    }
  }
  visit(css.replace(/\/\*[\s\S]*?\*\//g, ''))
  return rules
}

// Propriétés que deux règles règlent différemment : la même, ou une propriété
// et son raccourci (animation et animation-name). !important ne dépend pas de
// l'ordre quand une seule des deux règles l'emploie.
function disputed(a: Rule, b: Rule): string[] {
  const found: string[] = []
  for (const [nameA, valueA] of a.declarations) {
    for (const [nameB, valueB] of b.declarations) {
      if (valueA.includes('!important') !== valueB.includes('!important')) continue
      const isSame = nameA === nameB && valueA !== valueB
      const isShorthand = nameA.startsWith(`${nameB}-`) || nameB.startsWith(`${nameA}-`)
      if (isSame || isShorthand) found.push(nameA === nameB ? nameA : `${nameA} / ${nameB}`)
    }
  }
  return found
}

const sheets = new Map(
  readdirSync(new URL('styles/', RENDERER)).map((name) => {
    const css = read(`styles/${name}`)
    const imports = [...css.matchAll(/@import url\('\.\/([^']+)'\)/g)].map(
      (match) => match[1] ?? ''
    )
    return [name, { rules: parseRules(name, css), imports }] as const
  })
)

const pages = readdirSync(RENDERER)
  .filter((name) => name.endsWith('.html'))
  .map((name) => {
    const html = read(name)
    const linked = [...html.matchAll(/href="\.\/styles\/([^"]+)"/g)].map((match) => match[1] ?? '')
    const used = linked.flatMap((sheet) => [...(sheets.get(sheet)?.imports ?? []), sheet])
    return { name, html, sheets: [...new Set(used)] }
  })

// Feuilles que le build peut ranger dans un fichier à part.
const isShared = (sheet: string): boolean =>
  pages.filter((page) => page.sheets.includes(sheet)).length > 1

// Éléments créés par le code. Les dessins (feather.ts, sky.ts) ajoutent leur
// propre classe à celle qu'on leur donne : ils sont vraiment dessinés. Pour
// les autres, un élément par texte du code qui contient des classes.
const { document } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, { document, window: { matchMedia: () => ({ matches: false }) } })
const { createFeather } = await import('./feather.ts')
const sky = await import('./sky.ts')
const drawings: Record<string, (className: string) => Element> = {
  createFeather,
  createCloud: sky.createCloud,
  createStar: sky.createStar,
  createMoon: sky.createMoon,
  createSun: sky.createSun,
  createComet: sky.createComet,
  createGust: (className) => sky.createGust('plain', className),
  createDown: sky.createDown,
  createLogoFeather: (className) => sky.createLogoFeather(className).svg
}

function createdElements(): Element[] {
  const known = new Set(
    [...sheets.values()].flatMap(({ rules }) =>
      rules.flatMap(({ selector }) => selector.match(/(?<=\.)[a-z][\w-]*/gi) ?? [])
    )
  )
  const code = readdirSync(RENDERER)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map(read)
    .join('\n')
  const drawn = [...code.matchAll(/\b(create[A-Z]\w+)\((?:\w+, )?(?:'([^']*)')?\)/g)].flatMap(
    ([, name = '', className = '']) => {
      const svg = drawings[name]?.(className)
      return svg ? [svg, ...svg.querySelectorAll('*')] : []
    }
  )
  const texts = new Set([...code.matchAll(/'([^'\n]+)'|`([^`\n]+)`/g)].map((m) => m[1] ?? m[2]))
  const plain = [...texts].flatMap((text = '') => {
    const classes = text.replace(/\$\{[^}]*\}/g, ' ').trim()
    if (!classes.split(/\s+/).some((name) => known.has(name))) return []
    const element = document.createElement('div')
    element.setAttribute('class', classes)
    return [element]
  })
  const tags = new Set([...code.matchAll(/createElement\('(\w+)'\)/g)].map((m) => m[1] ?? ''))
  return [...drawn, ...plain, ...[...tags].map((tag) => document.createElement(tag))]
}

const created = createdElements()

// États posés sur les listes d'onglets, les noms du profil et de l'espace
// (tab-bar.ts, space-swipe.ts), jamais sur un dessin ni sur un contrôle de la
// fenêtre : écrits sans autre classe, ils sembleraient toucher tout élément.
const APART = ['.is-space-entering', '.is-space-entering.is-swiped', '.is-swipe-returning']

// Règles de même poids, dont une au moins vient d'une feuille partagée, qui
// se contredisent sur un élément.
function conflicts(page: (typeof pages)[number]): string[] {
  const elements = [...parseHTML(page.html).document.querySelectorAll('*'), ...created]
  const matches = new Map<string, Set<Element>>()
  const matching = (target: string): Set<Element> => {
    const known = matches.get(target)
    if (known) return known
    const found = new Set(elements.filter((element) => element.matches(target)))
    matches.set(target, found)
    return found
  }
  const overlap = (a: string, b: string): boolean => {
    const others = matching(b)
    return [...matching(a)].some((element) => others.has(element))
  }
  const found = new Set<string>()
  const rules = page.sheets
    .flatMap((sheet) => sheets.get(sheet)?.rules ?? [])
    .filter(({ selector }) => !APART.includes(selector))
  rules.forEach((a, index) => {
    for (const b of rules.slice(index + 1)) {
      if (a.sheet === b.sheet || !(isShared(a.sheet) || isShared(b.sheet))) continue
      if (a.weight !== b.weight || a.pseudoElement !== b.pseudoElement) continue
      const properties = disputed(a, b)
      if (properties.length === 0) continue
      if (!overlap(a.target, b.target)) continue
      if (a.parent !== null && b.parent !== null && !overlap(a.parent, b.parent)) continue
      found.add(
        `${a.sheet} « ${a.selector} » et ${b.sheet} « ${b.selector} » : ${properties.join(', ')}`
      )
    }
  })
  return [...found]
}

describe('ordre des feuilles de style', () => {
  test('poids des sélecteurs', () => {
    assert.deepEqual(weigh('.feather'), [0, 1, 0])
    assert.deepEqual(weigh('.tab.is-loading .tab__loader'), [0, 3, 0])
    assert.deepEqual(weigh(":root[data-x='a']:is(.b, .c.d) > button:hover::before"), [0, 5, 2])
    assert.deepEqual(weigh('.a:not(.b, #c) *'), [1, 1, 0])
  })

  test('la plume de chargement d’un onglet est bien parmi les éléments essayés', () => {
    assert.ok(created.some((element) => element.matches('.feather.tab__loader')))
  })

  for (const page of pages) {
    test(`${page.name} : aucune règle ne dépend de l’ordre des feuilles`, () => {
      assert.deepEqual(conflicts(page), [])
    })
  }
})
