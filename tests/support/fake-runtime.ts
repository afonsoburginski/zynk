import type {
  RuntimeEvent,
  RuntimeEventBody,
  UserRequest,
  UserResponse,
} from "../../src/runtime/contracts/events"
import type {
  AgentRuntime,
  CommandEntry,
  CommandResult,
  Completion,
  ComposerPasteLimits,
  RuntimeCapabilities,
  RuntimeSubagent,
  SessionHandle,
  SessionSummary,
  SpawnTreeEntry,
  SubagentTail,
  SubmitOutcome,
} from "../../src/runtime/contracts/runtime"

/** Deterministic runtime for component tests. Not evidence of Hermes compatibility; see tests/integration. */
export class FakeRuntime implements AgentRuntime {
  readonly name = "fake"
  private listeners = new Set<(e: RuntimeEvent) => void>()
  private seq = 0
  requestHandler?: (r: UserRequest) => Promise<UserResponse>
  submitted: string[] = []
  interrupted = 0
  script: RuntimeEventBody[] = []
  /** Local process id the sidebar lists descendants of; unset means the runtime exposes none. */
  pid: number | undefined
  /** Set to expose the optional subagent methods; left unset, the UI hides the subagent views. */
  subagents: RuntimeSubagent[] | undefined
  spawnTrees: SpawnTreeEntry[] = []
  pastePolicy: ComposerPasteLimits | undefined
  interruptedAgents: string[] = []

  processId() {
    return this.pid
  }

  /** Optional capability methods; undefined until enableSubagents() so the UI sees a runtime without them. */
  listSubagents?: () => Promise<RuntimeSubagent[]>
  tailSubagent?: (sessionId: string, subagentId: string) => Promise<SubagentTail>
  interruptSubagent?: (sessionId: string, subagentId: string) => Promise<void>
  listSpawnTrees?: () => Promise<SpawnTreeEntry[]>
  loadSpawnTree?: (path: string) => Promise<RuntimeSubagent[]>
  pasteLimits?: () => Promise<ComposerPasteLimits>

  enableSubagents(agents: RuntimeSubagent[] = []) {
    this.subagents = agents
    this.listSubagents = async () => this.subagents ?? []
    this.tailSubagent = async (_sid, id) => ({
      available: true,
      text: `transcript of ${id}`,
      truncated: false,
    })
    this.interruptSubagent = async (_sid, id) => {
      this.interruptedAgents.push(id)
    }
    this.listSpawnTrees = async () => this.spawnTrees
    this.loadSpawnTree = async (path) =>
      this.subagents ?? [{ id: path, depth: 0, goal: path, status: "done" }]
    this.pasteLimits = async () => this.pastePolicy ?? { lines: 5, chars: 2000 }
  }

  async start(): Promise<RuntimeCapabilities> {
    return {
      methods: new Set(),
      serverRequests: new Set(["approval"]),
      sessions: true,
      interrupt: true,
      slashCommands: true,
      pathCompletion: true,
      subagents: false,
    }
  }
  async stop() {}
  onEvent(l: (e: RuntimeEvent) => void) {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  onRequest(h: (r: UserRequest) => Promise<UserResponse>) {
    this.requestHandler = h
  }
  onExit() {
    return () => {}
  }
  emit(body: RuntimeEventBody, sessionId = "s1") {
    const event = { ...body, sessionId, seq: ++this.seq, at: Date.now(), origin: "runtime" } as RuntimeEvent
    for (const l of this.listeners) l(event)
  }
  async createSession(): Promise<SessionHandle> {
    return { id: "s1", info: { model: "test-model", cwd: "/tmp/project", branch: "main" }, history: [] }
  }
  async resumeSession(id: string): Promise<SessionHandle> {
    return { id, info: { model: "test-model" }, history: [{ role: "user", text: "earlier question" }] }
  }
  async listSessions(): Promise<SessionSummary[]> {
    return [{ id: "old", title: "Earlier session", preview: "earlier question", messageCount: 2 }]
  }
  async closeSession() {}
  async submit(_sid: string, text: string): Promise<SubmitOutcome> {
    this.submitted.push(text)
    queueMicrotask(() => {
      for (const body of this.script) this.emit(body)
    })
    return "streaming"
  }
  async interrupt() {
    this.interrupted++
    return true
  }
  async listCommands(): Promise<CommandEntry[]> {
    return [
      { name: "model", description: "Switch model", category: "Session", source: "runtime" },
      { name: "new", description: "Runtime new", category: "Session", source: "runtime" },
    ]
  }
  async completeSlash(): Promise<Completion[]> {
    return []
  }
  async completePath(word: string): Promise<Completion[]> {
    return [{ text: `@${word}src/`, display: "src/", meta: "dir" }]
  }
  async runCommand(_sid: string, command: string): Promise<CommandResult> {
    return { output: `ran ${command}` }
  }
}
