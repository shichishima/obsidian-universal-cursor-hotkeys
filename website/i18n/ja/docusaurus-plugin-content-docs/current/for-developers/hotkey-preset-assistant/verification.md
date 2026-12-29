---
sidebar_position: 4
title: Hotkey Preset Assistant — Verification
sidebar_label: 検証
description: 実装が仕様通りに動作していることを確認するためのセルフチェック項目と受け入れシナリオ
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 検証

## なぜこのページが必要か

ビルドが通ること、あるいは自分 (実装者のこと。場合によっては AI コーディングエージェント) が書いた単体テストが通ることは、実装が仕様通りに動作していることの十分な証拠にはなりません。

実際に実装者自身が書いたコードやテストを一切参照しない独立した第三者視点での E2E 確認を行ったところ、ビルド・Lint・実装者自身が書いた単体テストのいずれも通過していたにもかかわらず、Set / Override ボタンをクリックしても画面がその場で更新されない (設定タブを閉じて開き直すまで反映されない) という不具合が見つかった実例があります。「テストが通った」「ビルドが通った」ことをもって完成と報告しないでください。

さらに、検証ステップ自体を実装者 (実装エージェント) の自己申告だけで完了と判断しないでください。自分で書いたコードの自己レビューでは、独立した監査で見つかるような実バグを繰り返し見逃してきた事例があります。
- 実装者があなた (人間) なら、実装時のことを一旦忘れ、**曇りなきまなこ** で以下を検証してください。
- 実装者が AI エージェントなら、以下の検証ステップは実装文脈を持たないサブエージェントで実行してください。
- 実装者が AI エージェントだがサブエージェントでの実行が不可能な場合でも、検証ステップ自体を省略してはいけません。まず実装者自身が実装時のことを一旦忘れ、曇りなきまなこで以下を自己検証したうえで人間に検証を依頼してください。
- [トップページ](/for-developers/hotkey-preset-assistant) にも同じ注意があります。

実装が完了したら、報告する前に以下の 1〜5 をすべて行ってください。

## 1. UI 文言のセルフチェック

実際の Obsidian で実行しなくても、実装コード中のリテラル文字列と本仕様 ([設定画面仕様](/for-developers/hotkey-preset-assistant/user-facing-spec)) の記載を突き合わせるだけで検出できる取りこぼしがあります。以下を実装コードから検索し、それぞれ該当箇所が存在することを確認してください。

**コマンド一覧テーブル**
- 列見出し: `Command` / `Recommended Hotkey` / `Current Hotkey` / `Status` / `Individual` (▶/▼ プレフィックス込み)
- ボタン文言: `Apply recommended` / `Set` / `Override` / `Open →`
- Status 欄: `✅Set` / `🟢Custom` / `🔵Available` / `🔵Used: コマンド名` / `🟡Used: コマンド名` / `🔴Conflict: コマンド名` / `—`
	- 区切り方はコロン (`: `) です。丸括弧 (`🟡Used(コマンド名)`) ではありません。コマンド名が複数ある場合 (`🔴Conflict` のパターン 2 など) はカンマ区切りで列記します (`🔴Conflict: コマンド名A, コマンド名B`)。

**Displaced commands 一覧テーブル**
- 列見出し: `Command` / `Hotkey` / `Displaced by` は必須です
- `Assign` / `Restore` の列見出しは、直下の各行に同じ文言のボタン (`Assign` ボタン・`Restore` ボタン) が表示されるため、見出し側のテキストは空欄で構いません (Universal Cursor Hotkeys 自身の実装もこの形です)。確認すべきなのは「ボタン自体のラベルが `Assign`/`Restore` になっているか」であり、見出しセルが空文字であること自体は不具合ではありません
- 空状態の文言: `No displaced commands.`

列見出し用の `<th>` やボタン用の `<button>` など、要素を作る行ごとに本当に text が設定されているかを一つずつ確認するのが確実です。

## 2. 仕様とコードの静的監査

生成したコードを 1 行ずつ、以下の項目に照らして自己点検してください。各項目について、該当するファイル名・行番号を最終報告で明示してください。

- [ ] **読み込み時の自動割り当てをしていないか**: `onload()` や起動時の初期化処理で、ユーザーの操作を介さずにホットキーを自動的に割り当てていないか。ホットキーの変更は、必ず設定画面上の明示的なユーザー操作 (Set / Override / Apply recommended のクリック) を起点にしているか
- [ ] **`Mod` のプラットフォーム解決**: 衝突検知で `bakedHotkeys` と比較する際、自分の `recommended` に含まれる `Mod` を、`Platform.isMacOS` 判定でプラットフォーム固有のキー (macOS なら `Meta`、Windows / Linux なら `Ctrl`) に変換してから比較しているか。`Mod` を文字列のまま比較すると衝突を見逃す
- [ ] **`bakedHotkeys` の実際の型の扱い**: TypeScript の型定義を鵜呑みにせず、`hotkeyManager.bakedHotkeys` の実際のランタイム形状 (配列かどうかなど) を確認した上でコードを書いているか
- [ ] **Displaced の記録条件**: Override で衝突相手からキーを剥奪する際、「剥奪後にその相手のホットキーが 0 件になる場合のみ」Displaced として記録しているか (内部アーキテクチャの [「ホットキー適用 (Set / Override)」節の手順 2](/for-developers/hotkey-preset-assistant/internal-architecture#applying-a-hotkey) を参照)。相手が他のホットキーを保持したまま残る場合に、誤って記録していないか
- [ ] **Restore の冪等性**: Restore は、剥奪されたホットキーのみを元に戻し、それ以外のユーザー設定には一切触れていないか
- [ ] **再描画が実際に画面へ反映される経路か**: Set / Override / Apply recommended / Restore クリック後の再描画を、ホスト側の設定タブの `display()` や `update()` 呼び出しに委ねていないか。対象プラグインの設定画面の構築方式 (内部アーキテクチャの [「設定画面への組み込み方法」](/for-developers/hotkey-preset-assistant/internal-architecture#settings-screen-integration) 参照) によっては、ホスト側がその呼び出しを行わない限り画面がその場で更新されない組み方になり得ます。自分のコンテナ要素への参照を保持し、自分自身で再描画する実装の方が安全です
- [ ] **宣言的設定 API (`getSettingDefinitions()`) を使う場合、`settingEl` のレイアウトをリセットしたか**: `render` コールバックに渡される `setting.settingEl` は Obsidian 標準の「1 行の設定項目」用のコンテナで、デフォルトは `display: flex` (横並び) です。Hotkey Preset Assistant は各コマンドブロックと Displaced commands ブロックを縦に並べるので、そのままだと表示が崩れます。([実装詳細](/for-developers/hotkey-preset-assistant/internal-architecture#getsettingdefinitions-implementation) 参照)
- [ ] **既存スタイルとの整合**: UI は Obsidian 標準の `Setting` コンポーネントを使い、外部 npm 依存を追加せず、対象プラグイン既存の設定永続化パターンに沿っているか

上記は実際に見落としが発生したパターンを含む具体例ですが、網羅的なリストではありません。[内部アーキテクチャ](/for-developers/hotkey-preset-assistant/internal-architecture) のページを最初から最後まで読み直し、上記の項目でカバーされていない要求事項や挙動があれば同じ厳密さでコードと突き合わせて監査し、最終報告で該当するファイル名・行番号を明示してください。

(例えば OS 依存のキーチップ表示規則、Navigation セクションのクリック遷移挙動、見出しの開閉トグルの仕組み、Displaced レコードのクリーンアップ規則、Set / Override / Restore における「置換ではなく追加する」というルールなどが想定されますが、もちろんこれで全てではありません)

## 3. Status / Action の表示確認

内部アーキテクチャの [判定ロジック](/for-developers/hotkey-preset-assistant/internal-architecture#status-action-decision-logic) が、与えられた状態に対して正しい Status・Individual ボタンを計算できているかを確認します。これは表示のみの確認で、実際にボタンをクリックする必要はありません。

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
| Command P | (対象外)              | `Mod+Shift+Z`、`Ctrl+Alt+P`  |
| Command Q | (対象外)              | `Ctrl+Alt+Q`                |
| Command R | (対象外)              | `Ctrl+Alt+R`                |

上記のうち、以下のホットキーは複数のコマンドにまたがって割り当てられています。テストのためにはこの通りに競合状態をセットしておき、それ以外のキーには競合が起きないようにしてください。

| ホットキー         | コマンド割り当て (競合状態)            |
| ------------- | -------------------------- |
| `Alt+ArrowUp`      | Command D・Command L の両方が保持 |
| `Mod+Shift+Z` | Command O・Command P の両方が保持 |
| `Ctrl+Alt+Q`  | Command J・Command Q の両方が保持 |
| `Ctrl+Alt+R`  | Command K・Command R の両方が保持 |

Command N に `Ctrl+Alt+N` という 2 つ目のホットキーを持たせているのは、Command H の判定が 🟡Usedではなく 🔵Used になるようにするためです。競合相手の保有ホットキー総数がちょうど 1 個 (Command G に対する Command M のように) なら 🟡Used、2 個以上なら 🔵Used、という基準で区別します。

Command P に `Ctrl+Alt+P` という 2 つ目のホットキーを持たせているのは、次節のシナリオ 4 で「Command O・Command P のどちらか一方だけが Override 後に Displaced commands へ記録される」という非対称な結果を再現するためです。Command O はこの 1 個しか持たないため剥奪後 0 件、Command P は剥奪後も `Ctrl+Alt+P` が残ります。

### 期待結果
上記の条件のもとで、Command A〜K (自プラグインが提供する 11 個) について表示されるべき Status と Individual ボタンは以下の通りです。Command L〜R は自プラグインの一覧テーブルには表示されないコマンドなので確認の対象外です。

| Command   | Status                           | Individual ボタン |
| --------- | --------------------------------- | -------------- |
| Command A | —                                  | Open →         |
| Command B | 🟢Custom                          | Open →         |
| Command C | ✅Set                              | Open →         |
| Command D | 🔴Conflict: Command L             | Open →         |
| Command E | 🟢Custom                          | Open →         |
| Command F | 🔵Available                       | Set            |
| Command G | 🟡Used: Command M                 | Override       |
| Command H | 🔵Used: Command N                 | Override       |
| Command I | 🔴Conflict: Command O, Command P  | Override       |
| Command J | 🔴Conflict: Command Q             | Open →         |
| Command K | 🔴Conflict: Command R             | Open →         |

Command J は推奨ホットキー未定義のまま競合する例、Command K は推奨ホットキーとは別のキーが割り当てられた状態で競合する例で、いずれも 🔴Conflict (パターン 1) です。

なお、この衝突検知ロジックは、上記と同じ Command A〜R の 18 コマンド分の状態を模したダミーの baked data を使ったユニットテストで検証すると実際に Obsidian へ読み込まなくても機械的に確認できます。

## 4. 振る舞いの受け入れシナリオ

Status / Action の判定ロジックの分岐は多数ありますが、実際に状態変更を伴うのは Set と Override だけです。残りの分岐 ( 🟢Custom / ✅Set / 「—」など) は表示のみなので、上記 1〜3 でカバーします。前節で用意した Command A〜R の構成のうち、Command F・G・H・I に対して実際に Set / Override をクリックし、以下を確認してください (ゼロから新しく条件を組む必要はありません)。

### シナリオ1: 衝突なしの適用 (Command F)
- **操作**: Command F の Set ボタンをクリックする
- **期待結果**: ✅Set になり、Current Hotkey に `Shift+Tab` が表示される

### シナリオ2: 衝突相手がそのキーしか持っていない場合 (Command G)
- **操作**: Command G の Override ボタンをクリックした後、Displaced commands から Command M の Restore をクリックする
- **期待結果**: Override 後、Command M のホットキーは 0 件になり Displaced commands に記録される。Restore 後、Command M に `Mod+/` が正確に戻り、Displaced 記録は消える

### シナリオ3: 衝突相手が他のキーも持っている場合 (Command H)
- **操作**: Command H の Override ボタンをクリックする
- **期待結果**: `Ctrl+Shift+[` だけが Command N から取り除かれ、Command N の `Ctrl+Alt+N` はそのまま残る。Command N は Displaced commands に記録されない

### シナリオ4: 衝突相手が2人以上いて、保有状況が異なる場合 (Command I)
- **操作**: Command I の Override ボタンをクリックする
- **期待結果**: `Mod+Shift+Z` が Command O・Command P の両方から取り除かれるが、0件になった Command O だけが Displaced commands に記録され、`Ctrl+Alt+P` が残る Command P は記録されない (= 相手ごとに独立して判定されている)

テストランナーが対象リポジトリに存在する場合は実際にテストコードとして実行してください。存在しない場合は、前節のダミーのコマンド定義・baked data を使ってロジックをトレースし、結果を確認してください。

## 5. 人間向けスモークテストの出力

最終報告の中で、対象プラグインの実際のコマンド名・設定タブ名に即した、60秒以内で確認できる手動チェックリストを作成し、ユーザーに提示してください。このチェックリストには、最低限以下を含めてください。

- Set または Override をクリックした直後、**設定タブを閉じずに**、Status 欄とボタンの表示がその場で変わることの確認 (閉じて開き直さないと反映されない場合、再描画の実装に問題があります)
- 他のホットキーも持っている相手から Override で1つだけキーを奪った場合に、その相手が Displaced commands に **載らない** ことの確認 (載ってしまう場合、Displaced の記録条件が誤っています)
- Override 後に Restore をクリックし、奪ったキーが元のコマンドに正確に戻ることの確認

なお、対象プラグインの設定画面が Hotkey Preset Assistant を (他の項目をクリックして遷移する) 独立したページとして表示する構成の場合は、チェックリストの先頭にそのページへの遷移手順を明記してください。
