import { describe, expect, test } from "bun:test"
import {
  CLIENT_COMMANDS,
  modelValue,
  resolveClientCommand,
  type ClientCommandContext,
  type PickerSpec,
} from "../../src/features/commands/hermes-client"

function harness(responses: Record<string, (params: Record<string, unknown>) => unknown>) {
  const calls: { method: string; params: Record<string, unknown> }[] = []
  const pickers: PickerSpec[] = []
  const notices: string[] = []
  const ctx: ClientCommandContext = {
    hermes: {
      request: async (method, params) => {
        calls.push({ method, params })
        const fn = responses[method]
        if (!fn) throw new Error(`unexpected ${method}`)
        return fn(params) as never
      },
    },
    sessionId: "s1",
    output: () => {},
    notice: (_l, text) => notices.push(text),
    openPicker: (spec) => pickers.push(spec),
    submitPrompt: async () => {},
    updateInfo: () => {},
    lastUserText: () => "previous question",
    refreshCommands: () => {},
    adoptSession: () => {},
  }
  return { ctx, calls, pickers, notices }
}

describe("hermes client commands", () => {
  test("resolves names and aliases, leaves other commands to slash.exec", () => {
    expect(resolveClientCommand("/model gpt-x")).toEqual({ name: "model", args: "gpt-x" })
    expect(resolveClientCommand("/background run tests")).toEqual({ name: "bg", args: "run tests" })
    expect(resolveClientCommand("/cron list")).toBeNull()
  })

  test("model values default to session scope like the Hermes picker", () => {
    expect(modelValue("claude-x --provider anthropic")).toBe("claude-x --provider anthropic --session")
    expect(modelValue("claude-x --global")).toBe("claude-x --global")
  })

  test("/model opens a provider-grouped picker and switches with config.set", async () => {
    const h = harness({
      "model.options": () => ({
        model: "m1",
        provider: "anthropic",
        providers: [
          {
            slug: "anthropic",
            name: "Anthropic",
            models: ["m1", "m2"],
            is_current: true,
            authenticated: true,
          },
          { slug: "openai", name: "OpenAI", models: ["g1"], authenticated: false, key_env: "OPENAI_API_KEY" },
        ],
      }),
      "config.set": (p) => ({ key: "model", value: String(p.value).split(" ")[0] }),
    })
    await CLIENT_COMMANDS.model!("", h.ctx)
    expect(h.calls[0]).toEqual({
      method: "model.options",
      params: { session_id: "s1", include_unconfigured: true },
    })
    const picker = h.pickers[0]!
    expect(picker.initialId).toBe("anthropic/m1")
    expect(picker.items.find((i) => i.id === "openai/g1")).toMatchObject({ disabled: true })
    await picker.onSelect(picker.items.find((i) => i.id === "anthropic/m2")!)
    expect(h.calls[1]).toEqual({
      method: "config.set",
      params: {
        key: "model",
        session_id: "s1",
        value: "m2 --provider anthropic --session",
        confirm_expensive_model: false,
      },
    })
  })

  test("expensive models need confirmation before switching", async () => {
    let confirmed = false
    const h = harness({
      "config.set": (p) => {
        if (!p.confirm_expensive_model)
          return { key: "model", confirm_required: true, confirm_message: "costly" }
        confirmed = true
        return { key: "model", value: "big" }
      },
    })
    await CLIENT_COMMANDS.model!("big", h.ctx)
    expect(h.pickers[0]!.footer).toBe("costly")
    await h.pickers[0]!.onSelect(h.pickers[0]!.items.find((i) => i.value === "switch")!)
    expect(confirmed).toBe(true)
  })

  test("/tools enable sends tools.configure for the session", async () => {
    const h = harness({ "tools.configure": () => ({ changed: ["web"], unknown: [], enabled_toolsets: [] }) })
    await CLIENT_COMMANDS.tools!("enable web", h.ctx)
    expect(h.calls[0]).toEqual({
      method: "tools.configure",
      params: { action: "enable", names: ["web"], session_id: "s1" },
    })
  })

  test("/retry undoes with retry intent before resubmitting", async () => {
    const h = harness({ "session.undo": () => ({ removed: 2 }) })
    await CLIENT_COMMANDS.retry!("", h.ctx)
    expect(h.calls[0]).toEqual({ method: "session.undo", params: { session_id: "s1", intent: "retry" } })
  })
})
