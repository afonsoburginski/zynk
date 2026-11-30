import { sanitizeTerminalText } from "../../infrastructure/security/sanitize"
import type { ToolItem } from "../conversation/store"
import { summarizeTools } from "../conversation/tool-labels"
import { formatDuration, formatTokens } from "../../design-system/components/primitives"
import type { Row, SubagentNode, TurnStep } from "./timeline"

export type Tone = "fg" | "muted" | "subtle" | "accent" | "success" | "error" | "warning"
export interface Line {
  text: string
  tone: Tone
}

const MAX_LINES = 400

const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 8)

export function wrap(text: string, width: number): string[] {
  const out: string[] = []
  for (const raw of sanitizeTerminalText(text).split("\n")) {
    let line = raw
    while (line.length > width) {
      const cut = line.lastIndexOf(" ", width)
      const at = cut > width * 0.4 ? cut : width
      out.push(line.slice(0, at))
      line = line.slice(at).trimStart()
    }
    out.push(line)
  }
  return out
}

function field(label: string, value: string): Line {
  return { text: `${label.padEnd(9)}${value}`, tone: "muted" }
}

export function toolLines(tool: ToolItem, width: number): Line[] {
  const lines: Line[] = [
    field(
      "status",
      tool.state === "done" ? "completed" : tool.state === "unfinished" ? "never completed" : "running",
    ),
    field("started", clock(tool.startedAt)),
  ]
  if (tool.durationS !== undefined) lines.push(field("took", formatDuration(tool.durationS)))
  const hasArgs = tool.args && Object.keys(tool.args).length > 0
  if (hasArgs) {
    lines.push({ text: "", tone: "subtle" }, { text: "input", tone: "subtle" })
    for (const l of JSON.stringify(tool.args, null, 2).split("\n"))
      for (const w of wrap(l, width)) lines.push({ text: w, tone: "fg" })
  } else if (tool.label ?? tool.preview) {
    lines.push({ text: "", tone: "subtle" }, { text: "input", tone: "subtle" })
    for (const w of wrap(tool.label ?? tool.preview ?? "", width)) lines.push({ text: w, tone: "fg" })
  }
  if (tool.summary)
    lines.push({ text: "", tone: "subtle" }, { text: `result · ${tool.summary}`, tone: "subtle" })
  if (tool.resultText) {
    if (!tool.summary) lines.push({ text: "", tone: "subtle" }, { text: "result", tone: "subtle" })
    for (const l of tool.resultText.split("\n"))
      for (const w of wrap(l, width)) lines.push({ text: w, tone: "muted" })
  } else if (tool.state === "running") {
    lines.push(
      { text: "", tone: "subtle" },
      { text: "Running. Hermes reports output only when the tool finishes.", tone: "subtle" },
    )
  }
  if (tool.inlineDiff) {
    lines.push({ text: "", tone: "subtle" }, { text: "diff", tone: "subtle" })
    for (const l of sanitizeTerminalText(tool.inlineDiff).split("\n"))
      lines.push({ text: l, tone: l.startsWith("+") ? "success" : l.startsWith("-") ? "error" : "muted" })
  }
  return lines.slice(0, MAX_LINES)
}

export function turnLines(turn: TurnStep, width: number): Line[] {
  const lines: Line[] = []
  for (const w of wrap(turn.prompt, width)) lines.push({ text: w, tone: "fg" })
  lines.push({ text: "", tone: "subtle" })
  lines.push(field("state", turn.state === "ended" ? "ended (outcome not reported)" : turn.state))
  if (turn.durationS !== undefined) lines.push(field("took", formatDuration(turn.durationS)))
  if (turn.outputTokens) lines.push(field("tokens", `${formatTokens(turn.outputTokens)} out`))
  lines.push(field("actions", String(turn.tools.length)))
  if (turn.tools.length) lines.push(field("tools", summarizeTools(turn.tools.map((t) => t.name))))
  return lines.slice(0, MAX_LINES)
}

export function agentLines(node: SubagentNode, width: number): Line[] {
  const lines: Line[] = []
  for (const w of wrap(node.goal, width)) lines.push({ text: w, tone: "fg" })
  lines.push({ text: "", tone: "subtle" })
  lines.push(field("status", node.status))
  if (node.model) lines.push(field("model", node.model))
  if (node.toolCount) lines.push(field("tools", String(node.toolCount)))
  if (node.lastTool) lines.push(field("last tool", node.lastTool))
  if (node.startedAt) lines.push(field("started", clock(node.startedAt * 1000)))
  if (node.durationS !== undefined) lines.push(field("took", formatDuration(node.durationS)))
  if (node.outputTokens) lines.push(field("tokens", `${formatTokens(node.outputTokens)} out`))
  if (node.apiCalls) lines.push(field("api calls", String(node.apiCalls)))
  return lines
}

export function todoLines(content: string, status: string, width: number): Line[] {
  return [
    ...wrap(content, width).map((text): Line => ({ text, tone: "fg" })),
    { text: "", tone: "subtle" },
    field("status", status),
  ]
}

export function tailLines(text: string, width: number): Line[] {
  return sanitizeTerminalText(text)
    .split("\n")
    .flatMap((l) => wrap(l, width))
    .map((t): Line => ({ text: t, tone: "muted" }))
    .slice(-MAX_LINES)
}

export function rowTitle(row: Row): string {
  switch (row.kind) {
    case "turn":
      return "Turn"
    case "tool":
      return row.tool.name
    case "agent":
      return "Agent"
    case "todo":
      return "Plan item"
    default:
      return ""
  }
}
