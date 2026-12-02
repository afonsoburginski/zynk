import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveSlash } from "../../src/features/commands/registry"
import {
  conversationReducer,
  initialConversation,
  type ConversationState,
} from "../../src/features/conversation/store"
import type { FileChange } from "../../src/features/git/git"
import {
  buildFileTree,
  dirsWithChanges,
  flattenTree,
  mentionFor,
  parentPath,
  statusOfChange,
  statusesFromChanges,
  type FileStatus,
} from "../../src/features/sidebar/file-tree"
import { MAX_WALK_DEPTH, loadFileSnapshot } from "../../src/features/sidebar/files"
import {
  MIN_TRANSCRIPT_COLUMNS,
  allocateRows,
  clipText,
  sidebarFits,
  windowStart,
  type SectionRequest,
} from "../../src/features/sidebar/layout"
import { linksFor } from "../../src/features/sidebar/links"
import {
  ABSENT_VALUE,
  CONTEXT_CRITICAL_PERCENT,
  CONTEXT_WARN_PERCENT,
  contextTone,
  deriveMetrics,
  formatElapsed,
  sessionElapsedSeconds,
} from "../../src/features/sidebar/metrics"
import {
  PS_ARGV,
  buildProcessTree,
  flattenProcessTree,
  formatRss,
  loadProcessTree,
  parseElapsed,
  parsePs,
  type ProcessRow,
} from "../../src/features/sidebar/processes"
import {
  compactCommand,
  countStatuses,
  formatClock,
  formatCostUsd,
  meterCells,
  splitColumns,
} from "../../src/features/sidebar/visual"
import { gatewayPid } from "../../src/runtime/adapters/hermes/ws-channel"
import type { QaRun } from "../../src/features/qa/runner"
import { ConfigSchema, loadConfig } from "../../src/infrastructure/configuration/config"
import type { RuntimeEvent, RuntimeEventBody } from "../../src/runtime/contracts/events"

const tempDirs: string[] = []
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "zynk-sidebar-"))
  tempDirs.push(dir)
  return dir
}
const write = (root: string, files: Record<string, string>) => {
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(root, name, ".."), { recursive: true })
    writeFileSync(join(root, name), body)
  }
}
afterAll(() => {
  for (const dir of tempDirs) Bun.spawnSync(["rm", "-rf", dir])
})

let seq = 0
const ev = (body: RuntimeEventBody): RuntimeEvent =>
  ({ ...body, sessionId: "s1", seq: ++seq, at: 1000 + seq, origin: "runtime" }) as RuntimeEvent

function session(events: RuntimeEventBody[] = [], prompts = 1): ConversationState {
  let state = conversationReducer(initialConversation, {
    type: "session.loaded",
    sessionId: "s1",
    info: {},
    history: [],
  })
  for (let i = 0; i < prompts; i++) state = conversationReducer(state, { type: "user.submit", text: "hi" })
  for (const body of events) state = conversationReducer(state, { type: "runtime", event: ev(body) })
  return state
}

describe("sidebar config", () => {
  test("is off by default with every section in order and a sane width", () => {
    expect(ConfigSchema.parse({}).sidebar).toEqual({
      enabled: false,
      width: 42,
      sections: ["activity", "changes", "session", "links"],
      collapsed: [],
    })
  })

  test("reads the section names saved before the redesign", () => {
    const parsed = ConfigSchema.parse({
      sidebar: { sections: ["metrics", "files", "processes", "links"], collapsed: ["files"] },
    })
    // The old default order becomes today's default order.
    expect(parsed.sidebar.sections).toEqual(["activity", "changes", "session", "links"])
    expect(parsed.sidebar.collapsed).toEqual(["changes"])
  })

  test("a saved config naming the history section, now its own panel, still loads", () => {
    const parsed = ConfigSchema.parse({ sidebar: { sections: ["activity", "history", "links"], collapsed: ["history"] } })
    expect(parsed.sidebar.sections).toEqual(["activity", "links"])
    expect(parsed.sidebar.collapsed).toEqual([])
  })

  test("remembers folded sections once each", () => {
    const parsed = ConfigSchema.parse({ sidebar: { collapsed: ["changes", "changes", "activity"] } })
    expect(parsed.sidebar.collapsed).toEqual(["changes", "activity"])
    expect(() => ConfigSchema.parse({ sidebar: { collapsed: ["tree"] } })).toThrow()
  })

  test("a partial block keeps the other defaults and the section order the user wrote", () => {
    const parsed = ConfigSchema.parse({ sidebar: { enabled: true, sections: ["links", "changes", "links"] } })
    expect(parsed.sidebar).toEqual({
      enabled: true,
      width: 42,
      sections: ["links", "changes"],
      collapsed: [],
    })
  })

  test("rejects an out-of-range width, an unknown section and an empty list", () => {
    for (const sidebar of [{ width: 5 }, { width: 200 }, { sections: ["tree"] }, { sections: [] }]) {
      expect(ConfigSchema.safeParse({ sidebar }).success).toBe(false)
    }
  })

  test("an invalid sidebar block falls back to the defaults with a warning", () => {
    const file = join(tempDir(), "config.json")
    writeFileSync(file, JSON.stringify({ sidebar: { width: 1 } }))
    const loaded = loadConfig(file)
    expect(loaded.config.sidebar.enabled).toBe(false)
    expect(loaded.warnings[0]).toContain("sidebar.width")
  })
})

describe("/sidebar command", () => {
  test("resolves as an app command with its alias and keeps its argument", () => {
    expect(resolveSlash("/sidebar off")).toMatchObject({
      scope: "app",
      command: { id: "sidebar" },
      args: "off",
    })
    expect(resolveSlash("/panel")).toMatchObject({ scope: "app", command: { id: "sidebar" } })
  })
})

describe("sidebar layout", () => {
  test("hides when the transcript would drop below its minimum", () => {
    expect(sidebarFits(MIN_TRANSCRIPT_COLUMNS + 34, 34)).toBe(true)
    expect(sidebarFits(MIN_TRANSCRIPT_COLUMNS + 34 - 1, 34)).toBe(false)
  })

  const request = (id: SectionRequest["id"], min: number, want: number): SectionRequest => ({ id, min, want })

  test("fixed sections take their wanted rows first and the file tree takes the rest", () => {
    const rows = allocateRows(40, [
      request("session", 3, 10),
      request("changes", 6, Infinity),
      request("activity", 3, 7),
      request("links", 5, 5),
    ])
    expect(rows.get("session")).toBe(10)
    expect(rows.get("activity")).toBe(7)
    expect(rows.get("links")).toBe(5)
    // 40 rows minus 22 for the three fixed sections minus 3 gaps.
    expect(rows.get("changes")).toBe(15)
  })

  test("sections that cannot fit even at their minimum are dropped from the end", () => {
    const rows = allocateRows(15, [
      request("session", 3, 10),
      request("changes", 6, Infinity),
      request("activity", 3, 7),
      request("links", 5, 5),
    ])
    expect([...rows.keys()]).toEqual(["session", "changes", "activity"])
    expect([...rows.values()].reduce((a, b) => a + b, 0) + 2).toBeLessThanOrEqual(15)
  })

  test("always keeps the first section even in a tiny terminal", () => {
    expect([...allocateRows(2, [request("changes", 6, Infinity)]).entries()]).toEqual([["changes", 6]])
  })

  test("windowStart keeps the cursor in view and clamps at both ends", () => {
    expect(windowStart(5, 4, 10)).toBe(0)
    expect(windowStart(100, 0, 10)).toBe(0)
    expect(windowStart(100, 50, 10)).toBe(45)
    expect(windowStart(100, 99, 10)).toBe(90)
  })

  test("clipText cuts with an ellipsis and keeps indentation", () => {
    expect(clipText("    deep", 20)).toBe("    deep")
    expect(clipText("abcdefghij", 5)).toBe("abcd…")
    expect(clipText("abc", 0)).toBe("")
  })
})

describe("deriveMetrics", () => {
  test("a fresh session reports nothing it was not told: absent values stay undefined, counts are real zeros", () => {
    const m = deriveMetrics(session([], 0))
    expect(m).toMatchObject({ turns: 0, tools: { running: 0, done: 0, unfinished: 0 } })
    for (const field of [
      "contextPercent",
      "contextUsed",
      "contextMax",
      "inputTokens",
      "outputTokens",
      "costUsd",
      "subagentsRunning",
      "plan",
      "qa",
    ] as const) {
      expect(m[field]).toBeUndefined()
    }
    expect(ABSENT_VALUE).toBe("–")
  })

  test("takes usage exactly as the runtime reported it, including a reported zero cost", () => {
    const m = deriveMetrics(
      session([
        {
          type: "usage",
          usage: {
            inputTokens: 1200,
            outputTokens: 340,
            contextPercent: 12,
            contextUsed: 24_000,
            contextMax: 200_000,
            costUsd: 0,
          },
        },
      ]),
    )
    expect(m).toMatchObject({
      inputTokens: 1200,
      outputTokens: 340,
      contextPercent: 12,
      contextUsed: 24_000,
      contextMax: 200_000,
      costUsd: 0,
    })
  })

  test("partial usage leaves the unreported side absent", () => {
    const m = deriveMetrics(session([{ type: "usage", usage: { outputTokens: 50 } }]))
    expect(m.outputTokens).toBe(50)
    expect(m.inputTokens).toBeUndefined()
    expect(m.costUsd).toBeUndefined()
  })

  test("counts tool calls by the states the runtime produced, and prompts as turns", () => {
    const m = deriveMetrics(
      session(
        [
          { type: "tool.start", toolId: "a", name: "read_file" },
          { type: "tool.complete", toolId: "a", name: "read_file" },
          { type: "tool.start", toolId: "b", name: "terminal" },
          { type: "tool.complete", toolId: "b", name: "terminal" },
          { type: "tool.start", toolId: "c", name: "terminal" },
          { type: "tool.start", toolId: "d", name: "grep" },
          { type: "message.complete", text: "", status: "interrupted" },
          { type: "tool.start", toolId: "e", name: "terminal" },
        ],
        2,
      ),
    )
    expect(m.turns).toBe(2)
    // c and d never completed before the turn ended: unfinished, not done and not failed.
    expect(m.tools).toEqual({ running: 1, done: 2, unfinished: 2 })
  })

  test("plan progress and running subagents come from their own sources", () => {
    const state = session([
      {
        type: "todo.update",
        todos: [
          { id: "1", content: "a", status: "completed" },
          { id: "2", content: "b", status: "in_progress" },
          { id: "3", content: "c", status: "pending" },
        ],
      },
    ])
    expect(deriveMetrics(state).plan).toEqual({ done: 1, total: 3 })
    expect(deriveMetrics(state).subagentsRunning).toBeUndefined()
    expect(deriveMetrics(state, { subagentsTracked: true }).subagentsRunning).toBe(0)
    const child = (subagentId: string, running: boolean): RuntimeEventBody => ({
      type: "subagent.activity",
      subagentId,
      goal: subagentId,
      running,
    })
    const busy = session([child("x", true), child("y", true), child("z", true), child("z", false)])
    expect(deriveMetrics(busy).subagentsRunning).toBe(2)
  })

  test("summarises the last QA run without counting skipped gates", () => {
    const gate = (id: string) => ({ id, name: id, command: [id], cwd: "/" })
    const run = (statuses: QaRun["results"][number]["status"][], done: boolean): QaRun => ({
      id: "r",
      evidenceDir: "/e",
      done,
      results: statuses.map((status, i) => ({ gate: gate(`g${i}`), status, tail: [] })),
    })
    expect(deriveMetrics(session(), { qa: run(["passed", "failed", "skipped", "passed"], true) }).qa).toEqual(
      {
        ran: 3,
        passed: 2,
        failed: 1,
        active: false,
      },
    )
    expect(deriveMetrics(session(), { qa: run(["passed", "running", "pending"], false) }).qa).toMatchObject({
      passed: 1,
      active: true,
    })
    expect(deriveMetrics(session(), { qa: null }).qa).toBeUndefined()
  })

  test("session clock is undefined without a session and never negative", () => {
    expect(sessionElapsedSeconds(undefined, 5000)).toBeUndefined()
    expect(sessionElapsedSeconds(1000, 66_500)).toBe(65)
    expect(sessionElapsedSeconds(9000, 1000)).toBe(0)
  })

  test("formats time, cost and context tone", () => {
    expect([42, 65, 3725].map(formatElapsed)).toEqual(["42s", "1m 05s", "1h 02m"])
    expect([0, 0.004, 0.0123, 0.5, 2.5].map(formatCostUsd)).toEqual([
      "$0.00",
      "<$0.01",
      "$0.01",
      "$0.50",
      "$2.50",
    ])
    expect(contextTone(CONTEXT_WARN_PERCENT - 1)).toBe("muted")
    expect(contextTone(CONTEXT_WARN_PERCENT)).toBe("warning")
    expect(contextTone(CONTEXT_CRITICAL_PERCENT)).toBe("error")
  })
})

describe("file tree", () => {
  const change = (
    path: string,
    staged: string,
    unstaged: string,
    extra: Partial<FileChange> = {},
  ): FileChange => ({
    path,
    staged,
    unstaged,
    untracked: false,
    conflicted: false,
    ...extra,
  })

  test("maps git status entries to one status", () => {
    expect(statusOfChange(change("a", ".", "M"))).toBe("modified")
    expect(statusOfChange(change("a", "A", "."))).toBe("added")
    expect(statusOfChange(change("a", "A", "M"))).toBe("added")
    expect(statusOfChange(change("a", ".", "D"))).toBe("deleted")
    expect(statusOfChange(change("a", "R", "."))).toBe("modified")
    expect(statusOfChange(change("a", ".", "?", { untracked: true }))).toBe("untracked")
    expect(statusOfChange(change("a", "U", "U", { conflicted: true }))).toBe("conflicted")
  })

  test("re-roots repository paths to the session directory and drops files outside it", () => {
    const statuses = statusesFromChanges(
      [change("pkg/src/a.ts", ".", "M"), change("pkg/b.ts", "A", "."), change("other/c.ts", ".", "M")],
      "pkg/",
    )
    expect([...statuses.entries()]).toEqual([
      ["src/a.ts", "modified"],
      ["b.ts", "added"],
    ])
    expect(statusesFromChanges([change("a.ts", ".", "M")], "").get("a.ts")).toBe("modified")
  })

  test("builds a sorted tree: directories first, then files, with changed counts rolled up", () => {
    const statuses = new Map<string, FileStatus>([
      ["src/b.ts", "modified"],
      ["src/deep/c.ts", "untracked"],
    ])
    const tree = buildFileTree(["z.md", "src/b.ts", "src/a.ts", "src/deep/c.ts", "README.md"], statuses)
    expect(tree.files).toBe(5)
    expect(tree.truncated).toBe(false)
    expect(tree.root.children.map((n) => n.name)).toEqual(["src", "README.md", "z.md"])
    const src = tree.root.children[0]!
    expect(src.children.map((n) => n.name)).toEqual(["deep", "a.ts", "b.ts"])
    expect(src.changed).toBe(2)
    expect(src.children[0]!.changed).toBe(1)
    expect(src.children[2]).toMatchObject({ path: "src/b.ts", status: "modified" })
  })

  test("the entry limit never drops a changed file and reports truncation", () => {
    const paths = Array.from({ length: 10 }, (_, i) => `f${i}.ts`)
    const tree = buildFileTree(paths, new Map<string, FileStatus>([["f9.ts", "modified"]]), 3)
    expect(tree.files).toBe(3)
    expect(tree.truncated).toBe(true)
    expect(tree.root.children.map((n) => n.name)).toContain("f9.ts")
  })

  test("drops names that carry terminal escapes instead of rendering them", () => {
    const tree = buildFileTree(["ok.ts", "evil\u001b[2Jname.ts", "bell\u0007.ts"], new Map())
    expect(tree.root.children.map((n) => n.name)).toEqual(["ok.ts"])
  })

  test("flattens only expanded directories and finds the ones with changes", () => {
    const tree = buildFileTree(
      ["src/a.ts", "src/deep/b.ts", "docs/c.md"],
      new Map<string, FileStatus>([["src/deep/b.ts", "added"]]),
    )
    const collapsed = flattenTree(tree.root, new Set())
    expect(collapsed.map((r) => [r.node.name, r.depth, r.open])).toEqual([
      ["docs", 0, false],
      ["src", 0, false],
    ])
    const open = dirsWithChanges(tree.root)
    expect([...open].sort()).toEqual(["src", "src/deep"])
    expect(flattenTree(tree.root, open).map((r) => r.node.path)).toEqual([
      "docs",
      "src",
      "src/deep",
      "src/deep/b.ts",
      "src/a.ts",
    ])
  })

  test("builds composer mentions and parent paths", () => {
    expect(mentionFor("src/a.ts")).toBe("@src/a.ts")
    expect(mentionFor("my docs/read me.md")).toBe('@"my docs/read me.md"')
    expect(parentPath("src/deep/b.ts")).toBe("src/deep")
    expect(parentPath("b.ts")).toBe("")
  })
})

describe("loadFileSnapshot", () => {
  test("outside a repository it walks breadth-first, skipping node_modules and .git", async () => {
    const dir = tempDir()
    write(dir, {
      "README.md": "",
      "src/index.ts": "",
      "node_modules/dep/index.js": "",
      ".git/config": "",
      "a/b/c/d/e/f/g/too-deep.ts": "",
    })
    symlinkSync(dir, join(dir, "src", "loop"))
    const snapshot = await loadFileSnapshot(dir)
    expect(snapshot.git).toBe(false)
    const paths = flattenTree(snapshot.root, new Set(["src"])).map((r) => r.node.path)
    expect(paths).toContain("src/index.ts")
    expect(paths).toContain("README.md")
    // A symlink is listed as an entry and never followed.
    expect(paths).toContain("src/loop")
    expect(paths.some((p) => p.includes("node_modules") || p.includes(".git"))).toBe(false)
    // Deeper than the walk limit: omitted, and the snapshot says it is incomplete.
    expect(MAX_WALK_DEPTH).toBeLessThan(8)
    expect(snapshot.truncated).toBe(true)
  })

  test("the walk honours the entry limit", async () => {
    const dir = tempDir()
    write(dir, Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}.txt`, ""])))
    const snapshot = await loadFileSnapshot(dir, 5)
    expect(snapshot.files).toBe(5)
    expect(snapshot.truncated).toBe(true)
  })

  test.skipIf(!Bun.which("git"))(
    "inside a repository it lists tracked and untracked files with statuses, ignoring ignored ones",
    async () => {
      const dir = tempDir()
      const git = (...args: string[]) => {
        const r = Bun.spawnSync(
          ["git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args],
          { cwd: dir },
        )
        expect(r.exitCode).toBe(0)
      }
      write(dir, {
        "src/a.ts": "a",
        "src/b.ts": "b",
        "docs/guide.md": "g",
        ".gitignore": "ignored.log\n",
      })
      git("init", "-q")
      git("add", "-A")
      git("commit", "-q", "-m", "init")
      write(dir, { "src/a.ts": "changed", "src/new.ts": "n", "ignored.log": "x", "docs/draft.md": "d" })
      git("add", "src/new.ts")
      Bun.spawnSync(["rm", join(dir, "src/b.ts")])

      const snapshot = await loadFileSnapshot(dir)
      expect(snapshot.git).toBe(true)
      const byPath = new Map(
        flattenTree(snapshot.root, dirsWithChanges(snapshot.root)).map((r) => [r.node.path, r.node.status]),
      )
      expect(byPath.get("src/a.ts")).toBe("modified")
      expect(byPath.get("src/new.ts")).toBe("added")
      expect(byPath.get("src/b.ts")).toBe("deleted")
      expect(byPath.get("docs/draft.md")).toBe("untracked")
      expect(byPath.has("ignored.log")).toBe(false)

      // From a subdirectory the tree is rooted there and statuses are re-rooted with it.
      const sub = await loadFileSnapshot(join(dir, "src"))
      const subPaths = new Map(flattenTree(sub.root, new Set()).map((r) => [r.node.path, r.node.status]))
      expect(subPaths.get("a.ts")).toBe("modified")
      expect(subPaths.get("new.ts")).toBe("added")
      expect(subPaths.has("guide.md")).toBe(false)
    },
  )
})

describe("process tree", () => {
  test("parses etime in every shape ps prints", () => {
    expect(parseElapsed("05:12")).toBe(312)
    expect(parseElapsed("1:02:03")).toBe(3723)
    expect(parseElapsed("2-03:04:05")).toBe(2 * 86_400 + 3 * 3600 + 4 * 60 + 5)
    expect(parseElapsed("nonsense")).toBeUndefined()
  })

  test("asks ps for columns that exist on Linux and macOS", () => {
    expect(PS_ARGV.join(" ")).toBe("ps -eo pid,ppid,etime,pcpu,rss,args")
  })

  const sample = [
    "    PID    PPID     ELAPSED %CPU   RSS COMMAND",
    "      1       0 12-01:02:03  0.0  9000 /sbin/init splash",
    "    100       1       05:00  1.5 51200 python -m tui_gateway.entry",
    "    200     100       01:10 12.3  2048 bash -c bun test",
    "    201     200       01:09  0,5  4096 bun test --token sk-abcdefghijklmnopqrstuvwx",
    "    300     100       00:05  0.0   512 sleep 30",
    "    400       1       00:01  0.0   100 unrelated",
    "garbage line that is not a process",
  ].join("\n")

  test("parses the table, skipping the header and malformed lines", () => {
    const rows = parsePs(sample)
    expect(rows.map((r) => r.pid)).toEqual([1, 100, 200, 201, 300, 400])
    expect(rows[1]).toMatchObject({ ppid: 1, elapsedS: 300, cpu: 1.5, rssKb: 51_200 })
    expect(rows[3]!.cpu).toBe(0.5)
  })

  test("redacts credentials and strips terminal escapes from command lines", () => {
    const rows = parsePs(
      [
        "  500 100 00:01 0.0 100 curl -H 'Authorization: Bearer abcdefghijklmnopqrstuv' \u001b]0;pwned\u0007http://x",
      ].join("\n"),
    )
    expect(rows[0]!.command).not.toContain("abcdefghijklmnopqrstuv")
    expect(rows[0]!.command).not.toContain("\u001b")
    expect(rows[0]!.command).toContain("[redacted]")
    expect(parsePs(sample)[3]!.command).not.toContain("sk-abcdef")
  })

  test("keeps only descendants of the root, ordered by pid, with the root excluded", () => {
    const tree = buildProcessTree(parsePs(sample), 100)
    expect(tree.count).toBe(3)
    expect(tree.roots.map((n) => n.pid)).toEqual([200, 300])
    expect(tree.roots[0]!.children.map((n) => n.pid)).toEqual([201])
    expect(buildProcessTree(parsePs(sample), 400).count).toBe(0)
    expect(buildProcessTree(parsePs(sample), 99_999).roots).toEqual([])
  })

  test("survives a pid cycle and caps the number of rows", () => {
    const row = (pid: number, ppid: number): ProcessRow => ({
      pid,
      ppid,
      elapsedS: 1,
      cpu: 0,
      rssKb: 1,
      command: `p${pid}`,
    })
    const cyclic = buildProcessTree([row(2, 1), row(3, 2), row(2, 3)], 1)
    expect(cyclic.count).toBe(2)
    const wide = buildProcessTree(
      Array.from({ length: 10 }, (_, i) => row(10 + i, 1)),
      1,
      4,
    )
    expect(wide.count).toBe(4)
    expect(wide.truncated).toBe(true)
  })

  test("flattens depth-first with the guide information the view needs", () => {
    const lines = flattenProcessTree(buildProcessTree(parsePs(sample), 100).roots)
    expect(lines.map((l) => [l.node.pid, l.depth, l.last, l.guides])).toEqual([
      [200, 0, false, []],
      [201, 1, true, [true]],
      [300, 0, true, []],
    ])
  })

  test("formats memory", () => {
    expect([512, 2048, 51_200, 3 * 1024 * 1024].map(formatRss)).toEqual(["512K", "2M", "50M", "3.0G"])
  })

  test("reads the real process table: a child the test launched shows under this process", async () => {
    const child = Bun.spawn(["sleep", "30"], { stdout: "ignore", stderr: "ignore" })
    try {
      const tree = await loadProcessTree(process.pid)
      const found = flattenProcessTree(tree.roots).find((l) => l.node.pid === child.pid)
      expect(found?.node.command).toContain("sleep 30")
      expect(found?.node.ppid).toBe(process.pid)
    } finally {
      child.kill()
    }
  })
})

describe("sidebar links", () => {
  test("offers the existing views", () => {
    expect(linksFor(["activity", "changes"]).map((l) => l.id)).toEqual(["workflow", "git", "qa"])
    expect(linksFor(["links"]).find((l) => l.id === "git")).toMatchObject({
      shortcut: "ctrl+g",
      command: "git",
    })
  })
})

describe("sidebar visuals", () => {
  test("a gauge shows any non-zero share and fills only when full", () => {
    expect(meterCells(0, 10)).toEqual({ filled: 0, empty: 10 })
    expect(meterCells(0.01, 10)).toEqual({ filled: 1, empty: 9 })
    expect(meterCells(0.41, 20)).toEqual({ filled: 8, empty: 12 })
    expect(meterCells(0.99, 10)).toEqual({ filled: 9, empty: 1 })
    expect(meterCells(1, 10)).toEqual({ filled: 10, empty: 0 })
    expect(meterCells(Number.NaN, 4)).toEqual({ filled: 0, empty: 4 })
    expect(meterCells(2, 4)).toEqual({ filled: 4, empty: 0 })
  })

  test("counts changed files by status, skipping clean directories", () => {
    const file = (name: string, status?: "modified" | "untracked") => ({
      name,
      path: name,
      kind: "file" as const,
      children: [],
      changed: 0,
      ...(status ? { status } : {}),
    })
    const root = {
      name: "",
      path: "",
      kind: "dir" as const,
      changed: 3,
      children: [
        file("a.ts", "modified"),
        file("b.ts", "untracked"),
        file("c.ts"),
        {
          name: "src",
          path: "src",
          kind: "dir" as const,
          changed: 1,
          children: [file("src/d.ts", "modified")],
        },
      ],
    }
    expect(countStatuses(root)).toEqual({ modified: 2, added: 0, deleted: 0, untracked: 1, conflicted: 0 })
  })

  test("command lines keep their arguments but only the last segment of absolute paths", () => {
    expect(compactCommand('/home/me/.local/bin/memo mcp -p "/home/me/Área de trabalho/proj"')).toBe(
      'memo mcp -p "proj"',
    )
    expect(compactCommand("/usr/bin/node /srv/mcp/server.mjs --port 3")).toBe("node server.mjs --port 3")
    expect(compactCommand('/bin/sh "/opt/x/run.sh" /')).toBe('sh "run.sh" /')
    expect(compactCommand("bun test")).toBe("bun test")
  })

  test("formats cost to cents, clocks compactly and splits columns evenly", () => {
    expect([0, 0.004, 0.0123, 0.5, 2.5].map(formatCostUsd)).toEqual([
      "$0.00",
      "<$0.01",
      "$0.01",
      "$0.50",
      "$2.50",
    ])
    expect([0, 42, 192, 3725].map(formatClock)).toEqual(["0s", "42s", "3m12s", "1h02m"])
    expect(splitColumns(38, 4)).toEqual([10, 10, 9, 9])
    expect(splitColumns(5, 0)).toEqual([])
  })

  test("zombie processes are left out of the tree", () => {
    const rows = parsePs(
      [
        "  PID  PPID     ELAPSED %CPU   RSS COMMAND",
        "  10     1       00:05  0.0  100 bun test",
        "  11     1       00:01  0.0    0 [git] <defunct>",
      ].join("\n"),
    )
    expect(buildProcessTree(rows, 1).roots.map((n) => n.pid)).toEqual([10])
  })

  test("the attached gateway's pid comes from its own live record, nothing else", async () => {
    const home = mkdtempSync(join(tmpdir(), "zynk-gw-"))
    try {
      expect(await gatewayPid({ HERMES_HOME: home })).toBeUndefined()
      writeFileSync(join(home, "gateway.pid"), JSON.stringify({ pid: process.pid, kind: "hermes-gateway" }))
      expect(await gatewayPid({ HERMES_HOME: home })).toBe(process.pid)
      writeFileSync(join(home, "gateway.pid"), JSON.stringify({ pid: process.pid, kind: "something-else" }))
      expect(await gatewayPid({ HERMES_HOME: home })).toBeUndefined()
      writeFileSync(join(home, "gateway.pid"), JSON.stringify({ pid: 2 ** 22 + 7, kind: "hermes-gateway" }))
      expect(await gatewayPid({ HERMES_HOME: home })).toBeUndefined()
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
