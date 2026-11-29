import { useKeyboard } from "@opentui/react"
import { homedir } from "node:os"
import { useState } from "react"
import { Shimmer, Spinner, formatDuration, truncate } from "../../design-system/components/primitives"
import { glyphs } from "../../design-system/tokens"
import type { QaRun, GateStatus } from "../../features/qa/runner"
import { useTheme } from "../theme-context"

export interface QACenterProps {
  run: QaRun | null
  source: string
  error?: string
  width: number
  height: number
  onRun: () => void
  onCancel: () => void
  onFix: () => void
  onClose: () => void
}

function StatusMark({ status }: { status: GateStatus }) {
  const { theme } = useTheme()
  switch (status) {
    case "running":
      return <Spinner color={theme.accent} />
    case "passed":
      return <span fg={theme.success}>{glyphs.done}</span>
    case "failed":
      return <span fg={theme.error}>{glyphs.failed}</span>
    case "skipped":
      return <span fg={theme.subtle}>{glyphs.skipped}</span>
    case "cancelled":
      return <span fg={theme.warning}>{glyphs.cancelled}</span>
    default:
      return <span fg={theme.subtle}>{glyphs.pending}</span>
  }
}

/**
 * QA Center: the project's gates with live status and duration, the selected gate's output, and
 * evidence on disk. A run counts as passed only when every non-skipped gate exited 0.
 */
export function QACenter(props: QACenterProps) {
  const { theme } = useTheme()
  const results = props.run?.results ?? []
  const firstFailed = results.findIndex((r) => r.status === "failed")
  const runningIdx = results.findIndex((r) => r.status === "running")
  const [picked, setPicked] = useState<number | null>(null)
  const selected = picked ?? (runningIdx >= 0 ? runningIdx : firstFailed >= 0 ? firstFailed : 0)
  const active = props.run && !props.run.done
  const ran = results.filter((r) => r.status !== "skipped")
  const passed = ran.filter((r) => r.status === "passed").length
  const failed = ran.filter((r) => r.status === "failed").length

  useKeyboard((key) => {
    key.preventDefault()
    if (key.name === "escape" || key.name === "q") return props.onClose()
    if (key.name === "down") return setPicked(Math.min(results.length - 1, selected + 1))
    if (key.name === "up") return setPicked(Math.max(0, selected - 1))
    if (key.name === "r" && !active) {
      setPicked(null)
      return props.onRun()
    }
    if (key.name === "c" && active) return props.onCancel()
    if (key.name === "f" && !active && failed > 0) return props.onFix()
  })

  const gate = results[selected]
  const inner = Math.max(40, props.width - 8)
  const outputRows = Math.max(6, props.height - results.length - 14)
  const verdict = !props.run
    ? ""
    : active
      ? `${passed}/${ran.length} passed so far`
      : failed
        ? `${failed} failed · ${passed}/${ran.length} passed`
        : `all ${ran.length} gates passed`

  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width={props.width}
      height={props.height}
      zIndex={9}
      backgroundColor={theme.bg}
    >
      <box flexDirection="column" paddingLeft={3} paddingRight={3} paddingTop={1} height={props.height}>
        <box flexDirection="row">
          <text flexGrow={1}>
            <span fg={theme.fg}>
              <strong>QA Center</strong>
            </span>
            <span fg={theme.subtle}>{`  ${props.source}`}</span>
          </text>
          <text>
            {active ? (
              <Shimmer text={verdict} base={theme.muted} peak={theme.fg} />
            ) : (
              <span fg={failed ? theme.error : props.run ? theme.success : theme.subtle}>{verdict}</span>
            )}
          </text>
        </box>

        {props.error ? (
          <text marginTop={1} fg={theme.error}>
            {props.error}
          </text>
        ) : results.length === 0 ? (
          <text marginTop={1} fg={theme.subtle}>
            No checks found. Add scripts like typecheck, lint or test to package.json, or define gates in
            .zynk/qa.json.
          </text>
        ) : (
          <box flexDirection="column" marginTop={1}>
            <text fg={theme.subtle}>Quality gates</text>
            {results.map((r, i) => {
              const isSel = i === selected
              const cmd = r.gate.command.join(" ")
              const right =
                r.status === "skipped"
                  ? "skipped · optional"
                  : r.durationS !== undefined
                    ? formatDuration(r.durationS)
                    : r.status === "running"
                      ? "running"
                      : ""
              return (
                <box
                  key={r.gate.id}
                  flexDirection="row"
                  backgroundColor={isSel ? theme.selection : undefined}
                  onMouseDown={() => setPicked(i)}
                >
                  <text width={2} fg={theme.accent}>
                    {isSel ? "→" : " "}
                  </text>
                  <text width={3}>
                    <StatusMark status={r.status} />
                  </text>
                  <text width={16} fg={r.status === "failed" ? theme.error : theme.fg}>
                    {r.gate.name}
                  </text>
                  <text flexGrow={1} fg={theme.subtle}>
                    {truncate(cmd, inner - 40)}
                  </text>
                  <text fg={r.status === "failed" ? theme.error : theme.subtle}>{right}</text>
                </box>
              )
            })}
          </box>
        )}

        {gate ? (
          <box flexDirection="column" marginTop={1} flexGrow={1}>
            <text>
              <span fg={theme.subtle}>Output · </span>
              <span fg={theme.fg}>{gate.gate.name}</span>
              {gate.exitCode !== undefined ? (
                <span fg={theme.subtle}>{`  exit ${gate.exitCode}`}</span>
              ) : null}
            </text>
            <box
              flexDirection="column"
              border={["left"]}
              borderColor={gate.status === "failed" ? theme.error : theme.border}
              paddingLeft={1}
              height={outputRows}
            >
              {(gate.tail.length
                ? gate.tail
                : [
                    gate.status === "skipped"
                      ? "Skipped (optional gate)."
                      : gate.status === "pending"
                        ? "Waiting to run."
                        : "",
                  ]
              )
                .slice(-outputRows)
                .map((line, i) => (
                  <text key={i} fg={theme.muted}>
                    {truncate(line || " ", inner - 4)}
                  </text>
                ))}
            </box>
            {gate.logPath ? (
              <text fg={theme.subtle}>{`evidence  ${gate.logPath.replace(homedir(), "~")}`}</text>
            ) : null}
          </box>
        ) : null}

        <text fg={theme.subtle}>
          {active
            ? "↑↓ select · c cancel · esc hide (keeps running)"
            : `↑↓ select · r run${failed ? " · f fix with agent" : ""} · esc close`}
        </text>
      </box>
    </box>
  )
}
