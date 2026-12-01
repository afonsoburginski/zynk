import { sanitizeTerminalText } from "../../infrastructure/security/sanitize"
import { exec, execOk } from "./exec"

export interface FileChange {
  path: string
  origPath?: string
  /** Index (staged) status letter, "." when unchanged. */
  staged: string
  /** Worktree status letter, "." when unchanged. */
  unstaged: string
  untracked: boolean
  conflicted: boolean
}

export interface RepoStatus {
  root: string
  branch: string
  upstream?: string
  ahead: number
  behind: number
  files: FileChange[]
}

export async function repoRoot(cwd: string): Promise<string | null> {
  const r = await exec(["git", "rev-parse", "--show-toplevel"], cwd)
  return r.code === 0 ? r.stdout.trim() : null
}

/**
 * Parses `git status --porcelain=v2 --branch -z`. Names come from the repository and may carry escape
 * sequences; a path stripped of control characters only fails its git command, it cannot spoof the UI.
 */
export function parseStatus(out: string, root: string): RepoStatus {
  const status: RepoStatus = { root, branch: "(detached)", ahead: 0, behind: 0, files: [] }
  const parts = out.split("\0")
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]!
    if (!entry) continue
    if (entry.startsWith("# branch.head ")) status.branch = sanitizeTerminalText(entry.slice(14))
    else if (entry.startsWith("# branch.upstream ")) status.upstream = sanitizeTerminalText(entry.slice(18))
    else if (entry.startsWith("# branch.ab ")) {
      const m = /\+(\d+) -(\d+)/.exec(entry)
      if (m) {
        status.ahead = Number(m[1])
        status.behind = Number(m[2])
      }
    } else if (entry.startsWith("1 ") || entry.startsWith("2 ")) {
      const fields = entry.split(" ")
      const xy = fields[1]!
      const isRename = entry.startsWith("2 ")
      const path = sanitizeTerminalText(fields.slice(isRename ? 9 : 8).join(" "))
      const change: FileChange = {
        path,
        staged: xy[0]!,
        unstaged: xy[1]!,
        untracked: false,
        conflicted: false,
      }
      if (isRename) change.origPath = sanitizeTerminalText(parts[++i] ?? "")
      status.files.push(change)
    } else if (entry.startsWith("u ")) {
      const fields = entry.split(" ")
      status.files.push({
        path: sanitizeTerminalText(fields.slice(10).join(" ")),
        staged: "U",
        unstaged: "U",
        untracked: false,
        conflicted: true,
      })
    } else if (entry.startsWith("? ")) {
      status.files.push({
        path: sanitizeTerminalText(entry.slice(2)),
        staged: ".",
        unstaged: "?",
        untracked: true,
        conflicted: false,
      })
    }
  }
  return status
}

export async function repoStatus(root: string): Promise<RepoStatus> {
  const out = await execOk(
    ["git", "status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"],
    root,
  )
  return parseStatus(out, root)
}

const MAX_DIFF_LINES = 4000

/** Unified diff of one file: staged, unstaged, or the whole file for an untracked one. */
export async function fileDiff(root: string, file: FileChange, staged: boolean): Promise<string[]> {
  const argv = file.untracked
    ? ["git", "diff", "--no-color", "--no-index", "--", "/dev/null", file.path]
    : ["git", "diff", "--no-color", ...(staged ? ["--cached"] : []), "--", file.path]
  // --no-index exits 1 when files differ; that is the normal case here.
  const r = await exec(argv, root)
  if (r.code > 1) throw new Error(sanitizeTerminalText(r.stderr).trim() || `git diff exited ${r.code}`)
  const lines = sanitizeTerminalText(r.stdout).split("\n")
  return lines.length > MAX_DIFF_LINES
    ? [...lines.slice(0, MAX_DIFF_LINES), `… ${lines.length - MAX_DIFF_LINES} more lines`]
    : lines
}

export const stage = (root: string, path: string) => execOk(["git", "add", "--", path], root)
export const unstage = (root: string, path: string) =>
  execOk(["git", "restore", "--staged", "--", path], root)
export const stageAll = (root: string) => execOk(["git", "add", "--all"], root)
export const commit = (root: string, message: string) => execOk(["git", "commit", "-m", message], root)
export const push = (root: string) => execOk(["git", "push"], root, 120_000)

export async function recentCommits(
  root: string,
  n = 8,
): Promise<{ sha: string; subject: string; when: string }[]> {
  const r = await exec(["git", "log", `-n${n}`, "--pretty=format:%h%x09%cr%x09%s"], root)
  if (r.code !== 0) return []
  return r.stdout
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [sha, when, ...rest] = l.split("\t")
      return { sha: sha!, when: when!, subject: sanitizeTerminalText(rest.join("\t")) }
    })
}

export function reviewPrompt(status: RepoStatus): string {
  const files = status.files.map((f) => `- ${f.path}`).join("\n")
  return `Review the uncommitted changes in this repository (run \`git diff HEAD\` and \`git status\`). Look for bugs, missing tests, security issues and leftover debug code. Report findings by file with line references, most severe first; do not change files.\n\nChanged files:\n${files}`
}
