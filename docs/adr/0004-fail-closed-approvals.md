# ADR 0004: Approvals fail closed

Date: 2026-11-29 · Status: Accepted

## Decision

Zynk never auto-approves. Deny is the default selection; Esc denies; no handler means deny; headless defaults to `--approvals deny` and reports each decision. `--approvals once` is an explicit opt-in that still respects the choices Hermes offers.

## Consequences

Unattended headless runs that need dangerous commands fail visibly instead of silently executing them.
