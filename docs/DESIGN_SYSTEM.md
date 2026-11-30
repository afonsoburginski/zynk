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

An optional right-hand column (`Sidebar.tsx`) with four sections, each a `Section` (one-row header plus a clipped body) of `Row`s. Pure logic lives in `src/features/sidebar/`: row allocation (`layout.ts`), metrics (`metrics.ts`), file tree (`file-tree.ts`, `files.ts`), process tree (`processes.ts`), links (`links.ts`).

- Structure only: one left rule (`border`, `focus` while the sidebar has the keyboard). The active section title takes a `▸`, the cursor row `→` on a `selection` band, as in the list overlays.
- Rows are split between sections by `allocateRows`: every section gets its minimum, sections that cannot fit are dropped from the end, fixed-size sections take what they want, and the file tree takes the rest.
- Metrics use the state colors (`success`, `warning`, `error`, `accent`); context turns `warning` at 65% and `error` at 85%, the same thresholds as the status bar. An unreported value is a muted `–`.
- File markers: `M` warning, `A` success, `D` error, `?` info, `!` error; a collapsed directory with changes shows `●` in `warning`.
- A process takes two rows: tree guides plus command, then pid, age, CPU and memory in `subtle`.

## Overlays (`src/tui/overlays`)

`ListOverlay` (searchable list for commands, sessions, themes), `PermissionDialog` (inline panel with a left accent rule), `HelpOverlay`.

## Rules

- No decorative emoji, no ASCII art banners, one border style per surface.
- Borders mark structure only: composer rules, overlay frames, the approval accent.
- Long values truncate with `…`; layout must hold at 60×18.

## Not built yet

VirtualList, a generic TreeView (the sidebar's file and process trees are specific), Table, Tabs, Toast, DiffViewer screen.
