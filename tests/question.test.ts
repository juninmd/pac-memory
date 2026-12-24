import Fastify from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '../src/knowledge/database.js'
import { bulkUpsert } from '../src/knowledge/repository.js'
import { questionTerms, searchForQuestion } from '../src/knowledge/question.js'
import { knowledgeRoutes } from '../src/web/routes/knowledge.routes.js'

vi.mock('../src/llm/client.js', () => ({
  generateTextWithRetry: () => Promise.reject(new Error('Ollama timed out')),
  embedText: () => Promise.reject(new Error('no embeddings')),
}))

const entry = (title: string, content: string) => ({
  title, content, category: 'programming', source: 'test', metadata: {}, importance_score: 0.5,
})

describe('questions against the knowledge base', () => {
  beforeEach(() => {
    getDb(':memory:')
    bulkUpsert([
      entry('Rust 1.95 melhora o tempo de compilação', 'A versão estabiliza closures assíncronas.'),
      entry('Node 26 vira LTS', 'O runtime melhora o test runner.'),
      entry('Sidecar nativo ficou estável', 'Containers sidecar no Kubernetes têm ciclo de vida próprio.'),
      entry('Kubernetes 2 em beta', 'Remove APIs antigas.'),
    ])
  })
  afterEach(() => closeDb())

  const titles = (question: string, limit = 5) => searchForQuestion(question, limit).map((item) => item.title)

  it('drops the interrogative filler, with or without accents and punctuation', () => {
    expect(questionTerms('O que há de novo no Rust?')).toEqual(['novo', 'Rust?'])
    expect(questionTerms('What is the C++ roadmap')).toEqual(['C++', 'roadmap'])
    expect(questionTerms('Quais são?  — ')).toEqual([])
  })

  it('finds the entry when the question has words that the entry does not', () => {
    expect(titles('Quais são as novidades do Rust?')).toEqual(['Rust 1.95 melhora o tempo de compilação'])
    expect(titles('O que mudou no Node 26?')).toEqual(['Node 26 vira LTS'])
  })

  it('prefers entries with every topic word and honours the limit', () => {
    expect(titles('Como funciona o sidecar no Kubernetes?')[0]).toBe('Sidecar nativo ficou estável')
    expect(titles('Como é o sidecar no Kubernetes?')).toEqual(['Sidecar nativo ficou estável'])
    expect(titles('Novidades sobre sidecar, Rust e Node?', 2)).toHaveLength(2)
  })

  it('still finds nothing when only the filler matches', () => {
    expect(titles('Qual a receita de bolo no forno?')).toEqual([])
    expect(titles('O que é?')).toEqual([])
  })

  it('POST /qa answers from the matching entry', async () => {
    const app = Fastify()
    await app.register(knowledgeRoutes)
    const res = await app.inject({ method: 'POST', url: '/qa', payload: { question: 'Quais são as novidades do Rust?' } })
    await app.close()
    expect(res.json().sources.map((s: { title: string }) => s.title)).toEqual(['Rust 1.95 melhora o tempo de compilação'])
  })
})
