# ADR 0002: OpenTUI with React as the renderer

Date: 2026-11-29 · Status: Accepted

## Context

The product requires high-quality terminal rendering, streaming Markdown, diffs, and testability.

## Decision

Use `@opentui/core` and `@opentui/react` 0.9.0, pinned exactly. 0.9.0 was chosen over 0.9.9 because it was over two weeks old at selection time.

## Consequences

- Native streaming Markdown, sticky-bottom scrollbox, textarea with configurable bindings, diff and code renderables, and a test renderer with mock input and frame capture are available.
- Pre-1.0 API: upgrades need the component tests and a live frame check.
