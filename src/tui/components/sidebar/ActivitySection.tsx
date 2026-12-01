import { useKeyboard } from "@opentui/react"
import { useEffect, useRef, useState } from "react"
import { Spinner } from "../../../design-system/components/primitives"
import { glyphs, type Theme } from "../../../design-system/tokens"
import type { Activity, ActivityItem, ActivityState } from "../../../features/sidebar/activity"
import { clipText, windowStart } from "../../../features/sidebar/layout"
import { formatClock } from "../../../features/sidebar/visual"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Row, Section } from "./Section"

/** Columns kept on the right for the elapsed time (`12m05s`). */
const TIME_COLUMNS = 7
/** Lines of output shown under an opened item. */
export const DETAIL_ROWS = 4
/** A second `x` within this window stops the item; the first only arms it. */
const STOP_CONFIRM_MS = 3000
const MS_PER_SECOND = 1000
const WHEEL_STEP_ROWS = 1

const STATE_GLYPH: Record<Exclude<ActivityState, "running">, string> = {
  waiting: glyphs.approval,
  done: glyphs.done,
  failed: glyphs.failed,
  cancelled: glyphs.cancelled,
}

const stateColor = (state: ActivityState, theme: Theme): string =>
  ({
    waiting: theme.warning,
    running: theme.accent,
    done: theme.success,
    failed: theme.error,
    cancelled: theme.muted,
  })[state]

/** Items that can be stopped from the sidebar. */
const stoppable = (item: ActivityItem) =>
  item.state === "running" && (item.kind !== "subagent" || item.targetId !== undefined)

function elapsedOf(item: ActivityItem, now: number): string {
  if (item.startedAt === undefined) return ""
  const end = item.endedAt ?? now
  return formatClock((end - item.startedAt) / MS_PER_SECOND)
}

/** Rows the section needs for `activity`, header included. */
export function activityRowCount(activity: Activity, detailOpen: boolean): number {
  return 1 + Math.max(1, activity.items.length) + (detailOpen ? DETAIL_ROWS : 0)
}

/**
 * What is working for this session: an approval waiting on you, the turn, delegated children,
 * background processes and QA, each with its elapsed time. Finished work stays a few seconds with
 * its mark; with nothing left, one line says so.
 */
export function ActivitySection({
  activity,
  now,
  rows,
  width,
  active,
  onSelect,
  collapsed,
  onToggle,
  onStop,
  detailFor,
  onDetailChange,
}: {
  activity: Activity
  now: number
  rows: number
  width: number
  active: boolean
  onSelect: () => void
  collapsed: boolean
  onToggle: () => void
  onStop: (item: ActivityItem) => void
  /** The output to show under an opened item; undefined when the runtime keeps none. */
  detailFor: (item: ActivityItem) => Promise<string | undefined>
  /** An item was opened or closed: the section needs more or fewer rows. */
  onDetailChange: (open: boolean) => void
}) {
  const { theme } = useTheme()
  const { items } = activity
  const [cursorKey, setCursorKey] = useState<string | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [detail, setDetail] = useState<string[] | null>(null)
  const [armedKey, setArmedKey] = useState<string | null>(null)
  const armedAt = useRef(0)

  const found = items.findIndex((i) => i.key === cursorKey)
  const cursor = Math.max(0, found)
  const current = items[cursor]
  const opened = items.find((i) => i.key === openKey)

  // An opened item that finished and left the list closes its output.
  useEffect(() => {
    if (openKey && !opened) {
      setOpenKey(null)
      onDetailChange(false)
    }
  }, [openKey, opened, onDetailChange])

  useEffect(() => {
    if (!opened) return setDetail(null)
    let alive = true
    setDetail(null)
    detailFor(opened).then(
      (text) => alive && setDetail(text ? text.trimEnd().split("\n").slice(-DETAIL_ROWS) : []),
      () => alive && setDetail([]),
    )
    return () => {
      alive = false
    }
    // Re-read when the item's state changes, not on every clock tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened?.key, opened?.state, opened?.detail])

  const moveTo = (index: number) => {
    const target = items[Math.min(items.length - 1, Math.max(0, index))]
    if (target) setCursorKey(target.key)
  }
  const toggleDetail = (item: ActivityItem) => {
    const open = openKey !== item.key
    setOpenKey(open ? item.key : null)
    onDetailChange(open)
  }
  const stop = (item: ActivityItem) => {
    if (!stoppable(item)) return
    if (armedKey === item.key && Date.now() - armedAt.current < STOP_CONFIRM_MS) {
      setArmedKey(null)
      onStop(item)
      return
    }
    armedAt.current = Date.now()
    setArmedKey(item.key)
  }

  useKeyboard((key) => {
    if (!active || collapsed || key.ctrl || key.meta) return
    if (key.name === "down" || key.sequence === "j") return moveTo(cursor + 1)
    if (key.name === "up" || key.sequence === "k") return moveTo(cursor - 1)
    if (!current) return
    if (key.name === "return" || key.name === "space") return toggleDetail(current)
    if (key.sequence === "x") return stop(current)
  })

  const meta = activity.running > 0 ? `${activity.running} running` : "idle"
  const detailRows = opened ? DETAIL_ROWS : 0
  const capacity = Math.max(1, rows - 1 - detailRows)
  const start = windowStart(items.length, cursor, capacity)
  const textWidth = Math.max(1, width - BODY_INDENT - 2 - TIME_COLUMNS)

  const idleLine = () => {
    if (activity.lastEndedAt === undefined)
      return (
        <text fg={theme.subtle} wrapMode="none">
          {clipText(" Nothing has run yet", width)}
        </text>
      )
    const ago = formatClock((now - activity.lastEndedAt) / MS_PER_SECOND)
    return (
      <text wrapMode="none">
        <span fg={theme.success}>{` ${glyphs.done} All done`}</span>
        <span fg={theme.subtle}>{clipText(` · last activity ${ago} ago`, width - 11)}</span>
      </text>
    )
  }

  return (
    <Section
      title="Activity"
      meta={meta}
      metaColor={activity.running > 0 ? theme.accent : theme.success}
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
        {items.length === 0
          ? idleLine()
          : items.slice(start, start + capacity).map((item, i) => {
              const index = start + i
              const color = stateColor(item.state, theme)
              const armed = armedKey === item.key
              const label = armed
                ? "press x again to stop"
                : item.detail
                  ? `${item.title} · ${item.detail}`
                  : item.title
              const row = (
                <Row
                  key={item.key}
                  selected={active && index === cursor}
                  onClick={() => {
                    onSelect()
                    if (index === cursor) toggleDetail(item)
                    else setCursorKey(item.key)
                  }}
                >
                  <text width={2} wrapMode="none">
                    {item.state === "running" ? (
                      <Spinner color={color} />
                    ) : (
                      <span fg={color}>{STATE_GLYPH[item.state]}</span>
                    )}
                  </text>
                  <text
                    flexGrow={1}
                    fg={
                      armed
                        ? theme.warning
                        : item.state === "running" || item.state === "waiting"
                          ? theme.fg
                          : theme.muted
                    }
                    wrapMode="none"
                  >
                    {clipText(label, textWidth)}
                  </text>
                  <text width={TIME_COLUMNS} fg={theme.subtle} wrapMode="none">
                    {elapsedOf(item, now).padStart(TIME_COLUMNS)}
                  </text>
                </Row>
              )
              if (item.key !== openKey) return row
              const lines = detail === null ? ["…"] : detail.length ? detail : ["no output kept"]
              return (
                <box key={item.key} flexDirection="column" flexShrink={0}>
                  {row}
                  <box
                    flexDirection="column"
                    height={DETAIL_ROWS}
                    flexShrink={0}
                    paddingLeft={BODY_INDENT + 2}
                  >
                    {lines.map((line, n) => (
                      <text key={n} fg={theme.subtle} wrapMode="none">
                        {clipText(line, width - BODY_INDENT - 2)}
                      </text>
                    ))}
                  </box>
                </box>
              )
            })}
      </box>
    </Section>
  )
}
