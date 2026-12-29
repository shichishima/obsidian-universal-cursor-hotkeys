---
sidebar_position: 4
title: Hotkey Preset Assistant — Verification
sidebar_label: Verification
description: A self-check checklist and acceptance scenarios for confirming your implementation actually matches the spec
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — Verification

## Why this page exists

A successful build, or passing unit tests you (the implementer — possibly an AI coding agent) wrote yourself, is not sufficient evidence that the implementation actually matches the spec.

In an independent, third-party-style E2E check that referenced neither the implementer's own code nor its own tests, a real case was found where the build, lint, and the implementer's own unit tests all passed, yet clicking Set/Override didn't update the screen in place — the change only showed up after closing and reopening the settings tab. Don't report the implementation as complete just because "the tests pass" or "the build is clean."

Also, don't consider the verification step itself complete just on the implementer's (the implementing agent's) own say-so. Self-review of code you wrote yourself has repeatedly missed real bugs that an independent audit catches.
- If you (the implementer) are a human, set aside what you were thinking during implementation and verify the following with **fresh eyes**.
- If the implementer is an AI agent, run the verification steps below in a sub-agent that has no implementation context.
- If the implementer is an AI agent but running a sub-agent isn't possible, you still must not skip the verification step. First, have the implementer itself set aside what it was thinking during implementation and self-verify the following with fresh eyes, then also ask a human to verify.
- [Top page](/for-developers/hotkey-preset-assistant) has the same note.

Before reporting completion, do all of 1 through 5 below.

## 1. Checking UI text

There are gaps that can be caught just by cross-checking the literal strings in your implementation code against this spec ([User-facing spec](/for-developers/hotkey-preset-assistant/user-facing-spec)), without ever running real Obsidian. Search your implementation code for the following and confirm each one actually exists.

**Command list table**
- Column headers: `Command` / `Recommended Hotkey` / `Current Hotkey` / `Status` / `Individual` (including the ▶/▼ prefix)
- Button labels: `Apply recommended` / `Set` / `Override` / `Open →`
- Status column: `✅Set` / `🟢Custom` / `🔵Available` / `🔵Used: command name` / `🟡Used: command name` / `🔴Conflict: command name` / `—`
	- The separator is a colon (`: `), not parentheses (`🟡Used(command name)`). When there's more than one command name (e.g. the pattern-2 branch of 🔴Conflict), list them comma-separated: `🔴Conflict: command name A, command name B`.

**Displaced commands list table**
- Column headers: `Command` / `Hotkey` / `Displaced by` are required.
- The `Assign` / `Restore` column headers may be left blank, since each row already shows a button with that exact label (`Assign` button, `Restore` button) directly below — Universal Cursor Hotkeys' own implementation does the same. What matters is that the button itself is labeled `Assign`/`Restore`; an empty header cell there is not by itself a bug.
- Empty-state text: `No displaced commands.`

Checking, one by one, whether `text` is actually set for every element you create — each `<th>` for a column header, each `<button>`, etc. — is the reliable way to be sure.

## 2. Static spec-to-code audit

Inspect your generated code line by line against each item below. For each item, cite the exact file and line number in your final report.

- [ ] **No auto-assignment on load**: Does `onload()` or any startup initialization avoid assigning any hotkey without the user's own action? Every hotkey change must be triggered by an explicit user action in the settings UI (clicking Set / Override / Apply recommended).
- [ ] **Platform `Mod` resolution**: When comparing against `bakedHotkeys` for conflict detection, is the `Mod` in your own `recommended` resolved to the platform-specific key (`Meta` on macOS, `Ctrl` on Windows/Linux, via `Platform.isMacOS`) before comparing? Comparing `Mod` as a literal string will miss real conflicts.
- [ ] **`bakedHotkeys`'s actual runtime shape**: Does the code rely on the actual runtime shape of `hotkeyManager.bakedHotkeys` (e.g. whether it's an array), rather than trusting the TypeScript type definitions as-is?
- [ ] **Displaced record condition**: When Override strips a key from a conflicting command, is it recorded as Displaced only when that leaves the conflicting command with zero hotkeys (see step 2 of ["Applying a hotkey (Set / Override)"](/for-developers/hotkey-preset-assistant/internal-architecture#applying-a-hotkey) in the internal architecture page)? Is it NOT recorded when that command still has other hotkeys left?
- [ ] **Idempotent Restore**: Does Restore revert only the displaced hotkey, without touching any of the user's other customizations?
- [ ] **Does the re-render path actually reach the screen?**: Does the re-render after a Set / Override / Apply recommended / Restore click rely on the host plugin's own settings tab calling `display()` or `update()`? Depending on the target plugin's settings-screen construction pattern (see ["How to integrate into the settings screen"](/for-developers/hotkey-preset-assistant/internal-architecture#settings-screen-integration) in the internal architecture page), the screen may not update in place unless the host happens to call that. It's safer for Hotkey Preset Assistant to hold its own reference to its container and re-render itself.
- [ ] **If using the declarative settings API (`getSettingDefinitions()`), was `settingEl`'s layout reset?**: The `setting.settingEl` passed to the `render` callback is Obsidian's standard "one-row setting item" container, which defaults to `display: flex` (horizontal layout). Hotkey Preset Assistant stacks each command block and the Displaced commands block vertically, so without a fix the layout breaks (see [implementation details](/for-developers/hotkey-preset-assistant/internal-architecture#getsettingdefinitions-implementation) in the internal architecture page).
- [ ] **Consistent with the plugin's existing style**: Does the UI use Obsidian's native `Setting` components, add no external npm dependency, and follow the target plugin's existing settings-persistence pattern?

The items above are concrete examples that include patterns where an oversight actually happened, but they aren't an exhaustive list. Re-read [Internal architecture](/for-developers/hotkey-preset-assistant/internal-architecture) end-to-end, and if there's a requirement or behavior it describes that isn't already covered by an item above, audit it against the code with the same rigor, citing the exact file and line in your final report.
(For example: the OS-dependent key-chip rendering rules, the Navigation section's click-through behavior, the heading open/close toggle mechanism, the Displaced-record cleanup rule, or the "append, don't replace" rule in Set/Override/Restore — though of course this isn't everything either.)

## 3. Checking Status/Action display

Confirm that the decision logic in [Internal architecture](/for-developers/hotkey-preset-assistant/internal-architecture#status-action-decision-logic) correctly computes the Status and Individual button for a given state. This is display-only — you don't need to actually click any button.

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
| Command P | (out of scope) | `Mod+Shift+Z`, `Ctrl+Alt+P` |
| Command Q | (out of scope) | `Ctrl+Alt+Q` |
| Command R | (out of scope) | `Ctrl+Alt+R` |

Of these, the following hotkeys are assigned across multiple commands. For testing, set up this exact conflict state, and make sure no other key has a conflict.

| Hotkey | Commands holding it (conflict) |
| --- | --- |
| `Alt+ArrowUp` | Both Command D and Command L hold it |
| `Mod+Shift+Z` | Both Command O and Command P hold it |
| `Ctrl+Alt+Q` | Both Command J and Command Q hold it |
| `Ctrl+Alt+R` | Both Command K and Command R hold it |

Command N is given a second hotkey, `Ctrl+Alt+N`, so that Command H comes out as 🔵Used rather than 🟡Used. The decision logic tells them apart by the conflicting command's total hotkey count: exactly one (as with Command M for Command G) gives 🟡Used; two or more gives 🔵Used.

Command P is given a second hotkey, `Ctrl+Alt+P`, so that Scenario 4 below can reproduce an asymmetric result where only one of Command O / Command P gets recorded in Displaced commands after Override. Command O holds only this one key, so it ends up at zero; Command P still has `Ctrl+Alt+P` left afterward.

### Expected results
Under the above conditions, the Status and Individual button that should be shown for Command A through K (the 11 your own plugin provides) are as follows. Command L through R aren't shown in your own plugin's list table, so they're not something to check.

| Command | Status | Individual button |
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

Command J is an example that conflicts while its recommended hotkey is still undefined, and Command K is an example that conflicts while assigned a key other than its recommended one — both are 🔴Conflict (pattern 1).

Note that this conflict-detection logic can also be checked mechanically without ever loading it into real Obsidian, by verifying it with a unit test using dummy baked data modeling the same 18-command state for Command A through R above.

## 4. Behavioral acceptance scenarios

The Status/Action decision logic has many branches, but only Set and Override actually mutate state. The remaining branches (🟢Custom / ✅Set / "—", etc.) are display-only and are already covered by sections 1 through 3 above. Using the same Command A through R setup from the previous section, actually click Set/Override for Command F, G, H, and I, and confirm the following (no need to build a fresh setup from scratch).

### Scenario 1: Conflict-free assignment (Command F)
- **When**: Command F's Set button is clicked
- **Then**: the status becomes ✅Set, and `Shift+Tab` is shown in Current Hotkey

### Scenario 2: The conflicting command holds only that key (Command G)
- **When**: Command G's Override is clicked, then Command M's Restore is clicked from Displaced commands
- **Then**: after Override, Command M has zero hotkeys and is recorded in Displaced commands; after Restore, Command M gets `Mod+/` back exactly and the Displaced record disappears

### Scenario 3: The conflicting command also holds other keys (Command H)
- **When**: Command H's Override is clicked
- **Then**: only `Ctrl+Shift+[` is removed from Command N; its `Ctrl+Alt+N` is left untouched, and Command N is NOT recorded in Displaced commands

### Scenario 4: Two or more conflicting commands with different holdings (Command I)
- **When**: Command I's Override is clicked
- **Then**: `Mod+Shift+Z` is removed from both Command O and Command P, but only Command O — now at zero — is recorded in Displaced commands; Command P, which still has `Ctrl+Alt+P`, is not (i.e., each conflicting command is judged independently)

If a test runner exists in the target repo, run these as real tests. Otherwise, use the dummy command definitions / baked data from the previous section, trace the logic, and confirm the result by hand.

## 5. Human smoke-test summary (output for the user)

In your final report, produce a concise manual checklist — tailored to the target plugin's actual command names and settings-tab name, checkable within 60 seconds — and hand it to the user. At minimum, it must include:

- Right after clicking Set or Override, **without closing the settings tab**, confirm the Status column and button text change in place (if it only updates after closing and reopening, the re-render is broken).
- When Override takes a key from a conflicting command that also holds other keys, confirm that command does **not** show up in Displaced commands (if it does, the Displaced record condition is wrong).
- After Override, click Restore and confirm the taken key is given back to the original command exactly.

If the target plugin's settings screen shows Hotkey Preset Assistant as its own dedicated page (reached by clicking another item to navigate there), put the steps for navigating to that page at the top of the checklist.
