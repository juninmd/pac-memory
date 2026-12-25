// Opens the cockpit on a throwaway database with made-up entries. Your own database is not opened.
// Run: pnpm exec tsx scripts/demo-cockpit.ts   (PORT=4000 to change the port)
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = mkdtempSync(join(tmpdir(), 'pac-memory-demo-'))
// src/shared/config.ts reads the environment when it loads, so this comes before the imports below.
process.env.DB_PATH = join(folder, 'demo.db')
process.env.CONTROL_API_TOKEN = 'demo'

const { closeDb } = await import('../src/knowledge/database.js')
const { recordLesson } = await import('../src/knowledge/lessons.js')
const { setKnowledgePinned, updateKnowledge, upsertKnowledge } = await import('../src/knowledge/repository.js')
const { docToKnowledge, issueToKnowledge } = await import('../src/agents/repo-index.agent.js')
const { startWebServer } = await import('../src/web/server.js')

const repo = 'acme/loja-api'
const issue = (number: number, title: string, body: string, merged?: string) => upsertKnowledge(issueToKnowledge(repo, {
  number, title, body, state: 'closed', created_at: '2026-12-01T12:00:00Z', user: { login: 'ana' },
  html_url: `https://github.com/${repo}/issues/${number}`, ...(merged ? { pull_request: { merged_at: merged } } : {}),
}))
const machine = (title: string, content: string) =>
  upsertKnowledge({ title: `Machine: ${title}`, content, category: 'machine', source: 'machine', metadata: {}, importance_score: 0.8 })

issue(41, 'Checkout fails with ECONNRESET under load', 'Happens above 200 requests per second. The keep-alive of the proxy is longer than the one of Node.js.')
issue(44, 'fix(http): raise keepAliveTimeout above the proxy idle timeout', 'Sets server.keepAliveTimeout to 65 s. The load balancer closes idle connections after 60 s.', '2026-12-09T15:00:00Z')
issue(52, 'perf(orders): read the order and its items in one query', 'The order page made one query per item. Now it makes one.', '2026-12-18T15:00:00Z')
for (const doc of docToKnowledge(repo, 'README.md', '# loja-api\n\n## Running locally\n\nStart Postgres with `docker compose up db`, then `pnpm dev`. The API listens on port 8080.\n\n## Releases\n\nA tag `v*` builds the image and deploys to staging. Production is manual.\n')) upsertKnowledge(doc)
machine('tools', 'node 22, pnpm 10, docker 28, kubectl 1.35')
machine('cloned projects', 'loja-api (main) in ~/projetos/loja-api\nloja-web (main) in ~/projetos/loja-web')

recordLesson({ title: 'integration tests need port 5433', repo, agent: 'Codex', lesson: 'Symptom: "role loja does not exist". Cause: the tests connect to the Postgres already installed on the machine. Use the container on port 5433.' })
const lesson = recordLesson({
  title: 'ECONNRESET at checkout is the keep-alive', repo, agent: 'Claude Code', refs: ['#41', '#44'],
  lesson: 'Symptom: ECONNRESET at checkout, only under load. Cause: the proxy reuses a connection that Node.js has just closed. Raising the client timeout does not help.',
})
if (lesson.status === 'saved') {
  updateKnowledge(lesson.id, { content: 'Symptom: ECONNRESET at checkout, only under load.\nCause: the proxy reuses a connection that Node.js has just closed.\nWhat works: server.keepAliveTimeout above the idle timeout of the proxy (65 s for 60 s).\n\nRefs: #41 #44' })
  setKnowledgePinned(lesson.id, true)
}

await startWebServer()
console.log(`Demo cockpit: http://127.0.0.1:${process.env.PORT ?? 3000}   control token: demo   Ctrl+C deletes the data`)
process.on('SIGINT', () => { closeDb(); rmSync(folder, { recursive: true, force: true }); process.exit(0) })
