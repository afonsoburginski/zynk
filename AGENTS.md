# Zynk — agent instructions

Bun + TypeScript (strict) + React on OpenTUI. Hermes Agent is the runtime, reached over `tui_gateway` JSON-RPC.

## Layout
- `src/runtime/contracts/` — runtime-agnostic interfaces and normalized events. UI depends only on these.
- `src/runtime/adapters/hermes/` — JSON-RPC peer, Zod wire schemas, event normalization, process spawn, install discovery.
- `src/features/` — pure logic (conversation reducer, command registry, composer history). No OpenTUI imports.
- `src/design-system/` — tokens, themes, primitives.
- `src/tui/` — screens, components, overlays. `src/headless/` — non-interactive runner.
- `docs/` — product, architecture, specs, research, ADRs (English).

## Rules
- Never invent gateway methods or events. Every name used must be listed in `src/runtime/adapters/hermes/wire.ts` (`USED_*`) and pass `tests/contract`. Source of truth: `$HERMES_ROOT/apps/shared/src/gateway-contract.generated.ts`.
- UI components never touch raw wire frames; add a normalized event instead.
- Every string from the runtime, tools or repository goes through `sanitizeTerminalText` before rendering.
- Never show progress or state the runtime did not report. No fabricated steps, no fake percentages.
- Approvals fail closed: no handler means deny.
- Comments explain non-obvious decisions only. Docs, comments and commits in English.

- Always use `bun` (install, run, test, x); never `npm`, `npx`, `yarn` or `pnpm`.

## Gate
`bun run typecheck && bun test`. Run `bun run test:integration` when touching the adapter (spends tokens).
