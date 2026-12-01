import { useKeyboard } from "@opentui/react"
import { useMemo, useState } from "react"
import { clipText, windowStart } from "../../../features/sidebar/layout"
import { formatElapsed } from "../../../features/sidebar/metrics"
import {
  flattenProcessTree,
  formatRss,
  type ProcessLine,
  type ProcessTree,
} from "../../../features/sidebar/processes"
import { compactCommand } from "../../../features/sidebar/visual"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Row, Section } from "./Section"

const WHEEL_STEP_PROCESSES = 1
/** Right-aligned figure columns: CPU (`100%`) and resident memory (`1.2G`). */
const CPU_COLUMNS = 5
const RSS_COLUMNS = 6
/** A process using more than this share of one CPU is drawn as busy. */
const BUSY_CPU_PERCENT = 50

/** Compact tree guides: `│ ` where an ancestor continues, then `├ ` or `└ ` for the node itself. */
function guideText(line: ProcessLine): string {
  return `${line.guides.map((more) => (more ? "│ " : "  ")).join("")}${line.last ? "└ " : "├ "}`
}

export function ProcessesSection({
  rootPid,
  tree,
  error,
  rows,
  width,
  active,
  onSelect,
  collapsed,
  onToggle,
}: {
  /** The gateway's pid; undefined when the runtime does not expose one. */
  rootPid: number | undefined
  tree: ProcessTree | null
  error: string | null
  rows: number
  width: number
  active: boolean
  onSelect: () => void
  collapsed: boolean
  onToggle: () => void
}) {
  const { theme } = useTheme()
  const [cursor, setCursor] = useState(0)
  const lines = useMemo(() => (tree ? flattenProcessTree(tree.roots) : []), [tree])
  const current = Math.min(cursor, Math.max(0, lines.length - 1))
  // The selected process takes a second row for its pid and age.
  const detailRows = active && lines.length ? 1 : 0
  const capacity = Math.max(1, rows - 1 - detailRows)
  const start = windowStart(lines.length, current, capacity)

  const move = (delta: number) => setCursor(Math.min(lines.length - 1, Math.max(0, current + delta)))

  useKeyboard((key) => {
    if (!active || collapsed || key.ctrl || key.meta) return
    if (key.name === "down" || key.sequence === "j") move(1)
    else if (key.name === "up" || key.sequence === "k") move(-1)
  })

  const totalCpu = lines.reduce((sum, l) => sum + l.node.cpu, 0)
  const meta =
    rootPid === undefined || !tree
      ? undefined
      : `${tree.count}${tree.truncated ? "+" : ""} · ${totalCpu.toFixed(totalCpu < 10 ? 1 : 0)}% cpu`
  const message = (text: string, color: string) => (
    <text fg={color} wrapMode="none">
      {clipText(` ${text}`, width)}
    </text>
  )
  const commandWidth = Math.max(1, width - BODY_INDENT - CPU_COLUMNS - RSS_COLUMNS)

  return (
    <Section
      title="Processes"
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
          move(e.scroll.direction === "up" ? -WHEEL_STEP_PROCESSES : WHEEL_STEP_PROCESSES)
        }}
      >
        {rootPid === undefined
          ? message("The runtime exposes no process", theme.subtle)
          : error
            ? message(`Could not list processes: ${error}`, theme.error)
            : !tree
              ? message("Reading processes…", theme.subtle)
              : lines.length === 0
                ? message("No child processes", theme.subtle)
                : lines.slice(start, start + capacity).flatMap((line, i) => {
                    const { node } = line
                    const index = start + i
                    const selected = active && index === current
                    const guide = guideText(line)
                    const busy = node.cpu >= BUSY_CPU_PERCENT
                    const command = clipText(
                      compactCommand(node.command),
                      Math.max(1, commandWidth - guide.length),
                    )
                    const row = (
                      <Row
                        key={node.pid}
                        selected={selected}
                        onClick={() => {
                          onSelect()
                          setCursor(index)
                        }}
                      >
                        <text flexGrow={1} wrapMode="none">
                          <span fg={theme.borderStrong}>{guide}</span>
                          <span fg={selected ? theme.fg : theme.muted}>{command}</span>
                        </text>
                        <text width={CPU_COLUMNS} fg={busy ? theme.warning : theme.subtle} wrapMode="none">
                          {`${node.cpu.toFixed(0)}%`.padStart(CPU_COLUMNS)}
                        </text>
                        <text width={RSS_COLUMNS} fg={theme.subtle} wrapMode="none">
                          {formatRss(node.rssKb).padStart(RSS_COLUMNS)}
                        </text>
                      </Row>
                    )
                    if (!selected) return [row]
                    // Detail sits under the command, past this node's own guide.
                    const pad = " ".repeat(BODY_INDENT + guide.length)
                    return [
                      row,
                      <text key={`${node.pid}-detail`} fg={theme.subtle} wrapMode="none">
                        {clipText(`${pad}pid ${node.pid} · up ${formatElapsed(node.elapsedS)}`, width)}
                      </text>,
                    ]
                  })}
      </box>
    </Section>
  )
}
