// Test des éléments cachés de la barre (PLU-127), lancé par npm test : l'attribut
// hidden ne vaut qu'un « display: none » du navigateur, que la moindre règle
// « display: grid » remplace. L'annonce de la mue restait ainsi affichée dans
// la barre latérale, cliquable et sans fin. Node n'applique pas le CSS : on
// refait ici le calcul de la cascade, pour la seule propriété display, avec les
// vraies feuilles de style de bar.html.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { parseHTML } from 'linkedom'

const RENDERER = new URL('./', import.meta.url)
const html = readFileSync(new URL('bar.html', RENDERER), 'utf8')

interface DisplayRule {
  selector: string
  display: string
  specificity: number
}

// Découpe « a, b:is(c, d) » aux virgules qui ne sont pas entre parenthèses.
function splitList(text: string): string[] {
  const parts: string[] = ['']
  let depth = 0
  for (const char of text) {
    if (char === '(') depth++
    if (char === ')') depth--
    if (char === ',' && depth === 0) parts.push('')
    else parts.push(`${parts.pop() ?? ''}${char}`)
  }
  return parts.map((part) => part.trim())
}

// Poids d'un sélecteur : identifiants, puis classes, attributs et
// pseudo-classes, puis éléments. :is(), :not() et :has() pèsent leur argument
// le plus lourd, :where() rien.
function specificity(selector: string): number {
  let total = 0
  let rest = selector
  const nested = /:(is|not|has|where)\(((?:[^()]|\([^()]*\))*)\)/
  for (let match = nested.exec(rest); match; match = nested.exec(rest)) {
    if (match[1] !== 'where') {
      total += Math.max(...splitList(match[2] ?? '').map((part) => specificity(part)))
    }
    rest = rest.replace(match[0], '')
  }
  const count = (pattern: RegExp): number => {
    const found = rest.match(pattern)?.length ?? 0
    rest = rest.replace(pattern, ' ')
    return found
  }
  const classes = count(/\[[^\]]*\]/g) + count(/\.[\w-]+/g)
  const ids = count(/#[\w-]+/g)
  const states = count(/:[\w-]+(\([^)]*\))?/g)
  return total + ids * 10_000 + (classes + states) * 100 + count(/[a-z][\w-]*/gi)
}

// Règles d'une feuille qui donnent un display, dans l'ordre, sans celles des
// pseudo-éléments (::before), qui ne concernent pas l'élément lui-même. Celles
// d'un @media comptent comme si sa condition était vraie.
function displayRules(css: string): DisplayRule[] {
  const source = css.replace(/\/\*[\s\S]*?\*\/|@import[^;]*;/g, '')
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors = '', body = '']) => {
    const display = /(?:^|;)\s*display:\s*([^;]+)/.exec(body)?.[1]?.trim()
    if (display === undefined) return []
    return splitList(selectors)
      .filter((selector) => !selector.includes('::'))
      .map((selector) => ({ selector, display, specificity: specificity(selector) }))
  })
}

const rules = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].flatMap(([, href]) =>
  displayRules(readFileSync(new URL(href ?? '', RENDERER), 'utf8'))
)

describe('éléments cachés de la barre', () => {
  test('les feuilles de style de la barre sont lues', () => {
    assert.ok(rules.length > 50)
  })

  for (const position of ['left', 'right', 'top', 'bottom']) {
    test(`hidden les retire vraiment, barre en position ${position}`, () => {
      const { document } = parseHTML(html)
      const root = document.documentElement
      root.setAttribute('data-position', position)
      root.setAttribute(
        'data-orientation',
        position === 'left' || position === 'right' ? 'vertical' : 'horizontal'
      )
      const hidden = [...document.querySelectorAll('#bar [hidden]')]
      assert.ok(hidden.length > 5)

      for (const element of hidden) {
        // À poids égal, la dernière règle l'emporte.
        let winner: DisplayRule = { selector: '(navigateur)', display: 'none', specificity: -1 }
        for (const rule of rules) {
          if (rule.specificity >= winner.specificity && element.matches(rule.selector)) {
            winner = rule
          }
        }
        assert.equal(
          winner.display,
          'none',
          `${element.className} reste affiché : ${winner.selector}`
        )
      }
    })
  }
})
