---
sidebar_position: 4
title: Hotkey Preset Assistant — UCH actual example
sidebar_label: 定義ファイルのサンプル
description: Universal Cursor Hotkeysにおけるコマンド定義ファイルの実例
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 定義ファイルのサンプル

[内部アーキテクチャ](/for-developers/hotkey-preset-assistant/internal-architecture) の「コマンド定義ファイルの準備」で示したサンプルに対する、Universal Cursor Hotkeys 自身の実例です。自プラグインが提供しないコマンド (Obsidian 標準コマンドなど) を取り込む例はこのページの Table structure ブロックを見てください。(`id` にコロンを含む文字列を指定します)

Universal Cursor Hotkeys は設定画面内に複数のタブがあるため、参考として `tab` の情報をコメントで記載しています。設定画面を類似の構成にする場合に参考としてください。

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
  # 自プラグインが所有しない Obsidian 標準コマンドの取り込み例。
  # id にコロンを含む文字列を指定しているので、これがそのまま fullId になり、
  # ローカルの id にはコロン以降 (例: table-row-before) を使います。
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
