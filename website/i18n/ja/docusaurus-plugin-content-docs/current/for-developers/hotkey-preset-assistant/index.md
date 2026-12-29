---
title: Hotkey Preset Assistant
description: ホットキー一括登録機能を自分のプラグインに実装するための画面仕様・内部アーキテクチャ・実装手順
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant

## 使い方

本ドキュメントは AI コーディングエージェントに直接読み込ませて実装させることを想定して書いています。しかし人間が読んで実装する場合にも問題なく使えるはずです。

ただし、**あなたが AI エージェントならば** 各ページをそのまま WebFetch 等のページ要約ツールで読み込むのではなく、各ページ下部の「このページを編集」リンク先の GitHub パスを `raw.githubusercontent.com` 形式に変換し、`curl` / `wget` 等で生の Markdown ソースを取得してから読み進めてください。要約ツール経由だとコード例やテーブルなど正確性が重要な箇所が省略・言い換えられる可能性があります。(なお、このページ自身のファイル名は index.md です)

そして、検証ステップは実装者 (実装エージェント) の自己申告だけで完了と判断しないでください。自分で書いたコードの自己レビューは、独立した監査で見つかるような実バグを繰り返し見逃してきた事例があります。**実装者があなた (人間) なら**、実装時のことを一旦わすれ、曇りなきまなこで検証してください。**実装者が AI エージェントなら**、検証ステップは実装文脈を持たないサブエージェントで実行してください。サブエージェントでの実行が不可能な場合でも、検証ステップ自体を省略してはいけません。まず実装者自身が実装時のことを一旦忘れて自己検証を行ったうえで、人間に検証を依頼してください。

## 背景と課題

ホットキーコマンドを提供する Obsidian プラグインを開発する場合に直面する以下の課題に対応します。
- 標準のホットキー設定画面はすべてのコマンドが一覧されるだけで、どんなコマンドがあるのか分かりにくい
- 多数のコマンドをユーザが一つずつ設定しなければならない
- デフォルト設定ではなくプログラム実装でホットキーを設定すると、ユーザの元のホットキー設定 (Obsidian 自体のデフォルト設定、あるいはユーザが自身で設定した他プラグインのホットキー) を壊してしまう
- 元の設定に戻したい場合には自分でメモして控えておく必要がある

## 目的とゴール

Universal Cursor Hotkeys の設定画面で提供している「Hotkey Preset Assistant」は、推奨ホットキーの一括設定を安全に行うための仕組みです。

このようなことを行います：
- 設定画面のコマンドをグルーピングしながら一覧表示する
- 個々のコマンドの現在のホットキー設定状況を表示する
- プラグイン開発側のおすすめホットキーを一括設定する (コマンドブロックごとの Apply recommended ボタン)
- ホットキー適用の際に既存の設定は上書きするが、奪った側の情報を記録しておく
- 奪われたホットキー設定を後から元に戻せる (Displaced commands 欄の Restore ボタン)

## スコープ外・やらないこと

- ライブラリや npm パッケージとしては提供しません。この仕様を読んで各自のプラグインに実装していただく想定です
- Obsidian 標準のホットキー設定画面を置き換えるものではありません。自プラグインの設定画面上にホットキーの設定状況確認および設定を行う機能を設置するためのものです
- 書き換えの対象は開発者が明示的に列挙したコマンドのみで、基本的には自プラグインのコマンドです。特に指定すれば Obsidian 標準コマンドや他プラグインのコマンドを対象に含めることもできますが、必ずしも推奨するものではありません

## 前提条件・制約事項

- プラグインインストール時にデフォルト設定を強制することは Obsidian のガイドラインに反するため、ユーザの明示的な操作 (Apply recommended ボタンのクリックなど) を起点にする設計が前提です
- `app.hotkeyManager` 関連の一部の非公開 (undocumented) API に依存しており、将来の Obsidian のバージョンアップで動作しなくなるリスクがあります
- Displaced commands の情報は Obsidian 本体の hotkeys.json ではなく、ホストプラグイン自身の data.json に保存する前提です

## ドキュメント構成

SDD (Spec-Driven Development) の仕様 3 点セット (WHAT/HOW/TASKS) に、背景 (WHY) と検証 (VERIFY) を加えた構成になっています。

- **WHY: このページ(の一部)** — 背景・目的・スコープ
- **WHAT: [設定画面仕様](/for-developers/hotkey-preset-assistant/user-facing-spec)** — 画面にどんな要素を表示し、どう振る舞うべきか
- **HOW: [内部アーキテクチャ](/for-developers/hotkey-preset-assistant/internal-architecture)** — API・データ構造と衝突検知・Apply / Restore の内部実装
- **TASKS: [実装手順](/for-developers/hotkey-preset-assistant/implementation-steps)** — 実装のステップ一覧
- **VERIFY: [検証](/for-developers/hotkey-preset-assistant/verification)** — 実装が仕様通りに動作していることを確認するためのセルフチェック項目と受け入れシナリオ
- (参考) **[実例サンプル](/for-developers/hotkey-preset-assistant/uch-example)** — Universal Cursor Hotkeys の実際の設定画面に対応する定義ファイルと CSS
- (参考) **[変更履歴](/for-developers/hotkey-preset-assistant/changelog)**

## ライセンス

本セクションでいう「本ドキュメント」とは、上記「ドキュメント構成」に列挙された全ページ (本文・図・スクリーンショット・コード例を含む) を指します。本サイトの他のページや、Universal Cursor Hotkeys 本体のソースコード (別途 MIT ライセンス) は対象に含みません。

[変更履歴](/for-developers/hotkey-preset-assistant/changelog) に別途明記されない限り、本ドキュメントの各リビジョンは、その変更履歴の日付の時点で [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) の下でライセンスされています。商用利用を含め、自由に複製・改変・再配布していただいて構いません。ただし [Hotkey Preset Assistant](https://shichishima.github.io/obsidian-universal-cursor-hotkeys/for-developers/hotkey-preset-assistant) ([Universal Cursor Hotkeys](https://github.com/shichishima/obsidian-universal-cursor-hotkeys) の一部) へのクレジット表示と、変更を加えた場合はその旨の明記をお願いします。将来のリビジョンは異なる条件になる場合があります。

