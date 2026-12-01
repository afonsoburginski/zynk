import { homedir } from "node:os"
import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { GateResult, GateStatus } from "../../src/features/qa/runner"
import { runQa } from "../../src/features/qa/runner"
import { summarizeQaRun } from "../../src/features/qa/summary"

const result = (name: string, status: GateStatus): GateResult => ({
  gate: { id: name.toLowerCase(), name, command: ["true"], cwd: "/repo", optional: false },
  status,
  tail: [],
})

const run = (results: GateResult[]) => ({
  results,
  evidenceDir: `${homedir()}/.local/state/zynk/evidence/repo-1234abcd/run-1`,
})

describe("summarizeQaRun", () => {
  test("a cancelled run is a warning with its partial count, never success", () => {
    const summary = summarizeQaRun(
      run([result("Lint", "passed"), result("Typecheck", "cancelled"), result("Tests", "cancelled")]),
    )
    expect(summary).toEqual({ level: "warn", text: "QA cancelled · 1/3 passed" })
  })

  test("a cancelled run that already had a failure reports the failure as an error", () => {
    const summary = summarizeQaRun(run([result("Lint", "failed"), result("Tests", "cancelled")]))
    expect(summary).toEqual({ level: "error", text: "QA cancelled · Lint failed · 0/2 passed" })
  })

  test("success needs every non-skipped gate to pass; skipped optional gates do not count", () => {
    const summary = summarizeQaRun(
      run([result("Lint", "passed"), result("Build", "skipped"), result("Tests", "passed")]),
    )
    expect(summary).toEqual({
      level: "success",
      text: "QA: all 2 gates passed · evidence in ~/.local/state/zynk/evidence/repo-1234abcd/run-1",
    })
  })

  test("a failed gate is an error and names the gate", () => {
    const summary = summarizeQaRun(run([result("Lint", "passed"), result("Tests", "failed")]))
    expect(summary).toEqual({ level: "error", text: "QA: Tests failed · 1/2 passed · /qa to inspect" })
  })

  test("a run where every gate was cancelled before it started is not success", async () => {
    const controller = new AbortController()
    controller.abort()
    const dir = mkdtempSync(join(tmpdir(), "zynk-qa-summary-"))
    const finished = await runQa(
      dir,
      [
        { id: "a", name: "A", command: ["true"], cwd: dir },
        { id: "b", name: "B", command: ["true"], cwd: dir },
      ],
      () => {},
      { signal: controller.signal, evidenceBase: mkdtempSync(join(tmpdir(), "zynk-evidence-")) },
    )
    expect(finished.results.map((r) => r.status)).toEqual(["cancelled", "cancelled"])
    expect(summarizeQaRun(finished).level).toBe("warn")
    expect(summarizeQaRun(finished).text).toBe("QA cancelled · 0/2 passed")
  })
})
