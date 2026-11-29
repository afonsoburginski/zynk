import type { RuntimeEvent, UserRequest, UserResponse } from "../runtime/contracts/events"
import type { AgentRuntime } from "../runtime/contracts/runtime"

export type OutputFormat = "text" | "json" | "jsonl"
export type ApprovalPolicy = "deny" | "once"

export interface HeadlessOptions {
  prompt: string
  format: OutputFormat
  cwd: string
  resume?: string
  approvals: ApprovalPolicy
  timeoutMs: number
  write?: (chunk: string) => void
}

/** Exit codes are part of the CLI contract; see docs/CONFIGURATION.md. */
export const ExitCode = {
  ok: 0,
  turnError: 1,
  usage: 2,
  runtimeUnavailable: 3,
  interrupted: 4,
  timeout: 5,
} as const

export interface HeadlessResult {
  exitCode: number
  text: string
  status: "complete" | "error" | "interrupted" | "timeout"
  sessionId?: string
  usage?: unknown
  tools: { name: string; durationS?: number }[]
  approvals: { command: string; decision: string }[]
}

/**
 * Runs one turn non-interactively. Approvals follow an explicit policy (deny by default) and every
 * decision is reported; there is no silent auto-approve.
 */
export async function runHeadless(runtime: AgentRuntime, options: HeadlessOptions): Promise<HeadlessResult> {
  const write = options.write ?? ((chunk: string) => process.stdout.write(chunk))
  const result: HeadlessResult = {
    exitCode: ExitCode.ok,
    text: "",
    status: "complete",
    tools: [],
    approvals: [],
  }
  const emit = (record: Record<string, unknown>) => {
    if (options.format === "jsonl") write(JSON.stringify(record) + "\n")
  }

  runtime.onRequest(async (request: UserRequest): Promise<UserResponse> => {
    if (request.kind === "approval") {
      const choice = options.approvals === "once" && request.choices.includes("once") ? "once" : "deny"
      result.approvals.push({ command: request.command, decision: choice })
      emit({ type: "approval", command: request.command, decision: choice })
      return { kind: "approval", choice }
    }
    emit({ type: "request.declined", kind: request.kind })
    return request.kind === "clarify" ? { kind: "clarify", answers: {} } : { kind: "value", value: "" }
  })

  try {
    await runtime.start()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (options.format === "text") process.stderr.write(`zynk: ${message}\n`)
    else emit({ type: "error", message })
    if (options.format === "json") write(JSON.stringify({ status: "error", error: message }) + "\n")
    return { ...result, exitCode: ExitCode.runtimeUnavailable, status: "error" }
  }

  const session = options.resume
    ? await runtime.resumeSession(options.resume)
    : await runtime.createSession({ cwd: options.cwd })
  result.sessionId = session.storedId ?? session.id
  emit({
    type: "session",
    session_id: result.sessionId,
    model: session.info.model,
    provider: session.info.provider,
  })

  const done = new Promise<void>((resolve) => {
    runtime.onEvent((event: RuntimeEvent) => {
      if (event.sessionId && event.sessionId !== session.id) return
      switch (event.type) {
        case "message.delta":
          result.text += event.text
          if (options.format === "text") write(event.text)
          emit({ type: "delta", text: event.text })
          break
        case "tool.start":
          emit({ type: "tool.start", id: event.toolId, name: event.name, preview: event.preview })
          break
        case "tool.complete":
          result.tools.push({ name: event.name, durationS: event.durationS })
          emit({
            type: "tool.complete",
            id: event.toolId,
            name: event.name,
            duration_s: event.durationS,
            summary: event.summary,
          })
          break
        case "error":
          emit({ type: "error", message: event.message })
          break
        case "message.complete":
          result.text = event.text || result.text
          result.status = event.status
          result.usage = event.usage
          if (event.status === "error") result.exitCode = ExitCode.turnError
          if (event.status === "interrupted") result.exitCode = ExitCode.interrupted
          emit({
            type: "result",
            status: event.status,
            text: result.text,
            usage: event.usage,
            error: event.error,
          })
          resolve()
          break
      }
    })
  })

  const timedOut = Bun.sleep(options.timeoutMs).then(() => "timeout" as const)
  await runtime.submit(session.id, options.prompt)
  const outcome = await Promise.race([done.then(() => "done" as const), timedOut])
  if (outcome === "timeout") {
    await runtime.interrupt(session.id).catch(() => false)
    result.status = "timeout"
    result.exitCode = ExitCode.timeout
    emit({ type: "result", status: "timeout" })
  }

  if (options.format === "text" && !result.text.endsWith("\n")) write("\n")
  if (options.format === "json") {
    write(
      JSON.stringify({
        status: result.status,
        session_id: result.sessionId,
        text: result.text,
        usage: result.usage,
        tools: result.tools,
        approvals: result.approvals,
      }) + "\n",
    )
  }
  await runtime.closeSession(session.id)
  await runtime.stop()
  return result
}
