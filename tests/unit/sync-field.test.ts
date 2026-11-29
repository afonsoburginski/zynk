import { describe, expect, test } from "bun:test"
import { RAMP, renderBraille, renderMark } from "../../src/design-system/sync-field"

describe("renderMark", () => {
  const frame = renderMark(48, 14, { yaw: 0.4, pitch: 0.95 })
  const lit = (f: number[][]) => f.flat().filter((v) => v > 0).length

  test("returns a bounded grid of the requested size", () => {
    expect(frame).toHaveLength(14)
    expect(frame.every((r) => r.length === 48 && r.every((v) => v >= 0 && v <= 1))).toBe(true)
  })

  test("the mark fills the centre and corners hold only halo", () => {
    expect(frame[0]![0]!).toBeLessThan(0.24)
    expect(frame[13]![47]!).toBeLessThan(0.24)
    expect(frame.flat().filter((v) => v > 0.3).length).toBeGreaterThan(120)
  })

  test("shading varies across the surface (lit faces vs grazing faces)", () => {
    const values = frame.flat().filter((v) => v > 0)
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.3)
  })

  test("rotation changes the projection", () => {
    const turned = renderMark(48, 14, { yaw: 1.6, pitch: 0.95 })
    expect(lit(turned)).not.toBe(lit(frame))
  })

  test("ramp runs from blank to dense glyphs", () => {
    expect(RAMP[0]).toBe(" ")
    expect(RAMP.at(-1)).toBe("@")
  })
})

describe("renderBraille", () => {
  const cells = renderBraille(40, 12, { yaw: 0.35, pitch: -0.12 })
  test("emits braille patterns with the requested size", () => {
    expect(cells).toHaveLength(12)
    expect(cells.every((r) => r.length === 40 && r.every((c) => c.ch >= "\u2800" && c.ch <= "\u28ff"))).toBe(
      true,
    )
  })
  test("corners stay blank and the letter has lit dots", () => {
    expect(cells[0]![0]!.ch).toBe("\u2800")
    expect(cells.flat().filter((c) => c.ch !== "\u2800").length).toBeGreaterThan(60)
  })
})
