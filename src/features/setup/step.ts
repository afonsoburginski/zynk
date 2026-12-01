import type { SetupContext } from "./context"

/** What a step found on this machine. */
export interface StepState {
  /** The step's effect is in place. */
  installed: boolean
  /** Something to do even though it is installed (an update is available). */
  stale?: boolean
  /** One line: version, path or what is missing. */
  detail: string
  /** A prerequisite is missing; the step cannot run until it is there. */
  blocked?: string
}

/** One part of the Zynk pack for Hermes. Every step is idempotent: running it twice changes nothing. */
export interface SetupStep {
  id: StepId
  title: string
  /** Taken by `--yes` and offered first when the prerequisites are there. */
  recommended: boolean
  check(ctx: SetupContext): Promise<StepState>
  apply(ctx: SetupContext): Promise<void>
}

export const STEP_IDS = ["hermes", "skills", "mcp", "memory", "rag", "distill"] as const
export type StepId = (typeof STEP_IDS)[number]

/** A step failed in a way the user can fix; the message says how. */
export class SetupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SetupError"
  }
}

export async function mustSucceed(
  ctx: SetupContext,
  argv: string[],
  what: string,
  options?: { timeoutMs?: number; cwd?: string },
): Promise<string> {
  const result = await ctx.capture(argv, options)
  if (result.code !== 0)
    throw new SetupError(
      `${what} failed (${argv.join(" ")}): ${(result.stderr || result.stdout).trim().slice(-400)}`,
    )
  return result.stdout
}
