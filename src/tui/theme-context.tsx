import { RGBA, SyntaxStyle, type CliRenderer } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react"
import type { Theme } from "../design-system/tokens"

interface ThemeValue {
  theme: Theme
  syntax: SyntaxStyle
}

const ThemeContext = createContext<ThemeValue | null>(null)

function buildSyntax(theme: Theme, renderer: CliRenderer): SyntaxStyle {
  const c = (hex: string) => RGBA.fromHex(hex)
  return SyntaxStyle.fromStyles(
    {
      default: { fg: c(theme.fg) },
      keyword: { fg: c(theme.accent) },
      "keyword.import": { fg: c(theme.accent) },
      string: { fg: c(theme.accentAlt) },
      comment: { fg: c(theme.subtle), italic: true },
      number: { fg: c(theme.warning) },
      boolean: { fg: c(theme.warning) },
      function: { fg: c(theme.info) },
      "function.method": { fg: c(theme.info) },
      type: { fg: c(theme.accentAlt) },
      constant: { fg: c(theme.warning) },
      property: { fg: c(theme.fg) },
      variable: { fg: c(theme.fg) },
      operator: { fg: c(theme.muted) },
      punctuation: { fg: c(theme.muted) },
      "markup.heading": { fg: c(theme.fg), bold: true },
      "markup.strong": { fg: c(theme.fg), bold: true },
      "markup.italic": { fg: c(theme.fg), italic: true },
      "markup.strikethrough": { fg: c(theme.muted) },
      "markup.list": { fg: c(theme.muted) },
      "markup.quote": { fg: c(theme.muted), italic: true },
      "markup.raw": { fg: c(theme.accentAlt) },
      "markup.raw.block": { fg: c(theme.fg) },
      "markup.link.label": { fg: c(theme.accent), underline: true },
      "markup.link.url": { fg: c(theme.subtle) },
    },
    renderer.nativeScene,
  )
}

export function ThemeProvider({ theme, children }: { theme: Theme; children: ReactNode }) {
  const renderer = useRenderer()
  const syntax = useMemo(() => buildSyntax(theme, renderer), [theme, renderer])
  useEffect(() => () => syntax.destroy(), [syntax])
  return <ThemeContext.Provider value={{ theme, syntax }}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error("useTheme outside ThemeProvider")
  return value
}
