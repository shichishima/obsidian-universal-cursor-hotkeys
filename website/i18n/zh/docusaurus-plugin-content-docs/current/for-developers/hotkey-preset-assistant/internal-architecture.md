---
sidebar_position: 2
title: Hotkey Preset Assistant — Internal architecture
sidebar_label: 内部架构
description: 内部实现 — 使用的 API、数据结构与冲突检测、Apply/Restore 的具体步骤
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 内部架构

## 使用的私有 API
Hotkey Preset Assistant 使用以下在 npm `obsidian` 包的类型定义文件([`obsidian.d.ts`](https://github.com/obsidianmd/obsidian-api/blob/master/obsidian.d.ts))中没有类型声明的私有 API，需要自行声明 interface 后再使用。
请注意，随着 Obsidian 版本升级，其内部行为可能会发生变化。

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

使用时，将 `Plugin`/`PluginSettingTab` 自带的公开 `App` 实例(`this.app`)按如下方式进行类型转换后使用。

```ts
const app = this.app as unknown as ObsidianInternals;
```

### 快捷键的设置与获取

| API | 说明 |
| --- | --- |
| `bake()` | 反映设置变更，重新构建 `bakedIds`/`bakedHotkeys`。 |
| `bakedIds` / `bakedHotkeys` | bake 后"哪个命令分配到哪个按键"的实际数据。**并非 1 个命令对应 1 条记录**。如果一个命令分配了多个快捷键，同一个命令 ID 会在 `bakedIds` 中出现多次，相同下标的 `bakedHotkeys` 分别对应不同的快捷键。<br/><br/>`bakedHotkeys` 的 `modifiers` 是**字符串**(可能是逗号分隔的)，与 `setHotkeys` 要求的 `Hotkey.modifiers` 的**数组**类型不同。读取到的值不能直接写回，需要先转换(数组化)。 |
| `setHotkeys(commandId, hotkeys)` | 整体重写某个命令的按键数组。不会自动保存，如需持久化请接着调用 `save()`。 |
| `save()` | 将整个快捷键设置保存到 hotkeys.json 中持久化。 |

### 操作设置页面

| API | 说明 |
| --- | --- |
| `setting.open()` | 打开设置页面。 |
| `setting.openTabById('hotkeys')` | (在打开设置页面之后执行)打开 Hotkeys 标签页，并返回该标签页的实例(`HotkeySettingTab`)。如果该标签页尚未初始化，则返回 `null`。 |

## 如何集成到设置页面 \{#settings-screen-integration}

### 构建设置页面的 4 种模式
在 Obsidian 中，构建插件设置页面的方式存在若干种模式。将 Hotkey Preset Assistant 集成到设置页面时，请先确认目标插件当前采用的是哪种模式，并按该模式实现。

1. **直接重写 `display()` 的方式：** 常见的[传统方式](https://docs.obsidian.md/plugins/ui/settings#Legacy%20imperative%20display()%20approach)。直接在 `display()` 内的 `containerEl` 中渲染。
2. **拥有自定义声明式适配器的方式**：`display()` 本身只是一层薄封装，实际渲染逻辑是自行解析独立的页面 / 分区定义数组。这种情况下 `display()` 仍然会被调用，所以通常只需在 `display()` 中插入即可正常工作。
3. **基于声明式设置 API 的方式 (Obsidian 1.13 及以上)**：较新版本的 Obsidian 提供了 `getSettingDefinitions()` 等声明式渲染机制。如果目标插件实现了 `getSettingDefinitions()`，并且该方法返回非空数组，**Obsidian 本体将不再调用 `display()`**。因此即使按方式 1 在 `display()` 中渲染，也不会反映到画面上。这种情况请按下一节的方式实现。
4. **声明式设置 API 与 `display()` 重写并用的方式**：这是 Obsidian 官方迁移指南中提出的 [Path B: dual support](https://docs.obsidian.md/plugins/guides/migrate-declarative-settings#Path+B%3A+dual+support) 模式。既可能由 Obsidian 根据自身版本自动切换，也可能由插件自身的设置让用户切换。无论哪种情况，都需要将渲染逻辑同时接入两条代码路径。

如果目标插件目前还没有设置页面，则需要用上述其中一种方式自行实现 `PluginSettingTab` 的子类。

### 通过 `getSettingDefinitions()` 实现 \{#getsettingdefinitions-implementation}
在实现 Hotkey Preset Assistant 之前，请先确认目标插件的 `PluginSettingTab` 子类是否实现了 `getSettingDefinitions()` (用 grep 检查即可)。如果已实现，则不要集成到 `display()`，而是向 `getSettingDefinitions()` 返回的数组中添加如下形式的元素。

```ts
{
  name: "Hotkey Preset Assistant",
  // searchable: false, // 仅在需要时设置(见下方说明)
  render: (setting) => {
    setting.settingEl.addClass("my-plugin-hpa-root"); // 见下方说明
    renderHotkeyPresetAssistant(setting.settingEl, plugin);
  },
}
```

- `render` 的参数(`setting`)中的 `settingEl` 就是实际的渲染目标 DOM 元素。
	- 这是 Obsidian 标准的"单行设置项"容器，默认布局是 `display: flex`(横向排列)。Hotkey Preset Assistant 需要将各命令区块与 Displaced commands 区块纵向排列，不做处理的话画面会错乱。
	- 请如下所示添加专用 class，并通过 CSS 将其重置为 `display: block`。
```css
.setting-item.my-plugin-hpa-root {
  display: block;
}
```
- 声明式 API 带来的"可被搜索到"这一特性，其粒度是 `getSettingDefinitions()` 返回数组中的每一个元素。
	- 按上面的写法，"所有命令区块 + Displaced commands 区块"整体会以"Hotkey Preset Assistant"这个名字注册为一个条目。
	- 省略 `searchable` 时默认值为 `true`(可被搜索到)。
	- 如果想避免让这个(可能很大的)整体区块作为单一搜索结果出现，请显式设为 `false`。
- 如果该数组的结构是分成多个页面 / 分区分别调用的(例如各个子页面共用同一个工具性回调函数)，一旦集成位置选错，Hotkey Preset Assistant 就会被重复渲染(渲染次数等于页面数)。请不要搭载在现有的共用回调上，而是只在一处添加专用的条目。
- 根据目标插件所固定的 `obsidian` npm 包版本不同，这些类型定义可能并不存在(1.13.0 之前)。此时请自行准备这些结构化类型(手写 `interface`)。

## 数据定义

以下的数据定义及实现内容并非 Obsidian 本身的规格，而是 Hotkey Preset Assistant 这一模式自身的设计。只要能达成相同目的，可以根据各插件的实现自行调整。

### 准备命令定义文件

在手写下一节的 `CommandDef` 数组之前，先按以下 YAML 格式准备好命令列表会更便于实现。

```yaml
hotkey-preset-assistant:
  - block: cursor              # 分组标识符
    heading: "Cursor movement" # 分组标题
    defaultOpen: true          # 初始状态：展开
    commands:                  # 命令列表：按定义顺序显示
      - { id: cursor-up,   name: "UP",   recommended: "Ctrl+P" }
      - { id: cursor-down, name: "DOWN", recommended: "Ctrl+N" }
  - block: editing
    heading: "Editing"
    defaultOpen: false         # 初始状态：折叠
    commands:
      - { id: kill-line,       name: "Kill line", recommended: "Ctrl+K" }
      - { id: transpose-chars, name: "Transpose chars" }  # 省略 recommended = null
```

- 顶层键名 `hotkey-preset-assistant` 只是为了让这份 YAML 便于人类阅读的标签，代码中并不会直接引用它。实现时改成其他名称也没问题。
- `hotkey-preset-assistant` 直属元素的排列顺序即为分组的显示顺序，各 `commands` 下元素的排列顺序即为分组内的显示顺序。
- `id`、`name` 是对自己插件 `addCommand()` 定义的转录。提取这些内容的逻辑(例如解析 `addCommand()` 调用的脚本)不在本文档提供范围内，这里展示的 YAML 格式是作为期望输出格式的规格。
- 如果给 `id` 指定包含冒号的字符串(例如 `editor:table-col-align-left`)，则视为引入自己插件之外的命令。此时转换后的 `CommandDef.fullId` 会直接使用该字符串，`CommandDef.id` 则取冒号之后的部分。不含冒号时则仍按原样视为自己插件的命令(省略 `fullId`，`CommandDef.id` 直接取该字符串)。具体示例请参见 [实例示例](/for-developers/hotkey-preset-assistant/uch-example) 中的 Table structure 分组。
- `heading`、`defaultOpen`、`recommended` 的内容，以及 `hotkey-preset-assistant`、`commands` 的排列顺序，都是仅凭提取无法确定的设计判断。
	- 需要由实现者在提取结果的基础上手动补充、调整。
	- `defaultOpen` 决定该分组初始状态是否展开显示，会被画面渲染一侧用作开闭状态的初始值。省略时按 `true` 处理即可。
- `recommended` 写成字符串形式(如 `"Ctrl+K"`)以便人工编辑，之后的实现步骤会将其转换为实际的 `CommandDef.recommended: Hotkey | null`。
	- 修饰键使用 Obsidian 公开 API 的 Modifier 类型的值(`Mod` / `Ctrl` / `Meta` / `Shift` / `Alt`)。
	- `command`、`option` 是 macOS 上的叫法，作为类型并不存在。(`command` → `Meta`，`option` → `Alt`)
	- `Mod` 是会根据操作系统自动切换为 `Ctrl`(Windows)或 `command`(macOS)的特殊修饰键。如果直接指定 `Ctrl`，则无论操作系统为何都始终固定为 `Ctrl` 键。上面示例中的 `Ctrl+N` / `Ctrl+P` 是 Emacs 风格有意固定的绑定。

### 分组的定义

基于上一节的 YAML 文件，将 Hotkey Preset Assistant 所涉及的全部命令静态定义为一个扁平数组。
```ts
interface CommandDef {
	block: string;                // 分组标识符。值相同的定义会汇总到同一张表格中
	id: string;                   // 命令的本地 ID
	name: string;                 // 显示名称(显示在 Command 列中的名称)
	recommended: Hotkey | null;   // 推荐快捷键。为 null 时不作为"Apply recommended"的对象，Recommended Hotkey 列固定显示"—"
	fullId?: string;              // 包含插件 ID 的完整 ID。可省略。省略时视为 `${PLUGIN_ID}:${id}`。用于处理自己插件之外的命令(其他插件 / Obsidian 标准命令)时使用
}
```

- 由于每个元素都持有分组标识符 `block`，画面显示时可以按分组标识符筛选，生成按分组区分的列表表格。
- 为 `fullId` 指定包含插件 ID 的 ID，即可纳入自己插件之外的命令。例如 Universal Cursor Hotkeys 中为了方便用户，将 Obsidian 标准的表格相关命令以"Table structure"分组的形式展示(具体示例请参见 [实例示例](/for-developers/hotkey-preset-assistant/uch-example) 中的 Table structure 分组)。
- 与画面渲染相关的信息(显示顺序、标题文字、开闭状态初始值)不包含在 `CommandDef` 本身中。基于上一节命令定义文件(YAML)中的 `heading`、`defaultOpen`、数组顺序，实现侧需要将其作为独立于 `CommandDef` 的分组元数据数组保存，并在画面渲染时使用。
	- 在命令定义文件一侧定义：分组的显示顺序(数组顺序)、分组标题文字(`heading`)、开闭状态初始值(`defaultOpen`)
	- 在画面一侧保存：分组当前的开闭状态(会随用户操作变化的值。初始值来自 `defaultOpen`。持久化到 `data.json` 的方式后述)
	- 依赖上述静态定义：分组内列表表格的显示顺序即为上述静态定义本身的定义顺序。
	- Universal Cursor Hotkeys 通过将 For everyone 标签页显示的分组与 macOS (Emacs) Style 标签页显示的分组区分开来，在不同画面上显示不同的 Hotkey Preset Assistant。
- Universal Cursor Hotkeys 尚未将其统一，但理想情况下 `id`、`name` 应当与 `addCommand()` 的定义共用同一份定义。
- `name` 是自己插件所拥有的命令的显示名称。显示时请直接使用 `CommandDef.name` 的值。
	- 不需要通过注册表引用 (`app.commands.commands`) 进行动态获取。
	- 动态获取会自动在命令名称前加上插件的显示名称，因此不会显示为 `Kill line`，而会显示为 `Universal Cursor Hotkeys: Kill line` 这样的形式。
	- 只有在处理自己插件不拥有的其他命令名称时(例如下一节的 `DisplacedCommand.commandName`、Status 列中的冲突命令名称等)，才需要动态注册表查找。

### Displaced commands 数据

以下列格式保存 Displaced commands 列表表格的内容，并持久化到 `data.json` 中。

```ts
interface DisplacedCommand {
	fullId: string;        // 被夺走快捷键一方的命令完整 ID(Command 列的链接目标)。格式与 CommandDef.fullId 相同，是 `app.commands.commands` 中实际注册的 ID(例如 'editor:table-row-before'，其他插件则为"该插件 ID:命令 ID")。由于被夺走的一方始终不属于自己插件，因此始终以这种完整形式保存
	commandName: string;   // 同上，显示名称(显示在 Command 列中的名称)。由于被夺走的一方不属于自己插件，按上一节的规则，需要通过动态注册表查找 (app.commands.commands) 获取
	hotkey: Hotkey;        // 被夺走的快捷键(显示在 Hotkey 列中的值)
	byCommandId: string;   // 夺走一方(自己插件)命令的本地 ID(CommandDef.id)
	byCommandName: string; // 同上，显示名称(显示在 Displaced by 列中的名称)。由于夺走的一方属于自己插件，按上一节的规则，直接使用对应的 CommandDef.name 即可(无需动态获取)
}
```

- 初始值为空数组。
- 在执行 Override 时(后述)添加到该数组。但如果已存在相同 `fullId` + `hotkey` 组合的记录，则不会重复添加。
- 在执行 Restore 时，或通过清理处理(后述)从数组中移除。
- 如果要在多个画面上设置 Displaced commands 分组(例如 Universal Cursor Hotkeys 的 For everyone 标签页和 macOS 标签页)，请先从 `CommandDef` 构建出自己画面所使用的 `block` 所属命令 ID 的集合，再根据 `byCommandId` 是否包含在该集合中来判断是否显示。

### Hotkey 数据
命令分组数据(`CommandDef.recommended`)以及 Displaced commands 数据(`DisplacedCommand.hotkey`)中使用的快捷键信息，不需要自行声明，Obsidian 的公开 API(`obsidian.d.ts`)中已经定义。

- [`Hotkey`](https://docs.obsidian.md/Reference/TypeScript+API/Hotkey)
- [`Modifier`](https://docs.obsidian.md/Reference/TypeScript+API/Modifier)

```ts
import { Hotkey, Modifier } from 'obsidian';

// interface Hotkey { modifiers: Modifier[]; key: string }
// type Modifier = 'Mod' | 'Ctrl' | 'Meta' | 'Shift' | 'Alt'
```

上一节的 `HotkeyManager.setHotkeys(commandId, hotkeys: Hotkey[])` 同样要求这个类型。请注意这里的 `modifiers` 是**数组**。如前一节所述，来自 `bakedHotkeys` 的 `modifiers` 是字符串，因此不能将通过 baked data 读取到的当前值直接当作 `Hotkey` 使用，需要转换为数组。而自己定义的推荐快捷键(`CommandDef.recommended`)从一开始就以 `Hotkey` 类型编写，因此不需要这个转换。

### data.json 保存数据
- 各数据分组的开闭状态：每个命令分组对应 1 个。数量与分组数相同。默认值遵循命令定义文件的 `defaultOpen`
- Individual 开闭状态：所有分组共用的 1 个布尔值，而非按分组各自保存。默认值为不显示
- Displaced commands 分组开闭状态：所有分组共用的 1 个布尔值，与 Individual 相同模式。默认值为展开
- Displaced commands 信息：前述 `DisplacedCommand` 的数组

## 显示相关

### 按操作系统区分快捷键芯片的表现形式
Recommended Hotkey / Current Hotkey 的快捷键芯片、Displaced commands 的 Hotkey 列等所有以芯片形式显示快捷键的地方，都会按操作系统区分表现形式。判断时使用 Obsidian 标准 API 的 `Platform.isMacOS`。

| | macOS | Windows / Linux |
| --- | --- | --- |
| 修饰键表示方式 | 符号(`⌘` `⌥` `⌃` `⇧`) | 单词(`Ctrl` `Alt` `Shift` `Win`) |
| 显示顺序 | Mod → Ctrl → Alt → Shift → Meta → 普通按键 | Mod → Ctrl → Alt → Shift → Meta → 普通按键 |
| `Mod` 实际代表的按键 | `⌘` | `Ctrl` |
| 显示时的拼接方式 | 修饰键符号相连，加一个空格后接普通按键 | 修饰键与普通按键之间用 `+` 连接 |
| 示例 | `⌘⇧ K` | `Ctrl+Shift+K` |

- 按键的表示方式在部分操作系统上有所不同。例如方向键在各操作系统上统一以符号显示，但 Backspace / Delete 在 macOS 上显示为符号(`⌫` / `⌦`)，在 Windows / Linux 上则仍显示为单词。
- 与保存为字面字符串 `Mod` 的数据进行比较时，请先做平台解析(转换为 `Meta` 或 `Ctrl`)再比较。
	- `Mod` 仍保持为字面字符串 `Mod`：hotkeys.json，以及你自己定义的 `recommended`
	- `Mod` 已被替换为平台相关的按键字符串：`hotkeyManager.bake()` 生成的 `bakedHotkeys`
	- 需要进行平台解析的场景：冲突检测的按键比较、跳转到快捷键设置页面时的按键筛选导航(后述)、记录到 Displaced commands 等
	- 例如，在冲突检测的按键比较中，不能直接比较 `recommended` 与 `bakedHotkeys`。请使用 `Platform.isMacOS` 等方法，将 `bakedHotkeys` 中的 `Mod` 转换为 `Meta` 或 `Ctrl` 后再比较。
	- 如果疏漏这一步，在涉及 `Mod` 的情况下会检测不到匹配或冲突。
	- 已多次发现只在冲突检测处做了解析、却在其他地方遗漏解析的实现失误。
- 快捷键芯片的实现请使用 `<kbd>` 或 `<span>` 等非锚点元素，如需可点击，请直接在该元素上添加点击处理程序。
	- 如果使用 `<a>` 元素，浏览器 / Obsidian 标准的链接下划线、链接颜色会原样显示出来。
	- [样式定义 (CSS)](/for-developers/hotkey-preset-assistant/uch-example#css) 中的 `.uch-kbd`/`.uch-kbd-link` 正是基于这一前提编写的，并不包含下划线、颜色的重置。

### 快捷键冲突检测
快捷键的冲突状态会在每次画面渲染时实时获取并反映到显示内容中。
1. 每次渲染画面时调用 `hm.bake()`，反映最新状态
2. 从 `bakedIds`/`bakedHotkeys` 构建一次"哪个按键绑定了什么"的反向查找 Map(`hotkeyId → commandId[]`)
3. 用这个 Map，以该命令当前分配的每一个按键(通过 `effectiveHotkeys(commandId)` 辅助函数获取。只是按目标命令 ID 筛选 `bakedIds`/`bakedHotkeys`，是步骤 2 反向 Map 的反方向查询。不限于推荐按键，如有多个则全部包含)各自的 hotkeyId 进行查找。排除自身的命令 ID，以及当前实际未注册的命令(不存在于 `app.commands.commands` 中，例如已禁用插件的残留)之后，才视为"真正的冲突"
4. (仅当冲突对象恰好为 1 个时)为判断 🔵Used / 🟡Used，统计该对方命令**持有的快捷键总数**。与步骤 2 的反向 Map 分开，从 `bakedIds`/`bakedHotkeys` 中按对方命令 ID 取出其持有的快捷键数组，查看其长度。如果是 1 个(仅为当前正在冲突的推荐按键)则为 🟡Used，如果是 2 个以上(还持有其他快捷键)则为 🔵Used

### Status / Action 的判定逻辑 \{#status-action-decision-logic}
利用上述冲突检测的结果，按以下顺序决定命令列表表格的 Status 列以及 Individual 列的按钮(= action)。`action` 会原样用于 Set/Override 的实现(后述)，以及 Apply recommended 按钮批量应用对象的判断(`done`/`none` 不作为对象，只有 `set`/`override` 才是对象)。

1. 未定义推荐快捷键(`recommended === null`)时：
	- 如果当前已分配了某个快捷键，则对该当前快捷键(如有多个则全部)进行冲突检测，有冲突则为 🔴Conflict(模式 1，action: done)，无冲突则为 🟢Custom(action: done)。
	- 未分配时为"—"(action: none)。
2. 已定义推荐快捷键时，判断当前快捷键中是否包含推荐按键本身：
	- 包含(推荐按键已被分配)时：对该推荐按键进行冲突检测，有冲突则为 🔴Conflict(模式 1，action: done)，无冲突则为 ✅Set(action: done)。
	- 不包含时，判断当前是否已分配了(非推荐的)某个快捷键：
		- 已分配时：对该当前快捷键(如有多个则全部)进行冲突检测，有冲突则为 🔴Conflict(模式 1，action: done)，无冲突则为 🟢Custom(action: done)。
		- 未分配时：对推荐按键进行冲突检测，并根据冲突对象的数量分支。2 个以上则为 🔴Conflict(模式 2，action: override)；恰好 1 个则按上一节步骤 4 的判断得出 🔵Used 或 🟡Used(两者 action 均为 override)；0 个则为 🔵Available(action: set)。

### 清理 Displaced 记录
在显示 Displaced commands 列表表格的时刻，进行清理处理，排除那些已经不再是 Displaced 状态的记录。
- 每次渲染画面时，如果 Displaced 记录中的"原命令"(因用户手动操作等)已经重新持有了某个按键，则移除该 Displaced 记录。因为原命令已不再处于"无防备"状态，继续保留该记录已无意义。

### 重新渲染时保持滚动位置
设置页面内的许多操作都会伴随整个画面的重新渲染(从 `containerEl.empty()` 开始重新构建)。如果只是单纯重新渲染，画面会在每次操作时都跳回顶部，因此请在重新渲染前保存 `containerEl.scrollTop`，并在重新构建后写回。

```ts
const scrollTop = containerEl.scrollTop;
containerEl.empty();
// ... 重新构建 ...
containerEl.scrollTop = scrollTop;
```

- **Apply recommended** / **Set** / **Override** / **Restore** 按钮
- 如果是切换标签页等跳转到其他画面的情况，可以将滚动位置重置为 0。
- 即使 Hotkey Preset Assistant 并非设置页面的一部分，而是独占一个单独的页面(例如通过声明式设置 API 注册为专属的 `type: "page"` 条目)，同样需要保持这种滚动位置的维持。"因为没有其他同级内容所以不需要"这种判断是错误的——只要命令数量较多或命令分组较多，页面本身仍可能产生滚动，省略滚动位置的维持会导致每次重新渲染都跳回顶部。

标题的展开 / 收起切换(命令分组标题、Individual 列的标题、Displaced commands 分组标题)采用下一节的方式实现，因此不需要在此处进行整体重新渲染或保存滚动位置。

### 应对展开 / 收起切换时的布局错乱
点击标题进行的显示 / 隐藏切换(展开收起切换)，请区分使用以下 2 种方式。
- 对于希望"整体切换显示 / 隐藏"的地方，如整个分组或整个 Displaced commands 表格，请使用基于 `display: none` 的类(例如 `.uch-hidden`)。
- 对于希望"保持列宽、仅隐藏内容"的地方，如 Individual 列各行的按钮，请使用基于 `visibility: hidden` 的类(例如 `.uch-vis-hidden`)。
- 如果在 Individual 列使用 `display: none`，标题行(`<th>`)会保留，而数据行(`<td>`)会从布局中消失，导致标题与数据的列数错位，表格列发生错乱。

### Individual 列展开/收起状态在多个分组间的同步
Individual 展开/收起状态(如前述 `data.json` 保存数据所示)是所有分组共用的一个布尔值。请确保画面上所有分组的标题与列内容同时展开/收起。
- 如果一个画面中同时显示多个命令分组，点击某个分组的标题时，不仅要切换该分组自身列的显示/隐藏(上述的类切换)，还要更新画面上其他所有分组自身的标题显示(▶ / ▼ 箭头)。
- 如果只改写被点击分组的标题、而忘记更新其他分组，会出现这样的问题：由于引用的是共用的布尔值，列的显示/隐藏本身能正确切换，但只有标题的箭头显示没有更新。由于功能本身看起来并未损坏，这一点很容易被忽略。
- 比起只在点击处理函数中更新当前元素，更可靠的做法是每次都通过 `document.querySelectorAll` 等方式重新获取画面上所有分组的标题元素，统一更新为相同的新值。

## 导航相关

Individual 列的 **Open →** 按钮、命令名 / 快捷键芯片，以及 Displaced commands 的 **Assign** 按钮，都是指向 Obsidian 标准快捷键设置页面的链接。为了让跳转后的快捷键设置页面处于已筛选 / 已搜索的状态，请按以下方式实现。

### 链接到快捷键设置页面(按命令名称搜索)
Command 列的链接、Status 列的冲突命令名称、Displaced commands 的各个链接等：
1. 依次调用 `setting.open()` → `setting.openTabById('hotkeys')`，打开 Hotkeys 标签页
	- 这两者之间不需要延迟，两者都可以同步调用
2. 为等待标签页 DOM 构建完成，用 `window.setTimeout(..., 0)` 延迟 1 个 tick
	- 如果在步骤 1 之后立即同步调用步骤 3 及以后，此时标签页 DOM 尚未构建完成会导致失败
3. 通过 `setValue(commandName)` 在标签页的搜索组件(`searchComponent`)中设置命令名称
4. 像 `search.inputEl?.dispatchEvent(new Event('input'))` 这样，对搜索框(`inputEl`)触发 `input` 事件，使 Obsidian 一侧的筛选生效

### 链接到快捷键设置页面(按按键筛选)
Recommended Hotkey / Current Hotkey 的快捷键芯片、Displaced commands 的 Hotkey 列等：
1. 依次调用 `setting.open()` → `setting.openTabById('hotkeys')`，打开 Hotkeys 标签页
	- 这两者之间不需要延迟，两者都可以同步调用
2. 为等待标签页 DOM 构建完成，用 `window.setTimeout(..., 0)` 延迟 1 个 tick
	- 如果在步骤 1 之后立即同步调用步骤 3 及以后，此时标签页 DOM 尚未构建完成会导致失败
3. 传入 `{ modifiers, key }` 形式的筛选条件。
	- `modifiers` 必须是数组。像 Current Hotkey 的快捷键芯片这类来自 baked data(`bakedHotkeys`)的值，其 `modifiers` 为字符串，传入前请先转换为数组(与前述类型差异需要注意的点相同)。
	- 如果传入的值来自 `CommandDef.recommended`(例如 Recommended Hotkey 的快捷键芯片)，且可能包含字面字符串 `Mod`，请在传入筛选条件之前先按前述方法转换为平台相关的按键。如果忘记转换，点击包含 `Mod` 的推荐按键芯片时筛选条件将无法匹配，筛选也就不会生效。
	- 这个筛选 API 在不同 Obsidian 版本中名称不同，属于私有 API。正如 `HotkeySettingTab` interface 中两个方法都声明为 optional 所示，请不要根据 Obsidian 版本号分支，而应通过检查方法是否存在(feature detection)来区分调用：
		- 如果存在 `tab.setActiveHotkeyFilter` 则调用它(Obsidian 1.13+)
		- 否则调用 `tab.setHotkeyFilter`(Obsidian 1.12)
		- 如果省略存在性检查，请将 manifest.json 的 "minAppVersion" 设为 "1.13.0"。

## 操作相关

### 应用快捷键(Set / Override) \{#applying-a-hotkey}
显示的按钮在 **Set** 与 **Override** 之间不同，但点击后的处理共通如下。(不过 **Set** 的情况下不存在冲突命令，因此实际上会跳过 1、2 步，直接执行 3 以后的步骤)
1. 针对每个发生冲突的命令，仅通过 `setHotkeys` 移除该按键(该命令持有的其他按键保持不变)
2. 针对每个发生冲突的命令，如果移除该按键后其快捷键变为 0 个，则将被移除的信息作为"Displaced"记录到自己插件自身的设置(`data.json`)中。如果已存在相同记录则不再添加。
	- 这里记录的 `hotkey` 应使用该冲突命令实际持有的(来自 baked data 的)快捷键。如果直接使用自己的 `CommandDef.recommended` 的值，当 `recommended` 包含字面字符串 `Mod` 时，解析前的值会原样泄漏到 Displaced commands 表格及后续的导航跳转中。
3. 使用自己命令的完整 ID(如指定了 `CommandDef.fullId` 则使用它，否则使用 `${PLUGIN_ID}:${CommandDef.id}`)，将推荐按键追加到其现有的按键数组中(不删除现有按键，是追加而非替换)
4. 调用 `hm.bake()` 使更新生效
5. 调用 `hm.save()` 使更新持久化(写入 hotkeys.json)
6. 调用 `saveSettings()` 使自己插件的数据持久化(写入 data.json)
7. 重新渲染画面

### 批量应用(Apply recommended)
各分组的 **Apply recommended** 按钮，会把上述应用快捷键的步骤，一次性地对该分组内的多个命令执行。
1. 对象仅限于该分组内、经 Status / Action 判定逻辑算出 action 为 `set` 或 `override` 的命令(`done` / `none` 的行不作为对象)
2. 针对每个目标命令，依次执行上述"应用快捷键(Set / Override)"的步骤 1〜4
3. 请注意，在一次批量应用处理中，可能有多个命令共享同一个冲突对象。
	- 如果将步骤 5〜7 的"`hm.save()` → `saveSettings()` → 重新渲染画面"优化为只在最后统一执行一次，请确认每个命令的冲突检测(`effectiveHotkeys` 等)是否看到的是最新状态。需要看到的是经 `hm.bake()` 反映了先前已处理命令所做变更后的状态。
	- 例如，如果每处理一个命令却不调用 `bake()`，后续处理时就会读取旧的缓存，把先前已处理命令从冲突对象那里夺走的按键，当作对方仍然持有，从而可能错误地破坏冲突对象的快捷键(例如重新添加一个其实已被夺走的按键)，或漏记 Displaced。
4. 所有目标命令处理完毕后，执行 `hm.save()` → `saveSettings()` → 重新渲染画面

### Restore
1. 根据 `byCommandId` 组装出自己的完整 ID(`${PLUGIN_ID}:${byCommandId}`)，仅从该命令的按键数组中移除对应的按键(`hotkey`)(该命令持有的其他按键保持不变)
2. 将该按键追加到 `fullId`(已是完整形式)对应命令的现有按键数组中(是追加而非替换)
3. 从数组中移除这条 Displaced 记录
4. `hm.bake()` → `hm.save()` → `saveSettings()` → 重新渲染画面
