import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { spawnSync } from 'child_process'
import { expect, it } from 'vitest'

it('starts from another project without reading its .env and prints only protocol messages', () => {
  const other = mkdtempSync(join(tmpdir(), 'pac-cwd-'))
  try {
    writeFileSync(join(other, '.env'), 'LOG_LEVEL=silent\nDB_PATH=wrong.db\n')
    const root = resolve(import.meta.dirname, '..')
    const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }
    const run = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), join(root, 'src/cli/index.ts'), 'mcp'], {
      cwd: other, encoding: 'utf8', timeout: 20_000, input: `${JSON.stringify(init)}\n`,
      env: { PATH: process.env.PATH, HOME: other, DB_PATH: join(other, 'right.db'), NODE_ENV: 'development' },
    })
    const lines = run.stdout.trim().split('\n')
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0])).toMatchObject({ id: 1, result: { serverInfo: { name: 'pac-memory' } } })
    expect(run.stderr).toContain('right.db')
  } finally {
    rmSync(other, { recursive: true, force: true })
  }
}, 30_000)
