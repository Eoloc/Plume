// Mails gardés sur le PC (PLU-141) : une base SQLite par compte, chiffrée. Sans
// Electron, testée par src/main/mail/mail-store.test.ts ; ouverte par
// src/main/mail/cache-store.ts, interrogée par src/main/mail/thread-cache.ts.
//
// Tables :
// - threads : une ligne par fil, son résumé (morceaux, messages et libellés), son
//   historyId, s'il est vérifié (is_checked) et quand il a servi pour la dernière
//   fois (used_at) ;
// - boxes : les boîtes de chaque fil et sa date, pour lire une page de liste sans
//   déchiffrer les autres ;
// - messages : une ligne par message ; content, son contenu tel que le service l'a
//   donné (null : pas gardé), avant tout nettoyage ;
// - images : les images intégrées aux mails ;
// - box_reads : les boîtes déjà lues, et depuis quelle date le cache en connaît
//   tous les fils (covered_from) ;
// - meta : la clé de la base et le point de l'historique du compte.
//
// Chiffrement : tout texte de mail est chiffré (AES-256-GCM) avec une clé tirée au
// hasard, elle-même chiffrée par le système. Seuls restent lisibles des
// identifiants, des dates, des noms de boîtes et des tailles. Chaque valeur est
// liée à sa ligne : échangée avec une autre, elle ne se déchiffre plus.
//
// commit écrit en une seule transaction les fils changés et le point de
// l'historique qui les couvre : une coupure n'en laisse jamais un sans l'autre.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { DatabaseSync, type SQLOutputValue, type StatementSync } from 'node:sqlite'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import type { MailThread } from '../../shared/mail'

const SCHEMA_VERSION = 1
const KEY_BYTES = 32
const IV_BYTES = 12
const TAG_BYTES = 16
// Le journal de SQLite (WAL) ne garde pas plus que cela après une grosse écriture.
const WAL_BYTES = 4 * 1024 * 1024
// Pages rendues au disque après chaque petit lot effacé.
const VACUUM_PAGES = 2000

// Boîte dont le cache connaît tous les fils, sans exception.
export const WHOLE_BOX = -1

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    history_id TEXT NOT NULL,
    is_checked INTEGER NOT NULL,
    used_at INTEGER NOT NULL,
    summary BLOB NOT NULL,
    links BLOB
  );
  CREATE INDEX IF NOT EXISTS threads_used ON threads (used_at);
  CREATE TABLE IF NOT EXISTS boxes (
    thread_id TEXT NOT NULL,
    box TEXT NOT NULL,
    date INTEGER NOT NULL,
    -- Date sûre pour comparer à une page du service (unlistedThreads).
    sure_date INTEGER NOT NULL,
    PRIMARY KEY (thread_id, box)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS boxes_date ON boxes (box, date);
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    content BLOB
  );
  CREATE INDEX IF NOT EXISTS messages_thread ON messages (thread_id);
  CREATE TABLE IF NOT EXISTS images (
    message_id TEXT NOT NULL,
    part_id TEXT NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (message_id, part_id)
  );
  CREATE TABLE IF NOT EXISTS box_reads (box TEXT PRIMARY KEY, covered_from INTEGER) WITHOUT ROWID;
`

// Libellés d'un message d'un fil, dans l'ordre du fil.
export interface MessageLabels {
  id: string
  labelIds: string[]
}

// Résumé d'un fil : ses morceaux (le fil lui-même en premier), les identifiants
// de leurs messages, et les libellés de chaque message.
export interface ThreadSummary {
  pieces: MailThread[]
  members: [string, string[]][]
  messages: MessageLabels[]
}

// Un fil gardé. isChecked : à jour au point de l'historique enregistré ; faux, il
// est à relire avant de lui faire confiance.
export interface StoredThread extends ThreadSummary {
  id: string
  historyId: string
  isChecked: boolean
}

// Place d'un fil dans une boîte.
export interface BoxPlace {
  box: string
  date: number
  sureDate: number
}

// Ce qui s'écrit ensemble. uncheck : plus aucun fil n'est vérifié, et aucune boîte
// n'est connue en entier ; threads, écrits après, le sont. aside : fils sortis des
// boîtes en attendant d'être relus ; gone : supprimés, contenu compris.
export interface StoreBatch {
  uncheck: boolean
  threads: { thread: StoredThread; places: BoxPlace[] }[]
  checked: { id: string; historyId: string }[]
  aside: string[]
  gone: string[]
  reads: Map<string, number | null>
  historyId: string | null
}

export interface StoreOptions {
  // Taille et nombre de fils au-delà desquels les plus anciens s'effacent.
  maxBytes: number
  maxThreads: number
  // Faux : le disque est presque plein, plus rien ne s'ajoute.
  canAdd: () => boolean
  now?: () => number
}

// Chiffrement du système, pour la clé de la base.
export interface KeyVault {
  encrypt: (secret: string) => Promise<Buffer>
  decrypt: (encrypted: Buffer) => Promise<string>
}

const bytesOf = (value: SQLOutputValue | undefined): Buffer | null =>
  value instanceof Uint8Array ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : null

function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path)
  try {
    // auto_vacuum, avant la première table : la place effacée est rendue au
    // disque. secure_delete : un mail effacé l'est vraiment du fichier.
    db.exec(`
      PRAGMA auto_vacuum = INCREMENTAL;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA secure_delete = ON;
      PRAGMA journal_size_limit = ${String(WAL_BYTES)};
    `)
    const version = Number(db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0)
    if (version !== 0 && version !== SCHEMA_VERSION) throw new Error('version inconnue')
    db.exec(SCHEMA)
    db.exec(`PRAGMA user_version = ${String(SCHEMA_VERSION)}`)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export class MailStore {
  private readonly db: DatabaseSync
  private readonly key: Buffer
  private readonly options: StoreOptions
  private readonly now: () => number
  // Requêtes déjà préparées, par leur texte.
  private readonly statements = new Map<string, StatementSync>()

  private constructor(db: DatabaseSync, key: Buffer, options: StoreOptions) {
    this.db = db
    this.key = key
    this.options = options
    this.now = options.now ?? Date.now
  }

  // Ouvre la base d'un compte, ou la crée. Échoue si elle est illisible (abîmée,
  // d'une version plus récente, d'une autre session du système).
  static async open(path: string, vault: KeyVault, options: StoreOptions): Promise<MailStore> {
    const db = openDatabase(path)
    try {
      const wrapped = bytesOf(
        db.prepare("SELECT value FROM meta WHERE key = 'key'").get()?.['value']
      )
      if (wrapped) {
        const key = Buffer.from(await vault.decrypt(wrapped), 'base64')
        if (key.byteLength !== KEY_BYTES) throw new Error('clé illisible')
        return new MailStore(db, key, options)
      }
      const key = randomBytes(KEY_BYTES)
      const encrypted = await vault.encrypt(key.toString('base64'))
      db.prepare("INSERT INTO meta (key, value) VALUES ('key', ?)").run(encrypted)
      return new MailStore(db, key, options)
    } catch (error) {
      db.close()
      throw error
    }
  }

  // Base en mémoire, perdue à la fermeture : sans chiffrement du système, et tant
  // que celle du compte n'est pas ouverte.
  static inMemory(options: StoreOptions): MailStore {
    return new MailStore(openDatabase(':memory:'), randomBytes(KEY_BYTES), options)
  }

  close(): void {
    if (this.db.isOpen) this.db.close()
  }

  private sql(text: string): StatementSync {
    let statement = this.statements.get(text)
    if (!statement) {
      statement = this.db.prepare(text)
      this.statements.set(text, statement)
    }
    return statement
  }

  private transaction<T>(run: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = run()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  // Chiffre une valeur pour sa ligne (label).
  private seal(data: Buffer, label: string): Buffer {
    const iv = randomBytes(IV_BYTES)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(label))
    const sealed = Buffer.concat([cipher.update(data), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), sealed])
  }

  private unseal(sealed: Buffer, label: string): Buffer {
    const decipher = createDecipheriv('aes-256-gcm', this.key, sealed.subarray(0, IV_BYTES))
    decipher.setAAD(Buffer.from(label))
    decipher.setAuthTag(sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
    return Buffer.concat([decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)), decipher.final()])
  }

  private sealJson(value: unknown, label: string): Buffer {
    return this.seal(deflateRawSync(Buffer.from(JSON.stringify(value)), { level: 3 }), label)
  }

  // null : absente, ou illisible (elle sera relue chez le service).
  private openJson(value: SQLOutputValue | undefined, label: string): unknown {
    const sealed = bytesOf(value)
    if (!sealed) return null
    try {
      return JSON.parse(inflateRawSync(this.unseal(sealed, label)).toString('utf8')) as unknown
    } catch {
      return null
    }
  }

  // ----- Fils -----

  // Un fil gardé ; null s'il ne l'est pas.
  thread(id: string): StoredThread | null {
    const row = this.sql('SELECT history_id, is_checked, summary FROM threads WHERE id = ?').get(id)
    const summary = this.openJson(row?.['summary'], `thread:${id}`) as ThreadSummary | null
    if (!row || !summary) return null
    return {
      id,
      historyId: String(row['history_id']),
      isChecked: row['is_checked'] === 1,
      ...summary
    }
  }

  threadOfMessage(messageId: string): string | null {
    const row = this.sql('SELECT thread_id FROM messages WHERE id = ?').get(messageId)
    return row ? String(row['thread_id']) : null
  }

  // Les fils les plus récents d'une boîte, au plus max, dont la date atteint from.
  newest(box: string, max: number, from = 0): string[] {
    return this.sql(
      'SELECT thread_id FROM boxes WHERE box = ? AND date >= ? ORDER BY date DESC LIMIT ?'
    )
      .all(box, from, max)
      .map((row) => String(row['thread_id']))
  }

  // Les fils d'une boîte plus récents qu'une date, du plus récent au plus ancien.
  inBoxSince(box: string, date: number): { id: string; historyId: string }[] {
    const from = Math.max(-1, date)
    return this.sql(
      `SELECT threads.id, threads.history_id FROM boxes
       JOIN threads ON threads.id = boxes.thread_id
       WHERE box = ? AND date > ? AND sure_date > ? ORDER BY sure_date DESC`
    )
      .all(box, from, from)
      .map((row) => ({ id: String(row['id']), historyId: String(row['history_id']) }))
  }

  // Vrai si la première page de cette boîte a déjà été lue.
  isListed(box: string): boolean {
    return this.sql('SELECT 1 FROM box_reads WHERE box = ?').get(box) !== undefined
  }

  // Depuis quelle date le cache connaît tous les fils de la boîte (WHOLE_BOX :
  // depuis toujours) ; null : on ne sait pas.
  coveredFrom(box: string): number | null {
    const value = this.sql('SELECT covered_from FROM box_reads WHERE box = ?').get(box)?.[
      'covered_from'
    ]
    return typeof value === 'number' ? value : null
  }

  // Point de l'historique jusqu'auquel les fils vérifiés sont à jour.
  historyId(): string | null {
    const value = this.sql("SELECT value FROM meta WHERE key = 'history'").get()?.['value']
    const point = this.openJson(value, 'history')
    return typeof point === 'string' ? point : null
  }

  // Fils à vérifier, du plus récemment ouvert au plus ancien.
  unchecked(): string[] {
    return this.sql('SELECT id FROM threads WHERE is_checked = 0 ORDER BY used_at DESC')
      .all()
      .map((row) => String(row['id']))
  }

  private uncover(): void {
    this.sql('UPDATE box_reads SET covered_from = NULL').run()
  }

  // Écrit des changements et le point de l'historique, tous ensemble ou pas du tout.
  commit(batch: StoreBatch): void {
    const canAdd = this.options.canAdd()
    this.transaction(() => {
      if (batch.uncheck) {
        this.sql('UPDATE threads SET is_checked = 0').run()
        this.uncover()
      }
      for (const id of batch.gone) this.remove(id)
      for (const id of batch.aside) {
        this.sql('UPDATE threads SET is_checked = 0 WHERE id = ?').run(id)
        this.sql('DELETE FROM boxes WHERE thread_id = ?').run(id)
      }
      for (const { id, historyId } of batch.checked) {
        this.sql('UPDATE threads SET is_checked = 1 WHERE id = ? AND history_id = ?').run(
          id,
          historyId
        )
      }
      for (const [box, coveredFrom] of batch.reads) {
        this.sql(
          `INSERT INTO box_reads (box, covered_from) VALUES (?, ?)
           ON CONFLICT (box) DO UPDATE SET covered_from = excluded.covered_from`
        ).run(box, coveredFrom)
      }
      let isRefused = false
      for (const { thread, places } of batch.threads) {
        const isKnown = this.sql('SELECT 1 FROM threads WHERE id = ?').get(thread.id) !== undefined
        if (isKnown || canAdd) this.write(thread, places)
        else isRefused = true
      }
      // Un fil n'a pas pu s'ajouter : le cache ne connaît plus ses boîtes en entier.
      if (isRefused) this.uncover()
      if (batch.historyId !== null) {
        this.sql(
          `INSERT INTO meta (key, value) VALUES ('history', ?)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value`
        ).run(this.sealJson(batch.historyId, 'history'))
      }
    })
  }

  private write(thread: StoredThread, places: readonly BoxPlace[]): void {
    const { id, historyId, isChecked, pieces, members, messages } = thread
    const summary: ThreadSummary = { pieces, members, messages }
    this.sql(
      `INSERT INTO threads (id, history_id, is_checked, used_at, summary) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET history_id = excluded.history_id,
         is_checked = excluded.is_checked, summary = excluded.summary`
    ).run(id, historyId, isChecked ? 1 : 0, this.now(), this.sealJson(summary, `thread:${id}`))
    this.sql('DELETE FROM boxes WHERE thread_id = ?').run(id)
    for (const { box, date, sureDate } of places) {
      this.sql('INSERT INTO boxes (thread_id, box, date, sure_date) VALUES (?, ?, ?, ?)').run(
        id,
        box,
        date,
        sureDate
      )
    }
    // Un message supprimé emporte son contenu ; un nouveau attend le sien.
    const current = new Set(members.flatMap(([, ids]) => ids))
    for (const row of this.sql('SELECT id FROM messages WHERE thread_id = ?').all(id)) {
      const messageId = String(row['id'])
      if (!current.delete(messageId)) this.removeMessage(messageId)
    }
    for (const messageId of current) {
      this.sql(
        `INSERT INTO messages (id, thread_id) VALUES (?, ?)
         ON CONFLICT (id) DO UPDATE SET thread_id = excluded.thread_id`
      ).run(messageId, id)
    }
  }

  private removeMessage(id: string): void {
    this.sql('DELETE FROM images WHERE message_id = ?').run(id)
    this.sql('DELETE FROM messages WHERE id = ?').run(id)
  }

  private remove(id: string): void {
    this.sql(
      'DELETE FROM images WHERE message_id IN (SELECT id FROM messages WHERE thread_id = ?)'
    ).run(id)
    this.sql('DELETE FROM messages WHERE thread_id = ?').run(id)
    this.sql('DELETE FROM boxes WHERE thread_id = ?').run(id)
    this.sql('DELETE FROM threads WHERE id = ?').run(id)
  }

  // ----- Contenu -----

  // Contenu gardé des messages d'un fil, par identifiant de message.
  contents(threadId: string): Map<string, unknown> {
    const rows = this.sql(
      'SELECT id, content FROM messages WHERE thread_id = ? AND content IS NOT NULL'
    ).all(threadId)
    return new Map(
      rows.flatMap((row) => {
        const id = String(row['id'])
        const content = this.openJson(row['content'], `message:${id}`)
        return content === null ? [] : [[id, content] as const]
      })
    )
  }

  // Vrai si le contenu de tous les messages du fil est gardé.
  hasContents(threadId: string): boolean {
    const row = this.sql(
      'SELECT count(*) AS total, count(content) AS kept FROM messages WHERE thread_id = ?'
    ).get(threadId)
    return Number(row?.['total'] ?? 0) > 0 && row?.['total'] === row?.['kept']
  }

  // Garde le contenu de messages dont le fil est connu.
  keepContents(contents: ReadonlyMap<string, unknown>): void {
    if (contents.size === 0 || !this.options.canAdd()) return
    this.transaction(() => {
      for (const [id, content] of contents) {
        this.sql('UPDATE messages SET content = ? WHERE id = ?').run(
          this.sealJson(content, `message:${id}`),
          id
        )
      }
    })
  }

  image(messageId: string, partId: string): Buffer | null {
    const row = this.sql('SELECT data FROM images WHERE message_id = ? AND part_id = ?').get(
      messageId,
      partId
    )
    const sealed = bytesOf(row?.['data'])
    try {
      return sealed && this.unseal(sealed, `image:${messageId}:${partId}`)
    } catch {
      return null
    }
  }

  // Garde une image intégrée d'un message dont le contenu est gardé.
  keepImage(messageId: string, partId: string, data: Buffer): void {
    if (!this.options.canAdd()) return
    this.sql(
      `INSERT OR REPLACE INTO images (message_id, part_id, data)
       SELECT id, ?, ? FROM messages WHERE id = ? AND content IS NOT NULL`
    ).run(partId, this.seal(data, `image:${messageId}:${partId}`), messageId)
  }

  // Ce que la conversation d'un fil a trouvé ailleurs (fils liés, original).
  links(threadId: string): unknown {
    const row = this.sql('SELECT links FROM threads WHERE id = ?').get(threadId)
    return this.openJson(row?.['links'], `links:${threadId}`)
  }

  keepLinks(threadId: string, links: unknown): void {
    this.sql('UPDATE threads SET links = ? WHERE id = ?').run(
      this.sealJson(links, `links:${threadId}`),
      threadId
    )
  }

  // Le fil vient d'être ouvert : il s'effacera après les autres.
  touch(threadId: string): void {
    this.sql('UPDATE threads SET used_at = ? WHERE id = ?').run(this.now(), threadId)
  }

  // ----- Place occupée -----

  private pragma(name: string): number {
    return Number(this.db.prepare(`PRAGMA ${name}`).get()?.[name] ?? 0)
  }

  // Octets occupés, sans la place déjà libérée.
  bytes(): number {
    return (this.pragma('page_count') - this.pragma('freelist_count')) * this.pragma('page_size')
  }

  count(): number {
    return Number(this.sql('SELECT count(*) AS total FROM threads').get()?.['total'] ?? 0)
  }

  // Au-delà d'une limite, efface les fils ouverts il y a le plus longtemps, au
  // plus max : renvoie leurs identifiants (aucun : rien à effacer).
  evict(max: number): string[] {
    const tooMany = this.count() - this.options.maxThreads
    const isTooBig = this.bytes() > this.options.maxBytes
    if (tooMany <= 0 && !isTooBig) return []
    const count = isTooBig ? max : Math.min(max, tooMany)
    const ids = this.sql('SELECT id FROM threads ORDER BY used_at LIMIT ?')
      .all(count)
      .map((row) => String(row['id']))
    const removed: string[] = []
    this.transaction(() => {
      for (const id of ids) {
        if (isTooBig && removed.length >= tooMany && this.bytes() <= this.options.maxBytes) break
        // Ses boîtes ne sont plus connues en entier que depuis une date plus récente.
        this.sql(
          `UPDATE box_reads SET covered_from = boxes.date + 1 FROM boxes
           WHERE boxes.thread_id = ? AND boxes.box = box_reads.box AND covered_from <= boxes.date`
        ).run(id)
        this.remove(id)
        removed.push(id)
      }
    })
    this.db.exec(`PRAGMA incremental_vacuum(${String(VACUUM_PAGES)})`)
    return removed
  }
}
