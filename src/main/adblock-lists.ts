// Listes de filtres du bloqueur de publicités (src/main/adblock.ts) :
// téléchargement, cache sur le disque, mise à jour et préparation des moteurs.
//
// Au premier lancement, les listes sont téléchargées en arrière-plan : Plume
// démarre sans les attendre, et le bloqueur s'active dès qu'elles sont prêtes.
// Ensuite, tout est gardé dans le dossier de données de Plume
// (%APPDATA%\Plume\adblock sous Windows) : les listes elles-mêmes, et les
// moteurs déjà préparés, rechargés en quelques millisecondes au démarrage,
// même sans réseau. Les listes sont mises à jour une fois par jour, et
// « uBlock – Quick fixes », qui suit au plus près les changements de YouTube,
// toutes les six heures.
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

// Listes tenues par Ghostery sur son CDN : celles de uBlock Origin (uAssets)
// et d'EasyList, reprises plusieurs fois par jour et mises au format
// qu'attend son moteur (arguments des scriptlets encodés). Chaque liste y a
// un fichier metadata.json, dont la dernière révision donne le fichier à jour.
// La copie du dépôt GitHub de Ghostery, utilisée avant PLU-40, n'était plus
// mise à jour : il lui manquait un tiers des correctifs YouTube récents.
const GHOSTERY_CDN = 'https://cdn.ghostery.com/adblocker/resources'

// Fichier d'une liste : sur le CDN de Ghostery (par son nom) ou à une adresse.
type ListSource = { cdn: string } | { url: string }

const cdn = (name: string): ListSource => ({ cdn: name })

// Fichiers de chaque liste ; une liste en plusieurs fichiers est réunie.
const LIST_SOURCES: Readonly<Record<FilterListId, readonly ListSource[]>> = {
  easylist: [cdn('easylist')],
  'liste-fr': [{ url: 'https://easylist-downloads.adblockplus.org/liste_fr.txt' }],
  'ublock-filters': [
    cdn('ublock-filters'),
    cdn('ublock-filters-2020'),
    cdn('ublock-filters-2021'),
    cdn('ublock-filters-2022'),
    cdn('ublock-filters-2023'),
    cdn('ublock-filters-2024'),
    cdn('ublock-filters-2025'),
    cdn('ublock-filters-2026')
  ],
  'ublock-unbreak': [cdn('ublock-unbreak')],
  'ublock-quick-fixes': [cdn('ublock-quick-fixes')],
  easyprivacy: [cdn('easyprivacy')],
  'ublock-privacy': [cdn('ublock-privacy')],
  'peter-lowe': [cdn('plowe-0')],
  'easylist-cookie': [cdn('easylist-cookie')],
  'ublock-cookies': [cdn('ublock-annoyances-cookies')],
  'ublock-annoyances': [cdn('ublock-annoyances-others')],
  'fanboy-social': [{ url: 'https://easylist.to/easylist/fanboy-social.txt' }]
}

// Scripts et fichiers de remplacement de uBlock Origin, utilisés par certaines
// règles (neutraliser un script de mesure d'audience sans casser la page…).
const RESOURCES_SOURCE = cdn('ublock-resources-json')
const RESOURCES_FILE = 'resources.json'

// Mise à jour des listes : une fois par jour, vérifié toutes les heures
// (Plume peut rester ouvert plusieurs jours). Les listes fréquentes le sont
// toutes les six heures : YouTube change souvent, et ses correctifs arrivent
// d'abord dans « Quick fixes ».
const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000
const FREQUENT_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000
const FREQUENT_LISTS: readonly FilterListId[] = ['ublock-quick-fixes']
const CHECK_INTERVAL_MS = 60 * 60 * 1000
// Au-delà, un téléchargement est abandonné (il sera retenté à la prochaine vérification).
const DOWNLOAD_TIMEOUT_MS = 60_000

// Version du format de cache.json, enregistrée dans le fichier lui-même. La
// version 2 (PLU-40) change la source des listes et les réglages du moteur :
// tout est téléchargé et préparé de nouveau.
const CACHE_VERSION = 2

// Moteurs prêts à l'emploi.
export interface LoadedEngines {
  engines: Record<BlockingLevel, FiltersEngine | null>
  // Catégorie des règles de traqueurs et de nuisances (getId() >>> 0) ; les
  // autres règles sont des publicités.
  categories: Map<number, AdblockCategory>
}

// Ce que décrit cache.json : la dernière mise à jour réussie (de toutes les
// listes, et des listes fréquentes), et les listes avec lesquelles les
// moteurs enregistrés ont été préparés.
interface CacheInfo {
  updatedAt: number | null
  frequentUpdatedAt: number | null
  builtWith: Record<BlockingLevel, FilterListId[]> | null
}

const NO_CACHE: Readonly<CacheInfo> = { updatedAt: null, frequentUpdatedAt: null, builtWith: null }

let cacheInfo: CacheInfo = { ...NO_CACHE }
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
  if (typeof data !== 'object' || data === null) return { ...NO_CACHE }
  const { version, engineVersion, updatedAt, frequentUpdatedAt, builtWith } = data as Record<
    string,
    unknown
  >
  if (version !== CACHE_VERSION) return { ...NO_CACHE }
  const built = builtWith as Record<string, unknown> | null | undefined
  const dateOf = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null
  return {
    updatedAt: dateOf(updatedAt),
    frequentUpdatedAt: dateOf(frequentUpdatedAt),
    // Moteurs préparés par une autre version du moteur : à refaire.
    builtWith:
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

// Dernière révision d'une liste du CDN de Ghostery (empreinte de son contenu).
async function cdnRevision(name: string): Promise<string> {
  const metadata: unknown = JSON.parse(await download(`${GHOSTERY_CDN}/${name}/metadata.json`))
  const revisions = (metadata as { revisions?: unknown } | null)?.revisions
  const revision: unknown = Array.isArray(revisions) ? revisions.at(-1) : undefined
  if (typeof revision !== 'string' || !/^[0-9a-f]+$/.test(revision)) {
    throw new Error(`${name} : révision introuvable sur le CDN de Ghostery`)
  }
  return revision
}

async function downloadSource(source: ListSource): Promise<string> {
  if ('url' in source) return download(source.url)
  const revision = await cdnRevision(source.cdn)
  return download(`${GHOSTERY_CDN}/${source.cdn}/${revision}/list.txt`)
}

// Télécharge une liste (tous ses fichiers) et l'enregistre. Vrai si elle a
// changé. En cas d'échec, la liste enregistrée reste en place.
async function downloadList(id: FilterListId): Promise<boolean> {
  const parts = await Promise.all(LIST_SOURCES[id].map(downloadSource))
  const text = parts.join('\n')
  if ((await readText(listPath(`${id}.txt`))) === text) return false
  await writeAtomic(listPath(`${id}.txt`), text)
  return true
}

async function downloadResources(): Promise<boolean> {
  const text = await downloadSource(RESOURCES_SOURCE)
  if ((await readText(listPath(RESOURCES_FILE))) === text) return false
  await writeAtomic(listPath(RESOURCES_FILE), text)
  return true
}

function setUpdating(value: boolean): void {
  isUpdating = value
  onStatus()
}

// Listes à télécharger : « missing », seulement celles qu'on n'a pas encore ;
// « frequent », les listes fréquentes ; « all », toutes.
type UpdateScope = 'missing' | 'frequent' | 'all'

// Télécharge les listes utilisées de cette portée, puis prépare de nouveau
// les moteurs si l'une d'elles a changé.
async function updateLists(scope: UpdateScope): Promise<void> {
  const used = usedLists()
  const missing = await Promise.all(
    used.map(async (id) => (await readText(listPath(`${id}.txt`))) === null)
  )
  const targets =
    scope === 'all'
      ? used
      : scope === 'frequent'
        ? used.filter((id) => FREQUENT_LISTS.includes(id))
        : used.filter((_id, index) => missing[index])
  const needsResources =
    scope === 'all' || (scope === 'missing' && (await readText(listPath(RESOURCES_FILE))) === null)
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
    if (scope !== 'missing' && !hasFailed) {
      const now = Date.now()
      if (scope === 'all') cacheInfo.updatedAt = now
      cacheInfo.frequentUpdatedAt = now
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

function isOlderThan(date: number | null, interval: number): boolean {
  return date === null || Date.now() - date >= interval
}

// Mise à jour à faire maintenant : toutes les listes une fois par jour, les
// listes fréquentes toutes les six heures, sinon seulement celles qui manquent.
function dueScope(): UpdateScope {
  if (isOlderThan(cacheInfo.updatedAt, UPDATE_INTERVAL_MS)) return 'all'
  if (isOlderThan(cacheInfo.frequentUpdatedAt, FREQUENT_UPDATE_INTERVAL_MS)) return 'frequent'
  return 'missing'
}

// Démarre les listes : recharge les moteurs enregistrés (ou les prépare),
// puis télécharge ce qui manque ou n'est plus à jour. Rien n'est attendu :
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
    await updateLists(dueScope())
  })
  setInterval(() => {
    const scope = dueScope()
    if (scope !== 'missing' && !isUpdating) void enqueue(() => updateLists(scope))
  }, CHECK_INTERVAL_MS).unref()
}

// Les listes cochées ont changé : on télécharge celles qu'on n'a pas encore,
// puis on prépare de nouveau les moteurs.
export function rebuildAdblockEngines(): Promise<void> {
  return enqueue(async () => {
    await updateLists('missing')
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
  return enqueue(() => updateLists('all'))
}

export function adblockListsStatus(): {
  updatedAt: number | null
  isUpdating: boolean
  hasFailed: boolean
} {
  return { updatedAt: cacheInfo.updatedAt, isUpdating, hasFailed }
}
