import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clonedProjects } from '../src/agents/machine.agent.js'
import { cleanMarkdown, collectRepoIndex, docToKnowledge, issueToKnowledge, splitSections } from '../src/agents/repo-index.agent.js'

describe('repository index', () => {
  it('keeps the text of a pull request and drops page furniture', () => {
    const text = cleanMarkdown('<!-- bot -->\n_Requested by **x**_\n## Why\n![Before: list](https://x/y.png)\nText')
    expect(text).toBe('## Why\nBefore: list\nText')
  })

  it('splits a document at its headings, ignoring # inside code', () => {
    expect(splitSections('intro\n# A\none\n```sh\n# comment\n```\n## B\ntwo')).toEqual([
      { heading: '', text: 'intro' },
      { heading: 'A', text: 'one\n```sh\n# comment\n```' },
      { heading: 'B', text: 'two' },
    ])
  })

  it('gives every part of a long section its own title', () => {
    const items = docToKnowledge('o/r', 'README.md', `# Big\n${'word '.repeat(2000)}`)
    expect(items.length).toBeGreaterThan(1)
    expect(new Set(items.map((i) => i.title)).size).toBe(items.length)
  })

  it('masks a private key that a long section would cut in two', () => {
    const key = `-----BEGIN ${'RSA'} PRIVATE KEY-----\n${'hunter2abc\n'.repeat(60)}-----END RSA PRIVATE KEY-----`
    const items = docToKnowledge('o/r', 'README.md', `# Big\n${'word '.repeat(760)}\n${key}\nend`)
    expect(JSON.stringify(items)).not.toContain('hunter2abc')
  })

  it('names the state and the address of an issue or pull request', () => {
    const base = { number: 7, title: 't', body: null, state: 'closed', created_at: '', html_url: 'https://github.com/o/r/pull/7', user: null }
    expect(issueToKnowledge('o/r', { ...base, pull_request: { merged_at: '2026-01-02T00:00:00Z' } }))
      .toMatchObject({ title: 'PR o/r#7: t', category: 'pull-request', metadata: { state: 'merged 2026-01-02' } })
    expect(issueToKnowledge('o/r', base)).toMatchObject({ title: 'Issue o/r#7: t', category: 'issue' })
  })
})

describe('collectRepoIndex', () => {
  afterEach(() => vi.unstubAllGlobals())
  const github = (routes: Record<string, unknown>) => vi.stubGlobal('fetch', async (url: string) => {
    const path = new URL(url).pathname
    const found = path in routes
    return new Response(JSON.stringify(found ? routes[path] : { message: 'Not Found' }), { status: found ? 200 : 404, headers: { 'content-type': 'application/json' } })
  })
  const issue = (number: number, login: string) => ({ number, title: `t${number}`, body: 'b', state: 'open', created_at: '', html_url: '', user: { login } })
  const repo = { default_branch: 'main', private: false }

  it('stores issues and documents, without dependency bots', async () => {
    github({
      '/repos/o/a': repo,
      '/repos/o/a/issues': [issue(1, 'ana'), issue(2, 'dependabot[bot]')],
      '/repos/o/a/git/trees/main': { tree: [{ type: 'blob', path: 'README.md', sha: 's1' }, { type: 'blob', path: 'src/x.md', sha: 's2' }] },
      '/repos/o/a/git/blobs/s1': { content: Buffer.from('# Hi\ntext').toString('base64') },
    })
    expect((await collectRepoIndex(['o/a'])).map((i) => i.title)).toEqual(['Issue o/a#1: t1', 'Doc o/a:README.md §1 Hi'])
  })

  it('skips a private repository', async () => {
    github({ '/repos/o/a': { ...repo, private: true } })
    expect(await collectRepoIndex(['o/a'])).toEqual([])
  })

  it('stops with the name of the repository that failed', async () => {
    github({ '/repos/o/a': { ...repo, private: true } })
    await expect(collectRepoIndex(['o/a', 'o/typo'])).rejects.toThrow('Could not index o/typo')
  })
})

describe('cloned projects', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'pac-projects-')) })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('lists path, branch and remote', async () => {
    mkdirSync(join(dir, 'app/.git'), { recursive: true })
    mkdirSync(join(dir, 'notes'))
    writeFileSync(join(dir, 'app/.git/config'), '[remote "origin"]\n\turl = https://github.com/o/app\n')
    writeFileSync(join(dir, 'app/.git/HEAD'), 'ref: refs/heads/feat/x\n')
    expect(await clonedProjects([dir, join(dir, 'missing')])).toEqual([
      `app: ${join(dir, 'app')}, branch feat/x, https://github.com/o/app`,
    ])
  })
})
