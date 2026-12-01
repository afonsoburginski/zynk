import { homedir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

/** What a setup step needs from the machine: where things live and how to run commands. */
export interface SetupContext {
  env: Record<string, string | undefined>
  platform: NodeJS.Platform
  /** Hermes' home (`$HERMES_HOME`, default `~/.hermes`). */
  hermesHome: string
  /** Codex's home (`$CODEX_HOME`, default `~/.codex`), where the MCP import reads from. */
  codexHome: string
  /** The pack shipped inside this Zynk install (`integrations/hermes`). */
  packSource: string
  /** Where setup copies the pack, so services keep working across Zynk upgrades. */
  packTarget: string
  /** The project setup runs for (the RAG step indexes it). */
  cwd: string
  /** Runs a command and captures its output. */
  capture(argv: string[], options?: { timeoutMs?: number; cwd?: string }): Promise<CommandResult>
  /** Runs a command attached to the terminal (installers that print progress or ask questions). */
  attached(argv: string[], options?: { cwd?: string; env?: Record<string, string> }): Promise<number>
  /** Prints one line of progress. */
  log(line: string): void
}

export interface CommandResult {
  code: number
  stdout: string
  stderr: string
}

/** Characters of output kept from a captured command; installers can print a lot. */
const MAX_CAPTURE = 1024 * 1024
const DEFAULT_TIMEOUT_MS = 120_000

export function packSourceDir(): string {
  return fileURLToPath(new URL("../../../integrations/hermes", import.meta.url))
}

export function dataDir(env: Record<string, string | undefined>): string {
  return join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "zynk")
}

export function hermesHomeDir(env: Record<string, string | undefined>): string {
  return env.HERMES_HOME || join(homedir(), ".hermes")
}

export function codexHomeDir(env: Record<string, string | undefined>): string {
  return env.CODEX_HOME || join(homedir(), ".codex")
}

/** The context for this machine and process. */
export function createSetupContext(cwd: string, log: (line: string) => void): SetupContext {
  const env = process.env
  return {
    env,
    platform: process.platform,
    hermesHome: hermesHomeDir(env),
    codexHome: codexHomeDir(env),
    packSource: packSourceDir(),
    packTarget: join(dataDir(env), "hermes"),
    cwd,
    log,
    async capture(argv, options = {}) {
      try {
        const proc = Bun.spawn(argv, {
          cwd: options.cwd ?? cwd,
          stdout: "pipe",
          stderr: "pipe",
          stdin: "ignore",
          env: { ...env, NO_COLOR: "1" },
        })
        const timer = setTimeout(() => proc.kill(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
        const [stdout, stderr, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ]).finally(() => clearTimeout(timer))
        return { code, stdout: stdout.slice(0, MAX_CAPTURE), stderr: stderr.slice(0, MAX_CAPTURE) }
      } catch (error) {
        // A missing executable throws instead of exiting.
        return { code: 127, stdout: "", stderr: String(error) }
      }
    },
    async attached(argv, options = {}) {
      try {
        const proc = Bun.spawn(argv, {
          cwd: options.cwd ?? cwd,
          stdio: ["inherit", "inherit", "inherit"],
          env: { ...env, ...options.env },
        })
        return await proc.exited
      } catch {
        return 127
      }
    },
  }
}

/** The first line of a command's output, trimmed; empty when there is none. */
export const firstLine = (text: string) => text.trim().split("\n")[0]?.trim() ?? ""

/** The executable's path when it is on PATH. */
export function which(name: string): string | undefined {
  return Bun.which(name) ?? undefined
}
