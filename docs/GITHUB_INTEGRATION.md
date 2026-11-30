# GitHub integration

Status: **implemented** in `src/features/git/` and `src/tui/overlays/GitView.tsx` (Ctrl+G, `/git`). Not yet: PR checkout, request review, step-level log windowing over 5 MB (the failed log keeps the last 600 lines), rate-limit reset display.

## Approach

- Use `gh` (already authenticated by the user) via argument arrays, and `gh api` for REST/GraphQL. No token handling inside Zynk.
- Respect permissions and branch protection: actions the API rejects are shown as rejected, never retried with escalation.

## Views

- **Repository overview:** branch, remote, open PRs, required checks (`gh pr status`, `gh api repos/{o}/{r}/branches/{b}/protection` when permitted).
- **Pull requests:** list, detail, commits, review state, mergeability, checks (`gh pr list/view --json …`).
- **Actions:** workflows, runs, jobs, steps, logs, annotations, artifacts (`gh run list/view --json`, `gh run view --log`, `gh api …/check-runs/{id}/annotations`). Job dependencies come only from the workflow file's `needs` or the API, never inferred.

## Actions requiring confirmation

Rerun failed jobs, rerun workflow, cancel run, create PR, request review. Each shows the exact `gh` command before running.

## Agent hand-off

"Investigate failure" opens a Hermes turn seeded with the failing step's log excerpt (bounded size, sanitized) and the related commit range.

## Acceptance criteria

- Every status shown maps to a field from `gh` JSON output.
- Logs over 5 MB are streamed and windowed, not loaded whole.
- Rate-limit responses are surfaced with reset time.
