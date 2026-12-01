import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { renderApp } from "../support/harness"
import { FakeRuntime } from "../support/fake-runtime"
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false

let dispose: (() => Promise<void>) | undefined
afterEach(async () => {
  await dispose?.().catch(() => {})
  dispose = undefined
})

async function setup(
  runtime = new FakeRuntime(),
  size = { width: 90, height: 24 },
  options: Omit<NonNullable<Parameters<typeof renderApp>[1]>, "width" | "height"> = {},
) {
  const t = await renderApp(runtime, { ...size, ...options })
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
    await until((f) => f.includes("esc stop"))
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

describe("sidebar", () => {
  const WIDE = { width: 140, height: 36 }
  const projects: string[] = []
  afterEach(() => {
    for (const dir of projects.splice(0)) rmSync(dir, { recursive: true, force: true })
  })
  const project = () => {
    const dir = mkdtempSync(join(tmpdir(), "zynk-sidebar-ui-"))
    projects.push(dir)
    mkdirSync(join(dir, "src"))
    writeFileSync(join(dir, "src", "app.ts"), "")
    writeFileSync(join(dir, "README.md"), "")
    return dir
  }

  test("is off by default: no sidebar at any width, and the empty frame is unchanged", async () => {
    const { until } = await setup(new FakeRuntime(), WIDE)
    const frame = await until((f) => f.includes("test-model"))
    expect(frame).not.toContain("METRICS")
    expect(frame).not.toContain("PROCESSES")
  })

  test("enabled: metrics, file tree, process tree and links render beside the transcript", async () => {
    const child = Bun.spawn(["sleep", "30"], { stdout: "ignore", stderr: "ignore" })
    try {
      const runtime = new FakeRuntime()
      runtime.pid = process.pid
      const { until } = await setup(runtime, WIDE, { cwd: project(), sidebar: { enabled: true } })
      const frame = await until(
        (f) => f.includes("README.md") && f.includes("sleep 30") && f.includes("workflow"),
      )
      for (const title of ["METRICS", "FILES", "PROCESSES"]) expect(frame).toContain(title)
      // Nothing was reported yet: absent values are dashes, never zeros.
      expect(frame).toMatch(/context\s+–/)
      expect(frame).toMatch(/tokens\s+–/)
      expect(frame).toMatch(/cost\s+–/)
      expect(frame).toMatch(/plan\s+–/)
      expect(frame).toMatch(/qa\s+–/)
      // Counts Zynk derives itself are real zeros (tiles: turns, tools, agents, session); agents is unknown.
      expect(frame).toMatch(/turns\s+tools\s+agents\s+session/)
      expect(frame).toMatch(/\b0\s+0\s+–\s+(\d+s|–)/)
      expect(frame).toMatch(/src\//)
      // One row per process: command, then CPU and resident memory columns.
      expect(frame).toMatch(/sleep 30\s+\d+%\s+\d+(\.\d)?[KMG]/)
      // The view shortcuts are a dock of key chips.
      expect(frame).toMatch(/w\s+workflow\s+g\s+git\s+q\s+qa/)
      for (const line of frame.split("\n")) expect(line.length).toBeLessThanOrEqual(WIDE.width)
    } finally {
      child.kill()
    }
  })

  test("metrics follow the runtime: usage, tool states and turns", async () => {
    const runtime = new FakeRuntime()
    runtime.script = [
      { type: "turn.start" },
      { type: "tool.start", toolId: "t1", name: "read_file", preview: "src/a.ts" },
      { type: "tool.complete", toolId: "t1", name: "read_file", durationS: 0.1 },
      { type: "message.delta", text: "done" },
      {
        type: "message.complete",
        text: "done",
        status: "complete",
        usage: { contextPercent: 12, inputTokens: 1200, outputTokens: 340 },
      },
    ]
    const { t, until } = await setup(runtime, WIDE, { cwd: project(), sidebar: { enabled: true } })
    await t.mockInput.typeText("go")
    t.mockInput.pressEnter()
    const frame = await until((f) => /context\s+[━─]+\s+12%/.test(f))
    expect(frame).toMatch(/tokens\s+↑ 1\.2k\s+↓ 340/)
    // One turn, one finished tool, agents not reported.
    expect(frame).toMatch(/\b1\s+1\s+–\s/)
    expect(frame).toMatch(/turns\s+tools\s+agents/)
    // The runtime never reported a cost, so none is shown.
    expect(frame).toMatch(/cost\s+–/)
  })

  test("ctrl+b shows and hides it and asks to persist each change", async () => {
    const saved: boolean[] = []
    const { t, until } = await setup(new FakeRuntime(), WIDE, {
      cwd: project(),
      onSidebarChange: (s) => saved.push(s.enabled),
    })
    t.mockInput.pressKey("b", { ctrl: true })
    await until((f) => f.includes("METRICS") && f.includes("README.md"))
    t.mockInput.pressKey("b", { ctrl: true })
    await until((f) => !f.includes("METRICS"))
    expect(saved).toEqual([true, false])
  })

  test("/sidebar on and off use the same switch", async () => {
    const saved: boolean[] = []
    const { t, until } = await setup(new FakeRuntime(), WIDE, {
      cwd: project(),
      onSidebarChange: (s) => saved.push(s.enabled),
    })
    await t.mockInput.typeText("/sidebar on")
    t.mockInput.pressEnter()
    await until((f) => f.includes("METRICS"))
    await t.mockInput.typeText("/sidebar off")
    t.mockInput.pressEnter()
    await until((f) => !f.includes("METRICS"))
    expect(saved).toEqual([true, false])
  })

  test("steps aside when the terminal is too narrow and says how wide it needs to be", async () => {
    const { t, until } = await setup(
      new FakeRuntime(),
      { width: 90, height: 24 },
      { sidebar: { enabled: true } },
    )
    const frame = await until((f) => f.includes("test-model"))
    expect(frame).not.toContain("METRICS")
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("needs 102 columns"))
  })

  test("ctrl+l focuses it, tab picks a section, enter on a file puts @path in the composer, esc returns", async () => {
    const runtime = new FakeRuntime()
    const { t, until } = await setup(runtime, WIDE, { cwd: project(), sidebar: { enabled: true } })
    await until((f) => f.includes("README.md"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab section"))
    t.mockInput.pressTab()
    await until((f) => f.includes("› ▾ FILES"))
    t.mockInput.pressArrow("down")
    await until((f) => /▎\s+README\.md/.test(f))
    t.mockInput.pressEnter()
    await until((f) => f.includes("@README.md") && f.includes("ctrl+l focus"))
    await t.mockInput.typeText("explain")
    t.mockInput.pressEnter()
    await until(() => runtime.submitted.length === 1)
    expect(runtime.submitted).toEqual(["@README.md explain"])
  })

  test("c folds the focused section to its header and remembers it", async () => {
    const saved: string[][] = []
    const { t, until } = await setup(new FakeRuntime(), WIDE, {
      cwd: project(),
      sidebar: { enabled: true },
      onSidebarChange: (s) => saved.push(s.collapsed),
    })
    await until((f) => f.includes("README.md"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab section"))
    t.mockInput.pressTab()
    await until((f) => f.includes("› ▾ FILES"))
    t.mockInput.pressKey("c")
    await until((f) => f.includes("› ▸ FILES") && !f.includes("README.md"))
    t.mockInput.pressKey("c")
    await until((f) => f.includes("› ▾ FILES") && f.includes("README.md"))
    expect(saved).toEqual([["files"], []])
  })

  test("esc leaves the sidebar without interrupting a running turn", async () => {
    const runtime = new FakeRuntime()
    runtime.script = [{ type: "turn.start" }, { type: "message.delta", text: "working" }]
    const { t, until } = await setup(runtime, WIDE, { cwd: project(), sidebar: { enabled: true } })
    await t.mockInput.typeText("long task")
    t.mockInput.pressEnter()
    await until((f) => f.includes("esc stop"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab section"))
    t.mockInput.pressEscape()
    await until((f) => f.includes("ctrl+l focus"))
    await Bun.sleep(30)
    expect(runtime.interrupted).toBe(0)
  })

  test("links open the existing views", async () => {
    const { t, until } = await setup(new FakeRuntime(), WIDE, { cwd: project(), sidebar: { enabled: true } })
    await until((f) => f.includes("workflow"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab section"))
    await t.mockInput.typeText("w")
    await until((f) => f.includes("pgup/pgdn scroll"))
  })

  test("the file tree reloads when a tool call finishes", async () => {
    const dir = project()
    const runtime = new FakeRuntime()
    runtime.script = [
      { type: "turn.start" },
      { type: "tool.start", toolId: "w1", name: "write_file", preview: "output.bin" },
      { type: "tool.complete", toolId: "w1", name: "write_file", durationS: 0.1 },
      { type: "message.complete", text: "", status: "complete" },
    ]
    const { t, until } = await setup(runtime, WIDE, { cwd: dir, sidebar: { enabled: true } })
    const before = await until((f) => f.includes("README.md"))
    expect(before).not.toContain("created.txt")
    writeFileSync(join(dir, "created.txt"), "")
    await t.mockInput.typeText("write it")
    t.mockInput.pressEnter()
    await until((f) => f.includes("created.txt") && /\b1\s+1\s+–\s/.test(f), 6000)
  })
})
