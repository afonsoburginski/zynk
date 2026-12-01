import type { RuntimeEventBody, TodoItem, UsageSnapshot } from "../../contracts/events"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"
import { MessageCompleteWire, SessionInfoWire, ToolCompleteWire, ToolStartWire, UsageWire } from "./wire"
import type { z } from "zod"

const str = (value: unknown): string => (typeof value === "string" ? value : "")
const clean = (value: unknown): string => sanitizeTerminalText(str(value))

export function normalizeUsage(raw: z.infer<typeof UsageWire> | null | undefined): UsageSnapshot | undefined {
  if (!raw) return undefined
  return {
    model: raw.model ?? undefined,
    inputTokens: raw.input ?? undefined,
    outputTokens: raw.output ?? undefined,
    totalTokens: raw.total ?? undefined,
    contextUsed: raw.context_used ?? undefined,
    contextMax: raw.context_max ?? undefined,
    contextPercent: raw.context_percent ?? undefined,
    costUsd: raw.cost_usd ?? undefined,
  }
}

const TODO_STATUSES = new Set(["pending", "in_progress", "completed", "cancelled"])

function normalizeTodos(raw: unknown): TodoItem[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item, index) => {
    if (typeof item !== "object" || item === null) return []
    const record = item as Record<string, unknown>
    const status = str(record.status)
    return [
      {
        id: str(record.id) || String(index),
        content: clean(record.content ?? record.text),
        status: (TODO_STATUSES.has(status) ? status : "unknown") as TodoItem["status"],
      },
    ]
  })
}

const NOTICE_LEVELS = new Set(["info", "warn", "error", "success"])

/**
 * Maps one Hermes event to zero or one normalized event. Unknown event types return null:
 * they are logged by the adapter and never guessed at.
 */
export function normalizeHermesEvent(type: string, payload: unknown): RuntimeEventBody | null {
  const p = (typeof payload === "object" && payload !== null ? payload : {}) as Record<string, unknown>
  switch (type) {
    case "session.info": {
      const info = SessionInfoWire.parse(p)
      return {
        type: "session.info",
        info: {
          model: info.model ?? undefined,
          provider: info.provider ?? undefined,
          reasoningEffort: info.reasoning_effort ?? undefined,
          approvalMode: info.approval_mode ?? undefined,
          cwd: info.cwd ?? undefined,
          branch: info.branch,
          yolo: info.yolo ?? undefined,
        },
      }
    }
    case "session.title":
      return { type: "session.title", title: clean(p.title) }
    case "message.start":
      return { type: "turn.start" }
    case "message.delta":
      return { type: "message.delta", text: clean(p.text) }
    case "message.complete": {
      const m = MessageCompleteWire.parse(p)
      const error = m.error ?? m.failure_reason ?? undefined
      return {
        type: "message.complete",
        text: clean(m.text),
        status: m.status ?? (error ? "error" : "complete"),
        usage: normalizeUsage(m.usage),
        ...(error ? { error: clean(error) } : {}),
      }
    }
    case "reasoning.delta":
      return { type: "reasoning.delta", text: clean(p.text) }
    case "thinking.delta":
      return { type: "thinking.status", text: clean(p.text) }
    case "tool.start": {
      const t = ToolStartWire.parse(p)
      const label = t.labels?.find((l) => l.text)?.text
      return {
        type: "tool.start",
        toolId: t.tool_id,
        name: t.name,
        label: label ? clean(label) : undefined,
        preview: clean(t.preview ?? t.context ?? ""),
        args: t.args ?? undefined,
      }
    }
    case "tool.generating":
      return { type: "tool.generating", name: clean(p.name) }
    case "tool.complete": {
      const t = ToolCompleteWire.parse(p)
      return {
        type: "tool.complete",
        toolId: t.tool_id,
        name: t.name,
        durationS: t.duration_s ?? undefined,
        summary: t.summary ? clean(t.summary) : undefined,
        resultText: t.result_text ? clean(t.result_text) : undefined,
        inlineDiff: t.inline_diff ? clean(t.inline_diff) : undefined,
      }
    }
    case "todo.updated":
      return { type: "todo.update", todos: normalizeTodos(p.todos) }
    case "session.usage": {
      const usage = normalizeUsage(UsageWire.nullish().parse(p.usage))
      return usage ? { type: "usage", usage } : null
    }
    case "status.update":
      return { type: "status", kind: str(p.kind), text: clean(p.text) }
    case "notification.show": {
      const level = str(p.level)
      return {
        type: "notice",
        level: (NOTICE_LEVELS.has(level) ? level : "info") as "info",
        text: clean(p.text),
      }
    }
    case "error":
      return { type: "error", message: clean(p.message) || "Unknown runtime error" }
    case "approval.cancelled":
      return { type: "approval.cancelled" }
    case "sessions.changed":
      return { type: "sessions.changed" }
    case "btw.complete":
    case "background.complete":
      return {
        type: "side.complete",
        kind: type === "btw.complete" ? "btw" : "background",
        taskId: str(p.task_id),
        text: clean(p.text),
        question: p.question ? clean(p.question) : undefined,
      }
    case "subagent.spawn_requested":
    case "subagent.start":
    case "subagent.progress":
    case "subagent.thinking":
    case "subagent.tool":
    case "subagent.complete": {
      const goal = clean(p.goal)
      // Older emitters omit the id; the goal and the task's slot in its batch still tell children apart.
      const subagentId = clean(p.subagent_id) || `${goal}#${Number(p.task_index) || 0}`
      const done = type === "subagent.complete"
      return {
        type: "subagent.activity",
        subagentId,
        goal: goal || subagentId,
        running: !done,
        ...(done && p.status ? { status: clean(p.status) } : {}),
        ...(type === "subagent.tool" && p.tool_name ? { toolName: clean(p.tool_name) } : {}),
        ...(done && Array.isArray(p.files_written)
          ? { filesWritten: p.files_written.map(clean).filter(Boolean) }
          : {}),
      }
    }
    case "terminal.close":
      return { type: "process.closed", processId: clean(p.process_id) }
    default:
      return null
  }
}
