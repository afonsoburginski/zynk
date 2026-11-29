import { createCliRenderer } from "@opentui/core"
import { createRoot } from "@opentui/react"
import { useState } from "react"
import { resolveTheme } from "../design-system/themes"
import { loadConfig, saveConfig, type ZynkConfig } from "../infrastructure/configuration/config"
import type { Logger } from "../infrastructure/logging/logger"
import { HermesRuntime } from "../runtime/adapters/hermes/adapter"
import type { AgentRuntime } from "../runtime/contracts/runtime"
import { App } from "./App"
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
  const renderer = await createCliRenderer({ exitOnCtrlC: false, targetFps: 60, useMouse: true })
  let resolveExit: (code: number) => void = () => {}
  const exited = new Promise<number>((resolve) => (resolveExit = resolve))

  const install =
    options.runtime instanceof HermesRuntime
      ? `Hermes: ${options.runtime.installation.root} (python ${options.runtime.installation.python}, via ${options.runtime.installation.source})`
      : `Runtime: ${options.runtime.name}`

  const exit = async () => {
    await options.runtime.stop().catch(() => {})
    renderer.destroy()
    resolveExit(0)
  }

  function Root() {
    const [config, setConfig] = useState<ZynkConfig>(loaded.config)
    const theme = resolveTheme(config.theme)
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
          onExit={() => void exit()}
          onThemeChange={(name) => {
            const next = { ...config, theme: name }
            setConfig(next)
            try {
              saveConfig(next, loaded.path)
            } catch (error) {
              options.logger.write(`[config] save failed: ${String(error)}`)
            }
          }}
        />
      </ThemeProvider>
    )
  }

  createRoot(renderer).render(<Root />)
  return exited
}
