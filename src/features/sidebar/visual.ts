import type { FileStatus, TreeNode } from "./file-tree"

/** Cells of a gauge: filled, then empty. Any non-zero share shows at least one filled cell, and only a full one fills it. */
export function meterCells(fraction: number, width: number): { filled: number; empty: number } {
  const cells = Math.max(0, Math.floor(width))
  const share = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0
  let filled = Math.round(share * cells)
  if (share > 0 && filled === 0) filled = 1
  if (share < 1 && filled === cells && cells > 0) filled = cells - 1
  return { filled, empty: cells - filled }
}

export type StatusCounts = Record<FileStatus, number>

/** Changed files below `root`, by status. */
export function countStatuses(root: TreeNode): StatusCounts {
  const counts: StatusCounts = { modified: 0, added: 0, deleted: 0, untracked: 0, conflicted: 0 }
  const walk = (node: TreeNode) => {
    if (node.kind === "file") {
      if (node.status) counts[node.status]++
      return
    }
    if (node.changed > 0) for (const child of node.children) walk(child)
  }
  walk(root)
  return counts
}

/** A quoted absolute path (spaces allowed inside the quotes), or a bare one up to the next space. */
const QUOTED_PATH = /(["'])(\/[^"']*)\1/g
const BARE_PATH = /(^|\s)(\/[^\s"']+)/g

const lastSegment = (path: string): string => path.replace(/\/+$/, "").split("/").pop() || path

/**
 * A command line for a narrow column: every absolute path argument (quoted or not) becomes its
 * last segment, so `/home/me/.local/bin/memo mcp -p "/home/me/proj"` reads `memo mcp -p "proj"`.
 */
export function compactCommand(command: string): string {
  return command
    .replace(QUOTED_PATH, (_, quote: string, path: string) => `${quote}${lastSegment(path)}${quote}`)
    .replace(BARE_PATH, (_, lead: string, path: string) => `${lead}${lastSegment(path)}`)
}

const CENTS = 100
/** Below one cent a two-decimal cost would read "$0.00"; it is shown as a bound instead. */
const MIN_SHOWN_USD = 0.01

export function formatCostUsd(usd: number): string {
  if (usd > 0 && usd < MIN_SHOWN_USD) return `<$${MIN_SHOWN_USD.toFixed(2)}`
  return `$${(Math.round(usd * CENTS) / CENTS).toFixed(2)}`
}

/** Compact clock for a tile: `42s`, `3m12s`, `1h05m`. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s}s`
  const minutes = Math.floor(s / 60)
  if (minutes < 60) return `${minutes}m${String(s % 60).padStart(2, "0")}s`
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m`
}

/** Splits `width` columns into `count` columns, the remainder going to the first ones. */
export function splitColumns(width: number, count: number): number[] {
  if (count <= 0) return []
  const base = Math.floor(Math.max(0, width) / count)
  const extra = Math.max(0, width) - base * count
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0))
}
