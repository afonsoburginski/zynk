# Zynk

Zynk is an agentic terminal environment for [Hermes Agent](https://github.com/NousResearch/hermes-agent), rendered with [OpenTUI](https://github.com/anomalyco/opentui). It talks to Hermes through the structured `tui_gateway` JSON-RPC protocol, not by wrapping or scraping the Hermes TUI, so every Hermes capability (models, providers, memory, skills, MCP, tools, approvals, sessions) stays where it is and Zynk owns only the screen.

> Status: **0.1, early.** The conversational core, headless mode and the Hermes adapter work against a real Hermes install. Workflows, multi-agent views, Git/GitHub and the QA Center are specified but not built yet. See [docs/ROADMAP.md](docs/ROADMAP.md) and [docs/FEATURE_PARITY.md](docs/FEATURE_PARITY.md) for exact status.

## The name

Zynk comes from Burzynski: its "zyn" plus *sync*, for agents working in sync. Zynk is an umbrella brand; this terminal is the first product, and others (such as Zynk Orbit) may follow. Before any public release, read the availability and trademark notes in [docs/NAMING.md](docs/NAMING.md).

## What works today

- Streaming conversation with Markdown rendering (incremental, streaming-aware), tool-call rows with live state and duration, expandable results and inline diffs.
- Multiline composer: Enter sends, Shift+Enter or Ctrl+J adds a line, persisted prompt history, `/` command suggestions (Zynk commands, Hermes commands and skills), `@` path completion from the session's terminal backend, large pastes collapsed to a token.
- Sticky-bottom transcript that stops following when you scroll up.
- Approval, clarify, secret and sudo requests answered inline; deny is the default and Esc denies.
- Session picker (Ctrl+R) and resume, command palette (Ctrl+K), interrupt (Esc), queued follow-ups while a turn runs.
- Status bar with connection, model, context usage, cwd and branch, all from runtime data.
- Themes: `midnight`, `daylight`, `mono`; persisted via `/theme`.
- Headless mode: `zynk -p "…" --output text|json|jsonl` with explicit approval policy and documented exit codes.
- `/doctor` shows the Hermes install, discovered capabilities, config and log paths.

## Requirements

- Bun 1.3+
- macOS (ARM64) or Linux
- Hermes Agent installed (`hermes` on `PATH`). Zynk reads the Hermes launcher to find the exact Python interpreter and source root; override with `HERMES_ROOT` and `HERMES_PYTHON`.

## Run

```bash
bun install
bun run start                       # interactive
bun run src/app/main.tsx -p "summarize README.md" --output jsonl
```

To install the command globally: `bun link` in this directory, then `zynk`.

## Develop

```bash
bun run typecheck
bun test                            # unit, component and contract tests
bun run test:integration            # real Hermes; spends model tokens
bun run scripts/live-frames.tsx     # drives the real TUI against Hermes and prints frames
bun run scripts/bench.tsx           # local rendering benchmarks
```

## Documentation

| Topic | File |
|---|---|
| Product scope | [docs/PRODUCT.md](docs/PRODUCT.md) |
| Architecture | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Hermes integration | [docs/HERMES_INTEGRATION.md](docs/HERMES_INTEGRATION.md) |
| Design system | [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) |
| Configuration, CLI and exit codes | [docs/CONFIGURATION.md](docs/CONFIGURATION.md) |
| Keybindings | [docs/KEYBINDINGS.md](docs/KEYBINDINGS.md) |
| Testing | [docs/TESTING.md](docs/TESTING.md) |
| Performance | [docs/PERFORMANCE.md](docs/PERFORMANCE.md) |
| Roadmap | [docs/ROADMAP.md](docs/ROADMAP.md) |
| Feature parity | [docs/FEATURE_PARITY.md](docs/FEATURE_PARITY.md) |
| Workflow engine (spec) | [docs/WORKFLOW_ENGINE.md](docs/WORKFLOW_ENGINE.md) |
| GitHub integration (spec) | [docs/GITHUB_INTEGRATION.md](docs/GITHUB_INTEGRATION.md) |
| QA Center (spec) | [docs/QA_CENTER.md](docs/QA_CENTER.md) |
| Reference research | [docs/research/](docs/research/) |
| Decisions | [docs/adr/](docs/adr/) |
| Name availability and trademark risk | [docs/NAMING.md](docs/NAMING.md) |

## License

MIT
