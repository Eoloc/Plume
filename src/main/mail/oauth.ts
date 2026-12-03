// Connexion d'un compte Google par OAuth 2.0, comme une application de bureau
// (https://developers.google.com/identity/protocols/oauth2/native-app) :
//
// 1. Le main tire un secret à usage unique (PKCE : code_verifier, dont seule
//    l'empreinte part chez Google) et un paramètre state.
// 2. Il écoute sur http://127.0.0.1:<port libre> (node:http), le temps de la
//    connexion seulement.
// 3. La page de consentement de Google s'ouvre (dans un onglet de Plume, ou
//    dans le navigateur du système) ; une fois l'accès accordé, Google y
//    renvoie le navigateur vers 127.0.0.1 avec un code.
// 4. Le main vérifie state, échange le code (avec le code_verifier) contre les
//    jetons, répond à la page puis ferme le serveur.
//
// Une seule autorisation est demandée : gmail.modify (lire, envoyer, changer
// les libellés, mettre à la corbeille ; jamais de suppression définitive).
// Tous les appels passent par net.fetch d'Electron, qui suit le proxy du système.

import { createHash, randomBytes } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { net } from 'electron'
import type { MailErrorKind } from '../../shared/mail'
import type { MailClient } from './accounts'
import { MailFailure } from './provider'

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.modify'
// Au-delà, la connexion est abandonnée et le serveur fermé.
const AUTHORIZATION_TIMEOUT_MS = 10 * 60 * 1000

// Jetons reçus de Google. refreshToken : seulement à la connexion.
export interface TokenSet {
  accessToken: string
  expiresAt: number
  refreshToken: string | null
}

// Connexion abandonnée (délai dépassé, ou une autre connexion l'a remplacée).
export class AuthorizationCancelled extends Error {}

export interface Authorization {
  // Page de consentement de Google à ouvrir.
  url: string
  // Début des adresses de retour (http://127.0.0.1:<port>), à ne pas garder
  // dans l'historique.
  redirectOrigin: string
  result: Promise<TokenSet>
  cancel: () => void
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${String(char.charCodeAt(0))};`)
}

// Page affichée dans l'onglet au retour de Google, sans ressource externe.
function resultPage(title: string, message: string): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="color-scheme" content="light dark"><title>Plume Mail</title>
<style>body{font-family:'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;display:grid;
place-items:center;height:100vh;margin:0}main{max-width:420px;padding:24px;text-align:center}
h1{font-size:18px;font-weight:600;margin:0 0 8px}p{margin:0;opacity:.7;line-height:1.5}</style>
</head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body></html>`
}

function respond(response: ServerResponse, status: number, title: string, message: string): void {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'close'
  })
  response.end(resultPage(title, message))
}

// Erreur renvoyée par Google (dans l'adresse de retour ou par le point de jetons).
function errorKind(error: unknown): MailErrorKind {
  switch (error) {
    case 'admin_policy_enforced':
      return 'adminPolicy'
    case 'access_denied':
      return 'accessDenied'
    case 'invalid_grant':
      return 'reconnect'
    case 'invalid_client':
    case 'unauthorized_client':
      return 'invalidClient'
    default:
      return 'unknown'
  }
}

// Requête au point de jetons de Google.
async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await net.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString()
    })
  } catch (error) {
    throw new MailFailure('offline', String(error))
  }
  const data: unknown = await response.json().catch(() => null)
  const record = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {}
  if (!response.ok) throw new MailFailure(errorKind(record['error']), String(response.status))
  return record
}

function parseTokens(data: Record<string, unknown>): TokenSet {
  const { access_token: accessToken, expires_in: expiresIn, refresh_token: refreshToken } = data
  if (typeof accessToken !== 'string' || typeof expiresIn !== 'number') {
    throw new MailFailure('unknown', 'réponse de jetons invalide')
  }
  return {
    accessToken,
    expiresAt: Date.now() + expiresIn * 1000,
    refreshToken: typeof refreshToken === 'string' ? refreshToken : null
  }
}

// Nouveau jeton d'accès à partir du jeton d'actualisation d'un compte.
export async function refreshAccessToken(
  client: MailClient,
  refreshToken: string
): Promise<TokenSet> {
  return parseTokens(
    await tokenRequest({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    })
  )
}

// Révoque l'accès de Plume Mail au compte (il disparaît de
// myaccount.google.com/permissions). Faux si Google n'a pas pu être joint.
export async function revokeToken(token: string): Promise<boolean> {
  try {
    const response = await net.fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString()
    })
    // 400 : le jeton n'était déjà plus valable, l'accès est donc bien retiré.
    return response.ok || response.status === 400
  } catch {
    return false
  }
}

// Démarre une connexion : le serveur de retour écoute, la page de
// consentement est prête à ouvrir. loginHint : adresse du compte à
// reconnecter, que Google présélectionne.
export async function startAuthorization(
  client: MailClient,
  loginHint: string | null
): Promise<Authorization> {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(16).toString('base64url')

  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      resolve()
    })
  })
  const { port } = server.address() as AddressInfo
  const redirectUri = `http://127.0.0.1:${String(port)}`

  let settle: { resolve: (tokens: TokenSet) => void; reject: (error: unknown) => void } | null =
    null
  const result = new Promise<TokenSet>((resolve, reject) => {
    settle = { resolve, reject }
  })
  let isExchanging = false
  const finish = (outcome: { tokens: TokenSet } | { error: unknown }): void => {
    clearTimeout(timer)
    server.close()
    const current = settle
    settle = null
    if (!current) return
    if ('tokens' in outcome) current.resolve(outcome.tokens)
    else current.reject(outcome.error)
  }
  const timer = setTimeout(() => {
    finish({ error: new AuthorizationCancelled() })
  }, AUTHORIZATION_TIMEOUT_MS)

  server.on('request', (request, response) => {
    const url = new URL(request.url ?? '/', redirectUri)
    // L'icône que le navigateur demande, entre autres : rien à voir.
    if (url.pathname !== '/') {
      response.writeHead(404, { Connection: 'close' }).end()
      return
    }
    // state protège d'une page qui enverrait son propre code à ce port.
    if (url.searchParams.get('state') !== state || settle === null || isExchanging) {
      respond(
        response,
        400,
        'Requête inattendue',
        'Cette page ne correspond à aucune connexion en cours.'
      )
      return
    }
    const error = url.searchParams.get('error')
    const code = url.searchParams.get('code')
    if (error !== null || code === null) {
      respond(response, 403, 'Connexion refusée', 'Revenez à Plume Mail pour en savoir plus.')
      finish({ error: new MailFailure(errorKind(error)) })
      return
    }
    isExchanging = true
    tokenRequest({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    })
      .then((data) => {
        const tokens = parseTokens(data)
        if (!tokens.refreshToken) throw new MailFailure('unknown', "pas de jeton d'actualisation")
        respond(response, 200, 'Compte connecté', 'Vous pouvez fermer cet onglet.')
        finish({ tokens })
      })
      .catch((exchangeError: unknown) => {
        respond(response, 500, 'La connexion a échoué', 'Revenez à Plume Mail pour en savoir plus.')
        finish({ error: exchangeError })
      })
  })

  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GMAIL_SCOPE,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    // offline : Google donne un jeton d'actualisation ; consent : il le
    // redonne même pour un compte déjà autorisé (reconnexion).
    access_type: 'offline',
    prompt: 'consent'
  })
  if (loginHint) params.set('login_hint', loginHint)

  return {
    url: `${AUTH_URL}?${params.toString()}`,
    redirectOrigin: redirectUri,
    result,
    cancel: () => {
      finish({ error: new AuthorizationCancelled() })
    }
  }
}
