/**
 * Normalized runtime events. UI code consumes only these, never raw wire frames.
 * `origin` separates facts reported by the backend from events Zynk itself generated.
 */

export type EventOrigin = "runtime" | "app"

export interface EventMeta {
  sessionId: string
  seq: number
  at: number
  origin: EventOrigin
}

export interface UsageSnapshot {
  model?: string
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  contextUsed?: number
  contextMax?: number
  contextPercent?: number
  costUsd?: number
}

export interface SessionInfo {
  model?: string
  provider?: string
  reasoningEffort?: string
  approvalMode?: string
  cwd?: string
  branch?: string | null
  yolo?: boolean
}

export type TurnStatus = "complete" | "error" | "interrupted"

export type RuntimeEventBody =
  | { type: "session.info"; info: SessionInfo }
  | { type: "session.title"; title: string }
  | { type: "turn.start" }
  | { type: "message.delta"; text: string }
  | { type: "message.complete"; text: string; status: TurnStatus; usage?: UsageSnapshot; error?: string }
  | { type: "reasoning.delta"; text: string }
  | { type: "thinking.status"; text: string }
  | {
      type: "tool.start"
      toolId: string
      name: string
      label?: string
      preview?: string
      args?: Record<string, unknown>
    }
  | { type: "tool.generating"; name: string }
  | {
      type: "tool.complete"
      toolId: string
      name: string
      durationS?: number
      summary?: string
      resultText?: string
      inlineDiff?: string
    }
  | { type: "todo.update"; todos: TodoItem[] }
  | { type: "usage"; usage: UsageSnapshot }
  | { type: "status"; kind: string; text: string }
  | { type: "notice"; level: "info" | "warn" | "error" | "success"; text: string }
  | { type: "error"; message: string }
  | { type: "approval.cancelled" }
  | { type: "sessions.changed" }
  | { type: "side.complete"; kind: "btw" | "background"; taskId: string; text: string; question?: string }
  | {
      /** A delegated child changed state. Children may outlive the turn that spawned them. */
      type: "subagent.activity"
      subagentId: string
      goal: string
      running: boolean
      /** The child's final status, on completion. */
      status?: string
      /** The tool the child just called. */
      toolName?: string
      /** Files the child wrote, reported on completion. */
      filesWritten?: string[]
    }
  | { type: "process.closed"; processId: string }

export type RuntimeEvent = RuntimeEventBody & EventMeta

export interface TodoItem {
  id: string
  content: string
  status: "pending" | "in_progress" | "completed" | "cancelled" | "unknown"
}

/** Questions the runtime asks the user and blocks on until answered. */
export type ApprovalChoice = "once" | "session" | "always" | "deny"

export type UserRequest =
  | {
      kind: "approval"
      requestId: string
      sessionId: string
      command: string
      description: string
      toolName?: string
      choices: ApprovalChoice[]
    }
  | {
      kind: "clarify"
      requestId: string
      sessionId: string
      questions: { id: string; question: string; choices: string[]; multiSelect: boolean }[]
    }
  | { kind: "secret"; requestId: string; sessionId: string; prompt: string; envVar: string; masked: true }
  | { kind: "sudo"; requestId: string; sessionId: string; prompt: string; masked: true }

export type UserResponse =
  | { kind: "approval"; choice: ApprovalChoice }
  | { kind: "clarify"; answers: Record<string, string | null> }
  | { kind: "value"; value: string }
