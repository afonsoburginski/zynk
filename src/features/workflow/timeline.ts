import type { ConversationState, ToolItem, TranscriptItem } from "../conversation/store"

/** `ended`: a later prompt started, but the runtime never reported how this turn finished. */
export type StepState = "running" | "done" | "unfinished" | "failed" | "interrupted" | "ended"

export interface TurnStep {
  id: string
  prompt: string
  state: StepState
  tools: ToolItem[]
  durationS?: number
  outputTokens?: number
}

/**
 * Groups the transcript into turns: the user prompt, every tool the runtime reported for it, and
 * how it ended. Built only from runtime events already in state; nothing is estimated.
 */
export function buildTimeline(state: ConversationState): TurnStep[] {
  const turns: TurnStep[] = []
  let current: TurnStep | undefined
  for (const item of state.items as TranscriptItem[]) {
    if (item.kind === "user") {
      if (item.queued && current) continue
      current = { id: item.id, prompt: item.text, state: "running", tools: [] }
      turns.push(current)
    } else if (item.kind === "tool" && current) {
      current.tools.push(item)
    } else if (item.kind === "turn" && current) {
      current.state = item.status === "complete" ? "done" : item.status === "error" ? "failed" : "interrupted"
      current.durationS = item.durationS
      current.outputTokens = item.outputTokens
      if (current.state === "done" && current.tools.some((t) => t.state === "unfinished"))
        current.state = "unfinished"
      current = undefined
    }
  }
  // A turn with no completion item: only the newest one can still be running, and only while the
  // runtime has a turn active. An older one ended, but its outcome was never reported.
  turns.forEach((turn, i) => {
    if (turn.state !== "running") return
    const isLast = i === turns.length - 1
    if (isLast && state.phase !== "idle") return
    turn.state = turn.tools.some((t) => t.state === "unfinished" || t.state === "running")
      ? "unfinished"
      : isLast
        ? "unfinished"
        : "ended"
  })
  return turns
}

export interface SubagentNode {
  id: string
  parentId?: string
  depth: number
  goal: string
  status: string
  model?: string
  toolCount?: number
  lastTool?: string
  /** Epoch seconds. */
  startedAt?: number
  /** Only when the runtime reported it (completed subagents in saved spawn trees). */
  durationS?: number
  outputTokens?: number
  apiCalls?: number
}

/** Accepts epoch seconds or milliseconds (spawn trees store ms, live snapshots seconds). */
export function toEpochSeconds(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined
  return value > 1e12 ? value / 1000 : value
}

export interface GanttBar {
  id: string
  /** Cell offset of the start within the track. */
  offset: number
  /** Cells covered; 0 means the end is unknown and only the start is marked. */
  length: number
  running: boolean
}

export interface GanttLayout {
  bars: GanttBar[]
  spanS: number
}

export const isRunning = (status: string) => status === "running" || status === "queued"

/**
 * Lays subagents on a shared time axis. A bar spans a reported duration, or for a running agent
 * the time elapsed until `now`; anything else gets a start marker only, never a guessed length.
 */
export function layoutGantt(nodes: SubagentNode[], now: number, width: number): GanttLayout {
  const starts = nodes.map((n) => n.startedAt).filter((v): v is number => v !== undefined)
  if (!starts.length || width <= 0) return { bars: [], spanS: 0 }
  const t0 = Math.min(...starts)
  const ends = nodes.map((n) => {
    if (n.startedAt === undefined) return undefined
    if (n.durationS !== undefined) return n.startedAt + n.durationS
    if (isRunning(n.status)) return now
    return undefined
  })
  const t1 = Math.max(t0 + 1, ...ends.filter((v): v is number => v !== undefined), ...starts)
  const spanS = t1 - t0
  const scale = (width - 1) / spanS
  const bars = nodes.flatMap((n, i): GanttBar[] => {
    if (n.startedAt === undefined) return []
    const offset = Math.round((n.startedAt - t0) * scale)
    const end = ends[i]
    const length = end === undefined ? 0 : Math.max(1, Math.round((end - n.startedAt) * scale))
    return [{ id: n.id, offset, length: Math.min(length, width - offset), running: isRunning(n.status) }]
  })
  return { bars, spanS }
}

export function summarizePlan(todos: ConversationState["todos"]): {
  done: number
  total: number
  active?: string
} {
  return {
    done: todos.filter((t) => t.status === "completed").length,
    total: todos.length,
    active: todos.find((t) => t.status === "in_progress")?.content,
  }
}

const TOOL_STATUS: Record<ToolItem["state"], string> = {
  running: "running",
  done: "completed",
  unfinished: "incomplete",
}

/** Tool calls as Gantt nodes: bars use measured start and the reported duration, never a guess. */
export function toolNodes(tools: ToolItem[]): SubagentNode[] {
  return tools.map((t) => ({
    id: t.id,
    depth: 0,
    goal: t.label ?? t.preview ?? t.name,
    status: TOOL_STATUS[t.state],
    startedAt: toEpochSeconds(t.startedAt),
    durationS: t.durationS,
  }))
}

/** Orders nodes depth-first so children sit under their parent. */
export function orderAgents(nodes: SubagentNode[]): SubagentNode[] {
  const byParent = new Map<string | undefined, SubagentNode[]>()
  const ids = new Set(nodes.map((n) => n.id))
  for (const n of nodes) {
    const key = n.parentId && ids.has(n.parentId) ? n.parentId : undefined
    byParent.set(key, [...(byParent.get(key) ?? []), n])
  }
  const out: SubagentNode[] = []
  const walk = (parent: string | undefined, depth: number) => {
    for (const n of (byParent.get(parent) ?? []).sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))) {
      out.push({ ...n, depth })
      walk(n.id, depth + 1)
    }
  }
  walk(undefined, 0)
  return out
}

export type Row =
  | { kind: "header"; key: string; title: string; meta?: string }
  | { kind: "todo"; key: string; todo: ConversationState["todos"][number] }
  | { kind: "turn"; key: string; turn: TurnStep; expanded: boolean }
  | { kind: "tool"; key: string; tool: ToolItem; turn: TurnStep; last: boolean }
  | { kind: "agent"; key: string; node: SubagentNode; last: boolean }

/**
 * Flat, navigable rows for the workflow list. Turns expand to their actions; the newest turn starts
 * expanded. Headers are not selectable.
 */
export function buildRows(
  state: ConversationState,
  agents: SubagentNode[] | null,
  expanded: ReadonlySet<string>,
  agentsMeta?: string,
): Row[] {
  const rows: Row[] = []
  const plan = summarizePlan(state.todos)
  if (plan.total) {
    rows.push({ kind: "header", key: "h-plan", title: "Plan", meta: `${plan.done}/${plan.total} completed` })
    for (const todo of state.todos) rows.push({ kind: "todo", key: `todo-${todo.id}`, todo })
  }
  const timeline = buildTimeline(state)
  const completed = timeline.filter((t) => t.state === "done").length
  rows.push({
    kind: "header",
    key: "h-turns",
    title: "Turns",
    meta: timeline.length ? `${timeline.length} turns · ${completed} completed` : undefined,
  })
  timeline.forEach((turn, i) => {
    const open = expanded.has(turn.id) || (i === timeline.length - 1 && !expanded.has(`-${turn.id}`))
    rows.push({ kind: "turn", key: turn.id, turn, expanded: open })
    if (open)
      turn.tools.forEach((tool, j) =>
        rows.push({ kind: "tool", key: tool.id, tool, turn, last: j === turn.tools.length - 1 }),
      )
  })
  if (agents) {
    rows.push({ kind: "header", key: "h-agents", title: "Agents", meta: agentsMeta })
    const ordered = orderAgents(agents)
    ordered.forEach((node, i) => {
      const last = !ordered.slice(i + 1).some((m) => m.depth === node.depth && m.parentId === node.parentId)
      rows.push({ kind: "agent", key: node.id, node, last })
    })
  }
  return rows
}

/** Moves the selection to the next selectable row (skipping headers); stays put at the ends. */
export function stepSelection(rows: Row[], from: number, dir: 1 | -1): number {
  for (let i = from + dir; i >= 0 && i < rows.length; i += dir) if (rows[i]!.kind !== "header") return i
  return from
}

export function firstSelectable(rows: Row[]): number {
  const i = rows.findIndex((r) => r.kind !== "header")
  return i < 0 ? 0 : i
}

import type { GraphEdge, GraphNode, NodeStatus } from "../graph/layout"

const STEP_TO_NODE: Record<StepState, NodeStatus> = {
  running: "running",
  done: "done",
  unfinished: "incomplete",
  failed: "failed",
  interrupted: "cancelled",
  ended: "pending",
}

/**
 * A turn as a pipeline: prompt → stages → outcome. Actions whose measured intervals overlap share a
 * stage (they ran in parallel); an action with no reported end only overlaps what starts with it.
 */
export function turnPipeline(
  turn: TurnStep,
  now: number,
  fmt: (s: number) => string,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const promptId = `p-${turn.id}`
  const nodes: GraphNode[] = [{ id: promptId, label: turn.prompt, status: "done", meta: "prompt" }]
  const edges: GraphEdge[] = []
  const tools = [...turn.tools].sort((a, b) => a.startedAt - b.startedAt)
  const stages: ToolItem[][] = []
  let stageEnd = -Infinity
  for (const t of tools) {
    const start = t.startedAt / 1000
    const end = t.durationS !== undefined ? start + t.durationS : t.state === "running" ? now : start
    if (stages.length && start < stageEnd) {
      stages[stages.length - 1]!.push(t)
      stageEnd = Math.max(stageEnd, end)
    } else {
      stages.push([t])
      stageEnd = end
    }
  }
  let prev = [promptId]
  for (const stage of stages) {
    const ids = stage.map((t) => t.id)
    for (const t of stage)
      nodes.push({
        id: t.id,
        label: `${t.name} ${t.label ?? t.preview ?? ""}`.trim(),
        status: TOOL_TO_NODE[t.state],
        meta: t.durationS !== undefined ? fmt(t.durationS) : t.state === "running" ? "running" : undefined,
      })
    for (const p of prev) for (const id of ids) edges.push({ from: p, to: id })
    prev = ids
  }
  if (turn.state !== "running") {
    const outId = `o-${turn.id}`
    nodes.push({
      id: outId,
      label: turn.state === "ended" ? "ended" : turn.state,
      status: STEP_TO_NODE[turn.state],
      meta: turn.durationS !== undefined ? fmt(turn.durationS) : undefined,
    })
    for (const p of prev) edges.push({ from: p, to: outId })
  }
  return { nodes, edges }
}

const TOOL_TO_NODE: Record<ToolItem["state"], NodeStatus> = {
  running: "running",
  done: "done",
  unfinished: "incomplete",
}

const AGENT_TO_NODE = (status: string): NodeStatus =>
  status === "running" || status === "queued"
    ? "running"
    : status === "completed"
      ? "done"
      : status === "incomplete"
        ? "incomplete"
        : status === "interrupted" || status === "cancelled"
          ? "cancelled"
          : "failed"

/** Subagents under a root "main agent" node, following the reported parent ids. */
export function agentGraph(
  agents: SubagentNode[],
  now: number,
  fmt: (s: number) => string,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const ids = new Set(agents.map((a) => a.id))
  const nodes: GraphNode[] = [{ id: "__main", label: "main agent", status: "done", meta: "session" }]
  const edges: GraphEdge[] = []
  for (const a of orderAgents(agents)) {
    const status = AGENT_TO_NODE(a.status)
    const elapsed = a.durationS ?? (status === "running" && a.startedAt ? now - a.startedAt : undefined)
    nodes.push({ id: a.id, label: a.goal, status, meta: elapsed !== undefined ? fmt(elapsed) : undefined })
    edges.push({ from: a.parentId && ids.has(a.parentId) ? a.parentId : "__main", to: a.id })
  }
  return { nodes, edges }
}
