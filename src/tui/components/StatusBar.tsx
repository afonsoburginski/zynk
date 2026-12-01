import { homedir } from "node:os"
import { useEffect, useState } from "react"
import { Shimmer, Spinner, formatTokens, truncate } from "../../design-system/components/primitives"
import { describeTool } from "../../features/conversation/tool-labels"
import { glyphs } from "../../design-system/tokens"
import type { ConversationState, LiveSubagent } from "../../features/conversation/store"
import { turnActivity } from "../../features/conversation/store"
import { contextTone, type QaSummary } from "../../features/sidebar/metrics"
import type { ZynkConfig } from "../../infrastructure/configuration/config"
import { useTheme } from "../theme-context"

const shortPath = (p?: string) => (p ? p.replace(homedir(), "~") : "")

function useElapsed(since: number | undefined): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!since) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [since])
  return since ? Math.max(0, Math.floor((now - since) / 1000)) : 0
}

/** Shown only while a turn runs: what the agent is doing right now, elapsed time, how to stop it. */
function formatTimer(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  return `${m}m ${String(seconds % 60).padStart(2, "0")}s`
}

/**
 * The running-turn line: spinner, what is happening right now and for how long, and on the right
 * the turn's total time, output tokens and a clickable stop. Waiting on the user swaps the spinner
 * for a diamond and freezes the sheen.
 */
export function ActivityLine({
  state,
  pendingApproval,
  onStop,
}: {
  state: ConversationState
  pendingApproval: boolean
  onStop?: () => void
}) {
  const { theme } = useTheme()
  const elapsed = useElapsed(state.phase === "idle" ? undefined : state.turnStartedAt)
  const turnItems = state.items.slice(state.turnStartIndex)
  const running = turnItems.findLast((i) => i.kind === "tool" && i.state === "running")
  const last = turnItems[turnItems.length - 1]
  const responding = last?.kind === "assistant" && last.streaming
  const phaseStart = running && running.kind === "tool" ? running.startedAt : undefined
  const phaseElapsed = useElapsed(state.phase === "idle" ? undefined : phaseStart)
  if (state.phase === "idle") return null
  const label = pendingApproval
    ? "Waiting for your approval"
    : running && running.kind === "tool"
      ? `${describeTool(running.name).running} ${running.label || running.preview || ""}`.trim()
      : responding
        ? "Responding"
        : state.thinking
          ? cleanStatus(state.thinking)
          : state.phase === "submitting"
            ? "Sending"
            : "Thinking"
  const tokens = state.usage?.outputTokens
  const right = `${formatTimer(elapsed)}${tokens ? `  ↓ ${formatTokens(tokens)}` : ""}`
  return (
    <box flexDirection="row" paddingLeft={2} paddingRight={2} height={1} flexShrink={0}>
      <text flexGrow={1}>
        {pendingApproval ? (
          <span fg={theme.warning}>{glyphs.approval}</span>
        ) : (
          <Spinner color={theme.accent} />
        )}
        <span> </span>
        <Shimmer
          text={`${truncate(label, 64)}…`}
          active={!pendingApproval}
          base={theme.muted}
          peak={theme.fg}
        />
        {phaseStart && phaseElapsed > 0 ? (
          <span fg={theme.subtle}>{` ${formatTimer(phaseElapsed)}`}</span>
        ) : null}
      </text>
      <text fg={theme.subtle}>{right}</text>
      <text fg={theme.muted} onMouseDown={() => onStop?.()}>
        {"  [esc stop]"}
      </text>
    </box>
  )
}

/**
 * Work that outlives the turn: delegated children still running and a QA run in progress. Shown
 * while no turn runs, so an idle composer never hides that something is still working.
 */
export function BackgroundWorkLine({ subagents, qa }: { subagents: LiveSubagent[]; qa?: QaSummary }) {
  const { theme } = useTheme()
  const parts: string[] = []
  const latest = subagents[subagents.length - 1]
  if (latest) {
    const count = subagents.length === 1 ? "1 subagent working" : `${subagents.length} subagents working`
    parts.push([count, latest.goal, latest.lastTool].filter(Boolean).join(" · "))
  }
  if (qa?.active) parts.push(`QA running ${qa.passed + qa.failed}/${qa.ran}`)
  if (parts.length === 0) return null
  return (
    <box flexDirection="row" paddingLeft={2} paddingRight={2} height={1} flexShrink={0}>
      <text flexGrow={1} wrapMode="none">
        <Spinner color={theme.accent} />
        <span> </span>
        <Shimmer text={`${truncate(parts.join("  ·  "), 96)}…`} active base={theme.muted} peak={theme.fg} />
      </text>
    </box>
  )
}

/** Hermes thinking statuses carry a kaomoji and an ellipsis ("(◔_◔) reflecting..."); keep the word. */
function cleanStatus(raw: string): string {
  const word = raw
    .replace(/^\(.*?\)\s*/, "")
    .replace(/[.…]+$/, "")
    .trim()
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "Thinking"
}

export function StatusBar({
  state,
  config,
  connection,
  width,
  busy,
}: {
  state: ConversationState
  config: ZynkConfig
  connection: "connecting" | "ready" | "offline"
  width: number
  busy: boolean
}) {
  const { theme } = useTheme()
  const parts: { text: string; color: string }[] = []
  const usage = state.usage
  for (const item of config.statusBar.items) {
    switch (item) {
      case "model":
        if (state.info.model) parts.push({ text: state.info.model, color: theme.fg })
        break
      case "context": {
        const pct = usage?.contextPercent
        if (pct !== undefined) {
          const color = { muted: theme.muted, warning: theme.warning, error: theme.error }[contextTone(pct)]
          parts.push({ text: `context ${pct}%`, color })
        }
        break
      }
      case "tokens":
        if (usage?.totalTokens)
          parts.push({ text: `${formatTokens(usage.totalTokens)} tokens`, color: theme.muted })
        break
      case "cwd":
        if (state.info.cwd) parts.push({ text: truncate(shortPath(state.info.cwd), 40), color: theme.muted })
        break
      case "branch":
        if (state.info.branch) parts.push({ text: `⎇ ${state.info.branch}`, color: theme.accentAlt })
        break
      case "session":
        if (state.title) parts.push({ text: truncate(state.title, 30), color: theme.muted })
        break
      case "mode":
        if (state.info.yolo) parts.push({ text: "yolo", color: theme.warning })
        else if (state.info.approvalMode)
          parts.push({ text: `approvals ${state.info.approvalMode}`, color: theme.muted })
        break
    }
  }
  const dot =
    connection === "ready" ? theme.success : connection === "connecting" ? theme.warning : theme.error
  const hints: [string, string][] = busy
    ? [
        ["esc", "interrupt"],
        ["ctrl+w", "workflow"],
        ["enter", "send to task"],
        ["ctrl+o", "tool output"],
      ]
    : [
        ["/", "commands"],
        ["@", "files"],
        ["ctrl+w", "workflow"],
        ["ctrl+g", "git"],
        ["ctrl+r", "sessions"],
        ["ctrl+k", "palette"],
        ["f1", "help"],
        ["ctrl+b", "sidebar"],
      ]
  let used = 0
  const fitting = hints.filter(([k, l]) => (used += k.length + l.length + 6) <= width - 6)
  return (
    <box flexDirection="column" paddingLeft={3} paddingRight={2} flexShrink={0}>
      <text>
        <span fg={dot}>●</span>
        {parts.map((p, i) => (
          <span key={i} fg={p.color}>
            {i === 0 ? " " : `  ${glyphs.bullet}  `}
            {p.text}
          </span>
        ))}
        {connection === "connecting" ? <span fg={theme.subtle}> connecting to Hermes…</span> : null}
        {connection === "offline" ? <span fg={theme.error}> Hermes offline</span> : null}
      </text>
      <text>
        {fitting.map(([k, l], i) => (
          <span key={k}>
            {i > 0 ? <span fg={theme.subtle}>{"  ·  "}</span> : null}
            <span fg={theme.muted}>{k}</span>
            <span fg={theme.subtle}>{` ${l}`}</span>
          </span>
        ))}
      </text>
    </box>
  )
}
