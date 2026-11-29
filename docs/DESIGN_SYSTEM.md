# Design system

## Tokens (`src/design-system/tokens.ts`)
Semantic roles only: `bg`, `surface`, `elevated`, `fg`, `muted`, `subtle`, `accent`, `accentAlt`, `success`, `warning`, `error`, `info`, `selection`, `focus`, `border`, `borderStrong`, `diffAdd(Bg)`, `diffDel(Bg)`. Components never use hex values directly.

- **Motion:** spinner 90 ms per frame; stream flush every 33 ms.
- **Spacing:** terminal cells; `xs/sm = 1`, `md = 2`, `lg = 3`.
- **State glyphs:** `○ pending · ◌ queued · ◇ running · ◷ waiting · ⊘ blocked · ◆ approval · ✓ done · ✗ failed · – cancelled · ↷ skipped · ↻ retrying`. Shapes differ as well as colors, so states read in the `mono` theme and for color-blind users.

## Themes (`src/design-system/themes.ts`)
`midnight` (default, dark), `daylight` (light), `mono`. Accent is blue with a teal secondary.

## Brand (`src/design-system/brand.tsx`)
- **Wordmark:** "zynk" in a two-row block face, colored per column from `accent` (blue) to `accentAlt` (teal).
- **Sync wave:** the signature motion. While the Hermes gateway is starting, a cosine-looped gradient travels through the wordmark (60 ms per step); once connected it rests on the static gradient. It is the only decorative animation in the app.
- **Welcome card:** the first transcript entry, so it scrolls away with the conversation. Shows tagline, version, live model, project and branch, command and skill counts from `commands.catalog`, recent sessions from `session.list` (at 96+ columns), and one rotating tip. Values the runtime has not reported yet say so ("connecting to Hermes…", "loading…") instead of showing placeholders.
- **Inline mark:** gradient "zynk" in the header once the conversation has started.

## Primitives (`src/design-system/components/primitives.tsx`)
`Spinner`, `StateGlyph`, `KeyHint`, `KeyHints`, `Divider`, `Badge`, plus `formatDuration`, `formatTokens`, `truncate`.

## Conversation components (`src/tui/components`)
- `Transcript` — sticky-bottom scrollbox; user messages on a `surface` band with a `›` marker, assistant messages as streaming Markdown, notices with state glyphs.
- `ToolCall` — one line collapsed (glyph, label, preview, duration, `diff` marker); expanded shows summary, inline diff or the first 14 result lines.
- `Composer` — top/bottom rule, `›` prompt, suggestion list above the input.
- `ActivityLine` — visible only while a turn runs: current action, elapsed seconds, tool count, how to interrupt.
- `StatusBar` — connection dot and configurable items.

## Overlays (`src/tui/overlays`)
`ListOverlay` (searchable list for commands, sessions, themes), `PermissionDialog` (inline panel with a left accent rule), `HelpOverlay`.

## Rules
- No decorative emoji, no ASCII art banners, one border style per surface.
- Borders mark structure only: composer rules, overlay frames, the approval accent.
- Long values truncate with `…`; layout must hold at 60×18.

## Not built yet
VirtualList, TreeView, Table, Tabs, Toast, WorkflowGraph, AgentTree, DiffViewer screen, QA components.
