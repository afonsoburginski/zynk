import { homedir } from "node:os"
import { useMemo } from "react"
import { InlineMark, TAGLINE, pickTip } from "../../design-system/brand"
import { SyncField } from "../../design-system/sync-field"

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
  /** Animate the field; Zynk stops it once the conversation starts or with reduced motion. */
  animate: boolean
  busy: boolean
  markStyle?: "braille" | "glyph"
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
  // Short terminals keep the transcript usable: drop padding, the tip and the recent column.
  const compact = props.height < 28
  const tip = useMemo(() => pickTip(props.tipSeed), [props.tipSeed])
  // The mark scales with the window: more cells means a finer image.
  const fieldRows = Math.max(10, Math.min(18, Math.floor(props.height * 0.42)))
  const fieldCols = Math.max(34, Math.min(64, Math.floor(props.width * 0.36), Math.round(fieldRows * 3.4)))
  const showField = props.width >= 92 && !compact
  const wide = props.width >= 124 && props.height >= 26
  const cardWidth = props.width - 2
  const recentWidth = wide ? Math.min(44, Math.floor(cardWidth * 0.3)) : 0
  const leftWidth = Math.max(
    24,
    cardWidth - 6 - (showField ? fieldCols + 3 : 0) - (wide ? recentWidth + 3 : 0),
  )
  const pending = props.connection === "connecting"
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
        {showField ? (
          <SyncField
            cols={fieldCols}
            rows={fieldRows}
            animate={props.animate}
            energetic={pending || props.busy}
            style={props.markStyle}
          />
        ) : null}
        <box flexDirection="column" width={leftWidth}>
          <text>
            <InlineMark />
            <span fg={theme.fg}>{`  ${TAGLINE}`}</span>
          </text>
          <text fg={theme.subtle}>
            v{props.version} · Hermes runtime
            {props.connection === "offline" ? <span fg={theme.error}> · offline</span> : null}
          </text>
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
          {compact ? null : (
            <box flexDirection="column" marginTop={1}>
              <text fg={theme.accentAlt}>tip</text>
              <text fg={theme.muted}>{truncate(tip, leftWidth)}</text>
            </box>
          )}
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
                    {truncate(s.title, recentWidth - 8)}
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
    </box>
  )
}
