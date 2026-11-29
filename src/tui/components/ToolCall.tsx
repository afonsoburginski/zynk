import { Shimmer, Spinner, formatDuration, truncate } from "../../design-system/components/primitives"
import { glyphs } from "../../design-system/tokens"
import type { ToolItem } from "../../features/conversation/store"
import { describeTool, summarizeTools } from "../../features/conversation/tool-labels"
import { useTheme } from "../theme-context"

const MAX_RESULT_LINES = 14
const COLLAPSE_AFTER = 4
const VISIBLE_WHEN_COLLAPSED = 3

function DiffBlock({ diff }: { diff: string }) {
  const { theme } = useTheme()
  const lines = diff.split("\n").slice(0, 60)
  return (
    <box flexDirection="column">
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

function ToolDetail({ tool }: { tool: ToolItem }) {
  const { theme } = useTheme()
  const result = tool.resultText?.split("\n") ?? []
  return (
    <box flexDirection="column" paddingLeft={4} border={["left"]} borderColor={theme.border} marginLeft={4}>
      {tool.summary ? <text fg={theme.muted}>{tool.summary}</text> : null}
      {tool.inlineDiff ? <DiffBlock diff={tool.inlineDiff} /> : null}
      {!tool.inlineDiff && result.length > 0 ? (
        <box flexDirection="column">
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
      {!tool.inlineDiff && result.length === 0 && !tool.summary ? (
        <text fg={theme.subtle}>
          {tool.state === "running"
            ? "Running…"
            : tool.state === "unfinished"
              ? "The turn ended before this tool reported completion."
              : "No output reported by the runtime."}
        </text>
      ) : null}
    </box>
  )
}

function ToolRow({
  tool,
  last,
  verbWidth,
  width,
  selected,
  expanded,
}: {
  tool: ToolItem
  last: boolean
  verbWidth: number
  width: number
  selected: boolean
  expanded: boolean
}) {
  const { theme } = useTheme()
  const label = describeTool(tool.name)
  const verb = tool.state === "running" ? label.running : label.verb
  const target = tool.label && tool.label !== tool.name ? tool.label : (tool.preview ?? "")
  const duration = tool.durationS !== undefined ? formatDuration(tool.durationS) : ""
  const room = Math.max(8, width - verbWidth - duration.length - 16)
  const marker =
    tool.state === "running" ? (
      <Spinner color={theme.accent} />
    ) : tool.state === "unfinished" ? (
      <span fg={theme.warning}>{glyphs.cancelled}</span>
    ) : (
      <span fg={theme.success}>{glyphs.done}</span>
    )
  return (
    <box flexDirection="column">
      <box flexDirection="row" paddingLeft={2} backgroundColor={selected ? theme.selection : undefined}>
        <text fg={theme.border}>{last ? "└ " : "├ "}</text>
        <text>{marker} </text>
        <text width={verbWidth + 1} fg={tool.state === "running" ? theme.fg : theme.muted}>
          {tool.state === "running" ? <Shimmer text={verb} base={theme.muted} peak={theme.fg} /> : verb}
        </text>
        <text flexGrow={1} fg={theme.fg}>
          {truncate(target, room)}
          {tool.inlineDiff ? <span fg={theme.accentAlt}>{"  diff"}</span> : null}
        </text>
        <text fg={theme.subtle}>{duration}</text>
      </box>
      {expanded ? (
        <ToolDetail tool={tool} />
      ) : tool.summary && tool.state === "done" ? (
        <box flexDirection="row" paddingLeft={4}>
          <text fg={theme.border}>{last ? "   " : "│  "}</text>
          <text fg={theme.subtle}>{`└ ${truncate(tool.summary, Math.max(10, width - 16))}`}</text>
        </box>
      ) : null}
    </box>
  )
}

/**
 * Consecutive tool calls render as one block: a summary header and tree rows. Long finished blocks
 * collapse to their last rows; Ctrl+O or selecting a row reveals the rest.
 */
export function ToolGroup({
  tools,
  expanded,
  selectedTool,
  width,
}: {
  tools: ToolItem[]
  expanded: Set<string>
  selectedTool?: string
  width: number
}) {
  const { theme } = useTheme()
  const running = tools.some((t) => t.state === "running")
  const unfinished = tools.some((t) => t.state === "unfinished")
  const anyOpen = tools.some((t) => expanded.has(t.id) || t.id === selectedTool)
  const collapsed = !running && !anyOpen && tools.length > COLLAPSE_AFTER
  const visible = collapsed ? tools.slice(-VISIBLE_WHEN_COLLAPSED) : tools
  const hidden = tools.length - visible.length
  const verbWidth = Math.min(
    18,
    Math.max(
      ...tools.map(
        (t) => (t.state === "running" ? describeTool(t.name).running : describeTool(t.name).verb).length,
      ),
    ),
  )
  const total = tools.reduce((sum, t) => sum + (t.durationS ?? 0), 0)
  const allTimed = tools.every((t) => t.durationS !== undefined)
  return (
    <box flexDirection="column" marginTop={1}>
      <box flexDirection="row" paddingLeft={2}>
        <text flexGrow={1}>
          {running ? (
            <Spinner color={theme.accent} />
          ) : (
            <span fg={unfinished ? theme.warning : theme.success}>{glyphs.done}</span>
          )}
          <span fg={theme.fg}>{` ${tools.length} ${tools.length === 1 ? "action" : "actions"}`}</span>
          <span fg={theme.subtle}>{`  ${summarizeTools(tools.map((t) => t.name))}`}</span>
        </text>
        {!running && allTimed ? <text fg={theme.subtle}>{formatDuration(total)}</text> : null}
      </box>
      {hidden > 0 ? (
        <box paddingLeft={2}>
          <text fg={theme.subtle}>{`├ … ${hidden} earlier  ctrl+o to show`}</text>
        </box>
      ) : null}
      {visible.map((tool, i) => (
        <ToolRow
          key={tool.id}
          tool={tool}
          last={i === visible.length - 1}
          verbWidth={verbWidth}
          width={width}
          selected={tool.id === selectedTool}
          expanded={expanded.has(tool.id)}
        />
      ))}
    </box>
  )
}
