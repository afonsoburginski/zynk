import {
  layoutGraph,
  scrollFor,
  type GraphEdge,
  type GraphNode,
  type Paint,
} from "../../features/graph/layout"
import { useTheme } from "../theme-context"

/**
 * Renders a layered DAG (pipeline stages, agent trees, CI job `needs`) inside a fixed viewport.
 * The selected node is drawn highlighted and kept in view horizontally and vertically.
 */
export function Graph({
  nodes,
  edges,
  width,
  height,
  selectedId,
  boxWidth = 24,
}: {
  nodes: GraphNode[]
  edges: GraphEdge[]
  width: number
  height: number
  selectedId?: string
  boxWidth?: number
}) {
  const { theme } = useTheme()
  if (!nodes.length) return <text fg={theme.subtle}>Nothing to draw yet.</text>
  const canvas = layoutGraph(nodes, edges, boxWidth)
  const dx = scrollFor(canvas, selectedId, width, boxWidth)
  const sel = selectedId ? canvas.boxes.get(selectedId) : undefined
  const dy = sel && canvas.height > height ? Math.max(0, Math.min(canvas.height - height, sel.y - 1)) : 0
  const color = (p: Paint): string =>
    ({
      border: theme.borderStrong,
      text: theme.fg,
      edge: theme.subtle,
      selected: theme.fg,
      running: theme.accent,
      done: theme.success,
      failed: theme.error,
      pending: theme.subtle,
      incomplete: theme.warning,
      cancelled: theme.warning,
      skipped: theme.subtle,
    })[p]
  const statusOf = new Map(nodes.map((n) => [n.id, n.status]))

  return (
    <box flexDirection="column">
      {canvas.rows.slice(dy, dy + height).map((row, i) => {
        const y = dy + i
        const spans: { text: string; fg: string }[] = []
        for (let x = dx; x < Math.min(row.length, dx + width); x++) {
          const cell = row[x]!
          let fg = color(cell.paint)
          // Selected box border in the foreground colour; failed/running boxes tinted by status.
          for (const [id, b] of canvas.boxes) {
            if (x >= b.x && x < b.x + boxWidth && y >= b.y && y < b.y + 3 && cell.paint === "border") {
              const st = statusOf.get(id)
              fg =
                id === selectedId
                  ? theme.fg
                  : st === "failed"
                    ? theme.error
                    : st === "running"
                      ? theme.accent
                      : fg
              break
            }
          }
          const last = spans[spans.length - 1]
          if (last && last.fg === fg) last.text += cell.ch
          else spans.push({ text: cell.ch, fg })
        }
        return (
          <text key={y}>
            {spans.map((s, j) => (
              <span key={j} fg={s.fg}>
                {s.text}
              </span>
            ))}
          </text>
        )
      })}
      {canvas.width > width ? (
        <text
          fg={theme.subtle}
        >{`… ${dx > 0 ? "◂ " : ""}wider than the view${dx + width < canvas.width ? " ▸" : ""}`}</text>
      ) : null}
    </box>
  )
}
