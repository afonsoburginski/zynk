import { existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { createSetupContext } from "./context"
import { hermesStep } from "./hermes-step"
import { memoryBridge } from "./memory-step"
import { syncPack } from "./pack"
import { skillsStep } from "./skills-step"
import { restartUserService, userServiceActive } from "./user-service"

export const PACKAGE_NAME = "zynk"

/** The folder this Zynk runs from: a git checkout updates with git, an installed package with its manager. */
const packageRoot = () => fileURLToPath(new URL("../../..", import.meta.url))

/** How this copy of Zynk was installed, from where it runs. */
export function installKind(root = packageRoot()): "source" | "bun" | "npm" {
  if (existsSync(join(root, ".git"))) return "source"
  return root.includes(`${"/"}.bun${"/"}`) ? "bun" : "npm"
}

/**
 * `zynk update`: Zynk, then Hermes, then the parts of the pack already installed (skills relinked to
 * the new copy, the memory bridge restarted on the new files). Returns the process exit code.
 */
export async function runUpdate(
  cwd: string,
  out = (line: string) => process.stdout.write(`${line}\n`),
): Promise<number> {
  const ctx = createSetupContext(cwd, (line) => out(`    ${line}`))
  let failed = 0
  const kind = installKind()
  out("→ Zynk")
  if (kind === "source") out("    running from a git checkout: update it with git pull")
  else {
    const argv =
      kind === "bun"
        ? ["bun", "add", "-g", `${PACKAGE_NAME}@latest`]
        : ["npm", "install", "-g", `${PACKAGE_NAME}@latest`]
    if ((await ctx.attached(argv)) !== 0) failed++
  }
  out("→ Hermes Agent")
  try {
    const state = await hermesStep.check(ctx)
    if (!state.installed || state.stale) await hermesStep.apply(ctx)
    else out("    up to date")
  } catch (error) {
    failed++
    out(`    ${error instanceof Error ? error.message : String(error)}`)
  }
  out("→ Zynk pack")
  // The package manager replaced the files in place, so this copies the new pack.
  syncPack(ctx)
  if (existsSync(join(ctx.hermesHome, "skills", "zynk"))) await skillsStep.apply(ctx)
  if (await userServiceActive(ctx, memoryBridge(ctx))) await restartUserService(ctx, memoryBridge(ctx))
  out(failed ? "Done, with errors above." : "Done.")
  return failed ? 1 : 0
}
