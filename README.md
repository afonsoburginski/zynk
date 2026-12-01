# Zynk

Zynk is a terminal environment for [Hermes Agent](https://github.com/NousResearch/hermes-agent). It gives Hermes a calm conversation screen, plus live views of what the agent is doing: tool calls, subagents, changed files, Git and GitHub, and quality gates. It talks to Hermes through the structured `tui_gateway` JSON-RPC protocol, not by wrapping or scraping the Hermes TUI, so models, providers, memory, skills, MCP servers, tools, approvals and sessions all stay in Hermes and Zynk owns only the screen. Zynk also ships an optional setup pack (`zynk setup`) that adds long-term memory, code retrieval and a set of working-method skills to your Hermes install. It is built with Bun, TypeScript and [OpenTUI](https://github.com/anomalyco/opentui).

## Install

Linux and macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/afonsoburginski/zynk/main/install.sh | sh
```

The script (read it first at [install.sh](install.sh) if you like):

1. Installs Bun if it is missing.
2. Installs Zynk with `bun add -g zynk`.
3. Runs `zynk setup`. Its first step installs Hermes Agent with the official Hermes installer, or runs `hermes update` when Hermes is already there. The other steps install the Zynk pack for Hermes (see below). On a terminal, `zynk setup` asks about each step; without one it runs `zynk setup --yes`.

Set `ZYNK_SKIP_SETUP=1` to install only the CLI, `ZYNK_SETUP_ARGS` to pass your own arguments to `zynk setup` (for example `ZYNK_SETUP_ARGS="skills memory"`), or `ZYNK_VERSION` to pick a version.

Already have Bun and Hermes? Install only the terminal:

```bash
bun add -g zynk      # or try it once with: bunx zynk
```

Run `zynk setup` later whenever you want the pack.

## Quick start

```bash
cd your-project
zynk                              # interactive
zynk -p "summarize README.md"     # one headless turn, answer on stdout
zynk setup --check                # report what is installed
```

Inside the TUI:

- Type a message and press Enter. Shift+Enter adds a line.
- Type `/` for commands, Hermes commands and skills, or press Ctrl+K for the command palette.
- Ctrl+B shows the sidebar, Ctrl+W the Workflow view, Ctrl+G the Git and GitHub view, Ctrl+R the session picker.
- `/doctor` shows the Hermes install Zynk found, its capabilities, and the config and log paths.

All shortcuts are in [docs/KEYBINDINGS.md](docs/KEYBINDINGS.md).

## What the pack gives you

`zynk setup` installs the pack step by step. Each step is idempotent, so you can rerun it, and `zynk setup --check` only reports what is installed. On a terminal it asks before each step; `zynk setup <step>` runs only the steps you name.

- **Long-term memory** (step `memory`). [mem0](https://github.com/mem0ai/mem0) memory for Hermes: Qdrant and Ollama (`nomic-embed-text` embeddings) in Docker on loopback, and fact extraction through a small loopback bridge that calls Hermes' auxiliary model for the task `mem0_extract`. Any provider you configured in Hermes works. The store and the embeddings stay on your machine. The bridge is protected by a key in `$HERMES_HOME/mem0-bridge.key` and runs as a user service (systemd on Linux, launchd on macOS). Needs Docker.
- **Code retrieval, RAG** (step `rag`). Optional. When the third-party [`memo`](https://github.com/YoungY620/memo) CLI is on your `PATH`, Zynk registers its MCP server in Hermes for the project in the current directory. memo keeps a semantic index of a repository (architecture and key decisions) that the agent can query instead of reading every file. Run `memo scan` in the project once to build the index.
- **Process skills** (step `skills`). Five skills, linked into `$HERMES_HOME/skills/zynk`, plus one line in `SOUL.md` that makes them the default way of working: `zynk-dev-method` (understand, plan, implement, one test run at the end), `zynk-test-plan` (derive tests from the finished diff), `zynk-orchestration` (when and how to use subagents), `zynk-memory` (what to retrieve and store, and in which order) and `zynk-economy` (where each kind of work should run).
- **Hermes install or update** (step `hermes`). Installs Hermes with its official installer, or updates it.
- **Memory distill hook** (step `distill`). Only for setups that do not use mem0: a session-end hook that distils durable facts into Hermes' built-in holographic memory.

`zynk setup --yes` accepts the recommended steps: `hermes`, `skills`, `memory` when Docker is available, and `rag` when `memo` is installed. The files the services need are copied to `~/.local/share/zynk/hermes/`, so upgrading the npm package never breaks a running service.

Best practices that go with the pack, such as routing frequent background tasks to a cheaper model, are described in [docs/HERMES_INTEGRATION.md](docs/HERMES_INTEGRATION.md).

## Features

- Streaming conversation with incremental Markdown, tool-call rows with live state and duration, expandable results and inline diffs.
- Approval, clarify, secret and sudo requests answered inline. Deny is the default and Esc denies.
- Multiline composer with prompt history, `/` suggestions (Zynk commands, Hermes commands and skills), `@` path completion and large pastes collapsed to a token.
- Sessions: picker (Ctrl+R) and resume, interrupt with Esc, and messages sent while a task runs steer it (`/queue` runs after it, `/now` redirects it).
- Command palette (Ctrl+K), status bar with connection, model, context usage, cwd and branch.
- Headless mode: `zynk -p "..." --output text|json|jsonl` with an explicit approval policy and documented exit codes.
- Git and GitHub view (Ctrl+G, `/git`): changes with readable diffs (old and new line numbers, tinted added and removed lines), stage, commit and push, pull requests with checks, and Actions runs with jobs and logs. It uses your `git` and `gh`.
- Workflow view (Ctrl+W, `/workflow`): the agent's plan, a timeline of turns and actions, subagents and spawn trees as a Gantt or a graph, with interrupt for a running subagent.
- QA Center (`/qa`): detects the project's quality gates (package.json scripts, Cargo, ruff and pytest, or `.zynk/qa.json`), runs them with live status, keeps the logs as evidence and hands failures to the agent.
- Optional sidebar (Ctrl+B, `/sidebar`), resizable and foldable:
  - **Activity**: what is running now (the turn, subagents, background processes, a QA run, an approval waiting for you).
  - **Changes**: files changed against `HEAD`, with lines added and removed.
  - **Session**: context, tokens, cost when Hermes reports it, and the plan.
- Nine themes (`graphite` is the default), switched live with `/theme`.
- Only real state: every status, number and progress indicator comes from a runtime event, never from a guess.

## Requirements

- Linux or macOS.
- [Bun](https://bun.sh) 1.3 or newer (the install script installs it).
- [Hermes Agent](https://github.com/NousResearch/hermes-agent) with `hermes` on `PATH` (the install script installs it). Zynk reads the Hermes launcher to find the exact Python interpreter and source root. Override with `HERMES_ROOT` and `HERMES_PYTHON`.
- Docker, only for the `memory` step of `zynk setup`.

## Commands

```
zynk                          interactive TUI
zynk -p <prompt|->            one headless turn (stdin with -)
  --output text|json|jsonl       default text
  --approvals deny|once          default deny
  --timeout <seconds>            default 600
  --resume <id>  --cwd <dir>
zynk --resume <id>            resume a stored session
zynk setup [step...] [--yes] [--check]
zynk update
zynk --version | --help
```

`zynk setup` takes any of the steps `hermes`, `skills`, `memory`, `rag` and `distill`, for example `zynk setup skills memory`. Details of each step are in [docs/HERMES_INTEGRATION.md](docs/HERMES_INTEGRATION.md).

`zynk update` updates Zynk (`bun add -g zynk@latest`; a git checkout updates with `git pull`), updates Hermes when it has an update, and refreshes the installed pack steps (relinks the skills, recopies the service files, restarts the bridge).

Once a day the TUI checks the npm registry for a newer Zynk and runs `hermes update --check` for Hermes. When something is newer it shows a notice: run `zynk update`. Turn the check off with `"updates": { "check": false }` in the config.

## Configuration

Zynk reads `~/.config/zynk/config.json` (or `$ZYNK_CONFIG`). Theme, sidebar, status bar items, update check and the rest are in [docs/CONFIGURATION.md](docs/CONFIGURATION.md). Models, providers, MCP servers, skills and approvals are configured in Hermes, not in Zynk.

## Development

```bash
bun install
bun run start                        # interactive, from the checkout
bun run typecheck
bun test                             # unit, component and contract tests
bun run format:check
bun run test:integration             # real Hermes; spends model tokens
bun run scripts/live-frames.tsx      # drives the real TUI against Hermes and prints frames
bun run scripts/bench.tsx            # local rendering benchmarks
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before opening a pull request.

## Documentation

- [Product scope](docs/PRODUCT.md) and [roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md) and [decisions](docs/adr/)
- [Hermes integration](docs/HERMES_INTEGRATION.md): transport, the `zynk setup` pack, memory, model routing, skills
- [Configuration, CLI and exit codes](docs/CONFIGURATION.md)
- [Keybindings](docs/KEYBINDINGS.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Testing](docs/TESTING.md) and [performance](docs/PERFORMANCE.md)
- [Workflow engine](docs/WORKFLOW_ENGINE.md), [GitHub integration](docs/GITHUB_INTEGRATION.md) and [QA Center](docs/QA_CENTER.md)
- [Feature parity matrix](docs/FEATURE_PARITY.md) and [reference research](docs/research/): the comparison with other agent CLIs. Its status column can lag behind the code, so treat the [changelog](CHANGELOG.md) as the record of what shipped.
- [Security](SECURITY.md), [code of conduct](CODE_OF_CONDUCT.md) and [name origin](docs/NAMING.md)

## The name

Zynk is "zyn" plus _sync_: agents working in sync. It is meant as an umbrella name, and this terminal is the first product under it.

## License

[MIT](LICENSE), copyright 2026 Afonso Burginski.
