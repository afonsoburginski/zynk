import { useKeyboard } from "@opentui/react"
import { homedir } from "node:os"
import { basename } from "node:path"
import { useEffect, useState } from "react"
import {
  historyRows,
  relativeAge,
  type HistoryGroup,
  type HistoryGroupId,
  type HistoryRow,
} from "../../features/sidebar/history"
import { clipText, windowStart } from "../../features/sidebar/layout"
import type { SessionSummary } from "../../runtime/contracts/runtime"
import { useTheme } from "../theme-context"
import { BODY_INDENT, Row, Section } from "./sidebar/Section"
import { usePolledLoad } from "./sidebar/use-polled-load"

export const HISTORY_PANEL_WIDTH = 40
const WHEEL_STEP_ROWS = 3
const HINT_ROWS = 2
/** The blank row between the two groups. */
const GAP_ROWS = 1
const TICK_MS = 30_000

const rowKey = (row: HistoryRow) => (row.kind === "group" ? `g:${row.group}` : `s:${row.group}:${row.session.id}`)

/**
 * The left-hand panel of stored conversations, in two groups: this folder's and all of them, the
 * latter naming each one's folder. Enter opens a session's details and last messages; `r` resumes
 * it here; `y` copies its id.
 */
export function HistoryPanel({
  loadHistory,
  currentIds,
  height,
  focused,
  onFocusRequest,
  onOpen,
  onResume,
  onCopyId,
}: {
  /** Undefined until the runtime is ready; the panel shows it as loading. */
  loadHistory: (() => Promise<HistoryGroup[]>) | undefined
  /** The open session, left out of the lists. */
  currentIds: ReadonlySet<string>
  height: number
  focused: boolean
  onFocusRequest: () => void
  onOpen: (session: SessionSummary) => void
  onResume: (session: SessionSummary) => void
  onCopyId: (session: SessionSummary) => void
}) {
  const { theme } = useTheme()
  const history = usePolledLoad(
    () => (loadHistory ? loadHistory() : Promise.resolve(undefined)),
    `${[...currentIds].join()}\0${loadHistory !== undefined}`,
  )
  const groups = loadHistory ? history.data : undefined
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [])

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
    if (!focused || key.ctrl || key.meta) return
    if (key.name === "down" || key.sequence === "j") return moveTo(cursor + 1)
    if (key.name === "up" || key.sequence === "k") return moveTo(cursor - 1)
    if (!current) return
    if (current.kind === "group") {
      if (key.name === "return" || key.name === "space" || key.name === "right" || key.name === "left")
        toggleGroup(current.group)
      return
    }
    if (key.name === "return" || key.name === "space") return onOpen(current.session)
    if (key.name === "r") return onResume(current.session)
    if (key.name === "y") return onCopyId(current.session)
    if (key.name === "left") {
      toggleGroup(current.group)
      setCursorKey(`g:${current.group}`)
    }
  })

  const width = HISTORY_PANEL_WIDTH - 3
  const here = list.find((r) => r.kind === "group" && r.group === "folder")
  const meta = here?.kind === "group" ? `${here.count} here` : undefined
  const rows = Math.max(3, height - HINT_ROWS)
  const capacity = Math.max(1, rows - 1 - GAP_ROWS)
  const start = windowStart(list.length, cursor, capacity)
  const shown = list.slice(start, start + capacity)
  const inner = Math.max(1, width - BODY_INDENT)

  const message = (text: string, color: string) => (
    <text fg={color} wrapMode="none">
      {clipText(` ${text}`, width)}
    </text>
  )
  const error = loadHistory ? history.error : null

  const hints: [string, string][][] = focused
    ? [
        [
          ["enter", "details"],
          ["r", "resume"],
          ["y", "copy id"],
        ],
        [
          ["ctrl+r", "hide"],
          ["esc", "back"],
        ],
      ]
    : [[["ctrl+r", "hide"]], [["click", "focus"]]]

  return (
    <box
      flexDirection="column"
      width={HISTORY_PANEL_WIDTH}
      height={height}
      flexShrink={0}
      border={["right"]}
      borderColor={focused ? theme.focus : theme.border}
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={theme.surface}
      onMouseDown={onFocusRequest}
    >
      <Section title="History" meta={meta} rows={rows} width={width} active={focused} onSelect={onFocusRequest}>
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
            : !groups
              ? message("Reading sessions…", theme.subtle)
              : shown.map((row, i) => {
                  const index = start + i
                  const selected = focused && index === cursor
                  const click = () => {
                    onFocusRequest()
                    setCursorKey(rowKey(row))
                    if (index !== cursor) return
                    if (row.kind === "group") toggleGroup(row.group)
                    else onOpen(row.session)
                  }
                  if (row.kind === "group")
                    return (
                      <box key={rowKey(row)} flexDirection="column" flexShrink={0} marginTop={index > 0 ? GAP_ROWS : 0}>
                        <Row selected={selected} onClick={click}>
                          <text wrapMode="none">
                            <span fg={theme.subtle}>{row.folded ? "▸ " : "▾ "}</span>
                            <span fg={theme.fg}>
                              <strong>{row.label}</strong>
                            </span>
                            <span fg={theme.subtle}>{` ${row.count}`}</span>
                          </text>
                        </Row>
                      </box>
                    )
                  const s = row.session
                  const age = relativeAge(s.lastActiveAt ?? s.startedAt, now)
                  const folder = row.group === "all" && s.cwd ? (s.cwd === homedir() ? "~" : basename(s.cwd)) : ""
                  const tail = [folder && clipText(folder, 14), age].filter(Boolean).join(" ")
                  const title = s.title || s.preview || s.id
                  return (
                    <Row key={rowKey(row)} selected={selected} onClick={click}>
                      <text flexGrow={1} wrapMode="none">
                        <span fg={theme.subtle}>{"  "}</span>
                        <span fg={theme.success}>{s.running ? "● " : ""}</span>
                        <span fg={selected ? theme.fg : theme.muted}>
                          {clipText(title, Math.max(1, inner - tail.length - 3 - (s.running ? 2 : 0)))}
                        </span>
                      </text>
                      <text width={tail.length + 1} wrapMode="none">
                        <span fg={theme.info}>{folder ? ` ${clipText(folder, 14)}` : " "}</span>
                        <span fg={theme.subtle}>{folder ? ` ${age}` : age}</span>
                      </text>
                    </Row>
                  )
                })}
          {groups && !error && list.every((r) => r.kind === "group") ? message("No other sessions yet", theme.subtle) : null}
        </box>
      </Section>
      <box flexGrow={1} />
      {hints.map((line, i) => (
        <text key={i} wrapMode="none">
          {line.map(([keys, label], j) => (
            <span key={keys}>
              <span fg={theme.subtle}>{j ? " · " : ""}</span>
              <span fg={theme.muted}>{keys}</span>
              <span fg={theme.subtle}>{` ${label}`}</span>
            </span>
          ))}
        </text>
      ))}
    </box>
  )
}
