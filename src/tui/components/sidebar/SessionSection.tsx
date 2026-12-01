import type { ReactNode } from "react"
import { formatTokens } from "../../../design-system/components/primitives"
import { glyphs, type Theme } from "../../../design-system/tokens"
import { clipText } from "../../../features/sidebar/layout"
import {
  ABSENT_VALUE,
  contextTone,
  sessionElapsedSeconds,
  type SessionMetrics,
} from "../../../features/sidebar/metrics"
import { formatClock, formatCostUsd, meterCells } from "../../../features/sidebar/visual"
import { sanitizeTerminalText } from "../../../infrastructure/security/sanitize"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Meter, Section } from "./Section"

/** Width of the label column (`context`, `tokens`, `plan`). */
const LABEL_WIDTH = 8
/** Room kept right of a gauge for its figure (` 100%`, ` 12/12`). */
const GAUGE_FIGURE_WIDTH = 6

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

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Rows the session section needs to show everything it has, header included. */
export function sessionRowCount(m: SessionMetrics): number {
  // header, context, tokens, plan, counters
  return 5 + (m.plan && m.planCurrent ? 1 : 0)
}

/**
 * How much of the session is used: the context window, tokens and cost, the plan and the plain
 * counts. Every figure is reported by the runtime or measured by Zynk; an unknown one shows as absent.
 */
export function SessionSection({
  metrics: m,
  sessionStartedAt,
  now,
  rows,
  width,
  active,
  onSelect,
  collapsed,
  onToggle,
}: {
  metrics: SessionMetrics
  sessionStartedAt: number | undefined
  now: number
  rows: number
  width: number
  active: boolean
  onSelect: () => void
  collapsed: boolean
  onToggle: () => void
}) {
  const { theme } = useTheme()
  const elapsedS = sessionElapsedSeconds(sessionStartedAt, now)
  const inner = Math.max(1, width - BODY_INDENT)
  const gaugeWidth = Math.max(4, inner - LABEL_WIDTH - GAUGE_FIGURE_WIDTH)
  const lines: Line[] = []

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
  }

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
      <text key="c" fg={theme.success} wrapMode="none">
        {cost ?? ""}
      </text>,
    ],
  })

  if (!m.plan) {
    lines.push({ key: "plan", priority: 6, node: [<Label key="l" text="plan" />, <Absent key="a" />] })
  } else {
    const done = m.plan.done === m.plan.total
    const cells = meterCells(m.plan.total ? m.plan.done / m.plan.total : 0, gaugeWidth)
    lines.push({
      key: "plan",
      priority: 6,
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
        priority: 5,
        node: (
          <text fg={theme.muted} wrapMode="none">
            <span fg={theme.subtle}>{" ".repeat(LABEL_WIDTH)}</span>
            <span fg={theme.accent}>{`${glyphs.running} `}</span>
            {clipText(sanitizeTerminalText(m.planCurrent), inner - LABEL_WIDTH - 2)}
          </text>
        ),
      })
  }

  const { running, done, unfinished } = m.tools
  const counters = [
    plural(m.turns, "turn", "turns"),
    plural(done + running + unfinished, "tool", "tools"),
    elapsedS === undefined ? undefined : formatClock(elapsedS),
  ]
    .filter(Boolean)
    .join(" · ")
  lines.push({
    key: "counters",
    priority: 7,
    node: (
      <text fg={theme.muted} wrapMode="none">
        {clipText(counters, inner)}
      </text>
    ),
  })

  // Keep display order; when rows run short, drop the least important rows first.
  const capacity = Math.max(0, rows - 1)
  const kept = new Set(
    [...lines]
      .sort((a, b) => b.priority - a.priority)
      .slice(0, capacity)
      .map((l) => l.key),
  )

  return (
    <Section
      title="Session"
      rows={rows}
      width={width}
      active={active}
      onSelect={onSelect}
      collapsed={collapsed}
      onToggle={onToggle}
    >
      {lines
        .filter((l) => kept.has(l.key))
        .map((line) => (
          <box key={line.key} flexDirection="row" height={1} flexShrink={0} paddingLeft={BODY_INDENT}>
            {line.node}
          </box>
        ))}
    </Section>
  )
}
