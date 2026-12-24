import Database from 'better-sqlite3'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { saveEmbedding, getEmbedding } from '../src/knowledge/embedder.js'
import { closeDb, getDb } from '../src/knowledge/database.js'
import { listKnowledge, searchKnowledge, upsertKnowledge } from '../src/knowledge/repository.js'

const entry = (title: string, source: string, content: string) =>
  upsertKnowledge({ title, content, category: 'environment', source, metadata: {}, importance_score: 0.4 })

describe('env entries stored by earlier versions', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'pac-memory-')) })
  afterEach(() => { closeDb(); rmSync(dir, { recursive: true, force: true }) })

  it('are erased when the database opens, from search and from the file itself', () => {
    const path = join(dir, 'k.db')
    getDb(path).pragma('user_version = 0')
    const old = entry('Environment: Other (41 vars)', 'env-agent', 'DATABASE_URL=postgres://app:hunter2@db/shop')
    saveEmbedding(old, [1, 0], 't')
    entry('Environment: Other', 'env-agent', 'LANG=C')
    entry('Environment: notes (3 vars)', 'manual', 'mine')
    closeDb()

    getDb(path)

    expect(listKnowledge().map((k) => k.title).sort()).toEqual(['Environment: Other', 'Environment: notes (3 vars)'])
    expect(searchKnowledge('hunter2')).toEqual([])
    expect(searchKnowledge('mine')).toHaveLength(1)
    expect(getEmbedding(old)).toBeNull()
    closeDb()
    for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file)).includes('hunter2')).toBe(false)
  })

  it('stay out of the way while another process is writing, and are erased at the next start', () => {
    const path = join(dir, 'k.db')
    getDb(path).pragma('user_version = 0')
    entry('Environment: Other (41 vars)', 'env-agent', 'DATABASE_URL=postgres://app:hunter2@db/shop')
    closeDb()

    const other = new Database(path)
    other.exec('BEGIN IMMEDIATE')
    expect(() => getDb(path)).not.toThrow()
    expect(listKnowledge()).toHaveLength(1)
    closeDb()
    other.exec('ROLLBACK')
    other.close()

    getDb(path)
    expect(listKnowledge()).toEqual([])
    expect(getDb().pragma('user_version', { simple: true })).toBe(1)
  })
})
