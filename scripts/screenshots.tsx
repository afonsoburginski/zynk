/**
 * Renders README screenshots from the real UI with a scripted session (no Hermes, no model calls) and
 * writes them as SVG to docs/assets/ (welcome screen, a working session with the sidebar, the Git view). Usage: bun run scripts/screenshots.tsx
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { TextAttributes, type CapturedFrame } from "@opentui/core"
import type { RuntimeEventBody } from "../src/runtime/contracts/events"
import type { CommandEntry, SessionHandle, SubmitOutcome } from "../src/runtime/contracts/runtime"
import { VERSION } from "../src/app/version"
import { FakeRuntime } from "../tests/support/fake-runtime"

/** Between scripted events, so durations in the frame look like a real turn. */
const EVENT_GAP_MS = 350

/** Plays the script with pauses and reports a session like a real one. */
class DemoRuntime extends FakeRuntime {
  override async createSession(): Promise<SessionHandle> {
    return { id: "s1", info: { model: "claude-sonnet-5-5", cwd: "~/code/demo", branch: "main" }, history: [] }
  }
  /** Hermes commands Zynk runs, and the pack's skills, as the catalog lists them. */
  override async listCommands(): Promise<CommandEntry[]> {
    const command = (name: string, description: string): CommandEntry => ({
      name,
      description,
      category: "Session",
      source: "runtime",
    })
    const skill = (name: string): CommandEntry => ({
      name,
      description: "",
      category: "Skills",
      source: "skill",
    })
    return [
      command("/model", "Switch model"),
      command("/compress", "Compress the context"),
      command("/status", "Session status"),
      command("/usage", "Token usage"),
      command("/branch", "Fork the session"),
      command("/undo", "Undo the last turn"),
      command("/retry", "Retry the last turn"),
      ...["zynk-dev-method", "zynk-test-plan", "zynk-orchestration", "zynk-memory", "zynk-economy"].map(
        skill,
      ),
    ]
  }
  override async submit(_sid: string, text: string): Promise<SubmitOutcome> {
    this.submitted.push(text)
    const script: RuntimeEventBody[] = this.script
    void (async () => {
      for (const body of script) {
        await Bun.sleep(EVENT_GAP_MS)
        this.emit(body)
      }
    })()
    return "streaming"
  }
}
import { renderApp } from "../tests/support/harness"

const COLS = 150
const ROWS = 42
const CELL_W = 8.4
const CELL_H = 18
const PAD = 18
const TITLE_H = 30
const FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace"
const OUT = join(import.meta.dir, "..", "docs", "assets")

const hex = (rgba: { toInts(): [number, number, number, number] }) =>
  `#${rgba
    .toInts()
    .slice(0, 3)
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("")}`
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

function toSvg(frame: CapturedFrame, title: string): string {
  const width = frame.cols * CELL_W + PAD * 2
  const height = frame.rows * CELL_H + PAD * 2 + TITLE_H
  const base = frame.lines[0]?.spans[0] ? hex(frame.lines[0].spans[0].bg) : "#111111"
  const parts: string[] = []
  frame.lines.forEach((line, row) => {
    let col = 0
    const y = TITLE_H + PAD + row * CELL_H
    for (const span of line.spans) {
      const x = PAD + col * CELL_W
      const w = span.width * CELL_W
      const bg = hex(span.bg)
      if (bg !== base) parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${CELL_H}" fill="${bg}"/>`)
      const bold = span.attributes & TextAttributes.BOLD ? ' font-weight="700"' : ""
      const chars = [...span.text]
      // Each word sits at its own column, so the browser's whitespace handling cannot shift anything.
      // A span whose characters do not map one to one onto cells is drawn whole.
      const words =
        chars.length === span.width
          ? [...span.text.matchAll(/\S+/gu)].map((m) => ({
              text: m[0],
              at: [...span.text.slice(0, m.index)].length,
            }))
          : span.text.trim()
            ? [{ text: span.text, at: 0 }]
            : []
      for (const word of words) {
        const cells = chars.length === span.width ? [...word.text].length : span.width
        parts.push(
          `<text x="${x + word.at * CELL_W}" y="${y + CELL_H * 0.75}" fill="${hex(span.fg)}" textLength="${cells * CELL_W}" lengthAdjust="spacingAndGlyphs"${bold}>${esc(word.text)}</text>`,
        )
      }
      col += span.width
    }
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
<rect width="${width}" height="${height}" rx="10" fill="${base}"/>
<circle cx="20" cy="15" r="6" fill="#ff5f57"/><circle cx="40" cy="15" r="6" fill="#febc2e"/><circle cx="60" cy="15" r="6" fill="#28c840"/>
<text x="${width / 2}" y="20" fill="#8a8f98" font-family="${FONT}" font-size="12" text-anchor="middle">${esc(title)}</text>
<g font-family="${FONT}" font-size="14">
${parts.join("\n")}
</g>
</svg>
`
}

/** A small repository with committed files and uncommitted changes, so the views have something real. */
function fixtureRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "zynk-shot-"))
  const write = (path: string, text: string) => {
    mkdirSync(join(dir, path, ".."), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const git = (...args: string[]) =>
    Bun.spawnSync(
      [
        "git",
        "-c",
        "user.email=demo@zynk.dev",
        "-c",
        "user.name=demo",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      {
        cwd: dir,
      },
    )
  write(
    "src/session/store.ts",
    `export interface Session {\n  id: string\n  title: string\n}\n\nexport function rename(session: Session, title: string): Session {\n  return { ...session, title }\n}\n`,
  )
  write("src/session/api.ts", `import { rename } from "./store"\n\nexport const api = { rename }\n`)
  write("README.md", "# demo\n")
  git("init", "-q", "-b", "main")
  git("add", ".")
  git("commit", "-q", "-m", "init")
  write(
    "src/session/store.ts",
    `export interface Session {\n  id: string\n  title: string\n  /** When the session was last renamed. */\n  renamedAt?: number\n}\n\nexport function rename(session: Session, title: string, now = Date.now()): Session {\n  const trimmed = title.trim()\n  if (!trimmed) throw new Error("A session needs a title")\n  return { ...session, title: trimmed, renamedAt: now }\n}\n`,
  )
  write(
    "src/session/api.ts",
    `import { rename } from "./store"\n\nexport const api = { rename, version: 2 }\n`,
  )
  write("src/session/store.test.ts", `import { rename } from "./store"\n`)
  return dir
}

const settle = async (renderOnce: () => Promise<void>, ms: number) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    await Bun.sleep(40)
    await renderOnce()
  }
}

const repo = fixtureRepo()
try {
  const welcome = await renderApp(new DemoRuntime(), { width: COLS, height: 30, cwd: repo, version: VERSION })
  await settle(welcome.renderOnce, 900)
  writeFileSync(join(OUT, "zynk-welcome.svg"), toSvg(welcome.captureSpans(), "zynk"))
  welcome.renderer.destroy()

  const runtime = new DemoRuntime()
  runtime.script = [
    { type: "turn.start" },
    {
      type: "todo.update",
      todos: [
        { id: "1", content: "Read the session store", status: "completed" },
        { id: "2", content: "Validate titles on rename", status: "completed" },
        { id: "3", content: "Cover it with tests", status: "in_progress" },
      ],
    },
    { type: "tool.start", toolId: "t1", name: "read_file", preview: "src/session/store.ts" },
    {
      type: "tool.complete",
      toolId: "t1",
      name: "read_file",
      durationS: 0.1,
      summary: "9 lines",
      resultText: "export interface Session {\n  id: string\n  title: string\n}",
    },
    { type: "tool.start", toolId: "t2", name: "search_files", preview: "rename(" },
    {
      type: "tool.complete",
      toolId: "t2",
      name: "search_files",
      durationS: 0.2,
      summary: "2 matches",
      resultText:
        "src/session/api.ts:3  export const api = { rename }\nsrc/session/store.ts:6  export function rename(",
    },
    {
      type: "tool.start",
      toolId: "t3",
      name: "patch",
      preview: "src/session/store.ts",
      args: { path: "src/session/store.ts" },
    },
    {
      type: "tool.complete",
      toolId: "t3",
      name: "patch",
      durationS: 0.1,
      inlineDiff:
        '@@ -5,3 +5,6 @@\n export function rename(session: Session, title: string): Session {\n-  return { ...session, title }\n+  const trimmed = title.trim()\n+  if (!trimmed) throw new Error("A session needs a title")\n+  return { ...session, title: trimmed, renamedAt: now }\n }',
    },
    {
      type: "subagent.activity",
      subagentId: "sa1",
      goal: "Write tests for rename",
      running: true,
      toolName: "write_file",
    },
    { type: "subagent.activity", subagentId: "sa2", goal: "Check callers of rename", running: true },
    {
      type: "subagent.activity",
      subagentId: "sa2",
      goal: "Check callers of rename",
      running: false,
      status: "completed",
    },
    {
      type: "message.delta",
      text: "Renaming now **trims the title** and rejects an empty one, and records `renamedAt`.\n\nA subagent is writing the tests; the other one found a single caller in `api.ts`, already updated.",
    },
    {
      type: "message.complete",
      text: "Renaming now **trims the title** and rejects an empty one, and records `renamedAt`.\n\nA subagent is writing the tests; the other one found a single caller in `api.ts`, already updated.",
      status: "complete",
      usage: { contextPercent: 23, inputTokens: 48_200, outputTokens: 2_140, costUsd: 0.18 },
    },
  ]
  const main = await renderApp(runtime, {
    width: COLS,
    height: ROWS,
    cwd: repo,
    sidebar: { enabled: true },
    version: VERSION,
  })
  await settle(main.renderOnce, 300)
  await main.mockInput.typeText("Make rename reject empty titles and record when it happened")
  main.mockInput.pressEnter()
  await settle(main.renderOnce, 6500)
  main.mockInput.pressKey("o", { ctrl: true })
  await settle(main.renderOnce, 300)
  writeFileSync(join(OUT, "zynk-session.svg"), toSvg(main.captureSpans(), "zynk"))
  main.renderer.destroy()

  const gitView = await renderApp(new DemoRuntime(), { width: COLS, height: ROWS, cwd: repo })
  await settle(gitView.renderOnce, 300)
  gitView.mockInput.pressKey("g", { ctrl: true })
  await settle(gitView.renderOnce, 300)
  gitView.mockInput.pressArrow("down")
  await settle(gitView.renderOnce, 1200)
  writeFileSync(join(OUT, "zynk-git.svg"), toSvg(gitView.captureSpans(), "zynk · git"))
  gitView.renderer.destroy()
} finally {
  rmSync(repo, { recursive: true, force: true })
}
console.log(`wrote zynk-welcome.svg, zynk-session.svg and zynk-git.svg to ${OUT}`)
process.exit(0)
