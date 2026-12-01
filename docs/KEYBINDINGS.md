# Keybindings

| Keys                           | Action                                                                                                                                                |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enter                          | Send (or run highlighted `/` suggestion)                                                                                                              |
| Shift+Enter, Alt+Enter, Ctrl+J | New line                                                                                                                                              |
| ↑ / ↓ at start / end of input  | Prompt history                                                                                                                                        |
| Tab                            | Accept suggestion                                                                                                                                     |
| Ctrl+E                         | Expand collapsed pastes into the input                                                                                                                |
| Esc                            | Interrupt running turn · close suggestions or overlay · exit tool selection                                                                           |
| Ctrl+W                         | Workflow view: plan, turns, subagents. Inside: ↑↓ select, ←→ fold, g Gantt → graph → details, pgup/pgdn scroll, x×2 interrupt agent, [ ] past runs    |
| Ctrl+G                         | Git and GitHub: Changes, Pull requests, Actions (tab / 1 2 3 to switch; keys listed at the bottom of each tab)                                        |
| Ctrl+B, `/sidebar [on\|off]`   | Show or hide the sidebar (activity, changes, session, links); saved in the config                                                                     |
| Ctrl+L                         | Focus the sidebar (shows it first if hidden). Inside: Tab / Shift+Tab or 1 to 3 pick a section, ↑↓ (or j k) move, `c` folds, Esc returns to the input |
| Ctrl+K                         | Command palette                                                                                                                                       |
| Ctrl+R                         | Session picker                                                                                                                                        |
| F1, `/help`                    | Help                                                                                                                                                  |
| Ctrl+O                         | Expand / collapse all tool rows                                                                                                                       |
| Ctrl+T                         | Tool selection mode (↑↓ move, Enter/Space toggle)                                                                                                     |
| PgUp / PgDn                    | Scroll transcript                                                                                                                                     |
| Ctrl+Home / Ctrl+End           | Jump to top / latest                                                                                                                                  |
| Ctrl+C                         | Interrupt when busy; twice within 1.5 s to quit                                                                                                       |

Sidebar, while it has focus: in **Activity**, Enter shows the selected item's last output, `x` twice stops it, `p` swaps to the OS process tree and back; in **Changes**, Enter opens the file in the Git view, `a` inserts `@<path>` into the input, `t` swaps to the full file tree (where → expands, ← folds, Enter on a file inserts `@<path>`, `r` reloads) and back; from any section `c` folds it, `[` and `]` narrow and widen the sidebar (dragging its left border does the same), `w` opens Workflow, `g` Git and GitHub and `q` QA Center. Clicking a section focuses it, clicking its chevron folds it, clicking a row selects it and a second click acts on it. Esc never interrupts a running turn while the sidebar has focus: it only returns to the input.

Approval panel: ←/→ choose, Enter confirm, Esc deny, `y` once, `s` session, `a` always, `n` deny.

Editing inside the composer follows OpenTUI textarea defaults (Ctrl+A/E line start/end, Ctrl+W delete word, Ctrl+U/K delete to line start/end, undo/redo).

Custom keybindings are planned (Phase 6) and not configurable yet.
