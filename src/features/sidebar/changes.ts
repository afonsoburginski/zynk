import { isAbsolute, join, resolve } from "node:path"
import type { ConversationState } from "../conversation/store"
import { exec } from "../git/exec"
import { repoRoot, repoStatus, type FileChange } from "../git/git"
import { sanitizeTerminalText } from "../../infrastructure/security/sanitize"
import { statusOfChange, type FileStatus } from "./file-tree"

/** A hung `git diff` must not hold the panel; the next refresh tries again. */
const NUMSTAT_TIMEOUT_MS = 10_000

/** Tool arguments that name the file a write tool changed. */
const PATH_ARGS = ["path", "file_path", "filepath", "filename", "target"] as const

/** Statuses listed first: a conflict blocks everything else. */
const STATUS_ORDER: readonly FileStatus[] = ["conflicted", "modified", "added", "deleted", "untracked"]

export interface ChangedFile {
  /** Relative to the repository root, as git prints it. */
  path: string
  absolute: string
  status: FileStatus
  /** Line counts from `git diff --numstat HEAD`; undefined for untracked and binary files. */
  added?: number
  removed?: number
  /** This session's agent or one of its subagents wrote the file. */
  bySession: boolean
}

export interface ChangesSnapshot {
  root: string
  branch: string
  upstream?: string
  ahead: number
  behind: number
  files: ChangedFile[]
  added: number
  removed: number
}

/** `git diff --numstat -z`: `added\tremoved\tpath\0`, or `added\tremoved\t\0old\0new\0` for a rename. */
export function parseNumstat(out: string): Map<string, { added?: number; removed?: number }> {
  const counts = new Map<string, { added?: number; removed?: number }>()
  const parts = out.split("\0")
  for (let i = 0; i < parts.length; i++) {
    const fields = parts[i]!.split("\t")
    if (fields.length < 3) continue
    // Binary files report "-" for both counts.
    const added = fields[0] === "-" ? undefined : Number(fields[0])
    const removed = fields[1] === "-" ? undefined : Number(fields[1])
    let path = fields.slice(2).join("\t")
    if (!path) {
      i += 2
      path = parts[i] ?? ""
    }
    if (path) counts.set(sanitizeTerminalText(path), { added, removed })
  }
  return counts
}

/** Absolute paths this session wrote: write tools that produced a diff, and files subagents reported. */
export function sessionTouchedPaths(state: ConversationState, cwd: string): Set<string> {
  const touched = new Set<string>()
  const add = (path: unknown) => {
    if (typeof path === "string" && path) touched.add(isAbsolute(path) ? path : resolve(cwd, path))
  }
  for (const item of state.items) {
    if (item.kind !== "tool" || !item.inlineDiff || !item.args) continue
    for (const key of PATH_ARGS) add(item.args[key])
  }
  for (const child of Object.values(state.subagents)) for (const path of child.filesWritten) add(path)
  return touched
}

const byStatusThenPath = (a: ChangedFile, b: ChangedFile) =>
  STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
  (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)

/** The repository's changes against HEAD, or null outside a repository. */
export async function loadChanges(
  cwd: string,
  touched: ReadonlySet<string>,
): Promise<ChangesSnapshot | null> {
  const root = await repoRoot(cwd)
  if (!root) return null
  const [status, numstat] = await Promise.all([
    repoStatus(root),
    // A repository without commits has no HEAD to diff against: counts are then simply absent.
    exec(["git", "diff", "--numstat", "-z", "HEAD"], root, NUMSTAT_TIMEOUT_MS).then((r) =>
      r.code === 0 ? parseNumstat(r.stdout) : new Map<string, { added?: number; removed?: number }>(),
    ),
  ])
  const files = status.files.map((change: FileChange): ChangedFile => {
    const absolute = join(root, change.path)
    const counts = numstat.get(change.path)
    return {
      path: change.path,
      absolute,
      status: statusOfChange(change),
      added: counts?.added,
      removed: counts?.removed,
      bySession: touched.has(absolute),
    }
  })
  files.sort(byStatusThenPath)
  return {
    root,
    branch: status.branch,
    upstream: status.upstream,
    ahead: status.ahead,
    behind: status.behind,
    files,
    added: files.reduce((sum, f) => sum + (f.added ?? 0), 0),
    removed: files.reduce((sum, f) => sum + (f.removed ?? 0), 0),
  }
}
