import type { CommandEntry } from "../../runtime/contracts/runtime"

export type AppCommandId =
  | "help"
  | "new"
  | "sessions"
  | "clear"
  | "quit"
  | "theme"
  | "shortcuts"
  | "about"
  | "doctor"
  | "export"
  | "interrupt"
  | "workflow"
  | "qa"
  | "queue"
  | "now"
  | "git"
  | "sidebar"

export interface AppCommand {
  id: AppCommandId
  name: string
  aliases: string[]
  description: string
}

export const APP_COMMANDS: AppCommand[] = [
  { id: "help", name: "help", aliases: ["?"], description: "Show commands and keyboard shortcuts" },
  { id: "new", name: "new", aliases: [], description: "Start a new session" },
  {
    id: "qa",
    name: "qa",
    aliases: ["verify", "checks"],
    description: "Run the project's quality gates with live status and evidence",
  },
  {
    id: "workflow",
    name: "workflow",
    aliases: ["flow", "wf"],
    description: "Plan, turn timeline and live subagents (ctrl+w)",
  },
  {
    id: "queue",
    name: "queue",
    aliases: ["after"],
    description: "Run a message after the current task finishes: /queue <message>",
  },
  {
    id: "now",
    name: "now",
    aliases: ["redirect"],
    description: "Redirect the running task right away, keeping its work: /now <message>",
  },
  {
    id: "git",
    name: "git",
    aliases: ["review", "changes", "prs", "ci", "gh"],
    description: "Changes and diffs, pull requests and Actions runs (ctrl+g)",
  },
  {
    id: "sidebar",
    name: "sidebar",
    aliases: ["panel"],
    description: "Toggle the sidebar: metrics, files, processes (ctrl+b); /sidebar on|off",
  },
  { id: "sessions", name: "sessions", aliases: ["resume"], description: "Browse and resume past sessions" },
  { id: "clear", name: "clear", aliases: [], description: "Clear the visible transcript (history is kept)" },
  { id: "theme", name: "theme", aliases: [], description: "Switch color theme" },
  { id: "shortcuts", name: "shortcuts", aliases: ["keys"], description: "Show keyboard shortcuts" },
  { id: "export", name: "export", aliases: [], description: "Export the transcript as Markdown" },
  {
    id: "doctor",
    name: "doctor",
    aliases: [],
    description: "Show runtime, install and capability diagnostics",
  },
  { id: "about", name: "about", aliases: [], description: "About Zynk" },
  { id: "interrupt", name: "stop", aliases: ["cancel"], description: "Interrupt the running turn" },
  { id: "quit", name: "quit", aliases: ["exit", "q"], description: "Exit Zynk" },
]

/** Runtime commands that collide with an application command stay reachable under this prefix. */
export const RUNTIME_PREFIX = "hermes:"

export type PaletteEntry =
  | { scope: "app"; name: string; description: string; command: AppCommand }
  | {
      scope: "runtime"
      name: string
      description: string
      runtimeName: string
      category: string
      skill: boolean
    }

export function buildPalette(runtime: CommandEntry[]): PaletteEntry[] {
  const reserved = new Set(APP_COMMANDS.flatMap((c) => [c.name, ...c.aliases]))
  const entries: PaletteEntry[] = APP_COMMANDS.map((command) => ({
    scope: "app",
    name: command.name,
    description: command.description,
    command,
  }))
  for (const cmd of runtime) {
    const name = reserved.has(cmd.name) ? `${RUNTIME_PREFIX}${cmd.name}` : cmd.name
    entries.push({
      scope: "runtime",
      name,
      description: cmd.description,
      runtimeName: cmd.name,
      category: cmd.category,
      skill: cmd.source === "skill",
    })
  }
  return entries
}

export type ResolvedCommand =
  | { scope: "app"; command: AppCommand; args: string }
  | { scope: "runtime"; line: string }

/** Resolves a `/name args` line. App commands win; `/hermes:name` forces the runtime. */
export function resolveSlash(line: string): ResolvedCommand {
  const trimmed = line.trim().replace(/^\//, "")
  const [head = "", ...rest] = trimmed.split(/\s+/)
  const args = rest.join(" ")
  if (head.startsWith(RUNTIME_PREFIX)) {
    return { scope: "runtime", line: `/${head.slice(RUNTIME_PREFIX.length)}${args ? ` ${args}` : ""}` }
  }
  const command = APP_COMMANDS.find((c) => c.name === head || c.aliases.includes(head))
  if (command) return { scope: "app", command, args }
  return { scope: "runtime", line: `/${trimmed}` }
}

/**
 * Subsequence fuzzy score: consecutive and word-start matches score higher; null when not a match.
 */
export function fuzzyScore(query: string, target: string): number | null {
  if (!query) return 0
  const q = query.toLowerCase()
  const t = target.toLowerCase()
  if (t.startsWith(q)) return 1000 - t.length
  let score = 0
  let ti = 0
  let streak = 0
  for (const ch of q) {
    const found = t.indexOf(ch, ti)
    if (found < 0) return null
    streak = found === ti ? streak + 1 : 0
    const wordStart = found === 0 || /[\s:_\-/.]/.test(t[found - 1] ?? "")
    score += 10 + streak * 5 + (wordStart ? 15 : 0) - (found - ti)
    ti = found + 1
  }
  return score
}

/**
 * Multi-word search: every whitespace-separated token must match one of the fields (fuzzy or
 * substring). Returns the summed score, or null when any token misses. "opus 5" finds
 * "claude-opus-5-5"; field order sets priority (earlier fields score higher).
 */
export function matchScore(query: string, ...fields: (string | undefined)[]): number | null {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length) return 0
  let total = 0
  for (const token of tokens) {
    let best: number | null = null
    fields.forEach((field, i) => {
      if (!field) return
      const score = fuzzyScore(token, field)
      if (score !== null) best = Math.max(best ?? -Infinity, score - i * 150)
    })
    if (best === null) return null
    total += best
  }
  return total
}

/** Zynk commands first, then Hermes commands, then skills: skills are many and would bury the CLI. */
function rank(entry: PaletteEntry): number {
  if (entry.scope === "app") return 0
  return entry.skill ? 2 : 1
}

/** Typed queries still rank by relevance, but a skill must clearly out-match a command to beat it. */
const SKILL_PENALTY = 300

export function filterPalette(entries: PaletteEntry[], query: string, limit = 50): PaletteEntry[] {
  if (!query) {
    return [...entries].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).slice(0, limit)
  }
  return entries
    .map((entry) => {
      const nameScore = fuzzyScore(query, entry.name)
      const descScore = fuzzyScore(query, entry.description)
      const base = nameScore ?? (descScore !== null ? descScore - 200 : null)
      return { entry, score: base === null ? null : base - (rank(entry) === 2 ? SKILL_PENALTY : 0) }
    })
    .filter((x): x is { entry: PaletteEntry; score: number } => x.score !== null)
    .sort(
      (a, b) =>
        b.score - a.score || rank(a.entry) - rank(b.entry) || a.entry.name.localeCompare(b.entry.name),
    )
    .slice(0, limit)
    .map((x) => x.entry)
}
