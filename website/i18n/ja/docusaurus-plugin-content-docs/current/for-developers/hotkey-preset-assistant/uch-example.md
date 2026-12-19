---
sidebar_position: 4
title: Hotkey Preset Assistant — Universal Cursor Hotkeys actual example
sidebar_label: 実例サンプル
description: Universal Cursor Hotkeysにおけるコマンド定義ファイルとCSSの実例
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 実例サンプル

## コマンド定義ファイル (YAML)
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

## スタイル定義 (CSS) \{#css}
Universal Cursor Hotkeys 自身がこのパターンに使っているスタイル定義の実例です。本仕様は見た目の実装を強制するものではありませんが、参考として [`styles.css`](https://github.com/shichishima/obsidian-universal-cursor-hotkeys/blob/main/styles.css) を公開しています。

`styles.css` は Hotkey Preset Assistant 以外の機能 (設定画面のタブ切り替え UI など) のスタイルも同じファイルに含まれていますので、ファイル内の `/* ── セクション名 ── */` のコメント区切りを目印に、以下のセクションを参照してください。

### 含めるべき (Hotkey Preset Assistant 関連)

| セクション名            | 役割                                                      |
| ----------------- | ------------------------------------------------------- |
| Tables             | テーブル全体のレイアウト                                       |
| Row separators     | テーブルの行・ブロック間の罫線                                         |
| KBD chip           | ホットキーを表示する「チップ」風の見た目                                     |
| Title row          | ブロック見出し行 (開閉トグル含む) のレイアウト                                 |
| Buttons            | Apply recommended / Set / Override / Open → / Restore 各ボタンのサイズ・余白 |
| Column headers     | テーブルの列見出し (Command / Recommended Hotkey 等) の見た目          |
| Data cells         | 各列の値セルの余白・折り返し制御                                         |
| Clickable KBD chip | ホットキーチップをクリック可能にするホバー演出                                  |
| Links              | コマンド名リンクや「+N more」リンクの見た目                                |
| Visibility helpers | 開閉状態に応じた表示/非表示の切り替え                                      |
| Misc               | 「—」表示や Displaced commands の説明文など細かい装飾                     |

### 除外すべき (Hotkey Preset Assistant と無関係)
以下は Universal Cursor Hotkeys 固有機能に関するスタイルです。

| セクション名             | 役割                                                           |
| ------------------- | ------------------------------------------------------------ |
| QSA frame tab bar    | Universal Cursor Hotkeys の設定画面内の「For everyone / Vim / macOS (Emacs) Style」タブ切り替えUI |
| Key Upgrades section | Universal Cursor Hotkeys の別機能 (Key Upgrades) 専用のテーブル装飾                            |
| Vim support section  | Universal Cursor Hotkeys の Vim サポート機能専用のバナー・リストの装飾                                |
