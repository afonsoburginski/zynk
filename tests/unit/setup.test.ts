import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { packSourceDir, type SetupContext } from "../../src/features/setup/context"
import { updateAvailable } from "../../src/features/setup/hermes-step"
import { parseStepNames, runSetup } from "../../src/features/setup/run-setup"
import { installKind } from "../../src/features/setup/run-update"
import { SOUL_LINE, skillsStep } from "../../src/features/setup/skills-step"
import { SetupError, type SetupStep, type StepState } from "../../src/features/setup/step"
import { checkForUpdates, isNewer } from "../../src/features/setup/update-check"

const dirs: string[] = []
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), "zynk-setup-"))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A context over temporary folders whose commands never run. */
function fakeContext(lines: string[] = []): SetupContext {
  const root = temp()
  return {
    env: {},
    platform: "linux",
    hermesHome: join(root, "hermes"),
    packSource: packSourceDir(),
    packTarget: join(root, "data", "hermes"),
    cwd: root,
    log: (line) => lines.push(line),
    capture: async () => ({ code: 1, stdout: "", stderr: "" }),
    attached: async () => 1,
  }
}

describe("skills step", () => {
  test("links every skill to the copied pack and adds the SOUL line once", async () => {
    const ctx = fakeContext()
    expect((await skillsStep.check(ctx)).installed).toBe(false)
    await skillsStep.apply(ctx)
    await skillsStep.apply(ctx)
    const state = await skillsStep.check(ctx)
    expect(state.installed).toBe(true)
    const link = join(ctx.hermesHome, "skills", "zynk", "zynk-dev-method")
    expect(readlinkSync(link)).toBe(join(ctx.packTarget, "skills", "zynk-dev-method"))
    expect(existsSync(join(ctx.packTarget, "skills", "zynk-dev-method", "SKILL.md"))).toBe(true)
    const soul = readFileSync(join(ctx.hermesHome, "SOUL.md"), "utf8")
    expect(soul.split(SOUL_LINE)).toHaveLength(2)
  })

  test("a SOUL.md that already names the method is left as it is", async () => {
    const ctx = fakeContext()
    await Bun.write(join(ctx.hermesHome, "SOUL.md"), "Follow zynk-dev-method, my way.\n")
    await skillsStep.apply(ctx)
    expect(readFileSync(join(ctx.hermesHome, "SOUL.md"), "utf8")).toBe("Follow zynk-dev-method, my way.\n")
  })
})

describe("zynk setup", () => {
  const step = (id: SetupStep["id"], state: StepState, recommended = true, fail = false) => {
    const applied: string[] = []
    const s: SetupStep = {
      id,
      title: id,
      recommended,
      check: async () => state,
      apply: async () => {
        applied.push(id)
        if (fail) throw new SetupError("broke")
      },
    }
    return { s, applied }
  }

  test("--check reports and changes nothing", async () => {
    const lines: string[] = []
    const skills = step("skills", { installed: false, detail: "0/5 linked" })
    const code = await runSetup({
      steps: [],
      yes: false,
      check: true,
      cwd: "/",
      out: (l) => lines.push(l),
      registry: [skills.s],
      context: () => fakeContext(),
    })
    expect(code).toBe(0)
    expect(lines[1]).toContain("○ skills")
    expect(skills.applied).toEqual([])
  })

  test("--yes installs recommended work, skips blocked, optional and installed steps", async () => {
    const skills = step("skills", { installed: false, detail: "" })
    const memory = step("memory", { installed: false, detail: "", blocked: "needs Docker" })
    const rag = step("rag", { installed: true, detail: "" })
    const distill = step("distill", { installed: false, detail: "" }, false)
    const hermes = step("hermes", { installed: true, stale: true, detail: "update available" })
    const code = await runSetup({
      steps: [],
      yes: true,
      check: false,
      cwd: "/",
      out: () => {},
      registry: [hermes.s, skills.s, memory.s, rag.s, distill.s],
      context: () => fakeContext(),
    })
    expect(code).toBe(0)
    expect([
      ...hermes.applied,
      ...skills.applied,
      ...memory.applied,
      ...rag.applied,
      ...distill.applied,
    ]).toEqual(["hermes", "skills"])
  })

  test("a named step runs even when optional, and a failure sets the exit code", async () => {
    const distill = step("distill", { installed: false, detail: "" }, false, true)
    const lines: string[] = []
    const code = await runSetup({
      steps: ["distill"],
      yes: false,
      check: false,
      cwd: "/",
      out: (l) => lines.push(l),
      registry: [distill.s],
      context: () => fakeContext(),
    })
    expect(distill.applied).toEqual(["distill"])
    expect(code).toBe(1)
    expect(lines.at(-1)).toContain("✗ distill: broke")
  })

  test("unknown step names are refused", () => {
    expect(parseStepNames(["skills", "memory"])).toEqual(["skills", "memory"])
    expect(() => parseStepNames(["sklls"])).toThrow("unknown step: sklls")
  })
})

describe("updates", () => {
  test("hermes update --check output is read for an available release", () => {
    expect(
      updateAvailable("→ Selected release available: stable v0.23.5\n  Run `hermes update` to install it."),
    ).toBe(true)
    expect(updateAvailable("→ Already up to date")).toBe(false)
  })

  test("versions compare numerically", () => {
    expect(isNewer("0.10.0", "0.9.3")).toBe(true)
    expect(isNewer("0.1.0", "0.1.0")).toBe(false)
    expect(isNewer("1.0.0-beta.1", "0.9.0")).toBe(true)
    expect(isNewer("0.1.0", "0.2.0")).toBe(false)
  })

  test("a fresh cached check answers without contacting anything", async () => {
    const file = join(temp(), "update-check.json")
    writeFileSync(file, JSON.stringify({ checkedAt: 1000, zynkLatest: "0.3.0", hermesUpdate: true }))
    expect(await checkForUpdates("0.2.0", { now: 2000, cacheFile: file })).toBe(
      "Update available: Zynk 0.3.0 and Hermes. Run `zynk update`.",
    )
    writeFileSync(file, JSON.stringify({ checkedAt: 1000, zynkLatest: "0.2.0", hermesUpdate: false }))
    expect(await checkForUpdates("0.2.0", { now: 2000, cacheFile: file })).toBeUndefined()
  })

  test("a git checkout updates with git, an installed package with its manager", () => {
    expect(installKind(join(import.meta.dir, "..", ".."))).toBe("source")
    expect(installKind("/home/u/.bun/install/global/node_modules/zynk")).toBe("bun")
    expect(installKind("/usr/lib/node_modules/zynk")).toBe("npm")
  })
})
