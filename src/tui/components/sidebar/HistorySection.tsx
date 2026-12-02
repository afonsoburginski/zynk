import { useKeyboard } from "@opentui/react"
import { useState } from "react"
import {
  historyRows,
  relativeAge,
  type HistoryGroup,
  type HistoryGroupId,
  type HistoryRow,
} from "../../../features/sidebar/history"
import { clipText, windowStart } from "../../../features/sidebar/layout"
import type { SessionSummary } from "../../../runtime/contracts/runtime"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Row, Section } from "./Section"

const WHEEL_STEP_ROWS = 3
/** The age column (`12m`, `3d`, `2026-01-04`) and the space before it. */
const AGE_COLUMNS = 11

/** Rows the section wants: the header, then one per group header and session. */
export function historyRowCount(groups: HistoryGroup[] | null | undefined): number {
  if (!groups) return 2
  return 1 + groups.reduce((sum, g) => sum + 1 + g.sessions.length, 0)
}

const rowKey = (row: HistoryRow) => (row.kind === "group" ? `g:${row.group}` : `s:${row.group}:${row.session.id}`)

/**
 * Stored conversations in two groups: those of this folder and all of them. Enter opens a session's
 * details and its last messages; `r` resumes it here; `y` copies its id.
 */
export function HistorySection({
  groups,
  error,
  currentIds,
  now,
  rows,
  width,
  active,
  onSelect,
  collapsed,
  onToggle,
  onOpen,
  onResume,
  onCopyId,
}: {
  /** Undefined while loading. */
  groups: HistoryGroup[] | null | undefined
  error: string | null
  /** The open session, left out of the lists. */
  currentIds: ReadonlySet<string>
  now: number
  rows: number
  width: number
  active: boolean
  onSelect: () => void
  collapsed: boolean
  onToggle: () => void
  onOpen: (session: SessionSummary) => void
  onResume: (session: SessionSummary) => void
  onCopyId: (session: SessionSummary) => void
}) {
  const { theme } = useTheme()
  const [folded, setFolded] = useState<Set<HistoryGroupId>>(new Set())
  const [cursorKey, setCursorKey] = useState<string | null>(null)
  const list = groups ? historyRows(groups, folded, currentIds) : []
  const cursor = Math.max(
    0,
    list.findIndex((r) => rowKey(r) === cursorKey),
  )
  const current = list[cursor]

  const moveTo = (index: number) => {
    const target = list[Math.min(list.length - 1, Math.max(0, index))]
    if (target) setCursorKey(rowKey(target))
  }
  const toggleGroup = (id: HistoryGroupId) =>
    setFolded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  useKeyboard((key) => {
    if (!active || collapsed || key.ctrl || key.meta) return
    if (key.name === "down" || key.sequence === "j") return moveTo(cursor + 1)
    if (key.name === "up" || key.sequence === "k") return moveTo(cursor - 1)
    if (!current) return
    if (current.kind === "group") {
      if (key.name === "return" || key.name === "space" || key.name === "right" || key.name === "left")
        toggleGroup(current.group)
      return
    }
    if (key.name === "return" || key.name === "space") return onOpen(current.session)
    if (key.sequence === "r") return onResume(current.session)
    if (key.sequence === "y") return onCopyId(current.session)
    if (key.name === "left") {
      toggleGroup(current.group)
      setCursorKey(`g:${current.group}`)
    }
  })

  const others = (id: HistoryGroupId) => groups?.find((g) => g.id === id)?.sessions.filter((s) => !currentIds.has(s.id) && s.messageCount !== 0)
  const here = others("folder")
  const meta = here ? `${here.length} here` : undefined
  const capacity = Math.max(1, rows - 1)
  const start = windowStart(list.length, cursor, capacity)
  const shown = list.slice(start, start + capacity)
  const inner = Math.max(1, width - BODY_INDENT)

  const message = (text: string, color: string) => (
    <text fg={color} wrapMode="none">
      {clipText(` ${text}`, width)}
    </text>
  )

  return (
    <Section
      title="History"
      meta={meta}
      rows={rows}
      width={width}
      active={active}
      onSelect={onSelect}
      collapsed={collapsed}
      onToggle={onToggle}
    >
      <box
        flexDirection="column"
        flexShrink={0}
        onMouseScroll={(e) => {
          if (!e.scroll) return
          moveTo(cursor + (e.scroll.direction === "up" ? -WHEEL_STEP_ROWS : WHEEL_STEP_ROWS))
        }}
      >
        {error
          ? message(`Could not list sessions: ${error}`, theme.error)
          : groups === undefined || groups === null
            ? message("Reading sessions…", theme.subtle)
            : shown.map((row, i) => {
                const index = start + i
                const selected = active && index === cursor
                const click = () => {
                  onSelect()
                  setCursorKey(rowKey(row))
                  if (index !== cursor) return
                  if (row.kind === "group") toggleGroup(row.group)
                  else onOpen(row.session)
                }
                if (row.kind === "group")
                  return (
                    <Row key={rowKey(row)} selected={selected} onClick={click}>
                      <text wrapMode="none">
                        <span fg={theme.subtle}>{row.folded ? "▸ " : "▾ "}</span>
                        {/* Bold in the body colour: a group, set apart from the muted session titles
                            and from the uppercase section title above. */}
                        <span fg={theme.fg}>
                          <strong>{row.label}</strong>
                        </span>
                        <span fg={theme.subtle}>{` ${row.count}`}</span>
                      </text>
                    </Row>
                  )
                const s = row.session
                const age = relativeAge(s.lastActiveAt ?? s.startedAt, now)
                const title = s.title || s.preview || s.id
                return (
                  <Row key={rowKey(row)} selected={selected} onClick={click}>
                    <text flexGrow={1} wrapMode="none">
                      <span fg={theme.subtle}>{"  "}</span>
                      <span fg={s.running ? theme.success : theme.fg}>{s.running ? "● " : ""}</span>
                      <span fg={selected ? theme.fg : theme.muted}>
                        {clipText(title, Math.max(1, inner - age.length - 3 - (s.running ? 2 : 0)))}
                      </span>
                    </text>
                    <text width={Math.min(AGE_COLUMNS, age.length + 1)} fg={theme.subtle} wrapMode="none">
                      {` ${age}`}
                    </text>
                  </Row>
                )
              })}
        {groups && list.every((r) => r.kind === "group") && !error
          ? message("No other sessions yet", theme.subtle)
          : null}
      </box>
    </Section>
  )
}
