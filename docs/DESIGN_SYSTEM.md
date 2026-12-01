# Design system

## Tokens (`src/design-system/tokens.ts`)

Semantic roles only: `bg`, `surface`, `elevated`, `fg`, `muted`, `subtle`, `accent`, `accentAlt`, `success`, `warning`, `error`, `info`, `selection`, `focus`, `border`, `borderStrong`, `diffAdd(Bg)`, `diffDel(Bg)`. Components never use hex values directly.

- **Motion:** spinner 90 ms per frame; stream flush every 33 ms.
- **Spacing:** terminal cells; `xs/sm = 1`, `md = 2`, `lg = 3`.
- **State glyphs:** `○ pending · ◌ queued · ◇ running · ◷ waiting · ⊘ blocked · ◆ approval · ✓ done · ✗ failed · – cancelled · ↷ skipped · ↻ retrying`. Shapes differ as well as colors, so states read in the `mono` theme and for color-blind users.

## Themes (`src/design-system/themes.ts`)

`graphite` (default: neutral near-black, white accents), `paper` (warm light), `sage` / `sage-dark` (green-gray with olive accent), `void` (pure black and white), `harbor` (slate with soft blue), plus `midnight`, `daylight` and `mono`. All are original palettes; none reproduces a product's branding.

## Brand (`src/design-system/brand.tsx`, `sync-field.tsx`)

- **Mark:** the identity. A raymarched 3D "Z" (extruded, rounded edges) lit with diffuse and specular light plus a soft diagonal light band that travels across it. Two renderers, chosen with `"mark"` in the config:
  - `braille` (default): each cell is a 2×4 grid of dots, 8× the glyph resolution, the technique popularised by drawille. Dots are lit by 4×4 ordered dithering; halo values stay dark so the background is clean.
  - `glyph`: one character per cell from a 26-step ramp (` .·,:;-~=+*ncvzyukxZYNK#%@`) over a dotted halo.
    Both use 12 grays between `subtle` and `fg`. The field scales with the window (up to 64×18 cells). It sways within ±0.6 rad so it always reads as a Z, spins when dragged, speeds up while Hermes connects or works, pauses on blur, and freezes after the first message or with `"motion": "reduced"`. Rays that miss a bounding sphere skip the march; a braille frame costs about 6–9 ms, a glyph frame about 2 ms. The terminal's own font is used; apps cannot change it.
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

## Sidebar (`src/tui/components/sidebar`)

An optional right-hand panel (`Sidebar.tsx`, 42 columns by default) on the `surface` background that answers, top to bottom: is anything still running (`ActivitySection`), what changed (`ChangesSection`) and how much of the session is used (`SessionSection`), with a dock of view chips and two hint rows at the foot. Each section header carries a fold chevron and a summary in the tone of its state: accent while work runs, success when idle or clean, warning when files changed. Running rows animate a spinner; finished ones show their state glyph for 10 s. In the changes list the file name comes first and its folder follows in `subtle`, with added and removed lines in aligned columns. Pure logic lives in `src/features/sidebar/`: activity (`activity.ts`), changes (`changes.ts`), row allocation (`layout.ts`), session figures (`metrics.ts`), gauges and formatting (`visual.ts`), the full file tree (`file-tree.ts`, `files.ts`), the OS process tree (`processes.ts`), links (`links.ts`). `bun run scripts/sidebar-frame.tsx [cols] [rows]` prints it with a scripted turn that leaves a subagent running, for design review.

- **Section header:** uppercase title, a hairline rule (`border`, `borderStrong` when active) to the edge and a right-aligned count. The section with the keyboard is brighter and prefixed `› `; the cursor row gets a `selection` band and an accent `▎`.
- **Rows:** split by `allocateRows`. Metrics and processes ask for exactly the rows their content needs (metrics drops its least important rows first when short); the file tree takes the rest; sections that cannot reach their minimum are dropped from the end.
- **Metrics:** context as a gauge (`━` filled in the tone of how full the window is, `─` track in `borderStrong`) with the raw figures beneath; tokens `↑ in ↓ out` with the cost right-aligned in `success`; four tiles (bold figure over a `subtle` label: turns, tools, agents, session; a running or unfinished tool tints the tools label); a plan gauge with the item in progress; the last QA run. Context turns `warning` at 65% and `error` at 85%, as in the status bar. An unreported value is a muted `–`, never a zero.
- **Files:** a change summary (`9 modified · 2 new`, each in its status color) above the tree. Chevrons `▸ ▾` in `subtle`, directories bold, changed files tinted by status with a right-aligned marker (`M` warning, `A` success, `D` error, `?` info, `!` error), dotfiles in `subtle`; a collapsed directory with changes shows `●`.
- **Processes:** one row per process: compact guides (`├ └ │` in `borderStrong`), the command with absolute paths cut to their last segment, then right-aligned CPU (`warning` from 50%) and resident memory. The selected process adds a row with pid and uptime. Zombies are left out. With the WebSocket attach the root is the gateway recorded in `$HERMES_HOME/gateway.pid`.
- **Dock:** key chips (`w` on `elevated` in `accent`, label in `muted`) for Workflow, Git, QA and the process list; chips that do not fit are dropped whole. Below it, key hints that change while the sidebar has focus.

## Overlays (`src/tui/overlays`)

`ListOverlay` (searchable list for commands, sessions, themes), `PermissionDialog` (inline panel with a left accent rule), `HelpOverlay`.

## Rules

- No decorative emoji, no ASCII art banners, one border style per surface.
- Borders mark structure only: composer rules, overlay frames, the approval accent.
- Long values truncate with `…`; layout must hold at 60×18.

## Not built yet

VirtualList, a generic TreeView (the sidebar's file and process trees are specific), Table, Tabs, Toast, DiffViewer screen.
