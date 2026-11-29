import { homedir } from "node:os"
import { useEffect, useState } from "react"
import { Spinner, formatTokens, truncate } from "../../design-system/components/primitives"
import { glyphs } from "../../design-system/tokens"
import type { ConversationState } from "../../features/conversation/store"
import { turnActivity } from "../../features/conversation/store"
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
export function ActivityLine({
  state,
  pendingApproval,
}: {
  state: ConversationState
  pendingApproval: boolean
}) {
  const { theme } = useTheme()
  const elapsed = useElapsed(state.phase === "idle" ? undefined : state.turnStartedAt)
  if (state.phase === "idle") return null
  const activity = turnActivity(state)
  const running = state.items
    .slice(state.turnStartIndex)
    .findLast((i) => i.kind === "tool" && i.state === "running")
  const label = pendingApproval
    ? "Waiting for your approval"
    : running && running.kind === "tool"
      ? `Running ${running.label || running.name}`
      : state.thinking
        ? state.thinking.replace(/^\(.*?\)\s*/, "")
        : state.phase === "submitting"
          ? "Sending"
          : "Working"
  return (
    <box flexDirection="row" paddingLeft={2} height={1} flexShrink={0}>
      <text>
        {pendingApproval ? <span fg={theme.warning}>{glyphs.approval}</span> : <Spinner />}
        <span fg={theme.fg}> {truncate(label, 60)}</span>
        <span fg={theme.subtle}>
          {"  "}
          {elapsed}s
          {activity.toolsRun ? ` ${glyphs.bullet} ${activity.toolsDone}/${activity.toolsRun} tools` : ""}
        </span>
        <span fg={theme.subtle}>{"  "}esc to interrupt</span>
      </text>
    </box>
  )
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
          const color = pct >= 85 ? theme.error : pct >= 65 ? theme.warning : theme.muted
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
        ["enter", "queue follow-up"],
        ["ctrl+o", "tool output"],
      ]
    : [
        ["/", "commands"],
        ["@", "files"],
        ["ctrl+w", "workflow"],
        ["ctrl+r", "sessions"],
        ["ctrl+k", "palette"],
        ["f1", "help"],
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
