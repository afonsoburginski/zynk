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
  startedAt?: number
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
