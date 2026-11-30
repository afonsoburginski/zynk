import { sanitizeTerminalText } from "../../infrastructure/security/sanitize"
import type { FileChange } from "../git/git"

/** Files the tree holds at most; more would slow the scan and the render for no gain in a 30-column panel. */
export const MAX_FILE_ENTRIES = 2000

export type FileStatus = "modified" | "added" | "deleted" | "untracked" | "conflicted"

export interface TreeNode {
  name: string
  /** Path relative to the session directory, with `/` separators. */
  path: string
  kind: "dir" | "file"
  children: TreeNode[]
  /** Files only. */
  status?: FileStatus
  /** Directories only: changed files anywhere below. */
  changed: number
}

export interface FileTree {
  root: TreeNode
  files: number
  /** More files exist than the tree holds. */
  truncated: boolean
}

/** Maps a `git status` entry to the one status the tree shows. */
export function statusOfChange(change: FileChange): FileStatus {
  if (change.conflicted) return "conflicted"
  if (change.untracked) return "untracked"
  const letters = `${change.staged}${change.unstaged}`
  if (letters.includes("D")) return "deleted"
  if (letters.includes("A")) return "added"
  return "modified"
}

/**
 * `git status` reports paths from the repository root even when run in a subdirectory, while the
 * tree is rooted at the session directory. `prefix` is `git rev-parse --show-prefix` (the session
 * directory inside the repository, with a trailing slash, empty at the root); entries outside it
 * are dropped.
 */
export function statusesFromChanges(changes: FileChange[], prefix: string): Map<string, FileStatus> {
  const statuses = new Map<string, FileStatus>()
  for (const change of changes) {
    if (!change.path.startsWith(prefix)) continue
    statuses.set(change.path.slice(prefix.length), statusOfChange(change))
  }
  return statuses
}

/** Names that survive sanitising unchanged; anything else could carry terminal escapes into the panel. */
export const isDisplaySafe = (path: string): boolean => sanitizeTerminalText(path) === path

const byKindThenName = (a: TreeNode, b: TreeNode): number =>
  a.kind !== b.kind ? (a.kind === "dir" ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0

function sortAndCount(node: TreeNode): number {
  node.children.sort(byKindThenName)
  node.changed = node.children.reduce(
    (sum, child) => sum + (child.kind === "dir" ? sortAndCount(child) : child.status ? 1 : 0),
    0,
  )
  return node.changed
}

/**
 * Builds the tree from relative file paths. Changed files are kept first when the limit cuts the
 * list, so what the agent touched is never the part that falls off.
 */
export function buildFileTree(
  paths: Iterable<string>,
  statuses: ReadonlyMap<string, FileStatus>,
  limit = MAX_FILE_ENTRIES,
): FileTree {
  const unique = new Set<string>()
  for (const path of paths) if (path && isDisplaySafe(path)) unique.add(path)
  for (const path of statuses.keys()) if (isDisplaySafe(path)) unique.add(path)

  const ordered = [...unique].sort((a, b) => Number(statuses.has(b)) - Number(statuses.has(a)))
  const kept = ordered.slice(0, limit)

  const root: TreeNode = { name: "", path: "", kind: "dir", children: [], changed: 0 }
  const dirs = new Map<string, TreeNode>([["", root]])
  for (const path of kept) {
    const segments = path.split("/")
    let parent = root
    for (let i = 0; i < segments.length - 1; i++) {
      const dirPath = segments.slice(0, i + 1).join("/")
      let dir = dirs.get(dirPath)
      if (!dir) {
        dir = { name: segments[i]!, path: dirPath, kind: "dir", children: [], changed: 0 }
        dirs.set(dirPath, dir)
        parent.children.push(dir)
      }
      parent = dir
    }
    parent.children.push({
      name: segments[segments.length - 1]!,
      path,
      kind: "file",
      children: [],
      status: statuses.get(path),
      changed: 0,
    })
  }
  sortAndCount(root)
  return { root, files: kept.length, truncated: ordered.length > kept.length }
}

export interface FileRow {
  node: TreeNode
  depth: number
  /** Directories only. */
  open: boolean
}

/** Visible rows in display order; a directory's children appear only while it is in `expanded`. */
export function flattenTree(root: TreeNode, expanded: ReadonlySet<string>): FileRow[] {
  const rows: FileRow[] = []
  const walk = (node: TreeNode, depth: number) => {
    for (const child of node.children) {
      const open = child.kind === "dir" && expanded.has(child.path)
      rows.push({ node: child, depth, open })
      if (open) walk(child, depth + 1)
    }
  }
  walk(root, 0)
  return rows
}

/** Directories to open on first load: the ones holding changed files, so the agent's edits show. */
export function dirsWithChanges(root: TreeNode): Set<string> {
  const open = new Set<string>()
  const walk = (node: TreeNode) => {
    for (const child of node.children) {
      if (child.kind !== "dir" || child.changed === 0) continue
      open.add(child.path)
      walk(child)
    }
  }
  walk(root)
  return open
}

/** Parent directory path of a node, or "" for top-level entries. */
export function parentPath(path: string): string {
  const slash = path.lastIndexOf("/")
  return slash < 0 ? "" : path.slice(0, slash)
}

/** The text the composer receives for a file. Paths with spaces are quoted so the mention stays whole. */
export function mentionFor(path: string): string {
  return /\s/.test(path) ? `@"${path}"` : `@${path}`
}
