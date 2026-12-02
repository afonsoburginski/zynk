/**
 * Zod schemas for the subset of the Hermes tui_gateway wire Zynk consumes.
 * Source of truth: `apps/shared/src/gateway-contract.generated.ts` in the Hermes repo;
 * `tests/contract` checks every name used here against the installed OpenRPC document.
 * Schemas are permissive (`looseObject`) so additive backend changes never break parsing.
 */
import { z } from "zod"

export const USED_METHODS = [
  "client.capabilities",
  "session.create",
  "session.resume",
  "session.list",
  "session.close",
  "session.interrupt",
  "prompt.submit",
  "commands.catalog",
  "complete.slash",
  "complete.path",
  "slash.exec",
] as const

/**
 * Methods behind the Hermes client commands (/model, /reasoning, /plugins, ...), called with the
 * same parameters the stock Hermes TUI sends. Kept separate so the contract test covers them too.
 */
export const CLIENT_COMMAND_METHODS = [
  "model.options",
  "config.get",
  "config.set",
  "session.compress",
  "session.branch",
  "session.undo",
  "session.steer",
  "session.status",
  "session.usage",
  "session.title",
  "session.save",
  "reload.mcp",
  "reload.env",
  "skills.reload",
  "skills.manage",
  "prompt.background",
  "prompt.btw",
  "plugins.list",
  "plugins.manage",
  "toolsets.list",
  "tools.configure",
  "subagent.list",
  "subagent.tail",
  "subagent.interrupt",
  "process.list",
  "process.kill",
  "spawn_tree.list",
  "spawn_tree.load",
] as const

export type ClientCommandMethod = (typeof CLIENT_COMMAND_METHODS)[number]

export const USED_EVENTS = [
  "gateway.ready",
  "session.info",
  "session.title",
  "session.usage",
  "message.start",
  "message.delta",
  "message.complete",
  "thinking.delta",
  "reasoning.delta",
  "tool.start",
  "tool.generating",
  "tool.complete",
  "todo.updated",
  "status.update",
  "notification.show",
  "error",
  "approval.cancelled",
  "sessions.changed",
  "btw.complete",
  "background.complete",
  "subagent.spawn_requested",
  "subagent.start",
  "subagent.progress",
  "subagent.thinking",
  "subagent.tool",
  "subagent.complete",
  "terminal.close",
] as const

export const USED_SERVER_REQUESTS = ["approval", "clarify", "secret", "sudo"] as const

/**
 * Methods of the canonical `hermes-gateway-v1` surface Zynk calls when attached over WebSocket,
 * checked against `x-canonical-methods`. `gateway.ping` is answered by the socket reader itself
 * and is not part of the contract document.
 */
export const USED_CANONICAL_METHODS = [
  "runtime.describe",
  "session.list",
  "session.transcript",
  "session.create",
  "session.resume",
  "session.detach",
  "session.interrupt",
  "session.steer",
  "session.redirect",
  "prompt.submit",
  "approval.respond",
  "clarify.respond",
] as const

/** Approvals and clarifies arrive as these events on the canonical surface. */
export const USED_CANONICAL_EVENTS = ["approval.request", "clarify.request"] as const

const optStr = z.string().nullish()
const optNum = z.number().nullish()

export const UsageWire = z.looseObject({
  model: optStr,
  input: optNum,
  output: optNum,
  total: optNum,
  context_used: optNum,
  context_max: optNum,
  context_percent: optNum,
  cost_usd: optNum,
})

export const SessionInfoWire = z.looseObject({
  model: optStr,
  provider: optStr,
  reasoning_effort: optStr,
  approval_mode: optStr,
  cwd: optStr,
  branch: optStr,
  yolo: z.boolean().nullish(),
})

export const TranscriptMessageWire = z.looseObject({
  role: z.string(),
  text: optStr,
  content: z.unknown().optional(),
  name: optStr,
})

export const SessionCreateResultWire = z.looseObject({
  session_id: z.string(),
  stored_session_id: optStr,
  messages: z.array(TranscriptMessageWire).default([]),
  info: SessionInfoWire.default({}),
})

export const SessionListResultWire = z.looseObject({
  sessions: z.array(
    z.looseObject({
      id: z.string(),
      title: optStr,
      preview: optStr,
      started_at: optNum,
      message_count: optNum,
      source: optStr,
      cwd: optStr,
      git_branch: optStr,
      model: optStr,
      last_active_at: optNum,
      running: z.boolean().nullish(),
    }),
  ),
})

export const SessionTranscriptResultWire = z.looseObject({
  rows: z.array(
    z.looseObject({
      role: z.string(),
      text: optStr,
      timestamp: optNum,
      row_kind: optStr,
    }),
  ),
})

export const PromptSubmitResultWire = z.looseObject({
  status: z.enum(["streaming", "queued", "steered", "redirected"]).nullish(),
})

export const InterruptResultWire = z.looseObject({
  status: z.enum(["interrupted", "not_interrupted"]),
})

export const CompletionItemsWire = z.looseObject({
  items: z
    .array(z.looseObject({ text: z.string(), display: optStr, meta: optStr }))
    .nullish()
    .transform((v) => v ?? []),
})

export const CommandsCatalogWire = z.looseObject({
  categories: z
    .array(z.looseObject({ name: z.string(), pairs: z.array(z.array(z.string())).nullish() }))
    .nullish(),
  pairs: z.array(z.array(z.string())).nullish(),
  skills: z.record(z.string(), z.unknown()).nullish(),
})

export const SlashExecResultWire = z.looseObject({
  output: optStr,
  type: z.enum(["exec", "alias", "plugin", "send", "skill", "prefill"]).nullish(),
  message: optStr,
  notice: optStr,
  warning: optStr,
})

export const EventEnvelopeWire = z.looseObject({
  type: z.string(),
  session_id: optStr,
  payload: z.unknown().optional(),
})

export const ToolStartWire = z.looseObject({
  tool_id: z.string(),
  name: z.string(),
  context: optStr,
  preview: optStr,
  args: z.record(z.string(), z.unknown()).nullish(),
  labels: z.array(z.looseObject({ text: z.string().optional() })).nullish(),
})

export const ToolCompleteWire = z.looseObject({
  tool_id: z.string(),
  name: z.string(),
  duration_s: optNum,
  summary: optStr,
  result_text: optStr,
  inline_diff: optStr,
})

export const MessageCompleteWire = z.looseObject({
  text: z.unknown().optional(),
  usage: UsageWire.nullish(),
  status: z.enum(["complete", "error", "interrupted"]).nullish(),
  error: optStr,
  failure_reason: optStr,
})

export const ApprovalRequestWire = z.looseObject({
  session_id: z.string(),
  request_id: z.string(),
  command: z.string().optional(),
  description: z.string().optional(),
  tool_name: optStr,
  choices: z.array(z.enum(["once", "session", "always", "deny"])).optional(),
})

export const ClarifyRequestWire = z.looseObject({
  session_id: z.string(),
  questions: z.array(
    z.looseObject({
      qid: z.string(),
      question: z.string(),
      choices: z.array(z.string()).nullish(),
      multi_select: z.boolean().optional(),
    }),
  ),
})

export const SecretRequestWire = z.looseObject({
  session_id: z.string(),
  env_var: z.string(),
  prompt: z.string(),
})

export const SudoRequestWire = z.looseObject({
  session_id: z.string(),
  command: z.string().optional(),
})

export const SubagentListWire = z.looseObject({
  subagents: z
    .array(
      z.looseObject({
        subagent_id: z.string(),
        parent_id: optStr,
        depth: optNum,
        goal: optStr,
        status: optStr,
        model: optStr,
        tool_count: optNum,
        last_tool: optStr,
        started_at: optNum,
      }),
    )
    .nullish(),
})

export const ProcessListWire = z.looseObject({
  processes: z
    .array(
      z.looseObject({
        session_id: z.string(),
        command: optStr,
        pid: optNum,
        uptime_seconds: optNum,
        status: optStr,
        output_preview: optStr,
        output_tail: optStr,
      }),
    )
    .nullish(),
})

export const SubagentTailWire = z.looseObject({
  available: z.boolean().nullish(),
  text: optStr,
  truncated: z.boolean().nullish(),
})

export const SpawnTreeListWire = z.looseObject({
  entries: z.array(z.looseObject({ path: z.string(), label: optStr, started_at: optNum })).nullish(),
})

/** Saved spawn trees carry their agents in camelCase, unlike the live subagent.list rows. */
export const SpawnTreeLoadWire = z.looseObject({
  subagents: z
    .array(
      z.looseObject({
        id: optStr,
        subagent_id: optStr,
        parentId: optStr,
        depth: optNum,
        goal: optStr,
        status: optStr,
        model: optStr,
        toolCount: optNum,
        startedAt: optNum,
        durationSeconds: optNum,
        outputTokens: optNum,
        apiCalls: optNum,
      }),
    )
    .nullish(),
  finished_at: optNum,
})

export const ConfigFullWire = z.looseObject({
  config: z.record(z.string(), z.unknown()).nullish(),
})
