import { useEffect, useRef, useState } from "react"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"
import { loadFileSnapshot, type FileSnapshot } from "../../../features/sidebar/files"

/**
 * A burst of tool completions (an agent running ten edits in a row) becomes one reload, not ten.
 */
const REFRESH_DEBOUNCE_MS = 750

/**
 * Shell commands, background processes and the user's editor change files without a tool event, so
 * the tree is also re-read on a timer: often while something works, rarely when idle (a large
 * repository's listing costs a few hundred milliseconds).
 */
const POLL_WORKING_MS = 5000
const POLL_IDLE_MS = 30_000

/**
 * Loads the session directory's file tree and reloads it when `refreshKey` changes (the number of
 * finished tool calls) or on demand. Loads never overlap: a request made while one runs is
 * remembered and served right after it, so a slow `git status` cannot pile up work.
 */
export function useFileSnapshot(cwd: string, refreshKey: number, working = false) {
  const [snapshot, setSnapshot] = useState<FileSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)
  const running = useRef(false)
  const again = useRef(false)
  const load = useRef<() => void>(() => {})

  load.current = () => {
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    loadFileSnapshot(cwd)
      .then((next) => {
        if (!alive.current) return
        setSnapshot(next)
        setError(null)
      })
      .catch((e: unknown) => {
        if (alive.current) setError(sanitizeTerminalText(e instanceof Error ? e.message : String(e)))
      })
      .finally(() => {
        running.current = false
        if (again.current && alive.current) {
          again.current = false
          load.current()
        }
      })
  }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      load.current()
      return
    }
    const timer = setTimeout(() => load.current(), REFRESH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [cwd, refreshKey])

  useEffect(() => {
    const timer = setInterval(() => load.current(), working ? POLL_WORKING_MS : POLL_IDLE_MS)
    return () => clearInterval(timer)
  }, [working])

  return { snapshot, error, reload: () => load.current() }
}
