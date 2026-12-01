import type { SidebarSection } from "../../infrastructure/configuration/config"

/**
 * The transcript column keeps at least this many columns: the rest of the UI is laid out to hold
 * at 60 wide (docs/DESIGN_SYSTEM.md), so the sidebar steps aside before it squeezes the transcript.
 */
export const MIN_TRANSCRIPT_COLUMNS = 60

/**
 * A sidebar width inside the configured bounds that still leaves the transcript its minimum, for a
 * width asked by dragging the border or pressing `[` / `]`.
 */
export function clampSidebarWidth(width: number, terminalWidth: number, min: number, max: number): number {
  const room = terminalWidth - MIN_TRANSCRIPT_COLUMNS
  return Math.max(min, Math.min(max, room, Math.round(width)))
}

/** Columns the sidebar spends on its left rule and horizontal padding. */
export const SIDEBAR_CHROME_COLUMNS = 3

/** Blank rows between two stacked sections. */
const SECTION_GAP_ROWS = 1

export function sidebarFits(terminalWidth: number, sidebarWidth: number): boolean {
  return terminalWidth - sidebarWidth >= MIN_TRANSCRIPT_COLUMNS
}

export function sidebarContentWidth(sidebarWidth: number): number {
  return Math.max(1, sidebarWidth - SIDEBAR_CHROME_COLUMNS)
}

export interface SectionRequest {
  id: SidebarSection
  /** Rows (header included) below which the section is unreadable. */
  min: number
  /** Rows the section would like; `Infinity` marks a section that takes whatever is left. */
  want: number
}

/**
 * Splits the sidebar's rows between its sections. Every section first gets its minimum; sections
 * that do not fit are dropped from the end of the configured order. Leftover rows go to the
 * fixed-size sections in order, and whatever remains goes to the flexible one (the file tree).
 */
export function allocateRows(total: number, requests: SectionRequest[]): Map<SidebarSection, number> {
  const kept = [...requests]
  const minimum = (list: SectionRequest[]) =>
    list.reduce((sum, r) => sum + r.min, 0) + SECTION_GAP_ROWS * Math.max(0, list.length - 1)
  while (kept.length > 1 && minimum(kept) > total) kept.pop()

  const rows = new Map<SidebarSection, number>(kept.map((r) => [r.id, r.min]))
  let spare = Math.max(0, total - minimum(kept))
  for (const r of kept) {
    if (r.want === Infinity) continue
    const extra = Math.min(spare, Math.max(0, r.want - r.min))
    rows.set(r.id, r.min + extra)
    spare -= extra
  }
  const flexible = kept.find((r) => r.want === Infinity)
  if (flexible) rows.set(flexible.id, flexible.min + spare)
  return rows
}

/** First row of a window of `capacity` rows that keeps `cursor` visible, centred when it can be. */
export function windowStart(count: number, cursor: number, capacity: number): number {
  if (capacity <= 0 || count <= capacity) return 0
  const centred = cursor - Math.floor(capacity / 2)
  return Math.min(Math.max(0, centred), count - capacity)
}

/** Cuts `text` to `max` characters with an ellipsis, keeping leading spaces (tree indentation) intact. */
export function clipText(text: string, max: number): string {
  if (max <= 0) return ""
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text
}
