import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"

export interface QaGate {
  id: string
  name: string
  /** argv; run without a shell unless `shell` is set (only for user-authored .zynk/qa.json). */
  command: string[]
  shell?: boolean
  cwd: string
  /** Listed but not run by default (e.g. heavy builds). */
  optional?: boolean
}

const QaFileSchema = z.object({
  gates: z.array(
    z.object({
      name: z.string().min(1),
      run: z.string().min(1),
      cwd: z.string().optional(),
      optional: z.boolean().optional(),
    }),
  ),
})

type PackageManager = "bun" | "pnpm" | "yarn" | "npm"

function packageManager(root: string): PackageManager {
  if (existsSync(join(root, "bun.lock")) || existsSync(join(root, "bun.lockb"))) return "bun"
  if (existsSync(join(root, "pnpm-lock.yaml"))) return "pnpm"
  if (existsSync(join(root, "yarn.lock"))) return "yarn"
  return "npm"
}

/** Script names Zynk recognises, in the order gates run: cheap and fast first. */
const SCRIPT_GATES: { names: string[]; label: string; optional?: boolean }[] = [
  { names: ["format:check", "format-check", "fmt:check", "prettier:check"], label: "Format" },
  { names: ["lint", "lint:check", "eslint"], label: "Lint" },
  { names: ["typecheck", "type-check", "check-types", "tsc"], label: "Typecheck" },
  { names: ["test", "test:unit", "tests"], label: "Tests" },
  { names: ["depcruise", "deps:check"], label: "Dependencies" },
  { names: ["build"], label: "Build", optional: true },
]

export interface Detection {
  gates: QaGate[]
  source: string
}

/**
 * Finds the project's checks. A `.zynk/qa.json` wins; otherwise package.json scripts, Cargo or
 * Python tooling. Builds are listed as optional so a laptop is not loaded by default.
 */
export function detectGates(root: string): Detection {
  const custom = join(root, ".zynk", "qa.json")
  if (existsSync(custom)) {
    const parsed = QaFileSchema.safeParse(JSON.parse(readFileSync(custom, "utf8")))
    if (!parsed.success)
      throw new Error(`Invalid .zynk/qa.json: ${parsed.error.issues[0]?.message ?? "schema error"}`)
    return {
      source: ".zynk/qa.json",
      gates: parsed.data.gates.map((g, i) => ({
        id: `custom-${i}`,
        name: g.name,
        command: [g.run],
        shell: true,
        cwd: g.cwd ? join(root, g.cwd) : root,
        optional: g.optional,
      })),
    }
  }

  const pkgPath = join(root, "package.json")
  if (existsSync(pkgPath)) {
    const scripts = (JSON.parse(readFileSync(pkgPath, "utf8")).scripts ?? {}) as Record<string, string>
    const pm = packageManager(root)
    const gates: QaGate[] = []
    for (const spec of SCRIPT_GATES) {
      const name = spec.names.find((n) => scripts[n])
      if (!name) continue
      const command =
        pm === "npm" ? ["npm", "run", "--silent", name] : pm === "yarn" ? ["yarn", name] : [pm, "run", name]
      gates.push({ id: name, name: spec.label, command, cwd: root, optional: spec.optional })
    }
    if (gates.length) return { source: `package.json (${pm})`, gates }
  }

  if (existsSync(join(root, "Cargo.toml"))) {
    return {
      source: "Cargo.toml",
      gates: [
        { id: "fmt", name: "Format", command: ["cargo", "fmt", "--check"], cwd: root },
        { id: "clippy", name: "Lint", command: ["cargo", "clippy", "--quiet"], cwd: root },
        { id: "test", name: "Tests", command: ["cargo", "test", "--quiet"], cwd: root },
      ],
    }
  }

  if (existsSync(join(root, "pyproject.toml"))) {
    const gates: QaGate[] = []
    if (Bun.which("ruff"))
      gates.push({ id: "ruff", name: "Lint", command: ["ruff", "check", "."], cwd: root })
    if (Bun.which("pytest")) gates.push({ id: "pytest", name: "Tests", command: ["pytest", "-q"], cwd: root })
    if (gates.length) return { source: "pyproject.toml", gates }
  }

  return { source: "none", gates: [] }
}
