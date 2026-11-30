import { useEffect, useState } from "react"
import { formatTokens } from "../../../design-system/components/primitives"
import { glyphs, type Theme } from "../../../design-system/tokens"
import { clipText } from "../../../features/sidebar/layout"
import {
  ABSENT_VALUE,
  contextTone,
  formatCostUsd,
  formatElapsed,
  sessionElapsedSeconds,
  type SessionMetrics,
} from "../../../features/sidebar/metrics"
import { useTheme } from "../../theme-context"
import { BODY_INDENT, Row, Section } from "./Section"

/** The session clock is the only thing here that moves without an event, so it ticks once a second. */
const ELAPSED_TICK_MS = 1000
const LABEL_WIDTH = 9

interface Piece {
  text: string
  color: string
}

interface MetricLine {
  label: string
  pieces: Piece[]
}

function useNow(): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS)
    return () => clearInterval(id)
  }, [])
  return now
}

/** Builds the metric rows. A value nobody reported is the absent mark, never a zero. */
function metricLines(m: SessionMetrics, elapsedS: number | undefined, theme: Theme): MetricLine[] {
  const absent: Piece[] = [{ text: ABSENT_VALUE, color: theme.subtle }]
  const tone = { muted: theme.muted, warning: theme.warning, error: theme.error }

  const context: Piece[] = []
  if (m.contextPercent !== undefined)
    context.push({ text: `${m.contextPercent}%`, color: tone[contextTone(m.contextPercent)] })
  if (m.contextUsed !== undefined && m.contextMax !== undefined)
    context.push({
      text: `${context.length ? " · " : ""}${formatTokens(m.contextUsed)}/${formatTokens(m.contextMax)}`,
      color: theme.subtle,
    })

  const side = (label: string, value: number | undefined): Piece[] => [
    { text: `${label} `, color: theme.subtle },
    value === undefined
      ? { text: ABSENT_VALUE, color: theme.subtle }
      : { text: formatTokens(value), color: theme.fg },
  ]
  const tokens: Piece[] =
    m.inputTokens === undefined && m.outputTokens === undefined
      ? absent
      : [...side("in", m.inputTokens), { text: " · ", color: theme.subtle }, ...side("out", m.outputTokens)]

  const tools: Piece[] = [
    { text: `${m.tools.running} running`, color: m.tools.running > 0 ? theme.accent : theme.muted },
    { text: " · ", color: theme.subtle },
    { text: `${m.tools.done} done`, color: theme.fg },
    ...(m.tools.unfinished > 0
      ? [
          { text: " · ", color: theme.subtle },
          { text: `${m.tools.unfinished} unfinished`, color: theme.warning },
        ]
      : []),
  ]

  const qa = m.qa
  const qaPieces: Piece[] = !qa
    ? absent
    : qa.active
      ? [{ text: `running · ${qa.passed}/${qa.ran}`, color: theme.accent }]
      : qa.failed > 0
        ? [{ text: `${glyphs.failed} ${qa.failed} failed · ${qa.passed}/${qa.ran}`, color: theme.error }]
        : qa.ran === 0
          ? [{ text: "no gates ran", color: theme.muted }]
          : [{ text: `${glyphs.done} ${qa.passed}/${qa.ran} passed`, color: theme.success }]

  return [
    { label: "context", pieces: context.length ? context : absent },
    { label: "tokens", pieces: tokens },
    {
      label: "cost",
      pieces: m.costUsd === undefined ? absent : [{ text: formatCostUsd(m.costUsd), color: theme.fg }],
    },
    { label: "turns", pieces: [{ text: String(m.turns), color: theme.fg }] },
    { label: "tools", pieces: tools },
    {
      label: "agents",
      pieces:
        m.subagentsRunning === undefined
          ? absent
          : [
              {
                text: `${m.subagentsRunning} running`,
                color: m.subagentsRunning > 0 ? theme.accent : theme.muted,
              },
            ],
    },
    {
      label: "plan",
      pieces: m.plan ? [{ text: `${m.plan.done}/${m.plan.total} done`, color: theme.fg }] : absent,
    },
    {
      label: "session",
      pieces: elapsedS === undefined ? absent : [{ text: formatElapsed(elapsedS), color: theme.fg }],
    },
    { label: "qa", pieces: qaPieces },
  ]
}

/** Cuts a row's pieces to `max` characters so a long value never wraps into the next row. */
function clip(pieces: Piece[], max: number): Piece[] {
  const out: Piece[] = []
  let left = max
  for (const piece of pieces) {
    if (left <= 0) break
    out.push(piece.text.length <= left ? piece : { ...piece, text: clipText(piece.text, left) })
    left -= piece.text.length
  }
  return out
}

export function MetricsSection({
  metrics,
  sessionStartedAt,
  rows,
  width,
  active,
  onSelect,
}: {
  metrics: SessionMetrics
  sessionStartedAt: number | undefined
  rows: number
  width: number
  active: boolean
  onSelect: () => void
}) {
  const { theme } = useTheme()
  const now = useNow()
  const lines = metricLines(metrics, sessionElapsedSeconds(sessionStartedAt, now), theme)
  const capacity = Math.max(0, rows - 1)
  const hidden = Math.max(0, lines.length - capacity)
  const valueWidth = Math.max(1, width - BODY_INDENT - LABEL_WIDTH)
  return (
    <Section
      title="Metrics"
      meta={hidden > 0 ? `+${hidden}` : undefined}
      rows={rows}
      active={active}
      onSelect={onSelect}
    >
      {lines.slice(0, capacity).map((line) => (
        <Row key={line.label} selected={false}>
          <text width={LABEL_WIDTH} fg={theme.subtle} wrapMode="none">
            {line.label}
          </text>
          <text flexGrow={1} wrapMode="none">
            {clip(line.pieces, valueWidth).map((piece, i) => (
              <span key={i} fg={piece.color}>
                {piece.text}
              </span>
            ))}
          </text>
        </Row>
      ))}
    </Section>
  )
}
