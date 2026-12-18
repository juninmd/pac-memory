import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '../src/knowledge/database.js'
import { upsertKnowledge } from '../src/knowledge/repository.js'

const llm = vi.hoisted(() => ({ embedText: vi.fn(async () => [1, 0, 0]) }))
vi.mock('../src/llm/client.js', () => ({ embedText: llm.embedText }))

import { saveEmbedding, semanticSearch } from '../src/knowledge/embedder.js'

const entry = (n: number) => ({
  title: `Entry ${n}`, content: `content ${n}`, category: 'c', source: 'test', metadata: {}, importance_score: 0.5,
})

describe('semanticSearch', () => {
  beforeEach(() => { getDb(':memory:') })
  afterEach(() => closeDb())

  it('scores stored embeddings and returns the closest entries with similarity', async () => {
    const [a, b, c] = [1, 2, 3].map((n) => upsertKnowledge(entry(n)))
    saveEmbedding(a, [1, 0, 0], 't')
    saveEmbedding(b, [0, 1, 0], 't')
    saveEmbedding(c, [0.8, 0.2, 0], 't')

    const results = await semanticSearch('alpha', 2)

    expect(results.map((item) => item.id)).toEqual([a, c])
    expect(results[0].similarity).toBeCloseTo(1)
    expect(results[1].similarity).toBeGreaterThan(0.9)
  })
})
