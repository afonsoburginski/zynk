import type { SessionInfo } from "./events"
import type { SessionHandle } from "./runtime"

/** Pickers and hooks a runtime's client commands (/model, /plugins, ...) drive in the UI. */
export interface PickerItem {
  id: string
  label: string
  detail?: string
  hint?: string
  group?: string
  disabled?: boolean
  value: string
}

export interface PickerSpec {
  title: string
  items: PickerItem[]
  placeholder?: string
  footer?: string
  initialId?: string
  onSelect: (item: PickerItem) => void | Promise<void>
}

export interface PickerModel {
  id: string
  featured: boolean
  reasoning: boolean
  fast: boolean
}

export interface PickerProvider {
  slug: string
  name: string
  authenticated: boolean
  keyEnv?: string
  models: PickerModel[]
}

export interface ModelPickerSpec {
  current: { model: string; provider: string }
  providers: PickerProvider[]
  onSwitch: (model: string, provider: string, global: boolean) => Promise<void>
}

/** The UI hooks a client command needs; the runtime supplies its own requester and session. */
export interface ClientCommandUi {
  output: (command: string, text: string) => void
  notice: (level: "info" | "warn" | "error" | "success", text: string) => void
  openPicker: (spec: PickerSpec) => void
  openModelPicker: (spec: ModelPickerSpec) => void
  submitPrompt: (text: string) => Promise<void>
  updateInfo: (info: Partial<SessionInfo>) => void
  lastUserText: () => string | undefined
  refreshCommands: () => void
  adoptSession: (handle: SessionHandle) => void
}
