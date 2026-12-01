# Security

## Model

Zynk renders untrusted content (model output, tool results, repository files) and relays approval decisions that gate command execution. Its responsibilities:

- **Terminal injection.** All runtime strings pass `sanitizeTerminalText`, which strips CSI/OSC/DCS/APC sequences (including OSC 52 clipboard writes and title changes) and C0/C1 control characters.
- **Approvals.** Approval requests are answered only by explicit user action. Deny is the default selection, Esc denies, and with no UI handler (or in headless mode with `--approvals deny`, the default) the adapter denies. Hermes approval policies are never bypassed. The one automatic path is the opt-in `--approvals once` of headless mode, which answers each Hermes approval request with "once" and reports every decision in its output.
- **Secrets.** Secret and sudo prompts use masked input; values are sent only as the request's response and never logged. Log lines go through `redactSecrets`.
- **Process boundaries.** The gateway is spawned with an argument array (no shell). `git` and `gh` also run as argument arrays. The QA Center runs the commands the project itself defines (its package.json scripts, or `.zynk/qa.json`, whose `run` strings go through `sh -c`), so open it only in repositories you trust. Zynk adds no network egress of its own for conversations: all model and tool traffic is Hermes's. The exceptions are the once-a-day update check (the npm registry for Zynk, `hermes update --check` for Hermes), which you can turn off with `"updates": { "check": false }`, and the downloads that `zynk update` and `zynk setup` make when you run them.
- **Configuration.** Config is schema-validated; invalid files fall back to defaults with a warning.
- **State.** Zynk keeps its own logs, prompt history and QA evidence under `~/.local/state/zynk/`, never inside the repositories it works on. Prompt history is stored with credentials redacted.

## The Zynk pack for Hermes

`zynk setup` installs services on your machine. What they expose:

- The mem0 store (Qdrant) and the embedder (Ollama) run in Docker and listen on loopback only (`127.0.0.1`).
- The mem0 bridge listens on loopback only. Because every local process can reach loopback, each request must carry the key in `$HERMES_HOME/mem0-bridge.key`, which `zynk setup` generates (random, mode 0600, as is `mem0.json`). Without the key, other local processes cannot spend your model quota through the bridge.
- The bridge and the hook call models only through Hermes, so credentials stay in Hermes and are never copied into the pack.
- The memory distill hook drops values that look like secrets or personal data before it stores a fact.

The install script downloads and runs other installers (Bun and the official Hermes installer). It is a plain shell script in the repository (`install.sh`); read it before you pipe it to `sh`.

## Reporting

Report vulnerabilities privately, not in a public issue. Use GitHub private vulnerability reporting for this repository: open the Security tab, then "Report a vulnerability". If that option is not available to you, open an issue that only asks for a private contact, without any detail of the problem, and the maintainer will reply with one.

Include the Zynk and Hermes versions, your OS, the steps to reproduce, and the impact you see. Please give the maintainer reasonable time to fix the problem before you publish it.
