# Configuration

## File

`$ZYNK_CONFIG`, else `$XDG_CONFIG_HOME/zynk/config.json`, else `~/.config/zynk/config.json`. Validated with Zod; an invalid file loads defaults and shows a warning in the transcript.

```json
{
  "version": 1,
  "theme": "graphite",
  "density": "comfortable",
  "layout": "minimal",
  "motion": "full",
  "mark": "braille",
  "busyInput": "steer",
  "approvals": "ask",
  "transcript": { "showReasoning": false, "expandToolsByDefault": false },
  "statusBar": { "items": ["model", "context", "cwd", "branch"] },
  "sidebar": {
    "enabled": false,
    "width": 42,
    "sections": ["activity", "changes", "session", "links"],
    "collapsed": []
  },
  "updates": { "check": true }
}
```

| Key                                 | Values                                                                                               | Notes                                                                                                                                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `theme`                             | `graphite` (default), `paper`, `sage`, `sage-dark`, `void`, `harbor`, `midnight`, `daylight`, `mono` | Set live with `/theme`                                                                                                                                                                    |
| `motion`                            | `full`, `reduced`                                                                                    | `reduced` freezes the welcome mark                                                                                                                                                        |
| `mark`                              | `braille`, `glyph`                                                                                   | Braille dots (finer, default) or shaded characters                                                                                                                                        |
| `statusBar.items`                   | `mode`, `model`, `context`, `tokens`, `cwd`, `branch`, `session`                                     | Order is preserved                                                                                                                                                                        |
| `sidebar.enabled`                   | `true`, `false` (default)                                                                            | Toggled with Ctrl+B or `/sidebar`; saved on change                                                                                                                                        |
| `busyInput`                         | `steer` (default), `queue`, `interrupt`                                                              | A message sent while a task runs: `steer` adds it to the task, `queue` runs it after the task, `interrupt` redirects the task right away. `/queue` and `/now` override it for one message |
| `approvals`                         | `ask` (default), `yolo`                                                                              | `yolo` turns on Hermes' session yolo when a session starts, so the TUI stops asking. Hermes' deny rules and hard floor still apply |
| `sidebar.width`                     | integer, 24 to 60 (default 42)                                                                       | Columns of the right-hand panel                                                                                                                                                           |
| `sidebar.sections`                  | `activity`, `changes`, `session`, `links` (default: all four)                                        | Order is preserved; a repeated name counts once. The old names `processes`, `files` and `metrics` are still read                                                                          |
| `sidebar.collapsed`                 | any of the section names (default none)                                                              | Sections folded to their header; saved when you press `c` or click the chevron                                                                                                            |
| `updates.check`                     | `true` (default), `false`                                                                            | Once-a-day check for a newer Zynk and Hermes; see [Updates](#updates)                                                                                                                     |
| `density`, `layout`, `transcript.*` | see schema                                                                                           | Reserved; not applied yet                                                                                                                                                                 |

### Sidebar

An optional panel on the right, off by default. It needs room: the transcript keeps at least 60 columns (`MIN_TRANSCRIPT_COLUMNS`), so the sidebar hides itself below `60 + sidebar.width` columns (102 with the default width) and returns when the terminal is wider. The saved setting does not change when it hides.

It answers three questions, top to bottom: is anything still running, what changed in the repository, and how much of the session is used.

- **Activity**: everything working for this session, one row each with its elapsed time: an approval waiting on you (first), the turn and what it is doing, delegated subagents (goal and last tool, from `subagent.*` events and `subagent.list`), background processes the agent started (from Hermes `process.list` and `terminal.close`) and a QA run. Finished work stays 10 seconds with `✓`, `✗` or `–`, then leaves; with nothing left the row reads "All done · last activity 2m ago". While anything runs the rosters are re-read every 3 s, so work Zynk joined mid-run appears and work whose end event was lost is closed. Enter shows the item's last output (process output tail, subagent transcript tail); `x` twice stops it (`subagent.interrupt`, `process.kill`, the turn's interrupt, or QA cancel). `p` swaps the list for the OS process tree under the Hermes gateway (`ps -eo pid,ppid,etime,pcpu,rss,args`), which also shows the gateway's own MCP servers; it is read only while shown.
- **Changes**: the repository's changes against `HEAD`, one row per file: status (`M`, `A`, `D`, `?`, `!`), file name, its folder, and lines added and removed from `git diff --numstat HEAD`. Files this session wrote (write tools that produced a diff, and `files_written` reported by subagents) carry a `•`. Above the list, the branch and how far it is ahead of and behind its upstream. Enter opens the file in the Git view; `a` inserts `@<path>` into the input; `t` swaps the list for the full file tree (all tracked and untracked files, git-aware, at most 2000). The list reloads when a tool call finishes (bursts coalesce), every 5 s while something runs and every 30 s otherwise.
- **Session**: context gauge, tokens in and out with the cost when Hermes reports one, the plan gauge with the step in progress, and turns, tools and session time. A value nobody reported shows as `–`, never as zero. Turns count the prompts in the visible transcript, so `/clear` resets turns and tool counts.
- **Links**: opens the existing Workflow (`w`), Git and GitHub (`g`) and QA Center (`q`) views.

Every section folds to its header with `c` or a click on its chevron, keeping the summary in the header (`2 running`, `4 files · +88 −12`).

Names read from the runtime, the repository or `ps` are sanitised before they reach the screen; a file name that carries terminal escapes is left out of the tree.

Hermes configuration (models, providers, MCP, skills, approvals) stays in Hermes and is not duplicated.

### Updates

Once a day the TUI checks the npm registry (`https://registry.npmjs.org/zynk/latest`) for a newer Zynk and runs `hermes update --check` for Hermes. The answer is cached in `~/.local/state/zynk/update-check.json`, so a restart does not ask again. When either has an update, the TUI shows a notice such as ``Update available: Zynk 0.3.0 and Hermes. Run `zynk update`.``

`zynk update` updates Zynk (`bun add -g zynk@latest`; a git checkout updates with `git pull`), updates Hermes when it has an update, and refreshes the installed [Zynk pack](HERMES_INTEGRATION.md#the-zynk-pack-for-hermes-zynk-setup) (relinks the skills, recopies the service files, restarts the bridge).

Turn the check off in the config file:

```json
{ "updates": { "check": false } }
```

With the check off, Zynk makes no network request on its own. `zynk update` still works when you run it.

## Environment

| Variable                       | Effect                                                        |
| ------------------------------ | ------------------------------------------------------------- |
| `HERMES_ROOT`, `HERMES_PYTHON` | Override Hermes discovery                                     |
| `HERMES_HOME`                  | Hermes home that `zynk setup` writes to (default `~/.hermes`) |
| `ZYNK_CONFIG`                  | Config file path                                              |
| `ZYNK_INTEGRATION=1`           | Enable live integration tests                                 |

## CLI

```
zynk                          interactive
zynk -p <prompt|->            headless (stdin with -)
  --output text|json|jsonl       default text
  --approvals deny|once          default deny
  --timeout <seconds>            default 600
  --resume <id>  --cwd <dir>
zynk setup [step...] [--yes] [--check]
                              install the Zynk pack for Hermes
zynk update                   update Zynk and Hermes, refresh the pack
zynk --version | --help
```

`zynk setup` steps are `hermes`, `skills`, `memory`, `rag` and `distill`; what each does is in [HERMES_INTEGRATION.md](HERMES_INTEGRATION.md#the-zynk-pack-for-hermes-zynk-setup). `--yes` accepts the recommended steps and `--check` only reports what is installed.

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
