import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { historyRows, relativeAge, tildePath, workspaceKey } from "../../src/features/sidebar/history"

const s = (id: string) => ({ id, title: id, preview: "" })

describe("sidebar history", () => {
  test("rows list each group's header then its sessions, without the open one", () => {
    const rows = historyRows(
      [
        { id: "folder", label: "This folder", sessions: [s("a"), s("open")] },
        { id: "all", label: "All folders", sessions: [s("a"), s("b")] },
      ],
      new Set(),
      new Set(["open"]),
    )
    expect(rows.map((r) => (r.kind === "group" ? `${r.label}:${r.count}` : r.session.id))).toEqual([
      "This folder:1",
      "a",
      "All folders:2",
      "a",
      "b",
    ])
  })

  test("empty sessions are left out and not counted", () => {
    const rows = historyRows(
      [{ id: "all", label: "All", sessions: [{ ...s("a"), messageCount: 0 }, { ...s("b"), messageCount: 3 }, s("c")] }],
      new Set(),
      new Set(),
    )
    expect(rows.map((r) => (r.kind === "group" ? r.count : r.session.id))).toEqual([2, "b", "c"])
  })

  test("a folded group keeps only its header and count", () => {
    const rows = historyRows([{ id: "all", label: "All", sessions: [s("a")] }], new Set(["all"]), new Set())
    expect(rows).toEqual([{ kind: "group", group: "all", label: "All", count: 1, folded: true }])
  })

  test("ages read in the largest whole unit, then as a date", () => {
    const now = 1_000_000_000_000
    const at = (secondsAgo: number) => now / 1000 - secondsAgo
    expect(relativeAge(undefined, now)).toBe("")
    expect(relativeAge(at(10), now)).toBe("now")
    expect(relativeAge(at(300), now)).toBe("5m")
    expect(relativeAge(at(3 * 3600), now)).toBe("3h")
    expect(relativeAge(at(2 * 86_400), now)).toBe("2d")
    expect(relativeAge(at(14 * 86_400), now)).toBe("2w")
    expect(relativeAge(at(90 * 86_400), now)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  test("the workspace is the repository root, else the folder itself", () => {
    const root = mkdtempSync(join(tmpdir(), "zynk-ws-"))
    mkdirSync(join(root, ".git"))
    mkdirSync(join(root, "src", "deep"), { recursive: true })
    expect(workspaceKey(join(root, "src", "deep"))).toBe(root)
    const plain = mkdtempSync(join(tmpdir(), "zynk-plain-"))
    expect(workspaceKey(plain)).toBe(plain)
  })

  test("home paths shorten to ~", () => {
    expect(tildePath("/home/u/repo", "/home/u")).toBe("~/repo")
    expect(tildePath("/home/user2", "/home/u")).toBe("/home/user2")
  })
})
