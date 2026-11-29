import { StateGlyph, formatDuration, truncate } from "../../design-system/components/primitives"
import type { ToolItem } from "../../features/conversation/store"
import { useTheme } from "../theme-context"

const MAX_RESULT_LINES = 14

function DiffBlock({ diff }: { diff: string }) {
  const { theme } = useTheme()
  const lines = diff.split("\n").slice(0, 60)
  return (
    <box flexDirection="column" paddingLeft={2}>
      {lines.map((line, i) => {
        const add = line.startsWith("+") && !line.startsWith("+++")
        const del = line.startsWith("-") && !line.startsWith("---")
        const hunk = line.startsWith("@@")
        return (
          <text
            key={i}
            fg={add ? theme.diffAdd : del ? theme.diffDel : hunk ? theme.info : theme.muted}
            bg={add ? theme.diffAddBg : del ? theme.diffDelBg : undefined}
          >
            {line || " "}
          </text>
        )
      })}
    </box>
  )
}

/** One tool row: collapsed by default (glyph, name, preview, duration); Tab-selected rows expand. */
export function ToolCall({
  tool,
  expanded,
  selected,
  width,
}: {
  tool: ToolItem
  expanded: boolean
  selected: boolean
  width: number
}) {
  const { theme } = useTheme()
  const title = tool.label || tool.name
  const detail = tool.preview ? truncate(tool.preview, Math.max(10, width - title.length - 18)) : ""
  const result = tool.resultText?.split("\n") ?? []
  return (
    <box flexDirection="column" paddingLeft={2} backgroundColor={selected ? theme.selection : undefined}>
      <text>
        <StateGlyph state={tool.state === "running" ? "running" : "done"} />
        <span fg={theme.fg}> {title}</span>
        {detail ? <span fg={theme.muted}> {detail}</span> : null}
        {tool.durationS !== undefined ? (
          <span fg={theme.subtle}> {formatDuration(tool.durationS)}</span>
        ) : null}
        {tool.inlineDiff ? <span fg={theme.accentAlt}> diff</span> : null}
      </text>
      {expanded && tool.summary ? (
        <text paddingLeft={2} fg={theme.muted}>
          {tool.summary}
        </text>
      ) : null}
      {expanded && tool.inlineDiff ? <DiffBlock diff={tool.inlineDiff} /> : null}
      {expanded && !tool.inlineDiff && result.length === 0 && !tool.summary ? (
        <text paddingLeft={2} fg={theme.subtle}>
          {tool.state === "running" ? "Running…" : "No output reported by the runtime."}
        </text>
      ) : null}
      {expanded && !tool.inlineDiff && result.length > 0 ? (
        <box flexDirection="column" paddingLeft={2}>
          {result.slice(0, MAX_RESULT_LINES).map((line, i) => (
            <text key={i} fg={theme.muted}>
              {line || " "}
            </text>
          ))}
          {result.length > MAX_RESULT_LINES ? (
            <text fg={theme.subtle}>… {result.length - MAX_RESULT_LINES} more lines</text>
          ) : null}
        </box>
      ) : null}
    </box>
  )
}
