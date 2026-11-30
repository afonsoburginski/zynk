# Cursor CLI: Research Notes

Access date: 2026-11-29. Labels: **Observed** = stated on a fetched page; **Inferred** = our deduction.
Fetched pages were summarized by a fetch tool, not read raw; treat details as needing spot-verification.

## Sources

| URL                                  | Fetched | Notes                                                    |
| ------------------------------------ | ------- | -------------------------------------------------------- |
| https://cursor.com/cli               | Yes     | Marketing page; no flags                                 |
| https://cursor.com/docs/cli/overview | Yes     | Modes, flags, sessions, cloud handoff                    |
| https://cursor.com/docs/cli/using    | Yes     | Slash commands, approvals, rules, MCP, review            |
| https://cursor.com/docs/cli/headless | Yes     | Print mode, output formats, permissions                  |
| https://cursor.com/changelog         | Yes     | Latest entries Oct-Nov 2026; no CLI-specific entry found |

Local binaries (`cursor-agent`, `agent`, `cursor`): not installed; nothing executed.
Not fetched: worktree docs, hooks docs, subagent docs, GitHub Actions docs.

## Commands and flags (Observed)

- Install: `curl https://cursor.com/install -fsS | bash`; launch with `agent`; `agent "<prompt>"` seeds a session.
- `-p/--print` non-interactive; `--output-format text|json|stream-json`; `--stream-partial-output` (needs stream-json).
- `--force` / `--yolo`: run everything except `permissions.deny` and team policy.
- `--mode=plan|ask`, `--plan`; `--model "<name>"`; `--sandbox <enabled|disabled>`.
- Sessions: `agent ls`, `agent resume`, `--continue`, `--resume="<chat-id>"`.
- Env: `CURSOR_API_KEY` for scripts.
- Input prefixes: `/` commands, `@` files/folders, `!` shell mode.

## Interaction patterns

**Composer (Observed).** Single prompt with `/`, `@`, `!` triggers. Shell mode runs commands with safety checks and shows output.

**Modes (Observed).** Agent (default, full tools), Plan (clarifying questions, design before coding), Ask (read-only). Cycle with Shift+Tab, `/plan`, `/ask`.

**Slash commands (Observed).** `/plan`, `/ask`, `/model`, `/resume`, `/sandbox` (persisted toggle plus network control), `/summarize` (alias `/compress`) to free context.

**Approvals (Observed).** Interactive y/n before terminal commands. In print mode unapproved actions are rejected unless `--force`. Print mode still edits workspace files; blocks writes outside workspace, `.vscode/`, `.git/hooks/`; blocks unapproved shell, MCP and web fetch. `approvalMode: unrestricted` in config equals `--force`. Admins can disable headless mode (client-side policy only).

**Diffs and review (Observed).** Ctrl+R opens a review screen: `i` adds follow-up instructions, arrows scroll and switch files. Separate diff docs not seen.

**Sessions (Observed).** Resume by id, latest, or picker.

**Context and rules (Observed).** Loads `.cursor/rules`, plus `AGENTS.md` and `CLAUDE.md` at project root. Reads the editor's `mcp.json` automatically.

**Headless JSON (Observed).** `json` gives a result object (`.result`); `stream-json` emits events: `system` (init), `assistant`, `tool_call` (started/completed), `result` (with `duration_ms`).

**Cloud handoff (Observed).** Prefix a message with `&` to send the conversation to a Cloud Agent; track at cursor.com/agents (web/mobile).

**Models (Observed, marketing page).** `/model` lists Auto, Grok 4.7, Opus 5.5, GPT-5.6 Sol High Fast, Fable 5.2 Max, Gemini 3.1 Pro, Composer 2.5.

**Sudo (Observed).** Masked password prompt delivered to `sudo` over secure IPC; the model never sees it.

**Automation (Observed, marketing).** GitHub Actions and headless CI are advertised; details not fetched.

**Agent SDK (Observed, changelog 2026-10-20).** Agents as code folders; `agent-sdk` commands `init`, `dev`, `validate`, `info`, `eval`, `github replay`, `deploy`.

**Workflows / subagents / worktrees / QA.** Not observed in fetched pages. Inferred: exist or are planned, but unverified; do not rely.

## UX strengths

- Three-mode model with one key (Shift+Tab) is easy to learn.
- Identical flags interactive and headless; stable `stream-json` event schema.
- Explicit, documented headless permission matrix.
- Reads other tools' rule files (`AGENTS.md`, `CLAUDE.md`), lowering switching cost.
- Local-to-cloud handoff via a single `&` prefix.
- Credential handling for sudo that keeps secrets from the model.

## Weaknesses (Inferred unless noted)

- Proprietary and vendor-bound; models and cloud features need a Cursor account (Inferred).
- Docs list only a few slash commands; discoverability of advanced features is unclear.
- Review screen is keyboard-only and file-at-a-time (Observed shape; quality Inferred).
- Print mode edits files without `--force` (Observed); may surprise CI users.

## What Zynk should adopt

1. Agent/Plan/Ask modes with Shift+Tab cycling and `/plan` `/ask`.
2. `/`, `@`, `!` composer triggers.
3. Print mode with `text|json|stream-json` and an event schema modeled on the above, mapped from Hermes tui_gateway events.
4. Documented headless approval matrix and a `--force`-style opt-in, plus deny rules that always win.
5. Ctrl+R-style review screen for pending diffs with follow-up instruction entry.
6. `/summarize` context compaction.
7. Read `AGENTS.md`/`CLAUDE.md`/`.cursor/rules` as context.
8. Session list/resume/continue commands.
9. Defer cloud handoff (`&`); out of scope unless Hermes exposes remote runners.
