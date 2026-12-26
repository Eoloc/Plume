// Historique de navigation : chaque page visitée (adresse, titre, icône,
// nombre de visites, date de chaque visite), commun à toutes les fenêtres.
// Les onglets signalent les visites (src/main/tabs.ts) ; la palette et la page
// historique interrogent l'historique par IPC ; les commandes du registre
// l'effacent (src/main/commands.ts).
//
// Stockage : une base SQLite, history.sqlite, dans le dossier de données de
// Plume (%APPDATA%\Plume sous Windows), ouverte avec le module node:sqlite
// intégré à Electron : aucune dépendance à installer ni à compiler. Un fichier
// JSON devrait être gardé en entier en mémoire et réécrit en entier à chaque
// enregistrement ; SQLite n'écrit que ce qui change et cherche parmi des
// dizaines de milliers de pages en quelques millisecondes, sans tout charger.
//
// Deux tables : pages (une ligne par adresse, avec son nombre de visites et sa
// dernière visite) et visits (une ligne par visite, avec sa date). Les visites
// servent à effacer une période : une page vue hier et il y a dix minutes reste
// dans l'historique quand on efface la dernière heure.
//
// La navigation n'attend jamais le disque : les visites, titres et icônes
// attendent en mémoire et sont écrits ensemble, en une seule transaction, deux
// secondes après le premier d'entre eux (et à la fermeture de Plume). Toute
// lecture écrit d'abord ce qui attend : elle voit l'historique à jour.

import { app, ipcMain } from 'electron'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite'
import { formatAddress, isFaviconUrl, isWebUrl } from '../shared/address'
import { MAX_FAVICON_LENGTH } from '../shared/favicon'
import { fold } from '../shared/fold'
import type {
  HistoryClearPeriod,
  HistoryCursor,
  HistoryEntry,
  HistoryEntryId,
  HistoryList,
  HistoryListQuery
} from '../shared/history'
import { IPC_CHANNELS, MAX_HISTORY_QUERY_LENGTH } from '../shared/ipc'
import { takeDistinctPages } from '../shared/page-key'
import { windowFromEvent } from './ipc-guard'
import { getSettings } from './settings'

const HISTORY_FILE = 'history.sqlite'
// Version du format de la base, enregistrée dans la base elle-même.
const SCHEMA_VERSION = 1
// Délai entre une visite et son écriture : les visites, titres et icônes
// arrivés entre-temps sont écrits en même temps.
const FLUSH_DELAY_MS = 2000
// Au-delà, le titre est coupé.
const MAX_TITLE_LENGTH = 1000
// Nombre de suggestions proposées à la palette.
const SUGGESTION_COUNT = 8
// Nombre de pages envoyées à la fois à la page historique.
const LIST_PAGE_SIZE = 100
// Au-delà, les mots suivants de la recherche sont ignorés.
const MAX_SEARCH_WORDS = 8

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

// Classement des suggestions (« frécence ») : le nombre de visites d'une page
// est multiplié par un poids d'autant plus fort que sa dernière visite est
// récente. Une page vue souvent la semaine passée passe ainsi devant une page
// vue une seule fois hier, et devant une page très visitée il y a un an.
const RECENCY_WEIGHTS: readonly { days: number; weight: number }[] = [
  { days: 4, weight: 100 },
  { days: 14, weight: 70 },
  { days: 31, weight: 50 },
  { days: 90, weight: 30 }
]
const OLD_WEIGHT = 10

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS pages (
    id INTEGER PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL DEFAULT '',
    favicon TEXT,
    -- Titre et adresse sans accents ni majuscules, pour la recherche.
    search TEXT NOT NULL,
    visit_count INTEGER NOT NULL,
    last_visit INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS pages_last_visit ON pages (last_visit);
  CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY,
    page_id INTEGER NOT NULL REFERENCES pages (id),
    time INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS visits_time ON visits (time);
  CREATE INDEX IF NOT EXISTS visits_page ON visits (page_id);
  -- Images des icônes (PLU-109), une seule fois par icône : une page garde
  -- l'adresse de la sienne (pages.favicon), comme avant cette table.
  CREATE TABLE IF NOT EXISTS icons (
    url TEXT PRIMARY KEY,
    image TEXT NOT NULL
  );
`

// Colonnes lues pour chaque page, avec les noms de HistoryEntry. L'icône est
// son image si elle est connue, sinon ce que la page a gardé.
const ENTRY_COLUMNS = `
  id, url, title,
  coalesce((SELECT image FROM icons WHERE icons.url = pages.favicon), favicon) AS favicon,
  visit_count AS visitCount, last_visit AS lastVisit`

// Retire les icônes dont plus aucune page ne se sert : une page effacée ne
// laisse pas la sienne.
const DELETE_UNUSED_ICONS =
  'DELETE FROM icons WHERE url NOT IN (SELECT favicon FROM pages WHERE favicon IS NOT NULL)'

// Changement en attente d'écriture.
type PendingChange =
  | { type: 'visit'; url: string; time: number }
  | { type: 'title'; url: string; title: string }
  | { type: 'favicon'; url: string; image: string; source: string | null }

// null si la base n'a pas pu être ouverte : Plume fonctionne alors sans historique.
let database: DatabaseSync | null = null
let pending: PendingChange[] = []
let flushTimer: NodeJS.Timeout | null = null

function openDatabase(): DatabaseSync {
  const db = new DatabaseSync(join(app.getPath('userData'), HISTORY_FILE))
  // WAL : les écritures s'ajoutent à un journal au lieu de réécrire la base,
  // et ne forcent pas l'écriture sur le disque à chaque transaction.
  // secure_delete : une page effacée est vraiment effacée du fichier.
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA secure_delete = ON;
  `)
  db.exec(SCHEMA)
  db.exec(`PRAGMA user_version = ${String(SCHEMA_VERSION)}`)
  return db
}

// Exécute plusieurs requêtes d'un bloc : toutes réussissent, ou aucune.
function transaction(db: DatabaseSync, run: () => void): void {
  db.exec('BEGIN')
  try {
    run()
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// Texte dans lequel on cherche : le titre et l'adresse (sans « https:// » ni
// « www. »), sans accents ni majuscules, comme la recherche de la palette.
function searchText(url: string, title: string): string {
  return fold(`${title} ${formatAddress(url).replace(/^(https?:\/\/)?www\./, '$1')}`)
}

function applyChange(db: DatabaseSync, change: PendingChange): void {
  switch (change.type) {
    case 'visit': {
      // Nouvelle page, ou une visite de plus pour une page connue.
      const page = db
        .prepare(
          `INSERT INTO pages (url, title, search, visit_count, last_visit)
           VALUES (?, '', ?, 1, ?)
           ON CONFLICT (url) DO UPDATE SET
             visit_count = visit_count + 1,
             last_visit = max(last_visit, excluded.last_visit)
           RETURNING id`
        )
        .get(change.url, searchText(change.url, ''), change.time)
      if (page) {
        db.prepare('INSERT INTO visits (page_id, time) VALUES (?, ?)').run(
          page['id'] ?? null,
          change.time
        )
      }
      break
    }
    case 'title':
      db.prepare('UPDATE pages SET title = ?, search = ? WHERE url = ?').run(
        change.title,
        searchText(change.url, change.title),
        change.url
      )
      break
    case 'favicon': {
      const { url, image, source } = change
      const { changes } = db
        .prepare('UPDATE pages SET favicon = ? WHERE url = ?')
        .run(source ?? image, url)
      // Page effacée entre-temps : son icône n'est pas gardée non plus.
      if (source === null || Number(changes) === 0) break
      db.prepare(
        `INSERT INTO icons (url, image) VALUES (?, ?)
         ON CONFLICT (url) DO UPDATE SET image = excluded.image WHERE image <> excluded.image`
      ).run(source, image)
      break
    }
  }
}

// Écrit tout ce qui attend, en une transaction.
function flush(): void {
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = null
  const db = database
  if (!db || pending.length === 0) return
  const changes = pending
  pending = []
  try {
    transaction(db, () => {
      for (const change of changes) applyChange(db, change)
    })
  } catch (error) {
    console.error("Plume : impossible d'enregistrer l'historique", error)
  }
}

function queue(change: PendingChange): void {
  pending.push(change)
  flushTimer ??= setTimeout(flush, FLUSH_DELAY_MS)
}

// Débuts d'adresses jamais enregistrés : la page de retour d'une connexion
// de Plume Mail (http://127.0.0.1:<port>/?code=…, src/main/mail/oauth.ts).
const ignoredPrefixes = new Set<string>()

// N'enregistre plus les pages dont l'adresse commence ainsi ; renvoie la
// fonction qui lève cette exception.
export function ignoreHistoryPrefix(prefix: string): () => void {
  ignoredPrefixes.add(prefix)
  return () => {
    ignoredPrefixes.delete(prefix)
  }
}

// L'historique est enregistré si le réglage le permet, et seulement pour les
// pages web (pas les pages d'erreur internes de Chromium, par exemple).
function isRecorded(url: string): boolean {
  return (
    database !== null &&
    getSettings().recordHistory &&
    isWebUrl(url) &&
    ![...ignoredPrefixes].some((prefix) => url.startsWith(prefix))
  )
}

// Une page vient d'être ouverte (lien, adresse saisie, page précédente…).
export function recordVisit(url: string): void {
  if (isRecorded(url)) queue({ type: 'visit', url, time: Date.now() })
}

// Titre de la page, connu une fois qu'elle a commencé à s'afficher.
export function recordTitle(url: string, title: string): void {
  if (isRecorded(url)) queue({ type: 'title', url, title: title.slice(0, MAX_TITLE_LENGTH) })
}

// Icône du site, connue après le titre : son image, et l'adresse d'où elle
// vient (null pour une image intégrée à la page).
export function recordFavicon(url: string, image: string, source: string | null): void {
  if (!isRecorded(url) || image.length > MAX_FAVICON_LENGTH) return
  queue({ type: 'favicon', url, image, source })
}

function asText(value: SQLOutputValue | undefined): string {
  return typeof value === 'string' ? value : ''
}

function toEntry(row: Record<string, SQLOutputValue>): HistoryEntry {
  const favicon = row['favicon']
  return {
    id: Number(row['id']),
    url: asText(row['url']),
    title: asText(row['title']),
    favicon: typeof favicon === 'string' && isFaviconUrl(favicon) ? favicon : null,
    visitCount: Number(row['visitCount']),
    lastVisit: Number(row['lastVisit'])
  }
}

// Conditions de recherche : chaque mot saisi doit se trouver dans le titre ou
// l'adresse. « ! » protège les caractères spéciaux de LIKE (% et _).
function searchConditions(text: string): { conditions: string[]; params: string[] } {
  const words = fold(text)
    .split(/\s+/)
    .filter((word) => word !== '')
    .slice(0, MAX_SEARCH_WORDS)
  return {
    conditions: words.map(() => "search LIKE ? ESCAPE '!'"),
    params: words.map((word) => `%${word.replace(/[!%_]/g, '!$&')}%`)
  }
}

// Suggestions de la palette : les pages qui contiennent le texte, classées
// par fréquence et récence, une seule fois par recherche web (PLU-130). Les
// doublons sont écartés avant de compter, sinon ils prendraient toutes les
// places : pas de LIMIT, on lit les pages une à une jusqu'au compte. Le tri ne
// porte que sur l'adresse ; titres et icônes ne sont lus que pour les gardées.
function searchHistory(db: DatabaseSync, text: string): HistoryEntry[] {
  const { conditions, params } = searchConditions(text)
  if (conditions.length === 0) return []
  flush()
  const now = Date.now()
  const weight = `CASE ${RECENCY_WEIGHTS.map(() => 'WHEN last_visit >= ? THEN ?').join(' ')} ELSE ? END`
  const weightParams = RECENCY_WEIGHTS.flatMap(({ days, weight }) => [now - days * DAY_MS, weight])
  const found = db
    .prepare(
      `SELECT id, url FROM pages
       WHERE ${conditions.join(' AND ')}
       ORDER BY visit_count * ${weight} DESC, last_visit DESC`
    )
    .iterate(...params, ...weightParams, OLD_WEIGHT)
  const pages = (function* () {
    for (const row of found) yield { id: Number(row['id']), url: asText(row['url']) }
  })()
  const read = db.prepare(`SELECT ${ENTRY_COLUMNS} FROM pages WHERE id = ?`)
  return takeDistinctPages(pages, SUGGESTION_COUNT).flatMap(({ id }) => {
    const row = read.get(id)
    return row ? [toEntry(row)] : []
  })
}

// Liste de la page historique, de la dernière visite à la plus ancienne, par
// portions. Sans recherche, l'index sur last_visit la rend immédiate. Avec une
// recherche, il ralentirait au contraire SQLite (une lecture de la table par
// page parcourue, même pour une recherche qui ne trouve rien) : « +last_visit »
// le désactive, et SQLite parcourt la table d'un trait puis trie ce qu'il a trouvé.
function listHistory(db: DatabaseSync, { text, after }: HistoryListQuery): HistoryList {
  flush()
  const { conditions, params } = searchConditions(text)
  const lastVisit = conditions.length > 0 ? '+last_visit' : 'last_visit'
  const values: SQLInputValue[] = [...params]
  if (after) {
    conditions.push(`(${lastVisit} < ? OR (${lastVisit} = ? AND id < ?))`)
    values.push(after.lastVisit, after.lastVisit, after.id)
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  // Une page de plus que demandé : s'il y en a une, la liste continue.
  const rows = db
    .prepare(
      `SELECT ${ENTRY_COLUMNS} FROM pages ${where}
       ORDER BY ${lastVisit} DESC, id DESC
       LIMIT ?`
    )
    .all(...values, LIST_PAGE_SIZE + 1)
  return {
    entries: rows.slice(0, LIST_PAGE_SIZE).map(toEntry),
    hasMore: rows.length > LIST_PAGE_SIZE
  }
}

// Page lue dans l'historique d'un autre navigateur (src/main/browser-import.ts) :
// son adresse, son titre et la date de chacune de ses visites.
export interface ImportedPage {
  url: string
  title: string
  visits: readonly number[]
}

// Ajoute à l'historique des pages d'un autre navigateur, en une transaction.
// Une page déjà connue garde son titre (s'il n'est pas vide) et reçoit les
// visites importées ; une visite déjà présente (même page, même date) n'est
// pas ajoutée une seconde fois : importer deux fois ne double rien. Le nombre
// de visites et la dernière visite sont ensuite recomptés, comme après un effacement.
export function importHistory(pages: readonly ImportedPage[]): void {
  const db = database
  if (!db || pages.length === 0) return
  flush()
  const upsertPage = db.prepare(
    `INSERT INTO pages (url, title, search, visit_count, last_visit)
     VALUES (?, ?, ?, 0, 0)
     ON CONFLICT (url) DO UPDATE SET
       title = CASE WHEN title = '' THEN excluded.title ELSE title END,
       search = CASE WHEN title = '' THEN excluded.search ELSE search END
     RETURNING id`
  )
  const insertVisit = db.prepare(
    `INSERT INTO visits (page_id, time)
     SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM visits WHERE page_id = ?1 AND time = ?2)`
  )
  const recount = db.prepare(
    `UPDATE pages SET
       visit_count = (SELECT count(*) FROM visits WHERE page_id = pages.id),
       last_visit = coalesce((SELECT max(time) FROM visits WHERE page_id = pages.id), 0)
     WHERE id = ?`
  )
  try {
    transaction(db, () => {
      for (const { url, title, visits } of pages) {
        if (!isWebUrl(url) || visits.length === 0) continue
        const kept = title.slice(0, MAX_TITLE_LENGTH)
        const page = upsertPage.get(url, kept, searchText(url, kept))
        const id = page?.['id']
        if (typeof id !== 'number') continue
        for (const time of visits) insertVisit.run(id, time)
        recount.run(id)
      }
    })
  } catch (error) {
    console.error("Plume : impossible d'importer l'historique", error)
  }
}

// Retire une page de l'historique, avec toutes ses visites.
export function deleteHistoryEntry(id: HistoryEntryId): void {
  const db = database
  if (!db) return
  flush()
  try {
    transaction(db, () => {
      db.prepare('DELETE FROM visits WHERE page_id = ?').run(id)
      db.prepare('DELETE FROM pages WHERE id = ?').run(id)
      db.exec(DELETE_UNUSED_ICONS)
    })
  } catch (error) {
    console.error("Plume : impossible de modifier l'historique", error)
  }
}

// Début de la période à effacer.
function periodStart(period: Exclude<HistoryClearPeriod, 'all'>): number {
  if (period === 'hour') return Date.now() - HOUR_MS
  const midnight = new Date()
  midnight.setHours(0, 0, 0, 0)
  return midnight.getTime()
}

// Efface les visites de la période. Une page visitée aussi avant garde ses
// visites plus anciennes ; les autres disparaissent.
export function clearHistory(period: HistoryClearPeriod): void {
  const db = database
  if (!db) return
  // Les visites en attente font partie de la période : elles sont écrites
  // d'abord, puis effacées avec les autres.
  flush()
  try {
    if (period === 'all') {
      db.exec('DELETE FROM visits; DELETE FROM pages; DELETE FROM icons;')
      // Reconstruit le fichier : il ne garde aucune trace des pages effacées.
      db.exec('VACUUM')
    } else {
      const start = periodStart(period)
      transaction(db, () => {
        db.prepare('DELETE FROM visits WHERE time >= ?').run(start)
        db.prepare(
          `UPDATE pages SET
             visit_count = (SELECT count(*) FROM visits WHERE page_id = pages.id),
             last_visit = coalesce((SELECT max(time) FROM visits WHERE page_id = pages.id), 0)
           WHERE last_visit >= ?`
        ).run(start)
        db.prepare('DELETE FROM pages WHERE visit_count = 0').run()
        db.exec(DELETE_UNUSED_ICONS)
      })
    }
    // Vide aussi le journal (WAL), qui contient encore les pages effacées.
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } catch (error) {
    console.error("Plume : impossible d'effacer l'historique", error)
  }
}

// Les demandes viennent de l'interface : on vérifie leur forme avant de s'en servir.
function isQueryText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_HISTORY_QUERY_LENGTH
}

function isCursor(value: unknown): value is HistoryCursor {
  if (typeof value !== 'object' || value === null) return false
  const { lastVisit, id } = value as Record<string, unknown>
  return Number.isSafeInteger(lastVisit) && Number.isSafeInteger(id)
}

function isListQuery(value: unknown): value is HistoryListQuery {
  if (typeof value !== 'object' || value === null) return false
  const { text, after } = value as Record<string, unknown>
  return isQueryText(text) && (after === null || isCursor(after))
}

// À appeler une seule fois au démarrage, après les réglages.
export function setupHistory(): void {
  try {
    database = openDatabase()
  } catch (error) {
    console.error("Plume : impossible d'ouvrir l'historique", error)
    database = null
  }

  ipcMain.handle(IPC_CHANNELS.historySearch, (event, text: unknown) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    if (!database || !isQueryText(text)) return []
    try {
      return searchHistory(database, text)
    } catch (error) {
      console.error("Plume : impossible de lire l'historique", error)
      return []
    }
  })

  ipcMain.handle(IPC_CHANNELS.historyList, (event, query: unknown): HistoryList => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    const empty: HistoryList = { entries: [], hasMore: false }
    if (!database || !isListQuery(query)) return empty
    try {
      return listHistory(database, query)
    } catch (error) {
      console.error("Plume : impossible de lire l'historique", error)
      return empty
    }
  })

  // Les fenêtres sont fermées : on écrit ce qui attend encore, puis on ferme la base.
  app.on('will-quit', () => {
    flush()
    database?.close()
    database = null
  })
}
