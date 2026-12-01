/** A unified diff as display rows: file headers dropped, line numbers counted, tabs expanded. */

/** Columns a tab takes in the diff view; the terminal's own tab stops would misalign the gutter. */
const TAB_COLUMNS = 2

export type DiffRow =
  | { kind: "hunk"; oldStart: number; newStart: number; context: string }
  | { kind: "add" | "del" | "context"; oldNo?: number; newNo?: number; text: string }
  /** `\ No newline at end of file`, `Binary files differ`, a truncation notice. */
  | { kind: "note"; text: string }

/** Lines git prints before the first hunk; the view shows the file name itself. */
const FILE_HEADER =
  /^(diff --git |index |--- |\+\+\+ |new file mode|deleted file mode|old mode|new mode|similarity index|rename from|rename to|copy from|copy to|dissimilarity index)/
const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/

const expandTabs = (text: string) => text.replace(/\t/g, " ".repeat(TAB_COLUMNS))

export function parseDiffRows(lines: readonly string[]): DiffRow[] {
  const rows: DiffRow[] = []
  let oldNo = 0
  let newNo = 0
  let inHunk = false
  for (const line of lines) {
    const hunk = HUNK.exec(line)
    if (hunk) {
      oldNo = Number(hunk[1])
      newNo = Number(hunk[2])
      inHunk = true
      rows.push({ kind: "hunk", oldStart: oldNo, newStart: newNo, context: expandTabs(hunk[3] ?? "").trim() })
      continue
    }
    if (!inHunk) {
      if (line && !FILE_HEADER.test(line)) rows.push({ kind: "note", text: line })
      continue
    }
    if (line.startsWith("+")) rows.push({ kind: "add", newNo: newNo++, text: expandTabs(line.slice(1)) })
    else if (line.startsWith("-")) rows.push({ kind: "del", oldNo: oldNo++, text: expandTabs(line.slice(1)) })
    else if (line.startsWith(" "))
      rows.push({ kind: "context", oldNo: oldNo++, newNo: newNo++, text: expandTabs(line.slice(1)) })
    // The empty string after git's final newline is not a diff line.
    else if (line === "") continue
    else if (FILE_HEADER.test(line)) inHunk = false
    else rows.push({ kind: "note", text: line })
  }
  return rows
}

/** Lines added and removed, for the header of the view. */
export function countDiffRows(rows: readonly DiffRow[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const row of rows) {
    if (row.kind === "add") added++
    else if (row.kind === "del") removed++
  }
  return { added, removed }
}

/** Digits the line-number gutter needs for the largest number in `rows`. */
export function gutterDigits(rows: readonly DiffRow[]): number {
  let max = 0
  for (const row of rows) {
    if (row.kind === "add" || row.kind === "del" || row.kind === "context")
      max = Math.max(max, row.oldNo ?? 0, row.newNo ?? 0)
  }
  return Math.max(1, String(max).length)
}
