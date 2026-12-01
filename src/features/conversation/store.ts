import type { RuntimeEvent, SessionInfo, TodoItem, UsageSnapshot } from "../../runtime/contracts/events"
import type { TranscriptEntry } from "../../runtime/contracts/runtime"

/** `unfinished`: the turn ended before the runtime reported this tool as complete. */
export type ToolState = "running" | "done" | "unfinished"

export interface ToolItem {
  kind: "tool"
  id: string
  name: string
  label?: string
  preview?: string
  state: ToolState
  durationS?: number
  summary?: string
  resultText?: string
  inlineDiff?: string
  startedAt: number
  args?: Record<string, unknown>
}

export type TranscriptItem =
  | { kind: "user"; id: string; text: string; queued?: boolean }
  | { kind: "assistant"; id: string; text: string; streaming: boolean }
  | ToolItem
  | { kind: "notice"; id: string; level: "info" | "warn" | "error" | "success"; text: string }
  | { kind: "command"; id: string; command: string; output: string }
  | { kind: "side"; id: string; sideKind: "btw" | "background"; question?: string; text: string }
  | {
      kind: "turn"
      id: string
      status: "complete" | "error" | "interrupted"
      /** Measured by Zynk from submit to completion; not a backend value. */
      durationS?: number
      /** When the turn ended, for the "finished" mark in the sidebar. */
      endedAt: number
      toolNames: string[]
      outputTokens?: number
      contextPercent?: number
    }

export type TurnPhase = "idle" | "submitting" | "streaming"

/** A delegated child as its events and the runtime's roster report it. */
export interface LiveSubagent {
  id: string
  goal: string
  running: boolean
  status?: string
  lastTool?: string
  /** Tools the child called: the file tree reloads as this grows. */
  toolCalls: number
  /** Files the child reported writing when it finished. */
  filesWritten: string[]
  /** When Zynk first heard of it. */
  startedAt: number
  /** When Zynk last heard about it, from an event or the roster. */
  updatedAt: number
}

/** A process the agent left running in the background, as the runtime lists it. */
export interface BackgroundProcess {
  id: string
  command: string
  running: boolean
  status: string
  uptimeS?: number
  outputTail?: string
  /** From the uptime the runtime reported when Zynk first saw it, so elapsed time keeps counting. */
  startedAt: number
  /** When Zynk saw it stop. */
  endedAt?: number
}

export interface ProcessRosterEntry {
  id: string
  command: string
  running: boolean
  status: string
  uptimeS?: number
  outputTail?: string
}

/** One live child in the runtime's roster. Children missing from a fetched roster have finished. */
export interface RosterEntry {
  id: string
  goal: string
  running: boolean
  status: string
  lastTool?: string
}

/**
 * The roster leaves out a child that was just accepted and has not registered yet, so a child heard
 * from this recently is not closed for being absent.
 */
export const ROSTER_GRACE_MS = 5000

const MS_PER_SECOND = 1000

export interface ConversationState {
  sessionId?: string
  title?: string
  info: SessionInfo
  usage?: UsageSnapshot
  items: TranscriptItem[]
  phase: TurnPhase
  thinking?: string
  reasoning: string
  todos: TodoItem[]
  /** Delegated children by id. A child keeps running after the turn that spawned it ends. */
  subagents: Record<string, LiveSubagent>
  /** Background processes the agent started, by runtime id. They outlive turns too. */
  processes: Record<string, BackgroundProcess>
  turnStartedAt?: number
  /** Number of items that existed when the current turn began; used to scope the activity summary. */
  turnStartIndex: number
}

export const initialConversation: ConversationState = {
  info: {},
  items: [],
  phase: "idle",
  reasoning: "",
  todos: [],
  subagents: {},
  processes: {},
  turnStartIndex: 0,
}

export type ConversationAction =
  | { type: "runtime"; event: RuntimeEvent }
  | {
      type: "session.loaded"
      sessionId: string
      info: SessionInfo
      history: TranscriptEntry[]
      title?: string
    }
  | { type: "user.submit"; text: string; queued?: boolean }
  | { type: "submit.failed"; message: string }
  | { type: "command.output"; command: string; output: string }
  | { type: "notice"; level: "info" | "warn" | "error" | "success"; text: string }
  | { type: "clear" }
  | { type: "subagents.roster"; roster: RosterEntry[]; at: number }
  | { type: "processes.roster"; roster: ProcessRosterEntry[]; at: number }

let counter = 0
const nextId = (prefix: string) => `${prefix}-${++counter}`

function lastStreamingAssistant(items: TranscriptItem[], from: number): number {
  for (let i = items.length - 1; i >= from; i--) {
    const item = items[i]!
    if (item.kind === "assistant" && item.streaming) return i
    if (item.kind === "user") break
  }
  return -1
}

function replaceAt<T>(list: T[], index: number, value: T): T[] {
  const copy = list.slice()
  copy[index] = value
  return copy
}

function historyToItems(history: TranscriptEntry[]): TranscriptItem[] {
  return history.flatMap<TranscriptItem>((entry) => {
    if (entry.role === "user") return [{ kind: "user", id: nextId("u"), text: entry.text }]
    if (entry.role === "assistant")
      return [{ kind: "assistant", id: nextId("a"), text: entry.text, streaming: false }]
    if (entry.role === "tool")
      return [
        {
          kind: "tool",
          id: nextId("t"),
          name: entry.toolName ?? "tool",
          state: "done",
          resultText: entry.text,
          startedAt: 0,
        },
      ]
    return []
  })
}

function applyRuntime(state: ConversationState, event: RuntimeEvent): ConversationState {
  switch (event.type) {
    case "session.info":
      return { ...state, info: { ...state.info, ...event.info } }
    case "session.title":
      return { ...state, title: event.title }
    case "turn.start":
      return {
        ...state,
        phase: "streaming",
        turnStartedAt: state.turnStartedAt ?? event.at,
        reasoning: "",
      }
    case "thinking.status":
      return { ...state, thinking: event.text || undefined }
    case "reasoning.delta":
      return { ...state, reasoning: state.reasoning + event.text }
    case "message.delta": {
      if (!event.text) return state
      const index = lastStreamingAssistant(state.items, state.turnStartIndex)
      if (index >= 0) {
        const item = state.items[index] as Extract<TranscriptItem, { kind: "assistant" }>
        return {
          ...state,
          phase: "streaming",
          thinking: undefined,
          items: replaceAt(state.items, index, { ...item, text: item.text + event.text }),
        }
      }
      return {
        ...state,
        phase: "streaming",
        thinking: undefined,
        items: [...state.items, { kind: "assistant", id: nextId("a"), text: event.text, streaming: true }],
      }
    }
    case "message.complete": {
      const index = lastStreamingAssistant(state.items, state.turnStartIndex)
      let items = state.items
      if (index >= 0) {
        const item = items[index] as Extract<TranscriptItem, { kind: "assistant" }>
        // The final text is authoritative: it may differ from the deltas after server-side transforms.
        items = replaceAt(items, index, { ...item, text: event.text || item.text, streaming: false })
      } else if (event.text) {
        items = [...items, { kind: "assistant", id: nextId("a"), text: event.text, streaming: false }]
      }
      items = items.map((item) =>
        item.kind === "tool" && item.state === "running" ? { ...item, state: "unfinished" } : item,
      )
      const turnTools = items.slice(state.turnStartIndex).flatMap((i) => (i.kind === "tool" ? [i.name] : []))
      if (event.status === "error" && event.error) {
        items = [...items, { kind: "notice", id: nextId("n"), level: "error", text: event.error }]
      } else if (event.status === "interrupted") {
        items = [...items, { kind: "notice", id: nextId("n"), level: "warn", text: "Turn interrupted." }]
      }
      items = [
        ...items,
        {
          kind: "turn",
          id: nextId("turn"),
          status: event.status,
          durationS: state.turnStartedAt ? Math.max(0, (event.at - state.turnStartedAt) / 1000) : undefined,
          toolNames: turnTools,
          endedAt: event.at,
          outputTokens: event.usage?.outputTokens,
          contextPercent: event.usage?.contextPercent,
        },
      ]
      return {
        ...state,
        items,
        phase: "idle",
        thinking: undefined,
        usage: event.usage ?? state.usage,
        turnStartedAt: undefined,
      }
    }
    case "tool.start": {
      // Close the in-flight assistant text so later deltas start a new block after the tool row.
      const index = lastStreamingAssistant(state.items, state.turnStartIndex)
      let items = state.items
      if (index >= 0) items = replaceAt(items, index, { ...(items[index] as any), streaming: false })
      const existing = items.findIndex((i) => i.kind === "tool" && i.id === event.toolId)
      const tool: ToolItem = {
        kind: "tool",
        id: event.toolId,
        name: event.name,
        label: event.label,
        preview: event.preview,
        args: event.args,
        state: "running",
        startedAt: event.at,
      }
      return {
        ...state,
        phase: "streaming",
        thinking: undefined,
        items: existing >= 0 ? replaceAt(items, existing, tool) : [...items, tool],
      }
    }
    case "tool.generating":
      return { ...state, thinking: `Preparing ${event.name}` }
    case "tool.complete": {
      const index = state.items.findIndex((i) => i.kind === "tool" && i.id === event.toolId)
      const done: Partial<ToolItem> = {
        state: "done",
        durationS: event.durationS,
        summary: event.summary,
        resultText: event.resultText,
        inlineDiff: event.inlineDiff,
      }
      if (index < 0) {
        return {
          ...state,
          items: [
            ...state.items,
            { kind: "tool", id: event.toolId, name: event.name, startedAt: event.at, ...done } as ToolItem,
          ],
        }
      }
      return {
        ...state,
        items: replaceAt(state.items, index, { ...(state.items[index] as ToolItem), ...done }),
      }
    }
    case "todo.update":
      return { ...state, todos: event.todos }
    case "usage":
      return { ...state, usage: { ...state.usage, ...event.usage } }
    case "notice":
      return {
        ...state,
        items: [...state.items, { kind: "notice", id: nextId("n"), level: event.level, text: event.text }],
      }
    case "error":
      return {
        ...state,
        items: [...state.items, { kind: "notice", id: nextId("n"), level: "error", text: event.message }],
      }
    case "side.complete":
      return {
        ...state,
        items: [
          ...state.items,
          {
            kind: "side",
            id: nextId("side"),
            sideKind: event.kind,
            question: event.question,
            text: event.text,
          },
        ],
      }
    case "subagent.activity": {
      const prev = state.subagents[event.subagentId]
      const next: LiveSubagent = {
        id: event.subagentId,
        goal: event.goal || prev?.goal || event.subagentId,
        running: event.running,
        status: event.status ?? (event.running ? "running" : prev?.status),
        lastTool: event.toolName ?? prev?.lastTool,
        toolCalls: (prev?.toolCalls ?? 0) + (event.toolName ? 1 : 0),
        filesWritten: event.filesWritten ?? prev?.filesWritten ?? [],
        startedAt: prev?.startedAt ?? event.at,
        updatedAt: event.at,
      }
      return { ...state, subagents: { ...state.subagents, [event.subagentId]: next } }
    }
    case "process.closed": {
      const prev = state.processes[event.processId]
      if (!prev || !prev.running) return state
      const next = { ...prev, running: false, status: "exited", endedAt: event.at }
      return { ...state, processes: { ...state.processes, [event.processId]: next } }
    }
    case "status":
    case "approval.cancelled":
    case "sessions.changed":
      return state
  }
}

export function conversationReducer(state: ConversationState, action: ConversationAction): ConversationState {
  switch (action.type) {
    case "runtime":
      if (state.sessionId && action.event.sessionId && action.event.sessionId !== state.sessionId)
        return state
      return applyRuntime(state, action.event)
    case "session.loaded":
      return {
        ...initialConversation,
        sessionId: action.sessionId,
        info: action.info,
        title: action.title,
        items: historyToItems(action.history),
      }
    case "user.submit":
      return {
        ...state,
        phase: action.queued ? state.phase : "submitting",
        turnStartIndex: action.queued ? state.turnStartIndex : state.items.length,
        turnStartedAt: action.queued ? state.turnStartedAt : Date.now(),
        items: [...state.items, { kind: "user", id: nextId("u"), text: action.text, queued: action.queued }],
      }
    case "submit.failed":
      return {
        ...state,
        phase: "idle",
        turnStartedAt: undefined,
        items: [...state.items, { kind: "notice", id: nextId("n"), level: "error", text: action.message }],
      }
    case "command.output":
      return {
        ...state,
        items: [
          ...state.items,
          { kind: "command", id: nextId("c"), command: action.command, output: action.output },
        ],
      }
    case "notice":
      return {
        ...state,
        items: [...state.items, { kind: "notice", id: nextId("n"), level: action.level, text: action.text }],
      }
    case "clear":
      return { ...state, items: [], turnStartIndex: 0 }
    case "subagents.roster":
      return reconcileRoster(state, action.roster, action.at)
    case "processes.roster":
      return reconcileProcesses(state, action.roster, action.at)
  }
}

/**
 * Folds a fetched roster into the live children: the roster adds children Zynk joined after they
 * started (a resumed session) and closes the ones whose completion event never arrived.
 */
function reconcileRoster(state: ConversationState, roster: RosterEntry[], at: number): ConversationState {
  const listed = new Map(roster.map((r) => [r.id, r]))
  let changed = false
  const subagents: Record<string, LiveSubagent> = {}
  for (const child of Object.values(state.subagents)) {
    const entry = listed.get(child.id)
    const closed = !entry && child.running && at - child.updatedAt > ROSTER_GRACE_MS
    const next: LiveSubagent = entry
      ? { ...child, running: entry.running, status: entry.status, lastTool: entry.lastTool ?? child.lastTool }
      : closed
        ? { ...child, running: false, status: child.status === "running" ? "finished" : child.status }
        : child
    if (next.running !== child.running || next.status !== child.status || next.lastTool !== child.lastTool)
      changed = true
    subagents[child.id] = next
  }
  for (const entry of roster) {
    if (subagents[entry.id]) continue
    changed = true
    subagents[entry.id] = { ...entry, toolCalls: 0, filesWritten: [], startedAt: at, updatedAt: at }
  }
  return changed ? { ...state, subagents } : state
}

/**
 * The runtime lists every process the session owns, so its list replaces Zynk's: a process missing
 * from it is gone. A process seen stopping keeps the moment it stopped.
 */
function reconcileProcesses(
  state: ConversationState,
  roster: ProcessRosterEntry[],
  at: number,
): ConversationState {
  const processes: Record<string, BackgroundProcess> = {}
  let changed = Object.keys(state.processes).length !== roster.length
  for (const entry of roster) {
    const prev = state.processes[entry.id]
    const endedAt = entry.running ? undefined : (prev?.endedAt ?? at)
    const startedAt = prev?.startedAt ?? at - (entry.uptimeS ?? 0) * MS_PER_SECOND
    const next: BackgroundProcess = { ...entry, startedAt, endedAt }
    if (
      !prev ||
      prev.running !== next.running ||
      prev.status !== next.status ||
      prev.outputTail !== next.outputTail ||
      prev.uptimeS !== next.uptimeS
    )
      changed = true
    processes[entry.id] = next
  }
  // A process that vanished between reads ended then; keep it so its finished mark can show.
  for (const prev of Object.values(state.processes)) {
    if (processes[prev.id]) continue
    processes[prev.id] = prev.running ? { ...prev, running: false, status: "exited", endedAt: at } : prev
  }
  return changed ? { ...state, processes } : state
}

export const isProcessRunning = (status: string): boolean => status === "running"

/** Children still working, in the order Zynk first heard of them. */
export function runningSubagents(state: ConversationState): LiveSubagent[] {
  return Object.values(state.subagents).filter((s) => s.running)
}

export interface TurnActivity {
  toolsRun: number
  toolsDone: number
  filesTouched: number
}

export function turnActivity(state: ConversationState): TurnActivity {
  const tools = state.items.slice(state.turnStartIndex).filter((i): i is ToolItem => i.kind === "tool")
  return {
    toolsRun: tools.length,
    toolsDone: tools.filter((t) => t.state === "done").length,
    filesTouched: tools.filter((t) => t.inlineDiff).length,
  }
}
