/**
 * Layered DAG layout drawn with box characters: columns by longest path from the roots, rows by
 * parent barycenter, and one connector bus per connected group between neighbouring columns.
 * Edges that skip a column are not drawn (the node detail still lists them).
 */

export type NodeStatus = "running" | "done" | "failed" | "pending" | "incomplete" | "cancelled" | "skipped"

export interface GraphNode {
  id: string
  label: string
  status: NodeStatus
  /** Short text set into the top border, e.g. a duration. */
  meta?: string
}

export interface GraphEdge {
  from: string
  to: string
}

export type Paint = "border" | "text" | "edge" | "selected" | NodeStatus

export interface Cell {
  ch: string
  paint: Paint
}

export interface GraphCanvas {
  rows: Cell[][]
  width: number
  height: number
  /** Box position of each node, for scrolling the selection into view. */
  boxes: Map<string, { x: number; y: number }>
}

const SLOT = 4
const GAP = 6
const U = 1
const D = 2
const L = 4
const R = 8
const JOIN: Record<number, string> = {
  [U | D]: "│",
  [L | R]: "─",
  [D | R]: "┌",
  [D | L]: "┐",
  [U | R]: "└",
  [U | L]: "┘",
  [U | D | R]: "├",
  [U | D | L]: "┤",
  [L | R | D]: "┬",
  [L | R | U]: "┴",
  [U | D | L | R]: "┼",
  [U]: "│",
  [D]: "│",
  [L]: "─",
  [R]: "─",
}

export const STATUS_GLYPH: Record<NodeStatus, string> = {
  running: "◇",
  done: "✓",
  failed: "✗",
  pending: "○",
  incomplete: "–",
  cancelled: "–",
  skipped: "↷",
}

export function assignColumns(nodes: GraphNode[], edges: GraphEdge[]): Map<string, number> {
  const ids = new Set(nodes.map((n) => n.id))
  const parents = new Map<string, string[]>()
  for (const e of edges)
    if (ids.has(e.from) && ids.has(e.to)) parents.set(e.to, [...(parents.get(e.to) ?? []), e.from])
  const col = new Map<string, number>()
  const visiting = new Set<string>()
  const depth = (id: string): number => {
    const known = col.get(id)
    if (known !== undefined) return known
    if (visiting.has(id)) return 0 // cycle guard: a cycle is drawn flat instead of looping
    visiting.add(id)
    const ps = parents.get(id) ?? []
    const d = ps.length ? Math.max(...ps.map(depth)) + 1 : 0
    visiting.delete(id)
    col.set(id, d)
    return d
  }
  for (const n of nodes) depth(n.id)
  return col
}

export function layoutGraph(nodes: GraphNode[], edges: GraphEdge[], boxWidth = 24): GraphCanvas {
  const colOf = assignColumns(nodes, edges)
  const columns: GraphNode[][] = []
  for (const n of nodes) (columns[colOf.get(n.id)!] ??= []).push(n)
  const rowOf = new Map<string, number>()
  columns.forEach((list, c) => {
    if (c > 0) {
      const bary = (n: GraphNode) => {
        const ps = edges.filter((e) => e.to === n.id && rowOf.has(e.from)).map((e) => rowOf.get(e.from)!)
        return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : Number.MAX_SAFE_INTEGER
      }
      list.sort((a, b) => bary(a) - bary(b))
    }
    list.forEach((n, i) => rowOf.set(n.id, i))
  })

  const tallest = Math.max(1, ...columns.map((c) => c?.length ?? 0))
  const height = tallest * SLOT - 1
  const width = Math.max(1, columns.length * boxWidth + Math.max(0, columns.length - 1) * GAP)
  const rows: Cell[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, (): Cell => ({ ch: " ", paint: "edge" })),
  )
  const masks: number[][] = Array.from({ length: height }, () => new Array(width).fill(0))
  const put = (x: number, y: number, ch: string, paint: Paint) => {
    if (y >= 0 && y < height && x >= 0 && x < width) rows[y]![x] = { ch, paint }
  }
  const or = (y: number, x: number, m: number) => {
    const row = masks[y]
    if (row && x >= 0 && x < width) row[x] = (row[x] ?? 0) | m
  }
  const boxes = new Map<string, { x: number; y: number }>()
  const xOf = (c: number) => c * (boxWidth + GAP)
  const centerY = (id: string) => rowOf.get(id)! * SLOT + 1

  columns.forEach((list, c) =>
    list.forEach((n) => {
      const x = xOf(c)
      const y = rowOf.get(n.id)! * SLOT
      boxes.set(n.id, { x, y })
      const meta = n.meta ? ` ${n.meta} ` : ""
      const top = `╭${"─".repeat(Math.max(0, boxWidth - 2 - meta.length - 1))}${meta}─╮`.slice(0, boxWidth)
      const inner = boxWidth - 4
      let label = `${STATUS_GLYPH[n.status]} ${n.label.replace(/\s+/g, " ")}`
      if (label.length > inner) label = `${label.slice(0, inner - 1)}…`
      ;[...top].forEach((ch, i) =>
        put(x + i, y, ch, ch === "─" || ch === "╭" || ch === "╮" ? "border" : "text"),
      )
      put(x, y + 1, "│", "border")
      ;[...label.padEnd(inner + 1)].forEach((ch, i) => put(x + 2 + i, y + 1, ch, i === 0 ? n.status : "text"))
      put(x + boxWidth - 1, y + 1, "│", "border")
      ;[...`╰${"─".repeat(boxWidth - 2)}╯`].forEach((ch, i) => put(x + i, y + 2, ch, "border"))
    }),
  )

  // Connectors: per neighbouring column pair, union-find the bipartite edges into buses.
  for (let c = 0; c + 1 < columns.length; c++) {
    const left = new Set((columns[c] ?? []).map((n) => n.id))
    const right = new Set((columns[c + 1] ?? []).map((n) => n.id))
    const pairs = edges.filter((e) => left.has(e.from) && right.has(e.to))
    if (!pairs.length) continue
    const parent = new Map<string, string>()
    const find = (a: string): string => {
      const p = parent.get(a) ?? a
      if (p === a) return a
      const r = find(p)
      parent.set(a, r)
      return r
    }
    for (const e of pairs) parent.set(find(e.from), find(e.to))
    const groups = new Map<string, { from: Set<string>; to: Set<string> }>()
    for (const e of pairs) {
      const g = groups.get(find(e.from)) ?? { from: new Set(), to: new Set() }
      g.from.add(e.from)
      g.to.add(e.to)
      groups.set(find(e.from), g)
    }
    const x0 = xOf(c) + boxWidth
    const bus = x0 + Math.floor(GAP / 2) - 1
    for (const g of groups.values()) {
      const ys = [...g.from, ...g.to].map(centerY)
      const y1 = Math.min(...ys)
      const y2 = Math.max(...ys)
      for (let y = y1; y <= y2; y++) {
        if (y > y1) or(y, bus, U)
        if (y < y2) or(y, bus, D)
      }
      for (const id of g.from) {
        const y = centerY(id)
        for (let x = x0; x < bus; x++) or(y, x, L | R)
        or(y, bus, L)
      }
      for (const id of g.to) {
        const y = centerY(id)
        or(y, bus, R)
        for (let x = bus + 1; x < x0 + GAP; x++) or(y, x, L | R)
      }
    }
    for (let y = 0; y < height; y++)
      for (let x = x0; x < x0 + GAP; x++) {
        const m = masks[y]?.[x] ?? 0
        if (m) put(x, y, JOIN[m] ?? "┼", "edge")
      }
    for (const id of right) {
      if (pairs.some((e) => e.to === id)) put(x0 + GAP - 1, centerY(id), "▸", "edge")
    }
  }
  return { rows, width, height, boxes }
}

/** Horizontal offset that keeps `focus` visible inside a viewport `view` cells wide. */
export function scrollFor(
  canvas: GraphCanvas,
  focus: string | undefined,
  view: number,
  boxWidth = 24,
): number {
  if (canvas.width <= view || !focus) return 0
  const box = canvas.boxes.get(focus)
  if (!box) return 0
  const max = canvas.width - view
  return Math.max(0, Math.min(max, box.x + boxWidth - view + GAP))
}
