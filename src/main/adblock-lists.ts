// Listes de filtres du bloqueur de publicités (src/main/adblock.ts) :
// téléchargement, cache sur le disque, mise à jour et préparation des moteurs.
//
// Au premier lancement, les listes sont téléchargées en arrière-plan : Plume
// démarre sans les attendre, et le bloqueur s'active dès qu'elles sont prêtes.
// Ensuite, tout est gardé dans le dossier de données de Plume
// (%APPDATA%\plume\adblock sous Windows) : les listes elles-mêmes, et les
// moteurs déjà préparés, rechargés en quelques millisecondes au démarrage,
// même sans réseau. Les listes sont mises à jour une fois par jour.
//
// Préparer un moteur (lire toutes les règles) prend près d'une seconde : un
// thread à part s'en charge (src/main/adblock-worker.ts), sans figer l'interface.

import { app, net } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ENGINE_VERSION, FiltersEngine } from '@ghostery/adblocker'
import {
  BLOCKING_LEVELS,
  FILTER_LIST_IDS,
  FILTER_LISTS,
  type AdblockCategory,
  type BlockingLevel,
  type FilterListId
} from '../shared/adblock'
import type { WorkerInput, WorkerOutput } from './adblock-engine'
import createWorker from './adblock-worker?nodeWorker'

// Copies des listes tenues par Ghostery, au format qu'attend son moteur.
const GHOSTERY =
  'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets'
const UBLOCK = `${GHOSTERY}/ublock-origin`

// Adresses de chaque liste ; une liste en plusieurs fichiers est réunie.
const LIST_URLS: Readonly<Record<FilterListId, readonly string[]>> = {
  easylist: [`${GHOSTERY}/easylist/easylist.txt`],
  'liste-fr': ['https://easylist-downloads.adblockplus.org/liste_fr.txt'],
  'ublock-filters': [
    `${UBLOCK}/filters.txt`,
    `${UBLOCK}/filters-2020.txt`,
    `${UBLOCK}/filters-2021.txt`,
    `${UBLOCK}/filters-2022.txt`,
    `${UBLOCK}/filters-2023.txt`,
    `${UBLOCK}/filters-2024.txt`,
    `${UBLOCK}/filters-2025.txt`,
    `${UBLOCK}/filters-2026.txt`
  ],
  'ublock-unbreak': [`${UBLOCK}/unbreak.txt`],
  'ublock-quick-fixes': [`${UBLOCK}/quick-fixes.txt`],
  easyprivacy: [`${GHOSTERY}/easylist/easyprivacy.txt`],
  'ublock-privacy': [`${UBLOCK}/privacy.txt`],
  'peter-lowe': [`${GHOSTERY}/peter-lowe/serverlist.txt`],
  'easylist-cookie': [`${GHOSTERY}/easylist/easylist-cookie.txt`],
  'ublock-cookies': [`${UBLOCK}/annoyances-cookies.txt`],
  'ublock-annoyances': [`${UBLOCK}/annoyances-others.txt`],
  'fanboy-social': ['https://easylist.to/easylist/fanboy-social.txt']
}

// Scripts et fichiers de remplacement de uBlock Origin, utilisés par certaines
// règles (neutraliser un script de mesure d'audience sans casser la page…).
const RESOURCES_URL = `${UBLOCK}/resources.json`
const RESOURCES_FILE = 'resources.json'

// Mise à jour des listes : une fois par jour, vérifié toutes les heures
// (Plume peut rester ouvert plusieurs jours).
const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000
const CHECK_INTERVAL_MS = 60 * 60 * 1000
// Au-delà, un téléchargement est abandonné (il sera retenté à la prochaine vérification).
const DOWNLOAD_TIMEOUT_MS = 60_000

// Version du format de cache.json, enregistrée dans le fichier lui-même.
const CACHE_VERSION = 1

// Moteurs prêts à l'emploi.
export interface LoadedEngines {
  engines: Record<BlockingLevel, FiltersEngine | null>
  // Catégorie des règles de traqueurs et de nuisances (getId() >>> 0) ; les
  // autres règles sont des publicités.
  categories: Map<number, AdblockCategory>
}

// Ce que décrit cache.json : la dernière mise à jour réussie, et les listes
// avec lesquelles les moteurs enregistrés ont été préparés.
interface CacheInfo {
  updatedAt: number | null
  builtWith: Record<BlockingLevel, FilterListId[]> | null
}

let cacheInfo: CacheInfo = { updatedAt: null, builtWith: null }
let isUpdating = false
let hasFailed = false
// Listes de chaque niveau, fournies par le bloqueur (startAdblockLists).
let levelLists: () => Record<BlockingLevel, FilterListId[]> = () => ({ standard: [], strict: [] })
let onEngines: (loaded: LoadedEngines) => void = () => undefined
let onStatus: () => void = () => undefined
// Les tâches (téléchargement, préparation) passent l'une après l'autre.
let queue: Promise<void> = Promise.resolve()

function cacheDir(): string {
  return join(app.getPath('userData'), 'adblock')
}

function listPath(name: string): string {
  return join(cacheDir(), 'lists', name)
}

// Écriture par un fichier temporaire renommé ensuite : jamais de fichier à
// moitié écrit, même si Plume est fermé au même moment.
async function writeAtomic(path: string, data: string | Uint8Array): Promise<void> {
  await writeFile(`${path}.tmp`, data)
  await rename(`${path}.tmp`, path)
}

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

async function readBinary(path: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(path))
  } catch {
    return null
  }
}

function isListArray(value: unknown): value is FilterListId[] {
  return (
    Array.isArray(value) &&
    value.every((id) => typeof id === 'string' && Object.hasOwn(FILTER_LISTS, id))
  )
}

// cache.json vient du disque : une valeur invalide est ignorée.
async function loadCacheInfo(): Promise<CacheInfo> {
  const text = await readText(join(cacheDir(), 'cache.json'))
  let data: unknown = null
  try {
    data = text === null ? null : JSON.parse(text)
  } catch {
    // Fichier abîmé : on repart de zéro.
  }
  if (typeof data !== 'object' || data === null) return { updatedAt: null, builtWith: null }
  const { version, engineVersion, updatedAt, builtWith } = data as Record<string, unknown>
  const built = builtWith as Record<string, unknown> | null | undefined
  return {
    updatedAt:
      version === CACHE_VERSION && typeof updatedAt === 'number' && Number.isFinite(updatedAt)
        ? updatedAt
        : null,
    // Moteurs préparés par une autre version du moteur : à refaire.
    builtWith:
      version === CACHE_VERSION &&
      engineVersion === ENGINE_VERSION &&
      isListArray(built?.['standard']) &&
      isListArray(built['strict'])
        ? { standard: built['standard'], strict: built['strict'] }
        : null
  }
}

async function saveCacheInfo(): Promise<void> {
  await writeAtomic(
    join(cacheDir(), 'cache.json'),
    JSON.stringify({ version: CACHE_VERSION, engineVersion: ENGINE_VERSION, ...cacheInfo })
  )
}

function sameLists(
  a: Record<BlockingLevel, FilterListId[]>,
  b: Record<BlockingLevel, FilterListId[]>
): boolean {
  return BLOCKING_LEVELS.every(
    (level) => a[level].length === b[level].length && a[level].every((id) => b[level].includes(id))
  )
}

// Listes cochées dans au moins un niveau : les seules à télécharger.
function usedLists(): FilterListId[] {
  const levels = levelLists()
  return FILTER_LIST_IDS.filter((id) => BLOCKING_LEVELS.some((level) => levels[level].includes(id)))
}

function toIds(bytes: Uint8Array | null): Uint32Array {
  if (!bytes) return new Uint32Array()
  // Copie alignée : un Uint32Array doit commencer sur un multiple de 4 octets.
  const copy = bytes.slice()
  return new Uint32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4))
}

function toBytes(ids: Uint32Array): Uint8Array {
  return new Uint8Array(ids.buffer, ids.byteOffset, ids.byteLength)
}

function categoriesOf(
  trackers: Uint32Array,
  annoyances: Uint32Array
): Map<number, AdblockCategory> {
  const categories = new Map<number, AdblockCategory>()
  for (const id of trackers) categories.set(id, 'trackers')
  for (const id of annoyances) categories.set(id, 'annoyances')
  return categories
}

// Recharge un moteur sérialisé ; null s'il est illisible (fichier abîmé,
// autre version du moteur).
function deserialize(bytes: Uint8Array | null): FiltersEngine | null {
  if (!bytes) return null
  try {
    return FiltersEngine.deserialize(bytes)
  } catch {
    return null
  }
}

// Moteurs enregistrés, s'ils ont été préparés avec les listes cochées
// aujourd'hui ; null sinon (il faut les préparer de nouveau).
async function loadCachedEngines(): Promise<LoadedEngines | null> {
  const levels = levelLists()
  if (!cacheInfo.builtWith || !sameLists(cacheInfo.builtWith, levels)) return null
  const dir = cacheDir()
  const [standard, strict, trackers, annoyances] = await Promise.all([
    readBinary(join(dir, 'standard.bin')),
    readBinary(join(dir, 'strict.bin')),
    readBinary(join(dir, 'trackers.bin')),
    readBinary(join(dir, 'annoyances.bin'))
  ])
  const engines = { standard: deserialize(standard), strict: deserialize(strict) }
  // Un niveau qui a des listes doit avoir son moteur.
  if (BLOCKING_LEVELS.some((level) => levels[level].length > 0 && !engines[level])) return null
  return { engines, categories: categoriesOf(toIds(trackers), toIds(annoyances)) }
}

function runWorker(input: WorkerInput): Promise<WorkerOutput> {
  return new Promise((resolve, reject) => {
    const worker = createWorker({ workerData: input })
    worker.once('message', (output: WorkerOutput) => {
      resolve(output)
    })
    worker.once('error', reject)
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`Thread du bloqueur arrêté (code ${String(code)})`))
    })
  })
}

// Prépare les moteurs à partir des listes enregistrées, les enregistre et
// les donne au bloqueur. Une liste pas encore téléchargée est ignorée.
async function buildEngines(): Promise<void> {
  const levels = levelLists()
  const used = usedLists()
  const texts = await Promise.all(used.map((id) => readText(listPath(`${id}.txt`))))
  const lists = used.flatMap((id, index) => {
    const text = texts[index]
    return text ? [{ id, category: FILTER_LISTS[id].category, text }] : []
  })
  if (lists.length === 0) return
  const resources = await readText(listPath(RESOURCES_FILE))
  const output = await runWorker({
    lists,
    levels,
    resources,
    resourcesChecksum: String(resources?.length ?? 0)
  })

  const dir = cacheDir()
  const engines = {
    standard: output.engines.standard ? FiltersEngine.deserialize(output.engines.standard) : null,
    strict: output.engines.strict ? FiltersEngine.deserialize(output.engines.strict) : null
  }
  onEngines({ engines, categories: categoriesOf(output.trackers, output.annoyances) })

  for (const level of BLOCKING_LEVELS) {
    const bytes = output.engines[level]
    if (bytes) await writeAtomic(join(dir, `${level}.bin`), bytes)
  }
  await writeAtomic(join(dir, 'trackers.bin'), toBytes(output.trackers))
  await writeAtomic(join(dir, 'annoyances.bin'), toBytes(output.annoyances))
  // Les moteurs ne sont complets que si toutes les listes cochées étaient là.
  cacheInfo.builtWith = lists.length === used.length ? levels : null
  await saveCacheInfo()
}

async function download(url: string): Promise<string> {
  const response = await net.fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`${url} : ${String(response.status)}`)
  return response.text()
}

// Télécharge une liste (tous ses fichiers) et l'enregistre. Vrai si elle a
// changé. En cas d'échec, la liste enregistrée reste en place.
async function downloadList(id: FilterListId): Promise<boolean> {
  const parts = await Promise.all(LIST_URLS[id].map(download))
  const text = parts.join('\n')
  if ((await readText(listPath(`${id}.txt`))) === text) return false
  await writeAtomic(listPath(`${id}.txt`), text)
  return true
}

async function downloadResources(): Promise<boolean> {
  const text = await download(RESOURCES_URL)
  if ((await readText(listPath(RESOURCES_FILE))) === text) return false
  await writeAtomic(listPath(RESOURCES_FILE), text)
  return true
}

function setUpdating(value: boolean): void {
  isUpdating = value
  onStatus()
}

// Télécharge les listes utilisées (missingOnly : seulement celles qu'on n'a
// pas encore), puis prépare de nouveau les moteurs si l'une d'elles a changé.
async function updateLists(missingOnly: boolean): Promise<void> {
  const used = usedLists()
  const missing = await Promise.all(
    used.map(async (id) => (await readText(listPath(`${id}.txt`))) === null)
  )
  const targets = missingOnly ? used.filter((_id, index) => missing[index]) : used
  const needsResources = !missingOnly || (await readText(listPath(RESOURCES_FILE))) === null
  if (targets.length === 0 && !needsResources) return

  setUpdating(true)
  try {
    await mkdir(join(cacheDir(), 'lists'), { recursive: true })
    const results = await Promise.allSettled([
      ...targets.map(downloadList),
      ...(needsResources ? [downloadResources()] : [])
    ])
    hasFailed = results.some((result) => result.status === 'rejected')
    for (const result of results) {
      if (result.status === 'rejected') {
        console.error('Plume : impossible de télécharger une liste de filtres', result.reason)
      }
    }
    if (!missingOnly && !hasFailed) {
      cacheInfo.updatedAt = Date.now()
      await saveCacheInfo()
    }
    const changed = results.some((result) => result.status === 'fulfilled' && result.value)
    if (changed || !cacheInfo.builtWith) await buildEngines()
  } finally {
    setUpdating(false)
  }
}

// Ajoute une tâche à la file ; une erreur est signalée sans arrêter les suivantes.
function enqueue(task: () => Promise<void>): Promise<void> {
  queue = queue.then(task).catch((error: unknown) => {
    hasFailed = true
    console.error('Plume : erreur du bloqueur de publicités', error)
    onStatus()
  })
  return queue
}

function isUpdateDue(): boolean {
  return cacheInfo.updatedAt === null || Date.now() - cacheInfo.updatedAt >= UPDATE_INTERVAL_MS
}

// Démarre les listes : recharge les moteurs enregistrés (ou les prépare),
// puis télécharge ce qui manque ou a plus d'un jour. Rien n'est attendu :
// Plume démarre pendant ce temps, et loaded est appelé dès que des moteurs
// sont prêts, puis à chaque mise à jour.
export function startAdblockLists(
  lists: () => Record<BlockingLevel, FilterListId[]>,
  loaded: (engines: LoadedEngines) => void,
  statusChanged: () => void
): void {
  levelLists = lists
  onEngines = loaded
  onStatus = statusChanged
  void enqueue(async () => {
    cacheInfo = await loadCacheInfo()
    const cached = await loadCachedEngines()
    if (cached) onEngines(cached)
    else await buildEngines()
    await updateLists(!isUpdateDue())
  })
  setInterval(() => {
    if (isUpdateDue() && !isUpdating) void enqueue(() => updateLists(false))
  }, CHECK_INTERVAL_MS).unref()
}

// Les listes cochées ont changé : on télécharge celles qu'on n'a pas encore,
// puis on prépare de nouveau les moteurs.
export function rebuildAdblockEngines(): Promise<void> {
  return enqueue(async () => {
    await updateLists(true)
    if (!cacheInfo.builtWith || !sameLists(cacheInfo.builtWith, levelLists())) {
      setUpdating(true)
      try {
        await buildEngines()
      } finally {
        setUpdating(false)
      }
    }
  })
}

// Mise à jour demandée depuis la palette ou les paramètres.
export function updateAdblockLists(): Promise<void> {
  return enqueue(() => updateLists(false))
}

export function adblockListsStatus(): {
  updatedAt: number | null
  isUpdating: boolean
  hasFailed: boolean
} {
  return { updatedAt: cacheInfo.updatedAt, isUpdating, hasFailed }
}
