import { useKeyboard } from "@opentui/react"
import { useEffect, useState } from "react"
import { Spinner, formatDuration, formatTokens, truncate } from "../../design-system/components/primitives"
import { glyphs } from "../../design-system/tokens"
import type { ConversationState } from "../../features/conversation/store"
import { describeTool, summarizeTools } from "../../features/conversation/tool-labels"
import {
  buildTimeline,
  summarizePlan,
  type StepState,
  type SubagentNode,
} from "../../features/workflow/timeline"
import { useTheme } from "../theme-context"

const POLL_MS = 2000

export interface WorkflowViewProps {
  state: ConversationState
  width: number
  height: number
  onClose: () => void
  /** Live subagent roster; undefined when the runtime cannot report one. */
  loadSubagents?: () => Promise<SubagentNode[]>
}

function StepGlyph({ state }: { state: StepState }) {
  const { theme } = useTheme()
  if (state === "running") return <Spinner />
  const map: Record<Exclude<StepState, "running">, [string, string]> = {
    done: [glyphs.done, theme.success],
    unfinished: [glyphs.cancelled, theme.warning],
    failed: [glyphs.failed, theme.error],
    interrupted: [glyphs.cancelled, theme.warning],
  }
  const [g, c] = map[state]
  return <span fg={c}>{g}</span>
}

function Section({ title, meta, children }: { title: string; meta?: string; children: React.ReactNode }) {
  const { theme } = useTheme()
  return (
    <box flexDirection="column" marginTop={1}>
      <box flexDirection="row">
        <text flexGrow={1} fg={theme.fg}>
          <strong>{title}</strong>
        </text>
        {meta ? <text fg={theme.subtle}>{meta}</text> : null}
      </box>
      {children}
    </box>
  )
}

/**
 * The run as a workflow: the agent's plan, a timeline of turns and their actions, and the live
 * subagent tree. Every row comes from runtime events or gateway snapshots.
 */
export function WorkflowView({ state, width, height, onClose, loadSubagents }: WorkflowViewProps) {
  const { theme } = useTheme()
  const [agents, setAgents] = useState<SubagentNode[] | null>(null)
  const [agentsError, setAgentsError] = useState<string | null>(null)

  useEffect(() => {
    if (!loadSubagents) return
    let live = true
    const load = () =>
      loadSubagents()
        .then((a) => live && (setAgents(a), setAgentsError(null)))
        .catch((e) => live && setAgentsError(String(e)))
    void load()
    const id = setInterval(load, POLL_MS)
    return () => {
      live = false
      clearInterval(id)
    }
  }, [loadSubagents])

  useKeyboard((key) => {
    if (key.name === "escape" || (key.ctrl && key.name === "w") || key.name === "q") {
      key.preventDefault()
      onClose()
    }
  })

  const timeline = buildTimeline(state)
  const plan = summarizePlan(state.todos)
  const done = timeline.filter((t) => t.state === "done").length
  const inner = Math.max(40, width - 8)

  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width={width}
      height={height}
      zIndex={9}
      backgroundColor={theme.bg}
    >
      <box flexDirection="column" paddingLeft={3} paddingRight={3} paddingTop={1} height={height}>
        <box flexDirection="row">
          <text flexGrow={1}>
            <span fg={theme.fg}>
              <strong>Workflow</strong>
            </span>
            <span fg={theme.subtle}>{`  ${state.title ?? "current session"}`}</span>
          </text>
          <text>
            {state.phase !== "idle" ? (
              <>
                <Spinner /> <span fg={theme.fg}>running</span>
              </>
            ) : (
              <span fg={theme.subtle}>idle</span>
            )}
          </text>
        </box>

        <scrollbox flexGrow={1} marginTop={0}>
          <Section title="Plan" meta={plan.total ? `${plan.done}/${plan.total} completed` : undefined}>
            {plan.total === 0 ? (
              <text fg={theme.subtle}>
                The agent has not published a plan in this session (Hermes todo tool).
              </text>
            ) : (
              state.todos.map((t, i) => {
                const last = i === state.todos.length - 1
                const [g, c, fg] =
                  t.status === "completed"
                    ? [glyphs.done, theme.success, theme.muted]
                    : t.status === "in_progress"
                      ? [glyphs.running, theme.accent, theme.fg]
                      : t.status === "cancelled"
                        ? [glyphs.cancelled, theme.subtle, theme.subtle]
                        : [glyphs.pending, theme.subtle, theme.muted]
                return (
                  <box key={t.id} flexDirection="column">
                    <text>
                      <span fg={c}>{t.status === "in_progress" ? "◆" : g}</span>
                      <span fg={fg}>{`  ${truncate(t.content, inner - 6)}`}</span>
                    </text>
                    {!last ? <text fg={theme.border}>│</text> : null}
                  </box>
                )
              })
            )}
          </Section>

          <Section
            title="Timeline"
            meta={timeline.length ? `${done}/${timeline.length} turns completed` : undefined}
          >
            {timeline.length === 0 ? (
              <text fg={theme.subtle}>No turns yet.</text>
            ) : (
              timeline.map((turn, i) => {
                const lastTurn = i === timeline.length - 1
                const meta = [
                  turn.tools.length ? `${turn.tools.length} actions` : "",
                  turn.outputTokens ? `${formatTokens(turn.outputTokens)} tokens` : "",
                  turn.durationS !== undefined ? formatDuration(turn.durationS) : "",
                ]
                  .filter(Boolean)
                  .join("  ·  ")
                return (
                  <box key={turn.id} flexDirection="column">
                    <box flexDirection="row">
                      <text width={3}>
                        <StepGlyph state={turn.state} />
                      </text>
                      <text flexGrow={1} fg={turn.state === "running" ? theme.fg : theme.muted}>
                        {truncate(turn.prompt, inner - meta.length - 8)}
                      </text>
                      <text fg={theme.subtle}>{meta}</text>
                    </box>
                    {turn.tools.length ? (
                      <box flexDirection="column" paddingLeft={0}>
                        <text>
                          <span fg={theme.border}>{lastTurn ? "   " : "│  "}</span>
                          <span fg={theme.subtle}>{summarizeTools(turn.tools.map((t) => t.name))}</span>
                        </text>
                        {turn.tools.length > 6 ? (
                          <text
                            fg={theme.subtle}
                          >{`${lastTurn ? "   " : "│  "}  … ${turn.tools.length - 6} earlier ${turn.tools.length - 6 === 1 ? "action" : "actions"}`}</text>
                        ) : null}
                        {turn.tools.slice(-6).map((tool, j, arr) => {
                          const label = describeTool(tool.name)
                          return (
                            <box key={tool.id} flexDirection="row">
                              <text
                                fg={theme.border}
                              >{`${lastTurn ? "   " : "│  "}${j === arr.length - 1 ? "└ " : "├ "}`}</text>
                              <text width={2}>
                                {tool.state === "running" ? (
                                  <Spinner />
                                ) : tool.state === "unfinished" ? (
                                  <span fg={theme.warning}>{glyphs.cancelled}</span>
                                ) : (
                                  <span fg={theme.success}>{glyphs.done}</span>
                                )}
                              </text>
                              <text width={16} fg={theme.muted}>
                                {tool.state === "running" ? label.running : label.verb}
                              </text>
                              <text flexGrow={1} fg={theme.fg}>
                                {truncate(tool.label ?? tool.preview ?? "", inner - 34)}
                              </text>
                              <text fg={theme.subtle}>
                                {tool.durationS !== undefined ? formatDuration(tool.durationS) : ""}
                              </text>
                            </box>
                          )
                        })}
                      </box>
                    ) : null}
                    {!lastTurn ? <text fg={theme.border}>│</text> : null}
                  </box>
                )
              })
            )}
          </Section>

          <Section
            title="Agents"
            meta={
              agents
                ? `${agents.filter((a) => a.status === "running" || a.status === "queued").length} active · refreshes every 2s`
                : undefined
            }
          >
            {!loadSubagents ? (
              <text fg={theme.subtle}>This runtime does not report subagents.</text>
            ) : agentsError ? (
              <text fg={theme.error}>{`Could not load subagents: ${agentsError}`}</text>
            ) : agents === null ? (
              <text fg={theme.subtle}>Loading…</text>
            ) : agents.length === 0 ? (
              <text fg={theme.subtle}>No subagents. Hermes spawns them with delegate_task.</text>
            ) : (
              agents.map((a, i) => {
                const last = i === agents.length - 1
                const running = a.status === "running" || a.status === "queued"
                const statusColor =
                  a.status === "completed" ? theme.success : running ? theme.accent : theme.error
                return (
                  <box key={a.id} flexDirection="column">
                    <box flexDirection="row">
                      <text fg={theme.border}>{"   ".repeat(a.depth) + (last ? "└─ " : "├─ ")}</text>
                      <text flexGrow={1} fg={theme.fg}>
                        {truncate(a.goal, inner - 40 - a.depth * 3)}
                      </text>
                      <text fg={statusColor}>{a.status}</text>
                    </box>
                    <text fg={theme.subtle}>
                      {"   ".repeat(a.depth + 1) +
                        [
                          a.model,
                          a.toolCount ? `${a.toolCount} tools` : "",
                          a.lastTool ? `last ${a.lastTool}` : "",
                        ]
                          .filter(Boolean)
                          .join("  ·  ")}
                    </text>
                  </box>
                )
              })
            )}
          </Section>
        </scrollbox>

        <text fg={theme.subtle}>esc close · scroll with wheel or pgup/pgdn</text>
      </box>
    </box>
  )
}
