import { describe, expect, test } from "bun:test"
import {
  conversationReducer,
  initialConversation,
  type ConversationState,
} from "../../src/features/conversation/store"
import { FINISHED_LINGER_MS, compactTailLine, deriveActivity } from "../../src/features/sidebar/activity"
import { clampSidebarWidth } from "../../src/features/sidebar/layout"
import { parseNumstat, sessionTouchedPaths } from "../../src/features/sidebar/changes"
import type { QaRun } from "../../src/features/qa/runner"
import type { RuntimeEvent, RuntimeEventBody } from "../../src/runtime/contracts/events"
import { fitPath } from "../../src/features/git/path-display"
import { lineCounts } from "../../src/tui/components/sidebar/ChangesSection"

let seq = 0
const T0 = 1_000_000
const ev = (body: RuntimeEventBody, at = T0): RuntimeEvent =>
  ({ ...body, sessionId: "s1", seq: ++seq, at, origin: "runtime" }) as RuntimeEvent

function session(events: [RuntimeEventBody, number?][] = []): ConversationState {
  let state = conversationReducer(initialConversation, {
    type: "session.loaded",
    sessionId: "s1",
    info: {},
    history: [],
  })
  for (const [body, at] of events)
    state = conversationReducer(state, { type: "runtime", event: ev(body, at) })
  return state
}

const child = (subagentId: string, running: boolean, extra: object = {}): RuntimeEventBody =>
  ({
    type: "subagent.activity",
    subagentId,
    goal: `goal ${subagentId}`,
    running,
    ...extra,
  }) as RuntimeEventBody

describe("deriveActivity", () => {
  test("nothing ever ran: no items and no last activity", () => {
    const activity = deriveActivity(session(), { now: T0 })
    expect(activity).toEqual({ items: [], running: 0, lastEndedAt: undefined })
  })

  test("an approval comes first, then running work, then what just finished", () => {
    const state = session([
      [child("done", true)],
      [child("done", false, { status: "completed" }), T0 + 10],
      [child("busy", true, { toolName: "terminal" })],
    ])
    const activity = deriveActivity(state, { now: T0 + 20, approvalPending: true })
    expect(activity.items.map((i) => [i.kind, i.state])).toEqual([
      ["approval", "waiting"],
      ["subagent", "running"],
      ["subagent", "done"],
    ])
    expect(activity.items[1]).toMatchObject({ title: "goal busy", detail: "terminal", targetId: "busy" })
    expect(activity.running).toBe(2)
  })

  test("finished work leaves the list after the linger window but still dates the last activity", () => {
    const state = session([[child("a", true)], [child("a", false, { status: "failed" }), T0 + 5]])
    expect(deriveActivity(state, { now: T0 + 6 }).items[0]).toMatchObject({ state: "failed" })
    const later = deriveActivity(state, { now: T0 + 5 + FINISHED_LINGER_MS })
    expect(later.items).toEqual([])
    expect(later.lastEndedAt).toBe(T0 + 5)
  })

  test("a background process from the roster runs until the runtime reports it closed", () => {
    let state = conversationReducer(session(), {
      type: "processes.roster",
      at: T0,
      roster: [{ id: "p1", command: "bun run dev", running: true, status: "running", uptimeS: 60 }],
    })
    const running = deriveActivity(state, { now: T0 })
    expect(running.items[0]).toMatchObject({ kind: "process", state: "running", title: "bun run dev" })
    expect(running.items[0]!.startedAt).toBe(T0 - 60_000)
    state = conversationReducer(state, {
      type: "runtime",
      event: ev({ type: "process.closed", processId: "p1" }, T0 + 1),
    })
    expect(deriveActivity(state, { now: T0 + 2 }).items[0]).toMatchObject({ state: "done", endedAt: T0 + 1 })
  })

  test("a running turn shows what it is doing; a finished one says how it ended", () => {
    let state = conversationReducer(session(), { type: "user.submit", text: "go" })
    state = conversationReducer(state, { type: "runtime", event: ev({ type: "turn.start" }) })
    expect(deriveActivity(state, { now: T0 }).items[0]).toMatchObject({ kind: "turn", state: "running" })
    state = conversationReducer(state, {
      type: "runtime",
      event: ev({ type: "message.complete", text: "", status: "error", error: "boom" }, T0 + 3),
    })
    expect(deriveActivity(state, { now: T0 + 4 }).items[0]).toMatchObject({
      title: "Turn failed",
      state: "failed",
    })
  })

  test("QA shows the running gate and its progress", () => {
    const gate = (name: string) => ({ id: name, name, command: [name], cwd: "/" })
    const run: QaRun = {
      id: "q",
      evidenceDir: "/e",
      done: false,
      results: [
        { gate: gate("lint"), status: "passed", tail: [], startedAt: T0, durationS: 1 },
        { gate: gate("test"), status: "running", tail: [], startedAt: T0 + 1000 },
      ],
    }
    expect(deriveActivity(session(), { now: T0, qa: run }).items[0]).toMatchObject({
      kind: "qa",
      state: "running",
      detail: "test · 1/2",
    })
  })
})

describe("changes", () => {
  test("parses numstat, renames and binary files", () => {
    const out = ["3\t1\tsrc/a.ts", "-\t-\timg.png", "2\t0\t", "old.ts", "new.ts", ""].join("\0")
    const counts = parseNumstat(out)
    expect(counts.get("src/a.ts")).toEqual({ added: 3, removed: 1 })
    expect(counts.get("img.png")).toEqual({ added: undefined, removed: undefined })
    expect(counts.get("new.ts")).toEqual({ added: 2, removed: 0 })
  })

  test("files this session wrote come from write tools with a diff and from subagents", () => {
    const state = session([
      [{ type: "tool.start", toolId: "t1", name: "patch", args: { path: "src/a.ts" } }],
      [{ type: "tool.complete", toolId: "t1", name: "patch", inlineDiff: "+x" }],
      [{ type: "tool.start", toolId: "t2", name: "read_file", args: { path: "src/b.ts" } }],
      [{ type: "tool.complete", toolId: "t2", name: "read_file" }],
      [child("c", false, { filesWritten: ["/abs/c.ts"] })],
    ])
    expect([...sessionTouchedPaths(state, "/repo")].sort()).toEqual(["/abs/c.ts", "/repo/src/a.ts"])
  })

  test("a path shows the file name first and cuts the folder after it", () => {
    expect(fitPath("src/a.ts", 20)).toEqual({ name: "a.ts", dir: "src" })
    expect(fitPath("src/runtime/adapters/hermes/adapter.ts", 20)).toEqual({
      name: "adapter.ts",
      dir: "src/runt…",
    })
    expect(fitPath("README.md", 20)).toEqual({ name: "README.md", dir: "" })
    expect(fitPath("a-very-long-file-name.ts", 10).name).toHaveLength(10)
  })

  test("line counts hide what git did not report and a zero removal", () => {
    expect(lineCounts({ added: 12, removed: 3 })).toEqual({ added: "+12", removed: "−3" })
    expect(lineCounts({ added: 4, removed: 0 })).toEqual({ added: "+4", removed: "" })
    expect(lineCounts({})).toEqual({ added: "", removed: "" })
  })
})

describe("sidebar details", () => {
  test("a subagent tail line drops its clock and column padding", () => {
    expect(compactTailLine("10:50:41 tool      | -> terminal  ls -la")).toBe("tool -> terminal ls -la")
    expect(compactTailLine("plain text")).toBe("plain text")
  })

  test("a resized width stays in bounds and leaves the transcript its minimum", () => {
    expect(clampSidebarWidth(10, 200, 24, 60)).toBe(24)
    expect(clampSidebarWidth(90, 200, 24, 60)).toBe(60)
    expect(clampSidebarWidth(50, 100, 24, 60)).toBe(40)
  })
})
