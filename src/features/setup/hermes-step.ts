import { homedir } from "node:os"
import { join } from "node:path"
import { firstLine, which, type SetupContext } from "./context"
import { SetupError, type SetupStep, type StepState } from "./step"

/** Hermes' official installer. */
export const HERMES_INSTALL_URL = "https://hermes-agent.nousresearch.com/install.sh"
/** `hermes update --check` contacts the release channel; a slow network must not hang setup. */
const UPDATE_CHECK_TIMEOUT_MS = 45_000

/** `hermes update --check` says "release available" on a release channel and "Update available: N commits
 * behind" on the `main` channel, each followed by a "Run 'hermes update'" line with varying quoting. */
export const updateAvailable = (output: string): boolean =>
  /release available|update available|run ['"`]?hermes update/i.test(output)

/** The installer puts `hermes` in ~/.local/bin, which this process's PATH may not hold yet. */
function ensureLocalBinOnPath(ctx: SetupContext): void {
  const bin = join(homedir(), ".local", "bin")
  const path = ctx.env.PATH ?? ""
  if (!path.split(":").includes(bin)) process.env.PATH = ctx.env.PATH = `${path}:${bin}`
}

export const hermesStep: SetupStep = {
  id: "hermes",
  title: "Hermes Agent",
  recommended: true,
  async check(ctx): Promise<StepState> {
    ensureLocalBinOnPath(ctx)
    if (!which("hermes")) return { installed: false, detail: "not installed" }
    const version = await ctx.capture(["hermes", "--version"], { timeoutMs: 20_000 })
    const detail = firstLine(version.stdout) || "installed"
    const update = await ctx.capture(["hermes", "update", "--check"], { timeoutMs: UPDATE_CHECK_TIMEOUT_MS })
    const stale = update.code === 0 && updateAvailable(update.stdout)
    return { installed: true, stale, detail: stale ? `${detail}, update available` : detail }
  },
  async apply(ctx) {
    ensureLocalBinOnPath(ctx)
    if (!which("hermes")) {
      ctx.log(`Installing Hermes Agent with its official installer (${HERMES_INSTALL_URL})`)
      const code = await ctx.attached(["sh", "-c", `curl -fsSL ${HERMES_INSTALL_URL} | bash`])
      if (code !== 0 || !which("hermes"))
        throw new SetupError(`the Hermes installer exited with ${code}; see ${HERMES_INSTALL_URL}`)
      return
    }
    ctx.log("Updating Hermes Agent (hermes update)")
    const code = await ctx.attached(["hermes", "update", "--yes"])
    if (code !== 0) throw new SetupError(`hermes update exited with ${code}`)
  },
}
