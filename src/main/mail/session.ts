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
//   vers un site s'ouvre dans un onglet normal. Le « vrai mail », affiché
//   dans une iframe isolée de la page (src/renderer/mail-frame.ts), ne
//   navigue jamais non plus : ses liens s'ouvrent eux aussi dans un onglet.
// - Pièces jointes : downloadMailAttachment les fait passer par le
//   gestionnaire de téléchargements de Plume (Ctrl+J), comme un fichier d'un site.
//   Le fichier enregistré porte la marque « venant d'Internet »
//   (Mark-of-the-Web) : SmartScreen et le mode protégé d'Office s'en servent.
// - Contenu distant des messages (images, styles, polices, PLU-66) : aucun
//   cookie n'est envoyé ni enregistré, aucun Referer ne part, et les
//   traqueurs connus du bloqueur de publicités ne sont jamais demandés.
// - Liens (PLU-66) : le main ne les ouvre pas lui-même. Il passe l'adresse à
//   la page, qui avertit si le lien affiche l'adresse d'un autre site, puis
//   demande son ouverture (openMailLink). Le lien survolé est signalé à la
//   page, qui montre son adresse comme la barre d'état d'un navigateur.

import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, relative, resolve, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { app, nativeTheme, net, protocol, session, type WebContentsView } from 'electron'
import { isWebUrl } from '../../shared/address'
import { IPC_CHANNELS } from '../../shared/ipc'
import { isMailUrl, MAIL_BACKGROUND, MAIL_SCHEME } from '../../shared/mail'
import { isTrackerRequest } from '../adblock'
import { watchDownloads } from '../downloads'
import { isMailtoUrl } from './mailto'
import { devServerUrl } from '../interface-page'

const MAIL_PARTITION = 'persist:plume-mail'

// Nom donné à une pièce jointe sans nom utilisable.
const DEFAULT_ATTACHMENT_NAME = 'piece-jointe'
// Site d'où viennent les pièces jointes et le contenu des messages : celui
// de Gmail, comme si le message était lu dans Gmail web.
const MAIL_ORIGIN = 'https://mail.google.com/'
// Marque « venant d'Internet » d'un fichier sous Windows (flux
// Zone.Identifier, zone 3 : Internet), telle que l'écrit un navigateur.
const ZONE_IDENTIFIER = `[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${MAIL_ORIGIN}\r\n`
// Requêtes du contenu des messages vers Internet : les seules concernées par
// les règles de confidentialité de la session (pas plume://).
const WEB_REQUESTS = { urls: ['http://*/*', 'https://*/*'] }
// Liens signalés à une page et pas encore ouverts : au plus autant.
const MAX_PENDING_LINKS = 20

const execFileAsync = promisify(execFile)

let mailSession: Electron.Session | null = null
// Dossier temporaire de chaque pièce jointe en cours de téléchargement, par
// adresse (file://) : il est effacé à la fin du téléchargement.
const attachmentFolders = new Map<string, string>()
// Vues de Plume Mail ouvertes : leur fond suit le thème.
const mailViews = new Set<WebContentsView>()
// Liens que chaque page a demandé d'ouvrir, en attendant qu'elle les
// confirme, et l'ouverture d'un onglet de sa fenêtre.
const pageLinks = new WeakMap<
  Electron.WebContents,
  { pending: string[]; openTab: (url: string) => void }
>()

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

// Retire un en-tête, quelle que soit sa casse ; vrai s'il y était.
function dropHeader(headers: Record<string, unknown>, name: string): boolean {
  let found = false
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== name) continue
    Reflect.deleteProperty(headers, key)
    found = true
  }
  return found
}

// Contenu distant des messages (images, styles, polices) : les traqueurs
// connus du bloqueur ne sont pas demandés ; les autres requêtes partent sans
// cookie ni Referer, et leurs réponses ne peuvent pas en enregistrer. Un
// expéditeur ne peut donc pas reconnaître Plume Mail d'un message à l'autre.
function protectRemoteContent(webSession: Electron.Session): void {
  const { webRequest } = webSession
  webRequest.onBeforeRequest(WEB_REQUESTS, (details, callback) => {
    callback({ cancel: isTrackerRequest(details, MAIL_ORIGIN) })
  })
  webRequest.onBeforeSendHeaders(WEB_REQUESTS, (details, callback) => {
    const requestHeaders = { ...details.requestHeaders }
    dropHeader(requestHeaders, 'cookie')
    dropHeader(requestHeaders, 'referer')
    callback({ requestHeaders })
  })
  webRequest.onHeadersReceived(WEB_REQUESTS, (details, callback) => {
    const responseHeaders = { ...details.responseHeaders }
    callback(dropHeader(responseHeaders, 'set-cookie') ? { responseHeaders } : {})
  })
  // Cookies enregistrés par une version précédente de Plume : effacés.
  void webSession.clearStorageData({ storages: ['cookies'] })
}

// Pose la marque « venant d'Internet » sur une pièce jointe enregistrée, si
// Chromium ne l'a pas déjà fait : flux Zone.Identifier sous Windows,
// attribut com.apple.quarantine sous macOS. SmartScreen, le mode protégé
// d'Office et Gatekeeper la lisent avant d'ouvrir le fichier.
async function markFromInternet(path: string): Promise<void> {
  if (process.platform === 'win32') {
    const stream = `${path}:Zone.Identifier`
    const current = await readFile(stream, 'utf8').catch(() => '')
    if (!/ZoneId=[34]/.test(current)) await writeFile(stream, ZONE_IDENTIFIER)
  } else if (process.platform === 'darwin') {
    const isMarked = await execFileAsync('xattr', ['-p', 'com.apple.quarantine', path]).then(
      () => true,
      () => false
    )
    if (isMarked) return
    // Drapeaux 0081 (fichier téléchargé, à vérifier), date en hexadécimal,
    // application qui l'a enregistré.
    const value = `0081;${Math.floor(Date.now() / 1000).toString(16)};Plume;`
    await execFileAsync('xattr', ['-w', 'com.apple.quarantine', value, path])
  }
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
    protectRemoteContent(mailSession)
    watchDownloads(mailSession, false)
    // Fin du téléchargement d'une pièce jointe (terminé, annulé ou
    // interrompu) : son fichier temporaire est effacé, et le fichier
    // enregistré marqué comme venant d'Internet.
    mailSession.on('will-download', (_event, item) => {
      const folder = attachmentFolders.get(item.getURL())
      if (folder === undefined) return
      attachmentFolders.delete(item.getURL())
      item.once('done', (_doneEvent, state) => {
        void rm(folder, { recursive: true, force: true })
        if (state !== 'completed') return
        markFromInternet(item.getSavePath()).catch((error: unknown) => {
          console.error('Plume Mail : marque « venant d’Internet » non posée', error)
        })
      })
    })
  }
  return mailSession
}

// Nom de fichier sûr : sans dossier ni caractère interdit par Windows.
function safeFilename(filename: string): string {
  const name = basename(filename.replace(/\\/g, '/'))
    .replace(/[<>:"/\\|?*]|\p{Cc}/gu, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  return name === '' ? DEFAULT_ATTACHMENT_NAME : name
}

// Télécharge une pièce jointe d'un message, comme un fichier d'un site : son
// contenu, lu chez Google, est écrit dans un dossier temporaire, puis la
// session de Plume Mail le « télécharge » depuis ce fichier. Il passe ainsi
// par le gestionnaire de téléchargements de Plume (Ctrl+J), qui l'enregistre
// dans le dossier choisi sous son nom.
export async function downloadMailAttachment(filename: string, bytes: Buffer): Promise<void> {
  const folder = await mkdtemp(join(app.getPath('temp'), 'plume-mail-'))
  const file = join(folder, safeFilename(filename))
  await writeFile(file, bytes)
  const url = pathToFileURL(file).toString()
  attachmentFolders.set(url, folder)
  getMailSession().downloadURL(url)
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

// Un lien vers un site demande à s'ouvrir : la page le reçoit, avertit s'il
// est trompeur, puis demande son ouverture (openMailLink).
function requestLink(page: Electron.WebContents, url: string): void {
  const links = pageLinks.get(page)
  if (!links) return
  links.pending = [...links.pending.filter((pending) => pending !== url), url].slice(
    -MAX_PENDING_LINKS
  )
  page.send(IPC_CHANNELS.mailLinkRequest, url)
}

// La page confirme un lien : il s'ouvre dans un onglet normal, seulement si
// le main vient de le lui signaler. Faux sinon.
export function openMailLink(page: Electron.WebContents, url: string): boolean {
  const links = pageLinks.get(page)
  if (!links?.pending.includes(url)) return false
  links.pending = links.pending.filter((pending) => pending !== url)
  links.openTab(url)
  return true
}

// Ouvre une page dans un nouvel onglet normal, à la demande du main lui-même
// (page de désabonnement d'une lettre d'information, PLU-79) ; faux si la
// page de Plume Mail n'est plus là.
export function openMailTab(page: Electron.WebContents, url: string): boolean {
  const links = pageLinks.get(page)
  if (!links) return false
  links.openTab(url)
  return true
}

// Prépare la vue d'un onglet Plume Mail : son fond, et sa navigation
// verrouillée. Un lien vers un site (target=_blank, window.open) passe par
// la page (requestLink), qui l'ouvre dans un onglet normal (openTab) ; un
// lien mailto: ouvre un nouveau message (openMailto) ; rien d'autre ne
// quitte la page.
export function watchMailView(
  view: WebContentsView,
  openTab: (url: string) => void,
  openMailto: (url: string) => void
): void {
  view.setBackgroundColor(backgroundColor())
  mailViews.add(view)
  const { webContents } = view
  pageLinks.set(webContents, { pending: [], openTab })
  webContents.once('destroyed', () => {
    mailViews.delete(view)
  })
  // Lien survolé (dans la page ou le vrai mail) : la page montre son adresse.
  webContents.on('update-target-url', (_event, url) => {
    webContents.send(IPC_CHANNELS.mailHoverLink, url)
  })
  webContents.on('will-navigate', (event) => {
    if (isMailUrl(event.url)) return
    event.preventDefault()
    if (isWebUrl(event.url)) openTab(event.url)
    else if (isMailtoUrl(event.url)) openMailto(event.url)
  })
  // Le vrai mail (iframe sandbox, src/renderer/mail-frame.ts) ne quitte
  // jamais son contenu (about:srcdoc) : ses liens s'ouvrent dans un onglet
  // (fenêtre surgissante, ci-dessous) ; toute autre navigation (redirection
  // <meta>, lien vers l'iframe elle-même) est refusée.
  webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || event.url === 'about:srcdoc') return
    event.preventDefault()
  })
  // Une redirection (par un serveur) n'a pas lieu dans plume://, mais par
  // prudence elle est refusée elle aussi.
  webContents.on('will-redirect', (event) => {
    if (!isMailUrl(event.url)) event.preventDefault()
  })
  webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) requestLink(webContents, url)
    else if (isMailtoUrl(url)) openMailto(url)
    return { action: 'deny' }
  })
}
