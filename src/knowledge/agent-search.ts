import type { Knowledge } from '../shared/types.js'
import { getDb } from './database.js'
import { LESSON_CATEGORY } from './lessons.js'
import { questionTerms } from './question.js'
import { getKnowledgeById } from './repository.js'

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The topic words of a query. Punctuation splits a word, as it does in the FTS index. */
function searchTerms(query: string): string[] {
  const words = questionTerms(query)
  return [...new Set((words.length ? words : query.split(/\s+/)).flatMap((w) => normalize(w).match(/[\p{L}\p{N}]+/gu) ?? []))]
}

// A prefix finds "versions" for "version" and "rustc" for "rust". Short words would match too much.
const ftsTerm = (term: string) => (term.length >= 4 ? `"${term}"*` : `"${term}"`)

function matchingIds(terms: string[], operator: 'AND' | 'OR', limit: number, category?: string): number[] {
  if (!terms.length) return []
  const rows = getDb().prepare(`
    SELECT k.id FROM knowledge k JOIN knowledge_fts ON knowledge_fts.rowid = k.id
    WHERE knowledge_fts MATCH ? ${category ? 'AND k.category = ?' : ''}
    ORDER BY bm25(knowledge_fts, 3.0, 1.0, 1.0) LIMIT ?
  `).all(terms.map(ftsTerm).join(` ${operator} `), ...(category ? [category] : []), limit) as { id: number }[]
  return rows.map((row) => row.id)
}

const load = (ids: number[]) => ids.map((id) => getKnowledgeById(id)).filter((entry) => entry !== undefined)

/**
 * Entries for a sentence or for keywords: first those with every topic word, then those with any of them.
 * bm25 ranks inside each group, with the title counting three times.
 */
export function searchForAgent(query: string, limit: number, category?: string): Knowledge[] {
  const terms = searchTerms(query)
  const all = matchingIds(terms, 'AND', limit, category)
  if (all.length >= limit) return load(all)
  const any = matchingIds(terms, 'OR', limit + all.length, category).filter((id) => !all.includes(id))
  return load([...all, ...any].slice(0, limit))
}

/**
 * Lessons about the query, kept apart so that hundreds of pull requests do not push them out. One shared word is enough
 * for a few keywords; a longer sentence needs two, or any lesson with a common word would come along.
 */
export function lessonsFor(query: string, limit = 3): Knowledge[] {
  const terms = searchTerms(query)
  const needed = terms.length <= 3 ? 1 : 2
  return load(matchingIds(terms, 'OR', 30, LESSON_CATEGORY)).filter((entry) => {
    const text = ` ${normalize(`${entry.title} ${entry.content}`).replace(/[^\p{L}\p{N}]+/gu, ' ')} `
    return terms.filter((term) => text.includes(term.length >= 4 ? ` ${term}` : ` ${term} `)).length >= needed
  }).slice(0, limit)
}
