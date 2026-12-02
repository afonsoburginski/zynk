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

  test("ctrl+r opens the history panel, which resumes a stored session, and hides it again", async () => {
    const { t, until } = await setup(new FakeRuntime(), { width: 120, height: 24 })
    t.mockInput.pressKey("r", { ctrl: true })
    await until((f) => f.includes("HISTORY") && f.includes("Earlier session"))
    // The first row is the group header; the session sits under it.
    t.mockInput.pressArrow("down")
    await until((f) => f.includes("▎  Earlier session"))
    t.mockInput.pressKey("r")
    await until((f) => f.includes("earlier question"))
    t.mockInput.pressKey("r", { ctrl: true })
    await until((f) => !f.includes("HISTORY"))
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
  /** A repository with one commit and one uncommitted file, `notes.md`. */
  const project = () => {
    const dir = mkdtempSync(join(tmpdir(), "zynk-sidebar-ui-"))
    projects.push(dir)
    mkdirSync(join(dir, "src"))
    writeFileSync(join(dir, "src", "app.ts"), "")
    writeFileSync(join(dir, "README.md"), "")
    const git = (...args: string[]) =>
      Bun.spawnSync(
        ["git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args],
        {
          cwd: dir,
        },
      )
    git("init", "-q")
    git("add", ".")
    git("commit", "-q", "-m", "init")
    writeFileSync(join(dir, "notes.md"), "draft\n")
    return dir
  }

  test("is off by default: no sidebar at any width, and the empty frame is unchanged", async () => {
    const { until } = await setup(new FakeRuntime(), WIDE)
    const frame = await until((f) => f.includes("test-model"))
    expect(frame).not.toContain("ACTIVITY")
    expect(frame).not.toContain("CHANGES")
  })

  test("enabled: activity, changes, session and links render beside the transcript", async () => {
    const { until } = await setup(new FakeRuntime(), WIDE, { cwd: project(), sidebar: { enabled: true } })
    const frame = await until((f) => f.includes("notes.md") && f.includes("workflow"))
    for (const title of ["ACTIVITY", "CHANGES", "SESSION"]) expect(frame).toContain(title)
    expect(frame).toContain("Nothing has run yet")
    expect(frame).toMatch(/CHANGES ─+ 1 file/)
    expect(frame).toMatch(/\?\s+notes\.md/)
    expect(frame).toMatch(/⎇ (main|master)/)
    // Nothing was reported yet: absent values are dashes, never zeros.
    expect(frame).toMatch(/context\s+–/)
    expect(frame).toMatch(/tokens\s+–/)
    expect(frame).toMatch(/plan\s+–/)
    // Counts Zynk derives itself are real zeros.
    expect(frame).toContain("0 turns · 0 tools")
    expect(frame).toMatch(/w\s+workflow\s+g\s+git\s+q\s+qa/)
    for (const line of frame.split("\n")) expect(line.length).toBeLessThanOrEqual(WIDE.width)
  })

  test("session figures follow the runtime: usage, tools and turns", async () => {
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
    expect(frame).toContain("1 turn · 1 tool")
    // The turn just ended: activity marks it finished before the all-done line takes over.
    expect(frame).toMatch(/✓ Turn finished/)
  })

  test("a subagent that outlives its turn stays in activity until it completes", async () => {
    const runtime = new FakeRuntime()
    runtime.script = [
      { type: "turn.start" },
      {
        type: "subagent.activity",
        subagentId: "sa1",
        goal: "review the adapter",
        running: true,
        toolName: "read_file",
      },
      { type: "message.complete", text: "dispatched", status: "complete" },
    ]
    const { t, until } = await setup(runtime, WIDE, { cwd: project(), sidebar: { enabled: true } })
    await t.mockInput.typeText("delegate")
    t.mockInput.pressEnter()
    await until((f) => /ACTIVITY ─+ 1 running/.test(f) && f.includes("review the adapter · read_file"))
    runtime.emit({
      type: "subagent.activity",
      subagentId: "sa1",
      goal: "review the adapter",
      running: false,
      status: "completed",
    })
    await until((f) => /ACTIVITY ─+ idle/.test(f))
  })

  test("ctrl+b shows and hides it and asks to persist each change", async () => {
    const saved: boolean[] = []
    const { t, until } = await setup(new FakeRuntime(), WIDE, {
      cwd: project(),
      onSidebarChange: (s) => saved.push(s.enabled),
    })
    t.mockInput.pressKey("b", { ctrl: true })
    await until((f) => f.includes("SESSION") && f.includes("notes.md"))
    t.mockInput.pressKey("b", { ctrl: true })
    await until((f) => !f.includes("SESSION"))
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
    await until((f) => f.includes("SESSION"))
    await t.mockInput.typeText("/sidebar off")
    t.mockInput.pressEnter()
    await until((f) => !f.includes("SESSION"))
    expect(saved).toEqual([true, false])
  })

  test("steps aside when the terminal is too narrow and says how wide it needs to be", async () => {
    const { t, until } = await setup(
      new FakeRuntime(),
      { width: 90, height: 24 },
      { sidebar: { enabled: true } },
    )
    const frame = await until((f) => f.includes("test-model"))
    expect(frame).not.toContain("ACTIVITY")
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("needs 102 columns"))
  })

  test("ctrl+l focuses it, tab picks changes, a puts @path in the composer, esc returns", async () => {
    const runtime = new FakeRuntime()
    const { t, until } = await setup(runtime, WIDE, { cwd: project(), sidebar: { enabled: true } })
    await until((f) => f.includes("notes.md"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab next"))
    t.mockInput.pressTab()
    await until((f) => f.includes("› ▾ CHANGES") && f.includes("enter diff"))
    await t.mockInput.typeText("a")
    await until((f) => f.includes("@notes.md") && f.includes("ctrl+l focus"))
    await t.mockInput.typeText("explain")
    t.mockInput.pressEnter()
    await until(() => runtime.submitted.length === 1)
    expect(runtime.submitted).toEqual(["@notes.md explain"])
  })

  test("enter on a changed file opens the git view", async () => {
    const { t, until } = await setup(new FakeRuntime(), WIDE, { cwd: project(), sidebar: { enabled: true } })
    await until((f) => f.includes("notes.md"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab next"))
    t.mockInput.pressTab()
    await until((f) => f.includes("› ▾ CHANGES"))
    t.mockInput.pressEnter()
    await until((f) => f.includes("draft"))
  })

  test("t swaps the changes for the full file tree and p swaps activity for the OS processes", async () => {
    const child = Bun.spawn(["sleep", "30"], { stdout: "ignore", stderr: "ignore" })
    try {
      const runtime = new FakeRuntime()
      runtime.pid = process.pid
      const { t, until } = await setup(runtime, WIDE, { cwd: project(), sidebar: { enabled: true } })
      await until((f) => f.includes("notes.md"))
      t.mockInput.pressKey("l", { ctrl: true })
      await until((f) => f.includes("› ▾ ACTIVITY"))
      await t.mockInput.typeText("p")
      await until((f) => f.includes("PROCESSES") && /sleep 30\s+\d+%\s+\d+(\.\d)?[KMG]/.test(f))
      await t.mockInput.typeText("p")
      await until((f) => f.includes("› ▾ ACTIVITY"))
      t.mockInput.pressTab()
      await until((f) => f.includes("› ▾ CHANGES"))
      await t.mockInput.typeText("t")
      await until((f) => f.includes("FILES") && f.includes("README.md") && f.includes("src/"))
    } finally {
      child.kill()
    }
  })

  test("c folds the focused section to its header and remembers it", async () => {
    const saved: string[][] = []
    const { t, until } = await setup(new FakeRuntime(), WIDE, {
      cwd: project(),
      sidebar: { enabled: true },
      onSidebarChange: (s) => saved.push(s.collapsed),
    })
    await until((f) => f.includes("notes.md"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab next"))
    t.mockInput.pressTab()
    await until((f) => f.includes("› ▾ CHANGES"))
    t.mockInput.pressKey("c")
    await until((f) => f.includes("› ▸ CHANGES") && !f.includes("notes.md"))
    t.mockInput.pressKey("c")
    await until((f) => f.includes("› ▾ CHANGES") && f.includes("notes.md"))
    expect(saved).toEqual([["changes"], []])
  })

  test("] and [ change the width and save it", async () => {
    const widths: number[] = []
    const { t, until } = await setup(new FakeRuntime(), WIDE, {
      cwd: project(),
      sidebar: { enabled: true },
      onSidebarChange: (s) => widths.push(s.width),
    })
    await until((f) => f.includes("notes.md"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab next"))
    await t.mockInput.typeText("]")
    await until(() => widths.length === 1)
    await t.mockInput.typeText("[")
    await t.mockInput.typeText("[")
    await until(() => widths.length === 3)
    expect(widths).toEqual([44, 42, 40])
  })

  test("esc leaves the sidebar without interrupting a running turn", async () => {
    const runtime = new FakeRuntime()
    runtime.script = [{ type: "turn.start" }, { type: "message.delta", text: "working" }]
    const { t, until } = await setup(runtime, WIDE, { cwd: project(), sidebar: { enabled: true } })
    await t.mockInput.typeText("long task")
    t.mockInput.pressEnter()
    await until((f) => f.includes("esc stop"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab next"))
    t.mockInput.pressEscape()
    await until((f) => f.includes("ctrl+l focus"))
    await Bun.sleep(30)
    expect(runtime.interrupted).toBe(0)
  })

  test("links open the existing views", async () => {
    const { t, until } = await setup(new FakeRuntime(), WIDE, { cwd: project(), sidebar: { enabled: true } })
    await until((f) => f.includes("workflow"))
    t.mockInput.pressKey("l", { ctrl: true })
    await until((f) => f.includes("tab next"))
    await t.mockInput.typeText("w")
    await until((f) => f.includes("pgup/pgdn scroll"))
  })

  test("the changes reload when a tool call finishes", async () => {
    const dir = project()
    const runtime = new FakeRuntime()
    runtime.script = [
      { type: "turn.start" },
      { type: "tool.start", toolId: "w1", name: "write_file", preview: "output.bin" },
      { type: "tool.complete", toolId: "w1", name: "write_file", durationS: 0.1 },
      { type: "message.complete", text: "", status: "complete" },
    ]
    const { t, until } = await setup(runtime, WIDE, { cwd: dir, sidebar: { enabled: true } })
    const before = await until((f) => f.includes("notes.md"))
    expect(before).not.toContain("created.txt")
    writeFileSync(join(dir, "created.txt"), "")
    await t.mockInput.typeText("write it")
    t.mockInput.pressEnter()
    await until((f) => f.includes("created.txt") && f.includes("1 turn · 1 tool"), 6000)
  })
})
