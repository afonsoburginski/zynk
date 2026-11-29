# Changelog

## Unreleased
- Renamed the project from Kestrel to Zynk: package and binary `zynk`, config in `~/.config/zynk/`, state and logs in `~/.local/state/zynk/`, environment variables `ZYNK_*` (formerly `KESTREL_*`), Hermes session source `zynk`.
- Welcome card with the gradient wordmark and sync-wave animation while Hermes connects, live model/project/toolkit rows, recent sessions and rotating tips. Gradient mark in the header.
- Fixed skill detection in `commands.catalog` (skill keys carry a leading slash).
- Added docs/NAMING.md with name availability and trademark risk.

## 0.1.0 — 2026-11-29
- Hermes runtime adapter over `tui_gateway` stdio JSON-RPC: sessions, streaming, tool events, approvals, clarify/secret/sudo, interrupt, slash commands, path completion, capability discovery.
- Conversational TUI: streaming Markdown transcript, tool rows with inline diffs, multiline composer with history and suggestions, session picker, command palette, inline approval panel, status bar, three themes.
- Headless mode with text, JSON and JSONL output and documented exit codes.
- Contract test against the installed Hermes OpenRPC document; live integration test.
- Phase 0 research on Cursor CLI, Qoder CLI and xAI (Grok) Build, and the feature parity matrix.
