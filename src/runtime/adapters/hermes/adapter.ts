import type { Subprocess } from "bun"
import { fileURLToPath } from "node:url"
import type { RuntimeEvent, UserRequest, UserResponse } from "../../contracts/events"
import type {
  BusyMode,
  AgentRuntime,
  CommandEntry,
  CommandResult,
  Completion,
  RuntimeCapabilities,
  SessionHandle,
  SessionSummary,
  SubmitOutcome,
  TranscriptEntry,
} from "../../contracts/runtime"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"
import { JsonRpcPeer, RpcError, readLines, type LineChannel } from "./json-rpc-peer"
import { locateHermes, type HermesInstall } from "./locate"
import { normalizeHermesEvent } from "./normalize"
import {
  ApprovalRequestWire,
  ClarifyRequestWire,
  CommandsCatalogWire,
  CompletionItemsWire,
  EventEnvelopeWire,
  InterruptResultWire,
  PromptSubmitResultWire,
  SecretRequestWire,
  SessionCreateResultWire,
  SessionListResultWire,
  SlashExecResultWire,
  SudoRequestWire,
  type ClientCommandMethod,
} from "./wire"
import type { z } from "zod"

export interface HermesRuntimeOptions {
  install?: HermesInstall
  cwd?: string
  readyTimeoutMs?: number
  /** Injected for tests; production spawns `python -m tui_gateway.entry`. */
  channelFactory?: () => { channel: LineChannel; kill: () => void; exited: Promise<number> }
  log?: (line: string) => void
}

type Listener<T> = (value: T) => void

const ROLE_MAP: Record<string, TranscriptEntry["role"]> = {
  user: "user",
  assistant: "assistant",
  tool: "tool",
  system: "system",
}

function toHistory(messages: z.infer<typeof SessionCreateResultWire>["messages"]): TranscriptEntry[] {
  return messages.flatMap((m) => {
    const role = ROLE_MAP[m.role]
    const text = m.text ?? (typeof m.content === "string" ? m.content : "")
    if (!role || !text) return []
    return [{ role, text: sanitizeTerminalText(text), ...(m.name ? { toolName: m.name } : {}) }]
  })
}

export type LaunchMode = "hermes-env" | "direct"

/** Shim that asks Hermes to build the same child environment `hermes --tui` uses. */
const BOOTSTRAP_PATH = fileURLToPath(new URL("./bootstrap.py", import.meta.url))
const BOOTSTRAP_FALLBACK_EXIT = 86

class StartupExit extends Error {
  constructor(readonly code: number) {
    super(`Hermes gateway exited during startup (code ${code})`)
  }
}

export class HermesRuntime implements AgentRuntime {
  readonly name = "hermes"
  private peer: JsonRpcPeer | undefined
  private kill: (() => void) | undefined
  private seq = 0
  private readonly eventListeners = new Set<Listener<RuntimeEvent>>()
  private readonly exitListeners = new Set<Listener<string>>()
  private requestHandler: ((request: UserRequest) => Promise<UserResponse>) | undefined
  private capabilities: RuntimeCapabilities | undefined
  private readonly install: HermesInstall
  private stopping = false

  constructor(private readonly options: HermesRuntimeOptions = {}) {
    this.install = options.install ?? locateHermes()
  }

  get installation(): HermesInstall {
    return this.install
  }

  onEvent(listener: Listener<RuntimeEvent>): () => void {
    this.eventListeners.add(listener)
    return () => this.eventListeners.delete(listener)
  }

  onExit(listener: Listener<string>): () => void {
    this.exitListeners.add(listener)
    return () => this.exitListeners.delete(listener)
  }

  onRequest(handler: (request: UserRequest) => Promise<UserResponse>): void {
    this.requestHandler = handler
  }

  /** How the gateway was started: through Hermes's own launch environment, or a direct fallback. */
  launchMode: LaunchMode = "hermes-env"

  async start(): Promise<RuntimeCapabilities> {
    let peer: JsonRpcPeer
    if (this.options.channelFactory) {
      peer = await this.connect(this.options.channelFactory)
    } else {
      try {
        peer = await this.connect(() => this.spawnGateway("hermes-env"))
      } catch (error) {
        if (!(error instanceof StartupExit) || error.code !== BOOTSTRAP_FALLBACK_EXIT) throw error
        this.options.log?.("[launch] Hermes launch env unavailable; falling back to a direct gateway spawn")
        this.launchMode = "direct"
        peer = await this.connect(() => this.spawnGateway("direct"))
      }
    }

    const declared = await peer
      .call<{ server_requests?: string[] }>("client.capabilities", { server_requests: true })
      .catch(() => ({ server_requests: [] as string[] }))
    const methods = await this.discoverMethods()
    const has = (m: string) => methods.size === 0 || methods.has(m)
    this.capabilities = {
      methods,
      serverRequests: new Set(declared.server_requests ?? []),
      sessions: has("session.list") && has("session.resume"),
      interrupt: has("session.interrupt"),
      slashCommands: has("commands.catalog") && has("slash.exec"),
      pathCompletion: has("complete.path"),
      subagents: has("subagent.list"),
    }
    return this.capabilities
  }

  private async connect(
    factory: () => { channel: LineChannel; kill: () => void; exited: Promise<number> },
  ): Promise<JsonRpcPeer> {
    const { channel, kill, exited } = factory()
    this.kill = kill
    const peer = new JsonRpcPeer(channel, {
      defaultTimeoutMs: 60_000,
      onProtocolError: (line, reason) => this.options.log?.(`[protocol] ${reason}: ${line.slice(0, 200)}`),
    })
    this.peer = peer
    let ready = false
    let markReady: () => void = () => {}
    const readyPromise = new Promise<void>((resolve) => (markReady = resolve))
    peer.onNotification((method, params) => {
      if (method !== "event") return
      const parsed = EventEnvelopeWire.safeParse(params)
      if (!parsed.success) return
      if (parsed.data.type === "gateway.ready") {
        ready = true
        markReady()
      }
      this.dispatchEvent(parsed.data.type, parsed.data.session_id ?? "", parsed.data.payload)
    })
    peer.onRequest((method, params) => this.answerServerRequest(method, params))
    void peer.run().catch(() => {})
    void exited.then((code) => {
      peer.close(new Error(`Hermes gateway exited (${code})`))
      // Exits before readiness are startup failures, reported by the race below, not runtime crashes.
      if (ready && !this.stopping)
        for (const l of this.exitListeners) l(`Hermes gateway exited with code ${code}`)
    })
    const timeout = this.options.readyTimeoutMs ?? 30_000
    await Promise.race([
      readyPromise,
      Bun.sleep(timeout).then(() => {
        throw new Error(`Hermes gateway did not become ready within ${timeout}ms`)
      }),
      exited.then((code) => {
        if (!ready) throw new StartupExit(code)
      }),
    ])
    return peer
  }

  async stop(): Promise<void> {
    this.stopping = true
    this.peer?.close(new Error("Runtime stopped"))
    this.kill?.()
  }

  async createSession(options: { cwd: string; cols?: number; model?: string }): Promise<SessionHandle> {
    const raw = await this.rpc("session.create", {
      cwd: options.cwd,
      cwd_explicit: true,
      cols: options.cols ?? 100,
      source: "zynk",
      ...(options.model ? { model: options.model } : {}),
    })
    return this.toHandle(SessionCreateResultWire.parse(raw))
  }

  async resumeSession(id: string, options: { cols?: number } = {}): Promise<SessionHandle> {
    const raw = await this.rpc("session.resume", {
      session_id: id,
      cols: options.cols ?? 100,
      source: "zynk",
    })
    return this.toHandle(SessionCreateResultWire.parse(raw))
  }

  async listSessions(limit = 50): Promise<SessionSummary[]> {
    const raw = SessionListResultWire.parse(await this.rpc("session.list", { limit }))
    return raw.sessions.map((s) => ({
      id: s.id,
      title: sanitizeTerminalText(s.title || "Untitled session"),
      preview: sanitizeTerminalText(s.preview ?? ""),
      startedAt: s.started_at ?? undefined,
      messageCount: s.message_count ?? undefined,
      source: s.source ?? undefined,
    }))
  }

  async closeSession(id: string): Promise<void> {
    await this.rpc("session.close", { session_id: id }).catch(() => {})
  }

  /**
   * Sends a prompt. While a turn runs, Zynk chooses the behaviour itself instead of inheriting
   * Hermes' `display.busy_input_mode` (whose default interrupts and restarts the task).
   */
  async submit(sessionId: string, text: string, options: { busy?: BusyMode } = {}): Promise<SubmitOutcome> {
    const plain = async (extra: Record<string, unknown> = {}) =>
      PromptSubmitResultWire.parse(await this.rpc("prompt.submit", { session_id: sessionId, text, ...extra }))
        .status ?? "streaming"
    const correction = async (method: "session.steer" | "session.redirect") => {
      try {
        const r = (await this.rpc(method, { session_id: sessionId, text })) as { status?: string }
        return r.status ?? "rejected"
      } catch (error) {
        if (error instanceof RpcError && (error.code === 4010 || error.code === 4001)) return "unsupported"
        throw error
      }
    }
    switch (options.busy) {
      case "steer": {
        const status = await correction("session.steer")
        if (status === "queued") return "steered"
        // "rejected" means the turn already ended: send it as a normal prompt.
        return status === "rejected" ? plain() : plain({ queued: true })
      }
      case "queue":
        return plain({ queued: true })
      case "interrupt": {
        const status = await correction("session.redirect")
        if (status === "redirected") return "redirected"
        if (status === "queued") return "queued"
        if (status === "rejected") return plain()
        await this.interrupt(sessionId).catch(() => false)
        return plain({ queued: true })
      }
      default:
        return plain()
    }
  }

  async interrupt(sessionId: string): Promise<boolean> {
    const raw = InterruptResultWire.parse(await this.rpc("session.interrupt", { session_id: sessionId }))
    return raw.status === "interrupted"
  }

  async listCommands(sessionId?: string): Promise<CommandEntry[]> {
    const raw = CommandsCatalogWire.parse(
      await this.rpc("commands.catalog", sessionId ? { session_id: sessionId } : {}),
    )
    const seen = new Set<string>()
    const out: CommandEntry[] = []
    const push = (pair: string[], category: string) => {
      const [name, description = ""] = pair
      if (!name || seen.has(name)) return
      seen.add(name)
      out.push({
        name: name.replace(/^\//, ""),
        description: sanitizeTerminalText(description),
        category,
        source:
          raw.skills && (name in raw.skills || `/${name.replace(/^\//, "")}` in raw.skills)
            ? "skill"
            : "runtime",
      })
    }
    for (const cat of raw.categories ?? []) for (const pair of cat.pairs ?? []) push(pair, cat.name)
    for (const pair of raw.pairs ?? []) push(pair, "Other")
    return out
  }

  async completeSlash(text: string, sessionId?: string): Promise<Completion[]> {
    const raw = CompletionItemsWire.parse(
      await this.rpc("complete.slash", { text, ...(sessionId ? { session_id: sessionId } : {}) }),
    )
    return raw.items.map((i) => ({ text: i.text, display: i.display ?? i.text, meta: i.meta ?? undefined }))
  }

  async completePath(word: string, sessionId?: string): Promise<Completion[]> {
    const raw = CompletionItemsWire.parse(
      await this.rpc("complete.path", { word, ...(sessionId ? { session_id: sessionId } : {}) }),
    )
    return raw.items.map((i) => ({ text: i.text, display: i.display ?? i.text, meta: i.meta ?? undefined }))
  }

  async runCommand(sessionId: string, command: string): Promise<CommandResult> {
    const raw = SlashExecResultWire.parse(
      await this.rpc("slash.exec", { session_id: sessionId, command }, 120_000),
    )
    const clean = (v: string | null | undefined) => (v ? sanitizeTerminalText(v) : undefined)
    if ((raw.type === "send" || raw.type === "skill") && raw.message) return { submit: raw.message }
    if (raw.type === "prefill" && raw.message) return { prefill: raw.message }
    return { output: clean(raw.output), notice: clean(raw.notice ?? raw.warning) }
  }

  /**
   * Typed escape hatch for Hermes client commands. Only methods listed in CLIENT_COMMAND_METHODS
   * are callable, and the contract test checks each one exists in the installed gateway.
   */
  request<T = Record<string, unknown>>(
    method: ClientCommandMethod,
    params: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<T> {
    return this.rpc(method, params, timeoutMs) as Promise<T>
  }

  private async rpc(method: string, params: unknown, timeoutMs?: number): Promise<unknown> {
    if (!this.peer) throw new Error("Runtime not started")
    return this.peer.call(method, params, timeoutMs)
  }

  /** Reads the method catalog from the installed contract so the UI can adapt; empty set means "unknown". */
  private async discoverMethods(): Promise<Set<string>> {
    try {
      const { contractPath } = await import("./locate")
      const doc = (await Bun.file(contractPath(this.install.root)).json()) as { methods?: { name: string }[] }
      return new Set((doc.methods ?? []).map((m) => m.name))
    } catch {
      return new Set()
    }
  }

  /** Builds a handle from any gateway result shaped like session.create (e.g. session.branch). */
  handleFromResult(raw: unknown): SessionHandle {
    return this.toHandle(SessionCreateResultWire.parse(raw))
  }

  private toHandle(raw: z.infer<typeof SessionCreateResultWire>): SessionHandle {
    const info = raw.info
    return {
      id: raw.session_id,
      storedId: raw.stored_session_id ?? undefined,
      info: {
        model: info.model ?? undefined,
        provider: info.provider ?? undefined,
        reasoningEffort: info.reasoning_effort ?? undefined,
        approvalMode: info.approval_mode ?? undefined,
        cwd: info.cwd ?? undefined,
        branch: info.branch,
        yolo: info.yolo ?? undefined,
      },
      history: toHistory(raw.messages),
    }
  }

  private dispatchEvent(type: string, sessionId: string, payload: unknown): void {
    let body
    try {
      body = normalizeHermesEvent(type, payload)
    } catch (error) {
      this.options.log?.(`[event] failed to normalize ${type}: ${String(error)}`)
      return
    }
    if (!body) return
    const event = { ...body, sessionId, seq: ++this.seq, at: Date.now(), origin: "runtime" } as RuntimeEvent
    for (const l of this.eventListeners) l(event)
  }

  private async answerServerRequest(method: string, params: unknown): Promise<unknown> {
    const handler = this.requestHandler
    const request = this.toUserRequest(method, params)
    // Fail closed: with no UI to ask, approvals are denied and prompts are declined.
    if (!handler || !request) {
      if (method === "approval") return { choice: "deny" }
      if (method === "clarify") return { answers: {} }
      if (method === "secret" || method === "sudo") return { value: "" }
      throw new RpcError(-32601, `Unsupported server request: ${method}`)
    }
    const response = await handler(request)
    switch (response.kind) {
      case "approval":
        return { choice: response.choice }
      case "clarify":
        return { answers: response.answers }
      case "value":
        return { value: response.value }
    }
  }

  private toUserRequest(method: string, params: unknown): UserRequest | null {
    switch (method) {
      case "approval": {
        const p = ApprovalRequestWire.parse(params)
        return {
          kind: "approval",
          requestId: p.request_id,
          sessionId: p.session_id,
          command: sanitizeTerminalText(p.command ?? ""),
          description: sanitizeTerminalText(p.description ?? ""),
          toolName: p.tool_name ?? undefined,
          choices: p.choices?.length ? p.choices : ["once", "session", "deny"],
        }
      }
      case "clarify": {
        const p = ClarifyRequestWire.parse(params)
        return {
          kind: "clarify",
          requestId: crypto.randomUUID(),
          sessionId: p.session_id,
          questions: p.questions.map((q) => ({
            id: q.qid,
            question: sanitizeTerminalText(q.question),
            choices: (q.choices ?? []).map(sanitizeTerminalText),
            multiSelect: q.multi_select ?? false,
          })),
        }
      }
      case "secret": {
        const p = SecretRequestWire.parse(params)
        return {
          kind: "secret",
          requestId: crypto.randomUUID(),
          sessionId: p.session_id,
          prompt: sanitizeTerminalText(p.prompt),
          envVar: p.env_var,
          masked: true,
        }
      }
      case "sudo": {
        const p = SudoRequestWire.parse(params)
        return {
          kind: "sudo",
          requestId: crypto.randomUUID(),
          sessionId: p.session_id,
          prompt: `sudo password for: ${sanitizeTerminalText(p.command ?? "command")}`,
          masked: true,
        }
      }
      default:
        return null
    }
  }

  private spawnGateway(mode: LaunchMode): {
    channel: LineChannel
    kill: () => void
    exited: Promise<number>
  } {
    const { root, python } = this.install
    const pyPath = process.env.PYTHONPATH?.trim()
    const proc: Subprocess<"pipe", "pipe", "pipe"> = Bun.spawn(
      mode === "hermes-env" ? [python, BOOTSTRAP_PATH] : [python, "-m", "tui_gateway.entry"],
      {
        cwd: this.options.cwd ?? process.cwd(),
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          PYTHONPATH: pyPath ? `${root}:${pyPath}` : root,
          HERMES_PYTHON_SRC_ROOT: root,
          HERMES_PYTHON: python,
        },
      },
    )
    const log = this.options.log
    void (async () => {
      for await (const line of readLines(proc.stderr)) if (line.trim()) log?.(`[gateway] ${line}`)
    })().catch(() => {})
    const cleanup = () => proc.kill()
    process.once("exit", cleanup)
    return {
      channel: {
        write: (line) => {
          proc.stdin.write(line + "\n")
          void proc.stdin.flush()
        },
        lines: readLines(proc.stdout),
      },
      kill: () => {
        process.off("exit", cleanup)
        proc.kill()
      },
      exited: proc.exited,
    }
  }
}
