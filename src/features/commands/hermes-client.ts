/**
 * Hermes "client commands": the slash commands the stock Hermes TUI handles itself instead of
 * forwarding to the gateway's slash worker (/model opens a picker, /plugins a hub, ...). Each one
 * calls the same gateway method with the same parameters as `ui-tui/src/app/slash/commands/*`.
 * Commands not listed here still go to `slash.exec`.
 */
import type { SessionInfo } from "../../runtime/contracts/events"
import type { ClientCommandMethod } from "../../runtime/adapters/hermes/wire"

export interface PickerItem {
  id: string
  label: string
  detail?: string
  hint?: string
  group?: string
  disabled?: boolean
  value: string
}

export interface PickerSpec {
  title: string
  items: PickerItem[]
  placeholder?: string
  footer?: string
  initialId?: string
  onSelect: (item: PickerItem) => void | Promise<void>
}

export interface PickerModel {
  id: string
  featured: boolean
  reasoning: boolean
  fast: boolean
}

export interface PickerProvider {
  slug: string
  name: string
  authenticated: boolean
  keyEnv?: string
  models: PickerModel[]
}

export interface ModelPickerSpec {
  current: { model: string; provider: string }
  providers: PickerProvider[]
  onSwitch: (model: string, provider: string, global: boolean) => Promise<void>
}

export interface HermesRequester {
  request<T = Record<string, unknown>>(
    method: ClientCommandMethod,
    params: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<T>
}

export interface ClientCommandContext {
  hermes: HermesRequester
  sessionId: string
  output: (command: string, text: string) => void
  notice: (level: "info" | "warn" | "error" | "success", text: string) => void
  openPicker: (spec: PickerSpec) => void
  openModelPicker: (spec: ModelPickerSpec) => void
  submitPrompt: (text: string) => Promise<void>
  updateInfo: (info: Partial<SessionInfo>) => void
  lastUserText: () => string | undefined
  refreshCommands: () => void
  /** Switches the UI to a session the gateway just created (session.branch result). */
  adoptSession: (result: unknown) => void
}

type Handler = (args: string, ctx: ClientCommandContext) => Promise<void>

/** Mirrors Hermes' VALID_REASONING_EFFORTS (apps/shared/src/reasoning-effort.ts). */
export const REASONING_EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const

interface ModelProvider {
  slug: string
  name: string
  models?: string[] | null
  is_current?: boolean | null
  authenticated?: boolean | null
  key_env?: string | null
  warning?: string | null
  featured_models?: string[] | null
  capabilities?: Record<string, { fast?: boolean; reasoning?: boolean }> | null
}

interface ConfigSetResult {
  key: string
  value?: string | boolean | null
  warning?: string | null
  confirm_required?: boolean | null
  confirm_message?: string | null
  deferred?: boolean | null
  info?: Record<string, unknown> | null
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v))

function reportSet(ctx: ClientCommandContext, label: string, r: ConfigSetResult) {
  if (r.warning) ctx.notice("warn", r.warning)
  if (r.value === null || r.value === undefined || r.value === "") {
    ctx.notice("warn", `${label}: Hermes returned no value`)
    return
  }
  ctx.notice("success", `${label}: ${str(r.value)}${r.deferred ? " (applies at the next turn)" : ""}`)
}

/** `config.set model` exactly as the Hermes picker sends it, including the expensive-model gate. */
async function switchModel(ctx: ClientCommandContext, value: string, confirm = false): Promise<void> {
  const r = await ctx.hermes.request<ConfigSetResult>("config.set", {
    key: "model",
    session_id: ctx.sessionId,
    value,
    confirm_expensive_model: confirm,
  })
  if (r.confirm_required) {
    ctx.openPicker({
      title: "Expensive model",
      footer: r.confirm_message || r.warning || "This model costs significantly more per token.",
      items: [
        { id: "cancel", label: "Cancel", value: "cancel" },
        { id: "switch", label: "Switch anyway", value: "switch" },
      ],
      onSelect: (item) => (item.value === "switch" ? switchModel(ctx, value, true) : undefined),
    })
    return
  }
  reportSet(ctx, "Model", r)
  if (typeof r.value === "string") ctx.updateInfo({ model: r.value.split(/\s+/)[0] })
}

/** Accepts `name`, `name --provider slug` or `name --global`; defaults to session scope like Hermes. */
export function modelValue(args: string): string {
  const parts = args.trim().split(/\s+/).filter(Boolean)
  const global = parts.includes("--global")
  const kept = parts.filter((p) => p !== "--global" && p !== "--session" && p !== "--tui-session")
  return `${kept.join(" ")} ${global ? "--global" : "--session"}`
}

const model: Handler = async (args, ctx) => {
  if (args.trim()) return switchModel(ctx, modelValue(args))
  const r = await ctx.hermes.request<{ providers: ModelProvider[]; model?: string; provider?: string }>(
    "model.options",
    { session_id: ctx.sessionId, include_unconfigured: true },
    60_000,
  )
  const providers: PickerProvider[] = r.providers
    .map((p) => {
      const featured = new Set(p.featured_models ?? [])
      const ids = p.models?.length ? p.models : (p.featured_models ?? [])
      return {
        slug: p.slug,
        name: p.name,
        authenticated: p.authenticated !== false,
        keyEnv: p.key_env ?? undefined,
        models: ids.map((id) => ({
          id,
          featured: featured.has(id),
          reasoning: !!p.capabilities?.[id]?.reasoning,
          fast: !!p.capabilities?.[id]?.fast,
        })),
      }
    })
    // Current provider first, then connected ones by size; Hermes' own order breaks ties.
    .sort(
      (a, b) =>
        Number(b.slug === r.provider) - Number(a.slug === r.provider) ||
        Number(b.authenticated && b.models.length > 0) - Number(a.authenticated && a.models.length > 0),
    )
  ctx.openModelPicker({
    current: { model: r.model ?? "", provider: r.provider ?? "" },
    providers,
    onSwitch: (id, slug, global) =>
      switchModel(ctx, `${id} --provider ${slug} ${global ? "--global" : "--session"}`),
  })
}

const reasoning: Handler = async (args, ctx) => {
  const set = async (value: string) =>
    reportSet(
      ctx,
      "Reasoning",
      await ctx.hermes.request("config.set", { key: "reasoning", session_id: ctx.sessionId, value }),
    )
  if (args.trim()) return set(args.trim())
  const current = await ctx.hermes.request<{ value?: string; display?: string }>("config.get", {
    key: "reasoning",
    session_id: ctx.sessionId,
  })
  ctx.openPicker({
    title: "Reasoning effort",
    items: [...REASONING_EFFORTS, "none"].map((level) => ({
      id: level,
      label: level,
      hint: level === current.value ? "current" : level === "none" ? "thinking off" : "",
      value: level,
    })),
    initialId: current.value ?? undefined,
    footer: "show / hide also toggle reasoning display: /reasoning show",
    onSelect: (item) => set(item.value),
  })
}

/** Toggles or sets a session config key the way Hermes' own commands do. */
function configKey(key: string, label: string, choices?: string[]): Handler {
  return async (args, ctx) => {
    if (args.trim()) {
      return reportSet(
        ctx,
        label,
        await ctx.hermes.request("config.set", { key, session_id: ctx.sessionId, value: args.trim() }),
      )
    }
    if (!choices) {
      // Bare /yolo and /verbose toggle server-side.
      return reportSet(ctx, label, await ctx.hermes.request("config.set", { key, session_id: ctx.sessionId }))
    }
    const current = await ctx.hermes.request<{ value?: string }>("config.get", {
      key,
      session_id: ctx.sessionId,
    })
    ctx.openPicker({
      title: label,
      items: choices.map((c) => ({ id: c, label: c, hint: c === current.value ? "current" : "", value: c })),
      initialId: current.value ?? undefined,
      onSelect: async (item) =>
        reportSet(
          ctx,
          label,
          await ctx.hermes.request("config.set", { key, session_id: ctx.sessionId, value: item.value }),
        ),
    })
  }
}

const personality: Handler = async (args, ctx) => {
  if (args.trim()) {
    return reportSet(
      ctx,
      "Personality",
      await ctx.hermes.request("config.set", {
        key: "personality",
        session_id: ctx.sessionId,
        value: args.trim(),
      }),
    )
  }
  const r = await ctx.hermes.request<{ value?: string }>("config.get", {
    key: "personality",
    session_id: ctx.sessionId,
  })
  ctx.notice("info", `Personality: ${r.value || "default"}. Set one with /personality <name>.`)
}

const compress: Handler = async (args, ctx) => {
  ctx.notice("info", "Compressing context…")
  const r = await ctx.hermes.request<Record<string, unknown>>(
    "session.compress",
    { session_id: ctx.sessionId, ...(args.trim() ? { focus_topic: args.trim() } : {}) },
    300_000,
  )
  if (r.message) return ctx.notice("info", str(r.message))
  const before = r.before_tokens ?? r.before_messages
  const after = r.after_tokens ?? r.after_messages
  ctx.notice(
    "success",
    r.compressed === false
      ? "Nothing to compress yet."
      : `Context compressed${before !== undefined && after !== undefined ? `: ${str(before)} → ${str(after)}${r.before_tokens !== undefined ? " tokens" : " messages"}` : ""}.`,
  )
}

const undo: Handler = async (_args, ctx) => {
  const r = await ctx.hermes.request<{ removed: number }>("session.undo", {
    session_id: ctx.sessionId,
    intent: "undo",
  })
  ctx.notice(
    r.removed ? "success" : "info",
    r.removed ? `Removed the last exchange (${r.removed} messages).` : "Nothing to undo.",
  )
}

const retry: Handler = async (_args, ctx) => {
  const last = ctx.lastUserText()
  if (!last) return ctx.notice("info", "Nothing to retry.")
  await ctx.hermes.request("session.undo", { session_id: ctx.sessionId, intent: "retry" })
  await ctx.submitPrompt(last)
}

const steer: Handler = async (args, ctx) => {
  if (!args.trim()) return ctx.notice("info", "Usage: /steer <message for the running turn>")
  const r = await ctx.hermes.request<{ status: string }>("session.steer", {
    session_id: ctx.sessionId,
    text: args.trim(),
  })
  ctx.notice(r.status === "rejected" ? "warn" : "success", `Steer ${r.status}.`)
}

const textResult =
  (method: "session.status", label: string): Handler =>
  async (_args, ctx) => {
    const r = await ctx.hermes.request<{ output: string }>(method, { session_id: ctx.sessionId })
    ctx.output(label, r.output)
  }

const usage: Handler = async (_args, ctx) => {
  const r = await ctx.hermes.request<Record<string, unknown>>("session.usage", { session_id: ctx.sessionId })
  const rows: [string, unknown][] = [
    ["model", r.model],
    ["input tokens", r.input],
    ["output tokens", r.output],
    ["reasoning tokens", r.reasoning],
    ["total tokens", r.total],
    ["API calls", r.calls],
    [
      "context",
      r.context_used !== undefined
        ? `${str(r.context_used)} / ${str(r.context_max)} (${str(r.context_percent)}%)`
        : undefined,
    ],
    [
      "cache hit",
      r.cache_hit_pct !== undefined && r.cache_hit_pct !== null ? `${str(r.cache_hit_pct)}%` : undefined,
    ],
    ["compressions", r.compressions],
    [
      "cost",
      r.cost_usd !== undefined && r.cost_usd !== null ? `$${Number(r.cost_usd).toFixed(4)}` : undefined,
    ],
  ]
  ctx.output(
    "/usage",
    rows
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => `${k.padEnd(18)}${str(v)}`)
      .join("\n"),
  )
}

const title: Handler = async (args, ctx) => {
  const r = await ctx.hermes.request<{ title: string }>("session.title", {
    session_id: ctx.sessionId,
    ...(args.trim() ? { title: args.trim() } : {}),
  })
  ctx.notice("info", `Title: ${r.title || "(none)"}`)
}

const save: Handler = async (_args, ctx) => {
  const r = await ctx.hermes.request<{ file?: string }>("session.save", { session_id: ctx.sessionId })
  ctx.notice("success", r.file ? `Saved to ${r.file}` : "Session saved.")
}

const reloadMcp: Handler = async (args, ctx) => {
  const a = args.trim()
  const r = await ctx.hermes.request<{ status: string; message?: string }>(
    "reload.mcp",
    {
      session_id: ctx.sessionId,
      ...(a === "now" || a === "always" ? { confirm: true } : {}),
      ...(a === "always" ? { always: true } : {}),
    },
    120_000,
  )
  if (r.status === "confirm_required") {
    ctx.openPicker({
      title: "Reload MCP servers",
      footer: r.message ?? "Reloading MCP servers resets their connections.",
      items: [
        { id: "now", label: "Reload now", value: "now" },
        { id: "always", label: "Reload now and stop asking", value: "always" },
        { id: "cancel", label: "Cancel", value: "cancel" },
      ],
      onSelect: (item) => (item.value === "cancel" ? undefined : reloadMcp(item.value, ctx)),
    })
    return
  }
  ctx.notice("success", r.message || "MCP servers reloaded.")
}

const reloadEnv: Handler = async (_args, ctx) => {
  const r = await ctx.hermes.request<{ updated: number }>("reload.env", {})
  ctx.notice("success", `Environment reloaded (${r.updated} values updated).`)
}

const reloadSkills: Handler = async (_args, ctx) => {
  const r = await ctx.hermes.request<{ output: string }>("skills.reload", { session_id: ctx.sessionId })
  ctx.refreshCommands()
  ctx.output("/reload-skills", r.output || "Skills reloaded.")
}

const sideAgent =
  (method: "prompt.background" | "prompt.btw", label: string): Handler =>
  async (args, ctx) => {
    if (!args.trim()) return ctx.notice("info", `Usage: /${label} <prompt>`)
    const r = await ctx.hermes.request<{ task_id: string }>(method, {
      session_id: ctx.sessionId,
      text: args.trim(),
    })
    ctx.notice(
      "info",
      `${label === "bg" ? "Background task" : "Side question"} started (${r.task_id}). Results arrive as notices.`,
    )
  }

const plugins: Handler = async (_args, ctx) => {
  const open = async () => {
    const r = await ctx.hermes.request<{ plugins: { name: string; version: string; enabled: boolean }[] }>(
      "plugins.list",
      {},
    )
    ctx.openPicker({
      title: "Plugins",
      placeholder: "Search plugins",
      footer: "enter toggles  ·  changes may need a gateway restart",
      items: r.plugins.map((p) => ({
        id: p.name,
        label: p.name,
        detail: p.version && p.version !== "?" ? `v${p.version}` : "",
        hint: p.enabled ? "enabled" : "disabled",
        value: p.enabled ? "disable" : "enable",
      })),
      onSelect: async (item) => {
        const res = await ctx.hermes.request<Record<string, unknown>>("plugins.manage", {
          action: "toggle",
          name: item.id,
          enable: item.value === "enable",
        })
        ctx.notice(
          res.ok === false ? "error" : "success",
          `${item.id} ${item.value}d${res.restart_required ? " (restart Hermes to apply)" : ""}`,
        )
        await open()
      },
    })
  }
  await open()
}

const tools: Handler = async (args, ctx) => {
  const [action, ...names] = args.trim().split(/\s+/).filter(Boolean)
  if ((action === "enable" || action === "disable") && names.length) {
    const r = await ctx.hermes.request<{ changed: string[]; unknown: string[] }>("tools.configure", {
      action,
      names,
      session_id: ctx.sessionId,
    })
    if (r.unknown.length) ctx.notice("warn", `Unknown toolsets: ${r.unknown.join(", ")}`)
    return ctx.notice("success", r.changed.length ? `${action}d: ${r.changed.join(", ")}` : "No change.")
  }
  const open = async () => {
    const r = await ctx.hermes.request<{
      toolsets: { name: string; description: string; tool_count: number; enabled: boolean }[]
    }>("toolsets.list", { session_id: ctx.sessionId })
    const sorted = [...r.toolsets].sort(
      (a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name),
    )
    ctx.openPicker({
      title: "Toolsets",
      placeholder: "Search toolsets",
      footer: `${sorted.filter((t) => t.enabled).length} enabled  ·  enter toggles for this session`,
      items: sorted.map((t) => ({
        id: t.name,
        label: t.name,
        detail: t.description,
        hint: `${t.enabled ? "on " : "off"}  ${t.tool_count}`,
        group: t.enabled ? "Enabled" : "Available",
        value: t.enabled ? "disable" : "enable",
      })),
      onSelect: async (item) => {
        await tools(`${item.value} ${item.id}`, ctx)
        await open()
      },
    })
  }
  await open()
}

const agents: Handler = async (_args, ctx) => {
  const r = await ctx.hermes.request<{
    subagents?: {
      subagent_id: string
      goal?: string
      status?: string
      model?: string
      tool_count?: number
      last_tool?: string
      depth?: number
    }[]
    delegations?: { delegation_id: string; goal?: string; status: string; error?: string }[]
  }>("subagent.list", { session_id: ctx.sessionId })
  const subs = r.subagents ?? []
  const failed = r.delegations ?? []
  if (!subs.length && !failed.length) return ctx.notice("info", "No subagents for this conversation.")
  ctx.output(
    "/agents",
    [
      ...subs.map(
        (s) =>
          `${"  ".repeat(s.depth ?? 0)}${s.status ?? "?"}  ${s.goal ?? s.subagent_id}${s.model ? `  [${s.model}]` : ""}${s.tool_count ? `  ${s.tool_count} tools` : ""}${s.last_tool ? `, last ${s.last_tool}` : ""}`,
      ),
      ...failed.map((d) => `failed  ${d.goal ?? d.delegation_id}${d.error ? `: ${d.error}` : ""}`),
    ].join("\n"),
  )
}

const skills: Handler = async (args, ctx) => {
  const query = args.trim()
  if (query) {
    const r = await ctx.hermes.request<{
      results?: { name?: string; description?: string; identifier?: string }[]
    }>("skills.manage", { action: "search", query }, 60_000)
    return ctx.output(
      `/skills ${query}`,
      (r.results ?? []).map((h) => `${h.name ?? h.identifier}  ${h.description ?? ""}`).join("\n") ||
        "No matches in the skills hub.",
    )
  }
  const r = await ctx.hermes.request<{ skills?: Record<string, string[]> }>("skills.manage", {
    action: "list",
  })
  const items: PickerItem[] = []
  for (const [category, names] of Object.entries(r.skills ?? {})) {
    for (const name of names)
      items.push({ id: `${category}/${name}`, label: `/${name}`, group: category, value: name })
  }
  ctx.openPicker({
    title: "Skills",
    placeholder: "Search installed skills",
    footer: "enter inserts the skill command  ·  /skills <query> searches the hub",
    items,
    onSelect: (item) => ctx.submitPrompt(`/${item.value}`),
  })
}

const branch: Handler = async (args, ctx) => {
  const r = await ctx.hermes.request<{ session_id: string; title: string }>("session.branch", {
    session_id: ctx.sessionId,
    ...(args.trim() ? { name: args.trim() } : {}),
  })
  ctx.adoptSession(r)
  ctx.notice("success", `Branched into "${r.title}".`)
}

export const CLIENT_COMMANDS: Record<string, Handler> = {
  model,
  reasoning,
  fast: configKey("fast", "Fast mode", ["normal", "fast", "ultrafast"]),
  busy: configKey("busy", "Busy input", ["queue", "steer", "interrupt"]),
  yolo: configKey("yolo", "YOLO mode"),
  verbose: configKey("verbose", "Verbose tool output"),
  personality,
  compress,
  undo,
  retry,
  steer,
  status: textResult("session.status", "/status"),
  usage,
  title,
  save,
  "reload-mcp": reloadMcp,
  reload: reloadEnv,
  "reload-skills": reloadSkills,
  bg: sideAgent("prompt.background", "bg"),
  btw: sideAgent("prompt.btw", "btw"),
  plugins,
  tools,
  agents,
  skills,
  branch,
}

/** Aliases Hermes registers for these commands. */
export const CLIENT_ALIASES: Record<string, string> = { background: "bg", compact: "compress" }

export function resolveClientCommand(line: string): { name: string; args: string } | null {
  const trimmed = line.trim().replace(/^\//, "")
  const [head = "", ...rest] = trimmed.split(/\s+/)
  const name = CLIENT_ALIASES[head] ?? head
  return CLIENT_COMMANDS[name] ? { name, args: rest.join(" ") } : null
}
