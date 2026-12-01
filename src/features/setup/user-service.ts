import { mkdirSync, writeFileSync } from "node:fs"
import { homedir, userInfo } from "node:os"
import { join } from "node:path"
import type { SetupContext } from "./context"
import { SetupError, mustSucceed } from "./step"

/** A long-running helper started at login and restarted when it crashes. */
export interface UserService {
  /** systemd unit / launchd label suffix, e.g. `zynk-mem0-bridge`. */
  name: string
  description: string
  /** The executable to run, without a shell. */
  exec: string
}

const launchdLabel = (service: UserService) => `dev.zynk.${service.name}`
const launchdPlist = (service: UserService) =>
  join(homedir(), "Library", "LaunchAgents", `${launchdLabel(service)}.plist`)
const systemdUnit = (service: UserService) =>
  join(homedir(), ".config", "systemd", "user", `${service.name}.service`)

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Installs (or rewrites) the service and (re)starts it: systemd on Linux, launchd on macOS. */
export async function installUserService(ctx: SetupContext, service: UserService): Promise<void> {
  if (ctx.platform === "darwin") {
    const plist = launchdPlist(service)
    mkdirSync(join(homedir(), "Library", "LaunchAgents"), { recursive: true })
    writeFileSync(
      plist,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${launchdLabel(service)}</string>
  <key>ProgramArguments</key><array><string>${xml(service.exec)}</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>${xml(join(ctx.hermesHome, "logs", `${service.name}.log`))}</string>
</dict>
</plist>
`,
    )
    const domain = `gui/${userInfo().uid}`
    // bootout fails when the service was not loaded yet; that is the first install.
    await ctx.capture(["launchctl", "bootout", `${domain}/${launchdLabel(service)}`])
    await mustSucceed(ctx, ["launchctl", "bootstrap", domain, plist], `starting ${service.name}`)
    return
  }
  if (ctx.platform !== "linux")
    throw new SetupError(`no user service manager on ${ctx.platform}; run ${service.exec} yourself`)
  const unit = systemdUnit(service)
  mkdirSync(join(homedir(), ".config", "systemd", "user"), { recursive: true })
  writeFileSync(
    unit,
    `[Unit]
Description=${service.description}
After=network.target

[Service]
ExecStart="${service.exec}"
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`,
  )
  await mustSucceed(ctx, ["systemctl", "--user", "daemon-reload"], "reloading systemd")
  await mustSucceed(ctx, ["systemctl", "--user", "enable", service.name], `enabling ${service.name}`)
  await mustSucceed(ctx, ["systemctl", "--user", "restart", service.name], `starting ${service.name}`)
}

export async function userServiceActive(ctx: SetupContext, service: UserService): Promise<boolean> {
  if (ctx.platform === "darwin")
    return (
      (await ctx.capture(["launchctl", "print", `gui/${userInfo().uid}/${launchdLabel(service)}`])).code === 0
    )
  return (await ctx.capture(["systemctl", "--user", "is-active", service.name])).stdout.trim() === "active"
}

export async function restartUserService(ctx: SetupContext, service: UserService): Promise<void> {
  if (ctx.platform === "darwin")
    await ctx.capture(["launchctl", "kickstart", "-k", `gui/${userInfo().uid}/${launchdLabel(service)}`])
  else await ctx.capture(["systemctl", "--user", "restart", service.name])
}
