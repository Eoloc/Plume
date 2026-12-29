// Serveurs d'extensions de Google (PLU-142) : téléchargement des paquets et
// recherche des mises à jour. Les demandes sont les mêmes que celles de la
// bibliothèque electron-chrome-web-store, mais elle les fait avec le fetch de
// Node, qui ignore les certificats du système (trousseau de macOS, magasin de
// Windows) et son proxy : derrière un antivirus ou un proxy qui inspecte le
// HTTPS, tout échouait (« unable to get local issuer certificate »). Plume les
// fait par le réseau de Chromium : le fetch de la session du profil, donné par
// src/main/extensions.ts. Sans Electron, testé par extension-store.test.ts.

import { randomUUID } from 'node:crypto'
import { readCrx, unpackCrx } from './extension-crx.ts'

const CRX_URL = 'https://clients2.google.com/service/update2/crx'
const UPDATE_URL = 'https://update.googleapis.com/service/update2/json'

// Adresse de mise à jour des extensions du store (update_url du manifeste).
export const STORE_UPDATE_URL = CRX_URL

// Un téléchargement qui ne reçoit plus rien est abandonné. Pas de limite sur sa
// durée totale : certains paquets dépassent 100 Mo.
const STALL_TIMEOUT_MS = 60 * 1000

// Google protège cette réponse JSON par un préfixe.
const JSON_PREFIX = ")]}'"

const SESSION_ID = randomUUID()

// fetch d'une session d'Electron.
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

export interface InstalledVersion {
  id: string
  version: string
}

export interface ExtensionUpdate extends InstalledVersion {
  url: string
}

// Compare deux versions d'extension (« 4.9.86 »), nombre par nombre.
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

// Adresse du paquet d'une extension, dans sa dernière version.
export function packageUrl(id: string, chromeVersion: string): string {
  const url = new URL(CRX_URL)
  url.searchParams.set('response', 'redirect')
  url.searchParams.set('acceptformat', 'crx3')
  url.searchParams.set('x', new URLSearchParams({ id, uc: '' }).toString())
  url.searchParams.set('prodversion', chromeVersion)
  return url.toString()
}

// Contenu d'une adresse. Google répond 204 ou 404 pour une extension absente.
async function download(
  fetcher: Fetcher,
  url: string,
  init: RequestInit = {},
  stallTimeout = STALL_TIMEOUT_MS
): Promise<Buffer> {
  const controller = new AbortController()
  const abort = (): void => {
    controller.abort(new Error('timeout : le serveur ne répond plus'))
  }
  let timer = setTimeout(abort, stallTimeout)
  try {
    const response = await fetcher(url, { ...init, signal: controller.signal })
    if (response.status !== 200 || !response.body) {
      throw new Error(`Réponse HTTP ${String(response.status)} de ${new URL(url).hostname}`)
    }
    const chunks: Uint8Array[] = []
    const reader = (response.body as ReadableStream<Uint8Array>).getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks)
      chunks.push(value)
      clearTimeout(timer)
      timer = setTimeout(abort, stallTimeout)
    }
  } catch (error) {
    // Selon le moment, l'abandon arrive sous une autre forme (AbortError).
    throw controller.signal.aborted ? controller.signal.reason : error
  } finally {
    clearTimeout(timer)
  }
}

// Télécharge le paquet d'une extension, le vérifie et le décompresse dans
// <dossier>\<identifiant>\<version>_0 ; renvoie ce chemin.
export async function downloadExtension(
  fetcher: Fetcher,
  url: string,
  id: string,
  extensionsDir: string,
  stallTimeout?: number
): Promise<string> {
  const file = await download(fetcher, url, {}, stallTimeout)
  return unpackCrx(await readCrx(file, id), extensionsDir)
}

// Mises à jour annoncées par Google pour des extensions installées. Une
// extension retirée du store n'a pas de réponse exploitable : elle est ignorée.
export function readUpdates(
  text: string,
  installed: readonly InstalledVersion[]
): ExtensionUpdate[] {
  if (!text.startsWith(JSON_PREFIX)) throw new Error('Réponse illisible du serveur de mises à jour')
  const data = JSON.parse(text.slice(JSON_PREFIX.length)) as {
    response?: {
      app?: {
        appid?: string
        updatecheck?: {
          status?: string
          urls?: { url?: { codebase?: string }[] }
          manifest?: { version?: string }
        }
      }[]
    }
  } | null
  const updates: ExtensionUpdate[] = []
  for (const { appid, updatecheck } of data?.response?.app ?? []) {
    const current = installed.find(({ id }) => id === appid)
    const version = updatecheck?.manifest?.version
    const url = updatecheck?.urls?.url?.find(({ codebase }) => codebase?.startsWith('https://'))
    if (!current || updatecheck?.status !== 'ok' || !version || !url?.codebase) continue
    if (compareVersions(current.version, version) < 0) {
      updates.push({ id: current.id, version, url: url.codebase })
    }
  }
  return updates
}

export async function findUpdates(
  fetcher: Fetcher,
  installed: readonly InstalledVersion[],
  chromeVersion: string
): Promise<ExtensionUpdate[]> {
  if (installed.length === 0) return []
  const systems: Partial<Record<NodeJS.Platform, string>> = { win32: 'win', darwin: 'mac' }
  const response = await download(fetcher, UPDATE_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'X-Goog-Update-Interactivity': 'bg',
      'X-Goog-Update-AppId': installed.map(({ id }) => id).join(','),
      'X-Goog-Update-Updater': `chromiumcrx-${chromeVersion}`
    },
    body: JSON.stringify({
      request: {
        '@updater': 'electron-chrome-web-store',
        acceptformat: 'crx3',
        // Sans la version installée : avec elle, Google répond toujours
        // « noupdate ». Plume compare lui-même.
        app: installed.map(({ id }) => ({ appid: id, updatecheck: {} })),
        os: {
          platform: systems[process.platform] ?? process.platform,
          arch: process.arch === 'ia32' ? 'x86' : process.arch
        },
        prodversion: chromeVersion,
        protocol: '3.1',
        requestid: randomUUID(),
        sessionid: SESSION_ID
      }
    })
  })
  return readUpdates(response.toString('utf8'), installed)
}
