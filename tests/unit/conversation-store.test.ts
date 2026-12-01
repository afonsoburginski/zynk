import { describe, expect, test } from "bun:test"
import type { RuntimeEvent, RuntimeEventBody } from "../../src/runtime/contracts/events"
import {
  conversationReducer,
  initialConversation,
  ROSTER_GRACE_MS,
  runningSubagents,
  turnActivity,
  type ConversationState,
} from "../../src/features/conversation/store"

let seq = 0
const ev = (body: RuntimeEventBody, sessionId = "s1"): RuntimeEvent =>
  ({ ...body, sessionId, seq: ++seq, at: 1000 + seq, origin: "runtime" }) as RuntimeEvent

function run(events: RuntimeEventBody[], start: ConversationState = initialConversation) {
  let state = conversationReducer(start, { type: "session.loaded", sessionId: "s1", info: {}, history: [] })
  state = conversationReducer(state, { type: "user.submit", text: "hi" })
  for (const body of events) state = conversationReducer(state, { type: "runtime", event: ev(body) })
  return state
}

describe("conversationReducer", () => {
  test("accumulates deltas into one streaming assistant message and finalizes it", () => {
    const mid = run([
      { type: "turn.start" },
      { type: "message.delta", text: "Hel" },
      { type: "message.delta", text: "lo" },
    ])
    expect(mid.phase).toBe("streaming")
    expect(mid.items.at(-1)).toMatchObject({ kind: "assistant", text: "Hello", streaming: true })
    const done = conversationReducer(mid, {
      type: "runtime",
      event: ev({
        type: "message.complete",
        text: "Hello!",
        status: "complete",
        usage: { contextPercent: 4 },
      }),
    })
    expect(done.phase).toBe("idle")
    expect(done.items.findLast((i) => i.kind === "assistant")).toMatchObject({
      text: "Hello!",
      streaming: false,
    })
    expect(done.items.at(-1)).toMatchObject({ kind: "turn", status: "complete", contextPercent: 4 })
    expect(done.usage?.contextPercent).toBe(4)
  })

  test("tool rows split assistant text and complete in place", () => {
    const state = run([
      { type: "message.delta", text: "Looking." },
      { type: "tool.start", toolId: "t1", name: "read_file", preview: "a.ts" },
      { type: "tool.complete", toolId: "t1", name: "read_file", durationS: 0.2 },
      { type: "message.delta", text: "Done." },
    ])
    expect(state.items.map((i) => i.kind)).toEqual(["user", "assistant", "tool", "assistant"])
    const done = conversationReducer(state, {
      type: "runtime",
      event: ev({ type: "message.complete", text: "Done.", status: "complete" }),
    })
    expect(done.items.at(-1)).toMatchObject({ kind: "turn", toolNames: ["read_file"] })
    expect(state.items[2]).toMatchObject({ state: "done", durationS: 0.2 })
    expect(turnActivity(state)).toEqual({ toolsRun: 1, toolsDone: 1, filesTouched: 0 })
  })

  test("never fabricates progress: running tools only finish on runtime events", () => {
    const state = run([{ type: "tool.start", toolId: "t1", name: "terminal" }])
    expect(state.items.at(-1)).toMatchObject({ state: "running" })
    const done = conversationReducer(state, {
      type: "runtime",
      event: ev({ type: "message.complete", text: "", status: "interrupted" }),
    })
    expect(done.items.some((i) => i.kind === "notice" && i.text === "Turn interrupted.")).toBe(true)
    // A tool without tool.complete is never shown as done.
    expect(done.items.find((i) => i.kind === "tool")).toMatchObject({ state: "unfinished" })
  })

  test("errors surface as notices", () => {
    const state = run([{ type: "message.complete", text: "", status: "error", error: "rate limited" }])
    expect(state.items.findLast((i) => i.kind === "notice")).toMatchObject({
      level: "error",
      text: "rate limited",
    })
  })

  test("ignores events from other sessions", () => {
    const state = run([])
    const next = conversationReducer(state, {
      type: "runtime",
      event: ev({ type: "message.delta", text: "x" }, "other"),
    })
    expect(next).toBe(state)
  })

  test("queued follow-ups do not reset the turn", () => {
    const streaming = run([{ type: "turn.start" }])
    const queued = conversationReducer(streaming, { type: "user.submit", text: "and then?", queued: true })
    expect(queued.phase).toBe("streaming")
    expect(queued.turnStartIndex).toBe(streaming.turnStartIndex)
    expect(queued.items.at(-1)).toMatchObject({ kind: "user", queued: true })
  })
})

describe("live subagents", () => {
  const child = (
    subagentId: string,
    extra: Partial<Extract<RuntimeEventBody, { type: "subagent.activity" }>> = {},
  ) =>
    ({
      type: "subagent.activity",
      subagentId,
      goal: `goal ${subagentId}`,
      running: true,
      ...extra,
    }) as RuntimeEventBody

  test("a child keeps running after the turn that spawned it completes", () => {
    const state = run([
      { type: "turn.start" },
      child("a"),
      child("a", { toolName: "read_file" }),
      { type: "message.complete", text: "dispatched", status: "complete" },
    ])
    expect(state.phase).toBe("idle")
    expect(runningSubagents(state)).toMatchObject([{ id: "a", lastTool: "read_file", toolCalls: 1 }])
    const done = conversationReducer(state, {
      type: "runtime",
      event: ev(child("a", { running: false, status: "completed" })),
    })
    expect(runningSubagents(done)).toEqual([])
    expect(done.subagents.a).toMatchObject({ status: "completed", lastTool: "read_file" })
  })

  test("the roster closes a child whose completion was lost and adds one joined mid-run", () => {
    const state = run([child("lost"), child("fresh")])
    const at = state.subagents.lost!.updatedAt + ROSTER_GRACE_MS + 1
    // `fresh` was heard from just now: absent from the roster, it is not closed yet.
    const fresh = {
      ...state,
      subagents: { ...state.subagents, fresh: { ...state.subagents.fresh!, updatedAt: at } },
    }
    const next = conversationReducer(fresh, {
      type: "subagents.roster",
      at,
      roster: [{ id: "joined", goal: "joined", running: true, status: "running" }],
    })
    expect(next.subagents.lost).toMatchObject({ running: false, status: "finished" })
    expect(next.subagents.fresh!.running).toBe(true)
    expect(runningSubagents(next).map((s) => s.id)).toEqual(["fresh", "joined"])
  })

  test("an unchanged roster keeps the same state object", () => {
    const state = run([child("a")])
    const next = conversationReducer(state, {
      type: "subagents.roster",
      at: state.subagents.a!.updatedAt,
      roster: [{ id: "a", goal: "goal a", running: true, status: "running" }],
    })
    expect(next).toBe(state)
  })
})
