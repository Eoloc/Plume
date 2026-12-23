// Tests des zones de déplacement de la barre et de l'ordre des contrôles de la
// fenêtre (PLU-95), lancés par npm test. Node n'applique pas le CSS : on lit
// les règles telles qu'écrites dans les feuilles de style et dans les pages.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { parseHTML } from 'linkedom'

const RENDERER = new URL('./', import.meta.url)
const tabBarCss = readFileSync(new URL('styles/tab-bar.css', RENDERER), 'utf8')
const controlsCss = readFileSync(new URL('styles/window-controls.css', RENDERER), 'utf8')

// Corps de la règle écrite pour ce sélecteur exact, en tête de ligne.
function rule(css: string, selector: string): string {
  const start = css.replace(/\r\n/g, '\n').indexOf(`\n${selector} {\n`)
  assert.notEqual(start, -1, `règle ${selector} introuvable`)
  const body = css.replace(/\r\n/g, '\n').slice(start + selector.length + 4)
  return body.slice(0, body.indexOf('\n}'))
}

describe('cases « Épingler ici » et « Ajouter aux favoris »', () => {
  const closed = rule(tabBarCss, '.bar__drop-case')
  const open = rule(tabBarCss, '.bar__drop-case.is-open')

  test('ne sont jamais une poignée pour déplacer la fenêtre', () => {
    assert.match(closed, /-webkit-app-region: no-drag;/)
  })

  test('fermées, ne sont pas affichées, après le fondu de sortie', () => {
    assert.match(closed, /\n {2}visibility: hidden;/)
    assert.match(closed, /visibility 0s var\(--duree-court-sortie\)/)
  })

  test('ouvertes, sont affichées tout de suite', () => {
    assert.match(open, /\n {2}visibility: visible;/)
    assert.match(open, /visibility 0s;/)
  })
})

describe('contrôles de la fenêtre', () => {
  // La barre, et le ciel de l'accueil du matin qui la couvre (PLU-123).
  for (const page of ['bar.html', 'day-opening.html']) {
    test(`${page} les range dans l’ordre de Windows : Fermer, Agrandir, Réduire`, () => {
      const { document } = parseHTML(readFileSync(new URL(page, RENDERER), 'utf8'))
      const actions = [...document.querySelectorAll('.window-controls [data-action]')].map(
        (button) => button.getAttribute('data-action')
      )
      assert.deepEqual(actions, ['close', 'toggle-maximize', 'minimize'])
    })
  }

  test('le style macOS remet Réduire avant Agrandir', () => {
    const minimize = rule(
      controlsCss,
      ":root[data-platform='macos'] .window-controls__button[data-action='minimize']"
    )
    const maximize = rule(
      controlsCss,
      ":root[data-platform='macos'] .window-controls__button[data-action='toggle-maximize']"
    )
    assert.match(minimize, /order: 1;/)
    assert.match(maximize, /order: 2;/)
  })
})
