import { afterEach, describe, expect, test } from "bun:test"
import { renderApp } from "../support/harness"
import { FakeRuntime } from "../support/fake-runtime"
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false

let dispose: (() => Promise<void>) | undefined
afterEach(async () => {
  await dispose?.().catch(() => {})
  dispose = undefined
})

async function setup(runtime = new FakeRuntime(), size = { width: 90, height: 24 }) {
  const t = await renderApp(runtime, size)
  dispose = t.dispose
  const until = async (pred: (f: string) => boolean, ms = 3000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      await t.renderOnce()
      const f = t.captureCharFrame()
      if (pred(f)) return f
      await Bun.sleep(20)
    }
    throw new Error(`Timed out. Last frame:\n${t.captureCharFrame()}`)
  }
  await until((f) => f.includes("agents in sync") && f.includes("test-model"))
  return { t, runtime, until }
}

describe("TUI", () => {
  test("empty state shows model, branch and hints", async () => {
    const { t, until } = await setup()
    const frame = await until((f) => f.includes("test-model"))
    expect(frame).toContain("main")
    expect(frame).toContain("ctrl+w workflow")
    expect(t.captureCharFrame()).toMatchSnapshot()
  })

  test("submits a prompt and renders streamed text, tool rows and final state", async () => {
    const runtime = new FakeRuntime()
    runtime.script = [
      { type: "turn.start" },
      { type: "tool.start", toolId: "t1", name: "read_file", preview: "src/auth.ts" },
      {
        type: "tool.complete",
        toolId: "t1",
        name: "read_file",
        durationS: 0.42,
        resultText: "export const x = 1",
      },
      { type: "message.delta", text: "The **auth** module " },
      { type: "message.delta", text: "exports one constant." },
      {
        type: "message.complete",
        text: "The **auth** module exports one constant.",
        status: "complete",
        usage: { contextPercent: 12 },
      },
    ]
    const { t, until } = await setup(runtime)
    await t.mockInput.typeText("explain auth")
    t.mockInput.pressEnter()
    const frame = await until((f) => f.includes("exports one constant") && f.includes("context 12%"))
    expect(runtime.submitted).toEqual(["explain auth"])
    expect(frame).toMatch(/✓ 1 action\s+1 read/)
    expect(frame).toMatch(/└ ✓ Read\s+src\/auth\.ts\s+420ms/)
    expect(frame).toMatch(/done\s+[\d.]+(ms|s)\s+·\s+1 action\s+·\s+context 12%/)
    expect(frame).not.toContain("**auth**")
    t.mockInput.pressKey("o", { ctrl: true })
    await until((f) => f.includes("export const x = 1"))
  })

  test("slash suggestions filter as you type and Enter runs app commands", async () => {
    const { t, until } = await setup()
    await t.mockInput.typeText("/the")
    await until((f) => f.includes("Switch color theme"))
    t.mockInput.pressEnter()
    await until((f) => f.includes("midnight") && f.includes("daylight"))
  })

  test("runtime commands go to the runtime and show output", async () => {
    const { t, runtime, until } = await setup()
    await t.mockInput.typeText("/model x")
    t.mockInput.pressEnter()
    await until((f) => f.includes("ran /model x"))
    expect(runtime.submitted).toEqual([])
  })

  test("approval requests default to deny and resolve with the chosen option", async () => {
    const { t, runtime, until } = await setup()
    const answer = runtime.requestHandler!({
      kind: "approval",
      requestId: "r1",
      sessionId: "s1",
      command: "rm -rf build",
      description: "Delete build output",
      choices: ["once", "session", "deny"],
    })
    await until((f) => f.includes("rm -rf build") && f.includes("Deny (n)"))
    t.mockInput.pressEnter()
    expect(await answer).toEqual({ kind: "approval", choice: "deny" })
  })

  test("approval accepts the allow-once shortcut", async () => {
    const { t, runtime, until } = await setup()
    const answer = runtime.requestHandler!({
      kind: "approval",
      requestId: "r2",
      sessionId: "s1",
      command: "bun test",
      description: "",
      choices: ["once", "deny"],
    })
    await until((f) => f.includes("bun test"))
    t.mockInput.pressKey("y")
    expect(await answer).toEqual({ kind: "approval", choice: "once" })
  })

  test("escape interrupts a running turn", async () => {
    const runtime = new FakeRuntime()
    runtime.script = [{ type: "turn.start" }, { type: "message.delta", text: "working" }]
    const { t, until } = await setup(runtime)
    await t.mockInput.typeText("long task")
    t.mockInput.pressEnter()
    await until((f) => f.includes("esc to interrupt"))
    t.mockInput.pressEscape()
    await Bun.sleep(30)
    expect(runtime.interrupted).toBe(1)
  })

  test("session picker lists and resumes stored sessions", async () => {
    const { t, until } = await setup()
    t.mockInput.pressKey("r", { ctrl: true })
    await until((f) => f.includes("Earlier session"))
    t.mockInput.pressEnter()
    await until((f) => f.includes("earlier question") && !f.includes("Resume session"))
  })

  test("layout holds at a narrow 60x18 terminal", async () => {
    const { t, until } = await setup(new FakeRuntime(), { width: 60, height: 18 })
    const frame = await until((f) => f.includes("test-model"))
    for (const line of frame.split("\n")) expect(line.length).toBeLessThanOrEqual(60)
    expect(t.captureCharFrame()).toContain("/ commands")
    expect(frame).not.toContain("tip ")
  })
})
