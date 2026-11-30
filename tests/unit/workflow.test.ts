import { describe, expect, test } from "bun:test"
import {
  conversationReducer,
  initialConversation,
  type ConversationState,
} from "../../src/features/conversation/store"
import {
  buildTimeline,
  layoutGantt,
  summarizePlan,
  toEpochSeconds,
} from "../../src/features/workflow/timeline"
import type { RuntimeEvent, RuntimeEventBody } from "../../src/runtime/contracts/events"

let seq = 0
const ev = (body: RuntimeEventBody): RuntimeEvent =>
  ({ ...body, sessionId: "s1", seq: ++seq, at: 1000 + seq, origin: "runtime" }) as RuntimeEvent

function apply(state: ConversationState, events: RuntimeEventBody[]) {
  return events.reduce((s, body) => conversationReducer(s, { type: "runtime", event: ev(body) }), state)
}

describe("buildTimeline", () => {
  const loaded = conversationReducer(initialConversation, {
    type: "session.loaded",
    sessionId: "s1",
    info: {},
    history: [],
  })

  test("groups prompts with their tools and outcome", () => {
    let s = conversationReducer(loaded, { type: "user.submit", text: "first" })
    s = apply(s, [
      { type: "tool.start", toolId: "a", name: "read_file" },
      { type: "tool.complete", toolId: "a", name: "read_file", durationS: 0.1 },
      { type: "message.complete", text: "ok", status: "complete", usage: { outputTokens: 42 } },
    ])
    s = conversationReducer(s, { type: "user.submit", text: "second" })
    s = apply(s, [{ type: "turn.start" }, { type: "tool.start", toolId: "b", name: "terminal" }])
    const timeline = buildTimeline(s)
    expect(timeline.map((t) => [t.prompt, t.state, t.tools.length])).toEqual([
      ["first", "done", 1],
      ["second", "running", 1],
    ])
    expect(timeline[0]!.outputTokens).toBe(42)
  })

  test("an idle session never shows a turn as running", () => {
    const s = conversationReducer(loaded, { type: "user.submit", text: "lost" })
    const idle = { ...s, phase: "idle" as const }
    expect(buildTimeline(idle)[0]!.state).toBe("unfinished")
  })

  test("interrupted and failed turns keep their outcome", () => {
    let s = conversationReducer(loaded, { type: "user.submit", text: "x" })
    s = apply(s, [{ type: "message.complete", text: "", status: "interrupted" }])
    expect(buildTimeline(s)[0]!.state).toBe("interrupted")
  })
})

describe("summarizePlan", () => {
  test("counts completed and finds the active item", () => {
    expect(
      summarizePlan([
        { id: "1", content: "a", status: "completed" },
        { id: "2", content: "b", status: "in_progress" },
        { id: "3", content: "c", status: "pending" },
      ]),
    ).toEqual({ done: 1, total: 3, active: "b" })
  })
})

describe("layoutGantt", () => {
  const node = (id: string, startedAt: number, status: string, durationS?: number) => ({
    id,
    depth: 0,
    goal: id,
    status,
    startedAt,
    durationS,
  })

  test("bars use reported durations; running agents extend to now; unknown ends get no bar", () => {
    const { bars, spanS } = layoutGantt(
      [node("a", 100, "completed", 10), node("b", 105, "running"), node("c", 102, "completed")],
      120,
      21,
    )
    expect(spanS).toBe(20)
    expect(bars.find((b) => b.id === "a")).toMatchObject({ offset: 0, length: 10, running: false })
    expect(bars.find((b) => b.id === "b")).toMatchObject({ offset: 5, length: 15, running: true })
    expect(bars.find((b) => b.id === "c")).toMatchObject({ offset: 2, length: 0 })
  })

  test("normalises milliseconds to seconds", () => {
    expect(toEpochSeconds(1795732363687)).toBeCloseTo(1795732363.687)
    expect(toEpochSeconds(1795732363)).toBe(1795732363)
    expect(toEpochSeconds(null)).toBeUndefined()
  })
})

import { buildRows, firstSelectable, stepSelection, toolNodes } from "../../src/features/workflow/timeline"
import { toolLines } from "../../src/features/workflow/inspect"

describe("inspector model", () => {
  const loaded = conversationReducer(initialConversation, {
    type: "session.loaded",
    sessionId: "s1",
    info: {},
    history: [],
  })
  const build = () => {
    let s = conversationReducer(loaded, { type: "user.submit", text: "old turn" })
    s = apply(s, [
      { type: "tool.start", toolId: "a", name: "terminal", args: { command: "ls -la" } },
      { type: "tool.complete", toolId: "a", name: "terminal", durationS: 2, resultText: "total 0" },
    ])
    s = conversationReducer(s, { type: "user.submit", text: "new turn" })
    return apply(s, [{ type: "turn.start" }, { type: "tool.start", toolId: "b", name: "terminal" }])
  }

  test("an older turn without a completion item is 'ended', never a spinner", () => {
    const s = build()
    expect(buildTimeline(s).map((t) => t.state)).toEqual(["ended", "running"])
  })

  test("rows: newest turn is expanded, older ones fold; headers are skipped by selection", () => {
    const rows = buildRows(build(), null, new Set())
    expect(rows.map((r) => r.kind)).toEqual(["header", "turn", "turn", "tool"])
    expect(firstSelectable(rows)).toBe(1)
    expect(stepSelection(rows, 1, -1)).toBe(1)
    expect(stepSelection(rows, 1, 1)).toBe(2)
    const open = buildRows(build(), null, new Set(["u1"]))
    expect(open.filter((r) => r.kind === "tool").length).toBeGreaterThanOrEqual(1)
  })

  test("tool detail shows input args and result; gantt nodes use measured start and reported duration", () => {
    const s = build()
    const tool = buildTimeline(s)[0]!.tools[0]!
    const text = toolLines(tool, 60)
      .map((l) => l.text)
      .join("\n")
    expect(text).toContain('"command": "ls -la"')
    expect(text).toContain("total 0")
    const [node] = toolNodes([tool])
    expect(node!.durationS).toBe(2)
    expect(node!.status).toBe("completed")
  })
})
