import { useKeyboard } from "@opentui/react"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import type { AppCommandId } from "../../../features/commands/registry"
import type { ConversationState } from "../../../features/conversation/store"
import { allocateRows, sidebarContentWidth, type SectionRequest } from "../../../features/sidebar/layout"
import { linksFor, type SidebarLinkId } from "../../../features/sidebar/links"
import { deriveMetrics } from "../../../features/sidebar/metrics"
import type { QaRun } from "../../../features/qa/runner"
import type { SubagentNode } from "../../../features/workflow/timeline"
import type { SidebarConfig, SidebarSection } from "../../../infrastructure/configuration/config"
import { useTheme } from "../../theme-context"
import { FilesSection } from "./FilesSection"
import { LinksDock } from "./LinksSection"
import { MetricsSection, metricsRowCount } from "./MetricsSection"
import { ProcessesSection } from "./ProcessesSection"
import { useProcessTree } from "./use-process-tree"

/** Rows each section needs to be readable, and the rows it would like (header included). */
const METRICS_MIN_ROWS = 4
const FILES_MIN_ROWS = 6
const PROCESSES_MIN_ROWS = 3
const PROCESSES_PREFERRED_ROWS = 8

/** The hint row at the bottom of the sidebar, and the dock of view chips above it (with a gap). */
const HINT_ROWS = 1
const DOCK_ROWS = 2

/** Sections that take rows; the links render as the dock instead. */
type StackedSection = Exclude<SidebarSection, "links">

/** Subagents are fetched on demand, so they are re-read only while a turn runs. */
const SUBAGENT_REFRESH_MS = 3000

function useSubagents(load: (() => Promise<SubagentNode[]>) | undefined, enabled: boolean, busy: boolean) {
  const [agents, setAgents] = useState<SubagentNode[] | null>(null)
  useEffect(() => {
    if (!load || !enabled) return
    let alive = true
    const refresh = () =>
      load().then(
        (next) => alive && setAgents(next),
        () => alive && setAgents(null),
      )
    void refresh()
    if (!busy) {
      return () => {
        alive = false
      }
    }
    const timer = setInterval(refresh, SUBAGENT_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [load, enabled, busy])
  return agents
}

export interface SidebarProps {
  state: ConversationState
  config: SidebarConfig
  width: number
  height: number
  /** The sidebar owns the keyboard; the composer does not. */
  focused: boolean
  cwd: string
  /** The runtime's local process id, for the process tree. */
  processId: number | undefined
  /** When this Zynk opened the current session, for the session clock. */
  sessionStartedAt: number | undefined
  qaRun: QaRun | null
  loadSubagents?: () => Promise<SubagentNode[]>
  /** The sidebar was clicked: take the keyboard. */
  onFocusRequest: () => void
  /** Enter on a file: put `@<path>` in the composer. */
  onInsertPath: (path: string) => void
  /** Open one of the existing views. */
  onOpen: (command: AppCommandId) => void
}

/**
 * The optional right-hand panel: session metrics, a git-aware file tree, the gateway's process
 * tree and shortcuts to the existing views. Every figure comes from the runtime, from `git`/`ps`
 * or from Zynk's own measurements; what is not known shows as absent.
 */
export function Sidebar(props: SidebarProps) {
  const { theme } = useTheme()
  const { config, state, focused } = props
  const stacked = config.sections.filter((id): id is StackedSection => id !== "links")
  const [current, setCurrent] = useState<SidebarSection>(stacked[0] ?? config.sections[0]!)
  const links = useMemo(() => linksFor(config.sections), [config.sections])
  const showDock = config.sections.includes("links") && links.length > 0

  const busy = state.phase !== "idle"
  const agents = useSubagents(props.loadSubagents, config.sections.includes("metrics"), busy)
  const metrics = useMemo(
    () => deriveMetrics(state, { subagents: agents, qa: props.qaRun }),
    [state, agents, props.qaRun],
  )

  const processes = useProcessTree(props.processId, config.sections.includes("processes"))
  // Header, one row per process (at least the empty-state row), and the selected process's detail
  // row while the list has the keyboard.
  const processDetail = focused && current === "processes" ? 1 : 0
  const processRows = 1 + Math.max(1, processes.tree?.count ?? 0) + processDetail

  const requests: SectionRequest[] = stacked.map((id) => {
    switch (id) {
      case "metrics":
        return { id, min: METRICS_MIN_ROWS, want: metricsRowCount(metrics) }
      case "files":
        return { id, min: FILES_MIN_ROWS, want: Infinity }
      case "processes":
        return { id, min: PROCESSES_MIN_ROWS, want: Math.min(PROCESSES_PREFERRED_ROWS, processRows) }
    }
  })
  const rows = allocateRows(props.height - HINT_ROWS - (showDock ? DOCK_ROWS : 0), requests)
  const visible = stacked.filter((id) => rows.has(id))
  const activeId = visible.includes(current as StackedSection) ? current : visible[0]!

  const select = (id: SidebarSection) => {
    setCurrent(id)
    props.onFocusRequest()
  }
  const step = (delta: number) =>
    setCurrent(
      visible[(visible.indexOf(activeId as StackedSection) + delta + visible.length) % visible.length]!,
    )

  const activate = (id: SidebarLinkId) => {
    if (id === "processes") return setCurrent("processes")
    const link = links.find((l) => l.id === id)
    if (link?.command) props.onOpen(link.command)
  }

  useKeyboard((key) => {
    if (!focused || key.ctrl || key.meta) return
    if (key.name === "tab" || key.name === "backtab") {
      step(key.shift || key.name === "backtab" ? -1 : 1)
      return
    }
    const link = links.find((l) => l.key === key.sequence)
    if (link) return activate(link.id)
    const index = Number(key.sequence) - 1
    if (Number.isInteger(index) && visible[index]) setCurrent(visible[index]!)
  })

  const inner = sidebarContentWidth(props.width)
  const sections: Record<StackedSection, ReactNode> = {
    metrics: (
      <MetricsSection
        metrics={metrics}
        sessionStartedAt={props.sessionStartedAt}
        rows={rows.get("metrics") ?? 0}
        width={inner}
        active={focused && activeId === "metrics"}
        onSelect={() => select("metrics")}
      />
    ),
    files: (
      <FilesSection
        cwd={props.cwd}
        refreshKey={metrics.tools.done}
        rows={rows.get("files") ?? 0}
        width={inner}
        active={focused && activeId === "files"}
        onSelect={() => select("files")}
        onInsert={props.onInsertPath}
      />
    ),
    processes: (
      <ProcessesSection
        rootPid={props.processId}
        tree={processes.tree}
        error={processes.error}
        rows={rows.get("processes") ?? 0}
        width={inner}
        active={focused && activeId === "processes"}
        onSelect={() => select("processes")}
      />
    ),
  }

  const hints: [string, string][] = focused
    ? [
        ["tab", "section"],
        ["↑↓", "move"],
        ["enter", "open"],
        ["esc", "back"],
      ]
    : [
        ["ctrl+l", "focus"],
        ["ctrl+b", "hide"],
      ]
  let hintWidth = 0
  const fittingHints = hints.filter(([keys, label]) => {
    const next = hintWidth + (hintWidth ? 3 : 0) + keys.length + 1 + label.length
    if (next > inner) return false
    hintWidth = next
    return true
  })
  return (
    <box
      flexDirection="column"
      width={props.width}
      height={props.height}
      flexShrink={0}
      border={["left"]}
      borderColor={focused ? theme.focus : theme.border}
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={theme.surface}
      onMouseDown={props.onFocusRequest}
    >
      {visible.map((id, index) => (
        <box key={id} flexDirection="column" marginTop={index === 0 ? 0 : 1} flexShrink={0}>
          {sections[id]}
        </box>
      ))}
      <box flexGrow={1} />
      {showDock ? (
        <box flexDirection="column" flexShrink={0} height={DOCK_ROWS} justifyContent="flex-end">
          <LinksDock links={links} width={inner} onActivate={activate} />
        </box>
      ) : null}
      <text wrapMode="none">
        {fittingHints.map(([keys, label], i) => (
          <span key={keys}>
            <span fg={theme.subtle}>{i ? " · " : ""}</span>
            <span fg={theme.muted}>{keys}</span>
            <span fg={theme.subtle}>{` ${label}`}</span>
          </span>
        ))}
      </text>
    </box>
  )
}
