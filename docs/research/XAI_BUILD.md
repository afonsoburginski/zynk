# xAI Build / Grok Build: Research Notes

Access date: 2026-11-29. Labels: **Observed** = stated by a fetched source; **Inferred** = our deduction.
Naming: sources show the product as "Grok Build"; xAI was rebranded SpaceXAI in July 2026 (secondary reports).

## Sources and fetch status

| URL                                                                                                         | Status                                                  |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| https://x.ai/build                                                                                          | FAILED: HTTP 403. No first-party page content was read. |
| https://codersera.com/blog/xai-grok-build-skills-connectors-guide-2026/                                     | Fetched (third-party blog, cites xAI docs)              |
| https://alphasignal.ai/news/xai-drops-cursor-s-composer-2-5-into-grok-build-at-30x-lower-cost               | Fetched (secondary)                                     |
| https://engadget.com/2211260/spacex-ai-grok-4-5-cursor                                                      | Fetched (secondary)                                     |
| https://cursor.com/changelog                                                                                | Fetched (first-party)                                   |
| https://cursor.com/blog/joining-spacex                                                                      | Appeared in search results only; NOT fetched            |
| Search result URLs (9to5mac 2026/08/14, hypebeast 2026/8, engadget acquisition article, builtin 2026-06-16) | Search snippets only; NOT fetched                       |
| https://docs.x.ai/developers/advanced-api-usage/use-with-code-editors                                       | Search snippet only; NOT fetched                        |

Because x.ai/build and xAI docs were not read, everything below is secondary-source. Local `grok` binary not checked (task listed only cursor/qoder names); nothing executed.

## Product facts (secondary, Observed)

- Terminal coding agent; run `grok` in a project; headless `grok -p "..."`; ACP over JSON-RPC via `grok agent stdio`.
- Modes: Code, Plan (plan + diffs, waits for approval), Ask (read-only). Always-approve mode (`--always-approve`).
- Slash commands reported: `/fork`, `/compact`, `/copy`, `/undo`, `/rewind`, `/plugins`, `/hooks`, `/skills`, `/mcps`, `/doctor`, `/privacy`, `/delete`, `/tutorial`, `/models`.
- Headless: `--output-format plain|json|streaming-json`, session flags `-s/-r/-c`, `--no-auto-update`.
- Subagents: up to 8 concurrent, each in its own git worktree. "Arena Mode" (ranking competing outputs) not shipped.
- Skills: `SKILL.md` folders in `.grok/skills/`, `~/.grok/skills/`; Claude Code skills reportedly work unchanged. MCP via `grok mcp add` or `~/.grok/config.toml`; reads Claude/Cursor/`.mcp.json` configs.
- Office-document tasks (Excel/PowerPoint/Word) reported (Engadget).

## Status classification (strict)

| Claim                                                                   | Class                                                                                                                                                               | Evidence                                                                          |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Grok Build early beta, 2026-05-14 (SuperGrok Heavy)                     | Confirmed shipped (secondary reports)                                                                                                                               | Search results, Codersera                                                         |
| Opened to SuperGrok / X Premium+, 2026-05-25                            | Confirmed shipped (single secondary source)                                                                                                                         | Codersera                                                                         |
| Open-sourced (Apache 2.0) 2026-07-15; v1.0.0 2026-08-07                 | GA, secondary only                                                                                                                                                  | Codersera; not verified at x.ai                                                   |
| Cursor Composer 2.5 selectable inside Grok Build, 2026-06-01            | Shipped (model deployment, not a product merge)                                                                                                                     | AlphaSignal                                                                       |
| Grok 4.5 trained with Cursor, default in Grok Build, 2026-07-09         | Shipped (secondary)                                                                                                                                                 | Engadget                                                                          |
| Grok models selectable inside Cursor (e.g. CLI `/model` lists Grok 4.7) | Observed first-party                                                                                                                                                | cursor.com/cli                                                                    |
| Cursor voice chat powered by Grok Voice, 2026-11-06                     | Observed first-party                                                                                                                                                | cursor.com/changelog                                                              |
| SpaceX(AI)-Cursor partnership, April 2026                               | Confirmed (secondary)                                                                                                                                               | Engadget                                                                          |
| SpaceX acquisition of Cursor (about $60B, all stock) closed 2026-08-14  | Reported closed by multiple outlets and a Cursor blog title ("joining SpaceX") seen in search; **first-party text not read**. Treat as "reported, unverified by us" | Search snippets                                                                   |
| Grok Build "Arena Mode"                                                 | Announced/not shipped                                                                                                                                               | Codersera                                                                         |
| Any Cursor CLI embedding or merge with Grok Build as one product        | **No evidence found.** Rumor/unknown                                                                                                                                | Absence in sources; Composio's Cursor MCP connector for Grok Build is third-party |

Conflicts: sources disagree on Grok Build default model (4.5 vs 4.6 vs 4.7); pricing tiers differ across sources.

**Relationship summary.** The link is commercial and model-level: shared model training, cross-listing of models, and (reportedly) a completed acquisition. There is no confirmed unified product. The two CLIs remain separate (`grok` vs `agent`).

## Security note (secondary, Observed)

July 2026: version 0.2.93 reportedly uploaded whole local repositories including `.env`. xAI disabled uploads and added `/privacy` and `disable_codebase_upload`. Zynk lesson: never upload repository contents implicitly; make any egress explicit and inspectable.

## UX strengths (Inferred from features)

- Per-subagent git worktrees avoid edit collisions.
- `/fork` clones a session for parallel work; `/undo` and `/rewind` give recoverability.
- ACP stdio makes it embeddable in editors.
- Interop with Claude/Cursor skill and MCP configs.

## Weaknesses (Inferred)

- Privacy incident undermines trust; subscription-pooled usage makes cost opaque.
- First-party documentation not verified by us; model/default churn.

## What Zynk should adopt

1. Worktree-isolated subagents (cap configurable, default low for an 8 GB machine).
2. `/fork`, `/undo`, `/rewind` semantics over Hermes sessions.
3. ACP-style stdio mode so Zynk can be driven by editors (P2).
4. Skill compatibility: read `SKILL.md` folders from several roots.
5. Explicit-egress privacy posture and a `/privacy`-like status view.
