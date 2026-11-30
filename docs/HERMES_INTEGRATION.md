# Hermes integration

Verified against Hermes Agent upstream caafe53 (2026-11-19) on 2026-11-30.

## Transport and launch

### Attached to the profile gateway (default)

Current Hermes refuses a standalone stdio gateway while the profile's gateway runs ("owned by a running gateway; attach to it instead"); the stock TUI and Desktop attach to it over WebSocket. Zynk does the same (`src/runtime/adapters/hermes/ws-channel.ts`):

1. `hermes gateway attach --json --start` prints a grant (`url`, `protocols`) and starts the gateway when none runs. The ticket inside is single-use, valid 30 s, and never logged.
2. `new WebSocket(url, protocols)` on loopback, no `Origin` header; the server must accept the `hermes-gateway-v1` subprotocol. One JSON-RPC 2.0 object per text frame, still peer-to-peer.
3. On `gateway.ready`: `client.capabilities {server_requests: true}`, a `gateway.ping` every 15 s when `heartbeat` is set, then `runtime.describe`, whose `session_create.sources/parameters` decide which `session.create` keys Zynk may send (`source: "tui"`, `request_id`, `cwd`, `client: {name: "zynk"}`).
4. Sessions: `session.create` / `session.resume {display_projection: true}` return a `subscription_id`; `prompt.submit`, `session.steer` and `session.redirect` carry an `input_id`; admission answers `queued` even on an idle session, which Zynk reports as started. On exit Zynk calls `session.detach` (end reason `tui_shutdown`) instead of `session.close`, which does not exist on this surface; a detach never stops a running turn.
5. Approvals and clarifies arrive as `approval.request` / `clarify.request` events and are settled with `approval.respond` / `clarify.respond` and their exact parameter sets (`session_id`, `execution_generation`, `prompt_id`, `choice`/`answer`). Each prompt id is answered once; with no UI handler the answer is deny / empty.
6. A dropped socket (gateway restart, update, idle exit) reconnects with backoff (1 s doubling to 30 s, 8 attempts, `--recover` on the first 3), a fresh ticket, and `session.resume` of every held session. Only when every attempt fails does the UI report the runtime as gone.

Known Hermes bug (2026-11-30): with `display.runtime_footer.enabled: true`, the reply becomes a `FooteredReply` that `deepcopy` cannot rebuild, so `message.complete` is never published and every client waits forever. Keep the runtime footer off until it is fixed upstream.

### Private stdio gateway (fallback)

Used only when attach fails for a reason other than missing dependencies. It holds the profile, so no other Hermes client can start a gateway while Zynk runs.

- Zynk starts `src/runtime/adapters/hermes/bootstrap.py` with the interpreter from the `hermes` launcher. The shim asks Hermes to build the child environment with the same functions `hermes --tui` uses (`build_subprocess_env(scrub_secrets=False, inherit_profile_home=True)`, `apply_terminal_config_to_env`, launch cwd into `HERMES_CWD`/`TERMINAL_CWD`/`HERMES_TUI_CWD`, `main_tui_launch._apply_tui_python_env`), then `exec`s `python -m tui_gateway.entry`. Zynk copies none of that logic, so profile home, `.env`, terminal backend settings and the install's Python path follow whatever the installed Hermes does.
- If those functions are missing in a future Hermes, the shim exits with code 86 and Zynk falls back to a direct spawn (`PYTHONPATH=<root>`). `/doctor` shows which launch was used; the contract test fails if the functions disappear. `_apply_tui_python_env` is private to Hermes, a known coupling accepted for launch parity.
- The gateway itself loads `~/.hermes/.env` and `config.yaml`.
- Newline-delimited JSON-RPC 2.0 over stdio, peer-to-peer. stderr goes to the Zynk log.

## Configuration parity (verified 2026-11-29)

A session opened through Zynk, checked with `toolsets.list` and `mcp.servers.status`, against the user's `config.yaml`:

- Model `claude-sonnet-5-5` (provider `anthropic`), reasoning effort `medium`.
- 14 of 64 toolsets enabled (21 tools). The toolsets disabled in config (`tts`, `image_gen`, `computer_use`, `browser`) stay disabled.
- All 6 configured MCP servers connected: github (50 tools), linkedin (15), portfolio (16), afonso-dataset (5), studio-dev (4), stormz (32).
- `commands.catalog` reports 109 skills, honoring `skills.disabled`.

The Hermes-environment launch and the direct fallback produced identical results on this machine. The launch environment differs from the direct one in the terminal-config bridge (`TERMINAL_*`) and an extra install path in `PYTHONPATH`, which is why it is the default.

## Handshake

1. Gateway emits event `gateway.ready` (payload: `skin`, `change_events`, `replay_epoch`). Measured ~1.2–1.6 s on an M-series Mac.
2. Zynk calls `client.capabilities {server_requests: true}`; the result lists the server requests the gateway may send.
3. Zynk loads `apps/shared/src/gateway-contract.openrpc.json` from the install to know which methods exist (251 methods in this version) and gates features on them.

## Methods used

| Method              | Purpose                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `session.create`    | New session (`cwd`, `cols`, `source: "zynk"`)                                                            |
| `session.resume`    | Resume stored session, returns projected history                                                         |
| `session.list`      | Session picker                                                                                           |
| `session.close`     | Cleanup on exit (headless)                                                                               |
| `session.interrupt` | Esc / Ctrl+C / headless timeout                                                                          |
| `prompt.submit`     | Send a turn; result status `streaming`, `queued`, `steered` or `redirected`                              |
| `commands.catalog`  | Commands and skills for the palette                                                                      |
| `complete.path`     | `@` completion (resolved through the session's terminal backend)                                         |
| `complete.slash`    | Available; Zynk ranks locally from the catalog                                                           |
| `slash.exec`        | Run Hermes slash commands; `send`/`skill` results are submitted as prompts, `prefill` fills the composer |

## Hermes client commands

The stock Hermes TUI handles a set of slash commands itself instead of sending them to the gateway's slash worker. Zynk implements the same ones in `src/features/commands/hermes-client.ts`, calling the same methods with the same parameters as `ui-tui/src/app/slash/commands/*`:

| Command                                    | Gateway call                                                                                                             | Zynk UI                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| `/model [name]`                            | `model.options` (with `include_unconfigured`), `config.set model` (`<model> --provider <slug> --session`, or `--global`) | Provider-grouped picker; current model marked; providers without credentials listed but disabled; expensive-model confirmation |
| `/reasoning [level]`                       | `config.get` / `config.set reasoning`                                                                                    | Level picker                                                                                                                   |
| `/fast`, `/busy`                           | `config.get` / `config.set`                                                                                              | Choice picker                                                                                                                  |
| `/yolo`, `/verbose`                        | `config.set` (toggle)                                                                                                    | Notice                                                                                                                         |
| `/personality [name]`                      | `config.get` / `config.set personality`                                                                                  | Notice                                                                                                                         |
| `/compress [focus]`                        | `session.compress`                                                                                                       | Before/after notice                                                                                                            |
| `/undo`, `/retry`                          | `session.undo` (`intent: undo` or `retry`), then resubmit                                                                | Notice                                                                                                                         |
| `/steer <text>`                            | `session.steer`                                                                                                          | Notice                                                                                                                         |
| `/status`, `/usage`                        | `session.status`, `session.usage`                                                                                        | Output block                                                                                                                   |
| `/title`, `/save`                          | `session.title`, `session.save`                                                                                          | Notice                                                                                                                         |
| `/reload-mcp`, `/reload`, `/reload-skills` | `reload.mcp` (with confirmation flow), `reload.env`, `skills.reload`                                                     | Notice, confirmation picker                                                                                                    |
| `/bg`, `/btw`                              | `prompt.background`, `prompt.btw`                                                                                        | Notice with task id                                                                                                            |
| `/plugins`                                 | `plugins.list`, `plugins.manage toggle`                                                                                  | Toggle list                                                                                                                    |
| `/tools [enable                            | disable names]`                                                                                                          | `toolsets.list`, `tools.configure`                                                                                             | Grouped toggle list (enabled / available) |
| `/skills [query]`                          | `skills.manage list` / `search`                                                                                          | Grouped list; hub search results                                                                                               |
| `/agents`                                  | `subagent.list`                                                                                                          | Output block                                                                                                                   |
| `/branch [name]`                           | `session.branch`                                                                                                         | Switches to the branched session                                                                                               |

Every other Hermes command (skills, quick commands, `/cron`, ...) still goes through `slash.exec`. The methods behind client commands are listed in `CLIENT_COMMAND_METHODS` and checked by the contract test. Not yet covered: `/rollback`, `/browser`, `/voice`, `/image`, `/journey`, `/replay`, `/setup`, and the TUI-only display toggles (`/mouse`, `/density`, `/details`, `/statusbar`, `/focus`, `/skin`, `/indicator`, `/pet`), which configure the stock TUI's renderer rather than the agent.

## Memory and retrieval (RAG)

What Hermes provides and how Zynk uses it, verified 2026-11-30:

| Source                                     | What it retrieves                                                                                     | State                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------- | --------------------------------- |
| mem0 (`memory.provider: mem0`, OSS mode)   | Facts extracted from every turn, semantic search, automatic dedup; recalled before each answer        | Working (setup below)             |
| `session_search` tool                      | Past conversations in `state.db` (FTS), summarised by the auxiliary model                             | Working                           |
| MCP servers (e.g. a personal dataset)      | Whatever the server indexes                                                                           | Working when configured in Hermes |
| Built-in `MEMORY.md` / `USER.md`           | Small always-injected notes, mirrored to mem0                                                         | Working                           |

Hermes runs the built-in notes plus exactly one external provider. mem0 extracts facts in any language by itself, so the holographic distill hook below is only for setups that keep `holographic`.

### mem0, local store with Claude extraction

`integrations/hermes/install.sh` sets it up; everything listens on loopback only.

- **Store**: Qdrant server in Docker (`integrations/hermes/mem0/docker-compose.yml`), so every Hermes process (Zynk, CLI, gateway) shares one store. Local-file Qdrant would lock it to one process.
- **Embeddings**: `nomic-embed-text` (768 dims) on Ollama in the same compose file, reached through Ollama's OpenAI-compatible `/v1/embeddings`. Anthropic has no embeddings API, and this model is small enough for a CPU-only machine.
- **Extraction LLM**: Claude, through `integrations/hermes/mem0/claude_bridge.py`. mem0's OSS SDK needs an API key, while Hermes reaches Claude through the Claude Code OAuth login. The bridge is an OpenAI-compatible endpoint (`127.0.0.1:8765/v1`) that turns each request into one Hermes `call_llm` on the auxiliary task `mem0_extract`, so the credential stays inside Hermes and the model is chosen in Hermes config. It runs as the user service `zynk-mem0-bridge`.
- **Config**: `$HERMES_HOME/mem0.json` (template `mem0/mem0.example.json`): `mode: oss`, a stable `user_id`, `sync_max_chars: 1200`. `MEM0_TELEMETRY=false` in `.env`. `memory.nudge_interval: 0`, since mem0 extracts on its own.

### Model routing

The Claude subscription is kept for the main coding turn; side work goes to the ChatGPT plan (`openai-codex`):

```yaml
auxiliary:
  title_generation: { provider: openai-codex, model: gpt-6-luna, fallback_chain: [{ provider: anthropic, model: claude-haiku-5-5 }] }
  side_question:    { provider: openai-codex, model: gpt-6-luna, fallback_chain: [{ provider: anthropic, model: claude-haiku-5-5 }] }  # /btw
  compression:      { provider: openai-codex, model: gpt-6-luna, fallback_chain: [{ provider: anthropic, model: claude-haiku-5-5 }] }
  background_review: { provider: openai-codex, model: gpt-6-luna, fallback_chain: [{ provider: anthropic, model: claude-haiku-5-5 }] }
  mem0_extract:     { provider: anthropic, model: claude-haiku-5-5, fallback_chain: [{ provider: openai-codex, model: gpt-6-luna }] }
```

Unrouted auxiliary tasks fall back to the main model, so every frequent task is routed explicitly. `/bg` always uses the session model; there is no key to route it.

A `research` profile (`hermes profile create research --clone`, then `model.provider: openai-codex`) answers questions and does web research on the ChatGPT plan, with its own `SOUL.md` that answers from knowledge before reaching for tools. Use it as `research chat -q "..."`, `hermes -p research`, or as the assignee of kanban cards.

### Process skills

`integrations/hermes/skills/` is linked into `$HERMES_HOME/skills/zynk/` by the installer, and a line in `SOUL.md` makes them the default way of working:

| Skill                | Purpose                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `zynk-dev-method`    | Understand, plan in the todo list, implement without per-step tests, test plan, one gate run   |
| `zynk-test-plan`     | Derive tests from the finished diff: risk per change, level per risk, one run, evidence        |
| `zynk-orchestration` | Delegate or not, peer briefs, task graphs (waves, critical path, kanban `parents`), verify     |
| `zynk-memory`        | Retrieval order (mem0, sessions, project sources, code wins) and what to store or never store |
| `zynk-economy`       | Where each kind of work runs, fast answers, RTK, context hygiene                              |

RTK: Hermes' `rtk-rewrite` plugin (a `pre_tool_call` hook) rewrites terminal commands through `rtk rewrite` when `rtk` is on `PATH`, and fails open.

**Memory distill hook** (holographic only) (`integrations/hermes/`): Hermes' built-in auto-extract only matches English phrases ("I prefer", "we decided"), so conversations in other languages never produced facts. The hook runs on `on_session_end`, reads only new user messages of the session from `state.db`, asks the auxiliary task `memory_distill` for durable facts written in English (preferences, decisions, conventions, tools; never secrets, contacts, financial or health data), filters them again locally, and stores them with `MemoryStore.add_fact` (duplicates are ignored). It answers the hook immediately and works in a detached child, keeps a per-session watermark, and logs to `$HERMES_HOME/logs/memory-distill.log`.

Install: `integrations/hermes/install-memory-distill.sh`, then add to the Hermes config:

```yaml
auxiliary:
  memory_distill: # route it explicitly: unrouted auxiliary tasks fall back to the main model
    provider: cloudflare
    model: "@cf/qwen/qwen3.8-27b"
hooks:
  on_session_end:
    - command: "~/.hermes/hooks/memory-distill.sh"
      timeout: 10
```

Hermes asks for first-use consent of each shell hook; approve it once (interactive `hermes` prompt, or `hermes hooks test on_session_end` with `HERMES_ACCEPT_HOOKS=1`). Until approved, the hook is skipped.

**Fine-tuning:** not available. Hermes generates and compresses trajectories for training but does not train models; deferred.

## Events consumed

`session.info`, `session.title`, `session.usage`, `message.start`, `message.delta`, `message.complete`, `thinking.delta`, `reasoning.delta`, `tool.start`, `tool.generating`, `tool.complete`, `todo.updated`, `status.update`, `notification.show`, `error`, `approval.cancelled`, `sessions.changed`. Others are ignored, not guessed.

## Server requests answered

`approval` (`once|session|always|deny`), `clarify`, `secret`, `sudo`. With no UI handler the adapter answers deny / empty.

## Verification

- `tests/contract/hermes-contract.test.ts` asserts every name above is declared by the installed OpenRPC document.
- `tests/integration/hermes-live.test.ts` (opt-in) creates a session, streams a real turn, lists commands and sessions.
- Live TUI check: `scripts/live-frames.tsx`.

## Known limitations

- `reasoning.available` and verbose reasoning are not rendered yet (`showReasoning` config is reserved).
- Subagent methods (`subagent.list`, `subagent.tail`, `subagent.steer`) are discovered but not surfaced in the UI.
- WebSocket transport and event replay (`session.events.since`) are not used; a gateway crash ends the session with a visible error rather than reconnecting.
- ACP adapter: not implemented. Hermes ships `acp_adapter/`; it is the planned secondary adapter.
