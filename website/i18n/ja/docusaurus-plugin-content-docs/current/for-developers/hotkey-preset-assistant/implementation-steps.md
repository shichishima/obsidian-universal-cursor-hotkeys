---
sidebar_position: 3
title: Hotkey Preset Assistant — Implementation steps
sidebar_label: 実装手順
description: 自分のプラグインにHotkey Preset Assistantを実装する手順
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 実装手順

以下の順序で実装を進める想定です。各見出しは実装すべき機能単位でまとまっています。

## 1. コマンド定義ファイルの作成と配列化
自分のプラグインの `addCommand()` 定義を解析し、不足情報を補って、最終的に `CommandDef` の配列を作成する
- コマンド一覧を YAML で出力する
	- 抽出ロジックの実装は各自で用意。期待するフォーマットは内部アーキテクチャページの「コマンド定義ファイルの準備」を参照
	- プラグインがインストール時にデフォルトホットキーを設定している場合、それを `recommended` として記載できるかもしれない。ただし 1 コマンドに複数のデフォルトホットキーが設定されている場合、抽出ロジック側でどれを `recommended` にするか自動で決めようとせず、`recommended` は空のまま出力し、次の「手動で調整する」ステップで人が1つ選ぶようにする
- 出力結果を手動で調整する
	- これは人手で意図をもって調整する想定
	- グルーピング (`block`)・表示順序・見出し名称・開閉状態の初期値 (`defaultOpen`)・`recommended` (推奨ホットキー) が対象
	- 自プラグインが所有しない他コマンドを含める場合は `fullId` 上書きも考慮する
- **実装者が AI エージェントの場合、ここで一旦作業を停止すること。**
	- 生成した YAML を提示して、人間から明示的な承認を得てから次のステップに進んでください。自分の判断だけで決定して先に進まないでください。

## 2. 最低限必要なメソッドの型宣言
`app.hotkeyManager`へのアクセス用に、最低限必要な以下のメソッドの型を interfaceとして宣言する
- `bake`
- `bakedIds`
- `bakedHotkeys`
- `setHotkeys`
- `save`

## 3. キーチップ表示関数の用意
ホットキーの OS 別表示フォーマット関数を用意する。
- `Platform.isMacOS`で判定し、修飾キーの記号 / 単語・結合方法・キー本体の表記を出し分ける。
- 保存形式 (`Mod` など) はこの変換の影響を受けないので、比較処理では文字列のまま扱ってよい

## 4. 現在のホットキー状態算出の準備
設定画面を開いたり再描画するたびに以下の処理を行う
- `hm.bake()`
- 逆引きMap 構築 (`hotkeyId → commandId[]`)
- 指定したコマンドが現在持っている全ホットキーを返すヘルパー関数「`effectiveHotkeys(commandId)`」を用意する
	- `bakedIds`/`bakedHotkeys` を対象コマンドIDで絞り込むだけ
	- 手順2の逆引きMapとは逆方向の参照

## 5. 衝突検知ロジック
各コマンドについて、現在割り当てられているキーを逆引きMapで検索し衝突相手を特定する
- 推奨キーに限らず、複数あればすべて
- 自分自身と、既に登録解除されているコマンドは除外する
- 競合相手がちょうど 1 件の場合は、その相手の保有ホットキー総数も数える
	- 🔵Used / 🟡Used の判定に必要

## 6. Status 欄とボタンの判定ロジック
上記の結果から Status 欄と Individual ボタン (action: set / override / done / none) を決定するロジックを実装する (内部アーキテクチャページの判定ロジックを参照)

## 7. ホットキー設定画面へのリンクの実装
Obsidian 標準のホットキー設定画面への遷移 (同時にコマンド名 / キーで絞り込み検索する) を実装する。
- `app.setting.open()`
- `openTabById('hotkeys')`
- コマンド名なら検索欄への `setValue` + `input` イベント発火、キーならバージョン分岐した `setActiveHotkeyFilter`/`setHotkeyFilter`

## 8. Set / Override 処理の実装
ホットキー設定そのもの、Set ボタン・Override ボタンの処理を実装する
- (Override のみ) 衝突相手からキーを剥奪
- (Override のみ) Displaced 記録として保存
	- `DisplacedCommand`: `fullId`/`commandName`/`hotkey`/`byCommandId`/`byCommandName`
	- 重複をチェック
- 自分のコマンドに推奨キーを追記
- `save()`
- `bake()`
- 自分の設定保存
- 再描画

## 9. Displaced commands 一覧 UI
Displaced commands 一覧のUIを用意
- テーブル表示
- Assign ボタンを実装 (標準ホットキー画面へ遷移)
- Restore ボタンを実装 (奪った側からキーを外し元のコマンドに戻す)
- 画面描画のたびにクリーンアップ処理を入れる
	- 元のコマンドが既に別キーを持っていれば Displaced 記録を取り除く

## 10. スタイル (CSS) の適用
見た目はこの仕様が強制するものではありませんが、他プラグインと同じ表現を使うことでユーザーはどのプラグインでも同じパターンとして認識できます。
- 参考にする場合は実例サンプルページの [スタイル定義 (CSS)](/for-developers/hotkey-preset-assistant/uch-example#css) で案内している `styles.css` を使ってください。
- AI エージェントが WebFetch 等のページ要約ツール経由でこのファイルを参照すると、ツール側の引用文字数制限により CSS の正確な値を取得できないことがあります。`curl`/`wget` 等でファイルを直接ローカルにダウンロードしてから、ローカルファイルとして読み込んでください。

## 11. 動作確認
実装が完了したら、以下の「条件」を再現し、Status 欄・Individual ボタンの表示が「期待結果」と一致することを確認します。

全パターンを 1 件ずつ含む例を示します。

次のような内容の Command A～R の 18 個のコマンドを用意します。判定ロジックの動作確認なので実際のプラグインコマンドである必要はなく、またコマンド ID とホットキーの割り当て状態を見るだけなのでコールバックの中身は空で構いません。

```ts
this.addCommand({ id: "command-a", name: "Command A", callback: () => {} });
```

- Command A〜K の 11 個
	- 自プラグインのコマンドの想定
	- `CommandDef` 配列に含める (推奨ホットキーを定義し、設定画面で Hotkey Preset Assistant のテーブルに表示する)
	- 同一コマンドブロックに表示する
- Command L〜R の 7 個
	- 外部コマンドの想定
	- `CommandDef` 配列に含めない

### 条件
以下 18 個のコマンドの状態を開始状態とします。

| Command   | Recommended Hotkey | ホットキー割り当て                   |
| --------- | ------------------ | --------------------------- |
| Command A | 設定なし               | 割り当てなし                      |
| Command B | 設定なし               | `Ctrl+D`                    |
| Command C | `Alt+ArrowDown`         | `Alt+ArrowDown`                  |
| Command D | `Alt+ArrowUp`           | `Alt+ArrowUp`                    |
| Command E | `Tab`              | `Ctrl+]`                    |
| Command F | `Shift+Tab`        | 割り当てなし                      |
| Command G | `Mod+/`            | 割り当てなし                      |
| Command H | `Ctrl+Shift+[`     | 割り当てなし                      |
| Command I | `Mod+Shift+Z`      | 割り当てなし                      |
| Command J | 設定なし               | `Ctrl+Alt+Q`                |
| Command K | `Mod+Shift+K`      | `Ctrl+Alt+R`                |
| Command L | (対象外)              | `Alt+ArrowUp`                    |
| Command M | (対象外)              | `Mod+/`                     |
| Command N | (対象外)              | `Ctrl+Shift+[`、`Ctrl+Alt+N` |
| Command O | (対象外)              | `Mod+Shift+Z`               |
| Command P | (対象外)              | `Mod+Shift+Z`               |
| Command Q | (対象外)              | `Ctrl+Alt+Q`                |
| Command R | (対象外)              | `Ctrl+Alt+R`                |

上記のうち、以下のホットキーは複数のコマンドにまたがって割り当てられています。テストのためにはこの通りに競合状態をセットしておき、それ以外のキーには競合が起きないようにしてください。

| ホットキー         | コマンド割り当て (競合状態)            |
| ------------- | -------------------------- |
| `Alt+ArrowUp`      | Command D・Command L の両方が保持 |
| `Mod+Shift+Z` | Command O・Command P の両方が保持 |
| `Ctrl+Alt+Q`  | Command J・Command Q の両方が保持 |
| `Ctrl+Alt+R`  | Command K・Command R の両方が保持 |

### 期待結果
上記の条件のもとで、Command A〜K (自プラグインが提供する 11 個) について表示されるべき Status と Individual ボタンは以下の通りです。Command L〜R は自プラグインの一覧テーブルには表示されないコマンドなので確認の対象外です。

| Command   | Status                           | Individual ボタン |
| --------- | --------------------------------- | -------------- |
| Command A | —                                  | Open →         |
| Command B | 🟢Custom                          | Open →         |
| Command C | ✅Set                              | Open →         |
| Command D | 🔴Conflict(Command L)             | Open →         |
| Command E | 🟢Custom                          | Open →         |
| Command F | 🔵Available                       | Set            |
| Command G | 🟡Used(Command M)                 | Override       |
| Command H | 🔵Used(Command N)                 | Override       |
| Command I | 🔴Conflict(Command O, Command P)  | Override       |
| Command J | 🔴Conflict(Command Q)             | Open →         |
| Command K | 🔴Conflict(Command R)             | Open →         |

Command J は推奨ホットキー未定義のまま競合する例、Command K は推奨ホットキーとは別のキーが割り当てられた状態で競合する例で、いずれも 🔴Conflict (パターン1) です。

なお、手順 5 の衝突検知ロジックは、上記と同じ Command A〜R の 18 コマンド分の状態を模したダミーの baked data を使ったユニットテストで検証すると実際に Obsidian へ読み込まなくても機械的に確認できます。

### UI 文言の確認
実際の Obsidian で実行しなくても、実装コード中のリテラル文字列と本仕様 ([設定画面仕様](/for-developers/hotkey-preset-assistant/user-facing-spec)) の記載を突き合わせるだけで検出できる取りこぼしがあります。以下を実装コードから検索し、それぞれ該当箇所が存在することを確認してください。

**コマンド一覧テーブル**
- 列見出し: `Command` / `Recommended Hotkey` / `Current Hotkey` / `Status` / `Individual` (▶/▼プレフィックス込み)
- ボタン文言: `Apply recommended` / `Set` / `Override` / `Open →`
- Status 欄: `✅Set` / `🟢Custom` / `🔵Available` / `🔵Used(コマンド名)` / `🟡Used(コマンド名)` / `🔴Conflict(コマンド名)` / `—`
	- 絵文字+ラベルの接頭辞だけでなく、丸括弧での囲みそのものも仕様で定められています — 一度ではなく複数回実際に起きた抜け漏れです: `🟡Used(コマンド名)` ではなく `🟡Used: コマンド名` のようにコロン区切りで実装してしまうケース。

**Displaced commands 一覧テーブル**
- 列見出し: `Command` / `Assign` / `Hotkey` / `Displaced by` / `Restore`
	- ボタン列の見出しテキストも対象です。ボタン自体のラベルは正しいのに、同名の列見出し側だけ text を設定し忘れる、という抜けが実際に起きています
- 空状態の文言: `No displaced commands.`

列見出し用の `<th>` やボタン用の `<button>` など、要素を作る行ごとに本当に text が設定されているかを一つずつ確認するのが確実です。
