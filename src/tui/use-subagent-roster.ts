import { useEffect, useRef } from "react"
import type { RosterEntry } from "../features/conversation/store"
import { isRunning } from "../features/workflow/timeline"
import type { RuntimeSubagent } from "../runtime/contracts/runtime"

/**
 * Children report through events; the roster is re-read on top of them to pick up a child Zynk
 * joined mid-run and to close one whose completion event was lost.
 */
const ROSTER_REFRESH_MS = 3000

/**
 * Reads the runtime's subagent roster once per session and then every few seconds while `active`
 * (a turn runs or a child is still working). Loads never overlap; a failed load changes nothing.
 */
export function useSubagentRoster(
  load: (() => Promise<RuntimeSubagent[]>) | undefined,
  sessionId: string | undefined,
  active: boolean,
  onRoster: (roster: RosterEntry[], at: number) => void,
): void {
  const report = useRef(onRoster)
  report.current = onRoster
  useEffect(() => {
    if (!load || !sessionId) return
    let alive = true
    let inFlight = false
    const refresh = () => {
      if (inFlight) return
      inFlight = true
      // Stamped before the request: only children silent since before it can be closed by it.
      const at = Date.now()
      load()
        .then(
          (list) => {
            if (alive) report.current(list.map(toEntry), at)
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

function toEntry(agent: RuntimeSubagent): RosterEntry {
  return {
    id: agent.id,
    goal: agent.goal,
    running: isRunning(agent.status),
    status: agent.status,
    lastTool: agent.lastTool,
  }
}
