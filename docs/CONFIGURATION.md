# Configuration

## File

`$ZYNK_CONFIG`, else `$XDG_CONFIG_HOME/zynk/config.json`, else `~/.config/zynk/config.json`. Validated with Zod; an invalid file loads defaults and shows a warning in the transcript.

```json
{
  "version": 1,
  "theme": "midnight",
  "density": "comfortable",
  "layout": "minimal",
  "motion": "full",
  "mark": "braille",
  "transcript": { "showReasoning": false, "expandToolsByDefault": false },
  "statusBar": { "items": ["model", "context", "cwd", "branch"] },
  "sidebar": { "enabled": false, "width": 34, "sections": ["metrics", "files", "processes", "links"] }
}
```

| Key                                 | Values                                                           | Notes                                              |
| ----------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------- |
| `theme`                             | `midnight`, `daylight`, `mono`                                   | Set live with `/theme`                             |
| `motion`                            | `full`, `reduced`                                                | `reduced` freezes the welcome mark                 |
| `mark`                              | `braille`, `glyph`                                               | Braille dots (finer, default) or shaded characters |
| `statusBar.items`                   | `mode`, `model`, `context`, `tokens`, `cwd`, `branch`, `session` | Order is preserved                                 |
| `sidebar.enabled`                   | `true`, `false` (default)                                        | Toggled with Ctrl+B or `/sidebar`; saved on change |
| `sidebar.width`                     | integer, 24 to 60 (default 34)                                   | Columns of the right-hand panel                    |
| `sidebar.sections`                  | `metrics`, `files`, `processes`, `links` (default: all four)     | Order is preserved; a repeated name counts once    |
| `density`, `layout`, `transcript.*` | see schema                                                       | Reserved; not applied yet                          |

### Sidebar

An optional panel on the right, off by default. It needs room: the transcript keeps at least 60 columns (`MIN_TRANSCRIPT_COLUMNS`), so the sidebar hides itself below `60 + sidebar.width` columns (94 with the default width) and returns when the terminal is wider. The saved setting does not change when it hides.

- **Metrics**: context usage, tokens in and out, cost, turns, tool calls by state, running subagents, plan progress, session time, last QA run. Every value comes from the runtime (`usage`, `todo.updated`, `subagent.list`), from the transcript or from Zynk's own clock. A value nobody reported shows as `–`, never as zero. Cost is shown only when Hermes reports it. "Failed" tool calls are not shown: Hermes' `tool.complete` has no failure flag, so Zynk reports `unfinished` (the turn ended before the runtime said the tool finished) instead. Turns count the prompts in the visible transcript, so `/clear` resets turns and tool counts.
- **Files**: the session directory. In a git repository it lists `git ls-files` plus untracked files that are not ignored, marks modified (`M`), added (`A`), deleted (`D`), untracked (`?`) and conflicted (`!`) files, and opens directories that hold changes on first load. Elsewhere it walks the directory breadth-first (depth 6, skipping `node_modules` and `.git`, symlinks listed but not followed). At most 2000 files are kept; changed files are never the ones cut. The tree reloads when a tool call finishes (bursts coalesce into one reload) and on `r`; it never polls.
- **Processes**: the descendants of the Hermes gateway process, from `ps -eo pid,ppid,etime,pcpu,rss,args` (`etime`, because macOS `ps` has no `etimes`). Shows pid, age, CPU, memory and the command, with credentials in command lines redacted. Refreshed every 3 s only while the sidebar is on screen. Read-only: there is no kill action.
- **Links**: opens the existing Workflow (`w`), Git and GitHub (`g`) and QA Center (`q`) views, and moves to the process tree (`p`).

Names read from the runtime, the repository or `ps` are sanitised before they reach the screen; a file name that carries terminal escapes is left out of the tree.

Hermes configuration (models, providers, MCP, skills, approvals) stays in Hermes and is not duplicated.

## Environment

| Variable                       | Effect                        |
| ------------------------------ | ----------------------------- |
| `HERMES_ROOT`, `HERMES_PYTHON` | Override Hermes discovery     |
| `ZYNK_CONFIG`                  | Config file path              |
| `ZYNK_INTEGRATION=1`           | Enable live integration tests |

## CLI

```
zynk                          interactive
zynk -p <prompt|->            headless (stdin with -)
  --output text|json|jsonl       default text
  --approvals deny|once          default deny
  --timeout <seconds>            default 600
  --resume <id>  --cwd <dir>
```

### JSONL events (headless)

`session`, `delta`, `tool.start`, `tool.complete`, `approval`, `request.declined`, `error`, `result`.

### Exit codes

| Code | Meaning                                        |
| ---- | ---------------------------------------------- |
| 0    | Turn completed                                 |
| 1    | Turn ended with an error                       |
| 2    | Usage error                                    |
| 3    | Hermes unavailable (spawn or handshake failed) |
| 4    | Turn interrupted                               |
| 5    | Timeout (turn interrupted)                     |

Logs: `~/.local/state/zynk/zynk.log` (secrets redacted). Prompt history: `~/.local/state/zynk/prompt-history.jsonl`.
