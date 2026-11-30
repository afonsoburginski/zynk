# Changelog

## Unreleased

- Sidebar redesign: `surface` panel with uppercase section headers and hairline rules; context and plan as gauges; tokens `↑ in ↓ out` with the cost in cents; turns, tools, agents and session as tiles; a change summary above a tinted file tree; one row per process with aligned CPU and memory, compact command lines and no zombies; view shortcuts as a dock of key chips. Default width 42. In WebSocket mode the process tree is rooted at the gateway recorded in `$HERMES_HOME/gateway.pid`. `scripts/sidebar-frame.tsx` prints the sidebar for design review.
- Zynk attaches to the profile's running Hermes gateway over WebSocket (`hermes gateway attach`, `hermes-gateway-v1`), like the stock TUI and Desktop, instead of spawning a stdio gateway that current Hermes refuses while its gateway runs ("Hermes offline"). Heartbeat, reconnect with session resume, `session.detach` on exit, approvals and clarifies over `approval.respond` / `clarify.respond`. The stdio gateway stays as a fallback.
- The Z mark no longer freezes when the terminal loses focus (VS Code reports blur whenever another pane is focused) and follows the clock, so a late frame shows the right pose instead of resuming a stale one.
- Hermes integration pack (`integrations/hermes/install.sh`): mem0 memory with a local Qdrant store, `nomic-embed-text` embeddings on Ollama and Claude fact extraction through a loopback bridge over Hermes' auxiliary client; model routing that keeps the Claude subscription for code (side work on the ChatGPT plan); a `research` profile; and five process skills (`zynk-dev-method`, `zynk-test-plan`, `zynk-orchestration`, `zynk-memory`, `zynk-economy`).

- Sidebar (Ctrl+B or `/sidebar`, off by default, saved in `sidebar` in the config): metrics from runtime data (context, tokens in and out, cost when reported, turns, tool calls by state, running subagents, plan progress, session time, last QA run; unreported values show as `–`), a git-aware file tree (`git ls-files` plus untracked, change markers, bounded to 2000 files, reloads when a tool call finishes, Enter inserts `@path` into the input), the Hermes gateway's process tree from `ps` (refreshed every 3 s while visible, read-only), and links to Workflow, Git and QA. Ctrl+L focuses it, Esc returns to the input. It hides itself when the transcript would drop below 60 columns. The runtime contract gained an optional `processId()`; no gateway method or event was added.
- Git and GitHub view (Ctrl+G or `/git`, aliases `/review`, `/prs`, `/ci`): working-tree changes with per-file diffs, stage/unstage, stage all, commit, push (asks twice) and "review with agent"; pull requests with checks, review state, mergeability, commits and description, open in browser, create from the branch (asks twice); Actions runs with jobs and steps, a job graph drawn from the workflow's `needs`, the failed-steps log, rerun failed or cancel (ask twice) and "investigate with agent". Everything comes from `git`/`gh` output, run as argv without a shell.
- Graph views: in the workflow inspector `g` cycles Gantt → graph → details. A turn becomes a pipeline (prompt → stages → outcome; actions whose measured intervals overlap share a stage) and subagents become a tree of boxes under the main agent.
- Messages sent while a task runs now steer it by default (`session.steer`: added after the current action, the task keeps its work) instead of inheriting Hermes' `busy_input_mode: interrupt`, which restarted the task. `/queue <msg>` runs after the task, `/now <msg>` redirects it (`session.redirect`); the default is `busyInput` in the Zynk config.
- The composer keeps keyboard focus: clicking the transcript or anywhere else no longer leaves typing nowhere.
- Theme pass: dark themes lower foreground glare (body contrast 9–15:1 instead of up to 19:1), softer status colours and accents, a calmer running sheen and mark highlight; light themes get legible hints. A test enforces the contrast range for every theme.

- Workflow inspector: the view is now a navigable list (plan, turns that fold to their actions, subagents) with an inspector below. Turns open as a Gantt of their actions (measured start, reported duration, running actions grow with the clock); a tool shows its input args, result, diff and timing; an agent shows its status and live transcript (`subagent.tail`, polled) and can be interrupted with `x` twice (`subagent.interrupt`). `g` flips Gantt/details, pgup/pgdn scroll. Turns that lost their completion event now show as ended instead of a spinner.
- Memory distill hook for Hermes (`integrations/hermes/`): on each session end, an auxiliary model distils durable facts from new user messages in any language, stores them in English in the holographic memory, and filters secrets and personal data. Fixes Hermes' English-only auto-extract leaving memory empty for non-English users.
- QA Center (`/qa`): detects the project's gates (package.json scripts, Cargo, ruff/pytest, or `.zynk/qa.json`), runs them sequentially with live status, shows each gate's output, stores full logs as evidence under `.zynk/evidence/`, passes only on exit 0, skips heavy builds by default, and hands failures to the agent with `f`.
- Agent graph in the workflow view: subagent tree with a Gantt track whose bars use reported durations or measured elapsed time for running agents, never a guess; `[`/`]` browses saved runs (`spawn_tree.list`/`load`), where agents saved mid-run show as incomplete and end at the tree's recorded end.
- Running indicators follow the pattern of polished agent CLIs: braille spinner, a sheen on the activity label that sweeps and rests (4 s cycle), the current phase's timer, the turn timer with output tokens, and a clickable stop.
- `/btw` and `/bg` answers appear as side cards (`btw.complete`, `background.complete`) without touching the main thread. Side questions can run on any Hermes auxiliary model via `auxiliary.side_question` in the Hermes config.
- Bare `/` lists Zynk commands first, then Hermes commands, then skills; typed queries penalise skills so commands win ties.
- Workflow view (Ctrl+W or `/workflow`): the agent's plan from `todo.updated` with progress, a timeline of turns with their actions, durations and tokens, and the live subagent tree from `subagent.list` (polled every 2 s). Built only from runtime data; turns never show as running when the session is idle.
- Composer grows with wrapped (visual) lines, not just newlines, up to 40% of the screen, wraps by word and scrolls internally, so long pastes stay readable.
- Paste collapsing follows the Hermes config (`paste_collapse_threshold`, `paste_collapse_char_threshold` via `config.get full`; 0 disables), with Hermes' defaults when unset. Collapsed pastes show a preview under the input and Ctrl+E expands them in place.
- The mark is a 3D "Z" again, now rendered in braille dots by default (2×4 per cell, ordered dithering) for a much finer image, with a travelling light band; `"mark": "glyph"` keeps a dense one-glyph-per-cell version. Fixed a bug that rendered the mark at half horizontal resolution.
- Two-pane model picker: connected providers with model counts on the left, models with reasoning/fast/featured/current badges on the right; multi-word search across all connected providers; session or global scope (Ctrl+G); keyboard, wheel/touchpad and click.
- Every list panel scrolls with the mouse wheel or touchpad and selects with a click (first click highlights, second selects).
- Multi-word search in all panels ("opus 5" matches "claude-opus-5-5").
- New mark: a twisted ribbon loop raymarched into spaced uppercase glyphs over a dotted halo, in grays.
- Hermes client commands with the stock TUI's semantics: model picker (`model.options` + `config.set model`, expensive-model confirmation), `/reasoning`, `/fast`, `/busy`, `/yolo`, `/verbose`, `/personality`, `/compress`, `/undo`, `/retry`, `/steer`, `/status`, `/usage`, `/title`, `/save`, `/reload-mcp`, `/reload`, `/reload-skills`, `/bg`, `/btw`, `/plugins`, `/tools`, `/skills`, `/agents`, `/branch`.
- Grouped, searchable picker panel with disabled rows, current-item marker and an opaque backdrop.
- The mark is now a raymarched 3D "Z" shaded in grayscale glyphs; it sways, spins on drag and pauses when the terminal loses focus.
- New themes: `graphite` (new default), `paper`, `sage`, `sage-dark`, `void`, `harbor`.
- Disabled any-motion mouse tracking (DECSET 1003), which flooded input on pointer moves and could stutter the UI.
- Event-loop stall monitor: stalls over 120 ms are logged and shown in `/doctor`.
- Interactive sync field replaces the static wordmark: a "Z" emerging from interfering density waves, following the pointer and rippling on click; `motion: "reduced"` freezes it.
- Renamed the project from Kestrel to Zynk: package and binary `zynk`, config in `~/.config/zynk/`, state and logs in `~/.local/state/zynk/`, environment variables `ZYNK_*` (formerly `KESTREL_*`), Hermes session source `zynk`.
- Welcome card with the gradient wordmark and sync-wave animation while Hermes connects, live model/project/toolkit rows, recent sessions and rotating tips. Gradient mark in the header.
- Gateway now starts in the same environment `hermes --tui` builds (profile home, terminal-config bridge, install Python path) through a bootstrap shim, with a direct-spawn fallback reported by `/doctor`. Config parity verified: toolsets, MCP servers, skills, model and reasoning effort.
- Tool calls fold into action blocks with verbs, tree rows, right-aligned durations, runtime summaries and auto-collapse. Each turn ends with a footer (duration, actions, output tokens, context). Live plan panel from `todo.updated`.
- Composer is a rounded input box with options listed below it, grouped by category; context and contextual key hints sit under the composer.
- Tools without a completion event now show as unfinished instead of done.
- Fixed Enter running a stale slash suggestion when typing outran rendering.
- Fixed skill detection in `commands.catalog` (skill keys carry a leading slash).
- Added docs/NAMING.md with name availability and trademark risk.

## 0.1.0 — 2026-11-29

- Hermes runtime adapter over `tui_gateway` stdio JSON-RPC: sessions, streaming, tool events, approvals, clarify/secret/sudo, interrupt, slash commands, path completion, capability discovery.
- Conversational TUI: streaming Markdown transcript, tool rows with inline diffs, multiline composer with history and suggestions, session picker, command palette, inline approval panel, status bar, three themes.
- Headless mode with text, JSON and JSONL output and documented exit codes.
- Contract test against the installed Hermes OpenRPC document; live integration test.
- Phase 0 research on Cursor CLI, Qoder CLI and xAI (Grok) Build, and the feature parity matrix.
