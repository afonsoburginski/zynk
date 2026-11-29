/**
 * Semantic design tokens. Components read roles (`fg.muted`, `state.running`), never raw colors,
 * so a theme is a single mapping and density/spacing changes don't touch component code.
 */

export interface Theme {
  name: string
  appearance: "dark" | "light" | "mono"
  bg: string
  surface: string
  elevated: string
  fg: string
  muted: string
  subtle: string
  accent: string
  accentAlt: string
  success: string
  warning: string
  error: string
  info: string
  selection: string
  focus: string
  border: string
  borderStrong: string
  diffAdd: string
  diffAddBg: string
  diffDel: string
  diffDelBg: string
}

export const spacing = { none: 0, xs: 1, sm: 1, md: 2, lg: 3 } as const

export type Density = "compact" | "comfortable"

export const motion = {
  /** Spinner frame interval; slow enough to read as calm, fast enough to show liveness. */
  spinnerMs: 90,
  /** Streaming text is batched to this cadence so the renderer never redraws per token. */
  streamFlushMs: 33,
} as const

/** Glyphs for execution states. Shapes differ as well as colors so state survives monochrome themes. */
export const glyphs = {
  pending: "○",
  queued: "◌",
  running: "◇",
  waiting: "◷",
  blocked: "⊘",
  approval: "◆",
  done: "✓",
  failed: "✗",
  cancelled: "–",
  skipped: "↷",
  retrying: "↻",
  prompt: "›",
  bullet: "·",
  branch: "├─",
  branchLast: "└─",
  pipe: "│",
} as const

export const spinnerFrames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const

export type ExecutionState = keyof Pick<
  typeof glyphs,
  | "pending"
  | "queued"
  | "running"
  | "waiting"
  | "blocked"
  | "approval"
  | "done"
  | "failed"
  | "cancelled"
  | "skipped"
  | "retrying"
>

export function stateColor(theme: Theme, state: ExecutionState): string {
  switch (state) {
    case "done":
      return theme.success
    case "failed":
      return theme.error
    case "running":
    case "retrying":
      return theme.accent
    case "approval":
    case "blocked":
    case "waiting":
      return theme.warning
    default:
      return theme.muted
  }
}
