import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from "node:fs"
import { join } from "node:path"
import type { SetupContext } from "./context"
import { syncPack } from "./pack"
import type { SetupStep, StepState } from "./step"

/**
 * The line that makes the skills Hermes' default way of working. Setup adds it once; a SOUL.md that
 * already names `zynk-dev-method` (written by hand, or by an older setup) is left as it is.
 */
export const SOUL_LINE =
  "How you work: for any code change, follow the `zynk-dev-method` skill (plan in the todo list, implement without per-step tests, derive the test plan with `zynk-test-plan` at the end, run the gate once). Split work with `zynk-orchestration`, retrieve and store knowledge with `zynk-memory`, and keep cost and context down with `zynk-economy`."
const SOUL_MARKER = "zynk-dev-method"

const skillNames = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).filter((name) => existsSync(join(dir, name, "SKILL.md"))) : []

const linkDir = (ctx: SetupContext) => join(ctx.hermesHome, "skills", "zynk")
const soulPath = (ctx: SetupContext) => join(ctx.hermesHome, "SOUL.md")

function linkedTo(path: string): string | undefined {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : undefined
  } catch {
    return undefined
  }
}

export const skillsStep: SetupStep = {
  id: "skills",
  title: "Process skills",
  recommended: true,
  async check(ctx): Promise<StepState> {
    const names = skillNames(join(ctx.packSource, "skills"))
    const linked = names.filter(
      (name) => linkedTo(join(linkDir(ctx), name)) === join(ctx.packTarget, "skills", name),
    )
    const soul = existsSync(soulPath(ctx)) && readFileSync(soulPath(ctx), "utf8").includes(SOUL_MARKER)
    const installed = linked.length === names.length && soul
    return {
      installed,
      detail: installed
        ? `${names.length} skills in ${linkDir(ctx)}`
        : `${linked.length}/${names.length} linked${soul ? "" : ", SOUL.md line missing"}`,
    }
  },
  async apply(ctx) {
    syncPack(ctx)
    mkdirSync(linkDir(ctx), { recursive: true })
    for (const name of skillNames(join(ctx.packTarget, "skills"))) {
      const link = join(linkDir(ctx), name)
      rmSync(link, { recursive: true, force: true })
      symlinkSync(join(ctx.packTarget, "skills", name), link)
    }
    const soul = soulPath(ctx)
    const current = existsSync(soul) ? readFileSync(soul, "utf8") : ""
    if (!current.includes(SOUL_MARKER))
      appendFileSync(soul, `${current && !current.endsWith("\n") ? "\n" : ""}\n${SOUL_LINE}\n`)
    ctx.log(`Linked the skills into ${linkDir(ctx)}`)
  },
}
