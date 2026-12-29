---
sidebar_position: 2
title: Hotkey Preset Assistant — Internal architecture
sidebar_label: 内部アーキテクチャ
description: 内部実装 — 使用API・データ構造と衝突検知・Apply/Restoreの具体的な手順
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 内部アーキテクチャ

## 使用する非公開 API
Hotkey Preset Assistant では、npm `obsidian` パッケージの型定義ファイル ([`obsidian.d.ts`](https://github.com/obsidianmd/obsidian-api/blob/master/obsidian.d.ts)) に型定義がない以下の非公開 API を自前で interface 宣言したうえで利用します。

Obsidian のバージョンアップにより内部挙動が変わる可能性がある点はご留意ください。

```ts
interface HotkeyManager {
	bake(): void;
	save(): void;
	bakedIds: string[];
	bakedHotkeys: { modifiers: string; key: string }[];
	setHotkeys(commandId: string, hotkeys: Hotkey[]): void;
}

interface HotkeySettingTab {
	searchComponent?: { setValue(v: string): void; inputEl?: HTMLInputElement };
	setActiveHotkeyFilter?(filter: { modifiers: string[]; key: string }): void;  // Obsidian 1.13+
	setHotkeyFilter?(filter: { modifiers: string[]; key: string }): void;        // Obsidian 1.12
}

interface ObsidianInternals {
	hotkeyManager: HotkeyManager;
	commands?: { commands: Record<string, { name: string }> };
	setting: {
		open(): void;
		openTabById(id: string): HotkeySettingTab | null;
	};
}
```

利用時は、`Plugin`/`PluginSettingTab` が持つ公開の `App` インスタンス (`this.app`) を次のようにキャストして使います。

```ts
const app = this.app as unknown as ObsidianInternals;
```

### ホットキーの設定と取得

| API                              | 説明                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bake()`                         | 設定変更を反映させて `bakedIds`/`bakedHotkeys` を再構築します。                                                                                                                                                                                                                                                                        |
| `bakedIds` / `bakedHotkeys`      | bake 後の「どのコマンドがどのキーに割り当たっているか」の実データ。**1 コマンド 1 エントリではありません**。1 つのコマンドが複数ホットキーを持つ場合は `bakedIds` に同じコマンド ID が複数回登場し、同じ添字の `bakedHotkeys` がそれぞれ異なるホットキーを指します。<br/><br/>`bakedHotkeys` の `modifiers` は**文字列** (カンマ区切りになりうる) で、`setHotkeys` が要求する `Hotkey.modifiers` の**配列**とは型が異なります。読み取った値をそのまま書き戻すことはできず、変換 (配列化) が必要です。 |
| `setHotkeys(commandId, hotkeys)` | 1 コマンドのキー配列を丸ごと書き換えます。自動保存されないので必要であれば次の `save()` を呼びます。                                                                                                                                                                                                                                                             |
| `save()`                         | ホットキー設定全体を hotkeys.json へ保存して永続化します。                                                                                                                                                                                                                                                                                 |

### 設定画面の操作

| API                              | 説明                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| `setting.open()`                 | 設定画面を開きます。                                                                                         |
| `setting.openTabById('hotkeys')` | (設定画面を開いた後に実行することで) Hotkeys タブを開き、そのタブのインスタンス (`HotkeySettingTab`) を返します。タブが未初期化の場合は `null` を返します。 |

## 設定画面への組み込み方法 \{#settings-screen-integration}

### 設定画面の構築方法 4 パターン
Obsidian においてプラグイン設定画面を構築する方式にはいくつかのパターンがあります。設定画面に Hotkey Preset Assistant を組み込む際には対象プラグインの現状のパターンを確認し、それを踏襲して実装してください。

1. **`display()` を直接オーバーライドする方式:** 一般的な [従来からある方式](https://docs.obsidian.md/plugins/ui/settings#Legacy%20imperative%20display()%20approach) です。`display()` 内の `containerEl` に直接描画します。
2. **自プラグイン独自の宣言的アダプタを持つ方式**: `display()` 自体は薄いラッパーで、実体は独自のページ / セクション定義配列を自前で解釈して描画する方式です。この場合も `display()` は呼ばれるので、通常は `display()` に差し込むだけで動作します。
3. **宣言的設定 API による方式 (Obsidian 1.13 以降)**: 現在の Obsidian には `getSettingDefinitions()` などの宣言的レンダリングの仕組みが用意されています。対象プラグインが `getSettingDefinitions()` を実装していて、それが空でない配列を返す場合、**Obsidian 本体は `display()` を呼び出しません**。そのため、1. の方式で `display()` で描画しても画面に反映されません。この場合は次節のように実装します。
4. **宣言的設定 API と `display()` オーバーライドの併用**: Obsidian 公式移行ガイドで [Path B: dual support](https://docs.obsidian.md/plugins/guides/migrate-declarative-settings#Path+B%3A+dual+support) として提示されている方式です。Obsidian のバージョンによる自動切り替えや、プラグイン設定でユーザーが切り替える場合があります。どちらの場合も両方のコードパスに描画処理を組み込む必要があります。

もし対象プラグインが現時点で設定画面を持っていない場合は、上記いずれかの方式で `PluginSettingTab` 継承クラス自体を実装することになります。

### `getSettingDefinitions()` による実装 \{#getsettingdefinitions-implementation}
Hotkey Preset Assistant を実装する前に、対象プラグインの `PluginSettingTab` 継承クラスが `getSettingDefinitions()` を実装しているか確認してください (grep で十分です)。実装している場合、`display()` ではなく `getSettingDefinitions()` が返す配列に以下の形の要素を追加して組み込みます。

```ts
{
  name: "Hotkey Preset Assistant",
  // searchable: false, // 必要な場合のみ (後述の注意点を参照)
  render: (setting) => {
    setting.settingEl.addClass("my-plugin-hpa-root"); // 次の注意点を参照
    renderHotkeyPresetAssistant(setting.settingEl, plugin);
  },
}
```

- `render` の引数 (`setting`) の `settingEl` が実際の描画先の DOM 要素です。
	- これは Obsidian 標準の「1 行の setting 項目」用コンテナで、デフォルトで `display: flex` (横並び) のレイアウトなので、そのままだと横並び表示されてしまいます。
	- 以下のように専用クラスを付けて CSS で `display: block` に戻すことでブロック見出しやテーブルなど複数要素を縦に並べることができます。
```css
.setting-item.my-plugin-hpa-root {
  display: block;
}
```
- 宣言的 API の効能である検索結果への表示は `getSettingDefinitions()` が返却する配列の要素の単位です。
	- 上記の書き方だと「全てのコマンドブロック＋Displaced commands ブロック」全体を「Hotkey Preset Assistant」という名前で登録します。
	- `searchable` 省略時のデフォルトは `true` (検索対象になる) です。
	- 巨大なブロック群が 1 つの検索結果となるのが紛らわしい場合は、明示的に `false` にしてください。
- この配列が複数のページ / セクションに分けて呼ばれる構造になっている場合 (サブページごとに共通のユーティリティ用コールバックを使い回している場合など)、組み込み先を間違えると Hotkey Preset Assistant が複数回 (ページ数分) 描画されてしまいます。既存の共有コールバックに相乗りさせず、専用のエントリを 1 箇所だけに追加してください。
- `obsidian` npm パッケージのバージョンによっては型定義が存在しない場合があります (1.13.0 より前)。その場合にはこれらの構造的な型を自前で (手書きの `interface` で) 用意してください。

## データ定義

以降のデータ定義および実装内容は Obsidian 自体の仕様ではなく、Hotkey Preset Assistant というパターンそのものの設計です。同じ目的を達成できるのであればプラグインごとの実装に合わせて変更して構いません。

### コマンド定義ファイルの準備

次節の `CommandDef` 配列を手書きする前に、以下のような YAML フォーマットでコマンド一覧を用意しておくと実装しやすくなります。

```yaml
hotkey-preset-assistant:
  - block: cursor              # ブロック識別子
    heading: "Cursor movement" # ブロック見出し
    defaultOpen: true          # 初期状態: 展開
    commands:                  # コマンド一覧: 定義順に表示されます
      - { id: cursor-up,   name: "UP",   recommended: "Ctrl+P" }
      - { id: cursor-down, name: "DOWN", recommended: "Ctrl+N" }
  - block: editing
    heading: "Editing"
    defaultOpen: false         # 初期状態: 折りたたみ
    commands:
      - { id: kill-line,       name: "Kill line", recommended: "Ctrl+K" }
      - { id: transpose-chars, name: "Transpose chars" }  # recommended省略 = null
```

- トップレベルのキー名 `hotkey-preset-assistant` はこの YAML を人間が読みやすくするためのラベルに過ぎず、コードから直接参照されるものではありません。実装時に別の名前に変更しても問題ありません。
- `hotkey-preset-assistant` 直下の並び順がブロックの表示順序、各 `commands` 配下要素の並び順がブロック内の表示順序になります。
- `id`・`name` は自プラグインの `addCommand()` 定義の転記です。これを抽出するロジック (例えば `addCommand()` の呼び出しをパースするスクリプト) の実装はここでは提供しません。期待する出力フォーマットの仕様として、この YAML 形式を示します。
- `id` にコロンを含む文字列 (例: `editor:table-col-align-left`) を指定すると、自プラグイン以外のコマンドを取り込む指定として扱われます。この場合、変換後の `CommandDef.fullId` にはこの文字列をそのまま、`CommandDef.id` にはコロン以降の部分を設定します。コロンを含まない場合はこれまで通り自プラグインのコマンドとして扱われます (`fullId` は省略、`CommandDef.id` にはそのまま文字列を設定)。具体例は [実例サンプル](/for-developers/hotkey-preset-assistant/uch-example) の Table structure ブロックを参照してください。
- `heading`・`defaultOpen`・`recommended` の内容、および `hotkey-preset-assistant`・`commands` の並び順は、抽出だけでは決まらない設計判断です。
	- 抽出結果に対して実装者が手動で追記・調整します。
	- `defaultOpen` はこのブロックを初期状態で展開表示するかどうかで、画面描画側の開閉状態の初期値として使われます。省略時は `true` 扱いで構いません。
- `recommended` は人間が手編集しやすいよう文字列表記 (`"Ctrl+K"` など) とし、実際の `CommandDef.recommended: Hotkey | null` へはこのあとの実装ステップで変換します。
	- 修飾キーは Obsidian の公開 API Modifier 型の値 (`Mod` / `Ctrl` / `Meta` / `Shift` / `Alt`) を使います。
	- `command`・`option` は macOS での呼び名であり、型としては存在しません。(`command` → `Meta`、`option` → `Alt`)
	-  `Mod` は OS に応じて `Ctrl` (Windows) または `command` (macOS) へ自動的に出し分けられる特別な修飾キーです。文字通りの `Ctrl` を指定すると OS を問わず常に `Ctrl` キー固定になります。上記サンプルの `Ctrl+N` / `Ctrl+P` は Emacs 系の意図的な固定バインドです。

### ブロックの定義

前節の YAML ファイルに基づき、Hotkey Preset Assistant 対象のコマンドすべてを 1 つのフラットな配列として静的に定義します。

```ts
interface CommandDef {
	block: string;                // ブロック識別子。同じ値の定義が1つの表にまとまる
	id: string;                   // コマンドのローカルID
	name: string;                 // 表示名 (Command列に出る名前)
	recommended: Hotkey | null;   // 推奨ホットキー。null なら「Apply recommended」の対象外、Recommended Hotkey列は「—」固定
	fullId?: string;              // プラグインIDを含む完全ID。省略可。省略した場合は `${PLUGIN_ID}:${id}` とみなす。自プラグイン以外のコマンド(他プラグイン/Obsidian標準)を扱う場合に用いる
}
```

- 各要素がブロック識別子 `block` を持っているので、画面表示の際にブロック識別子で絞り込むことでブロック別の一覧テーブルを作ります。
- `fullId` としてプラグイン ID を結合した ID を指定すると、自プラグイン以外のコマンドを含めることができます。例えば Universal Cursor Hotkeys においてはユーザ利便性のために Obsidian 標準のテーブル関連コマンドを「Table structure」ブロックとして表示させています (具体例は [実例サンプル](/for-developers/hotkey-preset-assistant/uch-example) の Table structure ブロックを参照)。
- 画面描画に関する情報 (表示順序・見出し名称・開閉状態の初期値) は `CommandDef` 自体には含めません。前節のコマンド定義ファイル (YAML) の `heading`・`defaultOpen`・配列順をもとに、`CommandDef` とは別のブロックメタデータ配列として実装側で保持し、画面描画時に使用します。
	- コマンド定義ファイル側で定義: ブロックの表示順序 (配列順)、ブロック見出し名称 (`heading`)、開閉状態の初期値 (`defaultOpen`)
	- 画面側で保持: ブロックの現在の開閉状態 (ユーザーの操作で変わる値。初期値は `defaultOpen` から。`data.json` への永続化は後述)
	- 上記静的定義に依存： ブロック内の一覧テーブルでの表示順序は上記静的定義の定義順です。
	- Universal Cursor Hotkeys では For everyone タブで表示するブロックと macOS (Emacs) Style タブで表示するブロックを分けることで別の画面で別の Hotkey Preset Assistant を表示させています。
- Universal Cursor Hotkeys では共通化できていませんが、`id`、`name` は本来 `addCommand()` の定義と一致するように共通の定義とすることが望ましいです。
- `name` は自プラグインが所有するコマンドの表示名です。表示の際は `CommandDef.name` の値をそのまま使ってください。
	- レジストリ参照による `app.commands.commands` からの動的取得は不要です。
	- 動的取得するとコマンドの名前にプラグインの表示名を自動的に前置するので、`Kill line` ではなく `Universal Cursor Hotkeys: Kill line` のように表示されてしまいます。
	- 動的なレジストリ参照が必要になるのは、自プラグインが所有していない他のコマンド名 (次節 `DisplacedCommand.commandName`、Status 欄の競合コマンド名など) を扱う場合に限られます。

### Displaced commands データ

Displaced commands 一覧テーブルの内容を以下の形式で保持し、`data.json` に永続化します。

```ts
interface DisplacedCommand {
	fullId: string;        // ホットキーを奪われた側のコマンドの完全ID (Command欄のリンク先)。CommandDef.fullId と同じ形式で、`app.commands.commands` に登録されている実際のID (例: 'editor:table-row-before'、他プラグインなら 'そのプラグインID:コマンドID')。奪われた側は自プラグインが所有していないコマンドなので、常にこの完全形で持つ
	commandName: string;   // 同、表示名 (Command欄に出す名前)。奪われた側は自プラグインの所有ではないので、前節のルールどおり、動的なレジストリ参照 (app.commands.commands) で取得する
	hotkey: Hotkey;        // 奪われたホットキー (Hotkey欄に出す値)
	byCommandId: string;   // 奪った側 (自プラグイン) のコマンドのローカルID (CommandDef.id)
	byCommandName: string; // 同、表示名 (Displaced by欄に出す名前)。奪った側は自プラグイン所有なので、前節のルールどおり、対応する CommandDef.name をそのまま使う (動的取得は不要)
}
```

- 初期値は空配列です。
- Override 実行時 (後述) にこの配列へ追加します。ただし同じ `fullId` + `hotkey` の組み合わせの記録が既にあれば追加しません。
- Restore 実行時、またはクリーンアップ処理 (後述) によって配列から取り除かれます。
- Displaced commands ブロックを複数の画面に設置する場合 (例：Universal Cursor Hotkeys の For everyone タブ & macOS タブ) は、自画面が使う `block` に属するコマンド ID の集合を `CommandDef` から作っておき、`byCommandId` がその集合に含まれるかどうかで表示するか判断してください。

### Hotkey データ
コマンドブロックデータ (`CommandDef.recommended`) および Displaced commands データ (`DisplacedCommand.hotkey`) で用いるホットキー情報は自前で宣言する必要はなく、Obsidian の公開 API (`obsidian.d.ts`) で定義されています。

- [`Hotkey`](https://docs.obsidian.md/Reference/TypeScript+API/Hotkey)
- [`Modifier`](https://docs.obsidian.md/Reference/TypeScript+API/Modifier)

```ts
import { Hotkey, Modifier } from 'obsidian';

// interface Hotkey { modifiers: Modifier[]; key: string }
// type Modifier = 'Mod' | 'Ctrl' | 'Meta' | 'Shift' | 'Alt'
```

前節の `HotkeyManager.setHotkeys(commandId, hotkeys: Hotkey[])` もこの型を要求します。ここでの `modifiers` は**配列**である点に注意してください。前節で触れたとおり `bakedHotkeys` 由来の `modifiers` は文字列なので、baked data 経由で読み取った現在値をそのまま `Hotkey` として扱うことはできず、配列への変換が必要です。自分で定義する推奨ホットキー (`CommandDef.recommended`) は最初から `Hotkey` 型で書くので、この変換は不要です。

### data.json 保存データ
- 各データブロック開閉状態: コマンドブロックごとに 1 つ。ブロックの数だけ値を持つ。デフォルト値はコマンド定義ファイルの `defaultOpen` に従う
- Individual 開閉状態: 全ブロック共通で 1 つだけの真偽値。ブロックごとではない。デフォルト値は非表示
- Displaced commands ブロック開閉状態: 全ブロック共通で 1 つだけの真偽値。Individual と同じパターン。デフォルト値は展開
- Displaced commands 情報: 前述の `DisplacedCommand` の配列

## 表示関連

### OS によるキーチップ表現の出し分け
Recommended Hotkey / Current Hotkey のキーチップ、Displaced commands の Hotkey 欄など、ホットキーをチップ表示する箇所はすべて OS によって表記を出し分けます。判定には Obsidian 標準 API の `Platform.isMacOS` を使用します。

|                | macOS                                  | Windows / Linux                        |
| -------------- | -------------------------------------- | -------------------------------------- |
| 修飾キーの表記        | 記号 (`⌘` `⌥` `⌃` `⇧`)                   | 単語 (`Ctrl` `Alt` `Shift` `Win`)        |
| 表示順序           | Mod → Ctrl → Alt → Shift → Meta → 通常キー | Mod → Ctrl → Alt → Shift → Meta → 通常キー |
| `Mod` が表す実際のキー | `⌘`                                    | `Ctrl`                                 |
| 表示時の結合方法       | 修飾キー記号を連結し、スペースを挟んで通常キー                | 修飾キー・通常キーを `+` で連結                     |
| 例              | `⌘⇧ K`                                 | `Ctrl+Shift+K`                         |

- キーの表記は一部 OS で異なります。例えば矢印キーなどは OS 共通で記号表示ですが、Backspace / Delete は macOS では記号 (`⌫` / `⌦`)、Windows / Linux では単語のまま表示します。
- 文字列 `Mod` として保存されているデータとの比較の際にはプラットフォーム解決 (`Meta` または `Ctrl` への変換) を行なってから比較してください。
	- `Mod` を文字列 `Mod` のまま保持する：hotkeys.json、および自分で定義する `recommended`
	- `Mod` をプラットフォーム依存のキー文字列に置き換えている： `hotkeyManager.bake()` が生成する `bakedHotkeys`
	- プラットフォーム解決が必要な場面： 衝突検知のキー比較、ホットキー設定画面へのキー絞り込みナビゲーション (後述)、Displaced commands への記録など
	- 例えば、衝突検知のキー比較の際に `recommended` と `bakedHotkeys` を直接比較することはできません。`Platform.isMacOS` などを使用して `bakedHotkeys` 中の `Mod` を`Meta` や `Ctrl` に変換してから比較してください。
	- これを怠ると `Mod` が関わるケースで一致や衝突を検出できずに見逃してしまいます。
	- 衝突検知の箇所だけ解決して他の箇所で解決を忘れる、という実装ミスが複数回確認されています。
- キーチップの実装には `<kbd>` や `<span>` など非アンカー要素を使い、クリック可能にする場合は要素に直接クリックハンドラを付けてください。
	- `<a>` 要素を使うと、ブラウザ / Obsidian 標準のリンク下線・リンク色がそのまま表示されてしまいます。
	- [スタイル定義 (CSS)](/for-developers/hotkey-preset-assistant/uch-example#css) の `.uch-kbd`/`.uch-kbd-link` はこの前提で書かれており、下線・色のリセットを含んでいません。

### ホットキーの衝突検知
ホットキーの衝突状態は画面表示の都度リアルタイムで状態を取得し表示内容に反映させます。
1. 画面を描画するたびに`hm.bake()`を呼んで最新状態を反映
2. `bakedIds`/`bakedHotkeys`から「どのキーに何がバインドされているか」の逆引きMap(`hotkeyId → commandId[]`)を一度だけ構築する
3. このコマンドに現在割り当てられているキーそれぞれ(`effectiveHotkeys(commandId)` ヘルパーで取得。`bakedIds`/`bakedHotkeys` を対象コマンドIDで絞り込むだけで、手順2の逆引きMapとは逆方向の参照。推奨キーに限らない。複数あればすべて)の hotkeyId でこの Map を検索。自分自身のコマンド ID と、今は実際に登録されていないコマンド (`app.commands.commands`に存在しないもの＝無効化されたプラグインの残骸等) を除外してから「本当の衝突」として扱う
4. (競合相手がちょうど1件のときのみ) 🔵Used / 🟡Used の判定のため、その相手コマンドの**保有ホットキー総数**を数える。手順 2 の逆引き Map とは別に、`bakedIds`/`bakedHotkeys`から相手のコマンド ID に対応する保有ホットキー配列を引き、その長さを見る。1 件 (今まさに競合している推奨キーだけ) なら 🟡Used、2 件以上 (他にもホットキーを持っている) なら🔵Used とする

### Status / Action の判定ロジック \{#status-action-decision-logic}
上記の衝突検知の結果を使って、コマンド一覧テーブルの Status 欄と Individual 欄のボタン (= action) を次の順序で決定します。action は Set/Override の実装 (後述) や、Apply recommended ボタンの一括適用対象の判定にそのまま使います (done/none は対象外、set/override のみが対象)。

1. 推奨ホットキーが定義されていない (`recommended === null`) 場合:
	- 現在何らかのホットキーが割り当て済みなら、その現在のホットキー (複数あればすべて) について衝突検知を行い、競合があれば 🔴Conflict (パターン1、action: done)、なければ 🟢Custom (action: done)。
	- 割り当てがなければ「—」とする (action: none)。
2. 推奨ホットキーが定義されている場合、現在のホットキーの中に推奨キーそのものが含まれるか判定する:
	- 含まれる (推奨キーが既に割り当て済み) 場合: その推奨キーについて衝突検知を行い、競合があれば 🔴Conflict (パターン1、action: done)、なければ ✅Set (action: done)。
	- 含まれない場合、現在 (推奨ではない) 何らかのホットキーが割り当て済みか判定する:
		- 割り当て済みの場合: その現在のホットキー (複数あればすべて) について衝突検知を行い、競合があれば 🔴Conflict (パターン1、action: done)、なければ 🟢Custom (action: done)。
		- 割り当てがない場合: 推奨キーについて衝突検知を行い、競合相手の数で分岐する。2件以上なら 🔴Conflict (パターン2、action: override)、ちょうど1件なら前節の手順4の判定で 🔵Used または 🟡Used (いずれも action: override)、0件なら 🔵Available (action: set)。

### Displaced 記録のクリーンアップ
Displaced commands 一覧テーブルを表示するタイミングで、すでに Displaced ではなくなったものを除外するクリーンアップ処理を行います。
- 画面を描画するたびに、Displaced記録の「元のコマンド」が(ユーザーの手動操作などで)既に何らかのキーを持っていれば、そのDisplaced記録を取り除く。元のコマンドがもう無防備ではないので、記録として残す意味がなくなったため。

### 再描画時のスクロール位置維持
設定画面内の多くの操作は画面全体の再描画 (`containerEl.empty()` からの再構築) を伴います。ただ再描画するだけだと操作のたびに画面が上端にジャンプしてしまうので、再描画前に `containerEl.scrollTop` を保存し、再構築後に書き戻してください。

```ts
const scrollTop = containerEl.scrollTop;
containerEl.empty();
// ... 再構築 ...
containerEl.scrollTop = scrollTop;
```

- **Apply recommended** / **Set** / **Override** / **Restore** ボタン押下時にはスクロール位置を保持したまま再描画する。
- タブ切り替えなど別画面に移動する場合は、スクロール位置を 0 にリセットして構いません。
- Hotkey Preset Assistant が設定画面の一部分ではなく独立した 1 つのページ全体を占める構成 (例えば宣言的設定 API で `type: "page"` の専用エントリとして登録されている場合) でも、このスクロール位置維持は同様に必要です。「他に兄弟コンテンツが無いから大丈夫」という判断は誤りです。コマンド数が多かったりコマンドブロックが複数あればスクロールが発生する可能性があり、スクロール位置の維持を省略すると再描画のたびに先頭へジャンプします。

見出しの開閉切り替え (コマンドブロック見出し、Individual 欄の見出し、Displaced commands ブロック見出し) は次節の方法で実装するため、ここでのフル再描画・スクロール保存は不要です。

### 開閉表示切り替え時のレイアウト崩れ対応
見出しクリックでの表示 / 非表示の切り替え (開閉切り替え) は次の 2 種類を使い分けてください。
- ブロックや Displaced commands のテーブル全体のような「丸ごと表示 / 非表示を切り替えたい」箇所は `display: none` 系のクラス (例: `.uch-hidden`) を使ってください。
- Individual 欄の各行ボタンのような「列幅は保ったまま中身だけ隠したい」箇所は `visibility: hidden` 系のクラス (例: `.uch-vis-hidden`) を使ってください。
- Individual 欄に `display: none` を使うと、見出し行 (`<th>`) は残ったままデータ行 (`<td>`) だけがレイアウトから消えるため、見出しとデータの列数がずれてテーブルの列が崩れます。

### Individual 欄の開閉状態、複数ブロックでの同期
Individual 開閉状態は (前述の `data.json` 保存データの通り) 全ブロック共通で 1 つの真偽値です。画面上のすべてのブロックの見出しと列内容が同時に開閉するようにしてください。
- 1 つの画面に複数のコマンドブロックを同時に表示している場合は、見出しをクリックしたブロックの列の表示 / 非表示を切り替える (上記のクラス切り替え) だけでなく、画面内の他のブロックの見出し自体の表示 (▶ / ▼ の矢印) も更新してください。
- クリックされたブロックの見出しだけを書き換えて他のブロックの更新を忘れると、列の表示/非表示自体は (共有の真偽値を参照しているため) 正しく切り替わるにもかかわらず、見出しの矢印表示だけが更新されない不具合になります。機能そのものは壊れていないように見えるため見落とされやすい点に注意してください。
- クリックハンドラの中でその場の要素だけを更新するのではなく、`document.querySelectorAll` などで画面上の全ブロックの見出し要素を毎回取得し直し、同じ新しい値に揃えて更新するのが確実です。

## ナビゲーション関連

Individual の **Open →** ボタン、コマンド名 / キーチップ、Displaced commands の **Assign** ボタンは Obsidian 標準のホットキー設定画面へのリンクです。ホットキー設定画面で検索した状態にするために以下のように実装します。

### ホットキー設定画面にリンク (コマンド名で検索)
Command 欄のリンク、Status 欄の競合コマンド名、Displaced commands の各リンクなど:
1. `setting.open()` → `setting.openTabById('hotkeys')` の順に呼んで Hotkeys タブを開く
	- この2つの間に遅延は不要で、両方とも同期的に呼べます
2. タブの DOM が構築されるのを待つため、`window.setTimeout(..., 0)` で1ティック遅延させる
	- 手順 1 の直後に手順 3 以降を同期的に呼ぶと、タブの DOM がまだ構築されておらず失敗します
3. タブの検索コンポーネント(`searchComponent`)に `setValue(commandName)` でコマンド名をセットする
4. `search.inputEl?.dispatchEvent(new Event('input'))` のように、検索欄 (`inputEl`) に対して `input` イベントを発火させ、Obsidian 側の絞り込みを反映させる

### ホットキー設定画面にリンク (キーで絞り込み)
Recommended Hotkey/Current Hotkeyのキーチップ、Displaced commandsのHotkey欄など:
1. `setting.open()` → `setting.openTabById('hotkeys')` の順に呼んで Hotkeys タブを開く
	- この 2 つの間に遅延は不要で、両方とも同期的に呼べます
2. タブの DOM が構築されるのを待つため、`window.setTimeout(..., 0)` で1ティック遅延させる
	- 手順 1 の直後に手順 3 以降を同期的に呼ぶと、タブの DOM がまだ構築されておらず失敗します
3. `{ modifiers, key }` 形式のフィルタを渡す。
	- `modifiers` は配列である必要があります。Current Hotkey のキーチップなど baked data (`bakedHotkeys`) 由来の値は `modifiers` が文字列なので、渡す前に配列へ変換してください。前述の型の違いと同じ注意点です。
	- 渡す値が Recommended Hotkey のキーチップなどの `CommandDef.recommended` 由来で、文字列 `Mod` を含みうる場合は、フィルタに渡す前に前述のプラットフォーム依存のキーへの変換を行ってください。変換し忘れると `Mod` を含む推奨キーのキーチップをクリックしてもフィルタが一致せず、絞り込みが効きません。
	- このフィルタ API は Obsidian のバージョンで名前が異なる非公開 API です。`HotkeySettingTab` interface で両メソッドとも optional 宣言している通り、Obsidian のバージョン番号を見て分岐するのではなく、メソッドの存在チェック (feature detection) で呼び分けてください:
		- `tab.setActiveHotkeyFilter` が存在すればそれを呼ぶ (Obsidian 1.13+)
		- なければ `tab.setHotkeyFilter` を呼ぶ (Obsidian 1.12)
		- 存在チェックを省略する場合には manifest.json を "minAppVersion": "1.13.0", としてください。

## アクション関連

### ホットキー適用 (Set / Override) \{#applying-a-hotkey}
表示するボタンは **Set** と **Override** で異なるが、押した際のアクションは共通して以下のとおりとする。(ただし **Set** の場合は衝突コマンドがないので、実質 1. と 2. はスキップし 3. 以降を実施することになります)
1. 衝突しているそれぞれのコマンドについて、そのキーだけを`setHotkeys`で取り除く (他に持っているキーはそのまま残す)
2. 衝突しているそれぞれのコマンドについてそのキーを取り除いた結果そのコマンドのホットキーが 0 件になった場合は、取り除いた情報を「Displaced」として自分のプラグイン自身の設定 (`data.json`) に記録します。同じ記録が既にあれば追加しません。
	- ここで記録する `hotkey` には、その衝突コマンドが実際に保持していた (baked data由来の) ホットキーを使ってください。自分の `CommandDef.recommended` の値をそのまま使うと、`recommended` が `Mod` 文字列を含む場合に、プラットフォーム解決前の値が Displaced commands テーブルや後続のナビゲーションにそのまま出てしまいます。
3. 自分のコマンドの完全 ID (`CommandDef.fullId` が指定されていればそれを、なければ `${PLUGIN_ID}:${CommandDef.id}`) を使い、その既存のキー配列に推奨キーを追記する (既存のキーは消さない、置き換えではなく追加)
4. `hm.bake()` して更新を反映
5. `hm.save()` して更新を永続化 (`hotkeys.json` 書き込み)
6. `saveSettings()` して自プラグインの情報を永続化 (`data.json` 書き込み)
7. 画面再描画

### 一括適用 (Apply recommended)
ブロックごとの **Apply recommended** ボタンは、上記のホットキー適用の手順をそのブロック内の複数コマンドへまとめて実行するものです。
1. 対象はそのブロックに属するコマンドのうち、Status / Action の判定ロジックで action が `set` または `override` のものだけです。(`done` / `none` の行は対象外)
2. 対象の各コマンドについて、上記「ホットキー適用 (Set / Override)」の手順 1〜4 を順に実行します
3. 一回の一括適用処理の中で複数のコマンドが同じ衝突相手を共有している場合に注意してください。
	- 手順 5.〜7. の「`hm.save()` → `saveSettings()` → 画面再描画」を最後に 1回だけ行う最適化をした場合、各コマンドの衝突検知 (`effectiveHotkeys` など) が最新の状態を見ているか確認してください。先に処理したコマンドによる変更が `hm.bake()` により反映された状態を見る必要があります。
	- 例えば処理のつど `bake()` を呼ばない場合、後続の処理で古いキャッシュを参照することになり、先に処理したコマンドが衝突相手から奪ったキーを存在しないものとして扱ってしまい、衝突相手のホットキーを誤って破損させたり (奪われていないキーを再度追加してしまうなど)、Displaced への記録を取りこぼしたりします。
4. 全対象コマンドの処理が終わったら、`hm.save()` → `saveSettings()` → 画面再描画

### Restore
1. `byCommandId` から自分の完全 ID (`${PLUGIN_ID}:${byCommandId}`) を組み立て、そのコマンドのキー配列から該当のキー (`hotkey`) だけを取り除く (他に持っているキーはそのまま残す)
2. `fullId` (すでに完全形) のコマンドの既存のキー配列にそのキーを追記する (置き換えではなく追加)
3. この Displaced 記録を配列から取り除く
4. `hm.bake()` → `hm.save()` → `saveSettings()` → 画面再描画


