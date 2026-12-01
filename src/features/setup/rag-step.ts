import { which, type SetupContext } from "./context"
import { SetupError, type SetupStep, type StepState } from "./step"

/** Code retrieval for the agent: memo keeps an index of the project and serves it over MCP. */
export const MEMO_URL = "https://github.com/YoungY620/memo"
const SERVER_NAME = "memo"

export const ragStep: SetupStep = {
  id: "rag",
  title: "Code retrieval (memo MCP)",
  recommended: true,
  async check(ctx): Promise<StepState> {
    const memo = which("memo")
    const listed = (await ctx.capture(["hermes", "mcp", "list"], { timeoutMs: 30_000 })).stdout
    const installed = new RegExp(`\\b${SERVER_NAME}\\b`).test(listed)
    if (installed) return { installed, detail: "memo MCP server configured in Hermes" }
    return memo
      ? { installed: false, detail: `memo found; will index ${ctx.cwd}` }
      : { installed: false, detail: "optional", blocked: `needs the memo CLI (${MEMO_URL})` }
  },
  async apply(ctx) {
    const memo = which("memo")
    if (!memo) throw new SetupError(`install memo first: ${MEMO_URL}`)
    const code = await ctx.attached([
      "hermes",
      "mcp",
      "add",
      SERVER_NAME,
      "--command",
      memo,
      "--args",
      "mcp",
      "-p",
      ctx.cwd,
    ])
    if (code !== 0) throw new SetupError(`hermes mcp add exited with ${code}`)
    ctx.log(`memo indexes ${ctx.cwd}; run \`memo scan\` there once to build the index`)
  },
}
