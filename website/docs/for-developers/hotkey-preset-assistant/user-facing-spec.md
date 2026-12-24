---
sidebar_position: 1
title: Hotkey Preset Assistant — User-facing spec
sidebar_label: User-facing spec
description: Hotkey Preset Assistant's screen layout, status display, and Displaced commands table specification
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — User-facing spec

This page's table structure, status text, button labels, and emoji are the recommended representation for this spec. Using the same representation across different plugins lets users recognize the same pattern regardless of which plugin they're using. You can change to your own representation, but keep in mind it may confuse users.

## Overview
Hotkey Preset Assistant consists of 2 kinds of blocks. The image below is an example from Universal Cursor Hotkeys' settings screen (the "For everyone" tab). In practice, the Command column lists your own plugin's commands.

- Command blocks (1 or more, multiple allowed)
	- Made up of "a collapsible heading", an "**Apply recommended** button", and "a command list table".
	- This is the "Add cursor" block in the image below.
- Displaced commands block (1)
	- Made up of "a collapsible heading" and "a Displaced commands list table".
	- In the image below, the table is empty since there are no commands to show.

![](/img/hotkey-preset-assistant/HPA-before.png)

Here's what it looks like after clicking **Apply recommended**:
- Both commands Add cursor below / Add cursor above got their recommended hotkey assigned.
- The 2nd row: `command` + ↑ was originally assigned to the Move line up command, but clicking **Apply recommended** overwrote it with the Add cursor above command.
- Since all recommended hotkeys are now assigned, the **Apply recommended** button is disabled.
- The overwritten command (the original Move line up command) was moved into Displaced commands.

![](/img/hotkey-preset-assistant/HPA-after.png)

## Command blocks
You can group commands and set up multiple blocks. Since the grouping and display order are defined on the plugin's side, this can be made easier for users to understand than Obsidian's own standard Hotkeys settings screen.

See Universal Cursor Hotkeys' own settings screen's macOS (Emacs) Style tab for an example with multiple blocks.

### Command block heading
Clicking the heading toggles whether the command list table is shown. Each command block can be expanded/collapsed independently, and each one's state is persisted in `data.json`.
The initial state (right after install) is expanded. (That said, this doesn't prevent deliberately defaulting a block to collapsed — e.g. one containing information less important to users, such as Universal Cursor Hotkeys' own Table structure block.)

### The **Apply recommended** button
If any command in the block has a recommended hotkey defined, an **Apply recommended** button is shown next to the heading. It's disabled once every recommended hotkey is already assigned (i.e. every Individual column shows an **Open →** button).
If no command has a recommended hotkey defined at all, the button itself isn't shown.

#### What happens when clicked
For each command in the block:
- For every one whose Individual column button is **Set** or **Override**, run that button's full action.
	- These correspond to Status column values 🔵Available / 🔵Used / 🟡Used / 🔴Conflict (pattern 2).
- Do nothing for any command whose Individual column button is **Open →**.
	- These correspond to Status column values ✅Set / 🟢Custom / 🔴Conflict (pattern 1) / —.

### Command list table
Lists each command in the block in a table with the following columns.

| Column | What it shows / does when clicked |
| --- | --- |
| **Command** | (link)<br/>Shows the command name the plugin provides (the name shown on Obsidian's standard Hotkeys settings screen).<br/>Links to Obsidian's standard Hotkeys settings screen, filtered by that command name. |
| **Recommended Hotkey** | (key chip, or text in some cases)<br/>Shows the plugin-defined recommended hotkey. The key chip is a button that goes to Obsidian's standard Hotkeys settings screen, filtered by that key.<br/>If no recommended hotkey is defined, shows "—" instead of a button or link. |
| **Current Hotkey** | (key chip, or text in some cases)<br/>Shows the hotkey currently assigned in the user's environment. If there are multiple, some are omitted from display (see below).<br/>If no hotkey is assigned, shows "—".<br/>The button/link behaves the same as the **Recommended Hotkey** column. |
| **Status** | (text, sometimes a link)<br/>Shows this command's current hotkey-assignment status (see below). |
| **▶Individual** | (button)<br/>Shows an action button for checking/adjusting each command individually (see below).<br/><br/>Hidden by default (▶Individual) to steer users toward the bulk **Apply recommended** flow. Each click of the heading toggles it shown (▼Individual) or hidden. This visibility state is shared across the whole plugin and persisted in `data.json`. |

#### The Current Hotkey column
Shows each command's currently assigned hotkey(s). Since multiple assigned hotkeys may not all fit on screen, the display is capped as follows.
- Shows at most 2 key chips.
	- If the recommended hotkey is already assigned, that chip is included first.
	- The other displayed chip can be any one of the remaining assigned keys — there's no fixed rule for which one.
	- Any 3rd or further remaining keys aren't shown individually — they're collapsed into a single "+N more" link. Unlike the key chip links, this one goes to the Hotkeys settings screen filtered by command name (rather than by key), where every assigned hotkey is shown.
- If no hotkey is assigned (0 keys), shows a dash "—".

#### The Status column
Shows each command's hotkey-assignment / conflict status.

| Status | Condition | Individual button |
| --- | --- | --- |
| ✅Set | This command's recommended hotkey is assigned, and it has no conflict | Open → |
| 🟢Custom | This command has a non-recommended hotkey assigned, and it has no conflict<br/>(same if this command has no recommended hotkey defined) | Open → |
| 🔵Available | This command has no hotkey assigned, and its recommended hotkey isn't used by any other command | Set |
| 🔵Used: command name | This command has no hotkey assigned; its recommended hotkey is assigned to another command, and that other command has multiple hotkeys assigned<br/>The Status column's "command name" shows that other command's name | Override |
| 🟡Used: command name | This command has no hotkey assigned; its recommended hotkey is assigned to another command, and that other command has only this one recommended hotkey assigned<br/>The Status column's "command name" shows that other command's name | Override |
| 🔴Conflict: command name | Conflict (pattern 1)<br/>Regardless of whether this command has a recommended hotkey defined, this command has a hotkey (or hotkeys) assigned that is simultaneously assigned to another command too<br/>The Status column's "command name" lists that other command's name(s), comma-separated if more than one | Open → |
| 🔴Conflict: command name | Conflict (pattern 2)<br/>This command has no hotkey assigned, and its recommended hotkey is assigned to multiple other commands<br/>The Status column's "command name" lists those other commands' names, comma-separated | Override |
| — | Shows "—" when there's no recommended hotkey and no hotkey is assigned to the command | Open → |

The "command name" part of 🔵Used / 🟡Used / 🔴Conflict links to Obsidian's standard Hotkeys settings screen, filtered by that command name.

#### The Individual column

When the table heading's ▶Individual is expanded, each command row shows an action button. This lets you assign a hotkey or check status for individual commands, instead of bulk-applying via the **Apply recommended** button.
Depending on the current hotkey-assignment state, one of the following 3 kinds of buttons is shown, for either running the assignment or checking the status.

| Individual action button | What happens when clicked |
| --- | --- |
| **Set** | Assigns the recommended hotkey to this row's command. |
| **Override** | The recommended hotkey is currently assigned to one or more other commands. Does the following 3 things:<br/>- Removes the recommended hotkey from every "other command"<br/>- For each "other command" that's left with zero hotkeys as a result, registers it in Displaced commands<br/>- Assigns the recommended hotkey to this row's command |
| **Open →** | Goes to Obsidian's standard Hotkeys settings screen, filtered by this row's command name. |

## Displaced commands block

### Concept
A Displaced command is a command whose only assigned hotkey was lost when a recommended hotkey was applied.

- (Key A) some hotkey
- (Command X) some command (could be a standard command, another plugin's command, or your own plugin's command)
- (Command Y) your own plugin's command

Given the above, when:

- (Command X) ← (Key A) was originally assigned, and
- it changes to (Command Y) ← (Key A),

we treat this as (Command Y) having taken (Key A) away from (Command X), and describe it as:

> (Command X) was originally bound to (Key A), before being displaced by (Command Y).

The Displaced commands list table shown below is this same description expressed as a table.

### Displaced commands heading
Clicking the heading toggles whether this block is shown. The expanded/collapsed state is persisted in `data.json`.
The initial state (right after install) is expanded.

### Displaced commands list table
Lists each Displaced command in a table with the following columns. Each Displaced command (each command in the Command column) is checked for whether it has an assigned hotkey at the moment this table is shown.
If it does have an assigned hotkey, it's no longer Displaced, so it's removed from the tracking array and not shown in the table. This happens when a hotkey gets assigned to the Command column's command via the **Assign** button, the **Restore** button, or Obsidian's standard Hotkeys settings screen.

If there are no Displaced commands at all, an empty table is shown, as in the screenshot at the top of this page. (The table's structure stays the same, with a single row reading "No displaced commands.")

| Column | What it shows<br/>(all of these just display the tracking array's own data) | What happens when clicked |
| --- | --- | --- |
| **Command** | (link) The name of the command that lost its hotkey when a recommended hotkey was applied | Goes to Obsidian's standard Hotkeys settings screen, filtered by that command name |
| **Assign** | (an **Assign** button) | Same as above |
| **Hotkey** | (link) The hotkey that was lost when a recommended hotkey was applied | Goes to Obsidian's standard Hotkeys settings screen, filtered by that key |
| **Displaced by** | (link) The name of your own plugin's command that caused the Command column's command to be sent to Displaced commands | Goes to Obsidian's standard Hotkeys settings screen, filtered by that command name |
| **Restore** | (a **Restore** button) | Currently it's "Displaced by's command → Hotkey key", and clicking this changes it to<br/>"Command's command → Hotkey key"<br/>"Displaced by's command → unassigned",<br/>restoring it to the original state before the Hotkey was taken away |
