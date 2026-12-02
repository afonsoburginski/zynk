import { useKeyboard } from "@opentui/react"
import { realpathSync } from "node:fs"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { AppCommandId } from "../../../features/commands/registry"
import type { ConversationState } from "../../../features/conversation/store"
import { deriveActivity, type ActivityItem } from "../../../features/sidebar/activity"
import { loadChanges, sessionTouchedPaths, type ChangedFile } from "../../../features/sidebar/changes"
import {
  allocateRows,
  clampSidebarWidth,
  sidebarContentWidth,
  type SectionRequest,
} from "../../../features/sidebar/layout"
import type { HistoryGroup } from "../../../features/sidebar/history"
import { linksFor, type SidebarLinkId } from "../../../features/sidebar/links"
import type { SessionSummary } from "../../../runtime/contracts/runtime"
import { deriveMetrics } from "../../../features/sidebar/metrics"
import type { QaRun } from "../../../features/qa/runner"
import {
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  type SidebarConfig,
  type SidebarSection,
} from "../../../infrastructure/configuration/config"
import { useTheme } from "../../theme-context"
import { ActivitySection, activityRowCount } from "./ActivitySection"
import { ChangesSection, changesRowCount } from "./ChangesSection"
import { HistorySection, historyRowCount } from "./HistorySection"
import { FilesSection } from "./FilesSection"
import { LinksDock } from "./LinksSection"
import { ProcessesSection } from "./ProcessesSection"
import { SessionSection, sessionRowCount } from "./SessionSection"
import { usePolledLoad } from "./use-polled-load"
import { useProcessTree } from "./use-process-tree"

/** Rows each section needs to be readable (header included). */
const ACTIVITY_MIN_ROWS = 2
const ACTIVITY_MAX_ROWS = 12
const CHANGES_MIN_ROWS = 4
const SESSION_MIN_ROWS = 3
const PROCESSES_PREFERRED_ROWS = 10
const HISTORY_MIN_ROWS = 3
const HISTORY_MAX_ROWS = 24

/**
 * Hint rows at the bottom: one when the sidebar is not focused, two when it is (the focused section's
 * own keys, then the keys every section shares). The dock of view chips sits above them, with a gap.
 */
const HINT_ROWS = 1
const FOCUSED_HINT_ROWS = 2
const DOCK_ROWS = 2

/** `[` and `]` change the width by this many columns. */
const WIDTH_STEP = 2
/** Columns from the sidebar's left edge that grab the border for a resize. */
const BORDER_GRAB_COLUMNS = 1

/** A folded section keeps only its header row. */
const COLLAPSED_ROWS = 1

/** Elapsed times move every second while something runs; the "last activity" line, every half minute. */
const TICK_BUSY_MS = 1000
const TICK_IDLE_MS = 30_000

/** Sections that take rows; the links render as the dock instead. */
type StackedSection = Exclude<SidebarSection, "links">

/** Each of the first two sections has a second view: the OS process tree and the full file tree. */
type ActivityMode = "work" | "system"
type ChangesMode = "changes" | "tree"

function useTicker(intervalMs: number): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

export interface SidebarProps {
  state: ConversationState
  config: SidebarConfig
  width: number
  height: number
  /** The sidebar owns the keyboard; the composer does not. */
  focused: boolean
  cwd: string
  /** The runtime's local process id, for the OS process tree. */
  processId: number | undefined
  /** When this Zynk opened the current session, for the session clock. */
  sessionStartedAt: number | undefined
  qaRun: QaRun | null
  /** An approval or clarify is waiting on the user. */
  approvalPending: boolean
  /** The runtime lists its subagents, so zero running is a real zero. */
  subagentsTracked: boolean
  /** The sidebar was clicked: take the keyboard. */
  onFocusRequest: () => void
  /** Put `@<path>` in the composer; `path` is relative to the session directory. */
  onInsertPath: (path: string) => void
  /** Open the diff of a changed file in the Git view. */
  onOpenDiff: (file: ChangedFile) => void
  /** Stop a running item: the turn, a subagent, a background process or QA. */
  onStop: (item: ActivityItem) => void
  /** The output to show under an opened activity item. */
  detailFor: (item: ActivityItem) => Promise<string | undefined>
  /** Open one of the existing views. */
  onOpen: (command: AppCommandId) => void
  /** Persist a change to the sidebar configuration (folded sections). */
  onConfigChange: (next: SidebarConfig) => void
  /** Columns of the whole terminal; the sidebar sits at its right edge. */
  terminalWidth: number
  /** A new width while the border is dragged (`persist` false) and when the drag ends or a key sets it. */
  onResize: (width: number, persist: boolean) => void
  /** Stored sessions, this folder's and all; undefined when the runtime cannot list them. */
  loadHistory?: () => Promise<HistoryGroup[]>
  /** Ids of the open session (live and stored), left out of the history. */
  currentSessionIds: ReadonlySet<string>
  onOpenSession: (session: SessionSummary) => void
  onResumeSession: (session: SessionSummary) => void
  onCopySessionId: (session: SessionSummary) => void
}

/**
 * The optional right-hand panel. It answers, top to bottom: is anything still running, what changed
 * in the repository, and how much of the session is used. Every figure comes from the runtime, from
 * `git`/`ps` or from Zynk's own measurements; what is not known shows as absent.
 */
export function Sidebar(props: SidebarProps) {
  const { theme } = useTheme()
  const { config, state, focused } = props
  const stacked = config.sections.filter((id): id is StackedSection => id !== "links")
  const [current, setCurrent] = useState<SidebarSection>(stacked[0] ?? config.sections[0]!)
  const [activityMode, setActivityMode] = useState<ActivityMode>("work")
  const [changesMode, setChangesMode] = useState<ChangesMode>("changes")
  const [detailOpen, setDetailOpen] = useState(false)
  const [resizing, setResizing] = useState(false)
  const dragWidth = useRef(props.width)
  const latestWidth = useRef(props.width)
  useEffect(() => {
    latestWidth.current = props.width
  }, [props.width])
  const resizeTo = (width: number) =>
    clampSidebarWidth(width, props.terminalWidth, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX)
  const endResize = () => {
    if (!resizing) return
    setResizing(false)
    props.onResize(dragWidth.current, true)
  }
  const links = useMemo(() => linksFor(config.sections), [config.sections])
  const showDock = config.sections.includes("links") && links.length > 0
  const shows = (id: StackedSection) => stacked.includes(id) && !config.collapsed.includes(id)

  const metrics = useMemo(
    () => deriveMetrics(state, { subagentsTracked: props.subagentsTracked, qa: props.qaRun }),
    [state, props.subagentsTracked, props.qaRun],
  )

  // The clock runs fast only while something runs or a finished mark is still on screen.
  const [busy, setBusy] = useState(false)
  const now = useTicker(busy ? TICK_BUSY_MS : TICK_IDLE_MS)
  const activity = useMemo(
    () => deriveActivity(state, { now, qa: props.qaRun, approvalPending: props.approvalPending }),
    [state, now, props.qaRun, props.approvalPending],
  )
  const live = activity.items.length > 0
  useEffect(() => setBusy(live), [live])
  const working = activity.running > 0

  // Children and write tools change files: their activity reloads the changes, as do finished tools.
  const children = Object.values(state.subagents)
  const fileActivity =
    metrics.tools.done + children.reduce((sum, c) => sum + c.toolCalls + (c.running ? 0 : 1), 0)
  // git reports real paths; a session directory reached through a symlink (macOS /var is /private/var)
  // must be compared in the same form.
  const realCwd = useMemo(() => realPath(props.cwd), [props.cwd])
  const touched = useMemo(() => sessionTouchedPaths(state, realCwd), [state, realCwd])
  const changesShown = shows("changes") && changesMode === "changes"
  const changes = usePolledLoad(
    () => (changesShown ? loadChanges(props.cwd, touched) : Promise.resolve(undefined)),
    `${props.cwd}\0${fileActivity}\0${changesShown}`,
    working,
  )

  const historyShown = shows("history") && props.loadHistory !== undefined
  const history = usePolledLoad(
    () => (historyShown && props.loadHistory ? props.loadHistory() : Promise.resolve(undefined)),
    `${state.sessionId ?? ""}\0${historyShown}`,
  )

  const processesShown = shows("activity") && activityMode === "system"
  const processes = useProcessTree(props.processId, processesShown)

  const isCollapsed = (id: StackedSection) => config.collapsed.includes(id)
  const toggleCollapsed = (id: StackedSection) =>
    props.onConfigChange({
      ...config,
      collapsed: isCollapsed(id) ? config.collapsed.filter((c) => c !== id) : [...config.collapsed, id],
    })

  const processDetail = focused && current === "activity" ? 1 : 0
  const requests: SectionRequest[] = stacked.map((id) => {
    if (isCollapsed(id)) return { id, min: COLLAPSED_ROWS, want: COLLAPSED_ROWS }
    switch (id) {
      case "activity":
        return activityMode === "system"
          ? {
              id,
              min: ACTIVITY_MIN_ROWS,
              want: Math.min(
                PROCESSES_PREFERRED_ROWS,
                1 + Math.max(1, processes.tree?.count ?? 0) + processDetail,
              ),
            }
          : {
              id,
              min: ACTIVITY_MIN_ROWS,
              want: Math.min(ACTIVITY_MAX_ROWS, activityRowCount(activity, detailOpen)),
            }
      case "changes":
        return { id, min: CHANGES_MIN_ROWS, want: Infinity }
      case "session":
        return { id, min: SESSION_MIN_ROWS, want: sessionRowCount(metrics) }
      case "history":
        return { id, min: HISTORY_MIN_ROWS, want: Math.min(HISTORY_MAX_ROWS, historyRowCount(history.data)) }
    }
  })
  const hintRows = focused ? FOCUSED_HINT_ROWS : HINT_ROWS
  const rows = allocateRows(props.height - hintRows - (showDock ? DOCK_ROWS : 0), requests)
  // The changes list takes only the rows it fills; what is left stays as space above the dock.
  if (changesMode === "changes" && changes.data !== undefined && rows.has("changes"))
    rows.set(
      "changes",
      Math.min(rows.get("changes")!, Math.max(CHANGES_MIN_ROWS, changesRowCount(changes.data))),
    )
  const visible = stacked.filter((id) => rows.has(id))
  const activeId = (visible.includes(current as StackedSection) ? current : visible[0]!) as StackedSection

  const select = (id: SidebarSection) => {
    setCurrent(id)
    props.onFocusRequest()
  }
  const step = (delta: number) =>
    setCurrent(visible[(visible.indexOf(activeId) + delta + visible.length) % visible.length]!)

  const activate = (id: SidebarLinkId) => {
    const link = links.find((l) => l.id === id)
    if (link?.command) props.onOpen(link.command)
  }

  useKeyboard((key) => {
    if (!focused || key.ctrl || key.meta) return
    if (key.name === "tab" || key.name === "backtab") {
      step(key.shift || key.name === "backtab" ? -1 : 1)
      return
    }
    if (key.sequence === "c") return toggleCollapsed(activeId)
    if (key.sequence === "[" || key.sequence === "]") {
      // Key repeat can outrun the re-render, so each press steps from the last width asked for.
      latestWidth.current = resizeTo(latestWidth.current + (key.sequence === "]" ? WIDTH_STEP : -WIDTH_STEP))
      return props.onResize(latestWidth.current, true)
    }
    if (key.sequence === "p" && activeId === "activity")
      return setActivityMode((m) => (m === "work" ? "system" : "work"))
    if (key.sequence === "t" && activeId === "changes")
      return setChangesMode((m) => (m === "changes" ? "tree" : "changes"))
    const link = links.find((l) => l.key === key.sequence)
    if (link) return activate(link.id)
    const index = Number(key.sequence) - 1
    if (Number.isInteger(index) && visible[index]) setCurrent(visible[index]!)
  })

  const onDetailChange = useCallback((open: boolean) => setDetailOpen(open), [])
  const inner = sidebarContentWidth(props.width)
  const common = (id: StackedSection) => ({
    rows: rows.get(id) ?? 0,
    width: inner,
    active: focused && activeId === id,
    onSelect: () => select(id),
    collapsed: isCollapsed(id),
    onToggle: () => toggleCollapsed(id),
  })
  const sections: Record<StackedSection, ReactNode> = {
    activity:
      activityMode === "system" ? (
        <ProcessesSection
          {...common("activity")}
          rootPid={props.processId}
          tree={processes.tree}
          error={processes.error}
        />
      ) : (
        <ActivitySection
          {...common("activity")}
          activity={activity}
          now={now}
          onStop={props.onStop}
          detailFor={props.detailFor}
          onDetailChange={onDetailChange}
        />
      ),
    changes:
      changesMode === "tree" ? (
        <FilesSection
          {...common("changes")}
          cwd={props.cwd}
          refreshKey={fileActivity}
          working={working}
          onInsert={props.onInsertPath}
        />
      ) : (
        <ChangesSection
          {...common("changes")}
          snapshot={changes.data}
          error={changes.error}
          onOpenDiff={props.onOpenDiff}
          onInsert={(file) => props.onInsertPath(relativeTo(realCwd, file.absolute))}
        />
      ),
    session: (
      <SessionSection
        {...common("session")}
        metrics={metrics}
        sessionStartedAt={props.sessionStartedAt}
        now={now}
      />
    ),
    history: (
      <HistorySection
        {...common("history")}
        groups={props.loadHistory ? history.data : []}
        error={props.loadHistory ? history.error : "this runtime does not list sessions"}
        currentIds={props.currentSessionIds}
        now={now}
        onOpen={props.onOpenSession}
        onResume={props.onResumeSession}
        onCopyId={props.onCopySessionId}
      />
    ),
  }

  const sectionHints: Record<StackedSection, [string, string][]> = {
    activity:
      activityMode === "system"
        ? [
            ["↑↓", "move"],
            ["p", "back to work"],
          ]
        : [
            ["enter", "output"],
            ["x", "stop"],
            ["p", "system"],
          ],
    changes:
      changesMode === "tree"
        ? [
            ["enter", "@path"],
            ["t", "changes"],
          ]
        : [
            ["enter", "diff"],
            ["a", "@path"],
            ["t", "tree"],
          ],
    session: [[`1-${visible.length}`, "jump to section"]],
    history: [
      ["enter", "details"],
      ["r", "resume"],
      ["y", "copy id"],
    ],
  }
  const hintLines: [string, string][][] = focused
    ? [
        sectionHints[activeId],
        [
          ["tab", "next"],
          ["c", "fold"],
          ["[ ]", "width"],
          ["esc", "back"],
        ],
      ]
    : [
        [
          ["ctrl+l", "focus"],
          ["ctrl+b", "hide"],
        ],
      ]
  return (
    <box
      flexDirection="column"
      width={props.width}
      height={props.height}
      flexShrink={0}
      border={["left"]}
      borderColor={resizing ? theme.accent : focused ? theme.focus : theme.border}
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={theme.surface}
      onMouseDown={(e) => {
        // A press on the left border (or the column beside it) starts a resize; anywhere else focuses.
        if (e.x - (props.terminalWidth - props.width) <= BORDER_GRAB_COLUMNS) {
          dragWidth.current = props.width
          setResizing(true)
          return
        }
        props.onFocusRequest()
      }}
      onMouseDrag={(e) => {
        if (!resizing) return
        dragWidth.current = resizeTo(props.terminalWidth - e.x)
        props.onResize(dragWidth.current, false)
      }}
      onMouseDragEnd={endResize}
      onMouseUp={endResize}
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
      {hintLines.map((line, row) => (
        <text key={row} wrapMode="none">
          {fitHints(line, inner).map(([keys, label], i) => (
            <span key={keys}>
              <span fg={theme.subtle}>{i ? " · " : ""}</span>
              <span fg={theme.muted}>{keys}</span>
              <span fg={theme.subtle}>{` ${label}`}</span>
            </span>
          ))}
        </text>
      ))}
    </box>
  )
}

/** The hints that fit in `width` columns, in order; one that does not fit is skipped. */
function fitHints(hints: [string, string][], width: number): [string, string][] {
  let used = 0
  return hints.filter(([keys, label]) => {
    const next = used + (used ? 3 : 0) + keys.length + 1 + label.length
    if (next > width) return false
    used = next
    return true
  })
}

function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/** A path for `@` mentions: relative to the session directory when inside it, absolute otherwise. */
function relativeTo(cwd: string, absolute: string): string {
  const base = cwd.endsWith("/") ? cwd : `${cwd}/`
  return absolute.startsWith(base) ? absolute.slice(base.length) : absolute
}
