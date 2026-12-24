import type { KnowledgeInput } from '../shared/types.js'
import { redactDeep } from '../security/redact.js'
import { getDb } from './database.js'
import { upsertKnowledge } from './repository.js'

/**
 * Stores a full snapshot of a source: entries of that source that are not in `items` are deleted. Credentials are
 * masked here, so that no field of any collector (titles, paths, branch names) goes around it.
 */
export function replaceSourceSnapshot(source: string, items: KnowledgeInput[]): void {
  const safe = items.map(redactDeep)
  const db = getDb()
  // Immediate: another agent may be writing, and a transaction that reads first cannot wait for the lock later.
  db.transaction(() => {
    const keep = new Set(safe.map(upsertKnowledge))
    const ids = db.prepare('SELECT id FROM knowledge WHERE source=?').all(source) as { id: number }[]
    const remove = db.prepare('DELETE FROM knowledge WHERE id=?')
    for (const { id } of ids) if (!keep.has(id)) remove.run(id)
  }).immediate()
}
