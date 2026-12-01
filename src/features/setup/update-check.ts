import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { stateDir } from "../../infrastructure/configuration/paths"
import { updateAvailable } from "./hermes-step"
import { GITHUB_REPO, PACKAGE_NAME } from "./install-source"

/** Checked at most once a day; the answer is cached in Zynk's state folder. */
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
const REGISTRY_TIMEOUT_MS = 5000
const HERMES_TIMEOUT_MS = 45_000
const REGISTRY_URL = `https://registry.npmjs.org/${PACKAGE_NAME}/latest`
const RELEASES_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`

interface CachedCheck {
  checkedAt: number
  zynkLatest?: string
  hermesUpdate?: boolean
}

/** Compares dotted versions numerically (`0.10.0` is newer than `0.9.3`); pre-release tags are ignored. */
export function isNewer(candidate: string, current: string): boolean {
  const parts = (v: string) =>
    v
      .split("-")[0]!
      .split(".")
      .map((n) => Number(n) || 0)
  const a = parts(candidate)
  const b = parts(current)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }
  return false
}

async function fetchJson(url: string): Promise<Record<string, unknown> | undefined> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS) })
    return response.ok ? ((await response.json()) as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** A release tag as a version: `v0.3.0` is `0.3.0`. */
export const versionOfTag = (tag: string) => tag.replace(/^v/, "")

/** The newest release on npm or on GitHub, whichever is newer; Zynk installs from both. */
async function latestZynk(): Promise<string | undefined> {
  const [npm, github] = await Promise.all([fetchJson(REGISTRY_URL), fetchJson(RELEASES_URL)])
  const versions = [
    typeof npm?.version === "string" ? npm.version : undefined,
    typeof github?.tag_name === "string" ? versionOfTag(github.tag_name) : undefined,
  ].filter((v): v is string => !!v)
  return versions.reduce<string | undefined>((best, v) => (!best || isNewer(v, best) ? v : best), undefined)
}

async function hermesHasUpdate(): Promise<boolean | undefined> {
  try {
    const proc = Bun.spawn(["hermes", "update", "--check"], {
      stdout: "pipe",
      stderr: "ignore",
      stdin: "ignore",
    })
    const timer = setTimeout(() => proc.kill(), HERMES_TIMEOUT_MS)
    const [text, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]).finally(() =>
      clearTimeout(timer),
    )
    return code === 0 ? updateAvailable(text) : undefined
  } catch {
    return undefined
  }
}

/**
 * What is out of date, as one notice line, or undefined when everything is current or the check could
 * not run. Contacts the npm registry and Hermes' release channel at most once a day.
 */
export async function checkForUpdates(
  currentVersion: string,
  options: { now?: number; cacheFile?: string } = {},
): Promise<string | undefined> {
  const now = options.now ?? Date.now()
  const file = options.cacheFile ?? join(stateDir(), "update-check.json")
  let cached: CachedCheck | undefined
  try {
    cached = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as CachedCheck) : undefined
  } catch {
    cached = undefined
  }
  if (!cached || now - cached.checkedAt >= CHECK_INTERVAL_MS) {
    const [zynkLatest, hermesUpdate] = await Promise.all([latestZynk(), hermesHasUpdate()])
    cached = { checkedAt: now, zynkLatest, hermesUpdate }
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(cached))
    } catch {
      // A read-only state folder only means checking again next start.
    }
  }
  const parts = [
    cached.zynkLatest && isNewer(cached.zynkLatest, currentVersion) ? `Zynk ${cached.zynkLatest}` : undefined,
    cached.hermesUpdate ? "Hermes" : undefined,
  ].filter(Boolean)
  return parts.length ? `Update available: ${parts.join(" and ")}. Run \`zynk update\`.` : undefined
}
