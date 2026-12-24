---
sidebar_position: 5
title: Hotkey Preset Assistant — Real-world example
sidebar_label: 实例示例
description: 对应 Universal Cursor Hotkeys 实际设置页面的命令定义文件与 CSS 实例
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 实例示例

## 命令定义文件 (YAML)
这是针对 [内部架构](/for-developers/hotkey-preset-assistant/internal-architecture) 中"准备命令定义文件"部分所示示例，Universal Cursor Hotkeys 自身的实际示例。纳入自己插件未提供的命令(如 Obsidian 标准命令)的示例，请参见本页面的 Table structure 分组(给 `id` 指定包含冒号的字符串)。

由于 Universal Cursor Hotkeys 的设置页面内有多个标签页，因此以注释形式记录了 `tab` 信息，供参考。如果你要将设置页面做成类似的结构，可以参考这一点。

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
  # 纳入自己插件未拥有的 Obsidian 标准命令的示例。
  # 由于 id 被指定为包含冒号的字符串，这会直接成为 fullId，
  # 本地 id 则使用冒号之后的部分(例如 table-row-before)。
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

## 样式定义 (CSS) \{#css}
这是 Universal Cursor Hotkeys 自身在这一模式中所使用的样式定义实例。本规格并不强制要求外观实现，但作为参考公开了 [`styles.css`](https://github.com/shichishima/obsidian-universal-cursor-hotkeys/blob/main/styles.css)。

`styles.css` 中同一个文件还包含了 Hotkey Preset Assistant 以外功能(如设置页面的标签切换 UI)的样式，请以文件内 `/* ── 分段名称 ── */` 的注释分隔作为标记，参考以下各分段。

### 应包含的部分 (与 Hotkey Preset Assistant 相关)

| 分段名称 | 作用 |
| --- | --- |
| Tables | 表格整体的布局 |
| Row separators | 表格行、分组之间的分隔线 |
| KBD chip | 显示快捷键的"芯片"风格外观 |
| Title row | 分组标题行(含展开/收起切换)的布局 |
| Buttons | Apply recommended / Set / Override / Open → / Restore 各按钮的尺寸、留白 |
| Column headers | 表格列标题(Command / Recommended Hotkey 等)的外观 |
| Data cells | 各列数值单元格的留白、换行控制 |
| Clickable KBD chip | 使快捷键芯片可点击的悬停效果 |
| Links | 命令名称链接以及"+N more"链接的外观 |
| Visibility helpers | 根据展开/收起状态切换显示/隐藏 |
| Misc | "—"显示、Displaced commands 说明文字等细节装饰 |

### 应排除的部分 (与 Hotkey Preset Assistant 无关)
以下是 Universal Cursor Hotkeys 专属功能相关的样式。

| 分段名称 | 作用 |
| --- | --- |
| QSA frame tab bar | Universal Cursor Hotkeys 设置页面内"For everyone / Vim / macOS (Emacs) Style"标签切换 UI |
| Key Upgrades section | Universal Cursor Hotkeys 另一项功能(Key Upgrades)专用的表格装饰 |
| Vim support section | Universal Cursor Hotkeys 的 Vim 支持功能专用的横幅、列表装饰 |
