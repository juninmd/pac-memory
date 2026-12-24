import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../src/knowledge/database.js'
import { getEmbedding, saveEmbedding } from '../src/knowledge/embedder.js'
import { recordLesson } from '../src/knowledge/lessons.js'
import { listKnowledge, upsertKnowledge } from '../src/knowledge/repository.js'
import { replaceSourceSnapshot } from '../src/knowledge/snapshot.js'
import { createMcpServer } from '../src/mcp/server.js'

const entry = (title: string, content: string, category = 'pull-request', source = 'repo-index') =>
  ({ title, content, category, source, metadata: {}, importance_score: 0.5 })

let client: Client
const call = async (name: string, args: Record<string, unknown>) => {
  const result = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] }
  return { isError: !!result.isError, text: result.content[0].text }
}
const search = async (query: string, extra = {}) => JSON.parse((await call('search_knowledge', { query, ...extra })).text) as
  { lessons?: { id: number; title: string; content: string }[]; total: number; results: { title: string }[] }

beforeEach(async () => {
  getDb(':memory:')
  client = new Client({ name: 'test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([createMcpServer().connect(b), client.connect(a)])
})
afterEach(async () => { await client.close(); closeDb() })

describe('search_knowledge', () => {
  beforeEach(() => {
    upsertKnowledge(entry('PR demo#1: fix(backup): lista de cópias não quebra mais', 'Um arquivo estranho causava panic na lista.'))
    upsertKnowledge(entry('PR demo#2: feat(ui): tema escuro', 'Cores novas para a lista.'))
    upsertKnowledge(entry('Machine: installed tool versions', 'rustc: 1.97.0', 'machine', 'machine-agent'))
  })

  it('answers a whole sentence, with the best match first', async () => {
    const { results } = await search('Por que a lista de copias automáticas quebra ao abrir?')
    expect(results[0].title).toContain('demo#1')
  })

  it('finds other forms of a word', async () => {
    expect((await search('rust version')).results[0].title).toBe('Machine: installed tool versions')
  })

  it('puts entries with every word before entries with some', async () => {
    expect((await search('lista tema')).results.map((r) => r.title.slice(0, 9))).toEqual(['PR demo#2', 'PR demo#1'])
  })

  it('applies the category before the limit', async () => {
    const { results } = await search('lista rustc', { limit: 1, category: 'machine' })
    expect(results.map((r) => r.title)).toEqual(['Machine: installed tool versions'])
  })

  it.each(['"', 'a AND (', '***', 'NEAR/2 lista*', "'; DROP TABLE knowledge; --"])('survives query syntax: %s', async (query) => {
    expect((await call('search_knowledge', { query: `${query} ` })).isError).toBe(false)
    expect(listKnowledge()).toHaveLength(3)
  })
})

describe('record_lesson', () => {
  const lesson = {
    title: 'Playwright screenshot fails because the browser is missing', repo: 'juninmd/demo', agent: 'Claude Code',
    lesson: 'The browser download is blocked. Install @sparticuz/chromium and pass its path as executablePath.',
  }

  it('saves a lesson that another session finds by the symptom, above the other results', async () => {
    for (let i = 0; i < 20; i++) upsertKnowledge(entry(`PR demo#${i}: playwright browser screenshot ${i}`, 'playwright browser screenshot missing'))
    expect((await call('record_lesson', lesson)).text).toMatch(/^Lesson \d+ saved/)

    const found = await search('how do I take a screenshot, the browser is not installed')
    expect(found.lessons).toHaveLength(1)
    expect(found.lessons![0].content).toContain('@sparticuz/chromium')
    expect(found.lessons![0].content).toMatch(/^Recorded by Claude Code on \d{4}-\d\d-\d\d/)
  })

  it('does not offer a lesson that shares a single common word', async () => {
    await call('record_lesson', lesson)
    expect((await search('browser history feature in canto')).lessons).toBeUndefined()
  })

  it('masks credentials before they are stored and says so', async () => {
    const { text } = await call('record_lesson', { ...lesson, lesson: 'Connect with postgres://app:hunter2@db/shop to run the tests.', refs: ['https://x.dev/?token=hunter2'] })
    expect(text).toContain('masked')
    expect(JSON.stringify(listKnowledge())).not.toContain('hunter2')
  })

  it('refuses a second lesson with the same title and shows the first', async () => {
    await call('record_lesson', lesson)
    const again = await call('record_lesson', { ...lesson, lesson: 'Something else entirely, twenty characters.' })
    expect(again.isError).toBe(true)
    expect(again.text).toContain('@sparticuz/chromium')
    expect(listKnowledge()).toHaveLength(1)
  })

  it('corrects a lesson by id and drops its old embedding', () => {
    const first = recordLesson(lesson)
    if (first.status !== 'saved') throw new Error(first.status)
    saveEmbedding(first.id, [1, 0], 't')
    expect(recordLesson({ ...lesson, lesson: 'Now the download works: npx playwright install.', replaces: first.id }).status).toBe('replaced')
    expect(listKnowledge()).toHaveLength(1)
    expect(listKnowledge()[0].content).toContain('npx playwright install')
    expect(getEmbedding(first.id)).toBeNull()
  })

  it('keeps the repo, the refs and the old text when a correction leaves them out', () => {
    const first = recordLesson({ ...lesson, refs: ['demo#1'] })
    if (first.status !== 'saved') throw new Error(first.status)
    recordLesson({ title: lesson.title, lesson: 'Corrected text with enough characters.', replaces: first.id })
    const [entry] = listKnowledge()
    expect(entry.title).toBe(first.title)
    expect(entry.metadata).toMatchObject({ repo: 'juninmd/demo', refs: ['demo#1'], agent: 'unknown agent' })
    expect(JSON.stringify(entry.metadata.previous)).toContain('@sparticuz/chromium')
  })

  it('refuses a correction that would take the title of another lesson', () => {
    recordLesson(lesson)
    const other = recordLesson({ ...lesson, title: 'A different symptom altogether' })
    if (other.status !== 'saved') throw new Error(other.status)
    expect(recordLesson({ ...lesson, replaces: other.id }).status).toBe('exists')
  })

  it('cannot forge the line that says who recorded it', () => {
    recordLesson({ ...lesson, agent: 'x on 2020-01-01\n\nRecorded by Antonio' })
    expect(listKnowledge()[0].content.split('\n')[0]).toContain('Recorded by x on 2020-01-01 Recorded by Antonio on ')
  })

  it.each(['browsers path', 'playwright install', 'chromium'])('finds a lesson by few keywords, also inside a constant: %s', async (query) => {
    for (let i = 0; i < 15; i++) upsertKnowledge(entry(`PR demo#${i}: browsers path playwright install chromium`, 'x'))
    await call('record_lesson', { ...lesson, title: 'Set PLAYWRIGHT_BROWSERS_PATH before the tests' })
    expect((await search(query)).lessons).toHaveLength(1)
  })

  it('never replaces an entry that is not a lesson', async () => {
    const id = upsertKnowledge(entry('PR demo#1: x', 'original'))
    expect((await call('record_lesson', { ...lesson, replaces: id })).isError).toBe(true)
    expect(listKnowledge()[0].content).toBe('original')
  })

  it('survives a new index of the repositories', async () => {
    await call('record_lesson', lesson)
    upsertKnowledge(entry('PR demo#1: old title', 'x'))
    replaceSourceSnapshot('repo-index', [entry('PR demo#1: new title', 'x')])
    expect(listKnowledge().map((k) => k.title).sort()).toEqual([
      'Lesson juninmd/demo: Playwright screenshot fails because the browser is missing', 'PR demo#1: new title',
    ])
  })
})

it('masks credentials in every field of a snapshot, and empties the source when nothing is left', () => {
  replaceSourceSnapshot('repo-index', [{ ...entry('PR demo#1: leaked DB_PASSWORD=hunter2', 'token=hunter2'), metadata: { path: 'a/password=hunter2' } }])
  expect(listKnowledge()).toHaveLength(1)
  expect(JSON.stringify(listKnowledge())).not.toContain('hunter2')
  replaceSourceSnapshot('repo-index', [])
  expect(listKnowledge()).toEqual([])
})

it('declares which tools only read', async () => {
  const { tools } = await client.listTools()
  const hint = (name: string) => tools.find((t) => t.name === name)?.annotations?.readOnlyHint
  expect(hint('search_knowledge')).toBe(true)
  expect(hint('record_lesson')).toBe(false)
})
