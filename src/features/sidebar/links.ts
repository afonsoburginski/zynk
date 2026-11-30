import type { SidebarSection } from "../../infrastructure/configuration/config"
import type { AppCommandId } from "../commands/registry"

export type SidebarLinkId = "workflow" | "git" | "qa" | "processes"

export interface SidebarLink {
  id: SidebarLinkId
  label: string
  /** One-word label for the dock chip. */
  short: string
  /** Key that opens it while the sidebar has focus. */
  key: string
  /** The shortcut that works from anywhere, shown as a reminder. */
  shortcut: string
  /** The app command that opens the existing view; absent for a link that moves inside the sidebar. */
  command?: AppCommandId
  /** The sidebar section a link needs: a link to a hidden section is not offered. */
  needsSection?: SidebarSection
}

/** The existing views, reused as they are: the sidebar only opens them. */
export const SIDEBAR_LINKS: readonly SidebarLink[] = [
  { id: "workflow", label: "Workflow", short: "workflow", key: "w", shortcut: "ctrl+w", command: "workflow" },
  { id: "git", label: "Git and GitHub", short: "git", key: "g", shortcut: "ctrl+g", command: "git" },
  { id: "qa", label: "QA Center", short: "qa", key: "q", shortcut: "/qa", command: "qa" },
  {
    id: "processes",
    label: "Process tree",
    short: "procs",
    key: "p",
    shortcut: "",
    needsSection: "processes",
  },
]

export function linksFor(sections: readonly SidebarSection[]): SidebarLink[] {
  return SIDEBAR_LINKS.filter((link) => !link.needsSection || sections.includes(link.needsSection))
}
