import type { ConversationState, ToolItem } from "../conversation/store"
import type { QaRun } from "../qa/runner"
import { isRunning, summarizePlan, type SubagentNode } from "../workflow/timeline"

/** Context usage at or above this percentage is shown as a warning. */
export const CONTEXT_WARN_PERCENT = 65
/** Context usage at or above this percentage is shown as an error: the window is nearly full. */
export const CONTEXT_CRITICAL_PERCENT = 85

/** What the sidebar shows for a value the runtime did not report; never a zero. */
export const ABSENT_VALUE = "–"

export type ContextTone = "muted" | "warning" | "error"

export function contextTone(percent: number): ContextTone {
  if (percent >= CONTEXT_CRITICAL_PERCENT) return "error"
  if (percent >= CONTEXT_WARN_PERCENT) return "warning"
  return "muted"
}

export interface QaSummary {
  /** Gates that were not skipped. */
  ran: number
  passed: number
  failed: number
  /** The run is still going; counts are partial. */
  active: boolean
}

/**
 * Everything the sidebar's metrics section shows. A field is `undefined` when neither the runtime
 * nor Zynk has produced it; the view renders that as an absent value, never as zero. The counts
 * that Zynk derives itself (turns, tools) are real zeros when nothing happened.
 */
export interface SessionMetrics {
  contextPercent?: number
  contextUsed?: number
  contextMax?: number
  inputTokens?: number
  outputTokens?: number
  /** Only when the runtime reports a cost; Hermes omits it for providers without pricing. */
  costUsd?: number
  /** Prompts the user sent in the visible transcript. */
  turns: number
  tools: { running: number; done: number; unfinished: number }
  /** Subagents the runtime currently reports as running; undefined until a roster was fetched. */
  subagentsRunning?: number
  plan?: { done: number; total: number }
  qa?: QaSummary
}

const reported = (value: number | undefined): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

export function summarizeQa(run: QaRun | null | undefined): QaSummary | undefined {
  if (!run) return undefined
  const ran = run.results.filter((r) => r.status !== "skipped")
  return {
    ran: ran.length,
    passed: ran.filter((r) => r.status === "passed").length,
    failed: ran.filter((r) => r.status === "failed").length,
    active: !run.done,
  }
}

export function countTools(items: ConversationState["items"]): SessionMetrics["tools"] {
  const tools = items.filter((i): i is ToolItem => i.kind === "tool")
  return {
    running: tools.filter((t) => t.state === "running").length,
    done: tools.filter((t) => t.state === "done").length,
    unfinished: tools.filter((t) => t.state === "unfinished").length,
  }
}

export interface MetricsInput {
  /** Roster from the runtime; null or undefined when it has not been fetched or cannot be. */
  subagents?: SubagentNode[] | null
  qa?: QaRun | null
}

export function deriveMetrics(state: ConversationState, input: MetricsInput = {}): SessionMetrics {
  const usage = state.usage
  const plan = state.todos.length > 0 ? summarizePlan(state.todos) : undefined
  return {
    contextPercent: reported(usage?.contextPercent),
    contextUsed: reported(usage?.contextUsed),
    contextMax: reported(usage?.contextMax),
    inputTokens: reported(usage?.inputTokens),
    outputTokens: reported(usage?.outputTokens),
    costUsd: reported(usage?.costUsd),
    turns: state.items.filter((i) => i.kind === "user").length,
    tools: countTools(state.items),
    subagentsRunning: input.subagents ? input.subagents.filter((n) => isRunning(n.status)).length : undefined,
    plan: plan && { done: plan.done, total: plan.total },
    qa: summarizeQa(input.qa),
  }
}

/** Seconds since the session was opened in this Zynk; undefined before there is a session. */
export function sessionElapsedSeconds(startedAt: number | undefined, now: number): number | undefined {
  return startedAt === undefined ? undefined : Math.max(0, Math.floor((now - startedAt) / 1000))
}

const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 3600

export function formatElapsed(seconds: number): string {
  if (seconds < SECONDS_PER_MINUTE) return `${seconds}s`
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE)
  if (seconds < SECONDS_PER_HOUR)
    return `${minutes}m ${String(seconds % SECONDS_PER_MINUTE).padStart(2, "0")}s`
  const hours = Math.floor(seconds / SECONDS_PER_HOUR)
  return `${hours}h ${String(minutes % SECONDS_PER_MINUTE).padStart(2, "0")}m`
}

/** Below this, a cost needs four decimals to show anything but "$0.00". */
const FINE_COST_USD = 1

export function formatCostUsd(usd: number): string {
  return `$${usd.toFixed(usd < FINE_COST_USD ? 4 : 2)}`
}
