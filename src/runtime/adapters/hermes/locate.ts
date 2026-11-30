import { existsSync, readFileSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export interface HermesInstall {
  root: string
  python: string
  source: "env" | "launcher" | "default"
  /** The `hermes` command on PATH, used for CLI verbs such as `gateway attach`. */
  launcher?: string
}

/** Argv prefix that runs the Hermes CLI: its launcher when installed, else the module with its interpreter. */
export function hermesCommand(install: HermesInstall): string[] {
  return install.launcher ? [install.launcher] : [install.python, "-m", "hermes_cli.main"]
}

const EXEC_LINE = /^exec\s+(\S+)/m
const PYTHON_EXEC = /exec\s+(\S*python[\d.]*)\b/
const SYS_PATH = /sys\.path\.insert\(0,\s*['"]+([^'"]+)['"]+\)/

function readLauncher(path: string, depth = 0): { python?: string; root?: string } {
  if (depth > 3 || !existsSync(path)) return {}
  const text = readFileSync(path, "utf8").slice(0, 4096)
  const python = text.match(PYTHON_EXEC)?.[1]
  const root = text.match(SYS_PATH)?.[1]
  if (python && root) return { python, root }
  const next = text.match(EXEC_LINE)?.[1]
  return next && next !== path ? readLauncher(next.replace(/^["']|["']$/g, ""), depth + 1) : {}
}

function whichHermes(): string | undefined {
  const found = Bun.which("hermes")
  if (!found) return undefined
  try {
    return realpathSync(found)
  } catch {
    return found
  }
}

/** Resolves the Hermes source root and the interpreter its own launcher uses; never guesses a different venv. */
export function locateHermes(env: Record<string, string | undefined> = process.env): HermesInstall {
  const launcher = whichHermes()
  if (env.HERMES_ROOT && env.HERMES_PYTHON) {
    return { root: env.HERMES_ROOT, python: env.HERMES_PYTHON, source: "env", launcher }
  }
  if (launcher) {
    const found = readLauncher(launcher)
    if (found.python && found.root) {
      return {
        root: env.HERMES_ROOT ?? found.root,
        python: env.HERMES_PYTHON ?? found.python,
        source: "launcher",
        launcher,
      }
    }
  }
  return {
    root: env.HERMES_ROOT ?? join(homedir(), ".hermes", "hermes-agent"),
    python: env.HERMES_PYTHON ?? "python3",
    source: "default",
    launcher,
  }
}

export function contractPath(root: string): string {
  return join(root, "apps", "shared", "src", "gateway-contract.openrpc.json")
}
