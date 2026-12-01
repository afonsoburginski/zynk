import { existsSync } from "node:fs"
import { join } from "node:path"
import { createSetupContext } from "./context"
import { installSource, updateCommand } from "./install-source"
import { hermesStep } from "./hermes-step"
import { memoryBridge } from "./memory-step"
import { syncPack } from "./pack"
import { skillsStep } from "./skills-step"
import { restartUserService, userServiceActive } from "./user-service"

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
  const argv = updateCommand(installSource())
  out("→ Zynk")
  if (!argv) out("    running from a git checkout: update it with git pull")
  else if ((await ctx.attached(argv)) !== 0) failed++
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
