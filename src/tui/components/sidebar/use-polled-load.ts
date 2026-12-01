import { useEffect, useRef, useState } from "react"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"

/**
 * A burst of tool completions (an agent running ten edits in a row) becomes one reload, not ten.
 */
const REFRESH_DEBOUNCE_MS = 750

/**
 * Shell commands, background processes and the user's editor change files without a tool event, so
 * file views are also re-read on a timer: often while something works, rarely when idle (a large
 * repository's listing costs a few hundred milliseconds).
 */
const POLL_WORKING_MS = 5000
const POLL_IDLE_MS = 30_000

/**
 * Runs `fetch` on mount, again when `key` changes (debounced), on a timer, and on demand. Loads never
 * overlap: a request made while one runs is remembered and served right after it, so a slow `git`
 * cannot pile up work. The latest `fetch` is always the one called.
 */
export function usePolledLoad<T>(fetch: () => Promise<T>, key: unknown, working = false) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)
  const running = useRef(false)
  const again = useRef(false)
  const latest = useRef(fetch)
  latest.current = fetch
  const load = useRef<() => void>(() => {})

  load.current = () => {
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    latest
      .current()
      .then((next) => {
        if (!alive.current) return
        setData(next)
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
  }, [key])

  useEffect(() => {
    const timer = setInterval(() => load.current(), working ? POLL_WORKING_MS : POLL_IDLE_MS)
    return () => clearInterval(timer)
  }, [working])

  return { data, error, reload: () => load.current() }
}
