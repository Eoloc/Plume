// Page de Plume Mail dans un onglet : son protocole, sa session et ses
// préférences. C'est une page de Plume, pas un site : elle n'a accès qu'à
// l'API de Plume Mail (src/preload/mail.ts), jamais à celle de l'interface ni
// au script des pages web, et aucune page web n'a accès à son API.
//
// - Protocole plume: (déclaré privilégié avant le démarrage, comme https) :
//   seule l'adresse plume://mail et ses fichiers sont servis, et seulement
//   dans la session de Plume Mail. Toute autre adresse plume:// renvoie une
//   erreur, et aucune autre session ne connaît ce protocole.
// - Session persist:plume-mail, à part de celles des profils : aucune
//   extension, aucun script du bloqueur de publicités, toutes les
//   autorisations (caméra, notifications…) refusées.
// - Navigation verrouillée : la page ne quitte jamais plume://mail ; un lien
//   vers un site s'ouvre dans un onglet normal.

import { join, relative, resolve, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { nativeTheme, net, protocol, session, type WebContentsView } from 'electron'
import { isWebUrl } from '../../shared/address'
import { isMailUrl, MAIL_BACKGROUND, MAIL_SCHEME } from '../../shared/mail'
import { devServerUrl } from '../interface-page'

const MAIL_PARTITION = 'persist:plume-mail'

let mailSession: Electron.Session | null = null
// Vues de Plume Mail ouvertes : leur fond suit le thème.
const mailViews = new Set<WebContentsView>()

// À appeler avant que l'application ne soit prête (src/main/index.ts) : le
// protocole plume: se comporte comme https (adresses standard, origine
// sécurisée, fetch et stockage de la page).
export function registerMailScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MAIL_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true }
    }
  ])
}

function notFound(): Response {
  return new Response('Adresse inconnue', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  })
}

// Fichier compilé de la page (out/renderer) : mail.html pour plume://mail,
// et les fichiers qu'elle charge (assets/…). Un chemin qui sortirait du
// dossier est refusé.
function rendererFile(pathname: string): string | null {
  const name =
    pathname === '' || pathname === '/' ? 'mail.html' : decodeURIComponent(pathname.slice(1))
  if (name !== 'mail.html' && !name.startsWith('assets/')) return null
  const root = join(__dirname, '../renderer')
  const path = resolve(root, name)
  const inside = relative(root, path)
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? null : path
}

// Répond à une adresse plume:// de la page de Plume Mail. En développement,
// la page vient du serveur d'electron-vite (rechargement à chaud de son
// code) ; sinon, des fichiers compilés.
async function handleMailRequest(request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.host !== 'mail') return notFound()
  const devServer = devServerUrl()
  if (devServer) {
    const path = url.pathname === '' || url.pathname === '/' ? '/mail.html' : url.pathname
    return net.fetch(`${devServer}${path}${url.search}`, { headers: request.headers })
  }
  const file = rendererFile(url.pathname)
  return file ? net.fetch(pathToFileURL(file).toString()) : notFound()
}

// Session de Plume Mail, préparée à sa première utilisation.
function getMailSession(): Electron.Session {
  if (!mailSession) {
    mailSession = session.fromPartition(MAIL_PARTITION)
    mailSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false)
    })
    mailSession.setPermissionCheckHandler(() => false)
    mailSession.protocol.handle(MAIL_SCHEME, handleMailRequest)
  }
  return mailSession
}

// Préférences de la vue d'un onglet Plume Mail : isolée, sandboxée, sans
// Node, avec son seul preload.
export function mailPreferences(): Electron.WebPreferences {
  return {
    preload: join(__dirname, '../preload/mail.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    session: getMailSession()
  }
}

function backgroundColor(): string {
  return nativeTheme.shouldUseDarkColors ? MAIL_BACKGROUND.dark : MAIL_BACKGROUND.light
}

// À appeler une seule fois au démarrage : le fond des vues de Plume Mail suit
// le thème (le temps que la page s'affiche, ou se recharge).
export function setupMailBackground(): void {
  nativeTheme.on('updated', () => {
    for (const view of mailViews) view.setBackgroundColor(backgroundColor())
  })
}

// Prépare la vue d'un onglet Plume Mail : son fond, et sa navigation
// verrouillée. Un lien vers un site (clic, target=_blank, window.open)
// s'ouvre dans un onglet normal (openTab) ; rien d'autre ne quitte la page.
export function watchMailView(view: WebContentsView, openTab: (url: string) => void): void {
  view.setBackgroundColor(backgroundColor())
  mailViews.add(view)
  const { webContents } = view
  webContents.once('destroyed', () => {
    mailViews.delete(view)
  })
  webContents.on('will-navigate', (event) => {
    if (isMailUrl(event.url)) return
    event.preventDefault()
    if (isWebUrl(event.url)) openTab(event.url)
  })
  // Une redirection (par un serveur) n'a pas lieu dans plume://, mais par
  // prudence elle est refusée elle aussi.
  webContents.on('will-redirect', (event) => {
    if (!isMailUrl(event.url)) event.preventDefault()
  })
  webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) openTab(url)
    return { action: 'deny' }
  })
}
