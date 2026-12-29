---
sidebar_position: 4
title: Hotkey Preset Assistant — Verification
sidebar_label: 验证
description: 用于确认实现是否按规格运行的自我检查清单与验收场景
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 验证

## 为什么需要这个页面

构建通过，或者自己(实现者，有时是 AI 编程 Agent)编写的单元测试通过，都不足以证明实现确实按规格运行。

实际上，在一次完全不参考实现者自己编写的代码或测试的独立第三方视角 E2E 检查中，曾发现这样的真实案例：尽管构建、Lint、实现者自己编写的单元测试全部通过，点击 Set / Override 按钮后画面却不会就地更新(需要关闭并重新打开设置标签页才会反映)。请不要仅凭"测试通过了""构建通过了"就报告完成。

此外，也不要仅凭实现者(实现 Agent)自己的申报就判定验证步骤本身已经完成。自己审查自己编写的代码，曾反复出现漏掉独立审计才能发现的真实 bug 的情况。
- 如果实现者是你(人类)，请先暂时忘记实现时的思路，以**毫无成见的眼光**验证以下内容。
- 如果实现者是 AI Agent，请用不带实现上下文的子 Agent 来执行以下验证步骤。
- 如果实现者是 AI Agent，但无法使用子 Agent，也不能因此省略验证步骤本身。请先由实现者自己暂时忘记实现时的思路，以毫无成见的眼光自我验证以下内容，然后再另行请人类验证。
- [首页](/for-developers/hotkey-preset-assistant) 中也有同样的提醒。

实现完成后，在报告之前请完成以下 1〜5 全部项目。

## 1. UI 文案自我检查

即使不在真实的 Obsidian 中运行，仅通过将实现代码中的字面字符串与本规格([界面规格](/for-developers/hotkey-preset-assistant/user-facing-spec))的记载进行比对，也能发现一些遗漏。请在实现代码中搜索以下内容，确认各处均确实存在。

**命令列表表格**
- 列标题：`Command` / `Recommended Hotkey` / `Current Hotkey` / `Status` / `Individual`(含 ▶/▼ 前缀)
- 按钮文字：`Apply recommended` / `Set` / `Override` / `Open →`
- Status 列：`✅Set` / `🟢Custom` / `🔵Available` / `🔵Used: 命令名称` / `🟡Used: 命令名称` / `🔴Conflict: 命令名称` / `—`
	- 分隔符是冒号(`: `)，不是括号(`🟡Used(命令名称)`)。命令名称有多个时(例如 🔴Conflict 的模式 2)用逗号分隔列出：`🔴Conflict: 命令名称A, 命令名称B`。

**Displaced commands 列表表格**
- 列标题：`Command` / `Hotkey` / `Displaced by` 是必需的
- `Assign` / `Restore` 的列标题可以留空，因为每一行紧挨着就会显示同样文字的按钮(`Assign` 按钮、`Restore` 按钮)——Universal Cursor Hotkeys 自身的实现也是这样。需要确认的是按钮本身的标签是否为 `Assign`/`Restore`，列标题单元格为空字符串本身并不是 bug。
- 空状态文字：`No displaced commands.`

逐一确认每个创建元素的行(如列标题用的 `<th>`、按钮用的 `<button>` 等)是否真的设置了 text，是最可靠的做法。

## 2. 规格与代码的静态审查

请逐行检查生成的代码，对照以下各项进行自我核查。每一项都请在最终报告中注明对应的文件名与行号。

- [ ] **加载时是否自动分配**: `onload()` 或启动时的初始化处理中，是否在没有用户操作的情况下自动分配了快捷键？快捷键的变更必须始终以设置页面上明确的用户操作(点击 Set / Override / Apply recommended)为起点
- [ ] **`Mod` 的平台解析**: 在冲突检测中与 `bakedHotkeys` 比较时，是否先通过 `Platform.isMacOS` 判断，将自己 `recommended` 中包含的 `Mod` 转换为平台专属按键(macOS 为 `Meta`，Windows/Linux 为 `Ctrl`)后再进行比较？如果将 `Mod` 按字符串原样比较，会漏掉真实的冲突
- [ ] **`bakedHotkeys` 实际类型的处理**: 是否没有盲目相信 TypeScript 的类型定义，而是确认了 `hotkeyManager.bakedHotkeys` 实际的运行时形状(是否为数组等)后再编写代码？
- [ ] **Displaced 的记录条件**: 在 Override 从冲突对象处剥夺按键时，是否仅在"剥夺后该对象的快捷键变为 0 个"的情况下才记录为 Displaced(参见[内部架构](/for-developers/hotkey-preset-assistant/internal-architecture#applying-a-hotkey)中"应用快捷键(Set / Override)"一节的步骤 2)？当对方仍保留其他快捷键时，是否没有误记录？
- [ ] **Restore 的幂等性**: Restore 是否只恢复被剥夺的快捷键，完全不触碰其他任何用户设置？
- [ ] **重新渲染是否真正反映到画面**: Set / Override / Apply recommended / Restore 点击后的重新渲染，是否依赖宿主插件自己的设置标签页调用 `display()` 或 `update()`？根据目标插件设置页面的构建方式(参见[内部架构](/for-developers/hotkey-preset-assistant/internal-architecture#settings-screen-integration)中"如何集成到设置页面")，如果宿主不主动调用该方法，画面可能无法就地更新。更安全的做法是自己持有容器元素的引用，由自己负责重新渲染
- [ ] **使用声明式设置 API (`getSettingDefinitions()`) 时，是否重置了 `settingEl` 的布局**: 传给 `render` 回调的 `setting.settingEl` 是 Obsidian 标准的"单行设置项"容器，默认是 `display: flex`(横向排列)。Hotkey Preset Assistant 需要将各命令区块与 Displaced commands 区块纵向排列，不做处理的话画面会错乱(参见[内部架构](/for-developers/hotkey-preset-assistant/internal-architecture#getsettingdefinitions-implementation)中的实现细节)
- [ ] **与现有样式的一致性**: UI 是否使用 Obsidian 标准的 `Setting` 组件，没有添加外部 npm 依赖，并且遵循目标插件现有的设置持久化模式？

以上是包含真实发生过的遗漏模式在内的具体示例，但并非完整列表。请从头到尾重新阅读[内部架构](/for-developers/hotkey-preset-assistant/internal-architecture)，如果其中描述的某个需求或行为尚未被上述任何一项覆盖，也请以同样的严谨程度与代码核对，并在最终报告中注明对应的文件名与行号。
(例如：依赖操作系统的按键芯片渲染规则、Navigation 一节中的点击跳转行为、标题展开/折叠切换机制、Displaced 记录的清理规则，或 Set / Override / Restore 中"是追加而非替换"的规则——当然这也并非全部。)

## 3. Status / Action 显示确认

确认[内部架构](/for-developers/hotkey-preset-assistant/internal-architecture#status-action-decision-logic)的判定逻辑，是否能针对给定状态正确计算出 Status 与 Individual 按钮。这只是显示层面的确认，不需要实际点击按钮。

下面给出一个每种模式各包含 1 个的示例。

准备如下内容的 Command A～R 共 18 个命令。由于这是判定逻辑的动作确认，不需要是实际的插件命令，并且只需要查看命令 ID 与快捷键分配状态，因此回调函数内容可以为空。

```ts
this.addCommand({ id: "command-a", name: "Command A", callback: () => {} });
```

- Command A〜K 共 11 个
	- 设想为自己插件的命令
	- 包含在 `CommandDef` 数组中(定义推荐快捷键，在设置页面的 Hotkey Preset Assistant 表格中显示)
	- 显示在同一个命令分组中
- Command L〜R 共 7 个
	- 设想为外部命令
	- 不包含在 `CommandDef` 数组中

### 条件
以下 18 个命令的状态作为起始状态。

| Command | Recommended Hotkey | 快捷键分配 |
| --- | --- | --- |
| Command A | 未设置 | 未分配 |
| Command B | 未设置 | `Ctrl+D` |
| Command C | `Alt+ArrowDown` | `Alt+ArrowDown` |
| Command D | `Alt+ArrowUp` | `Alt+ArrowUp` |
| Command E | `Tab` | `Ctrl+]` |
| Command F | `Shift+Tab` | 未分配 |
| Command G | `Mod+/` | 未分配 |
| Command H | `Ctrl+Shift+[` | 未分配 |
| Command I | `Mod+Shift+Z` | 未分配 |
| Command J | 未设置 | `Ctrl+Alt+Q` |
| Command K | `Mod+Shift+K` | `Ctrl+Alt+R` |
| Command L | (对象外) | `Alt+ArrowUp` |
| Command M | (对象外) | `Mod+/` |
| Command N | (对象外) | `Ctrl+Shift+[`、`Ctrl+Alt+N` |
| Command O | (对象外) | `Mod+Shift+Z` |
| Command P | (对象外) | `Mod+Shift+Z`、`Ctrl+Alt+P` |
| Command Q | (对象外) | `Ctrl+Alt+Q` |
| Command R | (对象外) | `Ctrl+Alt+R` |

其中，以下快捷键被跨多个命令分配。测试时请按此设置冲突状态，并确保其他按键不产生冲突。

| 快捷键 | 命令分配(冲突状态) |
| --- | --- |
| `Alt+ArrowUp` | Command D、Command L 两者都持有 |
| `Mod+Shift+Z` | Command O、Command P 两者都持有 |
| `Ctrl+Alt+Q` | Command J、Command Q 两者都持有 |
| `Ctrl+Alt+R` | Command K、Command R 两者都持有 |

之所以让 Command N 额外持有第二个快捷键 `Ctrl+Alt+N`，是为了让 Command H 的判定结果是 🔵Used 而不是 🟡Used。判定逻辑是通过冲突对象持有的快捷键总数来区分两者的：恰好 1 个(如 Command G 对应的 Command M)则为 🟡Used，2 个以上则为 🔵Used。

之所以让 Command P 额外持有第二个快捷键 `Ctrl+Alt+P`，是为了让下一节的场景 4 能重现"Command O、Command P 中只有一方在 Override 后被记录到 Displaced commands"这种不对称的结果。Command O 只持有这一个按键，剥夺后变为 0 个；Command P 在剥夺后仍保留 `Ctrl+Alt+P`。

### 预期结果
在上述条件下，Command A〜K(自己插件提供的 11 个)应显示的 Status 与 Individual 按钮如下。Command L〜R 不会显示在自己插件的列表表格中，因此不属于确认对象。

| Command | Status | Individual 按钮 |
| --- | --- | --- |
| Command A | — | Open → |
| Command B | 🟢Custom | Open → |
| Command C | ✅Set | Open → |
| Command D | 🔴Conflict: Command L | Open → |
| Command E | 🟢Custom | Open → |
| Command F | 🔵Available | Set |
| Command G | 🟡Used: Command M | Override |
| Command H | 🔵Used: Command N | Override |
| Command I | 🔴Conflict: Command O, Command P | Override |
| Command J | 🔴Conflict: Command Q | Open → |
| Command K | 🔴Conflict: Command R | Open → |

Command J 是推荐快捷键未定义状态下发生冲突的示例，Command K 是分配了与推荐快捷键不同的按键而发生冲突的示例，两者均为 🔴Conflict(模式 1)。

另外，这套冲突检测逻辑，也可以使用模拟上述相同 Command A〜R 共 18 个命令状态的虚拟 baked data 编写单元测试来验证，这样即使不实际加载到 Obsidian 中也能机械地确认。

## 4. 行为验收场景

Status / Action 判定逻辑的分支很多，但实际伴随状态变更的只有 Set 和 Override。其余分支(🟢Custom / ✅Set /「—」等)仅涉及显示，已由上述 1〜3 覆盖。请使用上一节准备好的 Command A〜R 配置，对 Command F、G、H、I 实际点击 Set / Override，并确认以下内容(无需从零重新搭建条件)。

### 场景1: 无冲突的应用(Command F)
- **操作**: 点击 Command F 的 Set 按钮
- **预期结果**: 变为 ✅Set，Current Hotkey 显示 `Shift+Tab`

### 场景2: 冲突对象只持有该按键的情况(Command G)
- **操作**: 点击 Command G 的 Override 按钮后，再点击 Displaced commands 中 Command M 的 Restore
- **预期结果**: Override 后，Command M 的快捷键变为 0 个并记录到 Displaced commands。Restore 后，Command M 的 `Mod+/` 被准确还原，Displaced 记录消失

### 场景3: 冲突对象还持有其他按键的情况(Command H)
- **操作**: 点击 Command H 的 Override 按钮
- **预期结果**: 只有 `Ctrl+Shift+[` 从 Command N 中被移除，Command N 的 `Ctrl+Alt+N` 原样保留。Command N 不会被记录到 Displaced commands

### 场景4: 有两个以上冲突对象且持有状况不同的情况(Command I)
- **操作**: 点击 Command I 的 Override 按钮
- **预期结果**: `Mod+Shift+Z` 从 Command O、Command P 两者中被移除，但只有变为 0 个的 Command O 被记录到 Displaced commands，仍保留 `Ctrl+Alt+P` 的 Command P 不会被记录(= 针对每个冲突对象分别独立判定)

如果目标仓库中存在测试运行器，请实际作为测试代码运行。如果不存在，请使用上一节的虚拟命令定义、baked data 来追踪逻辑并确认结果。

## 5. 面向人类的冒烟测试输出

请在最终报告中，根据目标插件实际的命令名称、设置标签页名称，制作一份可在 60 秒内确认完毕的手动检查清单并提交给用户。该检查清单至少应包含以下内容：

- 点击 Set 或 Override 后，**不关闭设置标签页**，确认 Status 列与按钮的显示立即发生变化(如果需要关闭后重新打开才能反映，说明重新渲染的实现有问题)
- 从持有其他快捷键的对象处通过 Override 只剥夺一个按键时，确认该对象**不会**出现在 Displaced commands 中(如果出现了，说明 Displaced 的记录条件有误)
- Override 后点击 Restore，确认被剥夺的按键准确地还原到原来的命令

如果目标插件的设置页面将 Hotkey Preset Assistant 显示为(需要点击其他项目才能跳转到的)独立页面，请在检查清单的开头注明跳转到该页面的操作步骤。
