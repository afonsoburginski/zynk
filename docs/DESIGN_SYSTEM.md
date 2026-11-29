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
