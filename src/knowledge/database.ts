import Database from 'better-sqlite3'
import { mkdirSync } from 'fs'
import { dirname } from 'path'
import { DDL } from './schema.js'
import { childLogger } from '../shared/logger.js'
import { cfg } from '../shared/config.js'

const log = childLogger('database')

let instance: Database.Database | null = null

export function getDb(path: string = cfg.dbPath): Database.Database {
  if (instance) return instance

  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true })
  }

  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('synchronous = NORMAL')

  db.exec(DDL)
  ensurePinnedColumn(db)
  purgeUnsafeEnvEntries(db)

  log.info({ path }, 'SQLite connected')
  instance = db
  return db
}

/**
 * Env entries of versions that stored every value may hold passwords. They are recognised by the variable count in
 * the title. VACUUM and the FTS rebuild are needed because SQLite keeps deleted text in the file. user_version marks
 * the database only when all of it worked, so a busy or full disk means another try at the next start, not a crash.
 */
function purgeUnsafeEnvEntries(db: Database.Database): void {
  if (db.pragma('user_version', { simple: true }) as number >= 1) return
  db.pragma('busy_timeout = 250')
  try {
    const { changes } = db.prepare(
      "DELETE FROM knowledge WHERE source='env-agent' AND title GLOB 'Environment: * ([0-9]* vars)'"
    ).run()
    if (changes) log.warn({ changes }, 'Removed env entries that could hold credentials; rotate any that were stored')
    db.exec("INSERT INTO knowledge_fts(knowledge_fts) VALUES('rebuild')")
    db.exec('VACUUM')
    const [{ busy }] = db.pragma('wal_checkpoint(TRUNCATE)') as { busy: number }[]
    if (busy) throw new Error('another connection is reading the database')
    db.pragma('user_version = 1')
  } catch (err) {
    log.warn({ err }, 'Could not finish erasing old env entries, will retry at the next start')
  } finally {
    db.pragma('busy_timeout = 5000')
  }
}

/** Adds the pinned flag to databases created before the feature without touching their rows. */
function ensurePinnedColumn(db: Database.Database): void {
  const columns = db.pragma('table_info(knowledge)') as { name: string }[]
  if (!columns.some((column) => column.name === 'pinned')) {
    db.exec('ALTER TABLE knowledge ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0')
    log.info('Added pinned column to knowledge')
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_knowledge_pinned ON knowledge(pinned, updated_at DESC)')
}

export function closeDb() {
  instance?.close()
  instance = null
  log.info('SQLite closed')
}
