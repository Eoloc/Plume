// Pages des applications de Plume (plume://mail, plume://notes, plume://tasks) : ce qu'elles
// ont en commun. Ce sont des pages de Plume, pas des sites : chacune a sa
// session et son preload (src/main/mail/session.ts, src/main/local-app.ts).
//
// Protocole plume: (déclaré privilégié avant le démarrage, comme https) :
// seules l'adresse de l'application et les fichiers de sa page sont servis, et
// seulement dans la session de cette application. Toute autre adresse plume://
// renvoie une erreur, et aucune autre session ne connaît ce protocole.

import { isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { nativeTheme, net, protocol, type WebContentsView } from 'electron'
import { APP_BACKGROUND, APP_SCHEME, type AppId } from '../shared/apps'
import { devServerUrl } from './interface-page'

// Vues des applications ouvertes : leur fond suit le thème.
const appViews = new Set<WebContentsView>()

// À appeler avant que Plume ne soit prêt (src/main/index.ts) : le protocole
// plume: se comporte comme https (adresses standard, origine sécurisée, fetch
// et stockage de la page).
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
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
function rendererFile(app: AppId, pathname: string): string | null {
  const page = `${app}.html`
  const name = pathname === '' || pathname === '/' ? page : decodeURIComponent(pathname.slice(1))
  if (name !== page && !name.startsWith('assets/')) return null
  const root = join(__dirname, '../renderer')
  const path = resolve(root, name)
  const inside = relative(root, path)
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? null : path
}

// Sert les adresses plume:// d'une application, dans sa seule session. En
// développement, la page vient du serveur d'electron-vite (rechargement à
// chaud de son code) ; sinon, des fichiers compilés.
export function serveAppPage(app: AppId, appSession: Electron.Session): void {
  appSession.protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.host !== app) return notFound()
    const devServer = devServerUrl()
    if (devServer) {
      const path = url.pathname === '' || url.pathname === '/' ? `/${app}.html` : url.pathname
      return net.fetch(`${devServer}${path}${url.search}`, { headers: request.headers })
    }
    const file = rendererFile(app, url.pathname)
    return file ? net.fetch(pathToFileURL(file).toString()) : notFound()
  })
}

function backgroundColor(): string {
  return nativeTheme.shouldUseDarkColors ? APP_BACKGROUND.dark : APP_BACKGROUND.light
}

// À appeler une seule fois au démarrage : le fond des vues des applications
// suit le thème (le temps que la page s'affiche, ou se recharge).
export function setupAppBackground(): void {
  nativeTheme.on('updated', () => {
    for (const view of appViews) view.setBackgroundColor(backgroundColor())
  })
}

export function watchAppBackground(view: WebContentsView): void {
  view.setBackgroundColor(backgroundColor())
  appViews.add(view)
  view.webContents.once('destroyed', () => {
    appViews.delete(view)
  })
}
