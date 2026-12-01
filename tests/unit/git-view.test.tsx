import { afterEach, describe, expect, mock, test } from "bun:test"
import { testRender } from "@opentui/react/test-utils"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveTheme } from "../../src/design-system/themes"
import { clampSelection, GitView } from "../../src/tui/overlays/GitView"
import { ThemeProvider } from "../../src/tui/theme-context"
import "../support/harness"
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false

let dispose: (() => Promise<void>) | undefined
afterEach(async () => {
  await dispose?.().catch(() => {})
  dispose = undefined
})

function repoWithStagedFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "zynk-git-view-"))
  const git = (...argv: string[]) =>
    Bun.spawnSync(["git", ...argv], { cwd: dir, stdout: "ignore", stderr: "ignore" })
  git("init", "-q")
  writeFileSync(join(dir, "staged.txt"), "hello\n")
  git("add", "staged.txt")
  return dir
}

describe("clampSelection", () => {
  test("keeps the index inside the list and never returns -1 for an empty list", () => {
    expect(clampSelection(-1, 0)).toBe(0)
    expect(clampSelection(0, 0)).toBe(0)
    expect(clampSelection(5, 3)).toBe(2)
    expect(clampSelection(-2, 3)).toBe(0)
    expect(clampSelection(1, 3)).toBe(1)
  })
})

describe("GitView while a commit message is typed", () => {
  test("tab and digits are text, and esc only cancels the message", async () => {
    const onClose = mock(() => {})
    const setup = await testRender(
      <ThemeProvider theme={resolveTheme("graphite")}>
        <GitView
          cwd={repoWithStagedFile()}
          width={110}
          height={30}
          notice={() => {}}
          onAgent={() => {}}
          onClose={onClose}
        />
      </ThemeProvider>,
      { width: 110, height: 30 },
    )
    dispose = setup.dispose
    const until = async (pred: (f: string) => boolean, ms = 3000) => {
      const end = Date.now() + ms
      while (Date.now() < end) {
        await setup.renderOnce()
        const f = setup.captureCharFrame()
        if (pred(f)) return f
        await Bun.sleep(20)
      }
      throw new Error(`Timed out. Last frame:\n${setup.captureCharFrame()}`)
    }

    await until((f) => f.includes("staged.txt"))
    await setup.mockInput.typeText("c")
    await until((f) => f.includes("commit ›"))

    await setup.mockInput.typeText("wip2")
    await setup.mockInput.pressTab()
    const typed = await until((f) => f.includes("wip2"))
    expect(typed).toContain("commit ›")
    expect(typed).toContain("type the commit message")

    setup.mockInput.pressEscape()
    await until((f) => !f.includes("commit ›"))
    expect(onClose).not.toHaveBeenCalled()

    setup.mockInput.pressEscape()
    await Bun.sleep(50)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe("diff rows", () => {
  test("drop git's file header, count line numbers and keep indentation", async () => {
    const { parseDiffRows, countDiffRows, gutterDigits } = await import("../../src/features/git/diff-rows")
    const rows = parseDiffRows([
      "diff --git a/x.ts b/x.ts",
      "index 0da2..f5a6 100644",
      "--- a/x.ts",
      "+++ b/x.ts",
      "@@ -9,3 +9,4 @@ export class Drawer {",
      "   readonly a = 1",
      "-  readonly b = 2",
      "+  readonly b = 3",
      "+\treadonly c = 4",
      "\\ No newline at end of file",
      "",
    ])
    expect(rows[0]).toEqual({ kind: "hunk", oldStart: 9, newStart: 9, context: "export class Drawer {" })
    expect(rows[1]).toEqual({ kind: "context", oldNo: 9, newNo: 9, text: "  readonly a = 1" })
    expect(rows[2]).toEqual({ kind: "del", oldNo: 10, text: "  readonly b = 2" })
    expect(rows[3]).toEqual({ kind: "add", newNo: 10, text: "  readonly b = 3" })
    expect(rows[4]).toEqual({ kind: "add", newNo: 11, text: "  readonly c = 4" })
    expect(rows[5]).toEqual({ kind: "note", text: "\\ No newline at end of file" })
    expect(rows).toHaveLength(6)
    expect(countDiffRows(rows)).toEqual({ added: 2, removed: 1 })
    expect(gutterDigits(rows)).toBe(2)
  })
})
