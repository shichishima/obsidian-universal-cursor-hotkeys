---
sidebar_position: 3
title: Hotkey Preset Assistant — Implementation steps
sidebar_label: 实现步骤
description: 在自己的插件中实现 Hotkey Preset Assistant 的步骤
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 实现步骤

预期按以下顺序进行实现。每个标题都按需要实现的功能单位进行了归类。

## 1. 创建命令定义文件并数组化
解析自己插件的 `addCommand()` 定义，补充缺失的信息，最终生成 `CommandDef` 数组
- 将命令列表输出为 YAML
	- 提取逻辑的实现由各自准备。期望的格式请参见内部架构页面的"准备命令定义文件"
	- 如果插件在安装时设置了默认快捷键，也许可以将其记作 `recommended`。但如果 1 个命令设置了多个默认快捷键，提取逻辑一侧不要自动决定选哪一个作为 `recommended`，而是让 `recommended` 保持为空输出，在下一步"手动调整"中由人来选择其中一个
- 手动调整输出结果
	- 这里设想由人出于明确意图进行调整
	- 对象包括分组(`block`)、显示顺序、标题名称、开闭状态初始值(`defaultOpen`)、`recommended`(推荐快捷键)
	- 如果要纳入自己插件未拥有的其他命令，也要考虑 `fullId` 覆盖
- **如果实现者是 AI Agent，请在此处暂停作业。**
	- 请先展示生成的 YAML，获得人类明确的批准后再进入下一步。不要仅凭自己的判断就继续推进。

## 2. 声明最低限度必要方法的类型
为了访问 `app.hotkeyManager`，将以下至少需要的方法的类型声明为 interface
- `bake`
- `bakedIds`
- `bakedHotkeys`
- `setHotkeys`
- `save`

## 3. 准备快捷键芯片显示函数
准备一个按操作系统区分快捷键显示格式的函数。
- 通过 `Platform.isMacOS` 判断，区分修饰键的符号 / 单词、拼接方式，以及按键本体的表示方式。
- 保存格式(如 `Mod`)不受此转换影响，比较处理时按字符串原样处理即可

## 4. 准备计算当前快捷键状态
每次打开设置页面或重新渲染时执行以下处理
- `hm.bake()`
- 构建反向查找 Map(`hotkeyId → commandId[]`)
- 准备一个辅助函数「`effectiveHotkeys(commandId)`」，返回指定命令当前持有的全部快捷键
	- 只是按目标命令 ID 筛选 `bakedIds`/`bakedHotkeys`
	- 是步骤 2 反向 Map 的反方向查询

## 5. 冲突检测逻辑
针对每个命令，在反向 Map 中查找其当前分配的按键，确定冲突对象
- 不限于推荐按键，如有多个则全部包含
- 排除自身以及已经注销的命令
- 如果冲突对象恰好为 1 个，还需统计该对方持有的快捷键总数
	- 判断 🔵Used / 🟡Used 时需要用到

## 6. Status 列与按钮的判定逻辑
基于上述结果，实现决定 Status 列以及 Individual 按钮(action: set / override / done / none)的逻辑(参见内部架构页面中的判定逻辑)

## 7. 实现链接到快捷键设置页面
实现跳转到 Obsidian 标准快捷键设置页面(同时按命令名称 / 按键进行筛选搜索)。
- `app.setting.open()`
- `openTabById('hotkeys')`
- 命令名称的情况下对搜索框 `setValue` + 触发 `input` 事件；按键的情况下使用按版本分支的 `setActiveHotkeyFilter`/`setHotkeyFilter`

## 8. 实现 Set / Override 处理
实现快捷键设置本身，以及 Set 按钮、Override 按钮的处理
- (仅 Override)从冲突对象那里剥夺按键
- (仅 Override)作为 Displaced 记录保存
	- `DisplacedCommand`: `fullId`/`commandName`/`hotkey`/`byCommandId`/`byCommandName`
	- 检查重复
- 为自己的命令追加推荐按键
- `save()`
- `bake()`
- 保存自己的设置
- 重新渲染

## 9. Displaced commands 列表 UI
准备 Displaced commands 列表的 UI
- 表格显示
- 实现 Assign 按钮(跳转到标准快捷键页面)
- 实现 Restore 按钮(从夺走一方移除按键，归还给原命令)
- 每次渲染画面时加入清理处理
	- 如果原命令已经持有其他按键，则移除该 Displaced 记录

## 10. 应用样式(CSS)
外观并非本规格强制要求，但使用与其他插件相同的表现方式，可以让用户在任何插件中都能识别出同样的模式。
- 如需参考，请使用实例示例页面的 [样式定义 (CSS)](/for-developers/hotkey-preset-assistant/uch-example#css) 中介绍的 `styles.css`。
- 如果 AI Agent 通过 WebFetch 等页面摘要工具引用该文件，可能会因工具自身的引用字数限制而无法获取准确的 CSS 数值。请用 `curl`/`wget` 等工具将文件直接下载到本地，再作为本地文件读取。

## 11. 功能验证
实现完成后，重现以下"条件"，确认 Status 列、Individual 按钮的显示与"期待结果"一致。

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
| Command P | (对象外) | `Mod+Shift+Z` |
| Command Q | (对象外) | `Ctrl+Alt+Q` |
| Command R | (对象外) | `Ctrl+Alt+R` |

其中，以下快捷键被跨多个命令分配。测试时请按此设置冲突状态，并确保其他按键不产生冲突。

| 快捷键 | 命令分配(冲突状态) |
| --- | --- |
| `Alt+ArrowUp` | Command D、Command L 两者都持有 |
| `Mod+Shift+Z` | Command O、Command P 两者都持有 |
| `Ctrl+Alt+Q` | Command J、Command Q 两者都持有 |
| `Ctrl+Alt+R` | Command K、Command R 两者都持有 |

### 预期结果
在上述条件下，Command A〜K(自己插件提供的 11 个)应显示的 Status 与 Individual 按钮如下。Command L〜R 不会显示在自己插件的列表表格中，因此不属于确认对象。

| Command | Status | Individual 按钮 |
| --- | --- | --- |
| Command A | — | Open → |
| Command B | 🟢Custom | Open → |
| Command C | ✅Set | Open → |
| Command D | 🔴Conflict(Command L) | Open → |
| Command E | 🟢Custom | Open → |
| Command F | 🔵Available | Set |
| Command G | 🟡Used(Command M) | Override |
| Command H | 🔵Used(Command N) | Override |
| Command I | 🔴Conflict(Command O, Command P) | Override |
| Command J | 🔴Conflict(Command Q) | Open → |
| Command K | 🔴Conflict(Command R) | Open → |

Command J 是推荐快捷键未定义状态下发生冲突的示例，Command K 是分配了与推荐快捷键不同的按键而发生冲突的示例，两者均为 🔴Conflict(模式 1)。

另外，步骤 5 的冲突检测逻辑，也可以使用模拟上述相同 Command A〜R 共 18 个命令状态的虚拟 baked data 编写单元测试来验证，这样即使不实际加载到 Obsidian 中也能机械地确认。

### 确认 UI 文案
即使不在真实的 Obsidian 中运行，仅通过将实现代码中的字面字符串与本规格([界面规格](/for-developers/hotkey-preset-assistant/user-facing-spec))的记载进行比对，也能发现一些遗漏。请在实现代码中搜索以下内容，确认各处均确实存在。

**命令列表表格**
- 列标题：`Command` / `Recommended Hotkey` / `Current Hotkey` / `Status` / `Individual`(含 ▶/▼ 前缀)
- 按钮文字：`Apply recommended` / `Set` / `Override` / `Open →`
- Status 列：`✅Set` / `🟢Custom` / `🔵Available` / `🔵Used(命令名称)` / `🟡Used(命令名称)` / `🔴Conflict(命令名称)` / `—`
	- 括号本身也是规格强制要求的，不仅仅是表情符号+标签前缀——这是一个不止发生过一次的真实疏漏：把 `🟡Used(命令名称)` 写成了用冒号分隔的 `🟡Used: 命令名称`。

**Displaced commands 列表表格**
- 列标题：`Command` / `Assign` / `Hotkey` / `Displaced by` / `Restore`
	- 按钮列的标题文字也属于确认对象。实际发生过这样的遗漏：按钮自身的标签是正确的，但对应列标题一侧却忘记设置 text。
- 空状态文字：`No displaced commands.`

逐一确认每个创建元素的行(如列标题用的 `<th>`、按钮用的 `<button>` 等)是否真的设置了 text，是最可靠的做法。
