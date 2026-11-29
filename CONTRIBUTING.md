# Contributing

1. Read [AGENTS.md](AGENTS.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
2. For a feature larger than a fix, write or update the spec first (`docs/` or `docs/adr/`), including acceptance criteria and the test strategy. Update [docs/FEATURE_PARITY.md](docs/FEATURE_PARITY.md) status when done.
3. Keep logic in `src/features/` pure and covered by unit tests; cover screens with component tests in `tests/unit/tui.test.tsx` using the OpenTUI test renderer.
4. Adapter changes require the contract test to pass and a run of `bun run test:integration` against a real Hermes.
5. Gate: `bun run typecheck && bun test && bun run format:check`.
6. Commits: Conventional Commits (`feat(tui): …`, `fix(runtime): …`, `docs(adr): …`).
