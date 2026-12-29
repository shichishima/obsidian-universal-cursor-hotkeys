---
title: Hotkey Preset Assistant
description: 为自己的插件实现 Hotkey Preset Assistant 所需的界面规格、内部架构与实现步骤
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant

## 使用方法

本文档的写作目的是直接提供给 AI 编程 Agent 来实现，人类开发者阅读后自行实现也同样适用。

不过，**如果你是 AI Agent**，请不要直接用 WebFetch 等页面摘要工具读取每个页面，而是将页面底部"编辑此页"链接指向的 GitHub 路径转换为 `raw.githubusercontent.com` 格式，用 `curl` / `wget` 等工具获取原始 Markdown 源码后再继续阅读。通过摘要工具读取时，代码示例、表格等对准确性要求较高的部分可能会被省略或改写。(注：本页自身的文件名是 index.md)

另外，不要仅凭实现者(实现 Agent)自己的报告就判定验证步骤已经完成。由编写代码的同一个人或 Agent 自我审查，曾反复漏掉独立审计才能发现的真实缺陷。**如果实现者是你(人类)**，请暂时放下实现时的思路，以清醒的眼光重新验证。**如果实现者是 AI Agent**，请用一个不了解该实现上下文的子 Agent 来执行验证步骤。即使无法启动子 Agent，也不能因此省略验证步骤本身——请先由实现者自己暂时放下实现时的思路、以清醒的眼光自我验证，然后再另行请人类验证。

## 背景与问题

本文档旨在解决开发提供快捷键命令的 Obsidian 插件时会遇到的以下问题。
- 标准的快捷键设置页面只是罗列所有命令，难以了解具体有哪些命令
- 用户必须逐一设置大量命令
- 如果不是通过默认设置、而是通过程序设置快捷键，可能会破坏用户原有的快捷键设置(Obsidian 自身的默认设置，或用户为其他插件自行设置的快捷键)
- 如果想恢复原设置，用户需要自己提前记录下来

## 目的与目标
Universal Cursor Hotkeys 设置页面提供的「Hotkey Preset Assistant」，是一套用于安全地批量设置推荐快捷键的机制。

它会进行以下操作：
- 对设置页面的命令进行分组并列出
- 显示每个命令当前的快捷键设置状态
- 批量设置插件开发者推荐的快捷键(各命令分组对应的 Apply recommended 按钮)
- 应用快捷键时会覆盖已有设置，但会记录被夺走快捷键的那一方的信息
- 之后可以将被夺走的快捷键设置恢复原状(Displaced commands 栏的 Restore 按钮)

## 范围之外 / 不涵盖的内容

- 不会以库或 npm 包的形式提供。设想的方式是开发者阅读本规格后自行在各自的插件中实现
- 并非要替代 Obsidian 标准的快捷键设置页面，而是为了在自己插件的设置页面中加入快捷键设置状态确认及设置功能
- 改写对象仅限于开发者明确列出的命令，基本上就是自己插件的命令。如有特别指定，也可以将 Obsidian 标准命令或其他插件的命令纳入对象，但并不一定推荐这样做

## 前提条件与限制事项

- 在插件安装时强制应用默认设置违反 Obsidian 的指导方针，因此设计上以用户的明确操作(例如点击 Apply recommended 按钮)为触发前提
- 依赖部分与 `app.hotkeyManager` 相关的非公开(未文档化)API，存在因 Obsidian 未来版本升级而失效的风险
- Displaced commands 的信息设想保存在宿主插件自身的 `data.json` 中，而非 Obsidian 本体的 `hotkeys.json`

## 文档结构
基于 SDD (Spec-Driven Development) 的三份规格文档结构 (WHAT/HOW/TASKS)，并加入了背景 (WHY) 与验证 (VERIFY)。

- **WHY：本页面（部分内容）** — 背景、目的与范围
- **WHAT: [界面规格](/for-developers/hotkey-preset-assistant/user-facing-spec)** — 界面应显示哪些元素、应如何表现
- **HOW: [内部架构](/for-developers/hotkey-preset-assistant/internal-architecture)** — API、数据结构，以及冲突检测、Apply / Restore 的内部实现
- **TASKS: [实现步骤](/for-developers/hotkey-preset-assistant/implementation-steps)** — 实现步骤列表
- **VERIFY: [验证](/for-developers/hotkey-preset-assistant/verification)** — 用于确认实现是否按规格运行的自我检查清单与验收场景
- (参考) **[实例示例](/for-developers/hotkey-preset-assistant/uch-example)** — 对应 Universal Cursor Hotkeys 实际设置页面的定义文件与 CSS
- (参考) **[更新日志](/for-developers/hotkey-preset-assistant/changelog)**

## 许可证

本节所说的「本文档」，指包括本页面在内的 Hotkey Preset Assistant 开发者文档全集（界面规格、内部架构、实现步骤、验证、实例示例、更新日志，涵盖正文、图示、截图与代码示例）。不包括本站点的其他页面，也不包括 Universal Cursor Hotkeys 本体的源代码（另行采用 MIT 许可）。

除非[更新日志](/for-developers/hotkey-preset-assistant/changelog)另有说明，本文档的每个版本均自其更新日志日期起，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可协议。您可以自由复制、改编与再分发本文档，包括用于商业用途，但请注明出处为 [Hotkey Preset Assistant](https://shichishima.github.io/obsidian-universal-cursor-hotkeys/for-developers/hotkey-preset-assistant)（[Universal Cursor Hotkeys](https://github.com/shichishima/obsidian-universal-cursor-hotkeys) 的一部分），并在修改后注明已作修改。未来版本可能采用不同的条款。
