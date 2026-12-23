// Garde-fou du ton des textes (docs/DA.md, « Le ton des textes », PLU-87) :
// les libellés de commandes et les messages d'erreur partagés (ceux que
// Node charge sans Vite) tutoient et suivent la typographie française.
// Lancé par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { COMMANDS } from './commands.ts'
import { DAY_OPENING_PHRASES } from './day-opening.ts'
import { MAIL_PROVIDERS } from './mail-providers.ts'
import { MAIL_UNSUBSCRIBE_ERROR_MESSAGES } from './mail-unsubscribe.ts'
import { pageErrorActions, pageErrorText, type PageErrorKind } from './page-errors.ts'

const PAGE_ERROR_KINDS: readonly PageErrorKind[] = [
  'offline',
  'notFound',
  'unreachable',
  'timeout',
  'redirects',
  'certificate',
  'blocked',
  'other',
  'crashed',
  'oom'
]

// Ce qui trahit un texte écrit hors du ton de Plume.
function toneProblems(text: string): string[] {
  const problems: string[] = []
  if (/\b(vous|votre|vos)\b/i.test(text)) problems.push('vouvoiement')
  if (text.includes("'")) problems.push('apostrophe droite (’ attendue)')
  if (/ [:;?!]/.test(text)) problems.push('espace ordinaire avant : ; ? !')
  if (/« | »/.test(text)) problems.push('espace ordinaire dans « »')
  if (/^(Erreur|Aucun résultat)\.?$/.test(text)) problems.push('message sec')
  return problems
}

function assertTone(texts: readonly string[]): void {
  for (const text of texts) assert.deepEqual(toneProblems(text), [], text)
}

describe('ton des textes', () => {
  test('libellés des commandes', () => {
    assertTone(Object.values(COMMANDS).map(({ label }) => label))
  })

  test('petites phrases de l’accueil du matin', () => {
    assertTone(DAY_OPENING_PHRASES.map(({ text }) => text))
  })

  test('erreurs du désabonnement', () => {
    assertTone(Object.values(MAIL_UNSUBSCRIBE_ERROR_MESSAGES))
  })

  test('étapes des fournisseurs de mail', () => {
    assertTone(
      MAIL_PROVIDERS.flatMap(({ intro, steps, link, refused }) => [
        intro,
        ...steps,
        link?.label ?? '',
        refused
      ])
    )
  })

  test('pages d’erreur', () => {
    assertTone(
      // Un site public, un site interne (indice du VPN, PLU-113).
      ['exemple.fr', 'frx-a1-git-01'].flatMap((host) =>
        PAGE_ERROR_KINDS.flatMap((kind) => {
          const { title, message } = pageErrorText(kind, host)
          const { primary, secondary } = pageErrorActions(kind, host, false, 'tab.close')
          return [title, message, primary.label, secondary?.label ?? '']
        })
      )
    )
  })

  test('le garde-fou repère les écarts', () => {
    assert.deepEqual(toneProblems('Vérifiez votre adresse'), ['vouvoiement'])
    assert.deepEqual(toneProblems("Fermer l'onglet"), ['apostrophe droite (’ attendue)'])
    assert.deepEqual(toneProblems('Plume Mail : nouveau message'), [
      'espace ordinaire avant : ; ? !'
    ])
    assert.deepEqual(toneProblems('Aucun résultat'), ['message sec'])
    assert.deepEqual(toneProblems('Introuvable ici'), [])
  })
})
