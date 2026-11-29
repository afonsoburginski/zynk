import { describe, expect, test } from "bun:test"
import {
  conversationReducer,
  initialConversation,
  type ConversationState,
} from "../../src/features/conversation/store"
import { buildTimeline, summarizePlan } from "../../src/features/workflow/timeline"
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
