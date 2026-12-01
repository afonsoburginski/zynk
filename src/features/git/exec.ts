import { OWN_PROCESS_GROUP, bindGroupToExit } from "../../infrastructure/process/process-group"
import { sanitizeTerminalText } from "../../infrastructure/security/sanitize"

export interface ExecResult {
  code: number
  stdout: string
  stderr: string
}

const MAX_OUTPUT = 4 * 1024 * 1024

/** Runs a command as an argv array (never through a shell), bounded in time and output size. */
export async function exec(argv: string[], cwd: string, timeoutMs = 30_000): Promise<ExecResult> {
  const proc = Bun.spawn(argv, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GH_PROMPT_DISABLED: "1",
      NO_COLOR: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
    },
    ...OWN_PROCESS_GROUP,
  })
  const group = bindGroupToExit(proc.pid)
  const timer = setTimeout(group.stop, timeoutMs)
  const read = async (s: ReadableStream<Uint8Array>) => {
    const text = await new Response(s).text()
    return text.length > MAX_OUTPUT ? text.slice(-MAX_OUTPUT) : text
  }
  const [stdout, stderr] = await Promise.all([read(proc.stdout), read(proc.stderr)])
  const code = await proc.exited
  clearTimeout(timer)
  group.release()
  return { code, stdout, stderr }
}

export class CommandError extends Error {
  constructor(argv: string[], result: ExecResult) {
    const msg = sanitizeTerminalText(result.stderr || result.stdout)
      .trim()
      .split("\n")
      .slice(-3)
      .join(" · ")
    super(`${argv.slice(0, 3).join(" ")} failed (exit ${result.code})${msg ? `: ${msg}` : ""}`)
  }
}

export async function execOk(argv: string[], cwd: string, timeoutMs?: number): Promise<string> {
  const r = await exec(argv, cwd, timeoutMs)
  if (r.code !== 0) throw new CommandError(argv, r)
  return r.stdout
}
