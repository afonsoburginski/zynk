import { testRender } from "@opentui/react/test-utils"
import { resolveTheme } from "../../src/design-system/themes"
import { ConfigSchema, type SidebarConfig } from "../../src/infrastructure/configuration/config"
import type { AgentRuntime } from "../../src/runtime/contracts/runtime"
import { App } from "../../src/tui/App"
import { ThemeProvider } from "../../src/tui/theme-context"

const originalError = console.error
console.error = (...args: unknown[]) => {
  if (typeof args[0] === "string" && args[0].includes("not wrapped in act")) return
  originalError(...args)
}

export async function renderApp(
  runtime: AgentRuntime,
  opts: {
    width?: number
    height?: number
    cwd?: string
    /** Sidebar settings as a user would write them in the config file. */
    sidebar?: Partial<SidebarConfig>
    /** The version the welcome card shows. */
    version?: string
    /** Called with every sidebar setting the app asks to persist. */
    onSidebarChange?: (sidebar: SidebarConfig) => void
  } = {},
) {
  // Tests never reach the npm registry or Hermes' release channel.
  const config = ConfigSchema.parse({
    updates: { check: false },
    ...(opts.sidebar ? { sidebar: opts.sidebar } : {}),
  })
  const setup = await testRender(
    <ThemeProvider theme={resolveTheme("graphite")}>
      <App
        runtime={runtime}
        cwd={opts.cwd ?? "/tmp/project"}
        logger={{ path: "/dev/null", write: () => {} }}
        version={opts.version ?? "test"}
        config={config}
        configPath="/dev/null"
        configWarnings={[]}
        installInfo="test runtime"
        tipSeed={0}
        onThemeChange={() => {}}
        onSidebarChange={opts.onSidebarChange ?? (() => {})}
        onExit={() => {}}
      />
    </ThemeProvider>,
    { width: opts.width ?? 100, height: opts.height ?? 30 },
  )
  // Async runtime updates arrive outside act(); real-time polling in tests waits for them instead.
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
  return setup
}
