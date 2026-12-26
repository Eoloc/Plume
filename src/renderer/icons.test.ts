// Tests des icônes (PLU-99), lancés par npm test : plus aucune trace de la
// police d'icônes de Windows, qui s'affiche en carrés sous macOS et Linux,
// et des SVG qui concordent avec icons.ts et icons.css.

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ICON_NAMES } from './icons.ts'

const RENDERER = fileURLToPath(new URL('.', import.meta.url))
const SRC = join(RENDERER, '..')
const ICONS = join(RENDERER, 'icons')
const STYLES = join(RENDERER, 'styles')

// Fichiers texte de src/ (code, styles, pages), sauf ce test.
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    if (!/\.(ts|css|html)$/.test(entry.name)) return []
    return path === fileURLToPath(import.meta.url) ? [] : [path]
  })
}

// Lignes de src/ qui correspondent au motif, « fichier:ligne ».
function linesMatching(pattern: RegExp): string[] {
  return sourceFiles(SRC).flatMap((path) =>
    readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        pattern.test(line) ? [`${relative(SRC, path)}:${String(index + 1)}`] : []
      )
  )
}

const svgNames = readdirSync(ICONS)
  .filter((name) => name.endsWith('.svg'))
  .map((name) => name.slice(0, -'.svg'.length))
  .sort()

describe('police d’icônes de Windows', () => {
  test('aucun fichier n’utilise --font-family-icons', () => {
    assert.deepEqual(linesMatching(/--font-family-icons/), [])
  })

  test('aucun caractère de la zone privée Unicode (glyphe de police d’icônes)', () => {
    assert.deepEqual(linesMatching(/[-]/u), [])
  })

  test('aucun glyphe écrit en code : \\E721 en CSS, \\uE721 en TypeScript', () => {
    assert.deepEqual(linesMatching(/\\(u\{?)?[EF][0-9A-F]{3}\b/i), [])
  })
})

describe('icônes SVG', () => {
  test('ICON_NAMES liste les SVG de src/renderer/icons, dans l’ordre', () => {
    assert.deepEqual([...ICON_NAMES], svgNames)
  })

  test('icons.css dessine chaque icône de ICON_NAMES', () => {
    const css = readFileSync(join(STYLES, 'icons.css'), 'utf8')
    for (const name of ICON_NAMES) {
      assert.ok(
        css.includes(`.icon[data-icon='${name}'] {\n  mask-image: url('../icons/${name}.svg');`),
        name
      )
    }
  })

  test('les feuilles de style ne pointent que vers des SVG qui existent', () => {
    const missing = readdirSync(STYLES).flatMap((file) =>
      [...readFileSync(join(STYLES, file), 'utf8').matchAll(/url\('\.\.\/icons\/([^']+)\.svg'\)/g)]
        .map((match) => match[1] ?? '')
        .filter((name) => !svgNames.includes(name))
        .map((name) => `${file} : ${name}`)
    )
    assert.deepEqual(missing, [])
  })

  test('chaque SVG est utilisé quelque part', () => {
    const styles = readdirSync(STYLES)
      .filter((file) => file !== 'icons.css')
      .map((file) => readFileSync(join(STYLES, file), 'utf8'))
      .join('\n')
    const scripts = sourceFiles(RENDERER)
      .filter((path) => path.endsWith('.ts') && !path.endsWith('icons.ts'))
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n')
    const pages = sourceFiles(RENDERER)
      .filter((path) => path.endsWith('.html'))
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n')
    const unused = svgNames.filter(
      (name) =>
        !styles.includes(`/icons/${name}.svg'`) &&
        !scripts.includes(`'${name}'`) &&
        !pages.includes(`data-icon="${name}"`)
    )
    assert.deepEqual(unused, [])
  })
})
