import { glyphs } from "../../design-system/tokens"
import { truncate } from "../../design-system/components/primitives"
import type { TodoItem } from "../../runtime/contracts/events"
import { useTheme } from "../theme-context"

const MAX_ROWS = 6

/** The agent's own task list from Hermes `todo.updated`; shown only while it has open items. */
export function PlanPanel({ todos, width }: { todos: TodoItem[]; width: number }) {
  const { theme } = useTheme()
  const open = todos.filter((t) => t.status === "pending" || t.status === "in_progress")
  if (todos.length === 0 || open.length === 0) return null
  const done = todos.filter((t) => t.status === "completed").length
  const current = todos.findIndex((t) => t.status === "in_progress")
  const from = Math.max(0, Math.min(current - 1, todos.length - MAX_ROWS))
  const rows = todos.slice(from, from + MAX_ROWS)
  return (
    <box flexDirection="column" paddingLeft={3} marginBottom={1} flexShrink={0}>
      <text>
        <span fg={theme.fg}>Plan</span>
        <span fg={theme.subtle}>{`  ${done}/${todos.length} done`}</span>
      </text>
      {rows.map((t) => {
        const [glyph, color, fg] =
          t.status === "completed"
            ? [glyphs.done, theme.success, theme.subtle]
            : t.status === "in_progress"
              ? [glyphs.running, theme.accent, theme.fg]
              : t.status === "cancelled"
                ? [glyphs.cancelled, theme.subtle, theme.subtle]
                : [glyphs.pending, theme.subtle, theme.muted]
        return (
          <text key={t.id}>
            <span fg={color}>{`${glyph} `}</span>
            <span fg={fg}>{truncate(t.content, width - 10)}</span>
          </text>
        )
      })}
      {todos.length > MAX_ROWS ? (
        <text fg={theme.subtle}>{`… ${todos.length - rows.length} more`}</text>
      ) : null}
    </box>
  )
}
