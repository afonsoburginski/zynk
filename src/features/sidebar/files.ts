import { readdir } from "node:fs/promises"
import { join } from "node:path"
import { exec } from "../git/exec"
import { repoStatus } from "../git/git"
import {
  MAX_FILE_ENTRIES,
  buildFileTree,
  isDisplaySafe,
  statusesFromChanges,
  type FileStatus,
  type FileTree,
} from "./file-tree"

/** Directories the non-git walk never enters: dependency and VCS folders hold thousands of files nobody browses. */
export const WALK_SKIPPED_DIRS: ReadonlySet<string> = new Set(["node_modules", ".git"])

/** Depth the non-git walk descends to; it is breadth-first, so shallow files always make the cut. */
export const MAX_WALK_DEPTH = 6

/** A listing that has not finished by then is abandoned; the tree must never hold the UI hostage. */
const GIT_LIST_TIMEOUT_MS = 15_000

export interface FileSnapshot extends FileTree {
  /** The directory is inside a git repository, so statuses are real; otherwise it is a plain walk. */
  git: boolean
  /** Something the user should know about the listing, e.g. that `git status` failed. */
  note?: string
}

interface PathList {
  paths: string[]
  /** The listing stopped at the limit; more paths exist. */
  more: boolean
}

/**
 * Streams NUL-separated paths from a git command and stops it as soon as `limit` are read, so a
 * monorepo with hundreds of thousands of files costs the same as a small one.
 */
async function readGitPaths(argv: string[], cwd: string, limit: number): Promise<PathList> {
  const proc = Bun.spawn(argv, {
    cwd,
    stdout: "pipe",
    stderr: "ignore",
    stdin: "ignore",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  })
  const timer = setTimeout(() => proc.kill(), GIT_LIST_TIMEOUT_MS)
  const paths: string[] = []
  const decoder = new TextDecoder()
  let pending = ""
  let more = false
  const reader = proc.stdout.getReader()
  try {
    reading: while (true) {
      const { value, done } = await reader.read()
      if (done) break
      pending += decoder.decode(value, { stream: true })
      const parts = pending.split("\0")
      pending = parts.pop() ?? ""
      for (const part of parts) {
        if (!part) continue
        if (paths.length >= limit) {
          more = true
          break reading
        }
        paths.push(part)
      }
    }
    if (!more && pending) {
      if (paths.length >= limit) more = true
      else paths.push(pending)
    }
  } finally {
    clearTimeout(timer)
    if (more) proc.kill()
    await reader.cancel().catch(() => {})
  }
  await proc.exited
  return { paths, more }
}

/** The session directory's position inside its repository (`sub/dir/`, "" at the root), or null outside one. */
async function gitPrefix(cwd: string): Promise<string | null> {
  try {
    const r = await exec(["git", "rev-parse", "--show-prefix"], cwd)
    return r.code === 0 ? r.stdout.trim() : null
  } catch {
    return null
  }
}

async function loadGitFiles(cwd: string, prefix: string, limit: number): Promise<FileSnapshot> {
  const [tracked, untracked, status] = await Promise.all([
    readGitPaths(["git", "ls-files", "-z"], cwd, limit),
    readGitPaths(["git", "ls-files", "-z", "--others", "--exclude-standard"], cwd, limit),
    repoStatus(cwd).then(
      (s) => ({ statuses: statusesFromChanges(s.files, prefix), failed: false }),
      () => ({ statuses: new Map<string, FileStatus>(), failed: true }),
    ),
  ])
  // Untracked files are known from the second listing even if `git status` failed.
  const statuses = new Map(status.statuses)
  for (const path of untracked.paths) if (!statuses.has(path)) statuses.set(path, "untracked")
  const tree = buildFileTree([...tracked.paths, ...untracked.paths], statuses, limit)
  return {
    ...tree,
    truncated: tree.truncated || tracked.more || untracked.more,
    git: true,
    note: status.failed ? "git status failed: change markers may be missing" : undefined,
  }
}

/** Breadth-first walk of a directory that is not a repository. Symlinks are listed, never followed. */
async function walkFiles(cwd: string, limit: number): Promise<PathList> {
  const paths: string[] = []
  let tooDeep = false
  let level = [""]
  for (let depth = 0; level.length > 0 && paths.length < limit; depth++) {
    const next: string[] = []
    for (const dir of level) {
      const entries = await readdir(join(cwd, dir), { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        const path = dir ? `${dir}/${entry.name}` : entry.name
        if (entry.isDirectory()) {
          if (WALK_SKIPPED_DIRS.has(entry.name)) continue
          if (depth + 1 >= MAX_WALK_DEPTH) tooDeep = true
          else next.push(path)
        } else if (paths.length < limit && isDisplaySafe(path)) {
          paths.push(path)
        }
      }
      if (paths.length >= limit) break
    }
    level = next
  }
  return { paths, more: tooDeep || paths.length >= limit }
}

/**
 * The session directory as a file tree. Inside a git repository it lists tracked files plus
 * untracked files that are not ignored, with change markers from `git status`; elsewhere it walks
 * the directory with a depth and entry bound.
 */
export async function loadFileSnapshot(cwd: string, limit = MAX_FILE_ENTRIES): Promise<FileSnapshot> {
  const prefix = await gitPrefix(cwd)
  if (prefix !== null) return loadGitFiles(cwd, prefix, limit)
  const walked = await walkFiles(cwd, limit)
  const tree = buildFileTree(walked.paths, new Map(), limit)
  return { ...tree, truncated: tree.truncated || walked.more, git: false }
}
