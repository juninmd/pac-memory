import type { AgentRun, EvolutionLog, Knowledge, KnowledgeInput, KnowledgeRevision, Source, SourceInput } from '../shared/types.js'
import { getDb } from './database.js'
import { childLogger } from '../shared/logger.js'

const log = childLogger('repository')
const MAX_REVISIONS_PER_ENTRY = 50

function safeJsonParse(raw: string, fallback: Record<string, unknown> = {}): Record<string, unknown> {
  try { return JSON.parse(raw) as Record<string, unknown> } catch { return fallback }
}

type KnowledgeRow = Omit<Knowledge, 'metadata' | 'pinned'> & { metadata: string; pinned: number }
type RevisionRow = Omit<KnowledgeRevision, 'metadata'> & { metadata: string }

function rowToKnowledge(row: KnowledgeRow): Knowledge {
  return { ...row, pinned: row.pinned === 1, metadata: safeJsonParse(row.metadata) }
}

function rowToRevision(row: RevisionRow): KnowledgeRevision {
  return { ...row, metadata: safeJsonParse(row.metadata) }
}

export function createKnowledge(item: KnowledgeInput): number {
  const result = getDb().prepare(`
    INSERT INTO knowledge (title, content, summary, category, source, metadata, importance_score, pinned)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(item.title, item.content, item.summary ?? '', item.category, item.source, JSON.stringify(item.metadata), item.importance_score, item.pinned ? 1 : 0)

  return result.lastInsertRowid as number
}

export function upsertKnowledge(item: KnowledgeInput): number {
  const db = getDb()
  const existing = db.prepare(
    'SELECT id FROM knowledge WHERE title = ? AND source = ?'
  ).get(item.title, item.source) as { id: number } | undefined

  if (existing) {
    // Collectors send '' / 'uncategorized' when the LLM is down: keep what an earlier cycle produced.
    // The summary only survives while the content it describes is the same.
    db.prepare(`
      UPDATE knowledge SET
        summary=CASE WHEN @summary='' AND content=@content THEN summary ELSE @summary END,
        category=CASE WHEN @category='uncategorized' THEN category ELSE @category END,
        content=@content, metadata=@metadata, importance_score=@importance, updated_at=datetime('now')
      WHERE id=@id
    `).run({
      id: existing.id,
      content: item.content,
      summary: item.summary ?? '',
      category: item.category,
      metadata: JSON.stringify(item.metadata),
      importance: item.importance_score,
    })
    return existing.id
  }

  return createKnowledge(item)
}

export function bulkUpsert(items: KnowledgeInput[]): number {
  const db = getDb()
  const tx = db.transaction(() => items.forEach(upsertKnowledge))
  tx()
  log.debug({ count: items.length }, 'Bulk upsert complete')
  return items.length
}

export type MatchMode = 'all' | 'any'

interface FtsToken {
  text: string
  prefix: boolean
  exclude: boolean
}

const OR_MARKER = Symbol('or')

/**
 * Splits raw user input into safe FTS terms. Supports quoted phrases, trailing `*` prefix,
 * leading `-` exclusion and the uppercase `OR` operator; punctuation inside terms is quoted away.
 */
function parseFtsTokens(raw: string): (FtsToken | typeof OR_MARKER)[] {
  const tokens: (FtsToken | typeof OR_MARKER)[] = []
  let i = 0
  while (i < raw.length) {
    while (i < raw.length && /\s/.test(raw[i])) i++
    if (i >= raw.length) break

    let exclude = false
    if (raw[i] === '-') {
      if (i + 1 < raw.length && !/\s/.test(raw[i + 1])) {
        exclude = true
        i++
      } else {
        i++
        continue
      }
    }

    let text: string
    let prefix = false
    if (raw[i] === '"') {
      i++
      const start = i
      while (i < raw.length && raw[i] !== '"') i++
      text = raw.slice(start, i)
      if (i < raw.length) i++
      if (raw[i] === '*') {
        prefix = true
        i++
      }
    } else {
      const start = i
      while (i < raw.length && !/\s/.test(raw[i])) i++
      text = raw.slice(start, i)
      if (text.endsWith('*')) {
        prefix = true
        text = text.replace(/\*+$/, '')
      }
    }

    if (!exclude && !prefix && text === 'OR') {
      tokens.push(OR_MARKER)
      continue
    }
    if (!/[\p{L}\p{N}]/u.test(text)) continue
    tokens.push({ text, prefix, exclude })
  }
  return tokens
}

function quoteFtsTerm(token: FtsToken): string {
  const quoted = `"${token.text.replace(/"/g, '""')}"`
  return token.prefix ? `${quoted}*` : quoted
}

/** Free text -> FTS5 query. Every term is quoted, so punctuation is never parsed as FTS syntax. */
export function toFtsQuery(raw: string, match: MatchMode = 'all'): string {
  const tokens = parseFtsTokens(raw)
  const parts: (string | typeof OR_MARKER)[] = []
  const excludes: string[] = []

  for (const token of tokens) {
    if (token === OR_MARKER) {
      if (parts.length && parts[parts.length - 1] !== OR_MARKER) parts.push(OR_MARKER)
    } else if (token.exclude) {
      excludes.push(quoteFtsTerm(token))
    } else {
      parts.push(quoteFtsTerm(token))
    }
  }
  while (parts.length && parts[parts.length - 1] === OR_MARKER) parts.pop()
  while (parts.length && parts[0] === OR_MARKER) parts.shift()
  if (!parts.length) return ''

  const positives = parts.filter((p): p is string => p !== OR_MARKER)
  const expr = match === 'any'
    ? positives.join(' OR ')
    : parts.map((p) => (p === OR_MARKER ? 'OR' : p)).join(' ')
  if (!excludes.length) return expr
  const grouped = expr.includes(' OR ') ? `(${expr})` : expr
  return `${grouped} ${excludes.map((term) => `NOT ${term}`).join(' ')}`
}

export function searchKnowledge(text: string, limit = 20, match: MatchMode = 'all'): Knowledge[] {
  const query = toFtsQuery(text, match)
  if (!query) return []
  const db = getDb()
  const rows = db.prepare(`
    SELECT k.* FROM knowledge k
    JOIN knowledge_fts ON knowledge_fts.rowid = k.id
    WHERE knowledge_fts MATCH ?
    ORDER BY k.pinned DESC, bm25(knowledge_fts)
    LIMIT ?
  `).all(query, limit) as KnowledgeRow[]

  return rows.map(rowToKnowledge)
}

export function getKnowledgeById(id: number): Knowledge | undefined {
  const db = getDb()
  const row = db.prepare('SELECT * FROM knowledge WHERE id=?').get(id) as KnowledgeRow | undefined
  return row ? rowToKnowledge(row) : undefined
}

export function listKnowledge(category?: string, limit = 50, offset = 0, pinnedOnly = false): Knowledge[] {
  const db = getDb()
  const where: string[] = []
  const params: (string | number)[] = []
  if (category) { where.push('category=?'); params.push(category) }
  if (pinnedOnly) where.push('pinned=1')
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const rows = db.prepare(`
    SELECT * FROM knowledge ${clause}
    ORDER BY pinned DESC, updated_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset) as KnowledgeRow[]

  return rows.map(rowToKnowledge)
}

export function setKnowledgePinned(id: number, pinned: boolean): Knowledge | undefined {
  const db = getDb()
  const result = db.prepare('UPDATE knowledge SET pinned=? WHERE id=?').run(pinned ? 1 : 0, id)
  return result.changes > 0 ? getKnowledgeById(id) : undefined
}

export function listKnowledgeBySource(source: string, limit = 200): Knowledge[] {
  const db = getDb()
  const rows = db.prepare(`
    SELECT * FROM knowledge
    WHERE source=?
    ORDER BY pinned DESC, COALESCE(json_extract(metadata, '$.published'), json_extract(metadata, '$.updated'), updated_at) DESC,
      title ASC
    LIMIT ?
  `).all(source, limit) as KnowledgeRow[]

  return rows.map(rowToKnowledge)
}

export function countKnowledge(category?: string, pinnedOnly = false): number {
  const db = getDb()
  const where: string[] = []
  const params: string[] = []
  if (category) { where.push('category=?'); params.push(category) }
  if (pinnedOnly) where.push('pinned=1')
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const row = db.prepare(`SELECT COUNT(*) as count FROM knowledge ${clause}`).get(...params) as { count: number }
  return row.count
}

export function listCategories(): { category: string; count: number; avg_importance: number; latest_update: string }[] {
  const db = getDb()
  return db.prepare(`
    SELECT category, COUNT(*) as count, AVG(importance_score) as avg_importance, MAX(updated_at) as latest_update
    FROM knowledge
    GROUP BY category
    ORDER BY count DESC, category ASC
  `).all() as { category: string; count: number; avg_importance: number; latest_update: string }[]
}

export function listSources(): { source: string; count: number; latest_update: string }[] {
  const db = getDb()
  return db.prepare(`
    SELECT source, COUNT(*) as count, MAX(updated_at) as latest_update
    FROM knowledge
    GROUP BY source
    ORDER BY count DESC, source ASC
  `).all() as { source: string; count: number; latest_update: string }[]
}

export function listConfiguredSources(type?: Source['type']): Source[] {
  const db = getDb()
  const rows = type
    ? db.prepare('SELECT * FROM sources WHERE type=? ORDER BY name ASC').all(type)
    : db.prepare('SELECT * FROM sources ORDER BY type ASC, name ASC').all()

  return (rows as (Omit<Source, 'config' | 'is_active'> & { config: string; is_active: number })[])
    .map((row) => ({
      ...row,
      config: safeJsonParse(row.config),
      is_active: row.is_active === 1,
    }))
}

export function listActiveRssSources(): Source[] {
  return listConfiguredSources('rss').filter((source) => source.is_active && source.url)
}

export function createSource(source: SourceInput): number {
  const db = getDb()
  const result = db.prepare(`
    INSERT INTO sources (name, type, url, config, last_checked, is_active)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    source.name,
    source.type,
    source.url ?? null,
    JSON.stringify(source.config),
    source.last_checked ?? null,
    source.is_active ? 1 : 0
  )
  return result.lastInsertRowid as number
}

export function updateSource(id: number, patch: Partial<SourceInput>): boolean {
  const current = listConfiguredSources().find((source) => source.id === id)
  if (!current) return false

  const next = { ...current, ...patch }
  const db = getDb()
  const result = db.prepare(`
    UPDATE sources
    SET name=?, type=?, url=?, config=?, last_checked=?, is_active=?
    WHERE id=?
  `).run(
    next.name,
    next.type,
    next.url ?? null,
    JSON.stringify(next.config),
    next.last_checked ?? null,
    next.is_active ? 1 : 0,
    id
  )
  return result.changes > 0
}

export function deleteSource(id: number): boolean {
  const db = getDb()
  return db.prepare('DELETE FROM sources WHERE id=?').run(id).changes > 0
}

export function startAgentRun(agentName: string): number {
  const db = getDb()
  const result = db.prepare(
    "INSERT INTO agent_runs (agent_name, status) VALUES (?, 'running')"
  ).run(agentName)
  return result.lastInsertRowid as number
}

export function finishAgentRun(runId: number, itemsCollected: number, error?: string) {
  const db = getDb()
  db.prepare(`
    UPDATE agent_runs SET status=?, items_collected=?, error=?, finished_at=datetime('now') WHERE id=?
  `).run(error ? 'failed' : 'completed', itemsCollected, error ?? null, runId)
}

export function listAgentRuns(limit = 10): AgentRun[] {
  const db = getDb()
  return db.prepare('SELECT * FROM agent_runs ORDER BY started_at DESC LIMIT ?').all(limit) as AgentRun[]
}

export function insertEvolutionLog(entry: Omit<EvolutionLog, 'id' | 'created_at'>): number {
  const db = getDb()
  const result = db.prepare(`
    INSERT INTO evolution_log (trigger_reason, generated_file, status, gemini_prompt)
    VALUES (?, ?, ?, ?)
  `).run(entry.trigger_reason, entry.generated_file, entry.status, entry.gemini_prompt)
  return result.lastInsertRowid as number
}

export function updateEvolutionStatus(id: number, status: EvolutionLog['status'], file?: string) {
  const db = getDb()
  if (file) {
    db.prepare('UPDATE evolution_log SET status=?, generated_file=? WHERE id=?').run(status, file, id)
  } else {
    db.prepare('UPDATE evolution_log SET status=? WHERE id=?').run(status, id)
  }
}

export function listEvolutionLog(limit = 20): EvolutionLog[] {
  const db = getDb()
  return db.prepare('SELECT * FROM evolution_log ORDER BY created_at DESC LIMIT ?').all(limit) as EvolutionLog[]
}

export function deleteKnowledge(id: number): boolean {
  const db = getDb()
  const result = db.prepare('DELETE FROM knowledge WHERE id=?').run(id)
  return result.changes > 0
}

export function countKnowledgeByCategory(): { category: string; count: number }[] {
  const db = getDb()
  return db.prepare('SELECT category, COUNT(*) as count FROM knowledge GROUP BY category ORDER BY count DESC').all() as { category: string; count: number }[]
}

export type SearchResult = Knowledge & { snippet?: string }

export function searchKnowledgePaginated(text: string, limit = 20, offset = 0): { items: SearchResult[]; total: number } {
  const query = toFtsQuery(text)
  if (!query) return { items: [], total: 0 }
  const db = getDb()
  const rows = db.prepare(`
    SELECT k.*, snippet(knowledge_fts, 1, '', '', '…', 24) AS snippet
    FROM knowledge k
    JOIN knowledge_fts ON knowledge_fts.rowid = k.id
    WHERE knowledge_fts MATCH ?
    ORDER BY k.pinned DESC, bm25(knowledge_fts)
    LIMIT ? OFFSET ?
  `).all(query, limit, offset) as (KnowledgeRow & { snippet: string })[]

  const countRow = db.prepare(`
    SELECT COUNT(*) as count FROM knowledge k
    JOIN knowledge_fts ON knowledge_fts.rowid = k.id
    WHERE knowledge_fts MATCH ?
  `).get(query) as { count: number }

  return {
    items: rows.map((row) => ({ ...rowToKnowledge(row), snippet: row.snippet })),
    total: countRow.count,
  }
}

/** Subset of `ids` that the FTS query matches; bounded by ids.length. */
export function ftsMatchingIds(text: string, ids: number[]): Set<number> {
  const query = toFtsQuery(text)
  if (!ids.length || !query) return new Set()
  const rows = getDb().prepare(`
    SELECT rowid AS id FROM knowledge_fts
    WHERE knowledge_fts MATCH ? AND rowid IN (${ids.map(() => '?').join(',')})
  `).all(query, ...ids) as { id: number }[]
  return new Set(rows.map((r) => r.id))
}

export function updateKnowledge(id: number, patch: Partial<Omit<KnowledgeInput, 'summary' | 'pinned'>> & { summary?: string }) {
  const db = getDb()
  return db.transaction(() => {
    const current = getKnowledgeById(id)
    if (!current) throw new Error(`Knowledge entry not found: ${id}`)

    const next = {
      title: patch.title ?? current.title,
      content: patch.content ?? current.content,
      summary: patch.summary ?? current.summary,
      category: patch.category ?? current.category,
      source: patch.source ?? current.source,
      metadata: patch.metadata ? JSON.stringify(patch.metadata) : JSON.stringify(current.metadata),
      importance_score: patch.importance_score ?? current.importance_score,
    }

    // The revision holds the state nearest to this edit, so restoring it undoes this change.
    snapshotKnowledgeRevision(current)
    db.prepare(`
      UPDATE knowledge
      SET title=?, content=?, summary=?, category=?, source=?, metadata=?, importance_score=?, updated_at=datetime('now')
      WHERE id=?
    `).run(next.title, next.content, next.summary, next.category, next.source, next.metadata, next.importance_score, id)
  })()
}

/** Snapshot the current content of an entry and cap history so repeated edits stay bounded. */
function snapshotKnowledgeRevision(current: Knowledge): void {
  const db = getDb()
  db.prepare(`
    INSERT INTO knowledge_revisions
      (knowledge_id, title, content, summary, category, metadata, importance_score)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    current.id, current.title, current.content, current.summary, current.category,
    JSON.stringify(current.metadata), current.importance_score
  )
  db.prepare(`
    DELETE FROM knowledge_revisions
    WHERE knowledge_id = ? AND id NOT IN (
      SELECT id FROM knowledge_revisions WHERE knowledge_id = ? ORDER BY id DESC LIMIT ?
    )
  `).run(current.id, current.id, MAX_REVISIONS_PER_ENTRY)
}

export function listKnowledgeRevisions(knowledgeId: number, limit = 20): KnowledgeRevision[] {
  const rows = getDb().prepare(`
    SELECT * FROM knowledge_revisions
    WHERE knowledge_id=?
    ORDER BY id DESC
    LIMIT ?
  `).all(knowledgeId, limit) as RevisionRow[]
  return rows.map(rowToRevision)
}

export function countKnowledgeRevisions(knowledgeId: number): number {
  const row = getDb().prepare(
    'SELECT COUNT(*) as count FROM knowledge_revisions WHERE knowledge_id=?'
  ).get(knowledgeId) as { count: number }
  return row.count
}

export function restoreKnowledgeRevision(knowledgeId: number, revisionId: number): Knowledge | undefined {
  const row = getDb().prepare(
    'SELECT * FROM knowledge_revisions WHERE id=? AND knowledge_id=?'
  ).get(revisionId, knowledgeId) as RevisionRow | undefined
  if (!row) return undefined
  const revision = rowToRevision(row)
  updateKnowledge(knowledgeId, {
    title: revision.title,
    content: revision.content,
    summary: revision.summary,
    category: revision.category,
    metadata: revision.metadata,
    importance_score: revision.importance_score,
  })
  return getKnowledgeById(knowledgeId)
}

export function getStaleKnowledge(daysOld = 30): Knowledge[] {
  const db = getDb()
  const rows = db.prepare(`
    SELECT * FROM knowledge
    WHERE updated_at < datetime('now', '-' || ? || ' days')
    ORDER BY updated_at ASC
  `).all(daysOld) as KnowledgeRow[]
  return rows.map(rowToKnowledge)
}

export function getKnowledgeCountBySource(): { source: string; count: number }[] {
  const db = getDb()
  return db.prepare('SELECT source, COUNT(*) as count FROM knowledge GROUP BY source ORDER BY count DESC').all() as { source: string; count: number }[]
}

export function deleteKnowledgeBulk(ids: number[]): number {
  if (!ids.length) return 0
  const db = getDb()
  const placeholders = ids.map(() => '?').join(',')
  const result = db.prepare(`DELETE FROM knowledge WHERE id IN (${placeholders})`).run(...ids)
  return result.changes
}

export function reScoreKnowledge(id: number, score: number): void {
  const db = getDb()
  db.prepare('UPDATE knowledge SET importance_score=?, updated_at=datetime(\'now\') WHERE id=?').run(Math.max(0, Math.min(1, score)), id)
}

export interface MetricsSnapshot {
  id: number
  captured_at: string
  total: number
  avg_importance: number
  stale_count: number
  category_count: number
  source_count: number
  embedded_count: number
}

export function captureMetricsSnapshot(): void {
  const db = getDb()
  // Digest polling calls this; cap snapshots at one per hour so the table stays bounded.
  const recent = db.prepare(
    "SELECT 1 AS present FROM knowledge_metrics_snapshots WHERE captured_at >= datetime('now', '-1 hour') LIMIT 1"
  ).get()
  if (recent) return
  const staleThreshold = 14
  const stats = db.transaction(() => {
    const { total } = db.prepare('SELECT COUNT(*) as total FROM knowledge').get() as { total: number }
    const { avg_importance } = db.prepare('SELECT COALESCE(AVG(importance_score), 0) as avg_importance FROM knowledge').get() as { avg_importance: number }
    const { stale_count } = db.prepare(
      `SELECT COUNT(*) as stale_count FROM knowledge WHERE updated_at < datetime('now', '-' || ? || ' days')`
    ).get(staleThreshold) as { stale_count: number }
    const { category_count } = db.prepare('SELECT COUNT(DISTINCT category) as category_count FROM knowledge').get() as { category_count: number }
    const { source_count } = db.prepare('SELECT COUNT(DISTINCT source) as source_count FROM knowledge').get() as { source_count: number }
    const { embedded_count } = db.prepare('SELECT COUNT(*) as embedded_count FROM knowledge_embeddings').get() as { embedded_count: number }
    return { total, avg_importance, stale_count, category_count, source_count, embedded_count }
  })()

  db.prepare(`
    INSERT INTO knowledge_metrics_snapshots (total, avg_importance, stale_count, category_count, source_count, embedded_count)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(stats.total, stats.avg_importance, stats.stale_count, stats.category_count, stats.source_count, stats.embedded_count)
}

export function getMetricsHistory(days = 30): MetricsSnapshot[] {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM knowledge_metrics_snapshots
    WHERE captured_at >= datetime('now', '-' || ? || ' days')
    ORDER BY captured_at ASC
  `).all(days) as MetricsSnapshot[]
}
