// Icônes des sites (PLU-109). Le main les télécharge dans la session de la
// page, donc avec ses cookies : un site qui demande une connexion pour servir
// son icône (GitLab privé, intranet…) la donne. L'interface, qui a sa propre
// session, n'aurait que sa page de connexion : elle reçoit donc l'image
// elle-même (« data:image/… »), jamais une adresse à charger.
//
// Les règles (quelles icônes essayer, avec ou sans cookies) sont dans
// src/shared/favicon.ts, la lecture des images dans src/shared/favicon-image.ts.

import { nativeImage, net } from 'electron'
import { isSameSite, isWebUrl } from '../shared/address'
import {
  MAX_FAVICON_BYTES,
  MAX_FAVICON_LENGTH,
  faviconAfterNavigation,
  faviconCandidates,
  sendsFaviconCredentials
} from '../shared/favicon'
import { cleanSvg, faviconFormat, pickIcoImage, pngSize } from '../shared/favicon-image'

// Côté le plus grand d'une icône gardée : au-delà, un PNG est réduit.
const MAX_SIZE = 64
// Un PNG plus grand n'est pas décodé par le main : quelques Ko peuvent
// décrire une image immense.
const MAX_DECODED_SIZE = 1024
// Au-delà, une icône n'est prise que si aucune autre ne se charge : l'état
// des onglets, envoyé souvent à l'interface, doit rester léger.
const LIGHT_LENGTH = 32_768
const DOWNLOAD_TIMEOUT_MS = 10 * 1000
const MAX_REDIRECTS = 5
// Aucune icône ne s'est chargée (VPN qui se connecte, serveur occupé…) :
// délai avant une seule nouvelle tentative.
const RETRY_DELAY_MS = 5 * 1000
// Une icône téléchargée est reprise telle quelle pendant ce temps ; une icône
// absente (404) n'est pas redemandée pendant celui-là.
const CACHE_MS = 60 * 60 * 1000
const MISSING_CACHE_MS = 10 * 60 * 1000
const MAX_CACHED = 300

interface SiteFavicon {
  // Image, en adresse data:.
  image: string
  // Adresse d'où elle vient ; null si la page la contenait déjà (data:).
  source: string | null
}

// Icônes déjà demandées dans chaque session, de la plus ancienne à la plus
// récente, par adresse, avec ou sans cookies (cacheKey) : une page n'affiche
// pas l'icône privée d'un autre site, connue grâce à sa connexion. image : null pour une icône absente du site. En mémoire
// seulement, et par session : un profil ne voit pas les icônes d'un autre.
type Cache = Map<string, { image: string | null; expiresAt: number }>
const caches = new WeakMap<Electron.Session, Cache>()

function cacheOf(webSession: Electron.Session): Cache {
  let cache = caches.get(webSession)
  if (!cache) {
    cache = new Map()
    caches.set(webSession, cache)
  }
  return cache
}

function cacheKey(pageUrl: string, url: string): string {
  return `${sendsFaviconCredentials(pageUrl, url) ? 'cookies' : 'public'} ${url}`
}

function remember(webSession: Electron.Session, key: string, image: string | null): void {
  const cache = cacheOf(webSession)
  cache.delete(key)
  cache.set(key, {
    image,
    expiresAt: Date.now() + (image === null ? MISSING_CACHE_MS : CACHE_MS)
  })
  const oldest = cache.keys().next()
  if (cache.size > MAX_CACHED && !oldest.done) cache.delete(oldest.value)
}

// Image en cache, null pour une icône absente du site, undefined si elle est à demander.
function recall(webSession: Electron.Session, key: string): string | null | undefined {
  const entry = caches.get(webSession)?.get(key)
  return entry && entry.expiresAt > Date.now() ? entry.image : undefined
}

// Oublie les icônes d'une session (profil supprimé, fenêtre privée fermée).
export function forgetFavicons(webSession: Electron.Session): void {
  caches.delete(webSession)
}

// Image prête pour l'interface ; null si ce n'en est pas une.
function toImage(bytes: Uint8Array): string | null {
  const format = faviconFormat(bytes)
  if (!format) return null
  if (format === 'image/x-icon') {
    const picked = pickIcoImage(bytes)
    if (!picked) return null
    return faviconFormat(picked) === 'image/png' ? toPng(picked) : toDataUrl(format, picked)
  }
  if (format === 'image/svg+xml') {
    const svg = cleanSvg(new TextDecoder().decode(bytes))
    return svg === null ? null : toDataUrl(format, Buffer.from(svg))
  }
  return format === 'image/png' ? toPng(bytes) : toDataUrl(format, bytes)
}

function toDataUrl(format: string, bytes: Uint8Array): string {
  return `data:${format};base64,${Buffer.from(bytes).toString('base64')}`
}

function toPng(bytes: Uint8Array): string | null {
  const size = pngSize(bytes)
  if (!size) return null
  const original = toDataUrl('image/png', bytes)
  const side = Math.max(size.width, size.height)
  if (side > MAX_DECODED_SIZE) return original
  const image = nativeImage.createFromBuffer(Buffer.from(bytes))
  if (image.isEmpty()) return null
  if (side <= MAX_SIZE && original.length <= LIGHT_LENGTH) return original
  const scale = Math.min(1, MAX_SIZE / side)
  const resized = image.resize({
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
    quality: 'best'
  })
  return toDataUrl('image/png', resized.toPNG())
}

type Answer =
  | { type: 'image'; bytes: Uint8Array }
  | { type: 'redirect'; url: string }
  // Le site n'a pas cette icône (404).
  | { type: 'missing' }
  // Refus, réseau coupé, fichier trop lourd… : à réessayer plus tard.
  | { type: 'failed' }

// Une requête, sans suivre de redirection : chaque nouvelle adresse est
// d'abord vérifiée, et ne reçoit les cookies que si elle y a droit.
function request(webSession: Electron.Session, pageUrl: string, url: string): Promise<Answer> {
  return new Promise((resolve) => {
    const call = net.request({
      url,
      session: webSession,
      redirect: 'manual',
      credentials: sendsFaviconCredentials(pageUrl, url) ? 'include' : 'omit',
      referrerPolicy: 'strict-origin-when-cross-origin'
    })
    const timer = setTimeout(() => {
      finish({ type: 'failed' })
    }, DOWNLOAD_TIMEOUT_MS)
    let isFinished = false
    const finish = (answer: Answer): void => {
      if (isFinished) return
      isFinished = true
      clearTimeout(timer)
      resolve(answer)
      call.abort()
    }
    // Certains sites refusent une image demandée sans référent. Comme dans
    // Chrome, il n'est pas donné d'une page chiffrée à une adresse qui ne l'est pas.
    if (pageUrl.startsWith('http:') || (isWebUrl(pageUrl) && url.startsWith('https:'))) {
      call.setHeader('Referer', `${new URL(pageUrl).origin}/`)
    }
    call.on('redirect', (_status, _method, target) => {
      finish({ type: 'redirect', url: target })
    })
    call.on('response', (response) => {
      const { statusCode } = response
      if (statusCode === 404 || statusCode === 410) {
        finish({ type: 'missing' })
        return
      }
      if (statusCode < 200 || statusCode > 299) {
        finish({ type: 'failed' })
        return
      }
      const chunks: Buffer[] = []
      let length = 0
      response.on('data', (chunk) => {
        length += chunk.length
        if (length > MAX_FAVICON_BYTES) finish({ type: 'failed' })
        else chunks.push(chunk)
      })
      response.on('end', () => {
        finish({ type: 'image', bytes: Buffer.concat(chunks) })
      })
      response.on('error', () => {
        finish({ type: 'failed' })
      })
    })
    // Sans écouteur « login », une demande de mot de passe HTTP est refusée :
    // une icône n'ouvre jamais de fenêtre de connexion.
    call.on('error', () => {
      finish({ type: 'failed' })
    })
    call.end()
  })
}

async function download(
  webSession: Electron.Session,
  pageUrl: string,
  iconUrl: string
): Promise<string | null> {
  let url = iconUrl
  for (let count = 0; count <= MAX_REDIRECTS && isWebUrl(url); count++) {
    const answer = await request(webSession, pageUrl, url)
    if (answer.type === 'redirect') {
      url = answer.url
      continue
    }
    const image = answer.type === 'image' ? toImage(answer.bytes) : null
    if (image !== null || answer.type === 'missing')
      remember(webSession, cacheKey(pageUrl, iconUrl), image)
    return image
  }
  return null
}

// Image du cache, sinon téléchargée.
function loadImage(
  webSession: Electron.Session,
  pageUrl: string,
  url: string
): Promise<string | null> {
  const known = recall(webSession, cacheKey(pageUrl, url))
  return known === undefined ? download(webSession, pageUrl, url) : Promise.resolve(known)
}

// Image intégrée à la page (data:) : vérifiée et réduite comme les autres.
async function readEmbedded(url: string): Promise<string | null> {
  if (url.length > MAX_FAVICON_LENGTH) return null
  const response = await fetch(url)
  return toImage(new Uint8Array(await response.arrayBuffer()))
}

// Icône d'une page si tout est déjà en cache ; undefined s'il faut télécharger.
function cachedFavicon(
  webSession: Electron.Session,
  pageUrl: string,
  candidates: readonly string[]
): SiteFavicon | undefined {
  for (const url of candidates) {
    const image = recall(webSession, cacheKey(pageUrl, url))
    if (image === null) continue
    if (image === undefined || image.length > LIGHT_LENGTH) return undefined
    return { image, source: url }
  }
  return undefined
}

// Première icône qui se charge, dans l'ordre ; une icône lourde seulement
// faute de mieux. null si aucune ne se charge.
async function loadFavicon(
  webSession: Electron.Session,
  pageUrl: string,
  candidates: readonly string[]
): Promise<SiteFavicon | null> {
  let heavy: SiteFavicon | null = null
  for (const url of candidates) {
    const isEmbedded = !isWebUrl(url)
    let image: string | null
    try {
      image = isEmbedded ? await readEmbedded(url) : await loadImage(webSession, pageUrl, url)
    } catch {
      // Adresse data: mal formée, session fermée… : icône suivante.
      image = null
    }
    if (image === null) continue
    const favicon = { image, source: isEmbedded ? null : url }
    if (image.length <= LIGHT_LENGTH) return favicon
    heavy ??= favicon
  }
  return heavy
}

// Icône du site affiché par une page, tenue à jour d'une page à l'autre.
export class PageFavicon {
  private readonly webContents: Electron.WebContents
  private readonly listeners: ((pageUrl: string) => void)[] = []
  private current: SiteFavicon | { image: null; source: null } = { image: null, source: null }
  private isRestored = false
  // Page à laquelle l'icône appartient.
  private pageUrl = ''
  // Dernières icônes annoncées, et si aucune n'a pu être chargée.
  private announced: readonly string[] = []
  private hasFailed = false
  // Numéros de la dernière recherche lancée et de la dernière affichée : une
  // réponse lente n'écrase pas une icône plus récente.
  private lastStarted = 0
  private lastShown = 0

  constructor(webContents: Electron.WebContents) {
    this.webContents = webContents
    webContents.on('did-navigate', (_event, url) => {
      this.navigate(url)
    })
    webContents.on('page-favicon-updated', (_event, urls) => {
      this.announced = urls
      this.search()
    })
  }

  // Image de l'icône, null tant qu'on n'en a pas.
  get image(): string | null {
    return this.current.image
  }

  // Icône chargée par la page elle-même, à enregistrer ; null tant que seule
  // l'icône restaurée s'affiche.
  get loaded(): SiteFavicon | null {
    return this.isRestored || this.current.image === null ? null : this.current
  }

  // Page rouverte : l'icône enregistrée s'affiche en attendant la sienne.
  restore(image: string | null, pageUrl: string): void {
    this.current = image === null ? { image: null, source: null } : { image, source: null }
    this.isRestored = true
    this.pageUrl = pageUrl
  }

  // Appelle listener à chaque nouvelle icône, avec l'adresse de la page qui
  // l'a annoncée (la page a pu changer pendant le téléchargement).
  onLoad(listener: (pageUrl: string) => void): void {
    this.listeners.push(listener)
  }

  private navigate(url: string): void {
    const isSame = isSameSite(this.pageUrl, url)
    const image = faviconAfterNavigation(this.image, this.pageUrl, url)
    if (image === null) this.current = { image: null, source: null }
    this.pageUrl = url
    if (!isSame) {
      this.announced = []
      this.hasFailed = false
      this.lastShown = this.lastStarted
    } else if (this.hasFailed) {
      // Même site, sans icône jusqu'ici : on vient peut-être de s'y
      // connecter, et Chromium n'annonce pas deux fois les mêmes icônes.
      this.search()
    }
  }

  private search(isRetry = false): void {
    const { session } = this.webContents
    const pageUrl = this.webContents.getURL()
    const candidates = faviconCandidates(pageUrl, this.announced)
    this.hasFailed = false
    if (candidates.length === 0) return
    const id = ++this.lastStarted
    const cached = cachedFavicon(session, pageUrl, candidates)
    if (cached) {
      this.show(id, cached, pageUrl)
      return
    }
    void loadFavicon(session, pageUrl, candidates).then((favicon) => {
      if (id <= this.lastShown || this.webContents.isDestroyed()) return
      if (favicon) {
        this.show(id, favicon, pageUrl)
        return
      }
      if (id !== this.lastStarted) return
      this.hasFailed = true
      if (isRetry) return
      setTimeout(() => {
        if (this.webContents.isDestroyed() || id !== this.lastStarted || !this.hasFailed) return
        this.search(true)
      }, RETRY_DELAY_MS)
    })
  }

  private show(id: number, favicon: SiteFavicon, pageUrl: string): void {
    this.lastShown = id
    this.current = favicon
    this.isRestored = false
    for (const listener of this.listeners) listener(pageUrl)
  }
}

const pageFavicons = new WeakMap<Electron.WebContents, PageFavicon>()

// Icône d'une page, suivie dès le premier appel. À appeler avant de poser
// d'autres écouteurs de navigation, qui la trouvent alors déjà à jour.
export function faviconOf(webContents: Electron.WebContents): PageFavicon {
  let favicon = pageFavicons.get(webContents)
  if (!favicon) {
    favicon = new PageFavicon(webContents)
    pageFavicons.set(webContents, favicon)
  }
  return favicon
}
