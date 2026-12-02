import type { ClientCommandUi } from "./client-commands"
import type { RuntimeEvent, SessionInfo, UserRequest, UserResponse } from "./events"

export interface RuntimeCapabilities {
  /** Methods the connected backend declared; the UI hides features whose methods are absent. */
  methods: ReadonlySet<string>
  serverRequests: ReadonlySet<string>
  sessions: boolean
  interrupt: boolean
  slashCommands: boolean
  pathCompletion: boolean
  subagents: boolean
}

export interface TranscriptEntry {
  role: "user" | "assistant" | "tool" | "system"
  text: string
  toolName?: string
}

export interface SessionHandle {
  id: string
  storedId?: string
  info: SessionInfo
  history: TranscriptEntry[]
}

export interface SessionSummary {
  id: string
  title: string
  preview: string
  startedAt?: number
  messageCount?: number
  source?: string
  /** Directory the conversation started in; known only to runtimes that record it. */
  cwd?: string
  gitBranch?: string
  model?: string
  lastActiveAt?: number
  running?: boolean
}

export interface SessionListOptions {
  /** Only conversations of this folder (its repository root, else the folder itself). */
  workspace?: string
}

/** One stored message, read without attaching to the session. */
export interface StoredMessage {
  role: string
  text: string
  timestamp?: number
}

export interface CommandEntry {
  name: string
  description: string
  category: string
  source: "runtime" | "skill"
}

export interface Completion {
  text: string
  display: string
  meta?: string
}

export type SubmitOutcome = "streaming" | "queued" | "steered" | "redirected"

/**
 * What a prompt sent during a running turn does: `steer` adds it to the running task after the
 * current action (work continues), `queue` runs it after the task, `interrupt` redirects the task.
 */
export type BusyMode = "steer" | "queue" | "interrupt"

export interface CommandResult {
  output?: string
  /** A prompt the command expanded to; the caller submits it as a normal turn. */
  submit?: string
  /** Text the command wants placed in the composer. */
  prefill?: string
  notice?: string
}

/** A subagent as the runtime reports it; text fields are already sanitized. Times are epoch seconds. */
export interface RuntimeSubagent {
  id: string
  parentId?: string
  depth: number
  goal: string
  status: string
  model?: string
  toolCount?: number
  lastTool?: string
  startedAt?: number
  durationS?: number
  outputTokens?: number
  apiCalls?: number
}

export interface SubagentTail {
  available: boolean
  text: string
  truncated: boolean
}

/** A process the agent left running in the background (a dev server, a watcher). */
export interface RuntimeBackgroundProcess {
  id: string
  command: string
  pid?: number
  uptimeS?: number
  /** `running` while it lives; the runtime keeps exited ones listed for a while. */
  status: string
  /** The last lines it printed, when the runtime keeps them. */
  outputTail?: string
}

export interface SpawnTreeEntry {
  path: string
  label: string
  startedAt?: number
}

export interface ComposerPasteLimits {
  lines: number
  chars: number
}

export interface AgentRuntime {
  readonly name: string
  start(): Promise<RuntimeCapabilities>
  stop(): Promise<void>
  /**
   * OS process id of the backend when it runs as a local child process. The sidebar lists that
   * process's descendants; a runtime that is remote or in-process omits it or returns undefined.
   */
  processId?(): number | undefined
  onEvent(listener: (event: RuntimeEvent) => void): () => void
  onRequest(handler: (request: UserRequest) => Promise<UserResponse>): void
  onExit(listener: (reason: string) => void): () => void

  createSession(options: { cwd: string; cols?: number; model?: string }): Promise<SessionHandle>
  resumeSession(id: string, options?: { cols?: number }): Promise<SessionHandle>
  listSessions(limit?: number, options?: SessionListOptions): Promise<SessionSummary[]>
  /** Whether `listSessions` honours `workspace`. */
  readonly filtersSessionsByWorkspace?: boolean
  /** The newest `limit` messages of a stored session, oldest first, without resuming it. */
  readSessionMessages?(sessionId: string, limit: number): Promise<StoredMessage[]>
  closeSession(id: string): Promise<void>

  submit(sessionId: string, text: string, options?: { busy?: BusyMode }): Promise<SubmitOutcome>
  interrupt(sessionId: string): Promise<boolean>

  listCommands(sessionId?: string): Promise<CommandEntry[]>
  completeSlash(text: string, sessionId?: string): Promise<Completion[]>
  completePath(word: string, sessionId?: string): Promise<Completion[]>
  runCommand(sessionId: string, command: string): Promise<CommandResult>

  /** Optional: the UI checks each method and hides the feature when a runtime lacks it. Runs a Hermes client command (/model, /reasoning, ...); resolves false when the line is not one. */
  runClientCommand?(sessionId: string, line: string, ui: ClientCommandUi): Promise<boolean>
  /** Stops the runtime from asking approvals in this session; resolves whether auto-approve is now on. Deny rules still apply. */
  enableAutoApprove?(sessionId: string): Promise<boolean>
  listSubagents?(sessionId: string): Promise<RuntimeSubagent[]>
  tailSubagent?(sessionId: string, subagentId: string): Promise<SubagentTail>
  interruptSubagent?(sessionId: string, subagentId: string): Promise<void>
  /** Saved spawn trees across sessions, newest first. */
  listSpawnTrees?(limit: number): Promise<SpawnTreeEntry[]>
  /** Agents of a saved tree. A tree is a snapshot, so agents still "running" in it come back as "incomplete". */
  loadSpawnTree?(path: string): Promise<RuntimeSubagent[]>
  pasteLimits?(): Promise<ComposerPasteLimits>
  /** Background processes the session's agent started. */
  listProcesses?(sessionId: string): Promise<RuntimeBackgroundProcess[]>
  killProcess?(sessionId: string, processId: string): Promise<void>
}
