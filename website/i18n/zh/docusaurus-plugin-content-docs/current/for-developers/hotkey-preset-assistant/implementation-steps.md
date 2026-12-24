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
实现完成后，请按照[验证](/for-developers/hotkey-preset-assistant/verification)页面中的步骤进行确认。
