import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { detectGates } from "../../src/features/qa/detect"
import { fixPrompt, runQa } from "../../src/features/qa/runner"
import { evidenceRoot } from "../../src/infrastructure/configuration/paths"

const project = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "zynk-qa-"))
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true })
    writeFileSync(join(dir, name), body)
  }
  return dir
}

describe("detectGates", () => {
  test("maps package.json scripts in run order with the right package manager", () => {
    const dir = project({
      "package.json": JSON.stringify({ scripts: { test: "x", lint: "x", typecheck: "x", build: "x" } }),
      "bun.lock": "",
    })
    const { gates, source } = detectGates(dir)
    expect(source).toBe("package.json (bun)")
    expect(gates.map((g) => g.name)).toEqual(["Lint", "Typecheck", "Tests", "Build"])
    expect(gates.find((g) => g.name === "Build")?.optional).toBe(true)
    expect(gates[0]!.command).toEqual(["bun", "run", "lint"])
  })

  test(".zynk/qa.json overrides detection and is validated", () => {
    const dir = project({ ".zynk/qa.json": JSON.stringify({ gates: [{ name: "Smoke", run: "true" }] }) })
    expect(detectGates(dir).gates[0]).toMatchObject({ name: "Smoke", shell: true })
    const bad = project({ ".zynk/qa.json": JSON.stringify({ gates: [{ name: "" }] }) })
    expect(() => detectGates(bad)).toThrow(/Invalid .zynk\/qa.json/)
  })
})

describe("runQa", () => {
  test("passes only on exit 0, records evidence, skips optional gates", async () => {
    const dir = project({})
    const evidenceBase = mkdtempSync(join(tmpdir(), "zynk-evidence-"))
    const run = await runQa(
      dir,
      [
        { id: "ok", name: "Ok", command: ["sh", "-c", "echo fine"], cwd: dir },
        { id: "bad", name: "Bad", command: ["sh", "-c", "echo broken; exit 3"], cwd: dir },
        { id: "opt", name: "Build", command: ["sh", "-c", "exit 1"], cwd: dir, optional: true },
      ],
      () => {},
      { evidenceBase },
    )
    expect(run.results.map((r) => r.status)).toEqual(["passed", "failed", "skipped"])
    expect(run.evidenceDir.startsWith(evidenceBase)).toBe(true)
    expect(existsSync(join(dir, ".zynk"))).toBe(false)
    expect(run.results[1]!.exitCode).toBe(3)
    expect(readFileSync(run.results[1]!.logPath!, "utf8")).toContain("broken")
    expect(fixPrompt(run)).toContain("Bad")
    expect(fixPrompt(run)).not.toContain("### Ok")
  })
})

describe("evidenceRoot", () => {
  test("lives in the state folder, keyed by repository, never inside the repository", () => {
    const env = { XDG_STATE_HOME: "/state" }
    const a = evidenceRoot("/work/a/attlas", env)
    expect(a.startsWith("/state/zynk/evidence/attlas-")).toBe(true)
    expect(evidenceRoot("/other/attlas", env)).not.toBe(a)
    expect(a.includes("/work/")).toBe(false)
  })
})

describe("runQa cancel", () => {
  test("stops the gate's whole process tree", async () => {
    const dir = project({})
    const marker = join(dir, "orphan-ran")
    const controller = new AbortController()
    const pending = runQa(
      dir,
      [{ id: "slow", name: "Slow", command: ["sh", "-c", `(sleep 1; touch ${marker}) & wait`], cwd: dir }],
      (run) => {
        if (run.results[0]?.status === "running") setTimeout(() => controller.abort(), 100)
      },
      { signal: controller.signal, evidenceBase: mkdtempSync(join(tmpdir(), "zynk-evidence-")) },
    )
    expect((await pending).results[0]!.status).toBe("cancelled")
    await Bun.sleep(1500)
    expect(existsSync(marker)).toBe(false)
  })
})
