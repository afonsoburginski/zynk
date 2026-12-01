import { useEffect, useState, type ReactNode } from "react"
import { formatTokens } from "../../../design-system/components/primitives"
import { glyphs, type Theme } from "../../../design-system/tokens"
import { clipText } from "../../../features/sidebar/layout"
import {
  ABSENT_VALUE,
  contextTone,
  sessionElapsedSeconds,
  type SessionMetrics,
} from "../../../features/sidebar/metrics"
import { formatClock, formatCostUsd, meterCells, splitColumns } from "../../../features/sidebar/visual"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Meter, Section } from "./Section"

/** The session clock is the only thing here that moves without an event, so it ticks once a second. */
const ELAPSED_TICK_MS = 1000
/** Width of the label column (`context`, `plan`, `qa`). */
const LABEL_WIDTH = 8
/** Room kept right of a gauge for its figure (` 100%`, ` 12/12`). */
const GAUGE_FIGURE_WIDTH = 6
const TILE_COUNT = 4

function useNow(): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS)
    return () => clearInterval(id)
  }, [])
  return now
}

/** One rendered row; lower `priority` rows are dropped first when the section is short of rows. */
interface Line {
  key: string
  priority: number
  node: ReactNode
}

function Label({ text }: { text: string }) {
  const { theme } = useTheme()
  return (
    <text width={LABEL_WIDTH} fg={theme.subtle} wrapMode="none">
      {text}
    </text>
  )
}

function Absent() {
  const { theme } = useTheme()
  return (
    <text fg={theme.subtle} wrapMode="none">
      {ABSENT_VALUE}
    </text>
  )
}

function toneColor(theme: Theme, percent: number): string {
  return { muted: theme.accent, warning: theme.warning, error: theme.error }[contextTone(percent)]
}

interface Tile {
  value: string
  label: string
  color: string
  labelColor?: string
}

function tiles(m: SessionMetrics, elapsedS: number | undefined, theme: Theme): Tile[] {
  const { running, done, unfinished } = m.tools
  const tools: Tile =
    running > 0
      ? {
          value: String(done + running),
          label: `${running} running`,
          color: theme.accent,
          labelColor: theme.accent,
        }
      : unfinished > 0
        ? {
            value: String(done + unfinished),
            label: `${unfinished} open`,
            color: theme.fg,
            labelColor: theme.warning,
          }
        : { value: String(done), label: "tools", color: theme.fg }
  return [
    { value: String(m.turns), label: "turns", color: theme.fg },
    tools,
    {
      value: m.subagentsRunning === undefined ? ABSENT_VALUE : String(m.subagentsRunning),
      label: "agents",
      color:
        m.subagentsRunning === undefined ? theme.subtle : m.subagentsRunning > 0 ? theme.accent : theme.fg,
    },
    {
      value: elapsedS === undefined ? ABSENT_VALUE : formatClock(elapsedS),
      label: "session",
      color: elapsedS === undefined ? theme.subtle : theme.fg,
    },
  ]
}

/** Rows the metrics section needs to show everything it has, header included. */
export function metricsRowCount(m: SessionMetrics): number {
  const header = 1
  // context, tokens, gap, tile values, tile labels, gap, plan, qa
  const fixed = 8
  const contextDetail =
    m.contextPercent !== undefined && m.contextUsed !== undefined && m.contextMax !== undefined
  return header + fixed + (contextDetail ? 1 : 0) + (m.plan && m.planCurrent ? 1 : 0)
}

export function MetricsSection({
  metrics: m,
  sessionStartedAt,
  rows,
  width,
  active,
  onSelect,
  collapsed,
  onToggle,
}: {
  metrics: SessionMetrics
  sessionStartedAt: number | undefined
  rows: number
  width: number
  active: boolean
  onSelect: () => void
  collapsed: boolean
  onToggle: () => void
}) {
  const { theme } = useTheme()
  const now = useNow()
  const elapsedS = sessionElapsedSeconds(sessionStartedAt, now)
  const inner = Math.max(1, width - BODY_INDENT)
  const gaugeWidth = Math.max(4, inner - LABEL_WIDTH - GAUGE_FIGURE_WIDTH)

  const lines: Line[] = []

  // Context: a gauge in the tone of how full the window is, then the raw figures beneath.
  if (m.contextPercent === undefined) {
    lines.push({ key: "context", priority: 9, node: [<Label key="l" text="context" />, <Absent key="a" />] })
  } else {
    const cells = meterCells(m.contextPercent / 100, gaugeWidth)
    const color = toneColor(theme, m.contextPercent)
    lines.push({
      key: "context",
      priority: 9,
      node: [
        <Label key="l" text="context" />,
        <Meter key="m" filled={cells.filled} empty={cells.empty} color={color} />,
        <text key="v" fg={color} wrapMode="none">
          {` ${m.contextPercent}%`}
        </text>,
      ],
    })
    if (m.contextUsed !== undefined && m.contextMax !== undefined)
      lines.push({
        key: "context-detail",
        priority: 2,
        node: (
          <text fg={theme.subtle} wrapMode="none">
            {" ".repeat(LABEL_WIDTH)}
            {clipText(
              `${formatTokens(m.contextUsed)} of ${formatTokens(m.contextMax)} tokens`,
              inner - LABEL_WIDTH,
            )}
          </text>
        ),
      })
  }

  // Tokens in and out on the left, cost on the right when the provider reports one.
  const cost = m.costUsd === undefined ? undefined : formatCostUsd(m.costUsd)
  const tokensKnown = m.inputTokens !== undefined || m.outputTokens !== undefined
  const figure = (n: number | undefined) => (n === undefined ? ABSENT_VALUE : formatTokens(n))
  lines.push({
    key: "tokens",
    priority: 8,
    node: [
      <Label key="l" text="tokens" />,
      tokensKnown ? (
        <text key="v" flexGrow={1} wrapMode="none">
          <span fg={theme.subtle}>↑ </span>
          <span fg={theme.fg}>{figure(m.inputTokens)}</span>
          <span fg={theme.subtle}>{"  ↓ "}</span>
          <span fg={theme.fg}>{figure(m.outputTokens)}</span>
        </text>
      ) : (
        <text key="v" flexGrow={1} fg={theme.subtle} wrapMode="none">
          {ABSENT_VALUE}
        </text>
      ),
      <text key="c" fg={cost ? theme.success : theme.subtle} wrapMode="none">
        {cost ?? `cost ${ABSENT_VALUE}`}
      </text>,
    ],
  })

  // Tiles: big figure over a small label, four across.
  const widths = splitColumns(inner, TILE_COUNT)
  const tileList = tiles(m, elapsedS, theme)
  lines.push({
    key: "tiles-gap",
    priority: 1,
    node: <text wrapMode="none"> </text>,
  })
  lines.push({
    key: "tiles",
    priority: 7,
    node: tileList.map((tile, i) => (
      <text key={tile.label} width={widths[i]} fg={tile.color} wrapMode="none">
        <strong>{clipText(tile.value, widths[i]! - 1)}</strong>
      </text>
    )),
  })
  lines.push({
    key: "tile-labels",
    priority: 6,
    node: tileList.map((tile, i) => (
      <text key={tile.label} width={widths[i]} fg={tile.labelColor ?? theme.subtle} wrapMode="none">
        {clipText(tile.label, widths[i]! - 1)}
      </text>
    )),
  })
  lines.push({ key: "plan-gap", priority: 1, node: <text wrapMode="none"> </text> })

  // Plan: progress gauge, then the item in progress.
  if (!m.plan) {
    lines.push({ key: "plan", priority: 5, node: [<Label key="l" text="plan" />, <Absent key="a" />] })
  } else {
    const done = m.plan.done === m.plan.total
    const cells = meterCells(m.plan.total ? m.plan.done / m.plan.total : 0, gaugeWidth)
    lines.push({
      key: "plan",
      priority: 5,
      node: [
        <Label key="l" text="plan" />,
        <Meter
          key="m"
          filled={cells.filled}
          empty={cells.empty}
          color={done ? theme.success : theme.accent}
        />,
        <text key="v" fg={done ? theme.success : theme.fg} wrapMode="none">
          {` ${m.plan.done}/${m.plan.total}`}
        </text>,
      ],
    })
    if (m.planCurrent)
      lines.push({
        key: "plan-current",
        priority: 3,
        node: (
          <text fg={theme.muted} wrapMode="none">
            <span fg={theme.subtle}>{" ".repeat(LABEL_WIDTH)}</span>
            <span fg={theme.accent}>{`${glyphs.running} `}</span>
            {clipText(sanitizeTerminalText(m.planCurrent), inner - LABEL_WIDTH - 2)}
          </text>
        ),
      })
  }

  // QA: the last gate run, if any.
  const qa = m.qa
  lines.push({
    key: "qa",
    priority: 4,
    node: [
      <Label key="l" text="qa" />,
      !qa ? (
        <Absent key="a" />
      ) : (
        <text
          key="v"
          wrapMode="none"
          fg={
            qa.active
              ? theme.accent
              : qa.failed > 0
                ? theme.error
                : qa.ran === 0
                  ? theme.muted
                  : theme.success
          }
        >
          {qa.active
            ? `${glyphs.running} running ${qa.passed}/${qa.ran}`
            : qa.failed > 0
              ? `${glyphs.failed} ${qa.failed} failed · ${qa.passed}/${qa.ran}`
              : qa.ran === 0
                ? "no gates ran"
                : `${glyphs.done} ${qa.passed}/${qa.ran} passed`}
        </text>
      ),
    ],
  })

  // Keep display order; when rows run short, drop the least important rows first.
  const capacity = Math.max(0, rows - 1)
  const kept = new Set(
    [...lines]
      .sort((a, b) => b.priority - a.priority)
      .slice(0, capacity)
      .map((l) => l.key),
  )
  const shown = lines.filter((l) => kept.has(l.key))
  while (shown.length && shown[shown.length - 1]!.key.endsWith("-gap")) shown.pop()

  return (
    <Section
      title="Metrics"
      rows={rows}
      width={width}
      active={active}
      onSelect={onSelect}
      collapsed={collapsed}
      onToggle={onToggle}
    >
      {shown.map((line) => (
        <box key={line.key} flexDirection="row" height={1} flexShrink={0} paddingLeft={BODY_INDENT}>
          {line.node}
        </box>
      ))}
    </Section>
  )
}
