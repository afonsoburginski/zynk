<div align="center">

<img src="docs/assets/zynk-welcome.svg" alt="Zynk welcome screen" width="860">

# Zynk

**The terminal for [Hermes Agent](https://github.com/NousResearch/hermes-agent).**<br>
See what your agent is doing, what it changed and what is still running, and give it memory, code retrieval and a working method in one command.

[![CI](https://github.com/afonsoburginski/zynk/actions/workflows/ci.yml/badge.svg)](https://github.com/afonsoburginski/zynk/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/zynk?color=cb3837&label=npm)](https://www.npmjs.com/package/zynk)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Runs on Bun](https://img.shields.io/badge/runs%20on-Bun-f9f1e1?logo=bun&logoColor=black)](https://bun.sh)

```bash
curl -fsSL https://raw.githubusercontent.com/afonsoburginski/zynk/main/install.sh | sh
```

[Install](#install) · [What you get](#what-you-get) · [The pack](#the-pack-zynk-setup) · [Commands](#commands) · [How it works](#how-it-works) · [Docs](#documentation)

</div>

---

<img src="docs/assets/zynk-session.svg" alt="A Zynk session: tool calls with an inline diff on the left; the sidebar on the right with a subagent still running, the changed files with line counts, and context, tokens, cost and plan" width="100%">

## Why Zynk

Hermes is a capable agent. Its terminal is a chat. Zynk keeps every Hermes capability where it is (models, providers, tools, MCP servers, skills, approvals, sessions) and replaces the screen with one built for watching an agent work:

- **You always know if it is done.** The sidebar lists what is running for your session: the turn, subagents that outlive it, background processes, QA. When everything stops, it says so.
- **You see what changed, as it changes.** Changed files with lines added and removed, the ones this session wrote marked, and a diff view that reads like a code review.
- **Your agent gets better at its job.** `zynk setup` gives Hermes long-term memory, code retrieval and five process skills, and keeps Hermes itself up to date.
- **Nothing is invented.** Every status, count and progress bar comes from a runtime event. What Hermes did not report shows as a dash, never a zero.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/afonsoburginski/zynk/main/install.sh | sh
```

On Linux and macOS, the [script](install.sh):

1. installs [Bun](https://bun.sh) if it is missing,
2. installs Zynk from npm, or straight from this repository when npm does not have it (`ZYNK_SOURCE=npm|github` chooses),
3. runs `zynk setup`, which installs Hermes Agent with its official installer (or updates it) and then offers each part of the pack.

On a terminal, `zynk setup` asks before each step; without one, it takes the recommended ones. `ZYNK_SKIP_SETUP=1` installs only the CLI, `ZYNK_SETUP_ARGS="skills memory"` picks steps, `ZYNK_VERSION` picks a version.

Already have Bun and Hermes? Install from either place:

```bash
bun add -g zynk                              # npm (or try it once: bunx zynk)
bun add -g github:afonsoburginski/zynk       # GitHub, the main branch
zynk setup                                   # whenever you want the pack
```

`zynk update` follows the source you installed from, and the update notice checks both npm and GitHub releases.

## Quick start

```bash
cd your-project
zynk                              # the interactive terminal
zynk -p "summarize README.md"     # one headless turn, answer on stdout
zynk setup --check                # what is installed, and what is outdated
```

- Type and press **Enter**; **Shift+Enter** adds a line. **Esc** interrupts the turn.
- **/** lists Zynk commands, Hermes commands and skills; **@** completes paths; **Ctrl+K** opens the palette.
- **Ctrl+B** sidebar · **Ctrl+G** Git and GitHub · **Ctrl+W** workflow · **Ctrl+R** sessions · **F1** help.

All shortcuts are in [docs/KEYBINDINGS.md](docs/KEYBINDINGS.md).

## What you get

### A conversation you can follow

Streaming Markdown, tool calls grouped into readable blocks with live state and duration, results that expand in place, and inline diffs for every edit. Approvals, clarifying questions, secrets and sudo prompts are answered inline, and **deny is always the default**. A message sent while the agent works steers the running task; `/queue` waits for it, `/now` redirects it.

### The sidebar: what runs, what changed, what it cost

Toggle it with **Ctrl+B**. Resize it by dragging its border or with `[` and `]`; fold any section with `c`.

- **Activity**: an approval waiting for you, the turn and what it is doing, subagents with their goal and last tool, background processes the agent started, a QA run. Each row has its elapsed time; `enter` shows its output and `x` (twice) stops it. Finished work keeps its mark for a few seconds, then the section reads _All done_.
- **Changes**: the files changed against `HEAD`, name first, folder dimmed, `+N −M` aligned. A `•` marks what this session wrote. `enter` opens the diff, `a` puts `@path` in the composer, `t` shows the whole tree.
- **Session**: context window, tokens and cost (when Hermes reports one), the plan and its current step.

### Git and GitHub without leaving the terminal

<img src="docs/assets/zynk-git.svg" alt="The Git view: changed files on the left, a diff with line numbers and tinted added and removed lines on the right" width="100%">

**Ctrl+G** opens your working tree with diffs you can actually read: old and new line numbers, tinted added and removed lines, indentation kept, one rule per hunk. Stage, commit and push (writes that leave the machine ask twice), browse pull requests with their checks, and open GitHub Actions runs down to the failed job's log. Press `r` to hand your changes to the agent for review. It uses your own `git` and `gh`.

### Workflows, QA and headless runs

- **Workflow view** (**Ctrl+W**): the agent's plan, a timeline of turns and actions, subagents and saved spawn trees as a Gantt chart or a graph.
- **QA Center** (`/qa`): finds the project's quality gates (package.json scripts, Cargo, ruff and pytest, or `.zynk/qa.json`), runs them with live status, keeps every log as evidence and hands failures to the agent. Evidence lives in `~/.local/state/zynk`, never in your repository.
- **Headless** (`zynk -p`): one turn for scripts and CI, as `text`, `json` or `jsonl`, with an explicit approval policy and documented exit codes.

Nine themes ship with it (`/theme`); `graphite` is the default.

## The pack: `zynk setup`

Hermes is only as good as what it remembers and how it works. `zynk setup` installs the rest, one idempotent step at a time:

| Step      | What it does                                                                                                                                                                                                                                                                                                            | Recommended              |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `hermes`  | Installs Hermes Agent with its official installer, or updates it.                                                                                                                                                                                                                                                       | yes                      |
| `skills`  | Five process skills, plus one line in `SOUL.md` that makes them Hermes' default way of working: `zynk-dev-method` (understand, plan, implement, test once at the end), `zynk-test-plan`, `zynk-orchestration` (when and how to delegate to subagents), `zynk-memory` and `zynk-economy` (where each kind of work runs). | yes                      |
| `mcp`     | Brings the MCP servers Codex uses (its own `[mcp_servers]` tables and those of its enabled plugins) into Hermes' config, so Zynk reaches the same tools. Servers that need the Codex app, are disabled in Codex or carry a token are listed, not copied. Remote servers that answer 401 get `auth: oauth`; log in once with `hermes mcp login <name>`. | no                       |
| `memory`  | Long-term memory with [mem0](https://github.com/mem0ai/mem0): Qdrant and Ollama embeddings in Docker on loopback, and fact extraction through Hermes' own auxiliary model, so **any provider you configured works** and the memories never leave your machine. Runs as a user service (systemd or launchd).             | when Docker is available |
| `rag`     | Code retrieval: registers [memo](https://github.com/YoungY620/memo)'s MCP server for the current project, so the agent queries an index of the codebase instead of reading every file.                                                                                                                                  | when `memo` is installed |
| `distill` | A session-end hook that distils durable facts into Hermes' built-in memory, for setups that do not use mem0.                                                                                                                                                                                                            | no                       |

```bash
zynk setup                  # ask step by step
zynk setup --yes            # the recommended steps
zynk setup skills memory    # only these
zynk setup --check          # report only
```

The files the services use are copied to `~/.local/share/zynk/hermes/`, so upgrading Zynk never breaks a running service. Recommendations that go with the pack, such as routing frequent background tasks to a cheaper model, are in [docs/HERMES_INTEGRATION.md](docs/HERMES_INTEGRATION.md).

### Always up to date

`zynk update` updates Zynk, then Hermes, then the parts of the pack you installed. Once a day the terminal tells you when either has a new release; set `"updates": { "check": false }` to turn that off.

## Commands

```text
zynk                                  interactive terminal
zynk -p <prompt|->                    one headless turn (- reads stdin)
    --output text|json|jsonl             default text
    --approvals deny|once                default deny
    --timeout <seconds>                  default 600
    --resume <id>   --cwd <dir>
zynk --resume <id>                    resume a stored session
zynk setup [step...] [--yes] [--check]
zynk update
zynk --version | --help
```

Exit codes: `0` ok · `1` turn error · `2` usage · `3` runtime unavailable · `4` interrupted · `5` timeout.

## Requirements

- Linux or macOS.
- [Bun](https://bun.sh) 1.3 or newer, and [Hermes Agent](https://github.com/NousResearch/hermes-agent); the install script sets up both. Zynk reads the Hermes launcher to find its interpreter and source; override with `HERMES_ROOT` and `HERMES_PYTHON`.
- Docker, only for the `memory` step.

## Configuration

`~/.config/zynk/config.json` (or `$ZYNK_CONFIG`) holds the theme, sidebar, status bar, update check and `approvals`; see [docs/CONFIGURATION.md](docs/CONFIGURATION.md). Models, providers, MCP servers and skills stay in Hermes, configured the Hermes way. `"approvals": "yolo"` turns on Hermes' session yolo when a session starts, so nothing is asked; Hermes' deny rules and hard floor still apply.

## How it works

```text
┌──────────── Zynk (Bun + OpenTUI) ────────────┐   JSON-RPC 2.0    ┌──── Hermes Agent ────┐
│ TUI: transcript · sidebar · Git · workflow   │ ◀───────────────▶ │ gateway              │
│ normalized runtime events, typed contracts   │  WebSocket attach │  sessions · tools    │
│ Hermes adapter: wire schemas, approvals      │  (stdio fallback) │  models · memory     │
└──────────────────────────────────────────────┘                   └──────────────────────┘
```

Zynk attaches to your profile's running Hermes gateway (`hermes gateway attach`, protocol `hermes-gateway-v1`), the same way Hermes' own clients do, and falls back to a private stdio gateway. It never wraps or scrapes the Hermes TUI. Everything the screen shows comes from structured events; text from the runtime, the repository or the shell is sanitized before it reaches your terminal, and approvals fail closed. Details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/HERMES_INTEGRATION.md](docs/HERMES_INTEGRATION.md).

**Privacy.** Zynk sends nothing anywhere on its own, except the daily update check (the npm registry and Hermes' release channel), which you can turn off. Memory, embeddings and logs stay on your machine; see [SECURITY.md](SECURITY.md).

## Development

```bash
git clone https://github.com/afonsoburginski/zynk && cd zynk
bun install
bun run start                         # run from the checkout
bun run typecheck && bun test         # the gate (CI also runs format:check)
bun run test:integration              # against a real Hermes; spends model tokens
bun run scripts/screenshots.tsx       # regenerates the images in this README
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before opening a pull request.

## Documentation

- [Product](docs/PRODUCT.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](CHANGELOG.md)
- [Architecture](docs/ARCHITECTURE.md) · [Decisions](docs/adr/) · [Hermes integration](docs/HERMES_INTEGRATION.md)
- [Configuration and CLI](docs/CONFIGURATION.md) · [Keybindings](docs/KEYBINDINGS.md) · [Design system](docs/DESIGN_SYSTEM.md)
- [Workflow engine](docs/WORKFLOW_ENGINE.md) · [GitHub integration](docs/GITHUB_INTEGRATION.md) · [QA Center](docs/QA_CENTER.md)
- [Testing](docs/TESTING.md) · [Performance](docs/PERFORMANCE.md) · [Feature parity](docs/FEATURE_PARITY.md)
- [Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [The name](docs/NAMING.md)

## License

[MIT](LICENSE) © 2026 Afonso Burginski. Zynk is an independent project, not affiliated with Nous Research.
