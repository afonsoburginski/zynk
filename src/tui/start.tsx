import { createCliRenderer } from "@opentui/core"
import { createRoot } from "@opentui/react"
import { useState } from "react"
import { resolveTheme } from "../design-system/themes"
import { loadConfig, saveConfig, type ZynkConfig } from "../infrastructure/configuration/config"
import type { Logger } from "../infrastructure/logging/logger"
import { HermesRuntime } from "../runtime/adapters/hermes/adapter"
import type { AgentRuntime } from "../runtime/contracts/runtime"
import { App } from "./App"
import { startLoopMonitor } from "../infrastructure/perf/loop-monitor"
import { ThemeProvider } from "./theme-context"

export interface StartOptions {
  runtime: AgentRuntime
  cwd: string
  resume?: string
  logger: Logger
  version: string
}

export async function startTui(options: StartOptions): Promise<number> {
  const loaded = loadConfig()
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    targetFps: 60,
    useMouse: true,
    // Button and drag events only: any-motion tracking (DECSET 1003) floods input on every pointer
    // move, which stutters some terminals (VS Code's included) and blocks text selection.
    enableMouseMovement: false,
  })
  let resolveExit: (code: number) => void = () => {}
  const exited = new Promise<number>((resolve) => (resolveExit = resolve))

  const install =
    options.runtime instanceof HermesRuntime
      ? `Hermes: ${options.runtime.installation.root} (python ${options.runtime.installation.python}, via ${options.runtime.installation.source})`
      : `Runtime: ${options.runtime.name}`

  const monitor = startLoopMonitor(options.logger.write)

  const exit = async () => {
    monitor.stop()
    await options.runtime.stop().catch(() => {})
    renderer.destroy()
    resolveExit(0)
  }

  function Root() {
    const [config, setConfig] = useState<ZynkConfig>(loaded.config)
    const theme = resolveTheme(config.theme)
    const update = (patch: Partial<ZynkConfig>) => {
      const next = { ...config, ...patch }
      setConfig(next)
      try {
        saveConfig(next, loaded.path)
      } catch (error) {
        options.logger.write(`[config] save failed: ${String(error)}`)
      }
    }
    return (
      <ThemeProvider theme={theme}>
        <App
          runtime={options.runtime}
          cwd={options.cwd}
          resume={options.resume}
          logger={options.logger}
          version={options.version}
          config={config}
          configPath={loaded.path}
          configWarnings={loaded.warnings}
          installInfo={install}
          loopStats={monitor.stats}
          onExit={() => void exit()}
          onThemeChange={(name) => update({ theme: name })}
          onSidebarChange={(sidebar) => update({ sidebar })}
        />
      </ThemeProvider>
    )
  }

  createRoot(renderer).render(<Root />)
  return exited
}
