# Qoder CLI: Research Notes

Access date: 2026-11-29. Labels: **Observed** = stated on a fetched page; **Inferred** = our deduction.
Fetched pages were summarized by a fetch tool; verify before relying on details.

## Sources

| URL                                    | Fetched | Notes                                        |
| -------------------------------------- | ------- | -------------------------------------------- |
| https://qoder.com/cli                  | Yes     | Marketing; install, startup claim, SDK names |
| https://docs.qoder.com/                | Yes     | Product map                                  |
| https://docs.qoder.com/cli/overview    | Yes     | Modes, headless, extension points            |
| https://docs.qoder.com/cli/quick-start | Yes     | Slash commands, permissions                  |

Local `qodercli` binary: not installed; nothing executed. Note the docs show the launch command as `qoder`.
Not fetched (links exist): Run Tasks guide (flags), Permissions, Subagent, Hooks, Skills, Parallel Collaboration, Working Modes, Cloud Agents pages. Quest mode is not mentioned in anything fetched, so its existence is unknown.

## Commands and flags (Observed)

- `qoder` starts the TUI from project root; `qoder --version`.
- Slash: `/help`, `/status` (version, model, account, API connectivity), `/usage` (credits), `/resume`, `/quit`, `/init` (generates `AGENTS.md`), `/review` (local changes).
- `!` enters Bash mode; `/` opens command list.
- Full startup flags: not available (page not reached).

## Interaction patterns

**Modes (Observed).** Plan (confirm approach before editing), Goal (set completion criteria; agent keeps working until met), Scheduled Task (one-off or recurring calendar schedule).

**Approvals (Observed).** Confirmation before side-effecting actions (file writes, shell), governed by permission settings with allow rules.

**Headless (Observed).** "Non-interactive environments with structured results" for scripts and CI/CD; format and flags unknown.

**Extension (Observed).** Subagents, Hooks, Skills listed; behavior undescribed. Docs home also mentions multi-agent collaboration, Memory and Rules, Plugins, Repo Wiki.

**Agent SDK (Observed).** `@qoder-ai/qoder-agent-sdk` (TS), `qoder-agent-sdk` (Python): streaming, tool permission control, MCP.

**Ecosystem (Observed).** IDE, JetBrains plugin, Cloud Agents (Agents/Environments/Sessions API), QoderWake ("Wakers" for ongoing duties), mobile/web remote follow of CLI tasks, enterprise governance.

**CI review (Observed, marketing).** Reviews triggered via comments; automatic fixes. Mechanism unverified.

**Marketing claims** (startup under 70 ms, 60% fewer manual steps, 2x delivery, 70% repetitive fixes): vendor claims with no method; do not reuse.

**Diffs, worktrees, sessions detail, QA.** Not observed beyond `/resume` and `/review`.

## UX strengths

- Goal mode is a distinctive verification-loop primitive (Inferred value: pairs a done-condition with autonomy).
- Scheduled tasks inside the agent give recurring automation without external cron.
- `/init` producing `AGENTS.md` and `/usage` credits visibility are small, practical commands.
- `/status` consolidates account, model and connectivity diagnostics.

## Weaknesses (Inferred)

- Documentation depth is thin on the pages reachable; flags and JSON schema undiscoverable from them.
- Credit-based usage and account coupling; a closed backend.
- Broad product surface (IDE, Wakers, Cloud) risks CLI feature drift.

## What Zynk should adopt

1. Goal mode: user-stated completion criteria plus a bounded loop with a visible stop condition and iteration/cost cap.
2. Scheduled tasks as a later phase (P2/P3); needs persistence outside the TUI process.
3. `/init` for `AGENTS.md`, `/status`, `/usage`, `/review`, `/resume`.
4. Bash mode via `!`.
5. Treat Subagents/Hooks/Skills as first-class extension points; design Zynk's own formats rather than copying.
