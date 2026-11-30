import { useKeyboard } from "@opentui/react"
import { useEffect, useMemo, useState } from "react"
import { glyphs } from "../../../design-system/tokens"
import { clipText, windowStart } from "../../../features/sidebar/layout"
import { formatElapsed } from "../../../features/sidebar/metrics"
import {
  flattenProcessTree,
  formatRss,
  loadProcessTree,
  type ProcessLine,
  type ProcessTree,
} from "../../../features/sidebar/processes"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Row, Section } from "./Section"

/** Processes emit no events, so this is polled; only while the panel is on screen. */
const PROCESS_REFRESH_MS = 3000
/** Every process takes two rows: its command, then pid, age, CPU and memory. */
const ROWS_PER_PROCESS = 2
const WHEEL_STEP_PROCESSES = 1

function useProcessTree(rootPid: number | undefined) {
  const [tree, setTree] = useState<ProcessTree | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (rootPid === undefined) return
    let alive = true
    let running = false
    const refresh = () => {
      if (running) return
      running = true
      loadProcessTree(rootPid)
        .then((next) => {
          if (!alive) return
          // Skip the render when nothing changed from "no children": the common idle case.
          setTree((prev) => (prev && prev.count === 0 && next.count === 0 ? prev : next))
          setError(null)
        })
        .catch((e: unknown) => {
          if (alive) setError(sanitizeTerminalText(e instanceof Error ? e.message : String(e)))
        })
        .finally(() => {
          running = false
        })
    }
    refresh()
    const timer = setInterval(refresh, PROCESS_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [rootPid])
  return { tree, error }
}

/**
 * Tree guides for a line. Each level is three cells wide, so a child's branch starts under its
 * parent's command: `│  ` where an ancestor continues, blanks where it does not.
 */
function guideText(line: ProcessLine): { branch: string; continuation: string } {
  const ancestors = line.guides.map((more) => (more ? `${glyphs.pipe}  ` : "   ")).join("")
  return {
    branch: `${ancestors}${line.last ? glyphs.branchLast : glyphs.branch} `,
    continuation: `${ancestors}${line.last ? "   " : `${glyphs.pipe}  `}`,
  }
}

export function ProcessesSection({
  rootPid,
  rows,
  width,
  active,
  onSelect,
}: {
  /** The gateway's pid; undefined when the runtime is not a local child process. */
  rootPid: number | undefined
  rows: number
  width: number
  active: boolean
  onSelect: () => void
}) {
  const { theme } = useTheme()
  const { tree, error } = useProcessTree(rootPid)
  const [cursor, setCursor] = useState(0)
  const lines = useMemo(() => (tree ? flattenProcessTree(tree.roots) : []), [tree])
  const capacity = Math.max(1, Math.floor((rows - 1) / ROWS_PER_PROCESS))
  const current = Math.min(cursor, Math.max(0, lines.length - 1))
  const start = windowStart(lines.length, current, capacity)

  const move = (delta: number) => setCursor(Math.min(lines.length - 1, Math.max(0, current + delta)))

  useKeyboard((key) => {
    if (!active || key.ctrl || key.meta) return
    if (key.name === "down" || key.sequence === "j") move(1)
    else if (key.name === "up" || key.sequence === "k") move(-1)
  })

  const textWidth = Math.max(1, width - BODY_INDENT)
  const meta =
    rootPid === undefined ? undefined : tree ? `${tree.count}${tree.truncated ? "+" : ""}` : undefined
  const message = (text: string, color: string) => (
    <text fg={color} wrapMode="none">
      {clipText(text, textWidth + BODY_INDENT)}
    </text>
  )

  return (
    <Section title="Processes" meta={meta} rows={rows} active={active} onSelect={onSelect}>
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
                : lines.slice(start, start + capacity).map((line, i) => {
                    const { node } = line
                    const guide = guideText(line)
                    const detail = `pid ${node.pid} · ${formatElapsed(node.elapsedS)} · ${node.cpu.toFixed(1)}% · ${formatRss(node.rssKb)}`
                    const selected = active && start + i === current
                    return (
                      <Row
                        key={node.pid}
                        selected={selected}
                        onClick={() => {
                          onSelect()
                          setCursor(start + i)
                        }}
                      >
                        <box flexDirection="column" flexGrow={1}>
                          <text fg={theme.fg} wrapMode="none">
                            {clipText(`${guide.branch}${node.command}`, textWidth)}
                          </text>
                          <text fg={theme.subtle} wrapMode="none">
                            {clipText(`${guide.continuation}${detail}`, textWidth)}
                          </text>
                        </box>
                      </Row>
                    )
                  })}
      </box>
    </Section>
  )
}
