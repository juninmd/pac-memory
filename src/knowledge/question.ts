import type { Knowledge } from '../shared/types.js'
import { searchKnowledge } from './repository.js'

// Question words and connectives (pt/en, without accents): they say nothing about the topic.
const STOPWORDS = new Set((
  'a o e as os um uma uns umas ou de da do das dos em no na nos nas ao aos por pelo pela para pra com sem sobre ' +
  'que qual quais quem quando onde como porque foi foram ser sao esta estao ha tem ter houve me se eu voce ' +
  'the an of to in on at for and or is are was were be what which who when where how why do does did can about with i you it'
).split(' '))

/** Words of a question that say what it is about, without the interrogative filler. */
export function questionTerms(question: string): string[] {
  return question.split(/\s+/).filter((word) => {
    const bare = word.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
    return bare !== '' && !STOPWORDS.has(bare)
  })
}

/**
 * Entries for a natural-language question. A plain search needs every word to be in the entry, which a full
 * sentence almost never satisfies: look for all the topic words first, then for any of them (best bm25 first).
 */
export function searchForQuestion(question: string, limit: number): Knowledge[] {
  const terms = questionTerms(question)
  if (!terms.length) return searchKnowledge(question, limit)
  const text = terms.join(' ')
  const all = searchKnowledge(text, limit)
  return all.length ? all : searchKnowledge(text, limit, 'any')
}
