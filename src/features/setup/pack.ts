import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { SetupContext } from "./context"

/** Python bytecode caches are build output, never part of the pack. */
const SKIPPED = new Set(["__pycache__"])

/**
 * Copies the pack shipped with this Zynk into its data folder. Services and hooks point at the copy,
 * so upgrading or removing the npm package never breaks them; every setup and update refreshes it.
 */
export function syncPack(ctx: SetupContext): void {
  mkdirSync(ctx.packTarget, { recursive: true })
  for (const entry of readdirSync(ctx.packSource)) {
    if (SKIPPED.has(entry)) continue
    const target = join(ctx.packTarget, entry)
    rmSync(target, { recursive: true, force: true })
    cpSync(join(ctx.packSource, entry), target, {
      recursive: true,
      filter: (source) => !SKIPPED.has(source.split("/").pop() ?? ""),
    })
  }
}

export const packSynced = (ctx: SetupContext): boolean => existsSync(join(ctx.packTarget, "skills"))
