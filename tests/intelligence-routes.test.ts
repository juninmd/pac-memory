import Fastify from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../src/knowledge/database.js'
import { intelligenceRoutes } from '../src/web/routes/intelligence.routes.js'
import { cfg } from '../src/shared/config.js'

const auth = { 'x-pac-memory-token': cfg.controlApiToken }

describe('intelligence route query bounds', () => {
  beforeEach(() => { getDb(':memory:') })
  afterEach(() => closeDb())

  async function inject(method: 'GET' | 'POST', url: string, headers: Record<string, string> = {}) {
    const app = Fastify()
    await app.register(intelligenceRoutes)
    const res = await app.inject({ method, url, headers })
    await app.close()
    return { status: res.statusCode, body: res.json() }
  }

  it.each([
    ['abc', 30],
    ['9999', 365],
    ['-5', 1],
  ])('metrics-history days=%s falls back/clamps to %i', async (days, expected) => {
    const res = await inject('GET', `/intelligence/metrics-history?days=${days}`)
    expect(res.status).toBe(200)
    expect(res.body.days).toBe(expected)
  })

  it('embed with junk batchSize answers 200 instead of binding NaN', async () => {
    const res = await inject('POST', '/intelligence/embed?batchSize=abc', auth)
    expect(res.status).toBe(200)
    expect(res.body.embedded).toBe(0)
  })
})

describe('POST triggers require the control token', () => {
  beforeEach(() => { getDb(':memory:') })
  afterEach(() => closeDb())

  async function post(url: string, headers: Record<string, string> = {}) {
    const app = Fastify()
    await app.register(intelligenceRoutes)
    const res = await app.inject({ method: 'POST', url, headers })
    await app.close()
    return res.statusCode
  }

  it.each(['/intelligence/embed', '/intelligence/daily-digest/generate'])('%s rejects requests without token', async (url) => {
    expect(await post(url)).toBe(401)
    expect(await post(url, { 'x-pac-memory-token': 'wrong' })).toBe(401)
  })
})
