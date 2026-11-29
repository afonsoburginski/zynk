/**
 * Model output, tool results and repository content are untrusted. Raw escape sequences in them could
 * move the cursor, retitle the terminal, write to the clipboard (OSC 52) or spoof UI, so every string
 * that reaches the renderer passes through here. Tabs and newlines survive; everything else in C0/C1 goes.
 */

// CSI, OSC (BEL or ST terminated), DCS/SOS/PM/APC strings, and lone two-byte escapes.
const ESCAPE_SEQUENCES =
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][\s\S]*?(?:\u0007|\u001b\\)|\u001b[PX^_][\s\S]*?\u001b\\|\u009b[0-?]*[ -/]*[@-~]|\u009d[\s\S]*?(?:\u0007|\u009c)|\u001b[@-Z\\-_]/g

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g

export function sanitizeTerminalText(input: string): string {
  if (!input) return ""
  return input.replace(ESCAPE_SEQUENCES, "").replace(/\r\n?/g, "\n").replace(CONTROL_CHARS, "")
}

const SECRET_PATTERNS: RegExp[] = [
  /\b(sk-[A-Za-z0-9_-]{16,})\b/g,
  /\b(gh[pousr]_[A-Za-z0-9]{20,})\b/g,
  /\b(xox[abpr]-[A-Za-z0-9-]{10,})\b/g,
  /\b(AKIA[0-9A-Z]{16})\b/g,
  /(Bearer\s+)[A-Za-z0-9._-]{16,}/gi,
]

/** Redacts likely credentials before text is written to logs or exported. */
export function redactSecrets(input: string): string {
  return SECRET_PATTERNS.reduce(
    (text, pattern) =>
      text.replace(pattern, (match, prefix: string) =>
        prefix && /bearer/i.test(prefix) ? `${prefix}[redacted]` : "[redacted]",
      ),
    input,
  )
}
