import { redactSecrets, sanitizeTerminalText } from "../../infrastructure/security/sanitize"
import { exec } from "../git/exec"

/** Processes the tree holds at most; a runaway fork loop must not turn the panel into a wall of rows. */
export const MAX_PROCESS_ROWS = 120

/**
 * `etime`, not `etimes`: macOS `ps` has no `etimes` keyword. The other columns and `-e -o` are
 * accepted by procps (Linux) and BSD `ps` (macOS) alike.
 */
export const PS_ARGV = ["ps", "-eo", "pid,ppid,etime,pcpu,rss,args"] as const

export interface ProcessRow {
  pid: number
  ppid: number
  elapsedS: number
  /** Percent of one CPU averaged over the process lifetime, as `ps` reports it. */
  cpu: number
  rssKb: number
  command: string
}

export interface ProcessNode extends ProcessRow {
  children: ProcessNode[]
}

const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 3600
const SECONDS_PER_DAY = 86_400

/** `[[dd-]hh:]mm:ss` as printed by `ps -o etime`. */
export function parseElapsed(text: string): number | undefined {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(text)
  if (!match) return undefined
  const [, days = "0", hours = "0", minutes, seconds] = match
  return (
    Number(days) * SECONDS_PER_DAY +
    Number(hours) * SECONDS_PER_HOUR +
    Number(minutes) * SECONDS_PER_MINUTE +
    Number(seconds)
  )
}

const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(.*)$/

/** Parses `ps -eo pid,ppid,etime,pcpu,rss,args`. The header and any line that does not fit the shape are skipped. */
export function parsePs(output: string): ProcessRow[] {
  const rows: ProcessRow[] = []
  for (const line of output.split("\n")) {
    const match = PS_LINE.exec(line)
    if (!match) continue
    const elapsedS = parseElapsed(match[3]!)
    const cpu = Number(match[4]!.replace(",", "."))
    if (elapsedS === undefined || !Number.isFinite(cpu)) continue
    rows.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      elapsedS,
      cpu,
      rssKb: Number(match[5]),
      // Command lines can carry escapes and credentials (tokens in flags or URLs).
      command: redactSecrets(sanitizeTerminalText(match[6]!)).trim(),
    })
  }
  return rows
}

export interface ProcessTree {
  /** Direct children of the root process, each with its own subtree. */
  roots: ProcessNode[]
  /** Descendants kept in the tree. */
  count: number
  /** Descendants beyond `MAX_PROCESS_ROWS` were dropped. */
  truncated: boolean
}

/** An exited child its parent has not reaped yet: it holds no resources and runs nothing. */
export const isZombie = (row: ProcessRow): boolean => row.command.endsWith("<defunct>")

/** The descendants of `rootPid`, as a tree ordered by pid (roughly start order). The root itself is not included. */
export function buildProcessTree(rows: ProcessRow[], rootPid: number, limit = MAX_PROCESS_ROWS): ProcessTree {
  const byParent = new Map<number, ProcessRow[]>()
  for (const row of rows) {
    if (row.pid === row.ppid || isZombie(row)) continue
    const siblings = byParent.get(row.ppid)
    if (siblings) siblings.push(row)
    else byParent.set(row.ppid, [row])
  }
  const seen = new Set<number>([rootPid])
  let count = 0
  let truncated = false
  const grow = (pid: number): ProcessNode[] => {
    const nodes: ProcessNode[] = []
    for (const row of (byParent.get(pid) ?? []).sort((a, b) => a.pid - b.pid)) {
      // `seen` also breaks a cycle that pid reuse could create between two stale rows.
      if (seen.has(row.pid)) continue
      if (count >= limit) {
        truncated = true
        continue
      }
      seen.add(row.pid)
      count++
      nodes.push({ ...row, children: grow(row.pid) })
    }
    return nodes
  }
  return { roots: grow(rootPid), count, truncated }
}

export interface ProcessLine {
  node: ProcessNode
  depth: number
  /** This node is the last child of its parent. */
  last: boolean
  /** One entry per ancestor level: whether that ancestor has later siblings, i.e. a guide line continues. */
  guides: boolean[]
}

/** Depth-first display order with the information needed to draw tree guides. */
export function flattenProcessTree(roots: ProcessNode[]): ProcessLine[] {
  const lines: ProcessLine[] = []
  const walk = (nodes: ProcessNode[], guides: boolean[]) => {
    nodes.forEach((node, index) => {
      const last = index === nodes.length - 1
      lines.push({ node, depth: guides.length, last, guides })
      walk(node.children, [...guides, !last])
    })
  }
  walk(roots, [])
  return lines
}

const KB_PER_MB = 1024
const KB_PER_GB = 1024 * 1024

export function formatRss(kb: number): string {
  if (kb < KB_PER_MB) return `${kb}K`
  if (kb < KB_PER_GB) return `${Math.round(kb / KB_PER_MB)}M`
  return `${(kb / KB_PER_GB).toFixed(1)}G`
}

/** A hung `ps` must not leave the panel waiting; the next refresh tries again. */
const PS_TIMEOUT_MS = 5000

/** Runs `ps` and returns the gateway's descendants. Rejects when `ps` is missing or fails. */
export async function loadProcessTree(rootPid: number): Promise<ProcessTree> {
  const result = await exec([...PS_ARGV], process.cwd(), PS_TIMEOUT_MS)
  if (result.code !== 0) throw new Error(`ps exited with code ${result.code}`)
  return buildProcessTree(parsePs(result.stdout), rootPid)
}
