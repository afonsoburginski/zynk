import { appendFileSync, mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { redactSecrets } from "../security/sanitize"

export interface Logger {
  path: string
  write: (line: string) => void
}

/** The TUI owns stdout, so diagnostics go to a file; credentials are redacted before writing. */
export function createFileLogger(dir = join(homedir(), ".local", "state", "zynk")): Logger {
  const path = join(dir, "zynk.log")
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    // Logging is best effort; the app must still run on a read-only home.
  }
  return {
    path,
    write: (line) => {
      try {
        appendFileSync(path, `${new Date().toISOString()} ${redactSecrets(line)}\n`)
      } catch {
        // Best effort.
      }
    },
  }
}
