/**
 * Spawn options that start the child as the leader of its own process group. Killing only the direct
 * child leaves its tree running (`sh -c` → `nx` → `jest` workers), so timeouts and cancels signal the
 * whole group instead.
 */
export const OWN_PROCESS_GROUP = { detached: true } as const

export function killProcessGroup(pid: number, signal: NodeJS.Signals = "SIGTERM"): void {
  try {
    process.kill(-pid, signal)
  } catch {
    // The group is already gone.
  }
}

export interface BoundGroup {
  /** Signals the whole group (timeout, cancel). */
  stop: () => void
  /** Forgets the group once its leader exited normally. What it left running is not ours to kill:
   * `git push` may leave an ssh ControlMaster that other sessions share. */
  release: () => void
}

/** A detached group outlives Zynk unless it is stopped on exit; this ties the two until released. */
export function bindGroupToExit(pid: number): BoundGroup {
  const stop = () => killProcessGroup(pid)
  process.once("exit", stop)
  return { stop, release: () => process.off("exit", stop) }
}
