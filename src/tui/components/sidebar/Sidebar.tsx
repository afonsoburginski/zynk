import { useKeyboard } from "@opentui/react"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import type { AppCommandId } from "../../../features/commands/registry"
import type { ConversationState } from "../../../features/conversation/store"
import {
  allocateRows,
  clipText,
  sidebarContentWidth,
  type SectionRequest,
} from "../../../features/sidebar/layout"
import { linksFor, type SidebarLinkId } from "../../../features/sidebar/links"
import { deriveMetrics } from "../../../features/sidebar/metrics"
import type { QaRun } from "../../../features/qa/runner"
import type { SubagentNode } from "../../../features/workflow/timeline"
import type { SidebarConfig, SidebarSection } from "../../../infrastructure/configuration/config"
import { useTheme } from "../../theme-context"
import { FilesSection } from "./FilesSection"
import { LinksSection } from "./LinksSection"
import { MetricsSection } from "./MetricsSection"
import { ProcessesSection } from "./ProcessesSection"

/** Rows each section needs to be readable, and the rows it would like (header included). */
const METRIC_LINES = 9
const METRICS_MIN_ROWS = 3
const FILES_MIN_ROWS = 6
const PROCESSES_MIN_ROWS = 3
const PROCESSES_PREFERRED_ROWS = 7

/** The hint row at the bottom of the sidebar. */
const HINT_ROWS = 1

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
  const [current, setCurrent] = useState<SidebarSection>(config.sections[0]!)
  const links = useMemo(() => linksFor(config.sections), [config.sections])

  const busy = state.phase !== "idle"
  const agents = useSubagents(props.loadSubagents, config.sections.includes("metrics"), busy)
  const metrics = useMemo(
    () => deriveMetrics(state, { subagents: agents, qa: props.qaRun }),
    [state, agents, props.qaRun],
  )

  const requests: SectionRequest[] = config.sections.map((id) => {
    switch (id) {
      case "metrics":
        return { id, min: METRICS_MIN_ROWS, want: 1 + METRIC_LINES }
      case "files":
        return { id, min: FILES_MIN_ROWS, want: Infinity }
      case "processes":
        return { id, min: PROCESSES_MIN_ROWS, want: PROCESSES_PREFERRED_ROWS }
      case "links":
        return { id, min: 1 + links.length, want: 1 + links.length }
    }
  })
  const rows = allocateRows(props.height - HINT_ROWS, requests)
  const visible = config.sections.filter((id) => rows.has(id))
  const activeId = visible.includes(current) ? current : visible[0]!

  const select = (id: SidebarSection) => {
    setCurrent(id)
    props.onFocusRequest()
  }
  const step = (delta: number) =>
    setCurrent(visible[(visible.indexOf(activeId) + delta + visible.length) % visible.length]!)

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
  const sections: Record<SidebarSection, ReactNode> = {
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
        rows={rows.get("processes") ?? 0}
        width={inner}
        active={focused && activeId === "processes"}
        onSelect={() => select("processes")}
      />
    ),
    links: (
      <LinksSection
        links={links}
        rows={rows.get("links") ?? 0}
        width={inner}
        active={focused && activeId === "links"}
        onSelect={() => select("links")}
        onActivate={activate}
      />
    ),
  }

  const hint = focused ? "tab section · ↑↓ move · enter open · esc back" : "ctrl+l focus · ctrl+b hide"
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
      backgroundColor={theme.bg}
      onMouseDown={props.onFocusRequest}
    >
      {visible.map((id, index) => (
        <box key={id} flexDirection="column" marginTop={index === 0 ? 0 : 1} flexShrink={0}>
          {sections[id]}
        </box>
      ))}
      <box flexGrow={1} />
      <text fg={theme.subtle} wrapMode="none">
        {clipText(hint, inner)}
      </text>
    </box>
  )
}
