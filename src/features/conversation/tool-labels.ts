/**
 * Human labels for Hermes tool names. Unknown tools fall back to their raw name, so a new Hermes
 * tool still renders correctly, just less prettily.
 */

export type ToolCategory =
  | "read"
  | "edit"
  | "run"
  | "search"
  | "web"
  | "agent"
  | "plan"
  | "memory"
  | "media"
  | "other"

interface Label {
  verb: string
  running: string
  category: ToolCategory
}

const LABELS: Record<string, Label> = {
  read_file: { verb: "Read", running: "Reading", category: "read" },
  write_file: { verb: "Wrote", running: "Writing", category: "edit" },
  patch: { verb: "Edited", running: "Editing", category: "edit" },
  edit_file: { verb: "Edited", running: "Editing", category: "edit" },
  apply_patch: { verb: "Edited", running: "Editing", category: "edit" },
  terminal: { verb: "Ran", running: "Running", category: "run" },
  execute_code: { verb: "Executed", running: "Executing", category: "run" },
  process_manage: { verb: "Managed process", running: "Managing process", category: "run" },
  read_terminal: { verb: "Read terminal", running: "Reading terminal", category: "run" },
  close_terminal: { verb: "Closed terminal", running: "Closing terminal", category: "run" },
  search_files: { verb: "Searched", running: "Searching", category: "search" },
  session_search: { verb: "Searched sessions", running: "Searching sessions", category: "search" },
  web_search: { verb: "Searched the web", running: "Searching the web", category: "web" },
  x_search: { verb: "Searched X", running: "Searching X", category: "web" },
  web_extract: { verb: "Fetched", running: "Fetching", category: "web" },
  browser_exec: { verb: "Browser", running: "Using browser", category: "web" },
  browser_cdp: { verb: "Browser", running: "Using browser", category: "web" },
  delegate_task: { verb: "Delegated", running: "Delegating", category: "agent" },
  clarify: { verb: "Asked", running: "Asking", category: "agent" },
  todo_list: { verb: "Updated plan", running: "Planning", category: "plan" },
  todo: { verb: "Updated plan", running: "Planning", category: "plan" },
  memory: { verb: "Memory", running: "Updating memory", category: "memory" },
  skill_view: { verb: "Loaded skill", running: "Loading skill", category: "memory" },
  skills_list: { verb: "Listed skills", running: "Listing skills", category: "memory" },
  skill_manage: { verb: "Managed skill", running: "Managing skill", category: "memory" },
  vision_analyze: { verb: "Looked at", running: "Looking at", category: "media" },
  image_generate: { verb: "Generated image", running: "Generating image", category: "media" },
  video_analyze: { verb: "Watched", running: "Watching", category: "media" },
  cronjob_manage: { verb: "Scheduled", running: "Scheduling", category: "plan" },
}

export function describeTool(name: string): Label {
  if (LABELS[name]) return LABELS[name]!
  if (name.startsWith("browser_")) return { verb: "Browser", running: "Using browser", category: "web" }
  if (name.startsWith("mcp_") || name.includes("__")) {
    const short = name.split("__").pop() ?? name
    return { verb: short.replace(/_/g, " "), running: short.replace(/_/g, " "), category: "other" }
  }
  const human = name.replace(/_/g, " ")
  return { verb: human.charAt(0).toUpperCase() + human.slice(1), running: human, category: "other" }
}

const CATEGORY_NOUN: Record<ToolCategory, [string, string]> = {
  read: ["read", "reads"],
  edit: ["edit", "edits"],
  run: ["command", "commands"],
  search: ["search", "searches"],
  web: ["web call", "web calls"],
  agent: ["delegation", "delegations"],
  plan: ["plan update", "plan updates"],
  memory: ["memory op", "memory ops"],
  media: ["media op", "media ops"],
  other: ["tool call", "tool calls"],
}

/** "3 reads, 2 commands" from a list of tool names, largest group first. */
export function summarizeTools(names: string[]): string {
  const counts = new Map<ToolCategory, number>()
  for (const n of names) {
    const c = describeTool(n).category
    counts.set(c, (counts.get(c) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `${n} ${CATEGORY_NOUN[c][n === 1 ? 0 : 1]}`)
    .join(", ")
}
