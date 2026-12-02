import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import type { SessionSummary } from "../../runtime/contracts/runtime"

export type HistoryGroupId = "folder" | "all"

export interface HistoryGroup {
  id: HistoryGroupId
  label: string
  sessions: SessionSummary[]
}

/** One line of the section: a group header or a session under it. */
export type HistoryRow =
  | { kind: "group"; group: HistoryGroupId; label: string; count: number; folded: boolean }
  | { kind: "session"; group: HistoryGroupId; session: SessionSummary }

/**
 * The folder Hermes files a conversation under (`hermes -c` rule): the repository root that holds
 * `cwd`, else `cwd` itself. Passing the same key keeps both lists in agreement.
 */
export function workspaceKey(cwd: string): string {
  let current = resolve(cwd)
  for (;;) {
    if (existsSync(join(current, ".git"))) return current
    const parent = dirname(current)
    if (parent === current) return resolve(cwd)
    current = parent
  }
}

/** Header and session rows for the groups, the current session left out; a folded group keeps its header. */
export function historyRows(
  groups: HistoryGroup[],
  folded: ReadonlySet<HistoryGroupId>,
  currentIds: ReadonlySet<string>,
): HistoryRow[] {
  const rows: HistoryRow[] = []
  for (const group of groups) {
    // An empty session (opened, never used) has nothing to read or resume.
    const sessions = group.sessions.filter((s) => !currentIds.has(s.id) && s.messageCount !== 0)
    const isFolded = folded.has(group.id)
    rows.push({ kind: "group", group: group.id, label: group.label, count: sessions.length, folded: isFolded })
    if (!isFolded) for (const session of sessions) rows.push({ kind: "session", group: group.id, session })
  }
  return rows
}

/** `now`, `5m`, `3h`, `2d`, `4w`, then a date; seconds since the epoch in, as Hermes stores them. */
export function relativeAge(epochSeconds: number | undefined, nowMs: number): string {
  if (!epochSeconds) return ""
  const seconds = Math.max(0, nowMs / 1000 - epochSeconds)
  if (seconds < 60) return "now"
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)}d`
  if (seconds < 60 * 86_400) return `${Math.floor(seconds / (7 * 86_400))}w`
  return new Date(epochSeconds * 1000).toISOString().slice(0, 10)
}

/** A path under the home directory as `~/…`. */
export function tildePath(path: string, home: string): string {
  return home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path
}
