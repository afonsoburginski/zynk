import { createHash } from "node:crypto"
import { homedir } from "node:os"
import { basename, join, resolve } from "node:path"

/** Characters of the path hash that keep two checkouts with the same folder name apart. */
const REPO_KEY_HASH_CHARS = 8

/** Zynk's own state (logs, history, QA evidence). Never inside the repositories it works on. */
export function stateDir(env: Record<string, string | undefined> = process.env): string {
  return join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "zynk")
}

/** Per-repository QA evidence folder: `<state>/evidence/<folder>-<hash of the absolute path>`. */
export function evidenceRoot(
  repoRoot: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const absolute = resolve(repoRoot)
  const hash = createHash("sha256").update(absolute).digest("hex").slice(0, REPO_KEY_HASH_CHARS)
  return join(stateDir(env), "evidence", `${basename(absolute)}-${hash}`)
}
