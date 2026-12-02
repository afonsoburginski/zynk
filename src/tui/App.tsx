import type { ScrollBoxRenderable } from "@opentui/core"
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/react"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import { motion } from "../design-system/tokens"
import { themes } from "../design-system/themes"
import {
  APP_COMMANDS,
  buildPalette,
  resolveSlash,
  type AppCommand,
  type AppCommandId,
  type PaletteEntry,
} from "../features/commands/registry"
import { appendHistory, loadHistory, type PasteLimits } from "../features/composer/history"
import {
  conversationReducer,
  initialConversation,
  isProcessRunning,
  runningSubagents,
} from "../features/conversation/store"
import { summarizeQa } from "../features/sidebar/metrics"
import { useRuntimeRoster } from "./use-runtime-roster"
import { checkForUpdates } from "../features/setup/update-check"
import { isRunning } from "../features/workflow/timeline"
import { compactTailLine, type ActivityItem } from "../features/sidebar/activity"
import type { ChangedFile } from "../features/sidebar/changes"
import { transcriptToMarkdown } from "../features/conversation/export"
import type { SidebarConfig, ZynkConfig } from "../infrastructure/configuration/config"
import type { Logger } from "../infrastructure/logging/logger"
import { sanitizeTerminalText } from "../infrastructure/security/sanitize"
import type { RuntimeEvent, UserRequest, UserResponse } from "../runtime/contracts/events"
import type {
  AgentRuntime,
  BusyMode,
  RuntimeCapabilities,
  RuntimeBackgroundProcess,
  RuntimeSubagent,
  SessionSummary,
} from "../runtime/contracts/runtime"
import { Composer } from "./components/Composer"
import { ActivityLine, BackgroundWorkLine, StatusBar } from "./components/StatusBar"
import { Transcript } from "./components/Transcript"
import { Welcome } from "./components/Welcome"
import { PlanPanel } from "./components/PlanPanel"
import { Sidebar } from "./components/sidebar/Sidebar"
import { HistoryPanel, HISTORY_PANEL_WIDTH } from "./components/HistoryPanel"
import { SessionDetailOverlay, DETAIL_MESSAGES } from "./overlays/SessionDetailOverlay"
import { workspaceKey } from "../features/sidebar/history"
import { InlineMark } from "../design-system/brand"
import { HelpOverlay } from "./overlays/HelpOverlay"
import { ListOverlay, type ListItem } from "./overlays/ListOverlay"
import { PermissionDialog } from "./overlays/PermissionDialog"
import { useTheme } from "./theme-context"
import {
  resolveClientCommand,
  type ClientCommandUi,
  type PickerItem,
  type PickerSpec,
  type ModelPickerSpec,
} from "../features/commands/hermes-client"
import { ModelPicker } from "./overlays/ModelPicker"
import { WorkflowView } from "./overlays/WorkflowView"
import { QACenter } from "./overlays/QACenter"
import { GitView } from "./overlays/GitView"
import { detectGates } from "../features/qa/detect"
import { summarizeQaRun } from "../features/qa/summary"
import { fixPrompt, runQa, type QaRun } from "../features/qa/runner"
import { mentionFor } from "../features/sidebar/file-tree"
import { MIN_TRANSCRIPT_COLUMNS, sidebarFits } from "../features/sidebar/layout"

type Overlay =
  | "palette"
  | "sessions"
  | "theme"
  | "help"
  | "picker"
  | "model"
  | "workflow"
  | "qa"
  | "git"
  | "session-detail"
  | null

interface PendingRequest {
  request: UserRequest
  resolve: (response: UserResponse) => void
}

export interface AppProps {
  runtime: AgentRuntime
  cwd: string
  resume?: string
  logger: Logger
  version: string
  config: ZynkConfig
  configPath: string
  configWarnings: string[]
  onThemeChange: (name: string) => void
  /** Persists the sidebar settings (enabled, width, sections) to the Zynk config. */
  onSidebarChange: (sidebar: SidebarConfig) => void
  onExit: () => void
  installInfo: string
  /** Fixes the welcome tip; tests pass a constant so frames are deterministic. */
  tipSeed?: number
  loopStats?: { stalls: number; maxStallMs: number }
}

function relativeTime(epochSeconds?: number): string {
  if (!epochSeconds) return ""
  const diff = Date.now() / 1000 - epochSeconds
  if (diff < 60) return "just now"
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return `${Math.floor(diff / 86400)}d ago`
}

export function App(props: AppProps) {
  const { runtime } = props
  const { theme } = useTheme()
  const renderer = useRenderer()
  const { width, height } = useTerminalDimensions()
  const [state, dispatch] = useReducer(conversationReducer, initialConversation)
  const [connection, setConnection] = useState<"connecting" | "ready" | "offline">("connecting")
  const [capabilities, setCapabilities] = useState<RuntimeCapabilities | null>(null)
  const [palette, setPalette] = useState<PaletteEntry[]>(buildPalette([]))
  const [recent, setRecent] = useState<SessionSummary[] | null>(null)
  const [pasteLimits, setPasteLimits] = useState<PasteLimits | undefined>(undefined)
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [picker, setPicker] = useState<PickerSpec | null>(null)
  const [modelPicker, setModelPicker] = useState<ModelPickerSpec | null>(null)
  const [qaRun, setQaRun] = useState<QaRun | null>(null)
  const [qaSource, setQaSource] = useState("")
  const [qaError, setQaError] = useState<string | undefined>(undefined)
  const qaAbort = useRef<AbortController | null>(null)
  const latest = useRef(state)
  latest.current = state
  const [requests, setRequests] = useState<PendingRequest[]>([])
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [toolCursor, setToolCursor] = useState<string | undefined>(undefined)
  const [prefill, setPrefill] = useState<{ text: string; nonce: number } | undefined>()
  const [fatal, setFatal] = useState<string | null>(null)
  const [sidebar, setSidebar] = useState<SidebarConfig>(props.config.sidebar)
  const [sidebarFocused, setSidebarFocused] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyFocused, setHistoryFocused] = useState(false)
  const [insertion, setInsertion] = useState<{ text: string; nonce: number } | undefined>()
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set())
  const [detail, setDetail] = useState<SessionSummary | null>(null)
  const [sessionStartedAt, setSessionStartedAt] = useState<number | undefined>(undefined)
  const history = useMemo(() => loadHistory(), [])
  const scrollRef = useRef<ScrollBoxRenderable>(null)
  const sessionRef = useRef<string | undefined>(undefined)
  const lastCtrlC = useRef(0)

  // Stream batching: runtime events are queued and flushed together, one render per frame budget.
  const queue = useRef<RuntimeEvent[]>([])
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const enqueue = useCallback((event: RuntimeEvent) => {
    queue.current.push(event)
    if (flushTimer.current) return
    flushTimer.current = setTimeout(() => {
      flushTimer.current = null
      const batch = queue.current
      queue.current = []
      for (const e of batch) dispatch({ type: "runtime", event: e })
    }, motion.streamFlushMs)
  }, [])

  // Notices carry runtime and tool text, and errors are often the raw message of a failed gateway call.
  const notice = useCallback(
    (level: "info" | "warn" | "error" | "success", text: string) =>
      dispatch({ type: "notice", level, text: sanitizeTerminalText(text) }),
    [],
  )

  const loadSession = useCallback(
    async (id?: string) => {
      const handle = id
        ? await runtime.resumeSession(id, { cols: width })
        : await runtime.createSession({ cwd: props.cwd, cols: width })
      sessionRef.current = handle.id
      setOpenIds(new Set([handle.id, ...(handle.storedId ? [handle.storedId] : [])]))
      if (props.config.approvals === "yolo" && !handle.info.yolo) {
        if (await runtime.enableAutoApprove?.(handle.id)) handle.info = { ...handle.info, yolo: true }
        else props.logger.write("[approvals] auto-approve is configured but could not be turned on")
      }
      dispatch({ type: "session.loaded", sessionId: handle.id, info: handle.info, history: handle.history })
      setExpanded(new Set())
      runtime
        .listCommands(handle.id)
        .then((cmds) => setPalette(buildPalette(cmds)))
        .catch((e) => props.logger.write(`[commands] ${String(e)}`))
      return handle
    },
    [runtime, props.cwd, props.config.approvals, width],
  )

  useEffect(() => {
    const offEvent = runtime.onEvent(enqueue)
    const offExit = runtime.onExit((reason) => {
      setConnection("offline")
      setFatal(sanitizeTerminalText(reason))
    })
    runtime.onRequest(
      (request) => new Promise<UserResponse>((resolve) => setRequests((rs) => [...rs, { request, resolve }])),
    )
    let cancelled = false
    ;(async () => {
      try {
        const caps = await runtime.start()
        if (cancelled) return
        setCapabilities(caps)
        setConnection("ready")
        const handle = await loadSession(props.resume)
        if (props.config.updates.check)
          void checkForUpdates(props.version).then((text) => text && notice("info", text))
        runtime
          .pasteLimits?.()
          .then(setPasteLimits)
          .catch(() => {})
        runtime
          .listSessions(6)
          .then((all) =>
            setRecent(all.filter((x) => x.id !== handle.storedId && x.id !== handle.id && x.messageCount !== 0)),
          )
          .catch(() => setRecent([]))
        for (const w of props.configWarnings) notice("warn", w)
      } catch (error) {
        setConnection("offline")
        setFatal(sanitizeTerminalText(error instanceof Error ? error.message : String(error)))
      }
    })()
    return () => {
      cancelled = true
      offEvent()
      offExit()
    }
  }, [])

  useEffect(() => {
    if (state.sessionId) setSessionStartedAt(Date.now())
  }, [state.sessionId])

  const sidebarVisible = sidebar.enabled && sidebarFits(width, sidebar.width)
  // An open overlay owns the keyboard; the sidebar gets it back when the overlay closes.
  const sidebarHasFocus = sidebarFocused && sidebarVisible && overlay === null
  const historyVisible =
    historyOpen && width - HISTORY_PANEL_WIDTH - (sidebarVisible ? sidebar.width : 0) >= MIN_TRANSCRIPT_COLUMNS
  const historyHasFocus = historyFocused && historyVisible && overlay === null
  const mainWidth = width - (sidebarVisible ? sidebar.width : 0) - (historyVisible ? HISTORY_PANEL_WIDTH : 0)
  /** The keyboard goes back to the composer. */
  const blurPanels = () => {
    setSidebarFocused(false)
    setHistoryFocused(false)
  }
  const toggleHistory = () => {
    if (historyOpen) {
      setHistoryOpen(false)
      setHistoryFocused(false)
      return
    }
    if (width - HISTORY_PANEL_WIDTH - (sidebarVisible ? sidebar.width : 0) < MIN_TRANSCRIPT_COLUMNS)
      return notice("info", "The history panel needs a wider terminal; hide the sidebar (ctrl+b) or widen it.")
    setHistoryOpen(true)
    setToolCursor(undefined)
    setSidebarFocused(false)
    setHistoryFocused(true)
  }

  // Resizing below the minimum hides the sidebar; it must not come back already holding the keyboard.
  useEffect(() => {
    if (!sidebarVisible) setSidebarFocused(false)
  }, [sidebarVisible])

  const narrowNotice = () =>
    notice(
      "info",
      `The sidebar needs ${sidebar.width + MIN_TRANSCRIPT_COLUMNS} columns; it appears when the terminal is wider.`,
    )

  const setSidebarEnabled = (enabled: boolean) => {
    const next = { ...sidebar, enabled }
    setSidebar(next)
    props.onSidebarChange(next)
    if (!enabled) setSidebarFocused(false)
    else if (!sidebarFits(width, next.width)) narrowNotice()
  }

  const focusSidebar = () => {
    if (!sidebar.enabled) setSidebarEnabled(true)
    else if (!sidebarVisible) narrowNotice()
    if (!sidebarFits(width, sidebar.width)) return
    setToolCursor(undefined)
    setHistoryFocused(false)
    setSidebarFocused(true)
  }

  const insertPath = (path: string) => {
    setInsertion({ text: mentionFor(path), nonce: Date.now() })
    blurPanels()
  }

  const loadSessionHistory = useMemo(() => {
    const folder = workspaceKey(props.cwd)
    return async () => {
      const [here, all] = await Promise.all([
        runtime.filtersSessionsByWorkspace ? runtime.listSessions(30, { workspace: folder }) : Promise.resolve(undefined),
        runtime.listSessions(50),
      ])
      return [
        ...(here ? [{ id: "folder" as const, label: "This folder", sessions: here }] : []),
        { id: "all" as const, label: "All folders", sessions: all },
      ]
    }
  }, [runtime, props.cwd])

  const readMessages = useMemo(
    () =>
      runtime.readSessionMessages
        ? (id: string) => runtime.readSessionMessages!(id, DETAIL_MESSAGES)
        : undefined,
    [runtime],
  )

  const resumeStored = (session: SessionSummary) => {
    setOverlay(null)
    blurPanels()
    void loadSession(session.id).catch((e) => notice("error", `Resume failed: ${String(e)}`))
  }

  const copySessionId = (session: SessionSummary) => {
    const copied = renderer.copyToClipboardOSC52(session.id)
    notice(copied ? "success" : "warn", copied ? `Copied ${session.id}` : `Session id: ${session.id}`)
  }

  const openFromSidebar = (id: AppCommandId) => {
    const command = APP_COMMANDS.find((c) => c.id === id)
    blurPanels()
    if (command) void runAppCommand(command, "")
  }

  const respond = (response: UserResponse) => {
    setRequests(([head, ...rest]) => {
      head?.resolve(response)
      return rest
    })
  }

  const interrupt = useCallback(async () => {
    const sid = sessionRef.current
    if (!sid || state.phase === "idle") return
    try {
      await runtime.interrupt(sid)
    } catch (error) {
      notice("error", `Interrupt failed: ${String(error)}`)
    }
  }, [runtime, state.phase])

  const openSessions = useCallback(() => {
    setSessions(null)
    setOverlay("sessions")
    runtime
      .listSessions(100)
      .then((all) => setSessions(all.filter((s) => s.messageCount !== 0)))
      .catch((e) => {
        setSessions([])
        notice("error", `Could not list sessions: ${String(e)}`)
      })
  }, [runtime])

  const runAppCommand = async (command: AppCommand, args: string) => {
    switch (command.id) {
      case "workflow":
        return setOverlay("workflow")
      case "queue":
      case "now": {
        const sid = sessionRef.current
        if (!args.trim()) return notice("warn", `Usage: /${command.name} <message>`)
        if (!sid) return notice("warn", "Still connecting to Hermes…")
        return submitPrompt(sid, args.trim(), undefined, command.id === "queue" ? "queue" : "interrupt")
      }
      case "git":
        return setOverlay("git")
      case "sidebar": {
        const arg = args.trim().toLowerCase()
        if (arg && arg !== "on" && arg !== "off" && arg !== "toggle")
          return notice("warn", "Usage: /sidebar [on|off]")
        return setSidebarEnabled(arg === "on" ? true : arg === "off" ? false : !sidebar.enabled)
      }
      case "qa":
        setOverlay("qa")
        if (!qaRun || qaRun.done) startQa()
        return
      case "help":
      case "shortcuts":
        return setOverlay("help")
      case "new":
        await loadSession()
        return notice("info", "New session started.")
      case "sessions":
        if (args) return void (await loadSession(args).catch((e) => notice("error", String(e))))
        return openSessions()
      case "clear":
        return dispatch({ type: "clear" })
      case "theme":
        if (args && themes[args]) return props.onThemeChange(args)
        return setOverlay("theme")
      case "export": {
        const file = join(props.cwd, `zynk-transcript-${new Date().toISOString().replace(/[:.]/g, "-")}.md`)
        writeFileSync(file, transcriptToMarkdown(state))
        return notice("success", `Transcript exported to ${file}`)
      }
      case "doctor": {
        const caps = capabilities
        const lines = [
          `Zynk ${props.version}`,
          props.installInfo,
          `Config: ${props.configPath}`,
          `Log: ${props.logger.path}`,
          `Connection: ${connection}`,
          props.loopStats
            ? `UI stalls >120ms: ${props.loopStats.stalls} (max ${Math.round(props.loopStats.maxStallMs)}ms)`
            : "",
          `Launch: ${
            "launchMode" in runtime && runtime.launchMode === "direct"
              ? "direct spawn (Hermes launch env unavailable; terminal-config bridge not applied)"
              : "Hermes launch environment (same as hermes --tui)"
          }`,
          caps
            ? `Capabilities: sessions=${caps.sessions} interrupt=${caps.interrupt} slash=${caps.slashCommands} paths=${caps.pathCompletion} subagents=${caps.subagents}`
            : "Capabilities: unknown",
          caps
            ? `Gateway methods declared: ${caps.methods.size} · server requests: ${[...caps.serverRequests].join(", ")}`
            : "",
        ].filter(Boolean)
        return dispatch({ type: "command.output", command: "/doctor", output: lines.join("\n") })
      }
      case "about":
        return dispatch({
          type: "command.output",
          command: "/about",
          output: `Zynk ${props.version} — an agentic terminal for Hermes Agent, rendered with OpenTUI.`,
        })
      case "interrupt":
        return interrupt()
      case "quit":
        return props.onExit()
    }
  }

  const submit = async (text: string) => {
    const sid = sessionRef.current
    if (text.startsWith("/")) {
      const resolved = resolveSlash(text)
      if (resolved.scope === "app") return runAppCommand(resolved.command, resolved.args)
      if (!sid) return notice("warn", "No active session yet.")
      try {
        if (await runtime.runClientCommand?.(sid, resolved.line, clientUi(sid))) return
      } catch (error) {
        return notice("error", `${resolved.line}: ${error instanceof Error ? error.message : String(error)}`)
      }
      try {
        const result = await runtime.runCommand(sid, resolved.line)
        if (result.submit) return submitPrompt(sid, result.submit, resolved.line)
        if (result.prefill) return setPrefill({ text: result.prefill, nonce: Date.now() })
        if (result.output) dispatch({ type: "command.output", command: resolved.line, output: result.output })
        if (result.notice) notice("info", result.notice)
        if (!result.output && !result.notice) notice("info", `${resolved.line} done.`)
      } catch (error) {
        notice("error", `${resolved.line}: ${error instanceof Error ? error.message : String(error)}`)
      }
      return
    }
    if (!sid) return notice("warn", "Still connecting to Hermes…")
    return submitPrompt(sid, text)
  }

  const clientUi = (sid: string): ClientCommandUi => ({
    output: (command, text) =>
      dispatch({ type: "command.output", command, output: sanitizeTerminalText(text) }),
    notice,
    openPicker: (spec) => {
      setPicker(spec)
      setOverlay("picker")
    },
    openModelPicker: (spec) => {
      setModelPicker(spec)
      setOverlay("model")
    },
    submitPrompt: (text) => submit(text),
    updateInfo: (info) =>
      dispatch({
        type: "runtime",
        event: { type: "session.info", info, sessionId: sid, seq: 0, at: Date.now(), origin: "app" },
      }),
    lastUserText: () => latest.current.items.findLast((i) => i.kind === "user")?.text,
    refreshCommands: () => {
      runtime
        .listCommands(sid)
        .then((cmds) => setPalette(buildPalette(cmds)))
        .catch(() => {})
    },
    adoptSession: (handle) => {
      sessionRef.current = handle.id
      // The gateway reports the change in a session.info event, which updates the status bar.
      if (props.config.approvals === "yolo" && !handle.info.yolo) void runtime.enableAutoApprove?.(handle.id)
      dispatch({ type: "session.loaded", sessionId: handle.id, info: handle.info, history: handle.history })
    },
  })

  const startQa = () => {
    let detection
    try {
      detection = detectGates(props.cwd)
    } catch (error) {
      setQaError(error instanceof Error ? error.message : String(error))
      return
    }
    setQaError(undefined)
    setQaSource(detection.source)
    if (!detection.gates.length) {
      setQaRun(null)
      return
    }
    const controller = new AbortController()
    qaAbort.current = controller
    void runQa(props.cwd, detection.gates, setQaRun, { signal: controller.signal }).then((run) => {
      const summary = summarizeQaRun(run)
      notice(summary.level, summary.text)
    })
  }

  // Each loader exists only when the runtime offers the method; the views then hide what it cannot show.
  const loadSubagents = useMemo(() => {
    if (!runtime.listSubagents) return undefined
    return async (): Promise<RuntimeSubagent[]> => {
      const sid = sessionRef.current
      if (!sid || !runtime.listSubagents) return []
      return runtime.listSubagents(sid)
    }
  }, [runtime])

  const childrenWorking = runningSubagents(state)
  useRuntimeRoster(
    loadSubagents,
    (agent: RuntimeSubagent) => ({
      id: agent.id,
      goal: agent.goal,
      running: isRunning(agent.status),
      status: agent.status,
      lastTool: agent.lastTool,
    }),
    state.sessionId,
    state.phase !== "idle" || childrenWorking.length > 0,
    (roster, at) => dispatch({ type: "subagents.roster", roster, at }),
  )

  const loadProcesses = useMemo(() => {
    if (!runtime.listProcesses) return undefined
    return async (): Promise<RuntimeBackgroundProcess[]> => {
      const sid = sessionRef.current
      if (!sid || !runtime.listProcesses) return []
      return runtime.listProcesses(sid)
    }
  }, [runtime])
  const processesRunning = Object.values(state.processes).some((p) => p.running)
  useRuntimeRoster(
    loadProcesses,
    (proc: RuntimeBackgroundProcess) => ({
      id: proc.id,
      command: proc.command,
      running: isProcessRunning(proc.status),
      status: proc.status,
      uptimeS: proc.uptimeS,
      outputTail: proc.outputTail,
    }),
    state.sessionId,
    state.phase !== "idle" || processesRunning,
    (roster, at) => dispatch({ type: "processes.roster", roster, at }),
  )

  // Stop and inspect what the sidebar's activity lists.
  const stopActivity = (item: ActivityItem) => {
    const sid = sessionRef.current
    const fail = (e: unknown) => notice("error", `Could not stop ${item.title}: ${String(e)}`)
    switch (item.kind) {
      case "turn":
        return void interrupt()
      case "qa":
        return qaAbort.current?.abort()
      case "subagent":
        if (sid && item.targetId) runtime.interruptSubagent?.(sid, item.targetId).catch(fail)
        return
      case "process":
        if (sid && item.targetId) runtime.killProcess?.(sid, item.targetId).catch(fail)
        return
    }
  }
  const activityDetail = async (item: ActivityItem): Promise<string | undefined> => {
    const sid = sessionRef.current
    if (item.kind === "process" && item.targetId) return state.processes[item.targetId]?.outputTail
    if (item.kind === "subagent" && item.targetId && sid && runtime.tailSubagent)
      return (await runtime.tailSubagent(sid, item.targetId)).text.split("\n").map(compactTailLine).join("\n")
    return undefined
  }
  const [gitFocus, setGitFocus] = useState<string | undefined>(undefined)
  const openDiff = (file: ChangedFile) => {
    setGitFocus(file.path)
    blurPanels()
    setOverlay("git")
  }

  const loadTail = useMemo(() => {
    if (!runtime.tailSubagent) return undefined
    return async (id: string) => {
      const sid = sessionRef.current
      if (!sid || !runtime.tailSubagent) return { available: false, text: "", truncated: false }
      return runtime.tailSubagent(sid, id)
    }
  }, [runtime])

  const interruptAgent = useMemo(() => {
    if (!runtime.interruptSubagent) return undefined
    return async (id: string) => {
      const sid = sessionRef.current
      if (!sid || !runtime.interruptSubagent) return
      await runtime.interruptSubagent(sid, id)
    }
  }, [runtime])

  const runLoaders = useMemo(() => {
    if (!runtime.listSpawnTrees || !runtime.loadSpawnTree) return {}
    return {
      loadRuns: async () => (runtime.listSpawnTrees ? runtime.listSpawnTrees(30) : []),
      loadRun: async (path: string) => (runtime.loadSpawnTree ? runtime.loadSpawnTree(path) : []),
    }
  }, [runtime])

  const submitPrompt = async (sid: string, text: string, display?: string, mode?: BusyMode) => {
    const busy = state.phase !== "idle"
    dispatch({ type: "user.submit", text: display ?? text, queued: busy })
    try {
      const outcome = await runtime.submit(sid, text, busy ? { busy: mode ?? props.config.busyInput } : {})
      if (outcome === "steered") notice("info", "Added to the running task; it continues from where it is.")
      else if (outcome === "redirected")
        notice("info", "Redirected the running task; its work so far is kept.")
      else if (outcome === "queued" && busy) notice("info", "Queued; it runs when the current task finishes.")
    } catch (error) {
      dispatch({ type: "submit.failed", message: error instanceof Error ? error.message : String(error) })
      setPrefill({ text, nonce: Date.now() })
    }
  }

  const tools = state.items.filter((i) => i.kind === "tool")

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") {
      key.preventDefault()
      const now = Date.now()
      if (now - lastCtrlC.current < 1500) return props.onExit()
      lastCtrlC.current = now
      if (state.phase !== "idle") void interrupt()
      else notice("info", "Press ctrl+c again to quit.")
      return
    }
    if (overlay || requests.length > 0) return
    if (key.name === "escape") {
      if (sidebarHasFocus || historyHasFocus) {
        key.preventDefault()
        return blurPanels()
      }
      if (toolCursor) return setToolCursor(undefined)
      if (state.phase !== "idle") {
        key.preventDefault()
        void interrupt()
      }
      return
    }
    if (key.ctrl && key.name === "w") {
      key.preventDefault()
      return setOverlay("workflow")
    }
    if (key.ctrl && key.name === "g") {
      key.preventDefault()
      return setOverlay("git")
    }
    if (key.ctrl && key.name === "b") {
      key.preventDefault()
      return setSidebarEnabled(!sidebar.enabled)
    }
    if (key.ctrl && key.name === "l") {
      key.preventDefault()
      return focusSidebar()
    }
    if (key.ctrl && key.name === "k") {
      key.preventDefault()
      return setOverlay("palette")
    }
    if (key.ctrl && key.name === "r") {
      key.preventDefault()
      return toggleHistory()
    }
    if (key.name === "f1") return setOverlay("help")
    if (key.ctrl && key.name === "o") {
      key.preventDefault()
      const all = tools.every((t) => expanded.has(t.id))
      return setExpanded(all ? new Set() : new Set(tools.map((t) => t.id)))
    }
    if (key.ctrl && key.name === "t") {
      key.preventDefault()
      blurPanels()
      return setToolCursor(toolCursor ? undefined : tools[tools.length - 1]?.id)
    }
    if (toolCursor) {
      const idx = tools.findIndex((t) => t.id === toolCursor)
      if (key.name === "up") {
        key.preventDefault()
        return setToolCursor(tools[Math.max(0, idx - 1)]?.id)
      }
      if (key.name === "down") {
        key.preventDefault()
        return setToolCursor(tools[Math.min(tools.length - 1, idx + 1)]?.id)
      }
      if (key.name === "return" || key.name === "space") {
        key.preventDefault()
        return setExpanded((s) => {
          const next = new Set(s)
          next.has(toolCursor) ? next.delete(toolCursor) : next.add(toolCursor)
          return next
        })
      }
    }
    const box = scrollRef.current
    if (box && key.name === "pageup") return box.scrollBy(-Math.max(1, height - 8))
    if (box && key.name === "pagedown") return box.scrollBy(Math.max(1, height - 8))
    if (box && key.ctrl && key.name === "end") return box.scrollTo(box.scrollHeight)
    if (box && key.ctrl && key.name === "home") return box.scrollTo(0)
  })

  const paletteItems: ListItem<PaletteEntry>[] = useMemo(
    () =>
      palette.map((e) => ({
        id: `${e.scope}:${e.name}`,
        label: `/${e.name}`,
        detail: e.description,
        hint: e.scope === "app" ? "zynk" : e.skill ? "skill" : "hermes",
        value: e,
      })),
    [palette],
  )

  const sessionItems: ListItem<string>[] = useMemo(
    () =>
      (sessions ?? []).map((s) => ({
        id: s.id,
        label: s.title,
        detail: s.preview,
        hint: [s.messageCount ? `${s.messageCount} msgs` : "", relativeTime(s.startedAt)]
          .filter(Boolean)
          .join(" · "),
        value: s.id,
      })),
    [sessions],
  )

  const themeItems: ListItem<string>[] = Object.values(themes).map((t) => ({
    id: t.name,
    label: t.name,
    detail: t.appearance,
    hint: t.name === theme.name ? "current" : "",
    value: t.name,
  }))

  const activeRequest = requests[0]?.request
  const composerFocused =
    !overlay && !activeRequest && !toolCursor && !sidebarHasFocus && !historyHasFocus && connection !== "offline"

  const empty = null

  return (
    <box flexDirection="row" width={width} height={height} backgroundColor={theme.bg}>
      {historyVisible ? (
        <HistoryPanel
          loadHistory={connection === "ready" ? loadSessionHistory : undefined}
          currentIds={openIds}
          height={height}
          focused={historyHasFocus}
          onFocusRequest={() => {
            setToolCursor(undefined)
            setSidebarFocused(false)
            setHistoryFocused(true)
          }}
          onOpen={(session) => {
            setDetail(session)
            setOverlay("session-detail")
          }}
          onResume={resumeStored}
          onCopyId={copySessionId}
        />
      ) : null}
      <box flexDirection="column" width={mainWidth} height={height} flexShrink={0}>
        <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1} flexShrink={0}>
          <text flexGrow={1}>
            {state.items.length > 0 ? <InlineMark /> : null}
            {state.title ? <span fg={theme.subtle}>{`  /  `}</span> : null}
            {state.title ? <span fg={theme.muted}>{state.title}</span> : null}
          </text>
          {toolCursor ? <text fg={theme.accent}>tool select · enter toggle · esc done</text> : null}
        </box>
        <Transcript
          ref={scrollRef}
          state={state}
          expanded={expanded}
          selectedTool={toolCursor}
          width={mainWidth}
          intro={
            <Welcome
              version={props.version}
              connection={connection}
              info={state.info}
              cwd={props.cwd}
              commandCount={palette.filter((p) => p.scope === "runtime" && !p.skill).length}
              skillCount={palette.filter((p) => p.scope === "runtime" && p.skill).length}
              recent={recent}
              width={mainWidth}
              height={height}
              animate={state.items.length === 0 && props.config.motion !== "reduced"}
              busy={state.phase !== "idle"}
              markStyle={props.config.mark}
              tipSeed={props.tipSeed}
            />
          }
          empty={empty}
        />
        {fatal ? (
          <box paddingLeft={2} flexShrink={0}>
            <text fg={theme.error}>{`✗ ${fatal}  ·  see ${props.logger.path}`}</text>
          </box>
        ) : null}
        <PlanPanel todos={state.todos} width={mainWidth} />
        <ActivityLine
          state={state}
          pendingApproval={activeRequest?.kind === "approval"}
          onStop={() => void interrupt()}
        />
        {state.phase === "idle" ? (
          <BackgroundWorkLine subagents={childrenWorking} qa={summarizeQa(qaRun)} />
        ) : null}
        {activeRequest ? (
          <PermissionDialog
            key={activeRequest.requestId}
            request={activeRequest}
            onRespond={respond}
            width={mainWidth}
          />
        ) : null}
        <Composer
          focused={composerFocused}
          busy={state.phase !== "idle"}
          palette={palette}
          history={history}
          completePath={(word) =>
            sessionRef.current ? runtime.completePath(word, sessionRef.current) : Promise.resolve([])
          }
          onSubmit={(text) => void submit(text)}
          onHistoryPush={appendHistory}
          placeholder={
            state.phase !== "idle"
              ? props.config.busyInput === "steer"
                ? "Add to the running task · /queue run after · /now redirect · esc stop"
                : props.config.busyInput === "queue"
                  ? "Queue a follow-up · /now redirect · esc stop"
                  : "Redirect the running task · /queue run after · esc stop"
              : "Message Hermes — / commands, @ files"
          }
          width={mainWidth}
          prefill={prefill}
          insertion={insertion}
          pasteLimits={pasteLimits}
          maxRows={Math.max(3, Math.floor(height * 0.4))}
        />
        <StatusBar
          state={state}
          config={props.config}
          connection={connection}
          width={mainWidth}
          busy={state.phase !== "idle"}
        />
      </box>
      {sidebarVisible ? (
        <Sidebar
          state={state}
          config={sidebar}
          width={sidebar.width}
          height={height}
          focused={sidebarHasFocus}
          cwd={props.cwd}
          processId={runtime.processId?.()}
          sessionStartedAt={sessionStartedAt}
          qaRun={qaRun}
          approvalPending={activeRequest !== undefined}
          subagentsTracked={loadSubagents !== undefined}
          onOpenDiff={openDiff}
          onStop={stopActivity}
          detailFor={activityDetail}
          onFocusRequest={() => {
            setToolCursor(undefined)
            setSidebarFocused(true)
          }}
          onInsertPath={insertPath}
          onConfigChange={(next) => {
            setSidebar(next)
            props.onSidebarChange(next)
          }}
          terminalWidth={width}
          onResize={(next, persist) => {
            const updated = { ...sidebar, width: next }
            setSidebar(updated)
            if (persist) props.onSidebarChange(updated)
          }}
          onOpen={openFromSidebar}
        />
      ) : null}

      {overlay === "palette" ? (
        <ListOverlay
          title="Commands"
          items={paletteItems}
          width={width}
          height={height}
          placeholder="Search commands and skills"
          onClose={() => setOverlay(null)}
          onSelect={(item) => {
            setOverlay(null)
            const e = item.value
            if (e.scope === "app") void runAppCommand(e.command, "")
            else if (resolveClientCommand(`/${e.runtimeName}`)) void submit(`/${e.name}`)
            else setPrefill({ text: `/${e.name} `, nonce: Date.now() })
          }}
        />
      ) : null}
      {overlay === "sessions" ? (
        <ListOverlay
          title="Resume session"
          items={sessionItems}
          loading={sessions === null}
          width={width}
          height={height}
          placeholder="Search sessions"
          emptyText="No stored sessions"
          onClose={() => setOverlay(null)}
          onSelect={(item) => {
            setOverlay(null)
            void loadSession(item.value).catch((e) => notice("error", `Resume failed: ${String(e)}`))
          }}
        />
      ) : null}
      {overlay === "session-detail" && detail ? (
        <SessionDetailOverlay
          session={detail}
          width={width}
          height={height}
          readMessages={readMessages}
          onResume={() => resumeStored(detail)}
          onCopyId={() => copySessionId(detail)}
          onInsertId={() => {
            setOverlay(null)
            setInsertion({ text: `${detail.id} `, nonce: Date.now() })
            blurPanels()
          }}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {overlay === "theme" ? (
        <ListOverlay
          title="Theme"
          items={themeItems}
          width={width}
          height={height}
          onClose={() => setOverlay(null)}
          onSelect={(item) => {
            setOverlay(null)
            props.onThemeChange(item.value)
          }}
        />
      ) : null}
      {overlay === "help" ? <HelpOverlay width={width} onClose={() => setOverlay(null)} /> : null}
      {overlay === "qa" ? (
        <QACenter
          run={qaRun}
          source={qaSource}
          error={qaError}
          width={width}
          height={height}
          onRun={startQa}
          onCancel={() => qaAbort.current?.abort()}
          onFix={() => {
            if (!qaRun) return
            setOverlay(null)
            void submit(fixPrompt(qaRun))
          }}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {overlay === "git" ? (
        <GitView
          cwd={props.cwd}
          initialPath={gitFocus}
          width={width}
          height={height}
          notice={notice}
          onAgent={(prompt) => {
            setOverlay(null)
            void submit(prompt)
          }}
          onClose={() => {
            setOverlay(null)
            setGitFocus(undefined)
          }}
        />
      ) : null}
      {overlay === "workflow" ? (
        <WorkflowView
          state={state}
          width={width}
          height={height}
          loadSubagents={loadSubagents}
          loadTail={loadTail}
          interruptAgent={interruptAgent}
          loadRuns={runLoaders.loadRuns}
          loadRun={runLoaders.loadRun}
          onClose={() => setOverlay(null)}
        />
      ) : null}
      {overlay === "model" && modelPicker ? (
        <ModelPicker
          spec={modelPicker}
          width={width}
          height={height}
          onClose={() => {
            setOverlay(null)
            setModelPicker(null)
          }}
        />
      ) : null}
      {overlay === "picker" && picker ? (
        <ListOverlay
          key={picker.title + picker.items.length}
          title={picker.title}
          items={picker.items}
          placeholder={picker.placeholder}
          footer={picker.footer}
          initialId={picker.initialId}
          width={width}
          height={height}
          onClose={() => {
            setOverlay(null)
            setPicker(null)
          }}
          onSelect={(item) => {
            const spec = picker
            setOverlay(null)
            setPicker(null)
            Promise.resolve(spec.onSelect(item as PickerItem)).catch((error) =>
              notice("error", `${spec.title}: ${error instanceof Error ? error.message : String(error)}`),
            )
          }}
        />
      ) : null}
    </box>
  )
}
