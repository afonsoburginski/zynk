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

## Configuration parity

Zynk does not replace Hermes' configuration: a session runs with whatever Hermes is configured to do, until you change it with `/model` or another client command. Checked on 2026-11-29 by opening a session through Zynk and comparing `toolsets.list`, `mcp.servers.status` and `commands.catalog` with the Hermes `config.yaml`:

- The model, provider and reasoning effort are the ones in the config.
- The enabled toolsets are the ones in the config; a toolset disabled there stays disabled.
- Every MCP server configured in Hermes connects and lists its tools.
- `commands.catalog` lists the installed skills and honors `skills.disabled`.

For the stdio fallback, launching through the Hermes environment and spawning the gateway directly gave identical results. The launch environment differs from the direct one in the terminal-config bridge (`TERMINAL_*`) and an extra install path in `PYTHONPATH`, which is why the fallback uses it first.

## Handshake

1. Gateway emits event `gateway.ready` (payload: `skin`, `change_events`, `replay_epoch`). Measured 1.2 to 1.6 s on an M-series Mac.
2. Zynk calls `client.capabilities {server_requests: true}`; the result lists the server requests the gateway may send.
3. Zynk loads `apps/shared/src/gateway-contract.openrpc.json` from the install to know which methods exist (251 methods in this version) and gates features on them.

## Methods used

The names Zynk calls are listed in `src/runtime/adapters/hermes/wire.ts` and checked against the installed OpenRPC document by the contract test. The main ones:

- `session.create`: new session (`cwd`, `cols`, and `source: "zynk"` over stdio or `source: "tui"` over WebSocket).
- `session.resume`: resume a stored session, returns the projected history.
- `session.list`: the session picker.
- `session.close`: cleanup on exit in headless mode (the WebSocket surface uses `session.detach`).
- `session.interrupt`: Esc, Ctrl+C, headless timeout.
- `prompt.submit`: send a turn; the result status is `streaming`, `queued`, `steered` or `redirected`.
- `commands.catalog`: commands and skills for the palette.
- `complete.path`: `@` completion, resolved through the session's terminal backend.
- `complete.slash`: available; Zynk ranks locally from the catalog.
- `slash.exec`: run Hermes slash commands; `send` and `skill` results are submitted as prompts, `prefill` fills the composer.

## Hermes client commands

The stock Hermes TUI handles a set of slash commands itself instead of sending them to the gateway's slash worker. Zynk implements the same ones in `src/features/commands/hermes-client.ts`, calling the same methods with the same parameters as `ui-tui/src/app/slash/commands/*`:

| Command                                    | Gateway call                                                                                                             | Zynk UI                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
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
| `/tools [enable\|disable names]`           | `toolsets.list`, `tools.configure`                                                                                       | Grouped toggle list (enabled / available)                                                                                      |
| `/skills [query]`                          | `skills.manage list` / `search`                                                                                          | Grouped list; hub search results                                                                                               |
| `/agents`                                  | `subagent.list`                                                                                                          | Output block                                                                                                                   |
| `/branch [name]`                           | `session.branch`                                                                                                         | Switches to the branched session                                                                                               |

Every other Hermes command (skills, quick commands, `/cron`, ...) still goes through `slash.exec`. The methods behind client commands are listed in `CLIENT_COMMAND_METHODS` and checked by the contract test. Not yet covered: `/rollback`, `/browser`, `/voice`, `/image`, `/journey`, `/replay`, `/setup`, and the TUI-only display toggles (`/mouse`, `/density`, `/details`, `/statusbar`, `/focus`, `/skin`, `/indicator`, `/pet`), which configure the stock TUI's renderer rather than the agent.

## The Zynk pack for Hermes (`zynk setup`)

Hermes works without any of this. The pack adds long-term memory, code retrieval and a working method on top of an existing Hermes install. Its sources are in `integrations/hermes/`; `zynk setup` installs it.

```
zynk setup [step...] [--yes] [--check]
```

The steps:

- `hermes`: install or update Hermes.
- `skills`: the five process skills.
- `memory`: mem0 long-term memory.
- `rag`: code retrieval with memo (optional).
- `distill`: the memory distill hook, for setups that do not use mem0.

Steps run in that order, since every step after `hermes` configures Hermes. Each step is idempotent, so rerunning it is safe. `zynk setup` first reports the state of each step, then installs what is missing: it asks about each step on a terminal, installs the recommended ones with `--yes` (`-y`), and installs exactly the steps you name (`zynk setup skills memory`). Without a terminal, `--yes` and step names, it only prints how to proceed. `--check` only reports and changes nothing.

The recommended steps are `hermes`, `skills`, `memory` and `rag`. A step whose prerequisite is missing (Docker for `memory`, the `memo` CLI for `rag`) is reported as blocked and skipped. `distill` is never recommended, because mem0 does the same job. `zynk setup` exits with 1 when a step fails.

The files the services need (the bridge, the compose file, the hook scripts) are copied to `~/.local/share/zynk/hermes/`, so upgrading the npm package never breaks a running service.

To update, run `zynk update`. It updates Zynk with the package manager that installed it (`bun add -g zynk@latest`; a git checkout updates with `git pull`), updates Hermes when `hermes update --check` reports a release, and refreshes the installed steps: it recopies the pack, relinks the skills if they are installed and restarts the bridge if it is running. Once a day the TUI checks the npm registry for a newer Zynk and `hermes update --check` for Hermes, and shows a notice (see [Updates](CONFIGURATION.md#updates)). Turn it off with `"updates": { "check": false }`.

### Step `hermes`

Installs Hermes with its official installer (`curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash`). When Hermes is already installed, the step only runs when `hermes update --check` reports a release, and then runs `hermes update --yes`.

### Memory and retrieval (RAG)

What Hermes provides and how the pack uses it:

- **mem0** (`memory.provider: mem0`, OSS mode): facts extracted from every turn, semantic search and automatic dedup, recalled before each answer. Installed by the `memory` step.
- **`session_search` tool**: past conversations in `state.db` (full-text search), summarised by the auxiliary model. Part of Hermes.
- **MCP servers**: whatever the server indexes (for example a documentation or notes index). Configured in Hermes. The `rag` step adds one for code.
- **Built-in `MEMORY.md` / `USER.md`**: small notes that are always injected and are mirrored to mem0. Part of Hermes.

Hermes runs the built-in notes plus exactly one external memory provider. mem0 extracts facts in any language by itself, so the distill hook below is only for setups that keep the built-in `holographic` provider.

### Step `memory`: mem0 with a local store

Everything the step starts listens on loopback only, and it needs Docker with the compose plugin, running.

- **Store**: Qdrant server in Docker (`integrations/hermes/mem0/docker-compose.yml`), so every Hermes process (Zynk, the CLI, the gateway) shares one store. A local-file Qdrant would lock it to one process.
- **Embeddings**: `nomic-embed-text` (768 dimensions) on Ollama in the same compose file, reached through Ollama's OpenAI-compatible `/v1/embeddings`. The model is small enough for a CPU-only machine.
- **Fact extraction**: through the mem0 bridge (in `integrations/hermes/mem0/`). mem0's OSS SDK talks to an LLM only with an API key, while Hermes may reach its provider through a login. The bridge is an OpenAI-compatible endpoint (`127.0.0.1:8765/v1`) that turns each request into one Hermes `call_llm` on the auxiliary task `mem0_extract`. The credential stays inside Hermes, any provider configured in Hermes works, and the model is chosen with `auxiliary.mem0_extract` (see Model routing below).
- **Bridge key**: loopback is open to every local process, so the bridge accepts only requests that carry the key in `$HERMES_HOME/mem0-bridge.key`. The step writes the key (random, readable only by you) and sets it as mem0's `api_key`. Request bodies are capped at 1 MiB.
- **Service**: the bridge runs as the user service `zynk-mem0-bridge`: systemd on Linux, launchd on macOS.
- **Config**: `$HERMES_HOME/mem0.json` (template `mem0/mem0.example.json`): `mode: oss`, a stable `user_id` (your OS username unless you set another), `sync_max_chars: 1200`. `MEM0_TELEMETRY=false` goes in `$HERMES_HOME/.env`. The step also installs Hermes' mem0 plugin and sets `memory.provider: mem0` and `memory.nudge_interval: 0` in the Hermes config, since mem0 extracts on its own.
- **After the step**: restart a running Hermes gateway so it loads the provider (`hermes gateway restart`).

### Step `rag`: code retrieval with memo

Optional. [memo](https://github.com/YoungY620/memo) is a third-party CLI (MIT) that keeps a semantic index of a repository in a `.memo/` folder (modules and structure, interfaces, user stories and flows, TODOs and decisions) and serves it over MCP. Instead of reading a whole codebase, the agent walks the index with the two tools memo exposes, `memo_list_keys` and `memo_get_value`.

When `memo` is on `PATH`, `zynk setup rag` registers the memo MCP server in Hermes (`hermes mcp add memo --command <memo> --args mcp -p <current directory>`), so run it from the project you want indexed. memo needs an index before the tools return anything: run `memo scan` once in the project, or keep `memo watch` running (see the memo README). memo is not part of Zynk, and its folder lives in your repository, unlike Zynk's own state, which stays under `~/.local/state/zynk/`.

The `zynk-memory` skill tells the agent to query this index for questions about the code's structure and past decisions, and to trust the code when the two disagree.

### Model routing

Models are configured in Hermes, not in Zynk. A recommendation that saves money and rate limit: keep your strongest model for the main coding turn, and route the frequent background (auxiliary) tasks to a cheaper, faster one. These are the tasks worth routing:

- `title_generation`: session titles.
- `side_question`: `/btw` questions.
- `compression`: context compression.
- `background_review`: Hermes' background review.
- `mem0_extract`: fact extraction for mem0 (only with the `memory` step).

An example for the Hermes `config.yaml`. Replace the placeholders with a provider and model you have configured:

```yaml
auxiliary:
  title_generation: { provider: <cheap-provider>, model: <cheap-model> }
  side_question: { provider: <cheap-provider>, model: <cheap-model> } # /btw
  compression: { provider: <cheap-provider>, model: <cheap-model> }
  background_review: { provider: <cheap-provider>, model: <cheap-model> }
  mem0_extract:
    provider: <cheap-provider>
    model: <cheap-model>
    fallback_chain: [{ provider: <other-provider>, model: <other-model> }]
```

Unrouted auxiliary tasks fall back to the main model, so route every frequent task explicitly. `/bg` always uses the session model; there is no key to route it. mem0 extraction expects structured output, so pick a model that follows output formats reliably for `mem0_extract`.

A separate Hermes profile (`hermes profile create <name> --clone`) can also use a different model for a kind of work, such as web research.

### Step `skills`: process skills

The step copies the pack and links its skills into `$HERMES_HOME/skills/zynk/`, and adds one line to `SOUL.md` (once, and only when `SOUL.md` does not already name `zynk-dev-method`) that makes them the default way of working.

- `zynk-dev-method`: understand, plan in the todo list, implement without per-step tests, make a test plan, run the gate once.
- `zynk-test-plan`: derive tests from the finished diff: risk per change, level per risk, one run, evidence.
- `zynk-orchestration`: delegate or not, write briefs for peers, model work as task graphs (waves, critical path, kanban `parents`), verify each wave.
- `zynk-memory`: retrieval order (mem0, past sessions, project sources, code wins) and what to store or never store.
- `zynk-economy`: where each kind of work should run, fast answers, condensed terminal output, context hygiene.

RTK (optional): Hermes' `rtk-rewrite` plugin (a `pre_tool_call` hook) rewrites terminal commands through `rtk rewrite` when `rtk` is on `PATH`, and fails open.

### Step `distill`: memory distill hook (holographic only)

Hermes' built-in auto-extract only matches English phrases ("I prefer", "we decided"), so conversations in other languages never produced facts. The hook runs on `on_session_end`, reads only the new user messages of the session from `state.db`, asks the auxiliary task `memory_distill` for durable facts written in English (preferences, decisions, conventions, tools; never secrets, contacts, financial or health data), filters them again locally, and stores them with `MemoryStore.add_fact` (duplicates are ignored). It answers the hook immediately and works in a detached child, keeps a per-session watermark, and logs to `$HERMES_HOME/logs/memory-distill.log`.

`zynk setup distill` installs the hook scripts into `$HERMES_HOME/hooks/` and prints the config below. Route the task and register the hook in the Hermes config:

```yaml
auxiliary:
  memory_distill: # route it explicitly: unrouted auxiliary tasks fall back to the main model
    provider: <cheap-provider>
    model: <cheap-model>
hooks:
  on_session_end:
    - command: "~/.hermes/hooks/memory-distill.sh"
      timeout: 10
```

Hermes asks for first-use consent of each shell hook; approve it once (interactive `hermes` prompt, or `hermes hooks test on_session_end` with `HERMES_ACCEPT_HOOKS=1`). Until approved, the hook is skipped.

**Fine-tuning:** not available. Hermes generates and compresses trajectories for training but does not train models; deferred.

## Events consumed

`gateway.ready`, `session.info`, `session.title`, `session.usage`, `message.start`, `message.delta`, `message.complete`, `thinking.delta`, `reasoning.delta`, `tool.start`, `tool.generating`, `tool.complete`, `todo.updated`, `status.update`, `notification.show`, `error`, `approval.cancelled`, `sessions.changed`, `btw.complete`, `background.complete`, `subagent.spawn_requested`, `subagent.start`, `subagent.progress`, `subagent.thinking`, `subagent.tool`, `subagent.complete`, `terminal.close`. Others are ignored, not guessed.

## Server requests answered

`approval` (`once|session|always|deny`), `clarify`, `secret`, `sudo`. With no UI handler the adapter answers deny / empty.

## Verification

- `tests/contract/hermes-contract.test.ts` asserts every name above is declared by the installed OpenRPC document.
- `tests/integration/hermes-live.test.ts` (opt-in) creates a session, streams a real turn, lists commands and sessions.
- Live TUI check: `scripts/live-frames.tsx`.

## Known limitations

- `reasoning.available` and verbose reasoning are not rendered yet (`showReasoning` config is reserved).
- `subagent.steer` is not used; the Workflow view lists subagents (`subagent.list`), shows their live transcript (`subagent.tail`) and can interrupt them (`subagent.interrupt`).
- Event replay (`session.events.since`) is not used. After a dropped socket Zynk reconnects and calls `session.resume` for every session it holds.
- ACP adapter: not implemented. Hermes ships `acp_adapter/`; it is the planned secondary adapter.
