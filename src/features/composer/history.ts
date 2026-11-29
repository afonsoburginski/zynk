import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

const MAX_ENTRIES = 500

export function historyPath(): string {
  return join(homedir(), ".local", "state", "zynk", "prompt-history.jsonl")
}

export function loadHistory(path = historyPath()): string[] {
  if (!existsSync(path)) return []
  try {
    return readFileSync(path, "utf8")
      .split("\n")
      .filter(Boolean)
      .slice(-MAX_ENTRIES)
      .flatMap((line) => {
        try {
          const value = JSON.parse(line)
          return typeof value === "string" ? [value] : []
        } catch {
          return []
        }
      })
  } catch {
    return []
  }
}

export function appendHistory(entry: string, path = historyPath()): void {
  try {
    mkdirSync(dirname(path), { recursive: true })
    appendFileSync(path, JSON.stringify(entry) + "\n")
  } catch {
    // History is a convenience; failures must not block submission.
  }
}

/** Cursor over prompt history; index === entries.length means "the live draft". */
export class HistoryCursor {
  private index: number
  private draft = ""

  constructor(private entries: string[]) {
    this.index = entries.length
  }

  push(entry: string): void {
    if (entry.trim() && this.entries[this.entries.length - 1] !== entry) this.entries.push(entry)
    this.index = this.entries.length
    this.draft = ""
  }

  previous(current: string): string | undefined {
    if (this.index === 0) return undefined
    if (this.index === this.entries.length) this.draft = current
    this.index--
    return this.entries[this.index]
  }

  next(): string | undefined {
    if (this.index >= this.entries.length) return undefined
    this.index++
    return this.index === this.entries.length ? this.draft : this.entries[this.index]
  }
}

const PASTE_LINE_LIMIT = 12
const PASTE_CHAR_LIMIT = 1500

export interface PasteStore {
  placeholders: Map<string, string>
}

/** Collapses large pastes to a token in the composer; `expandPastes` restores the full text on submit. */
export function collapsePaste(text: string, store: PasteStore): string | null {
  const lines = text.split("\n").length
  if (lines <= PASTE_LINE_LIMIT && text.length <= PASTE_CHAR_LIMIT) return null
  const token = `[Pasted #${store.placeholders.size + 1} · ${lines} lines]`
  store.placeholders.set(token, text)
  return token
}

export function expandPastes(text: string, store: PasteStore): string {
  let out = text
  for (const [token, value] of store.placeholders) out = out.split(token).join(value)
  return out
}
