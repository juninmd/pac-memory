// Periodic refreshes that stop while the tab is hidden. The LLM check costs tokens on cloud providers, so a cockpit
// forgotten in a background tab must not keep asking. Coming back refreshes at once what went past its interval.
// eslint-disable-next-line no-unused-vars
function createPolling(doc = document, now = Date.now) {
  const jobs = []

  const run = (job) => {
    job.last = now()
    job.task()
  }
  const start = (job) => { job.timer = setInterval(() => run(job), job.intervalMs) }

  doc.addEventListener('visibilitychange', () => {
    for (const job of jobs) {
      clearInterval(job.timer)
      if (doc.hidden) continue
      if (now() - job.last >= job.intervalMs) run(job)
      start(job)
    }
  })

  return {
    /** Repeats `task`; the caller has just done its first run. */
    every(intervalMs, task) {
      const job = { intervalMs, task, last: now(), timer: undefined }
      jobs.push(job)
      if (!doc.hidden) start(job)
    },
  }
}
