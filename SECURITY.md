# Security

## Model
Zynk renders untrusted content (model output, tool results, repository files) and relays approval decisions that gate command execution. Its responsibilities:

- **Terminal injection.** All runtime strings pass `sanitizeTerminalText`, which strips CSI/OSC/DCS/APC sequences (including OSC 52 clipboard writes and title changes) and C0/C1 control characters.
- **Approvals.** Approval requests are answered only by explicit user action. Deny is the default selection, Esc denies, and with no UI handler (or in headless mode with `--approvals deny`) the adapter denies. Hermes approval policies are never bypassed; Zynk has no auto-approve path of its own.
- **Secrets.** Secret and sudo prompts use masked input; values are sent only as the request's response and never logged. Log lines go through `redactSecrets`.
- **Process boundaries.** The gateway is spawned with an argument array (no shell). Zynk adds no network egress of its own; all model and tool traffic is Hermes's.
- **Configuration.** Config is schema-validated; invalid files fall back to defaults with a warning.

## Reporting
Report vulnerabilities privately to the maintainer rather than in a public issue.
