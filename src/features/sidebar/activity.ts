import type { ConversationState, TranscriptItem } from "../conversation/store"
import { turnLabel } from "../conversation/turn-label"
import type { QaRun } from "../qa/runner"

/** How long finished work stays listed with its mark, so an ending is seen and not only missed. */
export const FINISHED_LINGER_MS = 10_000

const MS_PER_SECOND = 1000

/** Runtime statuses that mean the work did not finish on its own. */
const FAILED_SUBAGENT_STATUSES = new Set(["failed", "error", "timeout", "crashed"])
const CANCELLED_SUBAGENT_STATUSES = new Set(["interrupted", "cancelled", "killed", "stopped"])

export type ActivityKind = "approval" | "turn" | "subagent" | "process" | "qa"
export type ActivityState = "waiting" | "running" | "done" | "failed" | "cancelled"

export interface ActivityItem {
  /** Stable across refreshes, so the selection follows the item. */
  key: string
  kind: ActivityKind
  state: ActivityState
  title: string
  detail?: string
  /** Epoch ms; running items count up from here. */
  startedAt?: number
  /** Epoch ms; finished items show how long they took. */
  endedAt?: number
  /** The runtime's id, for stopping it or reading its output. */
  targetId?: string
}

export interface Activity {
  items: ActivityItem[]
  /** Items still running or waiting on the user. */
  running: number
  /** The last moment anything ended; undefined when nothing has run yet. */
  lastEndedAt?: number
}

/**
 * One line of a subagent's transcript tail for a narrow panel: Hermes prints
 * `10:50:41 tool      | -> terminal ...`; the clock and the column padding go, the content stays.
 */
export function compactTailLine(line: string): string {
  return line
    .replace(/^\d{2}:\d{2}:\d{2}\s+/, "")
    .replace(/\s+\|\s+/, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
}

export interface ActivityInput {
  now: number
  qa?: QaRun | null
  approvalPending?: boolean
}

const lingering = (endedAt: number | undefined, now: number) =>
  endedAt !== undefined && now - endedAt < FINISHED_LINGER_MS

function lastTurn(items: TranscriptItem[]) {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!
    if (item.kind === "turn") return item
  }
  return undefined
}

function subagentState(running: boolean, status: string | undefined): ActivityState {
  if (running) return "running"
  if (status && FAILED_SUBAGENT_STATUSES.has(status)) return "failed"
  if (status && CANCELLED_SUBAGENT_STATUSES.has(status)) return "cancelled"
  return "done"
}

function processState(running: boolean, status: string): ActivityState {
  if (running) return "running"
  if (CANCELLED_SUBAGENT_STATUSES.has(status)) return "cancelled"
  return /fail|error/.test(status) ? "failed" : "done"
}

function qaItem(run: QaRun, now: number): ActivityItem | undefined {
  const ran = run.results.filter((r) => r.status !== "skipped")
  const current = run.results.find((r) => r.status === "running")
  const finished = ran.filter((r) => r.status === "passed" || r.status === "failed")
  const startedAt = run.results.find((r) => r.startedAt !== undefined)?.startedAt
  if (!run.done) {
    return {
      key: `qa:${run.id}`,
      kind: "qa",
      state: "running",
      title: "QA",
      detail: `${current ? `${current.gate.name} · ` : ""}${finished.length}/${ran.length}`,
      startedAt,
    }
  }
  const ends = run.results.flatMap((r) =>
    r.startedAt !== undefined && r.durationS !== undefined ? [r.startedAt + r.durationS * MS_PER_SECOND] : [],
  )
  const endedAt = ends.length ? Math.max(...ends) : undefined
  if (!lingering(endedAt, now)) return undefined
  const failed = ran.some((r) => r.status === "failed")
  const cancelled = run.results.some((r) => r.status === "cancelled")
  return {
    key: `qa:${run.id}`,
    kind: "qa",
    state: failed ? "failed" : cancelled ? "cancelled" : "done",
    title: "QA",
    detail: `${ran.filter((r) => r.status === "passed").length}/${ran.length} passed`,
    startedAt,
    endedAt,
  }
}

/**
 * Everything working for this session right now (the turn, delegated children, background
 * processes, QA, an approval), plus what finished in the last few seconds. Waiting on the user comes
 * first; running work before finished work.
 */
export function deriveActivity(state: ConversationState, input: ActivityInput): Activity {
  const { now } = input
  const items: ActivityItem[] = []
  const ends: number[] = []

  if (input.approvalPending)
    items.push({ key: "approval", kind: "approval", state: "waiting", title: "Waiting for your approval" })

  if (state.phase !== "idle") {
    items.push({
      key: "turn",
      kind: "turn",
      state: "running",
      title: turnLabel(state, false),
      startedAt: state.turnStartedAt,
    })
  } else {
    const turn = lastTurn(state.items)
    if (turn) {
      ends.push(turn.endedAt)
      if (lingering(turn.endedAt, now))
        items.push({
          key: `turn:${turn.id}`,
          kind: "turn",
          state: turn.status === "complete" ? "done" : turn.status === "error" ? "failed" : "cancelled",
          title:
            turn.status === "complete"
              ? "Turn finished"
              : turn.status === "error"
                ? "Turn failed"
                : "Turn stopped",
          startedAt: turn.durationS === undefined ? undefined : turn.endedAt - turn.durationS * MS_PER_SECOND,
          endedAt: turn.endedAt,
        })
    }
  }

  for (const child of Object.values(state.subagents)) {
    if (!child.running) ends.push(child.updatedAt)
    if (!child.running && !lingering(child.updatedAt, now)) continue
    items.push({
      key: `subagent:${child.id}`,
      kind: "subagent",
      state: subagentState(child.running, child.status),
      title: child.goal,
      detail: child.lastTool,
      startedAt: child.startedAt,
      endedAt: child.running ? undefined : child.updatedAt,
      targetId: child.id,
    })
  }

  for (const proc of Object.values(state.processes)) {
    if (proc.endedAt !== undefined) ends.push(proc.endedAt)
    if (!proc.running && !lingering(proc.endedAt, now)) continue
    items.push({
      key: `process:${proc.id}`,
      kind: "process",
      state: processState(proc.running, proc.status),
      title: proc.command,
      startedAt: proc.startedAt,
      endedAt: proc.endedAt,
      targetId: proc.id,
    })
  }

  if (input.qa) {
    const qa = qaItem(input.qa, now)
    if (qa) items.push(qa)
    if (qa?.endedAt !== undefined) ends.push(qa.endedAt)
  }

  const live = (i: ActivityItem) => i.state === "running" || i.state === "waiting"
  const ordered = [...items.filter(live), ...items.filter((i) => !live(i))]
  return {
    items: ordered,
    running: ordered.filter(live).length,
    lastEndedAt: ends.length ? Math.max(...ends) : undefined,
  }
}
