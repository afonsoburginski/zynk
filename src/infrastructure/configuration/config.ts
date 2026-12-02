import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { z } from "zod"

export const CONFIG_VERSION = 1

/** Sections the sidebar can show; `sidebar.sections` lists the visible ones in display order. */
export const SIDEBAR_SECTIONS = ["activity", "changes", "session", "links"] as const
export type SidebarSection = (typeof SIDEBAR_SECTIONS)[number]

/** Names the sections had before the redesign; a saved config that uses them keeps working. */
const RENAMED_SECTIONS: Record<string, SidebarSection> = {
  processes: "activity",
  files: "changes",
  metrics: "session",
}

/**
 * The old default order, renamed. A config saved before the redesign holds it only because it was
 * the default then, so it moves to today's default order (activity first).
 */
const OLD_DEFAULT_ORDER = ["session", "changes", "activity", "links"]

/** Sections that moved out of the sidebar; a saved config naming them still loads. */
const MOVED_SECTIONS = new Set(["history"])

const dropMoved = (names: unknown) =>
  Array.isArray(names) ? names.filter((name) => !MOVED_SECTIONS.has(name)) : names

const sectionList = z.array(
  z.preprocess(
    (name) => (typeof name === "string" ? (RENAMED_SECTIONS[name] ?? name) : name),
    z.enum(SIDEBAR_SECTIONS),
  ),
)

export const SIDEBAR_WIDTH_MIN = 24
export const SIDEBAR_WIDTH_MAX = 60
export const SIDEBAR_WIDTH_DEFAULT = 42

const SidebarSchema = z.object({
  enabled: z.boolean().default(false),
  width: z.number().int().min(SIDEBAR_WIDTH_MIN).max(SIDEBAR_WIDTH_MAX).default(SIDEBAR_WIDTH_DEFAULT),
  sections: z.preprocess(
    dropMoved,
    sectionList
      .min(1)
      .default([...SIDEBAR_SECTIONS])
      // A repeated section would mount two copies that fight over the same keys.
      .transform((sections) => [...new Set(sections)])
      .transform((sections) =>
        sections.join() === OLD_DEFAULT_ORDER.join() ? [...SIDEBAR_SECTIONS] : sections,
      ),
  ),
  /** Sections folded down to their header row. */
  collapsed: z.preprocess(
    dropMoved,
    sectionList.default([]).transform((sections) => [...new Set(sections)]),
  ),
})

export type SidebarConfig = z.infer<typeof SidebarSchema>

export const ConfigSchema = z.object({
  version: z.literal(CONFIG_VERSION).default(CONFIG_VERSION),
  theme: z.string().default("graphite"),
  density: z.enum(["compact", "comfortable"]).default("comfortable"),
  layout: z.enum(["minimal", "focus"]).default("minimal"),
  /** `reduced` freezes decorative animation (the welcome field); spinners still show activity. */
  motion: z.enum(["full", "reduced"]).default("full"),
  /** How the welcome mark is drawn: braille dots (finer) or shaded glyphs. */
  mark: z.enum(["braille", "glyph"]).default("braille"),
  /** A message sent while a task runs: add it to the task (steer), run it after (queue), or redirect. */
  busyInput: z.enum(["steer", "queue", "interrupt"]).default("steer"),
  /**
   * `ask` stops for every action Hermes flags as dangerous. `yolo` turns on Hermes' session yolo at
   * the start of each session: nothing is asked, while the deny rules and the hard floor still apply.
   */
  approvals: z.enum(["ask", "yolo"]).default("ask"),
  transcript: z
    .object({
      showReasoning: z.boolean().default(false),
      expandToolsByDefault: z.boolean().default(false),
    })
    .default({ showReasoning: false, expandToolsByDefault: false }),
  statusBar: z
    .object({
      items: z
        .array(z.enum(["mode", "model", "context", "tokens", "cwd", "branch", "session"]))
        .default(["model", "context", "cwd", "branch"]),
    })
    .default({ items: ["model", "context", "cwd", "branch"] }),
  /** Once a day, look for a newer Zynk on npm and a newer Hermes release, and say so. */
  updates: z.object({ check: z.boolean().default(true) }).default({ check: true }),
  /** Optional right-hand panel: activity, changes, session and shortcuts. Off by default. */
  sidebar: SidebarSchema.default({
    enabled: false,
    width: SIDEBAR_WIDTH_DEFAULT,
    sections: [...SIDEBAR_SECTIONS],
    collapsed: [],
  }),
})

export type ZynkConfig = z.infer<typeof ConfigSchema>

export function configPath(env: Record<string, string | undefined> = process.env): string {
  const base = env.XDG_CONFIG_HOME || join(homedir(), ".config")
  return env.ZYNK_CONFIG || join(base, "zynk", "config.json")
}

export interface LoadedConfig {
  config: ZynkConfig
  path: string
  warnings: string[]
}

/** Invalid files never crash startup: the defaults load and the problem is reported once. */
export function loadConfig(path = configPath()): LoadedConfig {
  if (!existsSync(path)) return { config: ConfigSchema.parse({}), path, warnings: [] }
  try {
    const parsed = ConfigSchema.safeParse(JSON.parse(readFileSync(path, "utf8")))
    if (parsed.success) return { config: parsed.data, path, warnings: [] }
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    return {
      config: ConfigSchema.parse({}),
      path,
      warnings: [`Invalid config at ${path}: ${issues.join("; ")}`],
    }
  } catch (error) {
    return { config: ConfigSchema.parse({}), path, warnings: [`Could not read ${path}: ${String(error)}`] }
  }
}

export function saveConfig(config: ZynkConfig, path = configPath()): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(ConfigSchema.parse(config), null, 2) + "\n")
}
