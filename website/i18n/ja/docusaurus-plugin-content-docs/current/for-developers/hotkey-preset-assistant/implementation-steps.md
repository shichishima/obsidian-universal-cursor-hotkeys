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
実装が完了したら、[検証](/for-developers/hotkey-preset-assistant/verification)ページの手順に従って確認してください。
