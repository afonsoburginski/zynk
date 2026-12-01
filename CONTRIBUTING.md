# Contributing

Thanks for helping. This page covers setup, the rules the code follows, the checks every change must pass, and what a good pull request looks like. By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).

## Set up

You need Bun 1.3 or newer and Hermes Agent (`hermes` on `PATH`). The unit and component tests do not need Hermes. The contract tests skip themselves without it, and the integration tests need it.

```bash
git clone https://github.com/afonsoburginski/zynk
cd zynk
bun install
bun run start        # runs the TUI from the checkout
```

Always use `bun` (install, run, test, x). Do not use `npm`, `npx`, `yarn` or `pnpm`.

## Where things live

- `src/runtime/contracts/`: runtime-agnostic interfaces and normalized events. The UI depends only on these.
- `src/runtime/adapters/hermes/`: the JSON-RPC peer, Zod wire schemas, event normalization, process spawn and install discovery.
- `src/features/`: pure logic (conversation reducer, command registry, composer history). No OpenTUI imports.
- `src/design-system/`: tokens, themes, primitives.
- `src/tui/`: screens, components, overlays.
- `src/headless/`: the non-interactive runner.
- `src/infrastructure/`: configuration, logging, security helpers.
- `tests/unit/`, `tests/contract/`, `tests/integration/`: see [docs/TESTING.md](docs/TESTING.md).
- `integrations/hermes/`: the Zynk pack for Hermes (process skills, mem0 files, memory distill hook), installed by `zynk setup`.
- `docs/`: product, architecture, specs, research and ADRs, all in English.

[AGENTS.md](AGENTS.md) is the short version of the layout and the rules, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the layers.

## Rules the code follows

- Never invent gateway methods or events. Every name Zynk uses is listed in `src/runtime/adapters/hermes/wire.ts` (`USED_*`) and must pass the contract test.
- UI components never touch raw wire frames. Add a normalized event instead.
- Every string that comes from the runtime, tools or a repository goes through `sanitizeTerminalText` before it is rendered.
- Never show progress or state the runtime did not report. No made-up steps, no fake percentages.
- Approvals fail closed: no handler means deny.
- Comments explain non-obvious decisions only. Docs, comments and commit messages are in English.

## Making a change

1. For anything larger than a fix, write or update the spec first (in `docs/`, or an ADR in `docs/adr/`), with acceptance criteria and a test strategy. Open an issue first if you are unsure the change fits.
2. Keep logic in `src/features/` pure and covered by unit tests. Cover screens with component tests in `tests/unit/tui.test.tsx`, which use the OpenTUI test renderer.
3. A change to the Hermes adapter must pass the contract test and a run of `bun run test:integration` against a real Hermes. That run spends model tokens.
4. Update the docs the change touches: `docs/CONFIGURATION.md` for config keys and CLI flags, `docs/KEYBINDINGS.md` for keys, and a line under "Unreleased" in [CHANGELOG.md](CHANGELOG.md) for anything a user can see.
5. Changes under `integrations/hermes/` must stay generic: no personal names, paths, accounts or private tools, and the skills stay in English.

## The gate

Run this before you push. CI runs the same checks on Linux and macOS.

```bash
bun run typecheck && bun test && bun run format:check
```

`bun run format` fixes formatting. When you touch the adapter, also run `bun run test:integration`.

## Commits

Use `<type>: <description>` with one of `feat`, `fix`, `refactor`, `test`, `docs` or `chore`. Write the description in English, in the imperative, on one line. A scope is optional, for example `feat(tui): ...` or `fix(runtime): ...`.

```
feat: fold sidebar sections
fix: keep background subagents visible after the turn ends
docs: describe zynk setup
```

## Pull requests

- Keep it small and about one thing. Unrelated cleanups go in their own pull request.
- The title says what the change does, in the commit style above.
- The description says the problem, what the change does, and why it is the right fix. A reader should not have to open the spec to understand it.
- Link the issue, spec or ADR when there is one.
- Say how you tested it, and paste the gate result. Mention it if you ran `bun run test:integration`.
- Add screenshots or terminal frames for visible changes (`bun run scripts/live-frames.tsx` prints frames against a real Hermes).
- Do not weaken, skip or delete a test to get green. If a test is wrong, fix the test and say why.

## Reporting bugs and vulnerabilities

Open an issue with the Zynk version (`zynk --version`), the Hermes version, your OS, what you did and what you expected. The `/doctor` output helps. Do not paste secrets or private repository content, and read `~/.local/state/zynk/zynk.log` before you attach it.

Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## How main is protected

- Changes reach `main` only through pull requests. Direct pushes, force pushes and deleting `main` are blocked for everyone except the maintainer.
- A pull request needs the CI checks on Linux and macOS to pass, an approving review from the code owner (`.github/CODEOWNERS`), and every review conversation resolved. A new push dismisses an earlier approval.
- Pull requests are squash-merged, so `main` keeps one commit per change.
- Release tags (`v*`) are created only by the maintainer; a tag publishes to npm and GitHub Releases.
- Workflows from first-time and outside contributors wait for the maintainer's approval before they run.
