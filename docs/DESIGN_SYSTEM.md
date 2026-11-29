# Design system

## Tokens (`src/design-system/tokens.ts`)
Semantic roles only: `bg`, `surface`, `elevated`, `fg`, `muted`, `subtle`, `accent`, `accentAlt`, `success`, `warning`, `error`, `info`, `selection`, `focus`, `border`, `borderStrong`, `diffAdd(Bg)`, `diffDel(Bg)`. Components never use hex values directly.

- **Motion:** spinner 90 ms per frame; stream flush every 33 ms.
- **Spacing:** terminal cells; `xs/sm = 1`, `md = 2`, `lg = 3`.
- **State glyphs:** `○ pending · ◌ queued · ◇ running · ◷ waiting · ⊘ blocked · ◆ approval · ✓ done · ✗ failed · – cancelled · ↷ skipped · ↻ retrying`. Shapes differ as well as colors, so states read in the `mono` theme and for color-blind users.

## Themes (`src/design-system/themes.ts`)
`midnight` (default, dark), `daylight` (light), `mono`. Accent is blue with a teal secondary.

## Brand (`src/design-system/brand.tsx`, `sync-field.tsx`)
- **Sync field:** the identity. A 30×9 interactive ASCII field where a "Z" emerges from a density ramp (` .·:-=+*nykzZYNK#`) modulated by two interfering circular waves, two agents in sync. Hovering moves the second wave source to the pointer; clicking sends an expanding ripple. It moves faster while Hermes connects or a turn runs, and freezes once the conversation starts or with `"motion": "reduced"`. Colors come from 7 buckets between `subtle`, `accent` and `accentAlt`, and same-color runs share one span, so a frame costs about 30 nodes. `computeField` is pure and unit-tested.
- **Welcome card:** the first transcript entry, so it scrolls away with the conversation. Shows the field, the gradient name and tagline, version, live model, project and branch, command and skill counts from `commands.catalog`, recent sessions from `session.list` (at 124+ columns), and one tip. Values the runtime has not reported yet say so ("connecting to Hermes…", "loading…") instead of showing placeholders. Below 26 rows it drops the field, the tip and padding.
- **Inline mark:** gradient "zynk" in the card and, once the conversation has started, in the header.

## Primitives (`src/design-system/components/primitives.tsx`)
`Spinner`, `StateGlyph`, `KeyHint`, `KeyHints`, `Divider`, `Badge`, plus `formatDuration`, `formatTokens`, `truncate`.

## Conversation components (`src/tui/components`)
- `Transcript`: sticky-bottom scrollbox. The welcome card comes first, then blocks: user messages on a `surface` band with an accent bar `▌`, assistant messages as streaming Markdown behind a teal `●`, notices with state glyphs.
- `ToolGroup` (`ToolCall.tsx`): consecutive tool calls fold into one block. The header shows the action count and a category summary ("1 read, 1 search, 1 command") plus the total duration; tree rows (`├ └`) show a verb from `tool-labels.ts` ("Read", "Ran", "Searched"), the target and a right-aligned duration. A runtime summary hangs below its row as `└ …`. Finished blocks longer than 4 rows collapse to their last 3 (Ctrl+O shows all). A tool the runtime never reported complete is shown as `–` unfinished, never as done.
- `TurnFooter`: after each turn, `done  6.0s · 3 actions · 445 tokens out · context 3%`. Duration is measured by Zynk; tokens and context come from Hermes usage.
- `PlanPanel`: the agent's task list from `todo.updated`, shown above the activity line while items are open.
- `Composer`: a rounded input box. Options (commands, skills, paths) list below it as in Cursor's CLI: `→` marks the active row, which is bold, with description and category columns and a position counter.
- `ActivityLine`: visible only while a turn runs. Shows the current action, elapsed time, tool count and how to interrupt.
- `StatusBar`: two lines under the composer. One for context (connection dot, model, context %, cwd, branch), one for keyboard hints that change while a turn runs.

## Overlays (`src/tui/overlays`)
`ListOverlay` (searchable list for commands, sessions, themes), `PermissionDialog` (inline panel with a left accent rule), `HelpOverlay`.

## Rules
- No decorative emoji, no ASCII art banners, one border style per surface.
- Borders mark structure only: composer rules, overlay frames, the approval accent.
- Long values truncate with `…`; layout must hold at 60×18.

## Not built yet
VirtualList, TreeView, Table, Tabs, Toast, WorkflowGraph, AgentTree, DiffViewer screen, QA components.
