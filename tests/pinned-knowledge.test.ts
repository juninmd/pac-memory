import Fastify from 'fastify'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../src/knowledge/database.js'
import {
  countKnowledge,
  getKnowledgeById,
  listKnowledge,
  searchKnowledge,
  searchKnowledgePaginated,
  setKnowledgePinned,
  upsertKnowledge,
} from '../src/knowledge/repository.js'
import { knowledgeRoutes } from '../src/web/routes/knowledge.routes.js'
import { cfg } from '../src/shared/config.js'

const auth = { 'x-pac-memory-token': cfg.controlApiToken }

const entry = (title: string, overrides: Record<string, unknown> = {}) => ({
  title,
  content: `${title} content`,
  category: 'notes',
  source: 'test',
  metadata: { origin: 'test' },
  importance_score: 0.6,
  ...overrides,
})

describe('pinned knowledge repository', () => {
  beforeEach(() => {
    const db = getDb(':memory:')
    db.exec('DELETE FROM knowledge')
    db.exec("INSERT INTO knowledge_fts(knowledge_fts) VALUES('rebuild')")
  })
  afterEach(() => closeDb())

  it('defaults to unpinned and toggles without changing the entry content or metadata', () => {
    const id = upsertKnowledge(entry('Deploy runbook'))
    const before = getKnowledgeById(id)!
    expect(before.pinned).toBe(false)

    const pinned = setKnowledgePinned(id, true)
    expect(pinned).toMatchObject({
      id,
      title: 'Deploy runbook',
      content: 'Deploy runbook content',
      metadata: { origin: 'test' },
      pinned: true,
    })

    const unpinned = setKnowledgePinned(id, false)
    expect(unpinned?.pinned).toBe(false)
    expect(getKnowledgeById(id)?.pinned).toBe(false)
    expect(setKnowledgePinned(999, true)).toBeUndefined()
  })

  it('keeps the pin when a collector upserts the same title and source', () => {
    const id = upsertKnowledge(entry('Security checklist'))
    setKnowledgePinned(id, true)
    upsertKnowledge(entry('Security checklist', { content: 'updated content' }))

    expect(getKnowledgeById(id)).toMatchObject({ pinned: true, content: 'updated content' })
  })

  it('lists and counts pinned entries first and filters when requested', () => {
    const older = upsertKnowledge(entry('Older note'))
    const newer = upsertKnowledge(entry('Newer note'))
    const db = getDb()
    db.prepare("UPDATE knowledge SET updated_at = '2026-01-01 00:00:00' WHERE id = ?").run(older)
    db.prepare("UPDATE knowledge SET updated_at = '2026-01-02 00:00:00' WHERE id = ?").run(newer)

    expect(listKnowledge().map((item) => item.title)).toEqual(['Newer note', 'Older note'])
    setKnowledgePinned(older, true)

    expect(listKnowledge().map((item) => item.title)).toEqual(['Older note', 'Newer note'])
    expect(listKnowledge(undefined, 50, 0, true).map((item) => item.title)).toEqual(['Older note'])
    expect(countKnowledge(undefined, true)).toBe(1)
    expect(countKnowledge('notes', true)).toBe(1)
    expect(countKnowledge('other', true)).toBe(0)
  })

  it('ranks pinned matches first in full-text search', () => {
    const pinned = upsertKnowledge(entry('Rollout alpha', { content: 'canary rollout checklist' }))
    upsertKnowledge(entry('Rollout beta', { content: 'staging rollout checklist' }))
    setKnowledgePinned(pinned, true)

    expect(searchKnowledge('rollout').map((item) => item.title)).toEqual(['Rollout alpha', 'Rollout beta'])
    expect(searchKnowledgePaginated('rollout').items.map((item) => item.title)).toEqual(['Rollout alpha', 'Rollout beta'])
  })

  it('adds the pinned column to databases created before the feature', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pac-pin-'))
    const file = join(dir, 'legacy.db')
    try {
      const legacy = new Database(file)
      legacy.exec(`
        CREATE TABLE knowledge (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          summary TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT 'uncategorized',
          source TEXT NOT NULL,
          metadata TEXT NOT NULL DEFAULT '{}',
          importance_score REAL NOT NULL DEFAULT 0.5,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO knowledge (title, content, source) VALUES ('Legacy note', 'old content', 'test');
      `)
      legacy.close()

      closeDb()
      getDb(file)
      const [item] = listKnowledge()
      expect(item).toMatchObject({ title: 'Legacy note', pinned: false })
      expect(setKnowledgePinned(item.id, true)?.pinned).toBe(true)
      closeDb()
    } finally {
      closeDb()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('/knowledge/:id/pin routes', () => {
  beforeEach(() => {
    const db = getDb(':memory:')
    db.exec('DELETE FROM knowledge')
    db.exec("INSERT INTO knowledge_fts(knowledge_fts) VALUES('rebuild')")
  })
  afterEach(() => closeDb())

  async function request(method: 'POST' | 'DELETE' | 'GET', url: string, headers: Record<string, string> = {}) {
    const app = Fastify()
    await app.register(knowledgeRoutes)
    const res = await app.inject({ method, url, headers })
    await app.close()
    return { status: res.statusCode, body: res.json() }
  }

  it('requires the control token to pin and unpin', async () => {
    const id = upsertKnowledge(entry('Protected note'))
    expect((await request('POST', `/knowledge/${id}/pin`)).status).toBe(401)
    expect((await request('DELETE', `/knowledge/${id}/pin`)).status).toBe(401)
    expect((await request('POST', `/knowledge/${id}/pin`, { 'x-pac-memory-token': 'wrong' })).status).toBe(401)
    expect(getKnowledgeById(id)?.pinned).toBe(false)
  })

  it('rejects invalid ids and unknown entries', async () => {
    expect((await request('POST', '/knowledge/abc/pin', auth)).status).toBe(400)
    expect((await request('POST', '/knowledge/0/pin', auth)).status).toBe(400)
    expect((await request('DELETE', '/knowledge/-1/pin', auth)).status).toBe(400)
    expect((await request('POST', '/knowledge/999/pin', auth)).status).toBe(404)
    expect((await request('DELETE', '/knowledge/999/pin', auth)).status).toBe(404)
  })

  it('pins and unpins, exposing the flag in lists and stats', async () => {
    const pinnedId = upsertKnowledge(entry('Pinned note'))
    const otherId = upsertKnowledge(entry('Other note'))

    const pinned = await request('POST', `/knowledge/${pinnedId}/pin`, auth)
    expect(pinned.status).toBe(200)
    expect(pinned.body.item).toMatchObject({ id: pinnedId, pinned: true })

    const all = await request('GET', '/knowledge')
    expect(all.body.items.map((item: { id: number }) => item.id)).toEqual([pinnedId, otherId])
    expect(all.body.items[0].pinned).toBe(true)

    const filtered = await request('GET', '/knowledge?pinned=true')
    expect(filtered.status).toBe(200)
    expect(filtered.body).toMatchObject({ total: 1, pinned: true })
    expect(filtered.body.items.map((item: { id: number }) => item.id)).toEqual([pinnedId])

    const stats = await request('GET', '/knowledge/stats')
    expect(stats.body).toMatchObject({ total: 2, pinned: 1 })

    const unpinned = await request('DELETE', `/knowledge/${pinnedId}/pin`, auth)
    expect(unpinned.status).toBe(200)
    expect(unpinned.body.item.pinned).toBe(false)
    expect((await request('GET', '/knowledge?pinned=true')).body.total).toBe(0)
  })
})
