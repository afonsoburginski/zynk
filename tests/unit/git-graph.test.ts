import { describe, expect, test } from "bun:test"
import { parseStatus } from "../../src/features/git/git"
import { jobGraph, nodeStatus } from "../../src/features/git/github"
import { assignColumns, layoutGraph } from "../../src/features/graph/layout"

describe("git status parsing", () => {
  test("branch, ahead/behind, staged, unstaged, renames and untracked", () => {
    const out = [
      "# branch.oid abc",
      "# branch.head main",
      "# branch.upstream origin/main",
      "# branch.ab +2 -1",
      "1 M. N... 100644 100644 100644 a b src/a.ts",
      "1 .M N... 100644 100644 100644 a b src/with space.ts",
      "2 R. N... 100644 100644 100644 a b R100 src/new.ts",
      "src/old.ts",
      "? notes.md",
      "",
    ].join("\0")
    const s = parseStatus(out, "/r")
    expect([s.branch, s.upstream, s.ahead, s.behind]).toEqual(["main", "origin/main", 2, 1])
    expect(s.files.map((f) => [f.path, f.staged, f.unstaged, f.untracked])).toEqual([
      ["src/a.ts", "M", ".", false],
      ["src/with space.ts", ".", "M", false],
      ["src/new.ts", "R", ".", false],
      ["notes.md", ".", "?", true],
    ])
    expect(s.files[2]!.origPath).toBe("src/old.ts")
  })
})

describe("graph layout", () => {
  test("columns follow the longest path; cycles do not hang", () => {
    const cols = assignColumns(
      [{ id: "a" }, { id: "b" }, { id: "c" }].map((n) => ({ ...n, label: n.id, status: "done" as const })),
      [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
        { from: "a", to: "c" },
        { from: "c", to: "a" },
      ],
    )
    expect(cols.get("c")).toBeGreaterThan(cols.get("b")!)
  })

  test("fan-out draws one bus with an arrow into each child", () => {
    const canvas = layoutGraph(
      [
        { id: "p", label: "prompt", status: "done" },
        { id: "x", label: "x", status: "running" },
        { id: "y", label: "y", status: "failed" },
      ],
      [
        { from: "p", to: "x" },
        { from: "p", to: "y" },
      ],
      16,
    )
    const text = canvas.rows.map((r) => r.map((c) => c.ch).join("")).join("\n")
    expect(text).toContain("┬")
    expect(text).toContain("└")
    expect(text.match(/▸/g)?.length).toBe(2)
  })
})

describe("GitHub Actions jobs", () => {
  test("edges come only from needs, matrix jobs map to their base name", () => {
    const jobs = [
      { id: 1, name: "build", status: "completed", conclusion: "success", steps: [] },
      { id: 2, name: "test (node 20)", status: "completed", conclusion: "failure", steps: [] },
      { id: 3, name: "lint", status: "in_progress", steps: [] },
    ]
    const g = jobGraph(jobs, new Map([["test", ["build"]]]), (s) => `${s}s`)
    expect(g.edges).toEqual([{ from: "1", to: "2" }])
    expect(g.nodes.map((n) => n.status)).toEqual(["done", "failed", "running"])
    expect(nodeStatus("completed", "skipped")).toBe("skipped")
  })
})
