import { homedir } from "node:os"
import { useMemo } from "react"
import { TAGLINE, Wordmark, pickTip } from "../../design-system/brand"
import { truncate } from "../../design-system/components/primitives"
import type { SessionInfo } from "../../runtime/contracts/events"
import type { SessionSummary } from "../../runtime/contracts/runtime"
import { useTheme } from "../theme-context"

export interface WelcomeProps {
  version: string
  connection: "connecting" | "ready" | "offline"
  info: SessionInfo
  cwd: string
  commandCount: number
  skillCount: number
  recent: SessionSummary[] | null
  width: number
  height: number
  tipSeed?: number
}

const shortPath = (p: string) => p.replace(homedir(), "~")

function relative(epochSeconds?: number): string {
  if (!epochSeconds) return ""
  const diff = Date.now() / 1000 - epochSeconds
  if (diff < 3600) return `${Math.max(1, Math.floor(diff / 60))}m`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`
  return `${Math.floor(diff / 86400)}d`
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="row">
      <text width={9} fg={theme.subtle}>
        {label}
      </text>
      <text flexGrow={1}>{children}</text>
    </box>
  )
}

/**
 * Opening card, rendered as the first transcript entry so it scrolls away with the conversation.
 * Every value is live runtime data; while connecting, rows say so instead of showing placeholders.
 */
export function Welcome(props: WelcomeProps) {
  const { theme } = useTheme()
  const tip = useMemo(() => pickTip(props.tipSeed), [props.tipSeed])
  const wide = props.width >= 96 && props.height >= 26
  const cardWidth = props.width - 2
  const leftWidth = wide ? Math.min(64, Math.floor(cardWidth * 0.55)) : cardWidth - 6
  const pending = props.connection === "connecting"
  // Short terminals keep the transcript usable: drop padding, the tip and the recent column.
  const compact = props.height < 26
  const model = props.info.model
    ? `${props.info.model}${props.info.provider ? ` · ${props.info.provider}` : ""}`
    : pending
      ? "connecting to Hermes…"
      : "unknown"

  return (
    <box
      flexDirection="column"
      width={cardWidth}
      marginLeft={1}
      marginTop={1}
      border
      borderStyle="rounded"
      borderColor={theme.border}
      paddingLeft={2}
      paddingRight={2}
      paddingTop={compact ? 0 : 1}
      paddingBottom={compact ? 0 : 1}
    >
      <box flexDirection="row" gap={3}>
        <box flexDirection="column" width={leftWidth}>
          <box flexDirection="row" gap={3}>
            <Wordmark active={pending} />
            <box flexDirection="column">
              <text fg={theme.fg}>{TAGLINE}</text>
              <text fg={theme.subtle}>
                v{props.version} · Hermes runtime
                {props.connection === "offline" ? <span fg={theme.error}> · offline</span> : null}
              </text>
            </box>
          </box>
          <box flexDirection="column" marginTop={compact ? 0 : 1}>
            <Row label="model">
              <span fg={pending ? theme.subtle : theme.fg}>{truncate(model, leftWidth - 10)}</span>
            </Row>
            <Row label="project">
              <span fg={theme.fg}>{truncate(shortPath(props.info.cwd ?? props.cwd), leftWidth - 22)}</span>
              {props.info.branch ? <span fg={theme.accentAlt}>{`  ⎇ ${props.info.branch}`}</span> : null}
            </Row>
            <Row label="toolkit">
              <span fg={theme.muted}>
                {props.commandCount > 0
                  ? `${props.commandCount} commands · ${props.skillCount} skills`
                  : pending
                    ? "loading…"
                    : "no commands reported"}
              </span>
              {props.info.yolo ? <span fg={theme.warning}> · yolo on</span> : null}
            </Row>
          </box>
        </box>
        {wide ? (
          <box
            flexDirection="column"
            flexGrow={1}
            border={["left"]}
            borderColor={theme.border}
            paddingLeft={2}
          >
            <text fg={theme.subtle}>recent sessions</text>
            {props.recent === null ? (
              <text fg={theme.subtle}>…</text>
            ) : props.recent.length === 0 ? (
              <text fg={theme.subtle}>none yet</text>
            ) : (
              props.recent.slice(0, 4).map((s) => (
                <box key={s.id} flexDirection="row">
                  <text flexGrow={1} fg={theme.muted}>
                    {truncate(s.title, cardWidth - leftWidth - 16)}
                  </text>
                  <text fg={theme.subtle}>{relative(s.startedAt)}</text>
                </box>
              ))
            )}
            <text fg={theme.subtle} marginTop={1}>
              ctrl+r to resume
            </text>
          </box>
        ) : null}
      </box>
      {compact ? null : (
        <box flexDirection="row" marginTop={1}>
          <text fg={theme.accentAlt}>tip </text>
          <text fg={theme.muted}>{truncate(tip, cardWidth - 10)}</text>
        </box>
      )}
    </box>
  )
}
