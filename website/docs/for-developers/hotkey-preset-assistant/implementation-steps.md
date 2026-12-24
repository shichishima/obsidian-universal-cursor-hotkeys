---
sidebar_position: 3
title: Hotkey Preset Assistant — Implementation steps
sidebar_label: Implementation steps
description: Steps to implement Hotkey Preset Assistant in your own plugin
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — Implementation steps

This assumes implementing in the following order. Each heading is grouped by a unit of functionality to implement.

## 1. Create the command definition file and turn it into an array
Parse your own plugin's `addCommand()` definitions, fill in the missing information, and end up with a `CommandDef` array
- Output the command list as YAML
	- Implementing the extraction logic is up to you. See the internal architecture page's "Preparing the command definition file" for the expected format
	- If your plugin sets a default hotkey at install time, you may be able to record it as `recommended`. However, if one command has multiple default hotkeys set, don't have the extraction logic try to automatically decide which one becomes `recommended` — leave `recommended` empty in the output, and have a human pick one in the next "adjust by hand" step
- Adjust the output by hand
	- This is meant to be adjusted deliberately by a human
	- Covers grouping (`block`), display order, heading text, the initial collapsed/expanded state (`defaultOpen`), and `recommended` (the recommended hotkey)
	- Also consider a `fullId` override when including another command your own plugin doesn't own
- **If the implementer is an AI agent, stop here.**
	- Present the generated YAML and get explicit approval from a human before moving to the next step. Don't decide on your own judgment alone and keep going.

## 2. Declare the types for the minimum required methods
For access to `app.hotkeyManager`, declare the types of at least the following methods as an interface
- `bake`
- `bakedIds`
- `bakedHotkeys`
- `setHotkeys`
- `save`

## 3. Prepare the key chip display function
Prepare a function that formats a hotkey's display, varying by OS.
- Branch on `Platform.isMacOS` to vary the modifier key symbols/words, how they're joined, and the key itself's notation.
- The storage format (e.g. `Mod`) isn't affected by this conversion, so it's fine to compare it as a plain string.

## 4. Prepare computing the current hotkey state
Do the following every time the settings screen is opened or re-rendered
- `hm.bake()`
- Build a reverse-lookup Map (`hotkeyId → commandId[]`)
- Prepare a helper function, `effectiveHotkeys(commandId)`, that returns every hotkey a given command currently has
	- Just filters `bakedIds`/`bakedHotkeys` by the target command ID
	- The opposite-direction lookup from the reverse Map above

## 5. Conflict-detection logic
For each command, look up its currently assigned keys in the reverse Map to identify conflicting commands
- Not limited to the recommended key — all of them, if there are several
- Exclude itself and commands that are already unregistered
- If there's exactly one conflicting command, also count that other command's total number of assigned hotkeys
	- Needed to decide 🔵Used / 🟡Used

## 6. Status column and button decision logic
Implement the logic that decides the Status column and the Individual button (action: set / override / done / none) from the above results (see the decision logic on the internal architecture page)

## 7. Implement linking to the Hotkeys settings screen
Implement navigating to Obsidian's standard Hotkeys settings screen (filtered/searched by command name or key at the same time).
- `app.setting.open()`
- `openTabById('hotkeys')`
- For a command name, `setValue` on the search field + firing an `input` event; for a key, the version-branched `setActiveHotkeyFilter`/`setHotkeyFilter`

## 8. Implement the Set / Override processing
Implement the actual hotkey assignment, the Set button's and Override button's processing
- (Override only) Strip the key from the conflicting command
- (Override only) Save it as a Displaced record
	- `DisplacedCommand`: `fullId`/`commandName`/`hotkey`/`byCommandId`/`byCommandName`
	- Check for duplicates
- Append the recommended key to your own command
- `save()`
- `bake()`
- Save your own settings
- Re-render

## 9. Displaced commands list UI
Prepare the Displaced commands list UI
- Table display
- Implement the Assign button (goes to the standard Hotkeys screen)
- Implement the Restore button (removes the key from the one that took it and gives it back to the original command)
- Run a cleanup process every time the screen renders
	- Remove a Displaced record if the original command already has another key

## 10. Applying styles (CSS)
The look isn't mandated by this spec, but using the same representation as other plugins lets users recognize the same pattern regardless of plugin.
- If you want a reference, use the `styles.css` described in the Real-world example page's [Style definitions (CSS)](/for-developers/hotkey-preset-assistant/uch-example#css).
- If an AI agent references this file through a page-summarizing tool like WebFetch, the tool's own quote-length limit may prevent it from getting the CSS's exact values. Download the file directly to a local copy with `curl`/`wget` and read it as a local file instead.

## 11. Verification
Once implementation is done, follow the steps on [Verification](/for-developers/hotkey-preset-assistant/verification) to confirm it.
