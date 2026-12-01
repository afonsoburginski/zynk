import { useEffect, useRef } from "react"

/**
 * Events report most changes; a roster is re-read on top of them to pick up work Zynk joined
 * mid-run and to close work whose end event was lost.
 */
const ROSTER_REFRESH_MS = 3000

/**
 * Reads a runtime roster (subagents, background processes) once per session and then every few
 * seconds while `active`. Loads never overlap; a failed load changes nothing.
 */
export function useRuntimeRoster<T, E>(
  load: (() => Promise<T[]>) | undefined,
  toEntry: (item: T) => E,
  sessionId: string | undefined,
  active: boolean,
  onRoster: (roster: E[], at: number) => void,
): void {
  const report = useRef(onRoster)
  report.current = onRoster
  const map = useRef(toEntry)
  map.current = toEntry
  useEffect(() => {
    if (!load || !sessionId) return
    let alive = true
    let inFlight = false
    const refresh = () => {
      if (inFlight) return
      inFlight = true
      // Stamped before the request: only work silent since before it can be closed by it.
      const at = Date.now()
      load()
        .then(
          (list) => {
            if (alive)
              report.current(
                list.map((item) => map.current(item)),
                at,
              )
          },
          () => {},
        )
        .finally(() => {
          inFlight = false
        })
    }
    refresh()
    if (!active)
      return () => {
        alive = false
      }
    const timer = setInterval(refresh, ROSTER_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [load, sessionId, active])
}
