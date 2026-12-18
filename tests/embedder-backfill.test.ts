import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '../src/knowledge/database.js'
import { upsertKnowledge } from '../src/knowledge/repository.js'

const llm = vi.hoisted(() => ({ embedText: vi.fn() }))
vi.mock('../src/llm/client.js', () => ({ embedText: llm.embedText }))

import { embedRecentKnowledge, generateEmbeddingsForIds, getEmbedding } from '../src/knowledge/embedder.js'

const entry = (n: number) => ({
  title: `Entry ${n}`, content: `content ${n}`, category: 'c', source: 'test', metadata: {}, importance_score: 0.5,
})

describe('embedding backfill', () => {
  beforeEach(() => {
    getDb(':memory:')
    llm.embedText.mockReset()
  })
  afterEach(() => closeDb())

  it('does not duplicate LLM calls when two backfills overlap', async () => {
    const id = upsertKnowledge(entry(1))
    llm.embedText.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      return [1, 0]
    })

    const [first, second] = await Promise.all([
      generateEmbeddingsForIds([id]),
      generateEmbeddingsForIds([id]),
    ])

    expect(llm.embedText).toHaveBeenCalledTimes(1)
    expect(first + second).toBe(1)
    expect(getEmbedding(id)).toEqual([1, 0])
  })

  it('reports only saved embeddings and allows retry after a failure', async () => {
    const id = upsertKnowledge(entry(2))
    llm.embedText.mockRejectedValueOnce(new Error('LLM down'))

    expect(await embedRecentKnowledge(10)).toBe(0)
    expect(getEmbedding(id)).toBeNull()

    llm.embedText.mockResolvedValueOnce([0, 1])
    expect(await embedRecentKnowledge(10)).toBe(1)
    expect(getEmbedding(id)).toEqual([0, 1])
  })
})
