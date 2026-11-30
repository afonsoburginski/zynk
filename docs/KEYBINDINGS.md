# Keybindings

| Keys                           | Action                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enter                          | Send (or run highlighted `/` suggestion)                                                                                                                |
| Shift+Enter, Alt+Enter, Ctrl+J | New line                                                                                                                                                |
| ↑ / ↓ at start / end of input  | Prompt history                                                                                                                                          |
| Tab                            | Accept suggestion                                                                                                                                       |
| Ctrl+E                         | Expand collapsed pastes into the input                                                                                                                  |
| Esc                            | Interrupt running turn · close suggestions or overlay · exit tool selection                                                                             |
| Ctrl+W                         | Workflow view: plan, turns, subagents. Inside: ↑↓ select, ←→ fold, g Gantt → graph → details, pgup/pgdn scroll, x×2 interrupt agent, [ ] past runs      |
| Ctrl+G                         | Git and GitHub: Changes, Pull requests, Actions (tab / 1 2 3 to switch; keys listed at the bottom of each tab)                                          |
| Ctrl+B, `/sidebar [on\|off]`   | Show or hide the sidebar (metrics, files, processes, links); saved in the config                                                                        |
| Ctrl+L                         | Focus the sidebar (shows it first if hidden). Inside: Tab / Shift+Tab or 1 to 4 pick a section, ↑↓ (or j k) move, Enter opens, Esc returns to the input |
| Ctrl+K                         | Command palette                                                                                                                                         |
| Ctrl+R                         | Session picker                                                                                                                                          |
| F1, `/help`                    | Help                                                                                                                                                    |
| Ctrl+O                         | Expand / collapse all tool rows                                                                                                                         |
| Ctrl+T                         | Tool selection mode (↑↓ move, Enter/Space toggle)                                                                                                       |
| PgUp / PgDn                    | Scroll transcript                                                                                                                                       |
| Ctrl+Home / Ctrl+End           | Jump to top / latest                                                                                                                                    |
| Ctrl+C                         | Interrupt when busy; twice within 1.5 s to quit                                                                                                         |

Sidebar, while it has focus: in **Files**, → expands, ← folds (or goes to the parent), Space toggles a directory, Enter on a file inserts `@<path>` into the input, `r` reloads; in **Links**, Enter opens the highlighted row; from any section `w` opens Workflow, `g` Git and GitHub, `q` QA Center and `p` jumps to the process tree. Clicking a section focuses it. Esc never interrupts a running turn while the sidebar has focus: it only returns to the input.

Approval panel: ←/→ choose, Enter confirm, Esc deny, `y` once, `s` session, `a` always, `n` deny.

Editing inside the composer follows OpenTUI textarea defaults (Ctrl+A/E line start/end, Ctrl+W delete word, Ctrl+U/K delete to line start/end, undo/redo).

Custom keybindings are planned (Phase 6) and not configurable yet.
