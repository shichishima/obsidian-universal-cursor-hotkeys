---
sidebar_position: 4
title: Hotkey Preset Assistant — Real-world example
sidebar_label: Real-world example
description: A real example of the command definition file and CSS corresponding to Universal Cursor Hotkeys' own settings screen
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — Real-world example

## Command definition file (YAML)
This is Universal Cursor Hotkeys' own real-world example for the sample shown in [Internal architecture](/for-developers/hotkey-preset-assistant/internal-architecture)'s "Preparing the command definition file". See this page's Table structure block for an example of pulling in a command your own plugin doesn't provide (such as an Obsidian standard command) — give `id` a string containing a colon.

Since Universal Cursor Hotkeys has multiple tabs within its settings screen, `tab` information is noted in comments for reference. Use this as a reference if you set up your own settings screen with a similar structure.

```yaml
hotkey-preset-assistant:
  # tab: macOS (Emacs) Style
  - block: cursor
    heading: "Cursor movement"
    defaultOpen: true
    commands:
      - { id: cursor-up,     name: "UP",    recommended: "Ctrl+P" }
      - { id: cursor-down,   name: "DOWN",  recommended: "Ctrl+N" }
      - { id: cursor-left,   name: "LEFT",  recommended: "Ctrl+B" }
      - { id: cursor-right,  name: "RIGHT", recommended: "Ctrl+F" }
      - { id: cursor-home,   name: "HOME",  recommended: "Ctrl+A" }
      - { id: cursor-end,    name: "END",   recommended: "Ctrl+E" }
      - { id: cursor-top,    name: "TOP" }
      - { id: cursor-bottom, name: "BOTTOM" }
      - { id: page-up,       name: "Page up" }
      - { id: page-down,     name: "Page down" }
      - { id: word-left,     name: "Word left" }
      - { id: word-right,    name: "Word right" }

  # tab: macOS (Emacs) Style
  - block: editing
    heading: "Editing"
    defaultOpen: true
    commands:
      - { id: kill-line,       name: "Kill line",   recommended: "Ctrl+K" }
      - { id: set-mark,        name: "Set-mark",    recommended: "Ctrl+Space" }
      - { id: kill-region,     name: "Kill region", recommended: "Ctrl+W" }
      - { id: copy-region,     name: "Copy region" }
      - { id: yank,            name: "Yank",        recommended: "Ctrl+Y" }
      - { id: yank-pop,        name: "Yank-pop" }
      - { id: delete-char,     name: "Delete char", recommended: "Ctrl+D" }
      - { id: undo,            name: "Undo",        recommended: "Ctrl+/" }
      - { id: redo,            name: "Redo" }
      - { id: kill-word-left,  name: "Kill word left" }
      - { id: kill-word-right, name: "Kill word right" }
      - { id: uppercase-word,  name: "Uppercase word" }
      - { id: lowercase-word,  name: "Lowercase word" }
      - { id: capitalize-word, name: "Capitalize word" }
      - { id: transpose-chars, name: "Transpose chars" }
      - { id: select-all,      name: "Select all" }
      - { id: keyboard-quit,   name: "Deselect", recommended: "Ctrl+G" }

  # tab: macOS (Emacs) Style
  - block: other
    heading: "Other hotkeys"
    defaultOpen: true
    commands:
      - { id: recenter-top-bottom, name: "Recenter-top-bottom", recommended: "Ctrl+L" }
      - { id: recenter,            name: "Recenter" }

  # tab: macOS (Emacs) Style
  # An example of pulling in an Obsidian standard command your own plugin
  # doesn't own. Since id is given a string containing a colon, this
  # becomes fullId as-is, and the part after the colon (e.g. table-row-before)
  # is used as the local id.
  - block: tableStructure
    heading: "Table structure"
    defaultOpen: false
    commands:
      - { id: "editor:table-row-before",       name: "Insert row above" }
      - { id: "editor:table-row-after",        name: "Insert row below" }
      - { id: "editor:table-row-up",           name: "Move row up" }
      - { id: "editor:table-row-down",         name: "Move row down" }
      - { id: "editor:table-row-copy",         name: "Duplicate row" }
      - { id: "editor:table-row-delete",       name: "Delete row" }
      - { id: "editor:table-col-before",       name: "Insert column left" }
      - { id: "editor:table-col-after",        name: "Insert column right" }
      - { id: "editor:table-col-left",         name: "Move column left" }
      - { id: "editor:table-col-right",        name: "Move column right" }
      - { id: "editor:table-col-align-left",   name: "Align column left" }
      - { id: "editor:table-col-align-center", name: "Align column center" }
      - { id: "editor:table-col-align-right",  name: "Align column right" }
      - { id: "editor:table-col-copy",         name: "Duplicate column" }
      - { id: "editor:table-col-delete",       name: "Delete column" }
      - { id: "editor:insert-table",           name: "Insert table" }

  # tab: macOS (Emacs) Style
  - block: tableNav
    heading: "Table navigation"
    defaultOpen: false
    commands:
      - { id: table-cell-left,  name: "Move to cell left" }
      - { id: table-cell-right, name: "Move to cell right" }
      - { id: table-cell-down,  name: "Move to cell below" }
      - { id: table-cell-up,    name: "Move to cell above" }
      - { id: table-exit-down,  name: "Exit table below" }
      - { id: table-exit-up,    name: "Exit table above" }

  # tab: For everyone
  - block: addCursor
    heading: "Add cursor"
    defaultOpen: true
    commands:
      - { id: add-cursor-below, name: "Add cursor below", recommended: "Alt+ArrowDown" }
      - { id: add-cursor-above, name: "Add cursor above", recommended: "Alt+ArrowUp" }
```

## Style definitions (CSS) \{#css}
A real example of the style definitions Universal Cursor Hotkeys itself uses for this pattern. This spec doesn't mandate how it looks, but [`styles.css`](https://github.com/shichishima/obsidian-universal-cursor-hotkeys/blob/main/styles.css) is published as a reference.

`styles.css` also contains styles for features other than Hotkey Preset Assistant (such as the settings screen's tab-switching UI) in the same file, so use the `/* ── section name ── */` comment dividers within the file as landmarks to find the sections below.

### Include (Hotkey Preset Assistant-related)

| Section | Role |
| --- | --- |
| Tables | The table's overall layout |
| Row separators | The borders between table rows/blocks |
| KBD chip | The "chip"-like look used to display a hotkey |
| Title row | The layout of a block heading row (including the collapse toggle) |
| Buttons | The size/padding of the Apply recommended / Set / Override / Open → / Restore buttons |
| Column headers | The look of the table's column headers (Command / Recommended Hotkey, etc.) |
| Data cells | Padding/wrapping control for each column's value cells |
| Clickable KBD chip | The hover effect that makes a hotkey chip clickable |
| Links | The look of command name links and the "+N more" link |
| Visibility helpers | Toggling shown/hidden based on collapsed/expanded state |
| Misc | Small details like the "—" display and the Displaced commands description text |

### Exclude (unrelated to Hotkey Preset Assistant)
These are styles for Universal Cursor Hotkeys' own specific features.

| Section | Role |
| --- | --- |
| QSA frame tab bar | The "For everyone / Vim / macOS (Emacs) Style" tab-switching UI within Universal Cursor Hotkeys' settings screen |
| Key Upgrades section | Table decoration specific to Universal Cursor Hotkeys' other feature, Key Upgrades |
| Vim support section | Banner/list decoration specific to Universal Cursor Hotkeys' Vim support feature |
