import type { Subprocess } from "bun"
import { fileURLToPath } from "node:url"
import type { ApprovalChoice, RuntimeEvent, UserRequest, UserResponse } from "../../contracts/events"
import type {
  BusyMode,
  AgentRuntime,
  CommandEntry,
  CommandResult,
  ComposerPasteLimits,
  Completion,
  RuntimeBackgroundProcess,
  RuntimeCapabilities,
  RuntimeSubagent,
  SessionHandle,
  SessionListOptions,
  SessionSummary,
  StoredMessage,
  SpawnTreeEntry,
  SubagentTail,
  SubmitOutcome,
  TranscriptEntry,
} from "../../contracts/runtime"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"
import { pasteLimitsFromConfig } from "../../../features/composer/history"
import {
  CLIENT_COMMANDS,
  resolveClientCommand,
  type ClientCommandUi,
} from "../../../features/commands/hermes-client"
import { toEpochSeconds } from "../../../features/workflow/timeline"
import { JsonRpcPeer, RpcError, RpcTimeoutError, readLines } from "./json-rpc-peer"
import { hermesCommand, locateHermes, type HermesInstall } from "./locate"
import { normalizeHermesEvent } from "./normalize"
import { AttachError, attachGateway, openGatewaySocket, type GatewayChannel } from "./ws-channel"
import {
  ApprovalRequestWire,
  ClarifyRequestWire,
  CommandsCatalogWire,
  CompletionItemsWire,
  ConfigFullWire,
  EventEnvelopeWire,
  InterruptResultWire,
  ProcessListWire,
  PromptSubmitResultWire,
  SecretRequestWire,
  SessionCreateResultWire,
  SessionListResultWire,
  SessionTranscriptResultWire,
  SlashExecResultWire,
  SpawnTreeListWire,
  SpawnTreeLoadWire,
  SubagentListWire,
  SubagentTailWire,
  SudoRequestWire,
  type ClientCommandMethod,
} from "./wire"
import type { z } from "zod"

export interface HermesRuntimeOptions {
  install?: HermesInstall
  cwd?: string
  readyTimeoutMs?: number
  /** Injected for tests; production attaches to the profile gateway over WebSocket. */
  channelFactory?: () => GatewayChannel
  log?: (line: string) => void
}

type Listener<T> = (value: T) => void

/**
 * `ws`: attached to the profile's gateway (`hermes-gateway-v1`, the canonical surface).
 * `stdio`: a private `tui_gateway.entry` child, only possible when no gateway owns the profile.
 */
export type GatewayTransport = "ws" | "stdio"

interface CreationContract {
  sources: string[]
  parameters: string[]
}

/** Pending approval or clarify, published as an event on the canonical surface. */
interface PromptEventPayload {
  prompt_id?: string
  execution_generation?: number
  command?: string
  description?: string
  question?: string
  choices?: string[]
  multi_select?: boolean
}

const CLIENT_NAME = "zynk"
const LAUNCH_SOURCE = "tui"
const HEARTBEAT_INTERVAL_MS = 15_000
const RECONNECT_BASE_MS = 1_000
const RECONNECT_MAX_MS = 30_000
const RECONNECT_ATTEMPTS = 8
/** `hermes gateway attach --recover` replaces a gateway that is not ready; spend it on the first tries only. */
const RECOVER_ATTEMPTS = 3
const DETACH_TIMEOUT_MS = 3_000
const SHUTDOWN_REASON = "tui_shutdown"
/** Replays arrive within one reconnect, so a few hundred ids cover any realistic gap. */
/** JSON-RPC "method not found". */
const METHOD_NOT_FOUND = -32601
/** `slash.exec` error for a command the gateway does not execute. */
const UNSUPPORTED_COMMAND = "unsupported_command"
const SETTLED_PROMPTS_KEPT = 500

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

/** A stored row's display text: string content as is; a parts list joined, non-text parts labelled. */
function rowText(content: unknown): string | undefined {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return undefined
  return content
    .map((part) =>
      typeof part === "string"
        ? part
        : typeof part?.text === "string"
          ? part.text
          : part?.type
            ? String(part.type).includes("image")
              ? "[image]"
              : `[${part.type}]`
            : "",
    )
    .filter(Boolean)
    .join("\n")
}

/** Completion labels come from the gateway and the filesystem; only `text` is inserted, unchanged. */
function toCompletion(item: { text: string; display?: string | null; meta?: string | null }): Completion {
  return {
    text: item.text,
    display: sanitizeTerminalText(item.display ?? item.text),
    meta: item.meta ? sanitizeTerminalText(item.meta) : undefined,
  }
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
  private gatewayPid: number | undefined
  private seq = 0
  private readonly eventListeners = new Set<Listener<RuntimeEvent>>()
  private readonly exitListeners = new Set<Listener<string>>()
  private requestHandler: ((request: UserRequest) => Promise<UserResponse>) | undefined
  private capabilities: RuntimeCapabilities | undefined
  private readonly install: HermesInstall
  private stopping = false
  /** How Zynk reaches the gateway; set by start(). */
  transport: GatewayTransport = "ws"
  private contract: CreationContract | undefined
  /** Sessions this connection created or resumed, with the subscription to detach on exit. */
  private readonly subscriptions = new Map<string, string>()
  /** Prompt ids the gateway acknowledged; replays of these are ignored. Bounded, oldest dropped first. */
  private readonly settledPrompts = new Set<string>()
  /** Prompt ids being asked or sent now, so a replay arriving meanwhile is not asked twice. */
  private readonly promptsInFlight = new Set<string>()
  /** Answers the user gave whose respond call failed; a replay of the prompt resends them. */
  private readonly unsentPromptAnswers = new Map<string, { choice: ApprovalChoice } | { answer: string }>()
  private heartbeat: ReturnType<typeof setInterval> | undefined
  private reconnecting = false
  /** Sessions with a turn in flight, from message.start / message.complete. */
  private readonly runningSessions = new Set<string>()

  constructor(private readonly options: HermesRuntimeOptions = {}) {
    this.install = options.install ?? locateHermes()
  }

  get installation(): HermesInstall {
    return this.install
  }

  processId(): number | undefined {
    return this.gatewayPid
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
      this.transport = "stdio"
      peer = await this.connect(this.options.channelFactory)
    } else {
      try {
        peer = await this.attach({ start: true })
      } catch (error) {
        if (error instanceof AttachError && error.terminal) throw error
        // No gateway could be attached or started: a private stdio gateway still works, but it
        // holds the profile so no other Hermes client can start one while Zynk runs.
        this.options.log?.(
          `[launch] gateway attach failed (${String(error)}); starting a private stdio gateway`,
        )
        peer = await this.spawnStdio()
      }
    }

    const declared = await peer
      .call<{ server_requests?: string[] }>("client.capabilities", { server_requests: true })
      .catch(() => ({ server_requests: [] as string[] }))
    if (this.transport === "ws") await this.describe(peer)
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

  /** Attaches to the profile gateway over WebSocket (starting it when `start`), and waits for ready. */
  private async attach(mode: { start?: boolean; recover?: boolean }): Promise<JsonRpcPeer> {
    const grant = await attachGateway(hermesCommand(this.install), mode)
    this.transport = "ws"
    return this.connect(() => openGatewaySocket(grant))
  }

  private async spawnStdio(): Promise<JsonRpcPeer> {
    this.transport = "stdio"
    try {
      return await this.connect(() => this.spawnGateway("hermes-env"))
    } catch (error) {
      if (!(error instanceof StartupExit) || error.code !== BOOTSTRAP_FALLBACK_EXIT) throw error
      this.options.log?.("[launch] Hermes launch env unavailable; falling back to a direct gateway spawn")
      this.launchMode = "direct"
      return this.connect(() => this.spawnGateway("direct"))
    }
  }

  /** Reads which `session.create` sources and parameters this gateway accepts. */
  private async describe(peer: JsonRpcPeer): Promise<void> {
    const raw = await peer.call<{ session_create?: Partial<CreationContract> }>("runtime.describe", {})
    this.contract = {
      sources: raw.session_create?.sources ?? [],
      parameters: raw.session_create?.parameters ?? [],
    }
  }

  private startHeartbeat(peer: JsonRpcPeer): void {
    this.stopHeartbeat()
    this.heartbeat = setInterval(() => {
      peer.call("gateway.ping", {}, HEARTBEAT_INTERVAL_MS * 3).catch(() => {
        if (this.peer !== peer || this.stopping) return
        this.options.log?.("[gateway] heartbeat unanswered; reconnecting")
        this.kill?.()
      })
    }, HEARTBEAT_INTERVAL_MS)
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = undefined
  }

  /**
   * The socket dropped while Zynk still runs (gateway restart, idle exit, update): attach again with
   * a fresh ticket and resume every session this client held. A running turn keeps going on the
   * gateway meanwhile; only after every attempt fails is the runtime reported as gone.
   */
  private async reconnect(code: number): Promise<void> {
    if (this.reconnecting) return
    this.reconnecting = true
    this.stopHeartbeat()
    this.options.log?.(`[gateway] connection closed (${code}); reconnecting`)
    try {
      for (let attempt = 1; attempt <= RECONNECT_ATTEMPTS && !this.stopping; attempt++) {
        await Bun.sleep(Math.min(RECONNECT_BASE_MS * 2 ** (attempt - 1), RECONNECT_MAX_MS))
        try {
          const peer = await this.attach({ recover: attempt <= RECOVER_ATTEMPTS })
          await peer.call("client.capabilities", { server_requests: true }).catch(() => {})
          await this.describe(peer)
          for (const sessionId of [...this.subscriptions.keys()]) await this.resubscribe(peer, sessionId)
          this.options.log?.(`[gateway] reconnected after ${attempt} attempt(s)`)
          return
        } catch (error) {
          this.options.log?.(`[gateway] reconnect attempt ${attempt} failed: ${String(error)}`)
          if (error instanceof AttachError && error.terminal) break
        }
      }
      if (!this.stopping) for (const l of this.exitListeners) l(`Lost the Hermes gateway (code ${code})`)
    } finally {
      this.reconnecting = false
    }
  }

  /**
   * One session that ended on the gateway while the socket was down must not fail the whole
   * reconnect: it is dropped and the others are resumed. `running` comes from the resume snapshot,
   * since a `message.complete` sent during the outage never reached this client.
   */
  private async resubscribe(peer: JsonRpcPeer, sessionId: string): Promise<void> {
    try {
      const raw = (await peer.call("session.resume", {
        session_id: sessionId,
        display_projection: true,
      })) as { subscription_id?: string; running?: boolean | null }
      if (raw.subscription_id) this.subscriptions.set(sessionId, raw.subscription_id)
      if (raw.running) this.runningSessions.add(sessionId)
      else this.runningSessions.delete(sessionId)
    } catch (error) {
      // Only an answered error means the session is gone; a timeout or closed socket retries the attach.
      if (!(error instanceof RpcError) || error instanceof RpcTimeoutError) throw error
      this.subscriptions.delete(sessionId)
      this.runningSessions.delete(sessionId)
      this.options.log?.(`[gateway] session ${sessionId} not resumed after reconnect: ${error.message}`)
    }
  }

  private async connect(factory: () => GatewayChannel): Promise<JsonRpcPeer> {
    const { channel, kill, exited, pid } = factory()
    this.kill = kill
    this.gatewayPid = pid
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
      const { type, payload } = parsed.data
      const sessionId = parsed.data.session_id ?? ""
      if (type === "gateway.ready") {
        ready = true
        if ((payload as { heartbeat?: boolean } | undefined)?.heartbeat) this.startHeartbeat(peer)
        markReady()
      }
      if (type === "approval.request" || type === "clarify.request") {
        void this.answerPromptEvent(type, sessionId, payload as PromptEventPayload)
        return
      }
      if (type === "message.start") this.runningSessions.add(sessionId)
      else if (type === "message.complete") this.runningSessions.delete(sessionId)
      this.dispatchEvent(type, sessionId, payload)
    })
    peer.onRequest((method, params) => this.answerServerRequest(method, params))
    void peer.run().catch(() => {})
    void exited.then((code) => {
      peer.close(new Error(`Hermes gateway exited (${code})`))
      if (this.peer !== peer) return
      // Exits before readiness are startup failures, reported by the race below, not runtime crashes.
      if (!ready || this.stopping) return
      if (this.transport === "ws") void this.reconnect(code)
      else for (const l of this.exitListeners) l(`Hermes gateway exited with code ${code}`)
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
    this.stopHeartbeat()
    // Detach rather than close: the gateway ends a session once no viewer is left, and never stops a running turn.
    if (this.transport === "ws")
      await Promise.all([...this.subscriptions.keys()].map((id) => this.closeSession(id, DETACH_TIMEOUT_MS)))
    this.peer?.close(new Error("Runtime stopped"))
    this.kill?.()
  }

  async createSession(options: { cwd: string; cols?: number; model?: string }): Promise<SessionHandle> {
    if (this.transport === "stdio") {
      const raw = await this.rpc("session.create", {
        cwd: options.cwd,
        cwd_explicit: true,
        cols: options.cols ?? 100,
        source: "zynk",
        ...(options.model ? { model: options.model } : {}),
      })
      return this.toHandle(SessionCreateResultWire.parse(raw))
    }
    if (this.contract && !this.contract.sources.includes(LAUNCH_SOURCE))
      throw new Error(`This Hermes gateway does not accept "${LAUNCH_SOURCE}" sessions`)
    const wanted: Record<string, unknown> = {
      source: LAUNCH_SOURCE,
      request_id: crypto.randomUUID(),
      cwd: options.cwd,
      cwd_explicit: true,
      client: { name: CLIENT_NAME },
      ...(options.model ? { model: options.model } : {}),
    }
    const accepted = new Set(this.contract?.parameters ?? [])
    const params = Object.fromEntries(Object.entries(wanted).filter(([key]) => accepted.has(key)))
    return this.adopt(await this.rpc("session.create", params))
  }

  async resumeSession(id: string, options: { cols?: number } = {}): Promise<SessionHandle> {
    if (this.transport === "stdio") {
      const raw = await this.rpc("session.resume", {
        session_id: id,
        cols: options.cols ?? 100,
        source: "zynk",
      })
      return this.toHandle(SessionCreateResultWire.parse(raw))
    }
    return this.adopt(await this.rpc("session.resume", { session_id: id, display_projection: true }))
  }

  /** Reads a canonical session snapshot: display rows when sent, else stored rows with their text. */
  private adopt(value: unknown): SessionHandle {
    const raw = value as {
      session_id?: string
      subscription_id?: string
      messages?: { content?: unknown }[]
      display_messages?: unknown[]
    }
    if (raw.session_id && raw.subscription_id) this.subscriptions.set(raw.session_id, raw.subscription_id)
    const stored = (raw.messages ?? []).map((row) => ({ ...row, text: rowText(row.content) }))
    const messages = Array.isArray(raw.display_messages) ? raw.display_messages : stored
    return this.toHandle(SessionCreateResultWire.parse({ ...raw, messages }))
  }

  get filtersSessionsByWorkspace(): boolean {
    return this.transport === "ws"
  }

  async listSessions(limit = 50, options: SessionListOptions = {}): Promise<SessionSummary[]> {
    // The canonical list defaults to live sessions; stored ones are what a picker resumes.
    const params =
      this.transport === "ws"
        ? { limit, scope: "stored", picker: true, ...(options.workspace ? { workspace: options.workspace } : {}) }
        : { limit }
    if (this.transport === "stdio" && options.workspace) return []
    const raw = SessionListResultWire.parse(await this.rpc("session.list", params))
    return raw.sessions.map((s) => ({
      id: s.id,
      title: sanitizeTerminalText(s.title || "Untitled session"),
      preview: sanitizeTerminalText(s.preview ?? ""),
      startedAt: s.started_at ?? undefined,
      messageCount: s.message_count ?? undefined,
      source: s.source ?? undefined,
      cwd: s.cwd ? sanitizeTerminalText(s.cwd) : undefined,
      gitBranch: s.git_branch ? sanitizeTerminalText(s.git_branch) : undefined,
      model: s.model ? sanitizeTerminalText(s.model) : undefined,
      lastActiveAt: s.last_active_at ?? undefined,
      running: s.running ?? undefined,
    }))
  }

  async readSessionMessages(sessionId: string, limit: number): Promise<StoredMessage[]> {
    if (this.transport !== "ws") throw new Error("Reading a stored session needs the Hermes gateway")
    const raw = SessionTranscriptResultWire.parse(
      await this.rpc("session.transcript", { session_id: sessionId, limit, order: "latest" }),
    )
    return raw.rows
      .filter((row) => row.row_kind !== "compaction" && (row.role === "user" || row.role === "assistant"))
      .map((row) => ({
        role: row.role,
        text: sanitizeTerminalText(row.text ?? ""),
        timestamp: row.timestamp ?? undefined,
      }))
      .filter((m) => m.text.trim())
  }

  async closeSession(id: string, timeoutMs?: number): Promise<void> {
    if (this.transport === "stdio") {
      await this.rpc("session.close", { session_id: id }).catch(() => {})
      return
    }
    const subscription = this.subscriptions.get(id)
    this.subscriptions.delete(id)
    if (!subscription) return
    await this.rpc(
      "session.detach",
      { session_id: id, subscription_id: subscription, end_reason: SHUTDOWN_REASON },
      timeoutMs,
    ).catch(() => {})
  }

  /**
   * Sends a prompt. While a turn runs, Zynk chooses the behaviour itself instead of inheriting
   * Hermes' `display.busy_input_mode` (whose default interrupts and restarts the task).
   */
  async submit(sessionId: string, text: string, options: { busy?: BusyMode } = {}): Promise<SubmitOutcome> {
    // The canonical surface requires an input id per submission; a retry with the same id is deduplicated.
    const inputId = () => (this.transport === "ws" ? { input_id: crypto.randomUUID() } : {})
    const plain = async (extra: Record<string, unknown> = {}) => {
      const status =
        PromptSubmitResultWire.parse(
          await this.rpc("prompt.submit", { session_id: sessionId, text, ...inputId(), ...extra }),
        ).status ?? "streaming"
      // Canonical admission answers "queued" even on an idle session, whose turn starts at once.
      const idle = !this.runningSessions.has(sessionId)
      return this.transport === "ws" && status === "queued" && !extra.queued && idle ? "streaming" : status
    }
    const correction = async (method: "session.steer" | "session.redirect") => {
      try {
        const r = (await this.rpc(method, { session_id: sessionId, text, ...inputId() })) as {
          status?: string
        }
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
    return raw.items.map(toCompletion)
  }

  async completePath(word: string, sessionId?: string): Promise<Completion[]> {
    const raw = CompletionItemsWire.parse(
      await this.rpc("complete.path", { word, ...(sessionId ? { session_id: sessionId } : {}) }),
    )
    return raw.items.map(toCompletion)
  }

  async runCommand(sessionId: string, command: string): Promise<CommandResult> {
    let result: unknown
    try {
      result = await this.rpc("slash.exec", { session_id: sessionId, command }, 120_000)
    } catch (error) {
      // The gateway runs only some slash commands itself; the rest belong to Hermes' own terminal.
      if (error instanceof RpcError && error.message.includes(UNSUPPORTED_COMMAND))
        throw new Error("Hermes does not run this command through the gateway Zynk is attached to")
      throw error
    }
    const raw = SlashExecResultWire.parse(result)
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

  /** Runs a client command against this runtime; the UI supplies only its own hooks. */
  /**
   * Runs a Hermes client command through its own RPC. Attached over WebSocket, the gateway serves
   * only the canonical methods and answers the rest as unknown (-32601); the command then resolves
   * false so the caller sends the line through `slash.exec`, which runs `/status`, `/help` and the
   * other commands the gateway executes itself.
   */
  async runClientCommand(sessionId: string, line: string, ui: ClientCommandUi): Promise<boolean> {
    const client = resolveClientCommand(line)
    if (!client) return false
    try {
      await CLIENT_COMMANDS[client.name]!(client.args, {
        ...ui,
        hermes: this,
        sessionId,
        adoptSession: (result) => ui.adoptSession(this.handleFromResult(result)),
      })
    } catch (error) {
      if (error instanceof RpcError && error.code === METHOD_NOT_FOUND) return false
      throw error
    }
    return true
  }

  async listSubagents(sessionId: string): Promise<RuntimeSubagent[]> {
    const raw = SubagentListWire.parse(await this.request("subagent.list", { session_id: sessionId }))
    return (raw.subagents ?? []).map((a) => ({
      id: a.subagent_id,
      parentId: a.parent_id ? sanitizeTerminalText(a.parent_id) : undefined,
      depth: a.depth ?? 0,
      goal: sanitizeTerminalText(a.goal || a.subagent_id),
      status: sanitizeTerminalText(a.status ?? "unknown"),
      model: a.model ? sanitizeTerminalText(a.model) : undefined,
      toolCount: a.tool_count ?? undefined,
      lastTool: a.last_tool ? sanitizeTerminalText(a.last_tool) : undefined,
      startedAt: toEpochSeconds(a.started_at),
    }))
  }

  async tailSubagent(sessionId: string, subagentId: string): Promise<SubagentTail> {
    const raw = SubagentTailWire.parse(
      await this.request("subagent.tail", { session_id: sessionId, subagent_id: subagentId }),
    )
    return {
      available: !!raw.available,
      text: sanitizeTerminalText(raw.text ?? ""),
      truncated: !!raw.truncated,
    }
  }

  async interruptSubagent(sessionId: string, subagentId: string): Promise<void> {
    await this.request("subagent.interrupt", { session_id: sessionId, subagent_id: subagentId })
  }

  async listProcesses(sessionId: string): Promise<RuntimeBackgroundProcess[]> {
    const raw = ProcessListWire.parse(await this.request("process.list", { session_id: sessionId }))
    return (raw.processes ?? []).map((p) => {
      const tail = p.output_tail || p.output_preview
      return {
        id: sanitizeTerminalText(p.session_id),
        command: sanitizeTerminalText(p.command || p.session_id),
        pid: p.pid ?? undefined,
        uptimeS: p.uptime_seconds ?? undefined,
        status: sanitizeTerminalText(p.status || "running"),
        outputTail: tail ? sanitizeTerminalText(tail) : undefined,
      }
    })
  }

  async killProcess(sessionId: string, processId: string): Promise<void> {
    await this.request("process.kill", { session_id: sessionId, process_id: processId })
  }

  async listSpawnTrees(limit: number): Promise<SpawnTreeEntry[]> {
    const raw = SpawnTreeListWire.parse(await this.request("spawn_tree.list", { cross_session: true, limit }))
    return (raw.entries ?? []).map((e) => ({
      path: e.path,
      label: sanitizeTerminalText(e.label ?? e.path),
      startedAt: toEpochSeconds(e.started_at),
    }))
  }

  async loadSpawnTree(path: string): Promise<RuntimeSubagent[]> {
    const raw = SpawnTreeLoadWire.parse(await this.request("spawn_tree.load", { path }))
    const treeEnd = toEpochSeconds(raw.finished_at)
    // A saved tree is a snapshot: "running" means it was running when saved, not now. Show it as
    // incomplete and end its bar at the tree's own recorded end, never at the current time.
    return (raw.subagents ?? []).map((a, index): RuntimeSubagent => {
      const node: RuntimeSubagent = {
        id: sanitizeTerminalText(a.id ?? a.subagent_id ?? `${path}#${index}`),
        parentId: a.parentId ? sanitizeTerminalText(a.parentId) : undefined,
        depth: a.depth ?? 0,
        goal: sanitizeTerminalText(a.goal ?? a.id ?? "subagent"),
        status: sanitizeTerminalText(a.status ?? "unknown"),
        model: a.model ? sanitizeTerminalText(a.model) : undefined,
        toolCount: a.toolCount ?? undefined,
        startedAt: toEpochSeconds(a.startedAt),
        durationS: a.durationSeconds ?? undefined,
        outputTokens: a.outputTokens ?? undefined,
        apiCalls: a.apiCalls ?? undefined,
      }
      if (node.status !== "running" && node.status !== "queued") return node
      return {
        ...node,
        status: "incomplete",
        durationS:
          node.durationS ?? (treeEnd && node.startedAt ? Math.max(0, treeEnd - node.startedAt) : undefined),
      }
    })
  }

  /** Same source the Hermes TUI reads: config.get full → paste_collapse_* (0 disables). */
  async pasteLimits(): Promise<ComposerPasteLimits> {
    const raw = ConfigFullWire.parse(await this.request("config.get", { key: "full" }))
    return pasteLimitsFromConfig(raw.config ?? undefined)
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

  /** Session yolo through `config.set`: the gateway reports back whether it is on. Deny rules and the hard floor still apply. */
  async enableAutoApprove(sessionId: string): Promise<boolean> {
    try {
      const reply = await this.request<{ value?: string }>("config.set", {
        key: "yolo",
        session_id: sessionId,
        value: "on",
      })
      return reply.value === "1"
    } catch (error) {
      this.options.log?.(`[approvals] could not enable auto-approve: ${String(error)}`)
      return false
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

  /**
   * On the canonical surface approvals and clarifies arrive as events and are settled with
   * `approval.respond` / `clarify.respond`, whose parameter sets are exact. Replayed events repeat a
   * prompt id; each is answered once. Fails closed like the stdio path.
   */
  private async answerPromptEvent(
    type: "approval.request" | "clarify.request",
    sessionId: string,
    p: PromptEventPayload,
  ): Promise<void> {
    const id = p.prompt_id
    if (!id || p.execution_generation === undefined) return
    if (this.settledPrompts.has(id) || this.promptsInFlight.has(id)) return
    this.promptsInFlight.add(id)
    const control = { session_id: sessionId, execution_generation: p.execution_generation, prompt_id: id }
    try {
      // An answer the gateway never acknowledged (socket dropped) is resent on replay, not asked again.
      const answer = this.unsentPromptAnswers.get(id) ?? (await this.askPrompt(type, sessionId, id, p))
      this.unsentPromptAnswers.set(id, answer)
      await this.rpc(type === "approval.request" ? "approval.respond" : "clarify.respond", {
        ...control,
        ...answer,
      })
      this.unsentPromptAnswers.delete(id)
      this.settledPrompts.add(id)
      if (this.settledPrompts.size > SETTLED_PROMPTS_KEPT)
        this.settledPrompts.delete(this.settledPrompts.values().next().value!)
    } catch (error) {
      this.options.log?.(`[prompt] ${type} ${id} not settled: ${String(error)}`)
    } finally {
      this.promptsInFlight.delete(id)
    }
  }

  /** Asks the UI; with no handler the answer fails closed (deny, empty clarify). */
  private async askPrompt(
    type: "approval.request" | "clarify.request",
    sessionId: string,
    id: string,
    p: PromptEventPayload,
  ): Promise<{ choice: ApprovalChoice } | { answer: string }> {
    const handler = this.requestHandler
    if (type === "approval.request") {
      const response = handler
        ? await handler({
            kind: "approval",
            requestId: id,
            sessionId,
            command: sanitizeTerminalText(p.command ?? ""),
            description: sanitizeTerminalText(p.description ?? ""),
            choices: p.choices?.length ? (p.choices as ApprovalChoice[]) : ["once", "deny"],
          })
        : undefined
      return { choice: response?.kind === "approval" ? response.choice : "deny" }
    }
    const response = handler
      ? await handler({
          kind: "clarify",
          requestId: id,
          sessionId,
          questions: [
            {
              id,
              question: sanitizeTerminalText(p.question ?? ""),
              choices: (p.choices ?? []).map(sanitizeTerminalText),
              multiSelect: p.multi_select ?? false,
            },
          ],
        })
      : undefined
    return { answer: response?.kind === "clarify" ? (response.answers[id] ?? "") : "" }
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

  private spawnGateway(mode: LaunchMode): GatewayChannel {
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
      pid: proc.pid,
    }
  }
}
