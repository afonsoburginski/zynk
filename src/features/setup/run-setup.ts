import { createInterface } from "node:readline/promises"
import { createSetupContext, type SetupContext } from "./context"
import { SETUP_STEPS } from "./steps"
import { SetupError, STEP_IDS, type SetupStep, type StepId, type StepState } from "./step"

export interface SetupOptions {
  /** Steps named on the command line; empty means all of them. */
  steps: StepId[]
  /** Take the recommended steps without asking. */
  yes: boolean
  /** Only report. */
  check: boolean
  cwd: string
  out?: (line: string) => void
  /** The steps to offer; tests pass their own. */
  registry?: readonly SetupStep[]
  /** Builds the context; tests point it at a temporary Hermes home. */
  context?: (log: (line: string) => void) => SetupContext
}

const MARK = { done: "✓", todo: "○", stale: "↑", blocked: "⊘", failed: "✗" } as const

function mark(state: StepState): string {
  if (state.blocked && !state.installed) return MARK.blocked
  if (state.stale) return MARK.stale
  return state.installed ? MARK.done : MARK.todo
}

const needsWork = (state: StepState) => (!state.installed || state.stale === true) && !state.blocked

async function ask(question: string, fallback: boolean): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await rl.question(`${question} ${fallback ? "[Y/n]" : "[y/N]"} `)).trim().toLowerCase()
    return answer === "" ? fallback : answer.startsWith("y") || answer.startsWith("s")
  } finally {
    rl.close()
  }
}

export function parseStepNames(names: string[]): StepId[] {
  const unknown = names.filter((n) => !(STEP_IDS as readonly string[]).includes(n))
  if (unknown.length)
    throw new SetupError(`unknown step: ${unknown.join(", ")} (steps: ${STEP_IDS.join(", ")})`)
  return names as StepId[]
}

/**
 * `zynk setup`: reports each part of the Zynk pack for Hermes, then installs what is missing (all
 * recommended parts with `--yes`, the named ones when given, otherwise asking one by one). Returns
 * the process exit code.
 */
export async function runSetup(options: SetupOptions): Promise<number> {
  const out = options.out ?? ((line: string) => process.stdout.write(`${line}\n`))
  const log = (line: string) => out(`    ${line}`)
  const ctx: SetupContext = options.context?.(log) ?? createSetupContext(options.cwd, log)
  const registry = options.registry ?? SETUP_STEPS
  const selected = options.steps.length ? registry.filter((s) => options.steps.includes(s.id)) : registry
  out(`Zynk pack for Hermes (${ctx.hermesHome})`)

  const states = new Map<StepId, StepState>()
  for (const step of selected) {
    const state = await step.check(ctx)
    states.set(step.id, state)
    out(
      `  ${mark(state)} ${step.id.padEnd(8)} ${state.blocked && !state.installed ? state.blocked : state.detail}`,
    )
  }
  if (options.check) return 0

  const hermesMissing = () => states.get("hermes")?.installed === false
  const todo: SetupStep[] = []
  const interactive = process.stdin.isTTY === true && !options.yes
  if (!interactive && !options.yes && options.steps.length === 0) {
    out("Run `zynk setup --yes` to install the recommended parts, or name them: zynk setup skills memory")
    return 0
  }
  for (const step of selected) {
    const state = states.get(step.id)!
    if (!needsWork(state)) continue
    const wanted =
      options.steps.includes(step.id) ||
      (options.yes ? step.recommended : interactive && (await ask(`Set up ${step.title}?`, step.recommended)))
    if (wanted) todo.push(step)
  }
  if (todo.length === 0) {
    out("Nothing to do.")
    return 0
  }

  let failed = 0
  for (const step of todo) {
    if (step.id !== "hermes" && hermesMissing() && !todo.some((s) => s.id === "hermes")) {
      out(`  ${MARK.blocked} ${step.id}: Hermes is not installed; run \`zynk setup hermes\` first`)
      failed++
      continue
    }
    out(`→ ${step.title}`)
    try {
      await step.apply(ctx)
      if (step.id === "hermes") states.set("hermes", { installed: true, detail: "" })
      out(`  ${MARK.done} ${step.id}`)
    } catch (error) {
      failed++
      out(`  ${MARK.failed} ${step.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return failed ? 1 : 0
}
