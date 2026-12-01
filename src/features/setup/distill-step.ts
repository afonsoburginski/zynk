import { existsSync } from "node:fs"
import { join } from "node:path"
import type { SetupContext } from "./context"
import { syncPack } from "./pack"
import { SetupError, type SetupStep, type StepState } from "./step"

/** What the hook needs in Hermes' config; Hermes asks for consent before a shell hook first runs. */
export const DISTILL_CONFIG = `hooks:
  on_session_end:
    - command: "~/.hermes/hooks/memory-distill.sh"
      timeout: 10`

const hookPath = (ctx: SetupContext) => join(ctx.hermesHome, "hooks", "memory-distill.sh")

/** Session-end fact distillation into Hermes' built-in holographic memory, for setups without mem0. */
export const distillStep: SetupStep = {
  id: "distill",
  title: "Memory distill hook (holographic memory only)",
  recommended: false,
  async check(ctx): Promise<StepState> {
    const installed = existsSync(hookPath(ctx))
    return { installed, detail: installed ? hookPath(ctx) : "not installed (not needed with mem0)" }
  },
  async apply(ctx) {
    syncPack(ctx)
    const code = await ctx.attached(["sh", join(ctx.packTarget, "install-memory-distill.sh")], {
      env: { HERMES_HOME: ctx.hermesHome },
    })
    if (code !== 0) throw new SetupError(`the distill installer exited with ${code}`)
    ctx.log(`Add this to Hermes' config (hermes config edit), then approve the hook once:\n${DISTILL_CONFIG}`)
  },
}
