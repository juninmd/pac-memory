import { readFileSync } from 'fs'
import { runInThisContext } from 'vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The cockpit loads this file with a plain <script> tag, so it has no exports.
const source = readFileSync(new URL('../src/web/public/polling.js', import.meta.url), 'utf-8')
const createPolling = runInThisContext(`${source}; createPolling`) as
  (doc: unknown) => { every(intervalMs: number, task: () => void): void }

describe('cockpit polling', () => {
  let doc: EventTarget & { hidden: boolean }
  const setHidden = (hidden: boolean) => {
    doc.hidden = hidden
    doc.dispatchEvent(new Event('visibilitychange'))
  }

  beforeEach(() => {
    vi.useFakeTimers()
    doc = Object.assign(new EventTarget(), { hidden: false })
  })
  afterEach(() => { vi.useRealTimers() })

  it('repeats while the tab is visible', () => {
    const task = vi.fn()
    createPolling(doc).every(1000, task)
    vi.advanceTimersByTime(3000)
    expect(task).toHaveBeenCalledTimes(3)
  })

  it('stops while hidden and refreshes once on return, then keeps the interval', () => {
    const task = vi.fn()
    createPolling(doc).every(1000, task)
    setHidden(true)
    vi.advanceTimersByTime(3_600_000)
    expect(task).not.toHaveBeenCalled()
    setHidden(false)
    expect(task).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('does not refresh again when the tab was hidden for less than the interval', () => {
    const task = vi.fn()
    createPolling(doc).every(60_000, task)
    vi.advanceTimersByTime(1000)
    setHidden(true)
    vi.advanceTimersByTime(1000)
    setHidden(false)
    expect(task).not.toHaveBeenCalled()
  })

  it('waits for the first visit when the page was opened in a background tab', () => {
    const task = vi.fn()
    doc.hidden = true
    createPolling(doc).every(1000, task)
    vi.advanceTimersByTime(5000)
    expect(task).not.toHaveBeenCalled()
    setHidden(false)
    expect(task).toHaveBeenCalledTimes(1)
  })
})
