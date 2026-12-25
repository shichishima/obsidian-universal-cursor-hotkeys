---
sidebar_position: 6
title: Hotkey Preset Assistant — Changelog
sidebar_label: Changelog
description: Changelog for the Hotkey Preset Assistant developer docs
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — Changelog

## 2026-12-26
- Noted that the Static spec-to-code audit checklist is non-exhaustive, and added a note to also check Internal architecture for other requirements or behaviors it describes. ([Relevant section](/for-developers/hotkey-preset-assistant/verification#2-static-spec-to-code-audit))
- Added a note that the verification step shouldn't be accepted on the implementer's (the implementing agent's) own self-report alone. ([Relevant section](/for-developers/hotkey-preset-assistant#how-to-use-this-documentation))

## 2026-12-24
- Added a new "Verification" page. The confirmation checklist that used to live in step 11 of the implementation steps page has moved there.
- Added how to implement this when the target plugin uses the declarative settings API introduced in Obsidian 1.13. ([Relevant section](/for-developers/hotkey-preset-assistant/internal-architecture#settings-screen-integration))
- Fixed an issue where a command's own display name also got the plugin's name prepended to it. ([Relevant section](/for-developers/hotkey-preset-assistant/internal-architecture#block-definitions))
- Fixed a contradiction between the scroll-position-preservation section and the visibility-toggling section regarding toggling a heading's collapsed/expanded state. ([Relevant section](/for-developers/hotkey-preset-assistant/internal-architecture#preserving-scroll-position-across-re-renders))
- Fixed the separator notation for command names in the Status column, from parentheses (`🟡Used(command name)`) to a colon (`🟡Used: command name`). ([Relevant section](/for-developers/hotkey-preset-assistant/user-facing-spec#the-status-column))

## 2026-12-21
- Initial release
