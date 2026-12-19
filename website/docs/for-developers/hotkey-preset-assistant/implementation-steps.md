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
Once implementation is done, reproduce the following "conditions" and confirm the Status column and Individual button display match the "expected results".

Here's an example covering every pattern once each.

Prepare 18 commands, Command A through R, with the following content. Since this is verifying the decision logic, they don't need to be real plugin commands, and since only the command IDs and hotkey-assignment state matter, the callback bodies can be empty.

```ts
this.addCommand({ id: "command-a", name: "Command A", callback: () => {} });
```

- 11 commands, Command A through K
	- Assumed to be your own plugin's commands
	- Included in the `CommandDef` array (define a recommended hotkey, shown in Hotkey Preset Assistant's table on the settings screen)
	- Shown in the same command block
- 7 commands, Command L through R
	- Assumed to be external commands
	- Not included in the `CommandDef` array

### Conditions
Start from the following state for the 18 commands.

| Command | Recommended Hotkey | Hotkey assignment |
| --- | --- | --- |
| Command A | none set | none assigned |
| Command B | none set | `Ctrl+D` |
| Command C | `Alt+ArrowDown` | `Alt+ArrowDown` |
| Command D | `Alt+ArrowUp` | `Alt+ArrowUp` |
| Command E | `Tab` | `Ctrl+]` |
| Command F | `Shift+Tab` | none assigned |
| Command G | `Mod+/` | none assigned |
| Command H | `Ctrl+Shift+[` | none assigned |
| Command I | `Mod+Shift+Z` | none assigned |
| Command J | none set | `Ctrl+Alt+Q` |
| Command K | `Mod+Shift+K` | `Ctrl+Alt+R` |
| Command L | (out of scope) | `Alt+ArrowUp` |
| Command M | (out of scope) | `Mod+/` |
| Command N | (out of scope) | `Ctrl+Shift+[`, `Ctrl+Alt+N` |
| Command O | (out of scope) | `Mod+Shift+Z` |
| Command P | (out of scope) | `Mod+Shift+Z` |
| Command Q | (out of scope) | `Ctrl+Alt+Q` |
| Command R | (out of scope) | `Ctrl+Alt+R` |

Of these, the following hotkeys are assigned across multiple commands. For testing, set up this exact conflict state, and make sure no other key has a conflict.

| Hotkey | Commands holding it (conflict) |
| --- | --- |
| `Alt+ArrowUp` | Both Command D and Command L hold it |
| `Mod+Shift+Z` | Both Command O and Command P hold it |
| `Ctrl+Alt+Q` | Both Command J and Command Q hold it |
| `Ctrl+Alt+R` | Both Command K and Command R hold it |

### Expected results
Under the above conditions, the Status and Individual button that should be shown for Command A through K (the 11 your own plugin provides) are as follows. Command L through R aren't shown in your own plugin's list table, so they're not something to check.

| Command | Status | Individual button |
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

Command J is an example that conflicts while its recommended hotkey is still undefined, and Command K is an example that conflicts while assigned a key other than its recommended one — both are 🔴Conflict (pattern 1).

Note that step 5's conflict-detection logic can also be checked mechanically without ever loading it into real Obsidian, by verifying it with a unit test using dummy baked data modeling the same 18-command state for Command A through R above.

### Checking UI text
There are gaps that can be caught just by cross-checking the literal strings in your implementation code against this spec ([User-facing spec](/for-developers/hotkey-preset-assistant/user-facing-spec)), without ever running real Obsidian. Search your implementation code for the following and confirm each one actually exists.

**Command list table**
- Column headers: `Command` / `Recommended Hotkey` / `Current Hotkey` / `Status` / `Individual` (including the ▶/▼ prefix)
- Button labels: `Apply recommended` / `Set` / `Override` / `Open →`
- Status column: `✅Set` / `🟢Custom` / `🔵Available` / `🔵Used(command name)` / `🟡Used(command name)` / `🔴Conflict(command name)` / `—`
	- The parenthesis wrapping itself is mandated, not just the emoji+label prefix — a real gap that's happened more than once: rendering it as `🟡Used: command name` (colon-separated) instead of `🟡Used(command name)`.

**Displaced commands list table**
- Column headers: `Command` / `Assign` / `Hotkey` / `Displaced by` / `Restore`
	- This includes the button columns' header text too. A real gap that's happened: the button's own label is correct, but the matching column header's text was left unset.
- Empty-state text: `No displaced commands.`

Checking, one by one, whether `text` is actually set for every element you create — each `<th>` for a column header, each `<button>`, etc. — is the reliable way to be sure.
