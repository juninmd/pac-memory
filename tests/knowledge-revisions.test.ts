import Fastify from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../src/knowledge/database.js'
import {
  countKnowledgeRevisions,
  deleteKnowledge,
  getKnowledgeById,
  listKnowledgeRevisions,
  restoreKnowledgeRevision,
  setKnowledgePinned,
  updateKnowledge,
  upsertKnowledge,
} from '../src/knowledge/repository.js'
import { knowledgeRoutes } from '../src/web/routes/knowledge.routes.js'
import { cfg } from '../src/shared/config.js'

const auth = { 'x-pac-memory-token': cfg.controlApiToken }

const entry = (title: string, overrides: Record<string, unknown> = {}) => ({
  title,
  content: `${title} original content`,
  summary: 'original summary',
  category: 'notes',
  source: 'test',
  metadata: { origin: 'test' },
  importance_score: 0.5,
  ...overrides,
})

function cleanDb() {
  const db = getDb(':memory:')
  db.exec('DELETE FROM knowledge_revisions')
  db.exec('DELETE FROM knowledge')
  db.exec("INSERT INTO knowledge_fts(knowledge_fts) VALUES('rebuild')")
}

describe('knowledge revisions repository', () => {
  beforeEach(cleanDb)
  afterEach(() => closeDb())

  it('snapshots the previous state on each edit and restores it, recording the state it replaced', () => {
    const id = upsertKnowledge(entry('Deploy runbook'))
    updateKnowledge(id, {
      title: 'Deploy runbook v2',
      content: 'new content',
      summary: 'new summary',
      category: 'runbooks',
      importance_score: 0.9,
      metadata: { origin: 'edit', version: 2 },
    })

    const first = listKnowledgeRevisions(id)
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({
      knowledge_id: id,
      title: 'Deploy runbook',
      content: 'Deploy runbook original content',
      summary: 'original summary',
      category: 'notes',
      metadata: { origin: 'test' },
      importance_score: 0.5,
    })

    updateKnowledge(id, { title: 'Deploy runbook v3' })
    expect(listKnowledgeRevisions(id).map((revision) => revision.title)).toEqual([
      'Deploy runbook v2',
      'Deploy runbook',
    ])

    const restored = restoreKnowledgeRevision(id, first[0].id)
    expect(restored).toMatchObject({
      title: 'Deploy runbook',
      content: 'Deploy runbook original content',
      summary: 'original summary',
      category: 'notes',
      metadata: { origin: 'test' },
      importance_score: 0.5,
    })
    expect(getKnowledgeById(id)).toEqual(restored)
    expect(listKnowledgeRevisions(id).map((revision) => revision.title)).toEqual([
      'Deploy runbook v3',
      'Deploy runbook v2',
      'Deploy runbook',
    ])
  })

  it('keeps source and pin when restoring, and refuses a revision of another entry', () => {
    const id = upsertKnowledge(entry('Protected note'))
    const otherId = upsertKnowledge(entry('Other note'))
    setKnowledgePinned(id, true)
    updateKnowledge(id, { content: 'edited content' })
    updateKnowledge(otherId, { content: 'other edited' })

    const revision = listKnowledgeRevisions(id)[0]
    const otherRevision = listKnowledgeRevisions(otherId)[0]
    expect(restoreKnowledgeRevision(id, otherRevision.id)).toBeUndefined()
    expect(getKnowledgeById(otherId)?.content).toBe('other edited')

    const restored = restoreKnowledgeRevision(id, revision.id)
    expect(restored).toMatchObject({ content: 'Protected note original content', source: 'test', pinned: true })
    expect(restoreKnowledgeRevision(9999, revision.id)).toBeUndefined()
  })

  it('keeps only the latest 50 revisions per entry', () => {
    const id = upsertKnowledge(entry('Often edited'))
    for (let i = 1; i <= 55; i++) updateKnowledge(id, { content: `version ${i}` })

    const revisions = listKnowledgeRevisions(id, 100)
    expect(revisions).toHaveLength(50)
    expect(countKnowledgeRevisions(id)).toBe(50)
    expect(revisions[0].content).toBe('version 54')
    expect(revisions.at(-1)?.content).toBe('version 5')
  })

  it('removes revisions when the entry is deleted', () => {
    const id = upsertKnowledge(entry('Temporary note'))
    updateKnowledge(id, { content: 'changed' })
    expect(countKnowledgeRevisions(id)).toBe(1)

    expect(deleteKnowledge(id)).toBe(true)
    expect(listKnowledgeRevisions(id)).toEqual([])
    expect(countKnowledgeRevisions(id)).toBe(0)
  })
})

describe('/knowledge/:id revisions routes', () => {
  beforeEach(cleanDb)
  afterEach(() => closeDb())

  async function request(
    method: 'GET' | 'PATCH' | 'POST',
    url: string,
    options: { headers?: Record<string, string>; payload?: unknown } = {}
  ) {
    const app = Fastify()
    await app.register(knowledgeRoutes)
    const res = await app.inject({
      method,
      url,
      headers: options.payload === undefined ? options.headers : { 'content-type': 'application/json', ...options.headers },
      payload: options.payload === undefined ? undefined : JSON.stringify(options.payload),
    })
    await app.close()
    return { status: res.statusCode, body: res.json() }
  }

  it('lists revisions after an edit and clamps the limit', async () => {
    const id = upsertKnowledge(entry('API note'))
    const patch = await request('PATCH', `/knowledge/${id}`, { headers: auth, payload: { title: 'API note v2' } })
    expect(patch.status).toBe(200)

    const history = await request('GET', `/knowledge/${id}/revisions`)
    expect(history.status).toBe(200)
    expect(history.body.total).toBe(1)
    expect(history.body.items[0]).toMatchObject({ knowledge_id: id, title: 'API note' })

    const clamped = await request('GET', `/knowledge/${id}/revisions?limit=0`)
    expect(clamped.body.limit).toBe(1)
    expect(clamped.body.items).toHaveLength(1)
  })

  it('rejects invalid and unknown entries', async () => {
    expect((await request('GET', '/knowledge/abc/revisions')).status).toBe(400)
    expect((await request('GET', '/knowledge/0/revisions')).status).toBe(400)
    expect((await request('GET', '/knowledge/999/revisions')).status).toBe(404)
  })

  it('requires the control token to restore a revision', async () => {
    const id = upsertKnowledge(entry('Guarded note'))
    updateKnowledge(id, { content: 'changed' })
    const revisionId = listKnowledgeRevisions(id)[0].id

    expect((await request('POST', `/knowledge/${id}/revisions/${revisionId}/restore`)).status).toBe(401)
    expect((await request('POST', `/knowledge/${id}/revisions/${revisionId}/restore`, { headers: { 'x-pac-memory-token': 'wrong' } })).status).toBe(401)
    expect(getKnowledgeById(id)?.content).toBe('changed')
  })

  it('validates ids and restores the requested revision', async () => {
    const id = upsertKnowledge(entry('Restorable note'))
    const otherId = upsertKnowledge(entry('Other entry'))
    updateKnowledge(id, { title: 'Restorable note v2', content: 'v2 content' })
    updateKnowledge(otherId, { content: 'other changed' })
    const revisionId = listKnowledgeRevisions(id)[0].id
    const otherRevisionId = listKnowledgeRevisions(otherId)[0].id

    expect((await request('POST', `/knowledge/abc/revisions/${revisionId}/restore`, { headers: auth })).status).toBe(400)
    expect((await request('POST', `/knowledge/${id}/revisions/abc/restore`, { headers: auth })).status).toBe(400)
    expect((await request('POST', `/knowledge/999/revisions/${revisionId}/restore`, { headers: auth })).status).toBe(404)
    expect((await request('POST', `/knowledge/${id}/revisions/999/restore`, { headers: auth })).status).toBe(404)
    expect((await request('POST', `/knowledge/${id}/revisions/${otherRevisionId}/restore`, { headers: auth })).status).toBe(404)

    const restored = await request('POST', `/knowledge/${id}/revisions/${revisionId}/restore`, { headers: auth })
    expect(restored.status).toBe(200)
    expect(restored.body.restored_revision_id).toBe(revisionId)
    expect(restored.body.item).toMatchObject({ title: 'Restorable note', content: 'Restorable note original content' })
    expect(listKnowledgeRevisions(id).map((revision) => revision.title)).toEqual(['Restorable note v2', 'Restorable note'])
  })
})
