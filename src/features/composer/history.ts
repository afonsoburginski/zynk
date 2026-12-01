import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { stateDir } from "../../infrastructure/configuration/paths"
import { redactSecrets } from "../../infrastructure/security/sanitize"

const MAX_ENTRIES = 500

export function historyPath(): string {
  return join(stateDir(), "prompt-history.jsonl")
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

/** Prompts are stored with likely credentials redacted: a pasted token must not land on disk. */
export function appendHistory(entry: string, path = historyPath()): void {
  try {
    mkdirSync(dirname(path), { recursive: true })
    appendFileSync(path, JSON.stringify(redactSecrets(entry)) + "\n")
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

export interface PasteStore {
  placeholders: Map<string, string>
}

/**
 * Same knobs and defaults as Hermes (`paste_collapse_threshold`, `paste_collapse_char_threshold`
 * in config.yaml). 0 disables that limit; both 0 disables collapsing entirely.
 */
export interface PasteLimits {
  lines: number
  chars: number
}

export const HERMES_PASTE_DEFAULTS: PasteLimits = { lines: 5, chars: 2000 }

/** Collapses large pastes to a token in the composer; `expandPastes` restores the full text on submit. */
export function collapsePaste(
  text: string,
  store: PasteStore,
  limits: PasteLimits = HERMES_PASTE_DEFAULTS,
): string | null {
  const lines = text.split("\n").length
  const overLines = limits.lines > 0 && lines > limits.lines
  const overChars = limits.chars > 0 && text.length > limits.chars
  if (!overLines && !overChars) return null
  const token = `[Pasted #${store.placeholders.size + 1} · ${lines} lines]`
  store.placeholders.set(token, text)
  return token
}

export function expandPastes(text: string, store: PasteStore): string {
  let out = text
  for (const [token, value] of store.placeholders) out = out.split(token).join(value)
  return out
}

function nonNegativeInt(raw: unknown, fallback: number): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? parseInt(raw, 10) : NaN
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback
}

/** Mirrors ui-tui `_pasteCollapseLinesFromConfig` / `_pasteCollapseCharsFromConfig`. */
export function pasteLimitsFromConfig(config: Record<string, unknown> | undefined): PasteLimits {
  if (!config) return HERMES_PASTE_DEFAULTS
  return {
    lines: nonNegativeInt(config.paste_collapse_threshold, HERMES_PASTE_DEFAULTS.lines),
    chars: nonNegativeInt(config.paste_collapse_char_threshold, HERMES_PASTE_DEFAULTS.chars),
  }
}
