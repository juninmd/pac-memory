import { describe, it, expect } from 'vitest'
import { collectEnvVars } from '../src/agents/env.agent.js'

describe('Env Agent', () => {
  it('returns KnowledgeInput items', () => {
    const items = collectEnvVars()
    expect(Array.isArray(items)).toBe(true)
    expect(items.length).toBeGreaterThan(0)
  })

  it('does not leak sensitive values', () => {
    const SENSITIVE = /KEY|SECRET|TOKEN|PASSWORD|AUTH|PRIVATE|CREDENTIAL|CERT|PWD|PASS/i

    // Inject a fake sensitive env var for testing
    process.env['MY_SECRET_KEY'] = 'super-secret-value-1234'
    process.env['SOME_SAFE_VAR'] = 'hello-world'
    const lang = process.env['LANG']
    process.env['LANG'] = 'pt_BR.UTF-8'

    const items = collectEnvVars()
    const allContent = items.map(i => i.content).join('\n')

    // The value must not appear
    expect(allContent).not.toContain('super-secret-value-1234')

    // An unknown var appears by name only, an allowlisted one with its value
    expect(allContent).toContain('SOME_SAFE_VAR (value not stored)')
    expect(allContent).not.toContain('hello-world')
    expect(allContent).toContain('LANG=pt_BR.UTF-8')

    delete process.env['MY_SECRET_KEY']
    delete process.env['SOME_SAFE_VAR']
    if (lang === undefined) delete process.env['LANG']
    else process.env['LANG'] = lang
  })

  it.each([
    ['DATABASE_URL', 'postgres://app:hunter2@db.internal:5432/shop'],
    ['REDIS_URL', 'redis://:hunter2/x@cache:6379/0'],
    ['REDIS_ARGS', '--requirepass hunter2'],
    ['OTEL_EXPORTER_OTLP_HEADERS', 'authorization=Bearer%20hunter2'],
    ['NODE_OPTIONS', '--title=hunter2'],
    ['LITELLM_BASE_URL', 'http://u:hunter2@localhost:4000'],
  ])('never stores the value of %s, only its name', (name, value) => {
    const before = process.env[name]
    process.env[name] = value
    try {
      const stored = JSON.stringify(collectEnvVars())
      expect(stored).not.toContain('hunter2')
      expect(stored).toContain(name)
    } finally {
      if (before === undefined) delete process.env[name]
      else process.env[name] = before
    }
  })

  it('has valid category and source on all items', () => {
    const items = collectEnvVars()
    for (const item of items) {
      expect(item.source).toBe('env-agent')
      expect(typeof item.category).toBe('string')
      expect(item.importance_score).toBeGreaterThanOrEqual(0)
      expect(item.importance_score).toBeLessThanOrEqual(1)
    }
  })
})
