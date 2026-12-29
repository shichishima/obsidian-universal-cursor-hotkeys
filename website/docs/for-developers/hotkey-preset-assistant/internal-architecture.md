---
sidebar_position: 2
title: Hotkey Preset Assistant — Internal architecture
sidebar_label: Internal architecture
description: Hotkey Preset Assistant's internal implementation — APIs used, conflict detection, and the concrete Apply/Restore steps
mode: for-developers/hotkey-preset-assistant
---

# Hotkey Preset Assistant — Internal architecture

## Private APIs
Hotkey Preset Assistant uses the following private APIs that have no type definitions in the npm `obsidian` package's type definition file ([`obsidian.d.ts`](https://github.com/obsidianmd/obsidian-api/blob/master/obsidian.d.ts)), declared as your own interfaces.
Keep in mind that Obsidian version updates may change this internal behavior.

```ts
interface HotkeyManager {
	bake(): void;
	save(): void;
	bakedIds: string[];
	bakedHotkeys: { modifiers: string; key: string }[];
	setHotkeys(commandId: string, hotkeys: Hotkey[]): void;
}

interface HotkeySettingTab {
	searchComponent?: { setValue(v: string): void; inputEl?: HTMLInputElement };
	setActiveHotkeyFilter?(filter: { modifiers: string[]; key: string }): void;  // Obsidian 1.13+
	setHotkeyFilter?(filter: { modifiers: string[]; key: string }): void;        // Obsidian 1.12
}

interface ObsidianInternals {
	hotkeyManager: HotkeyManager;
	commands?: { commands: Record<string, { name: string }> };
	setting: {
		open(): void;
		openTabById(id: string): HotkeySettingTab | null;
	};
}
```

When using these, cast the public `App` instance (`this.app`) that `Plugin`/`PluginSettingTab` have, like this:

```ts
const app = this.app as unknown as ObsidianInternals;
```

### Setting and reading hotkeys

| API | Description |
| --- | --- |
| `bake()` | Applies setting changes and rebuilds `bakedIds`/`bakedHotkeys`. |
| `bakedIds` / `bakedHotkeys` | The actual post-bake data for "which command is assigned to which key". **Not one entry per command.** If a command has multiple hotkeys, the same command ID appears multiple times in `bakedIds`, and `bakedHotkeys` at the same index points to each different hotkey.<br/><br/>`bakedHotkeys`'s `modifiers` is a **string** (which can be comma-separated), a different type from the **array** that `setHotkeys`'s `Hotkey.modifiers` requires. You can't write a value you read back as-is — it needs converting (to an array) first. |
| `setHotkeys(commandId, hotkeys)` | Rewrites one command's entire key array. Isn't auto-saved — call `save()` next if you need it persisted. |
| `save()` | Saves and persists the whole hotkey configuration to hotkeys.json. |

### Operating the settings screen

| API | Description |
| --- | --- |
| `setting.open()` | Opens the settings screen. |
| `setting.openTabById('hotkeys')` | (Call after opening the settings screen) Opens the Hotkeys tab and returns that tab's instance (`HotkeySettingTab`). Returns `null` if the tab isn't initialized yet. |

## How to integrate into the settings screen \{#settings-screen-integration}

### 4 patterns for building a settings screen
There are several patterns for building a plugin's settings screen in Obsidian. When integrating Hotkey Preset Assistant into a settings screen, check which pattern the target plugin currently uses and implement accordingly.

1. **Directly overriding `display()`:** A common, [legacy pattern](https://docs.obsidian.md/plugins/ui/settings#Legacy%20imperative%20display()%20approach). Renders directly into the `containerEl` inside `display()`.
2. **Having your own custom declarative adapter:** `display()` itself is a thin wrapper, and the actual rendering interprets your own page/section definition array. `display()` is still called in this case, so hooking into `display()` usually works as-is.
3. **Obsidian's declarative settings API (Obsidian 1.13+):** Recent versions of Obsidian provide a declarative rendering mechanism via `getSettingDefinitions()` and related methods. If the target plugin implements `getSettingDefinitions()` and it returns a non-empty array, **Obsidian's core never calls `display()`**. So rendering into `display()` via pattern 1 above won't show up on screen. Implement this case as described in the next section.
4. **Combining the declarative settings API with a `display()` override:** This is the pattern Obsidian's own migration guide presents as [Path B: dual support](https://docs.obsidian.md/plugins/guides/migrate-declarative-settings#Path+B%3A+dual+support). Which one actually runs may be switched automatically by Obsidian's own version check, or by a setting of the plugin's own that lets the user switch. Either way, you need to wire the rendering into both code paths.

If the target plugin doesn't have a settings screen yet, you'll need to implement the `PluginSettingTab` subclass itself using one of the patterns above.

### Implementing via `getSettingDefinitions()` \{#getsettingdefinitions-implementation}
Before implementing Hotkey Preset Assistant, check whether the target plugin's `PluginSettingTab` subclass implements `getSettingDefinitions()` (a simple grep is enough). If it does, integrate by adding an element of the following shape to the array `getSettingDefinitions()` returns, instead of to `display()`.

```ts
{
  name: "Hotkey Preset Assistant",
  // searchable: false, // only if needed (see the note below)
  render: (setting) => {
    setting.settingEl.addClass("my-plugin-hpa-root"); // see the note below
    renderHotkeyPresetAssistant(setting.settingEl, plugin);
  },
}
```

- The `settingEl` on `render`'s argument (`setting`) is the actual DOM element to render into.
	- This is Obsidian's standard "one-row setting item" container, which defaults to `display: flex` (horizontal layout). Hotkey Preset Assistant stacks each command block and the Displaced commands block vertically, so without a fix the layout breaks.
	- Add a dedicated class as shown below, and reset it to `display: block` via CSS.
```css
.setting-item.my-plugin-hpa-root {
  display: block;
}
```
- Showing up in search results — a benefit of the declarative API — happens at the granularity of each element of the array `getSettingDefinitions()` returns.
	- With the code above, the whole thing (all command blocks plus the Displaced commands block) is registered under the single name "Hotkey Preset Assistant".
	- `searchable` defaults to `true` (searchable) when omitted.
	- If you want to avoid the whole, possibly large block showing up as a single search result, set it to `false` explicitly.
- If this array's structure is built across multiple pages/sections (e.g. reusing a shared utility callback for every sub-page), integrating in the wrong place will render Hotkey Preset Assistant multiple times (once per page). Don't piggyback on an existing shared callback — add a dedicated entry in exactly one place.
- Depending on which version of the `obsidian` npm package the target plugin pins, these type definitions may not exist (before 1.13.0). In that case, prepare these structural types yourself (as a hand-written `interface`).

## Data definitions

The data definitions and implementation details that follow aren't part of Obsidian's own spec — they're the design of the Hotkey Preset Assistant pattern itself. Feel free to adapt them to your own plugin's implementation as long as you achieve the same goal.

### Preparing the command definition file

Before hand-writing the `CommandDef` array described in the next section, it helps to prepare your command list in a YAML format like the following.

```yaml
hotkey-preset-assistant:
  - block: cursor              # block identifier
    heading: "Cursor movement" # block heading
    defaultOpen: true          # initial state: expanded
    commands:                  # command list: shown in definition order
      - { id: cursor-up,   name: "UP",   recommended: "Ctrl+P" }
      - { id: cursor-down, name: "DOWN", recommended: "Ctrl+N" }
  - block: editing
    heading: "Editing"
    defaultOpen: false         # initial state: collapsed
    commands:
      - { id: kill-line,       name: "Kill line", recommended: "Ctrl+K" }
      - { id: transpose-chars, name: "Transpose chars" }  # recommended omitted = null
```

- The top-level key name `hotkey-preset-assistant` is just a label to make this YAML readable for humans — it isn't referenced directly from code. Feel free to rename it when implementing.
- The order directly under `hotkey-preset-assistant` becomes the display order of blocks; the order of elements under each `commands` becomes the display order within that block.
- `id`/`name` are copied from your own plugin's `addCommand()` definitions. This page doesn't provide the extraction logic itself (e.g. a script that parses `addCommand()` calls) — this YAML format is shown as the spec for the expected output format.
- Giving `id` a string containing a colon (e.g. `editor:table-col-align-left`) marks it as pulling in a command your own plugin doesn't own. In that case, the converted `CommandDef.fullId` gets this string as-is, and `CommandDef.id` gets the part after the colon. Without a colon, it's treated as your own plugin's command as before (`fullId` omitted, `CommandDef.id` gets the string as-is). See the Table structure block in [Real-world example](/for-developers/hotkey-preset-assistant/uch-example) for a concrete example.
- `heading`/`defaultOpen`/`recommended`'s content, and the order of `hotkey-preset-assistant`/`commands`, are design decisions that extraction alone can't determine.
	- The implementer manually fills these in/adjusts them on top of the extraction result.
	- `defaultOpen` is whether this block is shown expanded by default, used as the initial collapsed/expanded state on the screen-rendering side. If omitted, treating it as `true` is fine.
- `recommended` is written as a string (e.g. `"Ctrl+K"`) for easy hand-editing, and gets converted into the actual `CommandDef.recommended: Hotkey | null` in a later implementation step.
	- Modifier keys use Obsidian's public API `Modifier` type's values (`Mod` / `Ctrl` / `Meta` / `Shift` / `Alt`).
	- `command`/`option` are macOS's own names for these and don't exist as the type itself. (`command` → `Meta`, `option` → `Alt`)
	- `Mod` is a special modifier key that's automatically mapped to `Ctrl` (Windows) or `command` (macOS) depending on the OS. Specifying a literal `Ctrl` always locks it to the `Ctrl` key regardless of OS. The sample above's `Ctrl+N`/`Ctrl+P` are deliberately-fixed Emacs-style bindings.

### Block definitions

Based on the previous section's YAML file, statically define every command targeted by Hotkey Preset Assistant as one flat array.
```ts
interface CommandDef {
	block: string;                // Block identifier. Definitions sharing the same value are grouped into one table
	id: string;                   // The command's local ID
	name: string;                 // Display name (shown in the Command column)
	recommended: Hotkey | null;   // Recommended hotkey. If null, excluded from "Apply recommended", and the Recommended Hotkey column always shows "—"
	fullId?: string;              // Fully-qualified ID including the plugin ID. Optional — defaults to `${PLUGIN_ID}:${id}` if omitted. Used for commands your own plugin doesn't own (another plugin's or Obsidian's own)
}
```

- Since each element has a block identifier `block`, filtering by that identifier when rendering builds a separate list table per block.
- Giving `fullId` an ID combined with a plugin ID lets you include commands your own plugin doesn't own. For example, Universal Cursor Hotkeys shows Obsidian's own standard table-related commands as a "Table structure" block for user convenience (see the Table structure block in [Real-world example](/for-developers/hotkey-preset-assistant/uch-example) for a concrete example).
- Screen-rendering information (display order, heading text, initial collapsed/expanded state) isn't included in `CommandDef` itself. Based on the command definition file (YAML)'s `heading`/`defaultOpen`/array order from the previous section, the implementation keeps this as a separate block metadata array (distinct from `CommandDef`) and uses it when rendering.
	- Defined on the command-definition-file side: block display order (array order), block heading text (`heading`), initial collapsed/expanded state (`defaultOpen`)
	- Held on the screen side: the block's current collapsed/expanded state (changes with user action; initial value comes from `defaultOpen`; persisted to `data.json`, described later)
	- Depends on the static definition above: the display order within a block's list table is this static definition's own order.
	- Universal Cursor Hotkeys shows separate Hotkey Preset Assistants on separate screens by splitting which blocks appear on the "For everyone" tab vs. the "macOS (Emacs) Style" tab.
- Universal Cursor Hotkeys hasn't unified this, but ideally `id`/`name` should share a single definition matching the `addCommand()` definitions.
- `name` is the display name of a command your own plugin owns. When displaying it, use `CommandDef.name`'s value as-is.
	- A dynamic lookup via a registry reference (`app.commands.commands`) isn't needed.
	- Doing so automatically prepends the plugin's display name to the command's name, so instead of `Kill line` it would show up as `Universal Cursor Hotkeys: Kill line`.
	- A dynamic registry lookup is only needed when handling another command your own plugin doesn't own (e.g. the next section's `DisplacedCommand.commandName`, or a conflicting command's name in the Status column).

### Displaced commands data

Keeps the Displaced commands list table's content in the following shape, persisted to `data.json`.

```ts
interface DisplacedCommand {
	fullId: string;        // The full ID of the command that lost its hotkey (the Command column's link target). Same shape as CommandDef.fullId — the actual ID registered in `app.commands.commands` (e.g. 'editor:table-row-before', or 'that plugin's ID:command ID' for another plugin). Since the command that lost its hotkey is never owned by your own plugin, it's always kept in this fully-qualified form
	commandName: string;   // Same command's display name (shown in the Command column). Since the command that lost its hotkey isn't owned by your own plugin, get it via a dynamic registry lookup (app.commands.commands) per the previous section's rule
	hotkey: Hotkey;        // The hotkey that was taken away (shown in the Hotkey column)
	byCommandId: string;   // The local ID of the command that took it (your own plugin's CommandDef.id)
	byCommandName: string; // Same command's display name (shown in the Displaced by column). Since the command that took the hotkey is owned by your own plugin, use its corresponding CommandDef.name as-is per the previous section's rule (no dynamic lookup needed)
}
```

- Starts as an empty array.
- Added to this array when Override runs (described later). Not added if a record with the same `fullId` + `hotkey` combination already exists.
- Removed from the array by Restore, or by the cleanup process (described later).
- If you place the Displaced commands block on multiple screens (e.g. Universal Cursor Hotkeys' "For everyone" tab & macOS tab), build the set of command IDs belonging to `block`s your own screen uses from `CommandDef`, and decide whether to show each record by checking whether `byCommandId` is in that set.

### Hotkey data
The hotkey information used by the command block data (`CommandDef.recommended`) and the Displaced commands data (`DisplacedCommand.hotkey`) doesn't need its own declaration — it's defined in Obsidian's own public API (`obsidian.d.ts`).

- [`Hotkey`](https://docs.obsidian.md/Reference/TypeScript+API/Hotkey)
- [`Modifier`](https://docs.obsidian.md/Reference/TypeScript+API/Modifier)

```ts
import { Hotkey, Modifier } from 'obsidian';

// interface Hotkey { modifiers: Modifier[]; key: string }
// type Modifier = 'Mod' | 'Ctrl' | 'Meta' | 'Shift' | 'Alt'
```

The previous section's `HotkeyManager.setHotkeys(commandId, hotkeys: Hotkey[])` also requires this type. Note that `modifiers` here is an **array**. As mentioned in the previous section, `modifiers` coming from `bakedHotkeys` is a string, so you can't treat a current value read via baked data as a `Hotkey` as-is — it needs converting to an array. Your own recommended hotkeys (`CommandDef.recommended`) are already written in the `Hotkey` type from the start, so this conversion isn't needed for those.

### data.json data

- Each data block's collapsed/expanded state: one per command block. As many values as there are blocks. Defaults to the command definition file's `defaultOpen`
- Individual collapsed/expanded state: a single boolean shared across all blocks, not per-block. Defaults to hidden
- Displaced commands block collapsed/expanded state: a single boolean shared across all blocks, same pattern as Individual. Defaults to expanded
- Displaced commands information: the array of `DisplacedCommand` described above

## Display

### OS-dependent key chip representation
Every place that shows a hotkey as a key chip — the Recommended Hotkey / Current Hotkey columns' chips, the Displaced commands' Hotkey column, etc. — varies its representation by OS. Use Obsidian's own public API `Platform.isMacOS` to tell which.

| | macOS | Windows / Linux |
| --- | --- | --- |
| Modifier key notation | Symbols (`⌘` `⌥` `⌃` `⇧`) | Words (`Ctrl` `Alt` `Shift` `Win`) |
| Display order | Mod → Ctrl → Alt → Shift → Meta → regular key | Mod → Ctrl → Alt → Shift → Meta → regular key |
| The actual key `Mod` represents | `⌘` | `Ctrl` |
| How they're joined when shown | Modifier symbols concatenated, a space, then the regular key | Modifiers and the regular key joined with `+` |
| Example | `⌘⇧ K` | `Ctrl+Shift+K` |

- Key notation also differs by OS in some cases. For example arrow keys are shown as symbols across all OSes, but Backspace/Delete are shown as symbols (`⌫`/`⌦`) on macOS while staying as words on Windows/Linux.
- When comparing against data stored as the literal string `Mod`, resolve it to the platform-specific key (convert to `Meta` or `Ctrl`) before comparing.
	- Keeps `Mod` as the literal string `Mod`: hotkeys.json, and your own `recommended` definitions
	- Already has `Mod` replaced with the platform-specific key: `bakedHotkeys`, generated by `hotkeyManager.bake()`
	- Where platform resolution is needed: conflict-detection key comparison, filtering navigation into the Hotkeys settings screen (described later), recording into Displaced commands, and more
	- For example, you can't compare `recommended` and `bakedHotkeys` directly in conflict-detection key comparison. Use `Platform.isMacOS` or similar to convert `Mod` in `bakedHotkeys` to `Meta` or `Ctrl` before comparing.
	- Skipping this will silently fail to detect a match or conflict whenever `Mod` is involved.
	- Implementation mistakes have repeatedly been found where only the conflict-detection spot was resolved, and other call sites were missed.
- Implement key chips using non-anchor elements like `<kbd>` or `<span>`, and attach a click handler directly to the element if you want it clickable.
	- Using an `<a>` element shows the browser's/Obsidian's own link underline and link color as-is.
	- [Style definitions (CSS)](/for-developers/hotkey-preset-assistant/uch-example#css)'s `.uch-kbd`/`.uch-kbd-link` are written assuming this, and don't include an underline/color reset.

### Hotkey conflict detection
Hotkey conflict status is fetched and reflected in the display in real time, every time the screen renders.
1. Call `hm.bake()` every time the screen renders, to reflect the latest state
2. Build a reverse-lookup Map (`hotkeyId → commandId[]`) of "what's bound to which key" from `bakedIds`/`bakedHotkeys`, just once
3. For each key currently assigned to this command (fetched via an `effectiveHotkeys(commandId)` helper — just filters `bakedIds`/`bakedHotkeys` by the target command ID, the opposite-direction lookup from step 2's reverse Map; not limited to the recommended key, and includes all of them if there are multiple), look it up in this Map by its hotkeyId. Treat it as a "real conflict" only after excluding this command's own ID and commands that aren't actually registered right now (not present in `app.commands.commands` — e.g. leftovers from a disabled plugin)
4. (Only when there's exactly one conflicting command) To decide 🔵Used vs 🟡Used, count that other command's **total number of assigned hotkeys**. Separately from step 2's reverse Map, look up the array of assigned hotkeys corresponding to the other command's ID from `bakedIds`/`bakedHotkeys`, and check its length. If it's 1 (just the recommended key currently in conflict), it's 🟡Used; if 2 or more (it has other hotkeys too), it's 🔵Used

### Status / Action decision logic \{#status-action-decision-logic}
Using the above conflict-detection results, decide the command list table's Status column and the Individual column's button (= action) in the following order. `action` is used as-is both by the Set/Override implementation (described later) and by the **Apply recommended** button's bulk-apply target decision (`done`/`none` are excluded, only `set`/`override` are targets).

1. When no recommended hotkey is defined (`recommended === null`):
	- If some hotkey is currently assigned, run conflict detection on that current hotkey (or all of them, if there are several) — 🔴Conflict (pattern 1, action: done) if there's a conflict, 🟢Custom (action: done) if not.
	- If none is assigned, it's "—" (action: none).
2. When a recommended hotkey is defined, check whether the current hotkeys include the recommended key itself:
	- If included (the recommended key is already assigned): run conflict detection on that recommended key — 🔴Conflict (pattern 1, action: done) if there's a conflict, ✅Set (action: done) if not.
	- If not included, check whether some (non-recommended) hotkey is currently assigned:
		- If assigned: run conflict detection on that current hotkey (or all of them, if there are several) — 🔴Conflict (pattern 1, action: done) if there's a conflict, 🟢Custom (action: done) if not.
		- If not assigned: run conflict detection on the recommended key, and branch on the number of conflicting commands. 🔴Conflict (pattern 2, action: override) if 2 or more; if exactly one, 🔵Used or 🟡Used per the previous section's step 4 (either way, action: override); 🔵Available (action: set) if zero.

### Cleaning up Displaced records
At the moment the Displaced commands list table is shown, run a cleanup that excludes any record that's no longer actually Displaced.
- Every time the screen renders, if a Displaced record's "original command" already has some key again (e.g. from the user's own manual action), remove that Displaced record. The original command is no longer defenseless, so there's no more reason to keep the record.

### Preserving scroll position across re-renders
Many operations within the settings screen involve re-rendering the whole screen (rebuilding from `containerEl.empty()`). If you just re-render as-is, the screen jumps to the top on every operation, so save `containerEl.scrollTop` before re-rendering and write it back after rebuilding.

```ts
const scrollTop = containerEl.scrollTop;
containerEl.empty();
// ... rebuild ...
containerEl.scrollTop = scrollTop;
```

- The **Apply recommended** / **Set** / **Override** / **Restore** buttons
- When navigating away to a different screen, such as switching tabs, it's fine to reset the scroll position to 0.
- This scroll-position preservation is equally necessary even when Hotkey Preset Assistant occupies an entire dedicated page of its own, rather than being part of a shared settings screen (e.g. when it's registered as its own `type: "page"` entry via the declarative settings API). Assuming "there's no sibling content, so it doesn't matter" is wrong — the page itself can still scroll if there are enough commands or multiple command blocks, and skipping scroll-position preservation there still jumps back to the top on every re-render.

Toggling a heading's collapsed/expanded state (a command block heading, the Individual column's heading, the Displaced commands block heading) is implemented using the approach in the next section instead, so it doesn't need a full re-render or scroll preservation here.

### Avoiding layout breakage when toggling visibility
Use these 2 different mechanisms as appropriate for showing/hiding content via a heading click (toggling open/closed).
- For something you want to show/hide entirely — a whole block, or the whole Displaced commands table — use a `display: none`-based class (e.g. `.uch-hidden`).
- For something where you want to keep the column width but hide just the content — like each row's button in the Individual column — use a `visibility: hidden`-based class (e.g. `.uch-vis-hidden`).
- Using `display: none` for the Individual column removes only the data row (`<td>`) from layout while the heading row (`<th>`) stays, so the heading and data columns no longer line up and the table's columns break.

### Individual column's collapsed/expanded state, synced across multiple blocks
The Individual column's collapsed/expanded state is (per the `data.json` data described above) a single boolean shared across all blocks. Make sure every block's heading and column content on screen toggles together.
- If a single screen shows multiple command blocks at once, clicking one block's heading must update not just that block's own column visibility (the class-toggling above) but also the heading display itself (the ▶/▼ arrow) of every other block on screen.
- Rewriting only the clicked block's heading and forgetting to update the others causes a bug where the column visibility itself still toggles correctly (since it reads the shared boolean), but the heading's arrow display alone stays stale. This is easy to miss because nothing looks functionally broken.
- Rather than updating only the element at hand inside the click handler, it's more reliable to re-fetch every block's heading element on screen each time (e.g. via `document.querySelectorAll`) and update them all to the same new value.

## Navigation

The Individual column's **Open →** button, the command name/key chips, and the Displaced commands' **Assign** button all link to Obsidian's standard Hotkeys settings screen. Implement them as follows so the Hotkeys settings screen lands already filtered/searched.

### Linking to the Hotkeys settings screen (search by command name)
For the Command column's link, the Status column's conflicting command name(s), each of the Displaced commands' links, etc.:
1. Call `setting.open()` → `setting.openTabById('hotkeys')` in that order to open the Hotkeys tab
	- No delay is needed between these two — both can be called synchronously
2. Delay by one tick with `window.setTimeout(..., 0)` to wait for the tab's DOM to be built
	- Calling step 3 onward synchronously right after step 1 fails, since the tab's DOM isn't built yet
3. Set the command name on the tab's search component (`searchComponent`) via `setValue(commandName)`
4. Fire an `input` event on the search field (`inputEl`), like `search.inputEl?.dispatchEvent(new Event('input'))`, to make Obsidian's own filtering take effect

### Linking to the Hotkeys settings screen (filter by key)
For the Recommended Hotkey/Current Hotkey key chips, the Displaced commands' Hotkey column, etc.:
1. Call `setting.open()` → `setting.openTabById('hotkeys')` in that order to open the Hotkeys tab
	- No delay is needed between these two — both can be called synchronously
2. Delay by one tick with `window.setTimeout(..., 0)` to wait for the tab's DOM to be built
	- Calling step 3 onward synchronously right after step 1 fails, since the tab's DOM isn't built yet
3. Pass a filter in `{ modifiers, key }` form.
	- `modifiers` must be an array. Values coming from baked data (`bakedHotkeys`) — such as the Current Hotkey key chip — have `modifiers` as a string, so convert it to an array before passing it (the same caveat as the type difference mentioned earlier).
	- If the value passed comes from `CommandDef.recommended` — such as the Recommended Hotkey key chip — and may contain the literal string `Mod`, convert it to the platform-specific key (as described above) before passing it to the filter. Forgetting this means clicking a recommended-key chip that includes `Mod` won't match the filter, and filtering won't work.
	- This filter API is a private API whose name differs by Obsidian version. As the `HotkeySettingTab` interface declares both methods optional, branch by checking which method exists (feature detection) rather than branching on the Obsidian version number:
		- Call `tab.setActiveHotkeyFilter` if it exists (Obsidian 1.13+)
		- Otherwise call `tab.setHotkeyFilter` (Obsidian 1.12)
		- If you skip the existence check, set manifest.json's "minAppVersion" to "1.13.0".

## Actions

### Applying a hotkey (Set / Override) \{#applying-a-hotkey}
The button shown differs between **Set** and **Override**, but what happens when clicked is the same in both cases, as follows. (For **Set**, there are no conflicting commands, so steps 1 and 2 are effectively skipped, and you go straight to step 3 onward.)
1. For each conflicting command, remove just that key via `setHotkeys` (leave any other keys it has alone)
2. For each conflicting command, if removing that key leaves it with zero hotkeys, record what was removed as "Displaced" in your own plugin's settings (`data.json`). Don't add it if the same record already exists.
	- For the `hotkey` you record here, use the hotkey the conflicting command actually held (from baked data). If you use your own `CommandDef.recommended` value as-is instead, and `recommended` contains the literal string `Mod`, the pre-resolution value leaks straight into the Displaced commands table and subsequent navigation.
3. Using your own command's full ID (`CommandDef.fullId` if given, otherwise `${PLUGIN_ID}:${CommandDef.id}`), append the recommended key to its existing key array (don't remove existing keys — add to them, not replace them)
4. `hm.bake()` to apply the update
5. `hm.save()` to persist it (writes hotkeys.json)
6. `saveSettings()` to persist your own plugin's data (writes data.json)
7. Re-render the screen

### Bulk-applying (Apply recommended)
Each block's **Apply recommended** button runs the hotkey-applying steps above across every command in that block at once.
1. The targets are only the commands in that block whose Status/Action decision logic computed action `set` or `override` (`done`/`none` rows are excluded).
2. For each target command, run steps 1 through 4 of "Applying a hotkey (Set / Override)" above, in order.
3. Watch out for the case where multiple commands in a single bulk-apply pass share the same conflicting command.
	- If you optimize by doing steps 5-7's "`hm.save()` → `saveSettings()` → re-render the screen" only once at the end, make sure each command's conflict detection (`effectiveHotkeys`, etc.) sees the latest state. It needs to see changes from previously-processed commands as reflected by `hm.bake()`.
	- For example, if you skip calling `bake()` after each command, later processing reads a stale cache: it treats a key a previously-processed command already took from a conflicting command as if that command still had it, which can corrupt the conflicting command's hotkeys (e.g. re-adding a key it never actually lost) or miss recording it as Displaced.
4. Once every target command has been processed, `hm.save()` → `saveSettings()` → re-render the screen

### Restore
1. Build your own full ID from `byCommandId` (`${PLUGIN_ID}:${byCommandId}`), and remove just that key (`hotkey`) from that command's key array (leave any other keys it has alone)
2. Append that key to the existing key array of the command at `fullId` (already in full form) (add, don't replace)
3. Remove this Displaced record from the array
4. `hm.bake()` → `hm.save()` → `saveSettings()` → re-render the screen
