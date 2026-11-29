import type { ConversationState, ToolItem, TranscriptItem } from "../conversation/store"

export type StepState = "running" | "done" | "unfinished" | "failed" | "interrupted"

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
  // A turn without a completion item is still running only if the runtime says a turn is active.
  for (const turn of turns) {
    if (turn.state === "running" && state.phase === "idle") turn.state = "unfinished"
  }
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

const isRunning = (status: string) => status === "running" || status === "queued"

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
