import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

export const PACKAGE_NAME = "zynk"
/** The GitHub repository, the second place Zynk installs from. */
export const GITHUB_REPO = "afonsoburginski/zynk"
/** Bun's spec for installing straight from the repository's default branch. */
export const GITHUB_SPEC = `github:${GITHUB_REPO}`

/**
 * Where this copy of Zynk came from: a git checkout (updated with git), an npm package, or the GitHub
 * repository installed with `bun add -g github:...`; and which package manager owns it.
 */
export interface InstallSource {
  kind: "checkout" | "bun" | "npm"
  origin: "npm" | "github"
  /** For a GitHub install, the exact spec it was installed with (https tarball, SSH, a tag). */
  spec?: string
}

/** The folder this Zynk runs from. */
export const packageRoot = () => fileURLToPath(new URL("../../..", import.meta.url))

/** Bun records global installs in `<global>/package.json`, with the spec each package came from. */
function bunGlobalSpec(root: string): string | undefined {
  try {
    const manifest = JSON.parse(readFileSync(join(root, "..", "..", "package.json"), "utf8")) as {
      dependencies?: Record<string, string>
    }
    return manifest.dependencies?.[PACKAGE_NAME]
  } catch {
    return undefined
  }
}

export function installSource(root = packageRoot()): InstallSource {
  if (existsSync(join(root, ".git"))) return { kind: "checkout", origin: "github" }
  // Bun keeps global packages in `<BUN_INSTALL>/install/global/node_modules`, wherever BUN_INSTALL points.
  if (!/\/install\/global\/node_modules\/[^/]+\/?$/.test(root)) return { kind: "npm", origin: "npm" }
  const spec = bunGlobalSpec(root) ?? ""
  return /^(github:|git\+|https:\/\/github\.com)/.test(spec)
    ? { kind: "bun", origin: "github", spec }
    : { kind: "bun", origin: "npm" }
}

/** The command that updates this install to the newest release of where it came from. */
export function updateCommand(source: InstallSource): string[] | undefined {
  if (source.kind === "checkout") return undefined
  if (source.kind === "npm") return ["npm", "install", "-g", `${PACKAGE_NAME}@latest`]
  // --force re-resolves a git dependency to the branch's current commit instead of the cached one.
  return source.origin === "github"
    ? ["bun", "add", "-g", "--force", source.spec ?? GITHUB_SPEC]
    : ["bun", "add", "-g", `${PACKAGE_NAME}@latest`]
}
