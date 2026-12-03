// Classement des erreurs de vérification des mises à jour (updates.ts), pour
// dire en une phrase ce qui se passe : rien de publié, pas de réseau, GitHub
// injoignable, release incomplète. Fonctions pures, testées par
// update-errors.test.ts.
//
// Erreurs d'electron-updater (GitHubProvider), avec leur code :
// - ERR_XML_MISSED_ELEMENT « No published versions on GitHub » : le flux
//   releases.atom n'a aucune entrée (dépôt sans release) ;
// - ERR_UPDATER_NO_PUBLISHED_VERSIONS : aucune release dont le tag est une
//   version ;
// - ERR_UPDATER_LATEST_VERSION_NOT_FOUND : la page releases/latest ne répond
//   pas. Le code enveloppe l'erreur d'origine (404, réseau…), dont le message
//   est repris : il est lu avant ce code ;
// - ERR_UPDATER_CHANNEL_FILE_NOT_FOUND : latest.yml absent de la release ;
// - HttpError (builder-util-runtime) : statusCode et code HTTP_ERROR_<n>.
// Les erreurs réseau d'Electron sont des messages « net::ERR_… ».

import type { UpdateFailure } from '../shared/updates'

export type UpdateErrorKind = 'noRelease' | UpdateFailure

const DETAIL_LENGTH = 200

// Pas de réseau : la machine est hors ligne ou ne résout aucun nom.
const OFFLINE_PATTERN =
  /net::ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|NETWORK_CHANGED|ADDRESS_UNREACHABLE|NETWORK_ACCESS_DENIED)\b|\b(ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN)\b/

// GitHub ne répond pas, ou pas à temps.
const UNREACHABLE_PATTERN =
  /net::ERR_(CONNECTION_\w+|TIMED_OUT|EMPTY_RESPONSE|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED)\b|\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ESOCKETTIMEDOUT|EHOSTUNREACH)\b|timed? ?out/i

const NO_RELEASE_CODES = new Set([
  'ERR_UPDATER_NO_PUBLISHED_VERSIONS',
  'ERR_UPDATER_LATEST_VERSION_NOT_FOUND'
])

function stringProperty(error: unknown, name: string): string {
  if (typeof error !== 'object' || error === null || !(name in error)) return ''
  const value: unknown = (error as Record<string, unknown>)[name]
  return typeof value === 'string' ? value : ''
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : ''
}

// Statut HTTP de l'erreur : propriété statusCode (HttpError, ou erreur de la
// méthode « link »), code HTTP_ERROR_<n>, ou « HttpError: <n> » dans le
// message d'une erreur enveloppée. null : pas une erreur HTTP.
function httpStatus(error: unknown, code: string, message: string): number | null {
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const { statusCode } = error
    if (typeof statusCode === 'number' && statusCode > 0) return statusCode
  }
  const match = /^HTTP_ERROR_(\d{3})$/.exec(code) ?? /HttpError: (\d{3})\b/.exec(message)
  return match?.[1] === undefined ? null : Number(match[1])
}

// Classe une erreur de vérification. online : net.isOnline() au moment de
// l'erreur ; faux, la machine est hors ligne, quelle que soit l'erreur.
export function classifyUpdateError(error: unknown, online = true): UpdateErrorKind {
  const code = stringProperty(error, 'code')
  const message = errorMessage(error)
  const name = stringProperty(error, 'name')
  const text = `${code} ${message}`

  if (!online || OFFLINE_PATTERN.test(text)) return 'offline'
  if (code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND') return 'incomplete'
  if (code === 'ERR_XML_MISSED_ELEMENT' && message.includes('No published versions')) {
    return 'noRelease'
  }

  const status = httpStatus(error, code, message)
  if (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    UNREACHABLE_PATTERN.test(text) ||
    (status !== null && (status === 403 || status === 429 || status >= 500))
  ) {
    return 'unreachable'
  }
  if (NO_RELEASE_CODES.has(code) || status === 404) return 'noRelease'
  return 'unknown'
}

// Message de l'erreur sur une ligne, tronqué, pour le diagnostic (infobulle
// de la section « À propos »).
export function updateErrorDetail(error: unknown): string {
  const line = (errorMessage(error) || String(error)).replace(/\s+/g, ' ').trim()
  return line.length > DETAIL_LENGTH ? `${line.slice(0, DETAIL_LENGTH - 1)}…` : line
}
