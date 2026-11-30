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
  "statusBar": { "items": ["model", "context", "cwd", "branch"] }
}
```

| Key                                 | Values                                                           | Notes                                              |
| ----------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------- |
| `theme`                             | `midnight`, `daylight`, `mono`                                   | Set live with `/theme`                             |
| `motion`                            | `full`, `reduced`                                                | `reduced` freezes the welcome mark                 |
| `mark`                              | `braille`, `glyph`                                               | Braille dots (finer, default) or shaded characters |
| `statusBar.items`                   | `mode`, `model`, `context`, `tokens`, `cwd`, `branch`, `session` | Order is preserved                                 |
| `density`, `layout`, `transcript.*` | see schema                                                       | Reserved; not applied yet                          |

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
