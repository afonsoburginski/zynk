import { Spinner, formatDuration, formatTokens, truncate } from "../../design-system/components/primitives"
import { layoutGantt, type SubagentNode } from "../../features/workflow/timeline"
import { useTheme } from "../theme-context"

const isRunning = (status: string) => status === "running" || status === "queued"

/** Orders nodes depth-first so children sit under their parent, as the tree prefixes assume. */
function treeOrder(nodes: SubagentNode[]): SubagentNode[] {
  const byParent = new Map<string | undefined, SubagentNode[]>()
  const ids = new Set(nodes.map((n) => n.id))
  for (const n of nodes) {
    const key = n.parentId && ids.has(n.parentId) ? n.parentId : undefined
    byParent.set(key, [...(byParent.get(key) ?? []), n])
  }
  const out: SubagentNode[] = []
  const walk = (parent: string | undefined, depth: number) => {
    for (const n of (byParent.get(parent) ?? []).sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))) {
      out.push({ ...n, depth })
      walk(n.id, depth + 1)
    }
  }
  walk(undefined, 0)
  return out
}

/**
 * Subagents as a tree with a Gantt track: each bar spans the reported duration, or the elapsed time
 * for an agent still running; an agent with no known end shows a start marker only.
 */
export function AgentGraph({ nodes, width, now }: { nodes: SubagentNode[]; width: number; now: number }) {
  const { theme } = useTheme()
  const ordered = treeOrder(nodes)
  const labelWidth = Math.max(24, Math.min(44, Math.floor(width * 0.38)))
  const metaWidth = 18
  const track = Math.max(10, width - labelWidth - metaWidth - 4)
  const { bars, spanS } = layoutGantt(ordered, now, track)
  const barOf = new Map(bars.map((b) => [b.id, b]))

  return (
    <box flexDirection="column">
      <box flexDirection="row">
        <text width={labelWidth} fg={theme.subtle}>
          agent
        </text>
        <text width={track + 2} fg={theme.subtle}>
          {`0s${" ".repeat(Math.max(1, track - 2 - formatDuration(spanS).length))}${formatDuration(spanS)}`}
        </text>
        <text fg={theme.subtle}>status</text>
      </box>
      {ordered.map((n, i) => {
        const lastSibling = !ordered
          .slice(i + 1)
          .some((m) => m.depth === n.depth && m.parentId === n.parentId)
        const prefix = `${"│  ".repeat(n.depth)}${lastSibling ? "└─ " : "├─ "}`
        const bar = barOf.get(n.id)
        const running = isRunning(n.status)
        const color = running
          ? theme.accent
          : n.status === "completed"
            ? theme.success
            : n.status === "incomplete"
              ? theme.warning
              : theme.error
        const elapsed = n.durationS ?? (running && n.startedAt ? now - n.startedAt : undefined)
        let trackText: React.ReactNode = <span fg={theme.subtle}>{" ".repeat(track)}</span>
        if (bar) {
          const before = " ".repeat(bar.offset)
          const body =
            bar.length === 0
              ? "●"
              : running
                ? `${"━".repeat(Math.max(0, bar.length - 1))}▸`
                : "━".repeat(bar.length)
          const after = " ".repeat(Math.max(0, track - bar.offset - body.length))
          trackText = (
            <>
              <span fg={theme.border}>{before.replace(/ /g, "·")}</span>
              <span fg={color}>{body}</span>
              <span>{after}</span>
            </>
          )
        }
        const meta = [
          n.model,
          n.toolCount ? `${n.toolCount} tools` : "",
          n.outputTokens ? `${formatTokens(n.outputTokens)} out` : "",
          n.apiCalls ? `${n.apiCalls} calls` : "",
          n.lastTool && running ? `last ${n.lastTool}` : "",
        ]
          .filter(Boolean)
          .join("  ·  ")
        return (
          <box key={n.id} flexDirection="column">
            <box flexDirection="row">
              <text width={labelWidth}>
                <span fg={theme.border}>{prefix}</span>
                <span fg={running ? theme.fg : theme.muted}>
                  {truncate(n.goal, labelWidth - prefix.length - 1)}
                </span>
              </text>
              <text width={track + 2}>{trackText}</text>
              <text>
                {running ? <Spinner color={theme.accent} /> : null}
                <span fg={color}>{`${running ? " " : ""}${n.status}`}</span>
                <span fg={theme.subtle}>{elapsed !== undefined ? `  ${formatDuration(elapsed)}` : ""}</span>
              </text>
            </box>
            {meta ? (
              <text
                fg={theme.subtle}
              >{`${"│  ".repeat(n.depth)}${lastSibling ? "   " : "│  "}${truncate(meta, width - 8)}`}</text>
            ) : null}
          </box>
        )
      })}
    </box>
  )
}
