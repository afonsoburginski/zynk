/**
 * Event-loop stall detector. A timer that should fire every `intervalMs` measures how late it ran;
 * lateness is time the UI could not paint or read input. Stalls over the threshold are logged.
 */
export interface LoopStats {
  stalls: number
  maxStallMs: number
  lastStallAt?: number
}

export function startLoopMonitor(
  log: (line: string) => void,
  { intervalMs = 50, thresholdMs = 120 }: { intervalMs?: number; thresholdMs?: number } = {},
): { stats: LoopStats; stop: () => void } {
  const stats: LoopStats = { stalls: 0, maxStallMs: 0 }
  let expected = performance.now() + intervalMs
  const id = setInterval(() => {
    const now = performance.now()
    const late = now - expected
    expected = now + intervalMs
    if (late > thresholdMs) {
      stats.stalls++
      stats.maxStallMs = Math.max(stats.maxStallMs, late)
      stats.lastStallAt = Date.now()
      log(`[perf] event loop stalled ${Math.round(late)}ms`)
    }
  }, intervalMs)
  return { stats, stop: () => clearInterval(id) }
}
