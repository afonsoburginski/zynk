import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { userInfo } from "node:os"
import { join } from "node:path"
import type { SetupContext } from "./context"
import { syncPack } from "./pack"
import { mustSucceed, type SetupStep, type StepState } from "./step"
import { installUserService, userServiceActive, type UserService } from "./user-service"

/** The key that keeps other local processes from spending model quota through the bridge. */
const BRIDGE_KEY_BYTES = 32
/** Embeddings run locally; this model is small enough for a CPU-only machine. */
const EMBED_MODEL = "nomic-embed-text"
/** The template's placeholders, replaced on first install. */
const USER_ID_PLACEHOLDER = "CHANGE-ME"
/** Pulling the embedding model can take minutes on a slow link. */
const PULL_TIMEOUT_MS = 15 * 60_000

/** The compose project name set in docker-compose.yml; status queries use it, so they need no file. */
const COMPOSE_PROJECT = "zynk-mem0"
/** Qdrant and Ollama. */
const STORE_CONTAINERS = 2

const compose = (ctx: SetupContext) => [
  "docker",
  "compose",
  "-f",
  join(ctx.packTarget, "mem0", "docker-compose.yml"),
]
const bridge = (ctx: SetupContext): UserService => ({
  name: "zynk-mem0-bridge",
  description: "Zynk mem0 extraction bridge (OpenAI-compatible endpoint over Hermes' auxiliary model)",
  exec: join(ctx.packTarget, "mem0", "claude-bridge.sh"),
})
const configPath = (ctx: SetupContext) => join(ctx.hermesHome, "mem0.json")
const keyPath = (ctx: SetupContext) => join(ctx.hermesHome, "mem0-bridge.key")

async function dockerReady(ctx: SetupContext): Promise<string | undefined> {
  if ((await ctx.capture(["docker", "compose", "version"], { timeoutMs: 20_000 })).code !== 0)
    return "needs Docker with the compose plugin"
  if ((await ctx.capture(["docker", "info"], { timeoutMs: 20_000 })).code !== 0)
    return "Docker is installed but not running"
  return undefined
}

/** Creates the bridge key once and writes mem0.json from the template, keeping what the user set. */
function writeConfig(ctx: SetupContext): void {
  if (!existsSync(keyPath(ctx)))
    writeFileSync(keyPath(ctx), randomBytes(BRIDGE_KEY_BYTES).toString("hex"), { mode: 0o600 })
  const key = readFileSync(keyPath(ctx), "utf8").trim()
  const template = JSON.parse(readFileSync(join(ctx.packTarget, "mem0", "mem0.example.json"), "utf8"))
  const config = existsSync(configPath(ctx)) ? JSON.parse(readFileSync(configPath(ctx), "utf8")) : template
  if (!config.user_id || config.user_id === USER_ID_PLACEHOLDER) config.user_id = userInfo().username
  config.oss ??= template.oss
  config.oss.llm ??= template.oss.llm
  config.oss.llm.config ??= {}
  config.oss.llm.config.api_key = key
  writeFileSync(configPath(ctx), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
}

/** mem0 sends telemetry unless told not to; nothing here should leave the machine. */
function disableTelemetry(ctx: SetupContext): void {
  const env = join(ctx.hermesHome, ".env")
  const current = existsSync(env) ? readFileSync(env, "utf8") : ""
  if (!/^MEM0_TELEMETRY=/m.test(current))
    writeFileSync(env, `${current}${current.endsWith("\n") || !current ? "" : "\n"}MEM0_TELEMETRY=false\n`)
}

export const memoryStep: SetupStep = {
  id: "memory",
  title: "Long-term memory (mem0)",
  recommended: true,
  async check(ctx): Promise<StepState> {
    const blocked = await dockerReady(ctx)
    const provider = (await ctx.capture(["hermes", "config", "get", "memory.provider"])).stdout.trim()
    const service = await userServiceActive(ctx, bridge(ctx))
    const running = blocked
      ? ""
      : (await ctx.capture(["docker", "compose", "-p", COMPOSE_PROJECT, "ps", "--status", "running", "-q"]))
          .stdout
    const store = running.trim().split("\n").filter(Boolean).length >= STORE_CONTAINERS
    const installed = provider === "mem0" && service && store
    const missing = [provider !== "mem0" && "provider", !service && "bridge", !store && "store"].filter(
      Boolean,
    )
    return {
      installed,
      blocked: installed ? undefined : blocked,
      detail: installed
        ? "mem0 with a local Qdrant store and Ollama embeddings"
        : `not set up (${missing.join(", ")})`,
    }
  },
  async apply(ctx) {
    syncPack(ctx)
    ctx.log("Starting the memory store and the embedder (Docker)")
    await mustSucceed(ctx, [...compose(ctx), "up", "-d"], "starting Qdrant and Ollama", {
      timeoutMs: PULL_TIMEOUT_MS,
    })
    ctx.log(`Pulling the embedding model ${EMBED_MODEL}`)
    await mustSucceed(
      ctx,
      [...compose(ctx), "exec", "-T", "ollama", "ollama", "pull", EMBED_MODEL],
      "pulling the embedding model",
      {
        timeoutMs: PULL_TIMEOUT_MS,
      },
    )
    writeConfig(ctx)
    disableTelemetry(ctx)
    ctx.log("Installing the extraction bridge as a user service")
    await installUserService(ctx, bridge(ctx))
    // The plugin may already be installed; the config below is what decides.
    await ctx.capture(["hermes", "plugins", "install", "mem0", "--yes-deps"], { timeoutMs: PULL_TIMEOUT_MS })
    await mustSucceed(ctx, ["hermes", "config", "set", "memory.provider", "mem0"], "selecting mem0 in Hermes")
    await mustSucceed(
      ctx,
      ["hermes", "config", "set", "memory.nudge_interval", "0"],
      "turning off memory nudges",
    )
    await ctx.capture(["hermes", "pm", "install"], { timeoutMs: PULL_TIMEOUT_MS })
    ctx.log("Memory is on. Restart a running Hermes gateway to load it: hermes gateway restart")
  },
}

export const memoryBridge = bridge
