import type { Knowledge } from '../shared/types.js'
import { redactSecrets } from '../security/redact.js'
import { getDb } from './database.js'
import { getKnowledgeById, updateKnowledge, upsertKnowledge } from './repository.js'

export const LESSON_SOURCE = 'agent-lesson'
export const LESSON_CATEGORY = 'lesson'
const KEPT_VERSIONS = 5

export interface LessonInput {
  title: string
  lesson: string
  repo?: string
  refs?: string[]
  agent?: string
  /** Id of the lesson that this one corrects. */
  replaces?: number
}

export type LessonResult =
  | { status: 'saved' | 'replaced'; id: number; title: string; masked: boolean }
  | { status: 'exists'; existing: Knowledge }
  | { status: 'not-a-lesson'; id: number }

interface LessonMetadata { repo: string; refs: string[]; agent: string; previous: { content: string; replaced_at: string }[] }

/**
 * Stores what an agent learned. Never overwrites another lesson silently: a correction names the id it replaces,
 * keeps the repo and refs it does not mention, and leaves the old text in the metadata.
 */
export function recordLesson(input: LessonInput, now = new Date()): LessonResult {
  return getDb().transaction(() => save(input, now)).immediate()
}

function save(input: LessonInput, now: Date): LessonResult {
  const old = input.replaces === undefined ? undefined : getKnowledgeById(input.replaces)
  if (input.replaces !== undefined && old?.source !== LESSON_SOURCE) return { status: 'not-a-lesson', id: input.replaces }
  const before = old?.metadata as LessonMetadata | undefined

  let masked = false
  const clean = (text: string) => {
    const safe = redactSecrets(text.trim())
    masked ||= safe !== text.trim()
    return safe
  }
  const line = (text: string) => clean(text.replace(/\s+/g, ' '))
  const lesson = clean(input.lesson)
  const repo = line(input.repo ?? before?.repo ?? '')
  const refs = (input.refs ?? before?.refs ?? []).map(line)
  const agent = line(input.agent ?? 'unknown agent')
  const title = `Lesson${repo ? ` ${repo}` : ''}: ${line(input.title)}`
  const today = now.toISOString().slice(0, 10)

  const twin = getDb().prepare('SELECT id FROM knowledge WHERE title=? AND source=?').get(title, LESSON_SOURCE) as { id: number } | undefined
  if (twin && twin.id !== old?.id) return { status: 'exists', existing: getKnowledgeById(twin.id)! }

  const entry = {
    title, category: LESSON_CATEGORY, source: LESSON_SOURCE, importance_score: 0.9,
    content: [`Recorded by ${agent} on ${today}`, '', lesson, ...(refs.length ? ['', `Refs: ${refs.join(' ')}`] : [])].join('\n'),
  }
  if (!old) {
    const id = upsertKnowledge({ ...entry, metadata: { repo, refs, agent, previous: [] } })
    return { status: 'saved', id, title, masked }
  }
  const previous = [{ content: old.content, replaced_at: today }, ...(before?.previous ?? [])].slice(0, KEPT_VERSIONS)
  updateKnowledge(old.id, { ...entry, summary: '', metadata: { repo, refs, agent, previous } })
  // Computed from the old text; the backfill makes a new one.
  getDb().prepare('DELETE FROM knowledge_embeddings WHERE knowledge_id=?').run(old.id)
  return { status: 'replaced', id: old.id, title, masked }
}
