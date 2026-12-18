import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  startAgentRun: vi.fn(() => 1),
  finishAgentRun: vi.fn(),
  bulkUpsert: vi.fn((items: unknown[]) => items.length),
  collectLearningFeeds: vi.fn(),
  collectFastNews: vi.fn(async () => []),
  collectAiPapers: vi.fn(async () => []),
  summarize: vi.fn(async () => 'summary'),
  categorize: vi.fn(async () => 'ai-ml'),
  publishIaKnowPapers: vi.fn(async () => ({})),
}))

vi.mock('../src/knowledge/repository.js', () => ({
  startAgentRun: mocks.startAgentRun,
  finishAgentRun: mocks.finishAgentRun,
  bulkUpsert: mocks.bulkUpsert,
}))
vi.mock('../src/knowledge/categorizer.js', () => ({ categorize: mocks.categorize }))
vi.mock('../src/knowledge/summarizer.js', () => ({ summarize: mocks.summarize }))
vi.mock('../src/learning/rss-learning.js', () => ({ collectLearningFeeds: mocks.collectLearningFeeds }))
vi.mock('../src/learning/fast-news-reader.js', () => ({ collectFastNews: mocks.collectFastNews }))
vi.mock('../src/learning/arxiv-papers.js', () => ({ collectAiPapers: mocks.collectAiPapers }))
vi.mock('../src/shared/config.js', () => ({ cfg: { iaKnowAutoPublish: false } }))
vi.mock('../src/publishers/ia-know.js', () => ({ publishIaKnowPapers: mocks.publishIaKnowPapers }))

import { runLearningCycle } from '../src/learning/cycle.js'
import { orchestratorEvents } from '../src/shared/events.js'

describe('runLearningCycle events', () => {
  it('broadcasts learn started/completed so the cockpit unblocks the button', async () => {
    mocks.collectLearningFeeds.mockResolvedValue({
      items: [{
        title: 'Post', content: 'Body', category: 'uncategorized',
        source: 'learning-rss', metadata: {}, importance_score: 0.7,
      }],
      blocked: [],
    })
    const learn: unknown[] = []
    const onLearn = (data: unknown) => learn.push(data)
    orchestratorEvents.on('learn', onLearn)

    const result = await runLearningCycle()
    orchestratorEvents.off('learn', onLearn)

    expect(result.stored).toBe(1)
    expect(learn).toEqual([
      { status: 'started' },
      expect.objectContaining({ status: 'completed', count: 1 }),
    ])
  })

  it('broadcasts learn failed when the cycle throws', async () => {
    mocks.collectLearningFeeds.mockRejectedValue(new Error('boom'))
    const learn: unknown[] = []
    const onLearn = (data: unknown) => learn.push(data)
    orchestratorEvents.on('learn', onLearn)

    await expect(runLearningCycle()).rejects.toThrow('boom')
    orchestratorEvents.off('learn', onLearn)

    expect(learn).toEqual([
      { status: 'started' },
      { status: 'failed', error: 'boom' },
    ])
    expect(mocks.finishAgentRun).toHaveBeenCalledWith(1, 0, 'boom')
  })
})
