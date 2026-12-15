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
//
// Outlook (PLU-49) suit le même déroulé avec la plateforme d'identité de
// Microsoft (https://learn.microsoft.com/entra/identity-platform/v2-oauth2-auth-code-flow),
// pour les comptes personnels et professionnels (point « common ») : une
// application « client public » enregistrée par Alexandre dans Microsoft
// Entra, sans code secret, avec la redirection http://localhost (Entra
// accepte n'importe quel port). Autorisations : Mail.ReadWrite, Mail.Send,
// User.Read et offline_access (jeton d'actualisation). Microsoft renouvelle le
// jeton d'actualisation à chaque usage : le nouveau remplace l'ancien.
// Chaque service est décrit par un OAuthServer (googleServer, microsoftServer).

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
const MICROSOFT_AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
const MICROSOFT_TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token'
export const OUTLOOK_SCOPE = 'offline_access User.Read Mail.ReadWrite Mail.Send'
// Codes d'erreur de Microsoft (« AADSTS65001: … ») : consentement refusé ou
// réservé à l'administrateur…
const MICROSOFT_CONSENT_ERRORS = ['AADSTS65001', 'AADSTS65004', 'AADSTS90008', 'AADSTS90094']
// … et application inconnue, mal réglée (redirection, client public) ou
// limitée à une seule organisation.
const MICROSOFT_CLIENT_ERRORS = [
  'AADSTS700016',
  'AADSTS7000218',
  'AADSTS50011',
  'AADSTS50020',
  'AADSTS50194'
]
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

// Service qui accorde les jetons : ses adresses, l'hôte de l'adresse de
// retour, les paramètres de l'application (client_id, et client_secret pour
// Google), ceux de la page de consentement et du renouvellement, et le
// classement de ses erreurs (error et error_description de sa réponse).
export interface OAuthServer {
  authUrl: string
  tokenUrl: string
  redirectHost: string
  clientParams: Record<string, string>
  authParams: Record<string, string>
  refreshParams: Record<string, string>
  errorKind: (error: unknown, description: string) => MailErrorKind
}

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
function googleErrorKind(error: unknown): MailErrorKind {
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

// Erreur renvoyée par Microsoft. Un compte professionnel dont l'organisation
// réserve le consentement à l'administrateur revient avec access_denied
// (après « Approbation de l'administrateur requise ») ou AADSTS65001 :
// adminConsent dit quoi faire.
function microsoftErrorKind(error: unknown, description: string): MailErrorKind {
  const code = /AADSTS\d+/.exec(description)?.[0] ?? ''
  if (
    MICROSOFT_CONSENT_ERRORS.includes(code) ||
    error === 'consent_required' ||
    error === 'access_denied'
  ) {
    return 'adminConsent'
  }
  if (
    MICROSOFT_CLIENT_ERRORS.includes(code) ||
    error === 'invalid_client' ||
    error === 'unauthorized_client'
  ) {
    return 'invalidOutlookClient'
  }
  if (error === 'invalid_grant' || error === 'interaction_required') return 'reconnect'
  return 'unknown'
}

// Google : client « Application de bureau », avec son code secret.
export function googleServer(client: MailClient): OAuthServer {
  return {
    authUrl: AUTH_URL,
    tokenUrl: TOKEN_URL,
    redirectHost: '127.0.0.1',
    clientParams: { client_id: client.clientId, client_secret: client.clientSecret },
    authParams: {
      scope: GMAIL_SCOPE,
      // offline : Google donne un jeton d'actualisation ; consent : il le
      // redonne même pour un compte déjà autorisé (reconnexion).
      access_type: 'offline',
      prompt: 'consent'
    },
    refreshParams: {},
    errorKind: googleErrorKind
  }
}

// Microsoft : application « client public » (sans code secret). Entra
// n'accepte que localhost comme adresse de retour d'une application de
// bureau ; le navigateur le résout vers 127.0.0.1, où le serveur écoute.
export function microsoftServer(clientId: string): OAuthServer {
  return {
    authUrl: MICROSOFT_AUTH_URL,
    tokenUrl: MICROSOFT_TOKEN_URL,
    redirectHost: 'localhost',
    clientParams: { client_id: clientId },
    authParams: {
      scope: OUTLOOK_SCOPE,
      response_mode: 'query',
      // Choisir le compte, même si un seul est connecté dans le profil.
      prompt: 'select_account'
    },
    refreshParams: { scope: OUTLOOK_SCOPE },
    errorKind: microsoftErrorKind
  }
}

// Requête au point de jetons du service.
async function tokenRequest(
  server: OAuthServer,
  params: Record<string, string>
): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await net.fetch(server.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...server.clientParams, ...params }).toString()
    })
  } catch (error) {
    throw new MailFailure('offline', String(error))
  }
  const data: unknown = await response.json().catch(() => null)
  const record = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {}
  if (!response.ok) {
    const description = record['error_description']
    const kind = server.errorKind(
      record['error'],
      typeof description === 'string' ? description : ''
    )
    throw new MailFailure(kind, String(response.status))
  }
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

// Nouveau jeton d'accès à partir du jeton d'actualisation d'un compte ;
// refreshToken : le nouveau jeton d'actualisation, si le service en donne un.
export async function refreshAccessToken(
  server: OAuthServer,
  refreshToken: string
): Promise<TokenSet> {
  return parseTokens(
    await tokenRequest(server, {
      ...server.refreshParams,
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
// reconnecter, que Google ou Microsoft présélectionne.
export async function startAuthorization(
  server: OAuthServer,
  loginHint: string | null
): Promise<Authorization> {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(16).toString('base64url')

  const listener = createServer()
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject)
    listener.listen(0, '127.0.0.1', () => {
      resolve()
    })
  })
  const { port } = listener.address() as AddressInfo
  const redirectUri = `http://${server.redirectHost}:${String(port)}`

  let settle: { resolve: (tokens: TokenSet) => void; reject: (error: unknown) => void } | null =
    null
  const result = new Promise<TokenSet>((resolve, reject) => {
    settle = { resolve, reject }
  })
  let isExchanging = false
  const finish = (outcome: { tokens: TokenSet } | { error: unknown }): void => {
    clearTimeout(timer)
    listener.close()
    const current = settle
    settle = null
    if (!current) return
    if ('tokens' in outcome) current.resolve(outcome.tokens)
    else current.reject(outcome.error)
  }
  const timer = setTimeout(() => {
    finish({ error: new AuthorizationCancelled() })
  }, AUTHORIZATION_TIMEOUT_MS)

  listener.on('request', (request, response) => {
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
      respond(response, 403, 'Connexion refusée', 'Reviens à Plume Mail pour en savoir plus.')
      const description = url.searchParams.get('error_description') ?? ''
      finish({ error: new MailFailure(server.errorKind(error, description)) })
      return
    }
    isExchanging = true
    tokenRequest(server, {
      ...server.refreshParams,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    })
      .then((data) => {
        const tokens = parseTokens(data)
        if (!tokens.refreshToken) throw new MailFailure('unknown', "pas de jeton d'actualisation")
        respond(response, 200, 'Compte connecté', 'Tu peux fermer cet onglet.')
        finish({ tokens })
      })
      .catch((exchangeError: unknown) => {
        respond(
          response,
          500,
          'La connexion n’a pas abouti',
          'Reviens à Plume Mail pour en savoir plus.'
        )
        finish({ error: exchangeError })
      })
  })

  const params = new URLSearchParams({
    client_id: server.clientParams['client_id'] ?? '',
    redirect_uri: redirectUri,
    response_type: 'code',
    ...server.authParams,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state
  })
  if (loginHint) params.set('login_hint', loginHint)

  return {
    url: `${server.authUrl}?${params.toString()}`,
    redirectOrigin: redirectUri,
    result,
    cancel: () => {
      finish({ error: new AuthorizationCancelled() })
    }
  }
}
