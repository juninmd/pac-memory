import Fastify from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '../src/knowledge/database.js'
import { listConfiguredSources } from '../src/knowledge/repository.js'
import { sourcesRoutes } from '../src/web/routes/sources.routes.js'
import { cfg } from '../src/shared/config.js'

const auth = { 'x-pac-memory-token': cfg.controlApiToken }

async function request(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) {
  const app = Fastify()
  await app.register(sourcesRoutes)
  const res = await app.inject({
    method,
    url,
    headers: payload === undefined ? auth : { ...auth, 'content-type': 'application/json' },
    payload: payload === undefined ? undefined : JSON.stringify(payload),
  })
  await app.close()
  return { status: res.statusCode, body: res.json() }
}

describe('sources routes', () => {
  beforeEach(() => { getDb(':memory:') })
  afterEach(() => closeDb())

  it('PATCH keeps unspecified fields instead of resetting defaults', async () => {
    const created = await request('POST', '/sources', {
      name: 'Example Feed',
      type: 'scrape',
      url: 'https://example.com/feed.xml',
      config: { category: 'programming' },
      is_active: true,
    })
    expect(created.status).toBe(201)

    const patched = await request('PATCH', `/sources/${created.body.id}`, { is_active: false })
    expect(patched.status).toBe(200)
    const [source] = listConfiguredSources()
    expect(source).toMatchObject({ type: 'scrape', is_active: false, config: { category: 'programming' } })
  })

  it('returns 404 when updating or deleting a missing source', async () => {
    expect((await request('PATCH', '/sources/999', { is_active: false })).status).toBe(404)
    expect((await request('DELETE', '/sources/999')).status).toBe(404)
  })

  it('returns 409 on duplicate source names', async () => {
    await request('POST', '/sources', { name: 'Dup', url: 'https://example.com/a.xml' })
    expect((await request('POST', '/sources', { name: 'Dup', url: 'https://example.com/b.xml' })).status).toBe(409)
  })

  it('requires the control token', async () => {
    const app = Fastify()
    await app.register(sourcesRoutes)
    const res = await app.inject({ method: 'POST', url: '/sources', payload: { name: 'NoAuth' } })
    await app.close()
    expect(res.statusCode).toBe(401)
  })
})
