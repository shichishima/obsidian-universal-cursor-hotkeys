---
title: Hotkey Preset Assistant
description: Screen spec, internal architecture, and implementation checklist for implementing Hotkey Preset Assistant in your own plugin
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant

## How to use this documentation

This document is written to be fed directly to an AI coding agent for implementation. It should also work fine if a human reads it and implements it directly.

However, **if you are an AI agent**, don't read each page through a page-summarizing tool like WebFetch — instead, convert the GitHub path behind the "Edit this page" link at the bottom of each page into a `raw.githubusercontent.com` URL, and fetch the raw Markdown source with `curl`/`wget` before reading further. Reading through a summarizing tool risks omitting or paraphrasing accuracy-critical parts such as code examples and tables. (Note: this page's own filename is index.md)

Also, don't treat the implementer's (or implementing agent's) own self-report on the verification step as sufficient evidence of completion. Self-review by the same person or agent who wrote the code has repeatedly missed real bugs that an independent audit caught. **If you are the implementer and you're human**, set aside what you were thinking while implementing and verify with fresh eyes. **If you are an AI agent**, run the verification step with a sub-agent that has no knowledge of the implementation. Even if spawning a sub-agent isn't possible, you must not skip the verification step itself — first have the implementer set aside what it was thinking during implementation and self-verify with fresh eyes, then also ask a human to verify.

## Background and problems

This addresses the following challenges faced when developing an Obsidian plugin that provides hotkey commands.
- The standard Hotkeys settings screen just lists every command, making it hard to tell what commands exist
- Users have to set up many commands one at a time
- Assigning hotkeys programmatically instead of through default settings risks breaking the user's existing hotkey assignments (Obsidian's own defaults, or another plugin's hotkeys the user set themselves)
- If the user wants to revert to the original assignment, they have to note it down themselves beforehand

## Purpose and goals
The "Hotkey Preset Assistant" provided in Universal Cursor Hotkeys' own settings screen is a mechanism for safely bulk-applying recommended hotkeys.

It does the following:
- Lists the settings screen's commands grouped into blocks
- Shows each command's current hotkey assignment status
- Bulk-applies the plugin developer's recommended hotkeys (an "Apply recommended" button per command block)
- Overwrites existing assignments when applying hotkeys, but records which command lost its hotkey
- Lets the user restore a displaced hotkey assignment later (the "Restore" button in the Displaced commands section)

## Out of scope / not covered

- Not distributed as a library or npm package. The intent is for developers to read this spec and implement it in their own plugin
- Does not replace Obsidian's standard Hotkeys settings screen — it's meant to add a feature to your own plugin's settings screen for checking and configuring hotkey status
- Only commands the developer explicitly lists get rewritten, which is basically your own plugin's own commands. You can optionally include Obsidian's standard commands or another plugin's commands, but that isn't necessarily recommended

## Prerequisites and constraints

- Forcing default settings on install violates Obsidian's guidelines, so the design assumes an explicit user action (such as clicking "Apply recommended") as the trigger
- Depends on some undocumented private APIs around `app.hotkeyManager`, which carries a risk of breaking in a future Obsidian version
- Displaced commands' information is assumed to be saved in the host plugin's own `data.json`, not Obsidian's own `hotkeys.json`

## Document structure
Structured around the standard SDD (Spec-Driven Development) three-document spec set (WHAT/HOW/TASKS), plus background (WHY) and verification (VERIFY).

- **WHY: this page (in part)** — background, purpose, and scope
- **WHAT: [User-facing spec](/for-developers/hotkey-preset-assistant/user-facing-spec)** — what elements the screen shows, and how they should behave
- **HOW: [Internal architecture](/for-developers/hotkey-preset-assistant/internal-architecture)** — API and data structures, and the internal implementation of conflict detection, Apply, and Restore
- **TASKS: [Implementation steps](/for-developers/hotkey-preset-assistant/implementation-steps)** — a list of implementation steps
- **VERIFY: [Verification](/for-developers/hotkey-preset-assistant/verification)** — a self-check checklist and acceptance scenarios for confirming the implementation matches the spec
- (reference) **[Real-world example](/for-developers/hotkey-preset-assistant/uch-example)** — the definition file and CSS behind Universal Cursor Hotkeys' own actual settings screen
- (reference) **[Changelog](/for-developers/hotkey-preset-assistant/changelog)**

## License

In this section, "this documentation" means the full set of Hotkey Preset Assistant developer docs, including this page (the user-facing spec, internal architecture, implementation steps, verification, real-world example, and changelog pages — text, diagrams, screenshots, and code examples included). It does not cover the rest of this site, or Universal Cursor Hotkeys' own source code (separately MIT-licensed).

Unless a later [changelog](/for-developers/hotkey-preset-assistant/changelog) entry says otherwise, each revision of this documentation is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), effective from that revision's own changelog date. You're free to copy, adapt, and redistribute it — including for commercial purposes — as long as you credit [Hotkey Preset Assistant](https://shichishima.github.io/obsidian-universal-cursor-hotkeys/for-developers/hotkey-preset-assistant) (part of [Universal Cursor Hotkeys](https://github.com/shichishima/obsidian-universal-cursor-hotkeys)) and indicate if changes were made. Future revisions may be released under different terms.
