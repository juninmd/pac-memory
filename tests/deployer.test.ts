import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, sep } from 'path'

const validator = vi.hoisted(() => ({
  validateTypeScript: vi.fn(async () => ({ valid: true, errors: '' })),
}))
const repo = vi.hoisted(() => ({
  insertEvolutionLog: vi.fn(() => 1),
  updateEvolutionStatus: vi.fn(),
}))

vi.mock('../src/evolution/validator.js', () => validator)
vi.mock('../src/knowledge/repository.js', () => repo)

describe('deployer file naming', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pac-deploy-'))
    vi.stubEnv('GENERATED_DIR', dir)
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  })

  it('keeps LLM-suggested names inside generated dir and strips traversal', async () => {
    const { deployCollector, collectorFileName } = await import('../src/evolution/deployer.js')
    expect(collectorFileName('../../etc/passwd')).toBe('etc-passwd.agent.ts')

    const result = await deployCollector(
      { name: '../../evil', description: '', value: '', approach: '' },
      'export const x = 1'
    )
    expect(result.success).toBe(true)
    expect(result.filePath.startsWith(dir + sep)).toBe(true)
    expect(result.filePath).not.toContain('..')
    expect(existsSync(result.filePath)).toBe(true)
  })
})
