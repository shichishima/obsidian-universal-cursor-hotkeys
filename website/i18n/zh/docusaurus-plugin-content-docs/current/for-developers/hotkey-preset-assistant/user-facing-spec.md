---
sidebar_position: 1
title: Hotkey Preset Assistant — User-facing spec
sidebar_label: 界面规格
description: 设置页面的界面构成、Status 显示、Displaced commands 表格规格
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — 界面规格

本页面中的表格结构、Status 文字、按钮文字、表情符号是本规格的推荐表现方式。其他插件如果也使用相同的表现方式，用户便能在任何插件中识别出同样的模式。你也可以改用自己的表现方式，但请注意这可能会让用户感到困惑。

## 概述
Hotkey Preset Assistant 由 2 种分组 (block) 构成。下图是 Universal Cursor Hotkeys 设置页面(For everyone 标签页)中的示例。实际使用时，Command 列会列出你自己插件的命令。

- 命令分组(1 个以上，可设置多个)
	- 由"可展开收起的标题"、"**Apply recommended** 按钮"、"命令列表表格"构成。
	- 对应下图中的 "Add cursor" 分组。
- Displaced commands 分组(1 个)
	- 由"可展开收起的标题"、"Displaced commands 列表表格"构成。
	- 下图中因为没有需要显示的命令，所以是空表格。

![](/img/hotkey-preset-assistant/HPA-before.png)

点击 **Apply recommended** 按钮后会变成这样：
- Add cursor below / Add cursor above 这两个命令都设置好了推荐快捷键。
- 第 2 行，`command` + ↑ 键原本分配给了 Move line up 命令，点击 **Apply recommended** 按钮后被 Add cursor above 命令覆盖。
- 由于所有推荐快捷键都已设置完毕，**Apply recommended** 按钮变为 disabled。
- 被覆盖的那个命令(原本设置的 Move line up 命令)被转移到了 Displaced commands 中。

![](/img/hotkey-preset-assistant/HPA-after.png)

## 命令分组
可以对命令进行分组，并设置多个分组。分组方式与显示顺序可以在插件一侧指定，因此比 Obsidian 标准快捷键设置页面更便于用户理解。

多个分组并存的示例，请参见 Universal Cursor Hotkeys 设置页面的 macOS (Emacs) Style 标签页。

### 命令分组标题
点击标题可切换命令列表表格的显示 / 隐藏。每个命令分组都可以单独展开 / 收起，各自的状态会持久化保存到 `data.json` 中。
初始状态(安装后)为展开状态。(不过，对于用户而言重要度较低的信息所在的分组，也不妨刻意将其默认设为折叠状态。例如 Universal Cursor Hotkeys 的 Table structure 分组。)

### **Apply recommended** 按钮
如果命令分组内的命令设置了推荐快捷键，则会在标题旁显示 **Apply recommended** 按钮。当所有推荐快捷键都已设置完毕(即所有 Individual 列都变为 **Open →** 按钮)时，该按钮会变为 disabled。
如果一个推荐快捷键都没有设置，则不会显示该按钮本身。

#### 点击后的行为
针对分组内的每个命令：
- 对于 Individual 列按钮为 **Set** 或 **Override** 的命令，分别执行该按钮对应的全部处理。
	- 对应 Status 列为 🔵Available / 🔵Used / 🟡Used / 🔴Conflict(模式 2)的情况。
- 对于 Individual 列按钮为 **Open →** 的命令，不做任何处理。
	- 对应 Status 列为 ✅Set / 🟢Custom / 🔴Conflict(模式 1) / — 的情况。

### 命令列表表格
在表格中列出分组内各命令，表格包含以下列。

| 列 | 显示内容 / 点击后的行为 |
| --- | --- |
| **Command** | (链接)<br/>显示插件提供的命令名称(即 Obsidian 标准快捷键设置页面中显示的名称)。<br/>链接目标为以该命令名称筛选的 Obsidian 标准快捷键设置页面。 |
| **Recommended Hotkey** | (快捷键芯片，有时为文本)<br/>显示插件定义的推荐快捷键。快捷键芯片本身是一个按钮，点击后会跳转到以该按键筛选的 Obsidian 标准快捷键设置页面。<br/>如果没有定义推荐快捷键，则不显示按钮或链接，而是显示 "—"。 |
| **Current Hotkey** | (快捷键芯片，有时为文本)<br/>显示用户环境中当前分配的快捷键。如果有多个，部分会被省略显示(见下文)。<br/>如果没有分配快捷键，则显示 "—"。<br/>按钮 / 链接的行为与 **Recommended Hotkey** 列相同。 |
| **Status** | (文本，有时为链接)<br/>显示该命令当前的快捷键分配状态(见下文)。 |
| **▶Individual** | (按钮)<br/>显示用于单独确认 / 调整各个命令的操作按钮(见下文)。<br/><br/>为了引导用户使用 **Apply recommended** 进行批量设置，默认不显示(▶Individual)。每次点击标题会在显示(▼Individual)与不显示之间切换。该显示状态在整个插件范围内共用，并持久化保存到 `data.json` 中。 |

#### Current Hotkey 列
显示各命令当前分配的快捷键。由于分配了多个快捷键时画面上可能显示不下，因此按以下规则限制显示：
- 最多显示 2 个快捷键芯片。
	- 如果推荐快捷键已被分配，则优先包含该芯片。
	- 另一个要显示的快捷键芯片可以是任意已分配的快捷键，没有固定规则规定选哪一个。
	- 第 3 个及以后的快捷键不会单独显示，而是合并为一个 "+N more" 链接。与快捷键芯片的链接不同，该链接会跳转到以命令名称筛选的快捷键设置页面，在该标准快捷键设置页面中可以看到所有已分配的快捷键。
- 如果没有分配任何快捷键(0 个)，则显示短横线 "—"。

#### Status 列
显示各命令的快捷键设置状态 / 冲突状态。

| Status | 条件 | Individual 按钮 |
| --- | --- | --- |
| ✅Set | 该命令已分配了推荐快捷键，且该推荐快捷键没有冲突 | Open → |
| 🟢Custom | 该命令分配了非推荐的快捷键，且该快捷键没有冲突<br/>(该命令没有定义推荐快捷键时同样适用) | Open → |
| 🔵Available | 该命令未分配快捷键，且其推荐快捷键也未被其他任何命令使用 | Set |
| 🔵Used: 命令名称 | 该命令未分配快捷键；其推荐快捷键已分配给另一个命令，且该"另一个命令"分配了多个快捷键<br/>Status 列中的"命令名称"部分显示该"另一个命令"的名称 | Override |
| 🟡Used: 命令名称 | 该命令未分配快捷键；其推荐快捷键已分配给另一个命令，且该"另一个命令"仅分配了这一个推荐快捷键<br/>Status 列中的"命令名称"部分显示该"另一个命令"的名称 | Override |
| 🔴Conflict: 命令名称 | 冲突状态(模式 1)<br/>无论该命令是否定义了推荐快捷键，只要该命令分配的快捷键(一个或多个)同时也分配给了另一个命令<br/>Status 列中的"命令名称"部分列出该"另一个命令"的名称(多个时以逗号分隔) | Open → |
| 🔴Conflict: 命令名称 | 冲突状态(模式 2)<br/>该命令未分配快捷键，且其推荐快捷键被分配给了多个其他命令<br/>Status 列中的"命令名称"部分列出这些"其他命令"的名称(以逗号分隔) | Override |
| — | 没有推荐快捷键，且该命令也未分配快捷键时显示 "—" | Open → |

🔵Used / 🟡Used / 🔴Conflict 中的"命令名称"部分，是链接到以该命令名称筛选的 Obsidian 标准快捷键设置页面的链接。

#### Individual 列

当表格标题的 ▶Individual 处于展开状态时，各命令行会显示操作按钮。这样便可以针对单个命令进行快捷键分配或状态确认，而不必通过 **Apply recommended** 按钮进行分组批量设置。
根据当前的快捷键分配状态，会显示以下 3 种按钮之一，用于执行分配或确认状态。

| Individual 操作按钮 | 点击后的行为 |
| --- | --- |
| **Set** | 为该行的命令分配推荐快捷键。 |
| **Override** | 推荐快捷键当前被分配给了一个或多个其他命令。会执行以下 3 项处理：<br/>- 从所有"其他命令"中移除推荐快捷键<br/>- 如果(各自的)"其他命令"因此变为 0 个快捷键，则将该"其他命令"登记到 Displaced commands 中<br/>- 为该行的命令分配推荐快捷键 |
| **Open →** | 跳转到以该行命令名称筛选的 Obsidian 标准快捷键设置页面。 |

## Displaced commands 分组

### 概念
Displaced command 是指原本分配的唯一快捷键，因应用推荐快捷键而失去的命令。

- (Key A) 某个快捷键
- (Command X) 某个命令(可以是标准命令、其他插件的命令，也可以是自己插件的命令)
- (Command Y) 自己插件的命令

假设存在以上三者，当：

- 原本是 (Command X) ← (Key A) 这样的分配，
- 变更为 (Command Y) ← (Key A) 之后，

就视为 (Command Y) 从 (Command X) 那里夺走了 (Key A)，并这样描述：

> (Command X) 原本绑定着 (Key A)，之后被 (Command Y) 夺走(Displaced)。

> (Command X) was originally bound to (Key A), before being displaced by (Command Y).

下方的 Displaced commands 列表表格，就是用表格形式表现这段描述。

### Displaced commands 标题
点击标题可切换该分组的显示 / 隐藏。展开 / 收起状态会持久化保存到 `data.json` 中。
初始状态(安装后)为展开状态。

### Displaced commands 列表表格
在表格中列出 Displaced command，表格包含以下列。每个 Displaced command(即 Command 列中的命令)，会在显示该列表表格的时刻检查是否已分配快捷键。
如果已分配了快捷键，说明它已经不再是 Displaced 状态，因此会从记录用数组中移除，不再显示在列表表格中。这种情况会在通过 **Assign** 按钮、**Restore** 按钮，或标准快捷键设置页面为 Command 列的命令分配了快捷键时发生。

另外，如果一个 Displaced command 都没有，则会像本页开头的截图那样显示空表格。(表格结构保持不变，仅显示一行"No displaced commands."）

| 列 | 显示内容<br/>(均只是显示记录用数组本身的内容) | 点击后的行为 |
| --- | --- | --- |
| **Command** | (链接) 因应用推荐快捷键而失去快捷键的命令名称 | 跳转到以该命令名称筛选的 Obsidian 标准快捷键设置页面 |
| **Assign** | (**Assign** 按钮) | 同上 |
| **Hotkey** | (链接) 因应用推荐快捷键而失去的快捷键 | 跳转到以该按键筛选的 Obsidian 标准快捷键设置页面 |
| **Displaced by** | (链接) 导致 Command 列的命令被归入「Displaced commands」的原因，即自己插件的那个命令名称 | 跳转到以该命令名称筛选的 Obsidian 标准快捷键设置页面 |
| **Restore** | (**Restore** 按钮) | 当前状态是"Displaced by 的命令 → Hotkey 按键"，点击后会将其还原为<br/>"Command 的命令 → Hotkey 按键"<br/>"Displaced by 的命令 → 解除分配"，<br/>也就是恢复到 Hotkey 被夺走之前的原始状态 |
