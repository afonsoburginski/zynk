import { useEffect, useState } from "react"
import { loadProcessTree, type ProcessTree } from "../../../features/sidebar/processes"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"

/** Processes emit no events, so this is polled; only while the panel is on screen. */
const PROCESS_REFRESH_MS = 3000

/** The descendants of `rootPid`, re-read every few seconds while `enabled`. */
export function useProcessTree(rootPid: number | undefined, enabled = true) {
  const [tree, setTree] = useState<ProcessTree | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (rootPid === undefined || !enabled) return
    let alive = true
    let running = false
    const refresh = () => {
      if (running) return
      running = true
      loadProcessTree(rootPid)
        .then((next) => {
          if (!alive) return
          // Skip the render when nothing changed from "no children": the common idle case.
          setTree((prev) => (prev && prev.count === 0 && next.count === 0 ? prev : next))
          setError(null)
        })
        .catch((e: unknown) => {
          if (alive) setError(sanitizeTerminalText(e instanceof Error ? e.message : String(e)))
        })
        .finally(() => {
          running = false
        })
    }
    refresh()
    const timer = setInterval(refresh, PROCESS_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [rootPid, enabled])
  return { tree, error }
}
