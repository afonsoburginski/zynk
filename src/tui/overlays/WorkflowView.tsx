import { useKeyboard } from "@opentui/react"
import { useEffect, useMemo, useState } from "react"
import {
  Shimmer,
  Spinner,
  formatDuration,
  formatTokens,
  truncate,
} from "../../design-system/components/primitives"
import { glyphs } from "../../design-system/tokens"
import type { ConversationState } from "../../features/conversation/store"
import { sanitizeTerminalText } from "../../infrastructure/security/sanitize"
import { describeTool } from "../../features/conversation/tool-labels"
import {
  agentLines,
  rowTitle,
  tailLines,
  todoLines,
  toolLines,
  turnLines,
  type Line,
  type Tone,
} from "../../features/workflow/inspect"
import {
  agentGraph,
  buildRows,
  turnPipeline,
  firstSelectable,
  stepSelection,
  type Row,
  type StepState,
  type SubagentNode,
} from "../../features/workflow/timeline"
import { Graph } from "../components/Graph"
import { ActionGantt } from "../components/ActionGantt"
import { AgentGraph } from "../components/AgentGraph"
import { useTheme } from "../theme-context"

const POLL_MS = 2000
const TAIL_POLL_MS = 1500

export interface AgentTail {
  available: boolean
  text: string
  truncated: boolean
}

export interface WorkflowViewProps {
  state: ConversationState
  width: number
  height: number
  onClose: () => void
  /** Live subagent roster; undefined when the runtime cannot report one. */
  loadSubagents?: () => Promise<SubagentNode[]>
  /** Saved spawn trees (Hermes spawn_tree.list), newest first. */
  loadRuns?: () => Promise<RunEntry[]>
  loadRun?: (path: string) => Promise<SubagentNode[]>
  /** Live transcript of a running subagent (Hermes subagent.tail). */
  loadTail?: (id: string) => Promise<AgentTail>
  interruptAgent?: (id: string) => Promise<void>
}

export interface RunEntry {
  path: string
  label: string
  startedAt?: number
}

function StepGlyph({ state }: { state: StepState }) {
  const { theme } = useTheme()
  if (state === "running") return <Spinner />
  const map: Record<Exclude<StepState, "running">, [string, string]> = {
    done: [glyphs.done, theme.success],
    unfinished: [glyphs.cancelled, theme.warning],
    failed: [glyphs.failed, theme.error],
    interrupted: [glyphs.cancelled, theme.warning],
    ended: [glyphs.bullet, theme.subtle],
  }
  const [g, c] = map[state]
  return <span fg={c}>{g}</span>
}

type View = "gantt" | "graph" | "details"
const VIEWS: Record<Row["kind"], View[]> = {
  turn: ["gantt", "graph", "details"],
  tool: ["gantt", "graph", "details"],
  agent: ["details", "graph", "gantt"],
  todo: ["details"],
  header: ["details"],
}

const isLive = (status: string) => status === "running" || status === "queued"

/**
 * The run as a workflow you can drill into. The list shows plan, turns (expandable to their
 * actions) and subagents; the inspector below shows whatever is selected: a turn's Gantt, a tool's
 * input and result, an agent's live transcript. Every value comes from runtime events or gateway
 * snapshots; nothing is estimated.
 */
export function WorkflowView({
  state,
  width,
  height,
  onClose,
  loadSubagents,
  loadRuns,
  loadRun,
  loadTail,
  interruptAgent,
}: WorkflowViewProps) {
  const { theme } = useTheme()
  const tone = (t: Tone) => theme[t]
  const [agents, setAgents] = useState<SubagentNode[] | null>(null)
  const [agentsError, setAgentsError] = useState<string | null>(null)
  const [runs, setRuns] = useState<RunEntry[] | null>(null)
  const [source, setSource] = useState(-1)
  const [runNodes, setRunNodes] = useState<SubagentNode[] | null>(null)
  const [now, setNow] = useState(Date.now() / 1000)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [selKey, setSelKey] = useState<string | null>(null)
  const [pref, setPref] = useState<View | null>(null)
  const [scroll, setScroll] = useState<number | null>(null)
  const [tail, setTail] = useState<AgentTail | null>(null)
  const [armed, setArmed] = useState<string | null>(null)

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    loadRuns?.()
      .then(setRuns)
      .catch(() => setRuns([]))
  }, [loadRuns])

  useEffect(() => {
    if (source < 0 || !runs?.[source] || !loadRun) return
    setRunNodes(null)
    loadRun(runs[source]!.path)
      .then(setRunNodes)
      .catch((e) => setAgentsError(sanitizeTerminalText(String(e))))
  }, [source, runs, loadRun])

  useEffect(() => {
    if (!loadSubagents) return
    let live = true
    const load = () =>
      loadSubagents()
        .then((a) => live && (setAgents(a), setAgentsError(null)))
        .catch((e) => live && setAgentsError(sanitizeTerminalText(String(e))))
    void load()
    const id = setInterval(load, POLL_MS)
    return () => {
      live = false
      clearInterval(id)
    }
  }, [loadSubagents])

  const shownAgents = source === -1 ? agents : runNodes
  const agentsMeta =
    source === -1
      ? agents
        ? `live · ${agents.filter((a) => isLive(a.status)).length} active · [ ] past runs`
        : "live"
      : `run ${source + 1}/${runs?.length ?? 0}${runs?.[source]?.label ? ` · ${truncate(runs[source]!.label, 40)}` : ""} · [ ] switch`

  const rows = useMemo(
    () => buildRows(state, loadSubagents ? (shownAgents ?? []) : null, expanded, agentsMeta),
    [state, shownAgents, expanded, loadSubagents, agentsMeta],
  )

  const defaultIdx = (() => {
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.kind === "turn") return i
    return firstSelectable(rows)
  })()
  const found = selKey ? rows.findIndex((r) => r.key === selKey) : -1
  const selIdx = found >= 0 ? found : defaultIdx
  const sel: Row | undefined = rows[selIdx]
  const selAgentId = sel?.kind === "agent" && source === -1 ? sel.node.id : undefined

  const select = (idx: number) => {
    const row = rows[idx]
    if (!row || row.kind === "header") return
    setSelKey(row.key)
    setScroll(null)
    setTail(null)
    setArmed(null)
  }

  useEffect(() => {
    if (!selAgentId || !loadTail) return
    let live = true
    const poll = () =>
      loadTail(selAgentId)
        .then((t) => live && setTail(t))
        .catch(() => live && setTail({ available: false, text: "", truncated: false }))
    void poll()
    const id = setInterval(poll, TAIL_POLL_MS)
    return () => {
      live = false
      clearInterval(id)
    }
  }, [selAgentId, loadTail])

  const toggleTurn = (turnId: string, open: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      next.delete(turnId)
      next.delete(`-${turnId}`)
      next.add(open ? turnId : `-${turnId}`)
      return next
    })

  const inspectorHeight = Math.max(10, Math.floor(height * 0.45))
  const listHeight = Math.max(4, height - inspectorHeight - 5)
  const inner = Math.max(40, width - 8)
  const bodyRows = inspectorHeight - 3

  // Each kind has a natural first view; `g` cycles and the choice sticks while you move around.
  const views: View[] = VIEWS[sel?.kind ?? "header"]
  const mode: View = pref && views.includes(pref) ? pref : views[0]!
  const showGantt = mode === "gantt"
  const showGraph = mode === "graph"

  const detail: Line[] = useMemo(() => {
    if (!sel) return []
    const w = inner - 2
    switch (sel.kind) {
      case "turn":
        return turnLines(sel.turn, w)
      case "tool":
        return toolLines(sel.tool, w)
      case "todo":
        return todoLines(sel.todo.content, sel.todo.status, w)
      case "agent": {
        const base = agentLines(sel.node, w)
        if (source !== -1)
          return [
            ...base,
            { text: "", tone: "subtle" },
            { text: "Saved run: the transcript was not kept.", tone: "subtle" },
          ]
        if (!tail)
          return [...base, { text: "", tone: "subtle" }, { text: "Loading transcript…", tone: "subtle" }]
        if (!tail.available)
          return [
            ...base,
            { text: "", tone: "subtle" },
            {
              text: "No live transcript for this agent (not running, or the runtime did not expose one).",
              tone: "subtle",
            },
          ]
        return [
          ...base,
          { text: "", tone: "subtle" },
          { text: `live transcript${tail.truncated ? " (tail)" : ""}`, tone: "subtle" },
          ...tailLines(tail.text, w),
        ]
      }
      default:
        return []
    }
  }, [sel, inner, tail, source])

  const maxScroll = Math.max(0, detail.length - bodyRows)
  const follow = sel?.kind === "agent" && source === -1
  const offset = scroll === null ? (follow ? maxScroll : 0) : Math.min(scroll, maxScroll)

  useKeyboard((key) => {
    if (key.sequence === "]" && runs?.length) {
      setSource((s) => Math.min(runs.length - 1, s + 1))
      return
    }
    if (key.sequence === "[") {
      setSource((s) => Math.max(-1, s - 1))
      return
    }
    if (key.name === "down" || key.sequence === "j") return select(stepSelection(rows, selIdx, 1))
    if (key.name === "up" || key.sequence === "k") return select(stepSelection(rows, selIdx, -1))
    if (key.name === "right" || key.name === "return" || key.name === "space") {
      if (sel?.kind === "turn") toggleTurn(sel.turn.id, key.name === "right" ? true : !sel.expanded)
      return
    }
    if (key.name === "left") {
      if (sel?.kind === "turn") toggleTurn(sel.turn.id, false)
      else if (sel?.kind === "tool") {
        toggleTurn(sel.turn.id, false)
        setSelKey(sel.turn.id)
      }
      return
    }
    if (key.name === "pagedown") return setScroll(Math.min(maxScroll, offset + Math.max(1, bodyRows - 1)))
    if (key.name === "pageup") return setScroll(Math.max(0, offset - Math.max(1, bodyRows - 1)))
    if (key.sequence === "g") return setPref(views[(views.indexOf(mode) + 1) % views.length]!)
    if (
      key.sequence === "x" &&
      selAgentId &&
      interruptAgent &&
      sel?.kind === "agent" &&
      isLive(sel.node.status)
    ) {
      if (armed === selAgentId) {
        setArmed(null)
        void interruptAgent(selAgentId)
      } else setArmed(selAgentId)
      return
    }
    if (key.name === "escape" || (key.ctrl && key.name === "w") || key.name === "q") {
      key.preventDefault()
      onClose()
    }
  })

  const start = Math.min(
    Math.max(0, selIdx - Math.floor(listHeight / 2)),
    Math.max(0, rows.length - listHeight),
  )
  const visible = rows.slice(start, start + listHeight)
  const turnSel = sel?.kind === "turn" ? sel.turn : sel?.kind === "tool" ? sel.turn : undefined

  const renderRow = (row: Row) => {
    if (row.kind === "header")
      return (
        <box key={row.key} flexDirection="row" marginTop={0}>
          <text flexGrow={1} fg={theme.fg}>
            <strong>{row.title}</strong>
          </text>
          {row.meta ? <text fg={theme.subtle}>{row.meta}</text> : null}
        </box>
      )
    const isSel = row.key === sel?.key
    const bg = isSel ? theme.selection : undefined
    const cursor = (
      <text width={2} fg={theme.accent}>
        {isSel ? "→" : " "}
      </text>
    )
    if (row.kind === "todo") {
      const t = row.todo
      const [g, c] =
        t.status === "completed"
          ? [glyphs.done, theme.success]
          : t.status === "in_progress"
            ? ["◆", theme.accent]
            : t.status === "cancelled"
              ? [glyphs.cancelled, theme.subtle]
              : [glyphs.pending, theme.subtle]
      return (
        <box
          key={row.key}
          flexDirection="row"
          backgroundColor={bg}
          onMouseDown={() => select(rows.indexOf(row))}
        >
          {cursor}
          <text width={3} fg={c}>
            {g}
          </text>
          <text flexGrow={1} fg={t.status === "in_progress" ? theme.fg : theme.muted}>
            {truncate(t.content, inner - 8)}
          </text>
        </box>
      )
    }
    if (row.kind === "turn") {
      const turn = row.turn
      const meta = [
        turn.tools.length ? `${turn.tools.length} actions` : "",
        turn.outputTokens ? `${formatTokens(turn.outputTokens)} tokens` : "",
        turn.durationS !== undefined ? formatDuration(turn.durationS) : "",
      ]
        .filter(Boolean)
        .join("  ·  ")
      return (
        <box
          key={row.key}
          flexDirection="row"
          backgroundColor={bg}
          onMouseDown={() => select(rows.indexOf(row))}
        >
          {cursor}
          <text width={2} fg={theme.subtle}>
            {turn.tools.length ? (row.expanded ? "▾" : "▸") : " "}
          </text>
          <text width={3}>
            <StepGlyph state={turn.state} />
          </text>
          <text flexGrow={1} fg={turn.state === "running" || isSel ? theme.fg : theme.muted}>
            {truncate(turn.prompt.replace(/\s+/g, " "), inner - meta.length - 12)}
          </text>
          <text fg={theme.subtle}>{meta}</text>
        </box>
      )
    }
    if (row.kind === "tool") {
      const t = row.tool
      const label = describeTool(t.name)
      return (
        <box
          key={row.key}
          flexDirection="row"
          backgroundColor={bg}
          onMouseDown={() => select(rows.indexOf(row))}
        >
          {cursor}
          <text fg={theme.border}>{`   ${row.last ? "└ " : "├ "}`}</text>
          <text width={2}>
            {t.state === "running" ? (
              <Spinner />
            ) : t.state === "unfinished" ? (
              <span fg={theme.warning}>{glyphs.cancelled}</span>
            ) : (
              <span fg={theme.success}>{glyphs.done}</span>
            )}
          </text>
          <text width={14} fg={theme.muted}>
            {t.state === "running" ? label.running : label.verb}
          </text>
          <text flexGrow={1} fg={theme.fg}>
            {truncate(t.label ?? t.preview ?? "", inner - 34)}
          </text>
          <text fg={theme.subtle}>{t.durationS !== undefined ? formatDuration(t.durationS) : ""}</text>
        </box>
      )
    }
    const n = row.node
    const live = isLive(n.status)
    const color = live
      ? theme.accent
      : n.status === "completed"
        ? theme.success
        : n.status === "incomplete"
          ? theme.warning
          : theme.error
    const elapsed = n.durationS ?? (live && n.startedAt ? now - n.startedAt : undefined)
    const prefix = `${"│  ".repeat(n.depth)}${row.last ? "└─ " : "├─ "}`
    return (
      <box
        key={row.key}
        flexDirection="row"
        backgroundColor={bg}
        onMouseDown={() => select(rows.indexOf(row))}
      >
        {cursor}
        <text fg={theme.border}>{prefix}</text>
        <text width={2}>
          {live ? <Spinner color={theme.accent} /> : <span fg={color}>{glyphs.done}</span>}
        </text>
        <text flexGrow={1} fg={live || isSel ? theme.fg : theme.muted}>
          {truncate(n.goal, inner - prefix.length - 28)}
        </text>
        <text fg={color}>{n.status}</text>
        <text fg={theme.subtle}>{elapsed !== undefined ? `  ${formatDuration(elapsed)}` : ""}</text>
      </box>
    )
  }

  const title = sel ? rowTitle(sel) : ""
  const selTool = sel?.kind === "tool" ? sel.tool : undefined

  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width={width}
      height={height}
      zIndex={9}
      backgroundColor={theme.bg}
    >
      <box flexDirection="column" paddingLeft={3} paddingRight={3} paddingTop={1} height={height}>
        <box flexDirection="row">
          <text flexGrow={1}>
            <span fg={theme.fg}>
              <strong>Workflow</strong>
            </span>
            <span fg={theme.subtle}>{`  ${state.title ?? "current session"}`}</span>
          </text>
          <text>
            {state.phase !== "idle" ? (
              <>
                <Spinner /> <Shimmer text="running" base={theme.muted} peak={theme.fg} />
              </>
            ) : (
              <span fg={theme.subtle}>idle</span>
            )}
          </text>
        </box>

        <box flexDirection="column" height={listHeight} marginTop={1} overflow="hidden">
          {agentsError ? (
            <text fg={theme.error}>{`Could not load subagents: ${truncate(agentsError, inner - 30)}`}</text>
          ) : null}
          {visible.map(renderRow)}
        </box>

        <box
          flexDirection="column"
          height={inspectorHeight}
          marginTop={1}
          border={["top"]}
          borderColor={theme.border}
          overflow="hidden"
        >
          <box flexDirection="row">
            <text flexGrow={1} fg={theme.fg}>
              <strong>
                {showGantt
                  ? "Gantt"
                  : showGraph
                    ? sel?.kind === "agent"
                      ? "Agent graph"
                      : "Pipeline"
                    : title}
              </strong>
              <span fg={theme.subtle}>
                {(showGantt || showGraph) && turnSel
                  ? `  ${truncate(turnSel.prompt.replace(/\s+/g, " "), 50)}`
                  : selTool
                    ? `  ${truncate(selTool.label ?? selTool.preview ?? "", 60)}`
                    : ""}
              </span>
            </text>
            {detail.length > bodyRows && mode === "details" ? (
              <text
                fg={theme.subtle}
              >{`${offset + 1}–${Math.min(detail.length, offset + bodyRows)} / ${detail.length}  pgup/pgdn`}</text>
            ) : null}
          </box>
          {showGraph ? (
            sel?.kind === "agent" ? (
              <Graph
                {...agentGraph(shownAgents ?? [], now, formatDuration)}
                width={inner}
                height={bodyRows - 1}
                selectedId={sel.node.id}
              />
            ) : turnSel ? (
              <Graph
                {...turnPipeline(turnSel, now, formatDuration)}
                width={inner}
                height={bodyRows - 1}
                selectedId={selTool?.id ?? `p-${turnSel.id}`}
              />
            ) : null
          ) : showGantt ? (
            sel?.kind === "agent" ? (
              shownAgents && shownAgents.length ? (
                <AgentGraph nodes={shownAgents} width={inner} now={now} />
              ) : (
                <text fg={theme.subtle}>No agents to chart.</text>
              )
            ) : turnSel ? (
              <ActionGantt
                tools={turnSel.tools}
                width={inner}
                rows={bodyRows}
                now={now}
                selectedId={selTool?.id}
              />
            ) : null
          ) : detail.length === 0 ? (
            <text fg={theme.subtle}>Select a row to inspect it.</text>
          ) : (
            detail.slice(offset, offset + bodyRows).map((l, i) => (
              <text key={i} fg={tone(l.tone)}>
                {l.text || " "}
              </text>
            ))
          )}
        </box>

        <text fg={theme.subtle}>
          {armed
            ? "press x again to interrupt this agent · any other key cancels"
            : `↑↓ select · ←→ fold · g ${views.length > 1 ? views[(views.indexOf(mode) + 1) % views.length] : "-"} · pgup/pgdn scroll${selAgentId && sel?.kind === "agent" && isLive(sel.node.status) ? " · x interrupt" : ""} · [ ] runs · esc close`}
        </text>
      </box>
    </box>
  )
}
