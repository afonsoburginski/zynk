import { Spinner, formatDuration, truncate } from "../../design-system/components/primitives"
import type { ToolItem } from "../../features/conversation/store"
import { describeTool } from "../../features/conversation/tool-labels"
import { layoutGantt, toolNodes } from "../../features/workflow/timeline"
import { useTheme } from "../theme-context"

/**
 * Gantt of one turn's actions on a shared time axis. Bars span the reported duration (or the time
 * elapsed so far for a running action); an action with no known end gets a start marker only.
 */
export function ActionGantt({
  tools,
  width,
  rows,
  now,
  selectedId,
}: {
  tools: ToolItem[]
  width: number
  rows: number
  now: number
  selectedId?: string
}) {
  const { theme } = useTheme()
  if (!tools.length) return <text fg={theme.subtle}>This turn ran no actions.</text>
  const labelWidth = Math.max(22, Math.min(40, Math.floor(width * 0.34)))
  const metaWidth = 9
  const track = Math.max(10, width - labelWidth - metaWidth - 2)
  const nodes = toolNodes(tools)
  const { bars, spanS } = layoutGantt(nodes, now, track)
  const barOf = new Map(bars.map((b) => [b.id, b]))
  // Keep the selected action in view when there are more actions than rows.
  const room = Math.max(1, rows - 1)
  const selIdx = Math.max(
    0,
    tools.findIndex((t) => t.id === selectedId),
  )
  const start = Math.min(Math.max(0, selIdx - Math.floor(room / 2)), Math.max(0, tools.length - room))

  return (
    <box flexDirection="column">
      <box flexDirection="row">
        <text width={labelWidth} fg={theme.subtle}>
          {`action${tools.length > room ? `  (${start + 1}–${Math.min(tools.length, start + room)} of ${tools.length})` : ""}`}
        </text>
        <text width={track + 2} fg={theme.subtle}>
          {`0s${" ".repeat(Math.max(1, track - 2 - formatDuration(spanS).length))}${formatDuration(spanS)}`}
        </text>
      </box>
      {tools.slice(start, start + room).map((tool) => {
        const bar = barOf.get(tool.id)
        const running = tool.state === "running"
        const color = running ? theme.accent : tool.state === "unfinished" ? theme.warning : theme.success
        const isSel = tool.id === selectedId
        let trackText: React.ReactNode = <span fg={theme.subtle}>{" ".repeat(track)}</span>
        if (bar) {
          const body =
            bar.length === 0
              ? "●"
              : running
                ? `${"━".repeat(Math.max(0, bar.length - 1))}▸`
                : "━".repeat(bar.length)
          trackText = (
            <>
              <span fg={theme.border}>{"·".repeat(bar.offset)}</span>
              <span fg={color}>{body}</span>
              <span>{" ".repeat(Math.max(0, track - bar.offset - body.length))}</span>
            </>
          )
        }
        const label = describeTool(tool.name)
        const elapsed = tool.durationS ?? (running ? now - tool.startedAt / 1000 : undefined)
        return (
          <box key={tool.id} flexDirection="row" backgroundColor={isSel ? theme.selection : undefined}>
            <text width={labelWidth} fg={isSel ? theme.fg : theme.muted}>
              {truncate(
                `${running ? label.running : label.verb} ${tool.label ?? tool.preview ?? ""}`,
                labelWidth - 1,
              )}
            </text>
            <text width={track + 2}>{trackText}</text>
            <text>
              {running ? <Spinner color={theme.accent} /> : null}
              <span fg={theme.subtle}>{elapsed !== undefined ? ` ${formatDuration(elapsed)}` : ""}</span>
            </text>
          </box>
        )
      })}
    </box>
  )
}
