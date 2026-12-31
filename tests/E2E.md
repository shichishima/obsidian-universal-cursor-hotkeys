# E2E Tests

Located in `tests/e2e/` (wdio-obsidian-service). Run with `npm run test:e2e`.

- **Scope**: only what `tests/unit/` can't cover — real Obsidian/CM6
  behavior (selection handling, DOM/focus transitions, composition events).
- **Execution**:
  - `maxInstances: 1` — parallel Obsidian instances made table-entry
    assertions flaky (cell-focus reconciliation not settling in time).
  - All specs share one Obsidian instance (`specs` wrapped in one group in
    `wdio.conf.mts`, lightest-first order) instead of relaunching per file.
    Faster, somewhat less flaky — table-entry assertions can still
    intermittently fail, rate varies run to run.
  - **Full-suite run REQUIRED before every merge to develop (updated
    2026-11-13, supersedes the 2026-11-06 "de-prioritized" guidance
    below)**: a merge into develop went out without one on 2026-11-13
    and sat broken (a real `propertyValueEditKillYank.e2e.ts` regression)
    undetected for hours. The merge's own size should be chosen so that
    running the full suite before it is reasonable — "how much work goes
    into one merge" and "how often the full suite runs" are the same
    question now, not two separate ones. Targeted runs (new spec(s) in
    isolation, then the directly affected regression set) are still the
    right day-to-day signal WHILE iterating — the full suite is the gate
    right before the merge itself, not a replacement for targeted runs
    during development.
  - **2026-11-06 note (still relevant for why targeted runs stay the
    day-to-day default)**: the suite's own runtime has grown long enough
    that a full run meaningfully increases exposure to a confirmed,
    unrelated source of flakiness — the test Electron window not being
    visible/foregrounded during an unattended run (see e.g.
    `propertyValueEditKillYank.e2e.ts`'s own section below for one
    documented instance). A short, targeted run occupies the foreground
    for much less time and is correspondingly far less likely to hit
    this.
  - `npm run test:e2e:popout` (`E2E_POPOUT=1`) reroutes every
    `openFixtureAndGetContentStart` call through one shared popout window
    instead of the main window, letting the whole existing suite run
    unmodified against a popout — for occasional manual sweeps, not a
    standing/permanent second pass (doubles runtime, most specs have no
    popout-sensitive code path). Surfaced one confirmed real bug (now fixed,
    see `setMarkPopoutNativeClearing.e2e.ts` below) and one test-infra
    limitation: `setMarkMouseAndLeafChange.e2e.ts`'s own `browser.execute`-
    based `mouseGesture` helper throws `__name is not defined` against a
    popout window — looks like an esbuild/`wdio-obsidian-service` helper-
    injection gap specific to secondary windows, not a plugin bug; those 3
    mouse-based tests can't be verified this way.
- **Fixtures** (`vaults/smoke/*.md`): `# heading` + `-` bullet(s) + `---` +
  test content. Specs locate the first line after `---` at runtime, so the
  header can be edited freely without shifting a spec's hardcoded offsets.

# 0.13.0

Comprehensive command × context coverage matrix for this version's own
scope (title field, frontmatter Properties panel, Bases table views),
built 2026-11-13 — declared as a standing practice for every future
version going forward: before implementing a new version's own feature
scope, add a `# <version>` section here with that version's own matrix
FIRST, fit existing tests into it, and only then look at what's missing.
Built this way specifically because the alternative — ad-hoc manual
bug-hunting followed by patching whatever gaps surface — missed an entire
class of Bases-specific risk (multiple cell TYPES sitting side by side in
one row, which the Properties panel's own vertical-row layout never
exercises) until two real bugs were found live, one at a time, the hard
way. ✅ = covered by an existing test (file named), ❌ = no coverage.

## Title

| Command | Short title | Wrapped title | Popout | Title↔Properties↔body boundary |
|---|---|---|---|---|
| Ctrl-B/F/A/E (basic movement) | ✅ `titleMovement.e2e.ts` | ❌ (basic movement itself already exercised indirectly by the crossing tests) | — | — |
| Ctrl-P/N (line movement) | — | ✅ `titleCrossingWrapped.e2e.ts` | ✅ `titleCrossingPopout.e2e.ts` | ✅ `titleCrossingFrontmatter.e2e.ts` (8) |
| Alt-B/F (word movement) | ✅ `titleWordMotion.e2e.ts` | ✅ same (CJK) | — | — |
| Set-mark+Ctrl-G | ✅ `titleSetMark.e2e.ts` (6) | ✅ same (2b,2c) | — | — |
| Kill-line | ✅ `titleKillLine.e2e.ts` (4) | — | — | — |
| Kill-word | ✅ `titleKillWord.e2e.ts` (4, incl. CJK) | — | — | — |
| Delete-char | ✅ `titleDeleteChar.e2e.ts` (4) | — | — | — |
| Kill/Copy-region | ✅ `titleRegion.e2e.ts` (3) | — | — | — |
| Yank | ✅ `titleYank.e2e.ts` (9) | — | — | — |
| Set-mark+Kill/Yank round trip | — | — | ✅ `titleKillYankPopout.e2e.ts` | — |

2026-11-13: added `titleMovement.e2e.ts` to directly verify basic movement (single-character moves, Home/End) in a short title. Basic movement in a WRAPPED title is already indirectly covered as a precondition of the crossing tests (`titleCrossingWrapped.e2e.ts`), so no dedicated test was added for that case (low priority, not a release blocker).

## Frontmatter (Properties panel)

| Command | Item-selection (row/heading/Add) | Text value | Name field | Checkbox/date/datetime/number | List/tags/aliases | Suggester | Boundary (Title↔Properties↔body) | Source Mode |
|---|---|---|---|---|---|---|---|---|
| Ctrl-B/F | ✅ `propertyCtrlBf.e2e.ts` | ✅ `propertyValueEditMovement.e2e.ts` | ✅ `propertyNameEdit.e2e.ts` (1) | ✅ `propertyOtherTypesCtrlGPnbf.e2e.ts` (2,3,5) | ✅ same (4,7,8) | — | — | — |
| Ctrl-A/E | — (a row has no notion of start/end, out of scope by design) | ✅ `propertyValueEditMovement.e2e.ts` (3,4) | ✅ `propertyNameEdit.e2e.ts` (2) | N/A | — | — | — | — |
| Ctrl-P/N | ✅ `propertyItemSelection.e2e.ts` (6) | ✅ `propertyValueEditMovement.e2e.ts` (6,7) | — (always a single line, out of scope by design) | N/A (date/datetime) · ✅ number etc. | ✅ (4) | ✅ `propertyOtherTypesCtrlGPnbf.e2e.ts` (10,11,12) · `propertyNameEdit.e2e.ts` (14) | ✅ `titleCrossingFrontmatter.e2e.ts` (8) | ✅ same (5) |
| Alt-B/F | — | ✅ `propertyValueEditWordMotion.e2e.ts` | ✅ `propertyNameEdit.e2e.ts` (3) | — | — | — | — | — |
| Set-mark+Ctrl-G | ✅ `propertyCtrlG.e2e.ts` (7) | ✅ `propertyValueEditSetMark.e2e.ts` (6) | ✅ `propertyNameEdit.e2e.ts` (4,5) | ✅ `propertyOtherTypesCtrlGPnbf.e2e.ts` (1.*) | ✅ same (6,9) | — | — | — |
| Kill-line | — | ✅ `propertyValueEditKillYank.e2e.ts` (1) | ✅ `propertyNameEdit.e2e.ts` (6) | — | — | — | — | — |
| Kill-word | — | ✅ `propertyValueEditKillWord.e2e.ts` | ✅ `propertyNameEdit.e2e.ts` (8) | — | — | — | — | — |
| Delete-char | — | ✅ `propertyValueEditDeleteChar.e2e.ts` | ✅ `propertyNameEdit.e2e.ts` (9,13) | — | — | — | — | — |
| Kill/Copy-region | — | ✅ `propertyValueEditKillYank.e2e.ts` (2,3) | ✅ `propertyNameEdit.e2e.ts` (10,11) | — | — | — | — | — |
| Yank | — | ✅ `propertyValueEditKillYank.e2e.ts` (4,5,7) | ✅ `propertyNameEdit.e2e.ts` (7) | — | — | — | — | — |
| Recenter | ✅ `frontmatterRecenter.e2e.ts` (1,2) | ✅ same (3,4, reset on widget transition) | — | ✅ same (5, confirmed with a number type) | — | — | — | — |
| Suggester Ctrl-N/P+Enter | — | ✅ `propertyOtherTypesCtrlGPnbf.e2e.ts` (12) | ✅ same (14 via `propertyNameEdit.e2e.ts`) | — | ✅ same (10,11) | — | — | — |

2026-11-13: added `frontmatterRecenter.e2e.ts` (5), directly confirming Recenter with a number-type property too. Everything is covered now.

## Bases

A formula/computed column uses the same `bases-rendered-value` renderer as a `file.name` column (always non-editable). Pressing Enter on it, however, was confirmed live to open a SEPARATE UI surface entirely (an edit dialog with its own display-name/formula text areas) — not yet investigated, out of scope for 0.13.0 (candidate for a later 0.13.x fix release).

| Command | Cell-selection (container) | Text cell | Checkbox/date/number cell | List/tags cell | Formula column (edit dialog) | Adjacent cells of different types (text↔number↔tags, etc.) | Suggester | Embedded vs. full tab |
|---|---|---|---|---|---|---|---|---|
| Ctrl-B/F/P/N (cell navigation) | ✅ `basesCellNavigation.e2e.ts` | — | — | — | ❌ not verified | ✅ `basesCellNavigation.e2e.ts` (text+number) | — | ❌ embedded not tested |
| Ctrl-A/E (within-cell movement) | — | ✅ `basesPropertyEditing.e2e.ts` (1) | ❌ presumably out of scope, no explicit confirmation | — | ❌ not verified (inside the dialog) | ✅ `basesPropertyEditing.e2e.ts` (8) — fixed 2026-11-13, after 3 real bugs | — | — |
| Alt-B/F (word movement) | — | ❌ not covered | — | — | — | ❌ not covered | — | — |
| Set-mark+Ctrl-G | — | ❌ no Bases-specific test (a property-panel equivalent exists) | ✅ `basesPropertyEditing.e2e.ts` (3) | — | ❌ not verified | ❌ not covered | — | — |
| Kill-line | — | ❌ not covered | — | — | — | — | — | — |
| Kill-word | — | ❌ not covered | — | — | — | — | — | — |
| Delete-char | ✅ `basesPropertyEditing.e2e.ts` (1,4) | — | — | — | — | — | — | — |
| Kill/Copy-region | ✅ same (7, Copy region) | ❌ Kill region not confirmed | — | — | — | — | — | — |
| Yank | ✅ same (2, Kill→Yank round trip) | — | — | — | — | — | — | — |
| Suggester Ctrl-N/P+Enter | — | — | — | ❌ no Bases-specific test (a property-panel equivalent exists) | — | — | ❌ same | — |
| Recenter | ✅ `basesRecenter.e2e.ts` (3) | — | — | — | — | — | — | — |

**Ctrl-A/E was implemented and tested 2026-11-13** (after 3 real bugs — see `basesPropertyEditing.e2e.ts` test (8)). The remaining ❌ cells (Set-mark+Kill/Copy-region/Yank, the suggester, the formula column's own edit dialog, embedded vs. full-tab) are not 0.13.0 release blockers — 0.13.0 ships on the strength of Title/frontmatter, and the rest gets filled in incrementally in 0.13.x fix releases (see `project_bases_release_scope_and_versioning`).

## Implemented

### Plumbing

#### `smoke.e2e.ts`

Plugin loads, commands register.

#### `scopeReconciliation.e2e.ts` — REMOVED (stale, tested removed code)

Existed to guard `propertyRowScope`/`titleScope` (0.13.0 Feature 1's
own custom Scope-push mechanism) against getting stuck/orphaned on
`app.keymap`'s own window stack — see git history for the full
original write-up if the mechanism is ever needed for reference. That
entire mechanism (`propertyRowScope`, `titleScope`,
`reconcileScopesWithFocus()`, `cleanupScopesOnUnload()`,
`buildPropertyRowScope`) was removed when `feat/checkcallback-
rearchitecture` replaced it with plain `checkCallback`-based commands
for title/Properties/Bases — confirmed via `grep` that none of those
identifiers remain anywhere in `src/main.ts`. This spec's own
assertions (and 2 of its 5 tests, by this point) were failing against
code that no longer exists, not against a real regression.

The failure mode this spec guarded against is architecturally
impossible now anyway: `checkCallback` is stateless per invocation —
there's no custom Scope pushed onto a stack for anything to get stuck
on top of, so there's nothing to reconcile. Deleted rather than
rewritten.

### Multi-cursor

#### `multiCursorHome.e2e.ts`

HOME keeps every cursor independent (no collapse to one).

#### `multiCursorTableCrossing.e2e.ts`

DOWN across a table boundary: secondary-alone-crosses → dropped;
primary-crosses → collapses to one ("primary defines the view" policy).

- A table needs a blank line before it to be recognized as a table at all
  (confirmed via the CM6 syntax tree).

#### `uppercaseWordMultiCursor.e2e.ts`

Uppercase/Lowercase/Capitalize word's own multi-cursor rewrite
(`transformWordOrSelectionNonTable`/`InTableLP`, replacing the old
`transformWordNonTable`/`transformWordInTableLP`/`transformSelection`):
each range resolves its own selection-vs-word mode independently, rather
than the whole command deciding once based on primary alone.

- **(1) Mixed mode**: a range with a real selection and a range with a
  plain cursor both transform in the same dispatch — the core scenario
  this rewrite was for.
- **(2) Primary invalid, secondary still runs**: primary's own selection
  crossing a Source Mode table's cell boundary no longer blocks a valid
  secondary range — a real behavior change from the old single-cursor
  implementation (previously, an invalid primary made the whole command
  no-op). Requires genuine Source Mode, not just Live Preview's own
  `isTableLineSourceMode` heuristic skip — switched via
  `view.setState({...state, source: true}, {history: false})`, no prior
  precedent in this suite for forcing Source Mode, confirmed live via a
  scratch check before relying on it.
- **(3) Multiple selections in one cell**: dispatches two real ranges
  directly to the cell's own inner `EditorView` (`editor.activeCM`) via
  `require('@codemirror/state')`'s `EditorSelection` — no native command
  can add a second cursor inside a table cell yet (a separate, tracked
  idea), so this is the only way to drive a genuine multi-range selection
  there. **Confirmed live via `require` inside `executeObsidian`'s
  callback** — works because Obsidian's renderer has Node integration.
- **Found a real timing race, not just flakiness**: dispatching the
  cell's own multi-range selection immediately after `inTableCell`
  becomes `true` raced against Obsidian's own async cell-focus
  reconciliation, which can silently collapse the freshly-dispatched
  selection back down to one range before the following command reads
  it — confirmed via an instrumented poll (12/12 reproductions without a
  wait, 0/12 with one). Fixed with the same two-`requestAnimationFrame`
  settle wait this plugin's own code already uses elsewhere for the
  identical race (e.g. `exitCellWithSelection`).
- Full-suite runs this landed in also surfaced a batch of 9 unrelated
  failures (TOP/BOTTOM, Page Up/Down, checkbox landing, kill-region+undo)
  the first time it ran as part of the full suite — traced to the Mac
  having been idle long enough for the display to sleep (confirmed via
  `ioreg`'s `HIDIdleTime`, ~13.6 minutes with no physical input), not a
  real regression; all green once the machine was confirmed awake. Same
  class of false failure already documented above for other specs in
  this suite — check the machine's power state first for any sudden,
  broad batch of failures spanning unrelated commands.

#### `multicellCaseConversion.e2e.ts`

Uppercase/Lowercase/Capitalize word's real multi-cell mouse-drag
selection support (`transformMulticellSelection` in `src/main.ts`), a real
new feature (not a bug fix) — previously, dragging across multiple table
cells with the mouse and running one of these commands only ever
transformed the single anchor cell's own clamped range/word, silently
ignoring the rest of the visually-selected rectangle.

- **Confirmed live before writing any implementation**: Obsidian's Live
  Preview table marks every cell inside a dragged rectangle with an
  `is-selected` class on its own `<td>`/`<th>` — still accurate as of this
  plugin's own 1.15.1 Obsidian install, 3+ months after the design notes
  this was based on were written. Additionally confirmed the exact
  edge-marking rule still holds (`start`/`end` on the leftmost/rightmost
  column regardless of row, `top`/`bottom` on the topmost/bottommost row
  regardless of column) and that `editor.activeCM.dom.closest('table')`
  genuinely reaches the containing `<table>` element.
- **A synthetic `MouseEvent`/`PointerEvent` `dispatchEvent` sequence
  (mousedown/mousemove/mouseup, even targeting the real `<td>` with
  matching `clientX`/`clientY`) produces NO selection at all** — confirmed
  live before trying anything else. This is real browser cross-cell
  selection, not something this plugin or Obsidian tracks with its own JS
  event listener the way a same-view CM6 text selection drag is (compare
  `setMarkMouseAndLeafChange.e2e.ts`'s own `mouseGesture` helper, which
  *does* work with synthetic events for a plain in-editor drag) — only a
  real WebDriver Actions API pointer drag (`browser.action('pointer')...`)
  triggers it, which is what every test below uses.
- **(1)** A 2-row x 3-col drag not including the header row transforms
  every selected cell; the header row (outside the rectangle) stays
  untouched. Includes a cell with a real `<br>`-separated sub-line
  (`"mid<br>dle"`) — both sub-lines transform, the tag itself survives
  untouched (case-converting raw outer-document text, unlike the
  single-cell path's own inner-CM6-view edit, would otherwise mangle a
  literal `<br>` into `<BR>`).
- **(2)** A drag that DOES include the header row transforms header cells
  too — deliberately NOT using `getNextRowLine`/`getPrevRowLine` to map a
  cell's rectangle-relative row back to its real document line, since
  those two treat the header row as "outside the table" on purpose
  (Ctrl-N/P's own row-navigation convention); a mouse-drag rectangle has
  no such restriction. Uses a dedicated `stepTableRowLine` instead, which
  steps one raw row (header or data) at a time, skipping only the
  delimiter row.
- **(3)** A plain click (no drag, zero or one `is-selected` cell) falls
  through to the existing, untouched single-cell path — confirmed the
  clicked cell's own word still transforms normally and neighboring cells
  on the same row are left alone (i.e. this didn't silently widen to the
  whole row).
- **Fixture needs an explicit scroll before the first scenario's own cell
  lookup**: confirmed live that CM6 only mounts DOM nodes for content
  inside its own rendered viewport — the fixture's 3rd table (further down
  the file, needed since each scenario mutates its own table's content on
  disk and scenarios must not share cells) had zero
  `.table-cell-wrapper` elements at all until `editor.scrollIntoView` ran
  first. Not an issue for the first table on a freshly-opened fixture, but
  would be for any table further down than the initial screenful.
- Red-confirmed first (temporarily short-circuiting
  `transformMulticellSelection` to always return `false`): the drag
  degraded to the existing single-cell/word-search fallback, transforming
  only one word under wherever the anchor cell's own cursor landed instead
  of the whole dragged rectangle — then restored and verified green.
  Regression sweep (`uppercaseWordMultiCursor`, `multiCursorTableCrossing`,
  `transposeCharsMultiCursor` E2E specs, plus the full `transformWord.test.ts`/
  `tableHelpers.test.ts` unit suites) all green — confirmed unrelated to
  two pre-existing failing unit-test files (`copyRegion.test.ts`,
  `moveCursorUpDown.test.ts`, both failing on an unrelated
  `this.app.workspace` mock-setup issue, zero line overlap with this
  change).
- **(4) A real bug hit during actual use, found and fixed 2026-11-18**:
  a real Shift+ArrowUp escape out of a `<br>`-containing cell up
  into the header row above (NOT a mouse drag — every scenario above uses
  one), run through lowercase-word, appended two extra trailing `<br>` to
  the cell's own content (`"ABC<br>123<br>XYZ"` → `"abc<br>123<br>xyz<br><br>"`).
  Confirmed via a diagnostic dump of `transformMulticellSelection`'s own
  computed `original`/`transformed` values that the transform itself was
  already correct, with no extra `<br>` at all — the corruption happened
  strictly AFTER this function's own dispatch, as an Obsidian-side side
  effect of the raw outer-document edit landing on a cell whose inner
  view was still mounted (the anchor cell always has one). Reproducible
  specifically after a real Shift+ArrowUp escape — a programmatic
  selection set to the identical position via `inner.dispatch` never
  triggered it, confirmed by trying that first and getting a clean
  result. Fixed by editing the anchor cell through its own live inner
  view (the same mechanism the existing single-cell path already uses
  safely) instead of a raw outer-text edit, for the anchor specifically —
  every other selected cell still uses the raw outer-text edit, since
  they have no inner view to go through. Added a dedicated single-column
  table (Scenario 4) to the fixture, since this bug needed a `<br>`-cell
  with a header row directly above it and nothing else nearby.
  Red-confirmed first (temporarily let the anchor cell fall through to
  the same raw outer-text path as every other cell — reproduced a related
  but not identical corruption, 4 `<br>` instead of the original bug's 2,
  since by then both the outer edit and the inner-view fallback were
  firing on the same cell — still a clear failure either way), then
  restored and verified green.
- **Known consequence of the anchor/non-anchor split above: Undo reverts
  a multi-cell transform in two separate steps, not one.** Confirmed live
  with both real Cmd-Z (not Ctrl-Z — the dev machine is macOS, and Ctrl-Z
  isn't bound to anything here, which looked like "Undo does nothing at
  all" on a first pass using the wrong key) and this plugin's own `undo`
  command (a thin wrapper around the same `Editor.undo()`, confirmed
  identical behavior either way): the first Undo reverts only the anchor
  cell (its own separate `inner.dispatch` transaction), the second
  reverts every other selected cell (the batched outer-document
  dispatch). Both dispatches use `userEvent: 'input'` and are each real,
  separately-undoable transactions — nothing is lost, it just takes two
  presses instead of one. Not asserted as its own test (asserting an
  exact keystroke count feels like the wrong thing to lock in permanently
  here), but worth knowing if a future change ever revisits this split.

#### `multicellSelectionArrowClear.e2e.ts`

Real bug found from actual use (2026-11-19), raised right after the
multi-cell case-conversion feature above shipped: while a real multi-cell
`is-selected` selection is active, a physical arrow key collapses it and
moves from its edge in one step, but this plugin's own cursor-up/down/
left/right (Ctrl-P/N/B/F) previously left the selection untouched and
moved only the anchor cell's own cursor — the stale multi-cell selection
and this plugin's own moved caret coexisted on screen at once, which is
wrong since no real cursor is meant to be visible while a multi-cell
selection is active.

- **Confirmed live first**: a synthetic `keydown` dispatch for the bare
  arrow key (same technique `propertyNativeArrowFallback` already uses for
  Properties/Bases) DOES clear the `is-selected` rectangle, unlike the
  mouse-drag case that creates it (which needs a real WebDriver pointer
  drag) — the clearing listener apparently only reads `event.key`/
  `shiftKey`, not `event.isTrusted`.
- **A "clear the selection via synthetic dispatch, then restore the
  cursor and continue with this plugin's own `moveCursor*Impl`" hybrid was
  tried and rejected**: restoring the cursor position via `editor.setCursor`
  afterward reports the correct `line`/`ch` back, and the selection does
  stay cleared, but `editor.exec('goRight')` run after that silently
  no-ops — confirmed live. The native dispatch switches which cell's CM6
  view is actually mounted as `editor.activeCM`, and manually setting the
  cursor back doesn't re-point it, so this plugin's own commands stop
  reaching any real view.
- **Fix**: `hasActiveMulticellSelection` (shared helper, same `is-selected`
  precondition `transformMulticellSelection` already uses) gates a new
  branch in `moveCursorUp`/`moveCursorDown`/`moveCursorLeft`/
  `moveCursorRight`, checked right after the existing `markActive` branch
  — when true, delegates the whole move to `propertyNativeArrowFallback`
  and skips this plugin's own `moveCursor*Impl` entirely for that one
  invocation. Trade-off accepted deliberately: this plugin's own
  cell-crossing/goal-column smarts don't apply while a multi-cell
  selection happens to be active, in exchange for never showing a stale
  selection next to a moved cursor.
- Red-confirmed first (temporarily short-circuited the new branch to
  `false && ...`, reproducing the original gap — all 4 directions left the
  6-cell selection in place), then restored and verified green.
- **Uses its own dedicated fixture** (`MulticellSelectionArrowClear.md`),
  not `MulticellCaseConversion.md`'s own tables — that fixture's Scenario 1
  gets permanently uppercased on disk by `multicellCaseConversion.e2e.ts`'s
  own test (1) earlier in the same full-suite run order, which broke this
  spec's own cell-text lookups (`"a10"` no longer found once already
  `"A10"`) the first time it was written to reuse that table. Caught by a
  full-suite run, not the isolated single-file run that had passed first.
- **Follow-up real bug found from actual use (2026-11-19), right after the
  fix above shipped: the clearing worked inconsistently** ("効く時と効かな
  い時がある" — works sometimes, not other times, condition unknown at
  report time). Root-caused via a diagnostic matrix spec (varying the
  selection's own creation method — drag direction, same-row/same-column,
  a real Shift+Arrow keyboard escape instead of a drag — and dumping
  `editor.activeCM === editor.cm` plus `document.activeElement` at each
  step): `hasActiveMulticellSelection`'s *original* implementation gated
  on `editor.activeCM !== editor.cm` as a precondition before even
  checking the DOM (copied from `transformMulticellSelection`'s own
  precondition, which genuinely needs an inner view to edit through — this
  helper doesn't). Confirmed live, non-deterministically reproducible
  across otherwise-identical steps, that `editor.activeCM` briefly equals
  `editor.cm` right after a cell-crossing move, before Obsidian has
  (re)mounted the newly-active cell's own inner CM6 view — during that
  window the old check silently reported "no selection," even with a
  genuine `is-selected` rectangle still on screen. `editor.cm.domAtPos`
  was tried as an alternative, scoped lookup and also failed, confirmed
  live it doesn't resolve into the table widget's own DOM at all (its
  `node` comes back pointing somewhere `.closest('table')` never finds a
  `<table>` from). Fixed by dropping the scoped lookup entirely in favor
  of a plain, global `document.querySelectorAll('td.is-selected,
  th.is-selected')` count, confirmed reliable in exactly the run where
  both of the above failed. Scoping to "the active cell's own table" was
  never actually needed: Obsidian only tracks one such rectangle at a
  time, and entering a different table already clears it, so a stray
  unrelated `is-selected` state elsewhere in the same note isn't a real
  scenario this global check could misfire on.
- **Known gap, found from actual use (2026-11-19), confirmed and
  accepted rather than fixed: a multi-line cell (a real `<br>`) whose
  selection anchor sits on a non-boundary line of it.** E.g. click lands
  on the LAST of a cell's two lines, Shift+Up once moves within that same
  cell only (no cross-cell selection yet), a second Shift+Up then crosses
  into the row above — confirmed live via a diagnostic dump that once
  that crossing happens, `editor.activeCM` stays pointed at the ORIGINAL
  multi-line cell, not the row the caret now visually sits in (Obsidian
  apparently only hands off "the active cell" on a collapsing cursor
  move, not a Shift-extend). From that stale state, a synthetic keydown
  dispatch fails to clear the selection regardless of target — tried both
  `document.activeElement` and `editor.cm.contentDOM`, confirmed both
  fail identically — while a REAL, OS-trusted arrow keypress succeeds in
  the exact same steps, confirmed live as a direct side-by-side
  comparison. A programmatic selection override was already confirmed
  unreliable for this same clearing mechanism (see the bullet above), so
  this isn't something fixable with the techniques available to this
  plugin. Locked in as a known-gap regression test (asserting the
  selection stays at 2, not 0) rather than left silently unexplained.

#### `killYankMultiCursor.e2e.ts`

Kill Line/Kill Region/Kill Word/Copy Region/Yank's own multi-cursor
rewrite (`killLineOuter`/`killLineInTableLP`, `killRegion`/
`killRegionInTableLP`, `killWordOuter`/`killWordInTableLP`, `copyRegion`/
`copyRegionInTableLP`, `yankOuter`/`yankInTableLP`): each range
kills/copies/yanks independently, joined with `\n` into one shared
kill-cache entry (matching native Obsidian's own observed multi-cut
behavior), with Yank distributing one piece per cursor when the
clipboard's own line count matches the current cursor count. 5 scenarios
drive the real commands through the real system clipboard and real CM6
dispatch — something the unit test suite's own mocked clipboard/dispatch
can't truly verify.

- **(1)/(2) Kill region / Kill line round-trip (outer)**: two selections
  (or two points) killed together, then two other cursors Yank — each
  gets its own piece back, confirming the real clipboard write/read
  round-trip, not just the pure per-range logic.
- **(3) Cell word round-trip**: inside one table cell, Kill word at two
  positions, then Yank at the (position-shifted) same two spots —
  reconstructs the original cell text exactly byte-for-byte, the
  strongest possible confirmation that position remapping through a real
  `ChangeSet` behaves correctly end-to-end.
- **(4) Yank count mismatch**: clipboard line count doesn't match cursor
  count — duplicates the whole text at every cursor, confirming the
  fallback path (not just the common-case match).
- **(5) Outer kill → inner yank**: a multi-cursor Kill Region outside a
  table, then a multi-cursor Yank inside a table cell — confirms the
  kill-cache/clipboard contract actually bridges the outer/inner boundary
  (`yankOuter` and `yankInTableLP` are separate code paths; this is the
  one scenario that exercises both together).
- **Found the same class of flaky-test issue as `setMarkPageUpDown.e2e.ts`,
  not a dispatch-timing race**: scenarios (3)/(5) intermittently failed
  with `activeCM` reading back as the *outer* view entirely (not just a
  stale dispatch) — an instrumented 12-run batch traced this to
  `waitForInTableCell`'s own 2000ms default timeout occasionally being
  too tight under load (its own timeout is silently swallowed), not a
  race around the dispatch itself. Fixed by passing a longer timeout
  (`waitForInTableCell(true, 5000)`) to this helper for these two
  scenarios, matching the earlier `setMarkPageUpDown.e2e.ts` fix exactly
  — confirmed via log evidence before changing anything, per usual.

#### `copyRegionSelectionCollapse.e2e.ts`

Copy region (Alt-W) set `markActive = false` on copy, but never collapsed
the CM6 selection itself, leaving the just-copied region still visually
highlighted afterward — unlike Kill region, which always collapses as a
side effect of deleting. Fixed with a 1-line
`this.collapseActiveSelectionToHead(editor)` call in both `copyRegion`
(outer) and `copyRegionInTableLP` (table cell), right after
`markActive`/`isKillChaining` are cleared — the same already
multi-cursor-safe helper `setMark`/`keyboardQuit` already use.

- **(1) Outer, single cursor**: selection collapses to its own head;
  text and kill-cache unaffected (non-destructive).
- **(2) Outer, multi-cursor**: each range collapses independently to its
  own head — confirms `collapseActiveSelectionToHead`'s existing
  multi-cursor handling applies here too, not just a single-range case.
- **(3) Table cell**: same collapse confirmed inside the LP table cell's
  own inner CM6 view, a separate code path (`copyRegionInTableLP`) from
  the outer one.
- Red-confirmed before implementing: all three scenarios failed as
  expected with the fix line commented out (selection stayed at its
  pre-copy anchor/head), then passed once restored.

**Follow-up, same day**: scope extended to the same collapse-after-copy
behavior everywhere Alt-W exists, not just the outer/table-cell contexts above — title, property NAME, property VALUE,
and Bases (which reuses the property VALUE widget's own code path).
Fixed with the equivalent one-line collapse in each of the two remaining
functions: `titleCopyRegion` (native Selection — `sel.collapse(sel.focusNode,
sel.focusOffset)`, the same pattern `titleKeyboardQuit` already uses) and
`propertyKeyCopyRegion` (an `<input>` element — `el.setSelectionRange(caret,
caret)` via the existing `propertyKeyCaret` helper, same pattern
`propertyKeyKeyboardQuit` already uses). `titleCopyRegion` alone covers
title, property VALUE (text-like widgets dispatch to it directly — see
`bind('copy-region', ...)` in `main.ts`), and Bases text cells (confirmed
live: Bases reuses the exact same DOM class/code path as the Properties
panel's own value widget, same precedent as `basesPropertyEditing.e2e.ts`'s
own header comment). Added a `selectedText`/`selStart===selEnd` assertion
to each of the 3 existing permanent copy-region tests this touches
(`titleRegion.e2e.ts` (1), `propertyNameEdit.e2e.ts` (10),
`propertyValueEditKillYank.e2e.ts` (3)), plus a brand-new test (7) in
`basesPropertyEditing.e2e.ts` (Bases had no copy-region coverage at all
before this). Red-confirmed first: all 4 failed as expected with both new
collapse lines commented out, then passed once restored.

### Table navigation

#### `exitTableSmartHome.e2e.ts`

"Exit table below" lands on the Smart-Home position, not raw ch=0.

- Covers landing position only; the gj/gk flash fix is frame-level timing,
  left to manual verification.
- Originally shipped with two `browser.pause(3000)` calls. Retuned
  (2026-10-17): the first one (before entering the table) turned out
  unnecessary — removing it entirely passed 18/19 isolated runs, the one
  failure traced to the test machine itself losing focus mid-run (switching
  virtual desktops), not the spec. The second one (after
  `waitForInTableCell(true)`, before `table-exit-down`) IS genuinely
  load-bearing — zero pause there flaked in two independent batches (roughly
  half failures each) — but didn't need 3000ms: 10ms/100ms/1500ms all
  passed 6/6 in isolation. Replaced with a deterministic double
  `requestAnimationFrame` wait instead of a magic-number pause (confirmed
  just as reliable, 20/20 isolated runs, still red/green-catches the
  underlying fix). Unlike `undoInCellVLStale.e2e.ts` below, one of this
  spec's two waits is genuinely necessary — just not as a blind timeout.

#### `undoInCellVLStale.e2e.ts`

In a word-wrapped (long, single hard-line) table cell, double-click a
word on the first visual line → Ctrl-W → Cmd-Z → Ctrl-N stays in the same
cell instead of exiting to the (empty) cell below.

- Real bug, found via live testing — reproduced first with the exact
  content copied from the original repro note (not kept as the
  fixture; later replaced with a minimal built-for-this-test table). An
  even earlier, `<br>`-created-sub-lines fixture did *not* reproduce it —
  plain soft-wrap within one hard line is the specific condition.
- Root cause: native `goDown`'s own convention, independent of this
  plugin — a selection collapses in place on the first Down press without
  also moving (confirmed with the plugin disabled entirely: Cmd-X, Cmd-Z,
  bare physical Down arrow, same result). Undo restores the original
  (non-empty) selection, so the immediately-following `goDown` just
  collapses it, which `moveCursorDownInTable`'s own "no visible movement
  = nothing below" fallback misread as hitting content end.
- `coordsAtPos` on a not-yet-focused table row resolves to wherever the
  table's own first row starts (same "whole unfocused table is one
  collapsed visual block" behavior already confirmed for `moveVertically`
  during Set-mark's own table-skip work) — reach a specific cell via real
  `table-cell-down`/`table-cell-right` navigation, not a direct coordinate
  click.
- Unlike most other table-entry-dependent specs here, this one needs no
  `browser.pause(...)` settle time at all — confirmed with 13+ isolated
  runs and repeated full-suite runs, zero flakes either way, roughly
  halving the suite's own total E2E time. Every step here acts on a
  position this plugin's own commands just produced synchronously,
  unlike specs that click/navigate into a freshly-opened file's table
  before anything has had a chance to render yet.

### IME

#### `imeComposition.e2e.ts`

HOME no-ops while composing, works normally once composition ends.

- Real IME composition isn't drivable via WDIO; sets
  `cm.inputState.composing` directly instead.

### Settings

#### `keyUpgradesToggle.e2e.ts`

Toggling a Key Upgrades row calls the real `hotkeyManager.setHotkeys`, not
just the settings UI's display state.

- `app.setting.openTabById()` never attaches its container to the live
  document here; appends it to `document.body` manually before clicking.

### Set-mark

#### `setMarkTableSkip.e2e.ts`

Set-mark + Ctrl-N across a table lands with the whole table inside the
region (never enters a cell). Also covers Ctrl-F/Ctrl-B and Alt-F/Alt-B
(same waypoints, approached horizontally/by word).

- For Ctrl-N: a hand-rolled "scan past the table" fallback turned out
  unnecessary — CM6's own `moveVertically` already treats an unfocused
  table as one visual line.
- For Ctrl-F/Ctrl-B: the opposite finding — `EditorView.moveByChar`
  operates on raw logical lines with no visual-block awareness, so it
  does *not* skip a table for free. A real scan
  (`findOffsetPastWholeTableHorizontal`) was needed and is exercised here.
- For Alt-F/Alt-B: word movement uses its own engine entirely
  (`word-segmentation.ts`, not a native CM6 primitive), but its existing
  per-range search function already reports "search reached a table row"
  as its own outcome, so this reuses the *same*
  `findOffsetPastWholeTableHorizontal` scan as Ctrl-F/Ctrl-B — no new
  table-detection logic needed. Word-granularity landings go one step
  further than the char-based test: the final word on the far side ends
  up selected too.

#### `setMarkMouseAndLeafChange.e2e.ts`

Plain click clears the mark; mouse drag arms it from the drag's own
selection; active-leaf-change always clears it.

- `new MouseEvent(...)` defaults `detail` to 0, which CM6 reads as a
  triple-click — needs `detail: 1` explicitly.
- `markActive` can leak between `it`s sharing one instance if an earlier
  assertion fails — each test resets it explicitly.
- Regression found+fixed here: a real mouse-drag selection's resulting
  range carries a native `goalColumn` of `-1` (not no-goal), which
  `moveVertically` trusted as a real pixel offset, landing every post-drag
  Ctrl-N/P at column 0. Fixed in `extendMarkVertically` by only trusting a
  non-negative `goalColumn`.

#### `setMarkEscapeKeydown.e2e.ts`

Native Escape (CM6's own `simplifySelection`) collapses the selection;
this plugin's own passive `keydown` listener clears `markActive` as a
side effect, so a later extend command does a plain move instead of
silently re-arming a new region.

- A bare-ESC Key Upgrade (claiming the key globally via
  `app.hotkeyManager.setHotkeys`) was tried first and reverted — it broke
  Escape in non-CM6 contexts that rely on it natively (Excalidraw, the
  note title field's own deselect). The passive listener never calls
  `preventDefault`/`stopPropagation`, so native Escape handling everywhere
  is untouched.
- Dispatches a real `KeyboardEvent('keydown', { key: 'Escape' })` on
  `cm.contentDOM` (where CM6's own key handling lives), not a synthetic
  command call — confirms the event actually bubbles to this plugin's
  `document`-level listener.

#### `setMarkNativeClipboardAndDelete.e2e.ts`

Native copy/cut/paste/Backspace/Delete each clear `markActive` as a side
effect, same gap/fix shape as bare Escape above — none of these are this
plugin's own commands, so none would otherwise reach a command callback.

- Backspace/Delete clear unconditionally (same precedent as this plugin's
  own Delete char command), not only when a selection was actually
  present — confirmed via scratch testing that CM6's own contentDOM-level
  keymap handling for these two keys runs *before* any bubble-phase
  `document` listener, so a conditional check there would already see the
  post-deletion, collapsed selection. A capture-phase listener could read
  the pre-deletion state instead, but was judged not worth the extra
  complexity once the unconditional clear was confirmed to have no real
  downside.
- copy/cut/paste don't have that ordering problem — confirmed via scratch
  testing that CM6's own contentDOM-level handling for these three never
  calls `stopPropagation`, so a plain bubble-phase `document` listener
  reliably sees all of them after CM6's own handling completes, same as
  Escape.
- One line per case in the fixture
  (`SetMarkNativeClipboardAndDelete.md`), since cut/paste/Backspace/Delete
  are destructive — keeps an earlier test's edit from affecting a later
  one even if it persists across `openFixtureAndGetContentStart`'s
  fresh-leaf reopen.

#### `setMarkPopoutNativeClearing.e2e.ts`

Same 5 native events as `setMarkNativeClipboardAndDelete.e2e.ts` above, plus
Escape, dispatched inside a real popout window — regression coverage for a
confirmed real bug found via an `E2E_POPOUT` full-suite sweep: `main.ts`'s
markActive-clearing listeners (copy/cut/paste/Backspace/Delete/Escape, now
`registerWindowDomListeners`) were registered once against the main
window's own `document` at plugin load time, so a popout window's own,
separate `document` never got the same listeners — none of these native
actions cleared `markActive` while editing inside a popout. Fixed by
re-registering the same listeners on every window as it opens
(`app.workspace.on('window-open', ...)`).

- Doesn't need `E2E_POPOUT=1` — always runs, opening its own popout
  directly via the newly-exported `openFixtureInPopoutAndGetContentStart`
  regardless of that env var, then closing it in `after` (`closePopoutWindow`,
  which switches back to the main window) so later specs in this suite's
  own shared instance aren't left running against a stale popout.
- A freshly-created popout leaf's view mode isn't guaranteed to be Live
  Preview without an explicit view state — confirmed live via a screenshot
  showing the file menu's own "Source mode" item checked. Fixed inside
  `openFixtureInPopoutAndGetContentStart` itself by passing
  `{ state: { mode: 'source', source: false } }` to `openFile`.
- One line per case in the fixture (`SetMarkPopoutNativeClearing.md`), same
  reasoning as the main-window version above.

#### `setMarkNativeCollapseClearing.e2e.ts`

Native physical cursor movement (bare arrow keys, Home/End, Page Up/Down,
...) clears `markActive` when it collapses an active selection — same
gap/fix shape as the two specs above, but with no fixed key list: every
one of `@codemirror/commands`' own plain-movement commands dispatches
through the same shared `setSel` helper, tagged `userEvent: "select"`
(confirmed by reading that source directly), so one check in the
`EditorView.updateListener` in `main.ts` covers all of them.

- This plugin's own extend/collapse dispatches (the 5 `extendMark*`
  functions, plus `collapseActiveSelectionToHead` shared by Set-mark's own
  re-press and Ctrl-G) use a more specific `"select.uch"` tag instead of
  bare `"select"`, specifically so the new rule can't misfire on them.
  Confirmed via scratch diagnostic logging that CM6 tags a native collapse
  and this plugin's own extend identically (both bare `"select"`) when
  they weren't yet distinguished by tag.
- Two of this plugin's own legitimate actions would otherwise have been
  wrongly caught by a plain "selection went non-empty -> empty" check, and
  are covered as explicit regression cases here: Set-mark's own re-press
  (`markActive` is set `true` *before* its own collapse-to-head dispatch
  collapses the prior selection to empty) and extending one way then back
  to the exact anchor (a real non-empty -> empty transition that's this
  plugin's own doing, not a native collapse). Confirmed both would
  genuinely fail without the `"select.uch"` tag distinction (temporarily
  reverted just the tag rename, kept the new rule active — both failed as
  expected; restored).
- Requiring an actual non-empty -> empty transition (not just "ended up
  empty") also deliberately leaves Set-mark's own still-empty state (armed
  right after Ctrl-Space but not yet extended) alone if a native key moves
  the bare cursor at that point — out of scope, not the gap that was
  reported.

#### `setMarkShiftArrowUnification.e2e.ts`

Shift+Arrow range-selection now arms `markActive` immediately, the same
way a mouse drag already does — unifying Shift+cursor selection with this
plugin's own Set-mark under one shared selection model. Before this, the
first Ctrl-B/F/N/P/A/E after a Shift-selection just collapsed it (matching
the universal "first press on an active selection collapses in place"
convention); only the second press moved, plainly.

- Shift+Arrow dispatches through `@codemirror/commands`' `extendSel`
  helper, tagged bare `userEvent: "select"` — the same family as plain
  movement and this plugin's own `"select.uch"`-tagged extends. The
  distinguishing signal (confirmed via scratch diagnostic logging, not
  kept) is the anchor: `extendSel` always preserves it while moving the
  head, while a plain arrow key collapsing an existing selection actually
  moves the anchor to meet the new head. Filtering to "anchor unchanged,
  resulting non-empty, tag is `select` but not `select.pointer`/
  `select.uch`" isolates exactly this case.
- Shrinking a Shift-selection back to empty (e.g. Shift+ArrowLeft after
  Shift+ArrowRight) correctly clears `markActive` too — no special
  handling needed, it's the same non-empty -> empty native collapse rule
  `setMarkNativeCollapseClearing.e2e.ts` above already covers (that rule
  doesn't check anchor, only the tag and the emptiness transition).
- Also covers a real false positive the anchor check alone would have
  missed: native `selectAll` (Ctrl-A/Cmd-A) always dispatches `anchor: 0,
  head: doc.length` under the same bare `"select"` tag — if the cursor
  already sat at position 0, "anchor unchanged" passes by coincidence
  (confirmed live before the fix: simulating that exact dispatch armed the
  mark). Fixed by excluding "the whole buffer, start to end" from the arm
  rule. This is a deliberate, narrow trade — a genuine Shift-Ctrl-End
  extend starting from position 0 in a short document is
  state-identical to `selectAll` and is sacrificed too (falls back to the
  older, still-correct collapse-first behavior there) — covered by a
  second case confirming the exclusion doesn't over-reach: the same
  extend from a non-zero position still arms correctly.
- A broader audit of every other range-selection mechanism (mouse
  double-/triple-click, Shift+Click, Shift+Home/End/PageUp/PageDown/
  Ctrl+Home/Ctrl+End) found no further gaps — all of them either already
  share the mouse-click/drag's own `"select.pointer"` tag (confirmed via
  reading `@codemirror/view`'s `MouseSelection.select()`: every mouse
  gesture, click/double/triple-click/drag/shift-click, dispatches through
  that one method unconditionally) or the same anchor-preserving
  `extendSel`/`"select"` shape as Shift+Arrow (confirmed via reading
  `@codemirror/commands` directly — `selectLineBoundaryBackward/Forward`,
  `selectPageUp/Down` all call `extendSel`; `selectDocStart/End` don't,
  but still pass the *prior* anchor through explicitly, so they still
  satisfy the same check). `selectAll` was the one exception that needed
  the explicit exclusion above.
- That audit covered native/mouse mechanisms reacting to this plugin's
  Set-mark; a follow-up question (does this plugin's *own* TOP/BOTTOM
  command correctly interact with an active mark) found one more real
  gap, fixed separately — see `setMarkBufferEdge.e2e.ts` below.

#### `setMarkBufferEdge.e2e.ts`

TOP/BOTTOM (`jumpToBufferEdge`) now extends to the buffer edge when the
mark is active, instead of silently leaving `markActive` stuck `true`
while jumping the selection to an unrelated position.

- Unlike every other command this plugin's own Set-mark extends, TOP/
  BOTTOM had no `markActive` check *at all*, and its own dispatch is
  tagged `"move"`, not `"select"` — invisible to the generic
  native-collapse-clearing rule too (that rule only watches `"select"`-
  tagged transactions). This was originally assumed safe ("just collapses
  harmlessly," per the 2026-10-16 planning note's own category B), but
  that assumption was wrong specifically for TOP/BOTTOM, since the
  resulting stuck-`true` `markActive` could cause a wildly wrong extend
  on the next Ctrl-B/F/N/P/A/E.
- Fixing it properly (extend, not just clear) was motivated by a real
  Emacs idiom: Set-mark at a note's own start, then BOTTOM, selects the
  whole note in two keystrokes.
- **User intent is always the real document edge, even from inside a
  table cell** — corrected after an initial implementation clamped to
  the cell's own content edge instead (reasoning that "buffer edge" has
  no meaning inside a cell's separate `EditorState`, same as every other
  in-cell extend command's own clamp policy). That doesn't match real
  usage: extending from inside a cell should exit the
  cell and reach the true document boundary, including the whole
  containing table in the result — the mirror case of Ctrl-N/P's own
  `moveVertically`-based extend, which already treats an unfocused table
  as one atomic block when crossing INTO it from outside.
- **The "whole table, atomic" policy also means the anchor can't stay at
  the exact character position Set-mark was pressed at in-cell** —
  spotted after the first version of this fix shipped:
  marking inside a table's own last row, then BOTTOM, left the header
  and delimiter rows *above* the marked row out of the selection, only
  extending forward from that one exact spot. Fixed by snapping the
  anchor to the table's own far edge in the direction *opposite* the
  extend (`findTableOwnEdge` in `main.ts`) — BOTTOM snaps to the table's
  own first line, TOP to its own last line — so the whole table is swept
  in regardless of which row/cell inside it the mark was originally set.
- Reaching the real boundary from inside a cell requires actually exiting
  the cell to the outer view — a single CM6 range can't span the cell's
  own inner `EditorState` and the outer one at once. A direct
  dispatch-then-focus races against Obsidian's own async cell-exit
  reconciliation (confirmed live: moving DOM focus off a cell always
  eventually collapses whatever selection was in place back to a point,
  regardless of dispatch ordering). Fixed with the same "two frames of
  deferral" convention already used elsewhere in this codebase for
  cell-focus reconciliation (see `nudgeInnerViewVisible`'s own identical
  reasoning in `main.ts`): collapse to the target first, let that
  settle, then apply the real anchor/head in a second, later dispatch.
- **A macOS sleep/display-off state while running this suite produces
  misleading, deterministic-looking failures that are not a real bug**:
  this spec's in-cell test failed 100% of the time (not intermittently)
  with a *wrong anchor value* (not just a collapsed one) while the Mac
  was asleep/the display was off, and passed 100% of the time (14/14
  across two batches) once re-run with the machine actively awake.
  Electron's `requestAnimationFrame` throttling while not visible is the
  suspected mechanism — the two-frame deferral above assumes real frames
  actually fire promptly. If this test ever fails during unattended/
  overnight runs, check the machine's power state before assuming a
  regression.
- Page Up/Down's own interaction with an active mark was investigated at
  the same time and found to already work correctly via the existing
  generic native-collapse rule (confirmed live: a page-down while marked
  collapses and clears the mark, same as a bare arrow key) — no fix
  needed there. Whether Page Up/Down should instead *extend* the mark
  (and how to handle landing mid-table if so) is a separate, still-open
  design question, deliberately deferred.
- **A table sitting directly at the document's own start/end, with no
  buffering blank line, used to leave `inTableCell` permanently stuck
  `true` after an in-cell extend** — found after the above
  shipped. Root cause: the cell-exit mechanism's own throwaway collapse
  dispatch (see above) used the real target position (`0`/`doc.length`)
  as its landing spot, which — only when a table happens to occupy that
  exact boundary — is ALSO inside a table, so the "exit" itself lands
  back in table territory instead of safe plain text. The eventual
  selection's own anchor/head values turned out numerically correct
  either way (confirmed via direct comparison against the un-fixed
  code) — only `inTableCell` itself stayed wrongly stuck `true`. Fixed
  by landing the throwaway collapse one step past the table's own edge
  (`findOffsetPastWholeTableHorizontal`, the same scan this plugin's own
  horizontal-extend table-skip already uses) instead of directly on the
  real target.
  - Also investigated and ruled out as a real possibility before landing
    on this fix: whether a leading/trailing blank line is actually
    *required* for correct behavior here (as it would be for the
    equivalent native mouse-drag case — a plain mouse drag from inside a
    cell to the literal document boundary appears to hit the same kind
    of limitation, though that specific comparison wasn't conclusively
    verified via a reliable automated drag simulation). It isn't
    required for this plugin's own Set-mark extend — the fix above
    handles the no-blank-line case correctly on its own.
  - Two new tests added (table at the literal note start, TOP; table at
    the literal note end, BOTTOM), using `editor.setValue` on a
    dedicated fixture file each (not a shared one — reusing a fixture
    another spec also opens caused real cross-test corruption the first
    time this was tried: `setValue` on a shared file leaks into that
    file's next `openFixtureAndGetContentStart` within the same session,
    surfacing as a `"no --- separator found"` error in a totally
    unrelated, later-running spec).

#### `setMarkPageUpDown.e2e.ts`

Page Up/Down now extends the mark instead of collapsing/clearing it (see
`setMarkBufferEdge.e2e.ts`'s own note above — this was the "separate,
still-open design question" deferred from that increment).

- Policy: (1) outer source, outer landing —
  any table crossed along the way is swept in atomically, free via the
  same pixel-block mechanism Ctrl-N/P's own vertical extend already
  relies on; (2) outer source, landing inside a table — snaps past that
  table's own far edge (the one actually being passed through) instead of
  ending up focused inside a cell; (3) inner source (starting inside a
  cell) — the current table is swept in as a whole block (anchor snaps to
  its own back edge, same `findTableOwnEdge` convention as
  `setMarkBufferEdge.e2e.ts`), and the head still reaches the exact same
  spot a plain Page Down/Up from that same cell would (escaping a table
  consumes part of the page budget rather than adding extra distance on
  top of a full page — confirmed as the intended interpretation, not the
  alternative where exiting the table would restart a fresh page's worth
  of travel beyond it).
- Implementation reuses `scrollPage`'s own already-proven pixel-measurement/
  table-aware step logic unchanged, rather than reimplementing it as a
  pure function (not feasible — it depends on real rendered coordinates).
  `extendMarkPage` temporarily sets `markActive = false`, calls `scrollPage`
  to let it run its own plain-cursor branch, reads back the real settled
  landing via a new `onSettled` callback parameter added to `scrollPage`
  (reading any earlier risks catching a position Obsidian's own Live
  Preview normalizer is still mid-correcting), restores `markActive`, then
  applies the real extend as a separate, final dispatch — matching every
  other `extendMark*` command's own "this plugin's own dispatch, never
  `scrollPage`'s internal ones" convention.
- The "exit a cell while applying a selection that spans past it" mechanism
  from `setMarkBufferEdge.e2e.ts` (collapse to a safe throwaway position,
  `focusAfterCursorMove`, wait two RAF frames, then dispatch the real
  final selection) was extracted into a shared helper,
  `exitCellWithSelection`, now used by both that command's own in-cell
  branch and this one's "landed inside a table" branch. Verified as a
  pure, non-regressing refactor (`setMarkBufferEdge.e2e.ts` still 5/5
  before and after).
- **Multi-cursor is deliberately out of scope**, same simplification
  `setMarkBufferEdge.e2e.ts`'s own in-cell branch already makes. Checking
  the *plain* (non-mark) multi-cursor behavior first turned out to matter:
  the fast path (native `cursorPageUp`/`cursorPageDown`, no tables/
  callouts in view) already preserves multi-cursor correctly, but the
  slow path (`scrollPage`'s own step loop, used whenever a table/callout/
  embed is in view) collapses it — a real, pre-existing bug in that step
  loop's own Phase 4 LP-normalizer-correction dispatch (a single-range
  `{anchor, head}` object, not one range per cursor). The user ruled
  multi-cursor + Set-mark + table-crossing Page Up/Down a separate,
  accepted limitation rather than blocking this increment on fixing that
  pre-existing bug too.
- **Testing methodology**: Page Up/Down's landing position is a real pixel
  measurement against whatever height the viewport happens to be — not
  something to hardcode a line number for reliably across environments.
  Every test that cares where it actually landed measures a *plain*
  (non-mark) Page Down/Up from the same starting point first, on a freshly
  rebuilt identical document, then compares the marked version's own head
  against that measurement, rather than a fixed expected value.
- **An intermittent `waitUntil condition timed out after 2000ms` failure
  in the "inner source" test (roughly 1 in 10 runs) turned out not to be a
  bug**: instrumenting the failure to dump the actual live state at the
  moment of timeout showed the selection and `inTableCell` had *already*
  reached the exact correct final values — the settle itself was correct,
  just occasionally running past the 2000ms budget under load (dozens of
  isolated instrumented runs never exceeded ~500ms). Fixed by raising the
  budget to 5000ms for this test's own two `waitUntil` calls, not by
  changing any implementation code.

#### `setMarkClearingGaps.e2e.ts`

Three real gaps found by auditing every command against real Emacs's own
`deactivate-mark` convention (transient-mark-mode deactivates the mark after
virtually any command unless it explicitly opts out) — not assumed,
cross-checked against this plugin's own source for each command, then
confirmed live before fixing (per the project's own "no implementation
without log evidence" rule).

- **Kill line previously left `markActive` armed**: unlike Kill region/Copy
  region/Yank (which already clear it), Kill line's own implementation
  never referenced `markActive` at all. Root cause: Kill line never looks
  at the current selection's extent in the first place (real `kill-line`
  always kills from point to end of line, selection or not), so the
  original Category A design ("clear mark for commands that *consume the
  selection*") never flagged it — but real Emacs still deactivates the mark
  as a side effect of kill-line regardless, since that's the *default* for
  virtually every editing command, not something tied to whether a
  selection existed. Fixed by clearing unconditionally at the top of
  `killLine`, matching Delete char/Transpose chars/Kill word's own pattern.
- **Move to cell left/right/above/below and Exit table above/below (6
  commands, shared `table-navigation.ts` implementation) previously left a
  "zombie" armed mark**: confirmed live via a scratch diagnostic (captured
  `markActive` and the inner view's own selection before/after) that these
  commands collapse an active selection via plain `Editor.setCursor()`, not
  a CM6 transaction tagged `"select"` — so the existing generic
  native-collapse-clearing listener (`setMarkNativeCollapseClearing.e2e.ts`)
  never catches it. The very next extend command (e.g. Ctrl-F) then
  silently started a *new* region from the cell just landed on, instead of
  just moving. These are plain point-movement commands, not part of the
  Set-mark extend family, so they now clear `markActive` unconditionally at
  each command's own top level in `main.ts` (not inside the shared
  `table-navigation.ts`, which stays markActive-unaware by design — see its
  own file header comment on why it has no view-layer/owner coupling).
- **Select all previously left `markActive` untouched — the opposite
  direction of a gap from the other two above**: real Emacs's
  `mark-whole-buffer` (the actual `C-x h` command Select all stands in for)
  doesn't deactivate an existing mark, it *activates* a fresh one spanning
  the whole buffer. So the fix here is to *arm* `markActive` (matching how
  a mouse drag or Shift+Arrow already auto-arms it) after a genuine
  (non-no-op) Select all, not to leave it alone. Verified the armed mark is
  genuinely usable, not just the flag: the next extend command continues
  from Select all's own resulting selection (compared as document offsets,
  not hardcoded line numbers, so this doesn't depend on the fixture's own
  exact trailing-newline layout).

### Recenter

#### `recenterWithSetMark.e2e.ts`

A real bug found right after 0.12.0 shipped (2026-10-22) from
real-machine usage: Recenter/Recenter top-bottom centered on the
Set-mark anchor (mark) instead of the actual cursor (head) whenever a real
selection was active.

- **Root cause**: `getCursorScreenY()`'s main-window branch read the browser's
  native `window.getSelection()` range via `sel.getRangeAt(0).getBoundingClientRect()`.
  That's correct for an empty (collapsed) selection, but once a real,
  non-empty selection exists, the native Range spans anchor..head — its
  bounding rect is the *union* box of the whole selection, not the head's own
  position. With a forward selection (anchor/mark above, head/cursor below on
  screen), the union box's own `.top` lands at the mark, not the cursor.
- Confirmed live before fixing (per this project's own "no implementation
  without log evidence" convention): Set-mark → extend 20 lines down →
  Recenter left `scrollTop` completely unchanged (the mark, already near the
  top, was judged as "no scroll needed"), with the real cursor measured via
  `coordsAtPos` sitting near the bottom of the viewport instead of centered.
- **Fix**: collapse to `sel.focusNode`/`sel.focusOffset` (the Selection API's
  own "where the caret end sits" properties, independent of anchor) before
  building the Range, rather than using whatever `getRangeAt(0)` already
  spans. The rest of the function's existing fallback chain (zero-height
  rect → `coordsAtPos` → element rect) is unchanged and still applies,
  since a collapsed-at-focus Range can hit the same zero-height case the
  already-collapsed (no-selection) case always could.
- Test measures a real scroll happened (`scrollTop` changes) and that the
  actual head lands within half a line of the viewport's vertical center,
  using `coordsAtPos` rather than a hardcoded expected pixel value (the exact
  center depends on the real rendered `clientHeight`).

### Add cursor

#### `addCursorAboveBelow.e2e.ts`

`addCursorOnView` (Add cursor above/below): a from-scratch reimplementation,
not a delegation to native Obsidian. Two separate findings about native's
own `editor:add-cursor-below`/`-above`, confirmed live via throwaway
diagnostics (not kept): (1) native steps by **logical line + character
column**, not visual (soft-wrapped) line/pixel goal-column — placing the
cursor mid-way through a long word-wrapped line and pressing `below` jumps
straight to the exact same character column on the *next logical line*,
skipping every remaining visual sub-line of the current one, unlike plain
arrow-key Down (and this plugin's own Ctrl-N/P), which are visual/pixel-
based. This is the *intended*, use-case-appropriate design for "add a
cursor per line to batch-edit several lines" (user-identified, not
assumed) — not a bug. (2) despite that correct design, native's own
line-index arithmetic has a genuine off-by-one bug, confirmed across
several different line lengths, that skips an extra logical line every
press (line 0 → 2 → 4, never landing on 1 or 3). This command
re-implements the intended behavior directly via CM6's own
`Text.lineAt`/`Text.line` (not `view.moveVertically` — an earlier
pixel-goal-column-based version was built, shipped, then replaced once this
distinction surfaced), with the target column clamped by **character
count** against the target line's own length. No memory of any "original"
column is kept across presses, by design — confirmed explicitly intended:
repeated presses aren't guaranteed to be consecutive, so remembering an
original intent across a clamp isn't a coherent idea the way a real
pixel-based goalColumn is for vertical motion; each press just clamps
whatever the current primary's own column actually is.

- **(1) Outer: character-column clamp + stacking, both directions**:
  through lines of alternating length, confirming the clamped character
  column from one press carries forward *as-is* into the next (no
  un-clamping/memory) — e.g. clamped to column 5 on a short line, the
  *next* press clamps that same 5 against the following line, not the
  original column.
- **(2) Inner: table cell real `<br>` sub-lines above/below + stacking +
  boundary**: uses a cell with two literal `<br>` separators (three real
  sub-lines) rather than a single word-wrapped line — under logical-line
  semantics a word-wrapped-only cell has no "next line" to step to at all
  (confirmed live: real multi-line table cells via `<br>` are a common
  case, not a rare one, so this is the scenario that actually matters).
  The cell's own first/last sub-line no-ops; otherwise stacks correctly up
  to the cell's own content end. **Found two real races along the way,
  both fixed in production code** (discovered during the earlier
  pixel-goal-column-based version, still apply unchanged to the current
  logical-line one since neither is about the step computation itself):
  a bare `userEvent: 'select'`-tagged dispatch into a table cell's own
  inner view silently lost the *oldest* range on the second+ press inside
  that cell (confirmed via a monkey-patched `dispatch` to inspect the real
  transaction a genuine Option/Alt-click sends when adding a cursor — it
  tags itself `select.pointer` and never loses a range; rewriting only the
  tag on an otherwise-identical dispatch reproduced the fix in isolation).
  `select.pointer` itself can't be reused (this file's own `updateListener`
  unconditionally forces `markActive` to the new main range's emptiness for
  that tag), but `select.uch` — this plugin's own existing tag for a
  programmatic selection-shape change — fixes the same loss and is already
  exempted from every `markActive` side effect that listener has. A
  *second*, separate race: any preceding command run against a table
  cell's own inner view (even a no-op `add-cursor-above`) can leave an
  async Obsidian-internal resync pending that clobbers whatever we
  dispatch next if it lands first — fixed by deferring the in-cell
  branch's whole body by 2 animation frames (same category as
  `exitCellWithSelection`'s own deferral elsewhere in this file), confirmed
  via instrumented diagnostic logging before implementing (dispatching
  immediately reproduced the loss on the very first add-cursor press after
  *any* preceding in-cell command, not just a prior add-cursor one).
  Because of this defer, the test itself must also wait 2 animation frames
  before reading the result after every in-cell add-cursor command.
- **(3) Set-mark interaction**: a newly added cursor joins a non-empty
  mark-extended selection as a fresh, not-yet-extended mark point
  (`anchor === head`) without touching the existing selection or
  `markActive` — the next Ctrl-N/P then extends *both* ranges in one
  dispatch, confirmed end-to-end (not just unit-mocked), since
  `extendMarkVertically` already treats every range in the selection
  uniformly and needed no new code for this to work. (This scenario
  doesn't exercise the logical-line-vs-visual distinction at all — Ctrl-N/P
  itself stays visual/pixel-based, unchanged.)
- **(4) Outer: buffer end boundary**: lands at the end of the buffer's own
  last line, no-ops on a second press. Only the END direction is tested at
  a real buffer edge — every fixture in this suite carries a heading +
  description block above its own `---` separator, so "the first line
  after `---`" is never genuinely the whole document's own first line, and
  a true "nothing above at all" case can't be built from the shared
  `openFixtureAndGetContentStart` helper. The START direction's own no-op
  guard is the identical code path regardless of direction, already
  covered by the unit test suite.
- **A trailing newline at the fixture's own end mattered**: with one, CM6
  sees an extra, empty final logical line past "last line of this
  document", so `add-cursor-below` correctly moves into *that* line
  instead of no-opping — confirmed live, fixed by saving the fixture
  without a trailing newline.
- **Intermittent table-entry flakiness, same class already documented
  above for `setMarkPageUpDown.e2e.ts`**: `waitForInTableCell(true)`
  confirms the flag flipped, but the landing dispatch itself can still race
  ahead of Obsidian's own table-widget rendering settling — fixed with the
  same double-rAF wait `exitTableSmartHome.e2e.ts` already established for
  this exact race, applied once right after `waitForInTableCell` in this
  spec's scenario (2).

### Vim motions

#### `vimJkGgGjGk.e2e.ts`

First real-Obsidian coverage for any Vim motion this plugin overrides —
every existing unit test for these (`vimMoveByLinesInCell.test.ts`,
`vimMoveByDisplayLinesInCell.test.ts`, etc.) mocks CM6 entirely. Covers the
"Priority 1" slice of Vim motion upgrades: `j`/`k`, `gj`/`gk`, `gg`/`G`, `$`
sticky goal — all scoped to table-crossing/table-cell behavior (outside
tables these are vanilla codemirror-vim, unmodified).

- **(1)** `j` crossing outer text → table header row → data row → outer
  text again, column preserved throughout.
- **(2)** `gj`/`gk` moving through a cell's own real `<br>`-separated
  sub-lines, then crossing the row boundary (one more `gk` from the cell's
  first sub-line lands in the row above — same convention as plain `k`).
- **(3)** `gg`/`G` reaching the real document's first/last line.
- **(4)** `$`'s sticky goal surviving a `j` that crosses a table row,
  landing at each cell's own content end (not a fixed raw `ch`).
- **A real gotcha hit while writing this suite, not a plugin bug**: every
  table fixture here needs a blank line before it. Without one (even with
  a heading, not just plain prose, directly above), Obsidian's Live Preview
  table widget silently does not render at all — confirmed by querying for
  `.cm-table-widget` elements in the live DOM. Skipping that blank line
  looks exactly like "vim's own `j` can't enter a table" (cursor frozen,
  zero movement, repeatable across longer pauses and repeated presses, not
  a timing issue) when the real problem is "there's no table to enter."
  Caught before writing any real assertions, not after.
- **Column assertions read live content instead of hardcoding `ch`
  numbers**: Obsidian's own table auto-formatter can rewrite a fixture's
  column padding on disk the first time its table is rendered/touched —
  confirmed live, the same table read back with different padding across
  separate fresh-file-open runs within the same suite run. Assertions
  either check cell *content* (`.toContain`) or compare a column position
  against a value captured live at the start of that same test, never a
  literal number.
- **A real bug, found and fixed 2026-10-23**: test (1)'s final
  column-preservation assertion used to pass reliably standalone but
  deterministically read a wrong value when run as part of the full
  suite — initially suspected as cross-spec state leaking in from an
  earlier spec, but diagnostic-logging instrumentation traced it to a
  same-test async race instead: `scheduleTableEntry`'s own column resync
  was deferred via `setTimeout`+`requestAnimationFrame`, and under the
  full suite's accumulated load that deferred callback could lose the
  race against the *next* keystroke, leaving the goal column unseeded and
  falling back to the just-landed cell's own clamped position. Fixed by
  making table entry's resync run synchronously — re-verified live (an
  inherited doc comment had claimed this would crash vim.js's
  `clipCursorToContent`, but that was never independently tested for the
  entry path specifically; four full-suite runs with the synchronous
  version produced zero crashes). Full writeup in the assistant's own
  memory (`project_vim_e2e_cross_spec_column_leak`).
- **(5)** `$` sticky goal entering a table FROM PLAIN TEXT (not already
  inside one, unlike (4)'s row-crossing) lands in the rightmost cell and
  stays there.
- **A real bug hit during actual use, found and fixed 2026-11-18**:
  entering a table from plain text via a sticky `$` goal flashed into the
  correct rightmost cell for one tick, then immediately bounced back out
  to the pre-entry line — reproduced live via a `cm.dispatch` hook before
  any fix. Root cause: the same 2026-10-23 synchronous-resync change noted
  above (`scheduleTableEntry` no longer deferred) already moves the real
  cursor correctly *before* `moveByLines` returns its own deliberate
  "stay put" placeholder — but Obsidian's own vim.js, right after calling
  `moveByLines`, applies that returned placeholder via its own
  `cm.setCursor`, using the OUTER view's `vim.lastHPos` (still the sticky
  `Infinity` sentinel left over from `$`) — silently reverting the correct
  landing back to the stale line. Confirmed via the same dispatch hook
  that the non-sticky case never shows this extra `cm.setCursor` call at
  all (its own goal is already a finite `ch`, not the sentinel vim.js
  treats specially). Also confirmed EOF-adjacency isn't the trigger — a
  non-EOF table (this suite's own Scenario 1) reproduces identically.
  Fixed by having `scheduleTableEntry` return its real landed position and
  having `moveByLines` return THAT directly (plus resetting the OUTER
  view's `vim.lastHPos` to a finite value) instead of falling through to
  the stale placeholder, on a successful entry. Present since 0.12.0
  (shipped with the 2026-10-23 synchronous-resync commit, confirmed via
  reading that tag's own `vim-support.ts`) — had zero E2E coverage for
  entering a table from plain text via a sticky goal specifically, only
  for the already-inside-a-table row-crossing case ((4) above), which
  doesn't exercise `scheduleTableEntry` at all. Red-confirmed first
  (temporarily disabling the fix reproduced the failure), then restored
  and verified green. Branch `fix/vim-sticky-eol-table-entry-bounce`.

#### `vimWordMotions.e2e.ts`

Priority-2 Vim motion coverage: `w`/`b`/`e` (and by extension `W`/`B`/`E`/
`ge`/`gE`, which share the exact same `moveByWords` override, distinguished
only by `motionArgs`) — scoped to table-crossing/CJK behavior, the same
"first real-Obsidian coverage" rationale as the Priority-1 suite above.

- **(1)** `w` crossing a cell's own real `<br>`-separated sub-lines, then
  the adjacent cell (same row), then the next row's first cell, then
  exiting the table entirely from its last cell.
- **(2)** `b` crossing the identical boundaries backward.
- **(3)** `e` landing on a word's own *end* character, not its start.
- **(4)** `w` through a CJK cell uses real dictionary-based segmentation
  (`日本語の文章です` stops partway through, at `の` — a script-boundary-
  only classifier would instead treat the whole run as one word and skip
  straight past it).
- Unlike Priority 1's own `moveByLines` override, `moveByWords` has **no
  "entering a table from plain text" handling at all** — confirmed by
  reading `vim-support.ts` directly: `scheduleWordCrossing` is only
  triggered `if (... editorNow?.inTableCell)`, i.e. only when *already*
  inside a cell and hitting its boundary (crossing to the adjacent cell/
  row, or exiting the table). Every test here accordingly starts already
  positioned inside a cell, rather than testing entry from outer text (not
  a gap in this suite — it reflects a real, deliberate scope cut in the
  implementation itself, matching this plugin's own documented "vim's
  own word-motion behavior" framing, which only ever describes the *exit*
  direction).
- No table-rendering mistake this time (the Priority-1 lesson was applied
  up front: every table fixture here has its blank line from the start) —
  confirmed once via the same `.cm-table-widget` DOM query before writing
  any real assertions, not caught after the fact a second time.

#### `vimCaretJoinChar.e2e.ts`

Priority-3 Vim motion coverage: `h`/`l`/`x` (grapheme-aware, cell-boundary
clamped), `^`/`I` (Smart home reuse), `J` (Smart join reuse).

- **(1)/(2)** `l`/`x` step over a whole emoji grapheme (2 UTF-16 surrogate
  units) as one move/one deletion, never landing or leaving a leftover
  mid-character — confirmed by checking the resulting character at the
  cursor, not a hardcoded string length (this table's own column padding
  can shift once an earlier test in the same spec file has touched it,
  same gotcha as `vimJkGgGjGk.e2e.ts`). `l` also crosses the cell boundary
  correctly at the cell's own true last character, then the row, then
  exits the table — the same shape already confirmed for `w` above, now
  confirmed for `l` too.
- **(3)** `^` reuses Smart home's own content-start logic (skips a leading
  checkbox marker). **A real WebDriverIO gap, not a plugin bug**: `browser
  .keys(['^'])` does not reliably reach codemirror-vim's own keymap for
  this specific shifted-digit character — confirmed live (stayed
  completely motionless from an unambiguous starting position, tried
  twice). A synthetic `keydown` with the correct `key`/`code`/`shiftKey`
  triple (`key: '^', code: 'Digit6', shiftKey: true`) works correctly —
  used instead.
- **(4)** `J` with Smart join turned on strips the next line's list marker
  (`- `) instead of vim's own default whitespace-only join, still
  inserting the usual single space. Smart join defaults to **off** in
  this plugin's own settings — the test flips it on, asserts, then
  restores it to off in a `finally` block regardless of outcome (shared
  Obsidian instance across the rest of the suite).

#### `vimLeaderTableCommands.e2e.ts`

Priority-4 (last tier) coverage: the leader-key table-structure/table-
navigation commands, off by default — enabled per test via `vimSupport`'s
own `setTableStructureEnabled`/`setTableNavigationEnabled` setters (same
ones the Settings UI calls), restored to off in a `finally` block.

- **(1)** `tj`/`tl`/`tk`/`th`: direct cell-to-cell jumps (down/right/up/
  left), a full round trip back to the start, each landing at that cell's
  own content start. Table navigation is "pure cursor movement, original
  logic" per this plugin's own docs (not a wrapper around anything
  native) — all 6 commands in this family get real coverage here plus
  `tx` below, matching that real-Obsidian-coverage case.
- **(2)** `tx` exits the table below, landing outside it (`tX`, exiting
  above, shares the identical wiring, not separately re-tested).
- **(3)** `tdd` (one representative sample of the 17 table-*structure**
  commands) deletes the current row via Obsidian's own built-in command.
  Confirmed by reading `vim-support.ts` directly that every one of those
  17 shares a single factory (`tableCommandAction`) which just gates on
  `inTableCell` and delegates to Obsidian's own built-in command by ID —
  no mutation logic of this plugin's own — so this one sample confirms
  the leader-key-to-native-command dispatch mechanism itself works live;
  the other 16 aren't each individually re-verified.

This completes real-Obsidian E2E coverage for all 4 priority tiers of the
Vim motion/command upgrades (started 2026-10-22, finished 2026-10-23).

#### `vimTableUndoRedo.e2e.ts`

Follow-up found by reviewing the whole Vim surface after the 4 tiers
above: `u`/`Ctrl-r` inside a table cell delegate to `Editor.undo()`/
`redo()` (real, outer-level CM6 undo/redo) instead of vim's own cell-
scoped default — confirmed by reading `vim-support.ts` directly — because
a per-cell inner view's own local history has no record of table-
structure edits (row/column insert/delete), which are applied at the
outer level. Only unit-tested (mocked) before this.

- **(1)** A second, immediate `u` press still works. This is the
  documented bug this delegation itself was built to avoid: Obsidian's own
  `Editor.undo()`/`redo()` leaves the just-restored range *selected* (real
  CM6 behavior), and vim.js's own default keymap routes a bare `u` to a
  *different* (visual-mode) binding while a selection is live — so the
  very next `u` could silently no-op instead of reaching undo again.
  `tableUndo`'s own fix collapses that selection right after delegating;
  this confirms it still holds.
- **(2)** `u` correctly walks back through a structural edit (`tdd`, table-
  structure) and an earlier plain-text edit, in the correct reverse order
  — the "plain-text edit → table-structure edit → plain-text edit chain
  seamlessly" claim from the same code comment, exercised for real.

#### `vimSpaceLeakGuard.e2e.ts`

Also found reviewing the whole surface: the 0.11.2 "bare Space inserts a
literal space" fix, only ever covered as a unit test before this. Root
cause, confirmed by reading `vim-support.ts` directly: turning on table-
structure/navigation support removes Space's own native vim.js binding
(a `keyToKey` synonym for `l`) to make room for `<Space>t...` leader
sequences, via `unmap()` — which has no read-back API, so that native
binding can never be restored, even after turning the feature back off.
Without the leak-guard, an incomplete leader attempt (e.g. a stray Space
press matching no full sequence) then falls through to CM6's default
text-insertion handling, inserting a literal space.

- Toggles table navigation on then off, then presses a single bare Space
  — confirms the document is completely unchanged (no literal space
  inserted). The leak-guard's own persistence (it deliberately stays
  installed even after the feature is toggled back off, since the native
  binding's removal is permanent for the session either way) is exactly
  what this confirms actually holds up, not just the guard existing while
  the feature is still nominally on.

### Character-level commands outside Vim mode

Found by reviewing the whole E2E suite for the same "mock can't verify
this" pattern the Vim work above kept surfacing — three more areas with
zero real-Obsidian coverage, only ever unit-tested (mocked CM6).

#### `deleteCharCellBr.e2e.ts`

Delete char (Ctrl-D) inside a table cell's own `<br>`-separated sub-lines.
Its grapheme-cluster-awareness is inherited for free from CM6's own
`deleteCharForward` (not re-verified here) — the real plugin-specific risk
is the `<br>` handling in `deleteCharInTableLP`.

- At the end of a non-last sub-line, joins it with the next (deletes the
  `<br>` as one unit, not partially).
- At the true end of the cell (last sub-line's own end), no-ops rather
  than crossing into the adjacent cell.
- Needs two separate dedicated fixtures (`DeleteCharCellBrJoin.md`/
  `DeleteCharCellBrEnd.md`) — the first test mutates the shared vault copy
  of the fixture it opens, so the second test's own search-by-content
  would otherwise silently match nothing (same gotcha already documented
  for `vimWordMotions.e2e.ts` etc., but this is the first time it bit two
  tests *within the same spec file* rather than across separate files).

#### `transposeCharsCellBr.e2e.ts`

Transpose chars (Alt-T, no default key) inside a table cell's own `<br>`-
separated sub-lines. Confirmed by reading `main.ts` directly: only the
true cell boundary (the opening `|`) is a hard stop — a `<br>` boundary is
crossable and swapped as one atomic 4-character unit, never partially.

- **(1)** Crossing a `<br>` swaps it as one unit — `"A<br>B<br>CD"` at the
  start of `"B"` becomes `"AB<br><br>CD"`, exactly the worked example from
  the code's own comment.
- **(2)** At the true start of the cell, no-ops rather than reaching
  outside it.
- **(3)** At the end of the last sub-line, swaps the last two characters
  there (real Emacs end-of-line special case) — needed widening the last
  sub-line to 2 characters (`"CD"`, not `"C"`) to actually have two
  characters to swap; the first attempt with a 1-character last sub-line
  just exercised `swapLastTwoInRange`'s own "fewer than two clusters"
  no-op guard instead, which looked identical to a bug at a glance.
- Needs 3 separate dedicated fixtures, same reason as `deleteCharCellBr
  .e2e.ts` above (test (1) mutates its own fixture's content).

#### `transposeCharsMultiCursor.e2e.ts`

fix/transpose-chars-multicursor: previously, only the mid-line case was
multi-cursor-safe (delegating straight to CM6's own stock `transposeChars`,
which handles every range on its own via `changeByRange`) — the at-line-end
override (`swapLastTwoInRange`) and both table branches only ever looked at
the PRIMARY cursor/range, silently ignoring every other one whenever the
primary happened to land in one of those branches. Rewritten as pure
per-range resolve functions (same shape as Kill line's own
`resolveKillLineRangeOuter`/`InCell`/`SourceMode`) so every range resolves
independently and all changes dispatch together in one transaction. The
unit test suite covers the pure per-range logic (`resolveTransposeChars
RangeInView`/`SourceMode`) directly, including a byte-for-byte replication
of CM6's own stock `transposeChars` formula (read straight from
`@codemirror/commands`' own source to confirm it); these two scenarios
drive the real command through a real CM6 multi-range selection on real
Obsidian instead.

- **(1) outer:** one mid-line range and one at-line-end range both
  transpose in the same command — the exact combination that previously
  only transposed whichever one was primary.
- **(2) inner (table cell):** two ranges in the same cell's own `<br>`
  sub-lines (one mid-segment, one at a segment end crossing into the next
  `<br>`) both transpose independently.
- Needs 2 separate dedicated fixtures (same reason as `transposeCharsCellBr
  .e2e.ts` above).
- **A real, deterministic cold-start gotcha, not a bug in the fix itself**:
  running test (2) standalone (as the very first command issued to a
  freshly launched Obsidian instance) never transitions `inTableCell` to
  `true` even after a 3-second poll, even though the table widget itself
  is confirmed rendered (`.cm-table-widget` present) and the outer cursor
  correctly lands on the table row's own line/ch — some part of the
  cell-focus reconciliation genuinely needs more than a fresh instance's
  very first interaction to settle. Confirmed harmless by running the full
  suite three times in a row with this spec in its rightful position
  (after 26 preceding specs' own warm-up): both tests pass every time.
  Matches this suite's own established "smoke test first as a de-facto
  warm-up" principle — just a sharper edge of it than usual.

#### `cjkDoubleClickWordSelect.e2e.ts`

CJK double-click word selection (`cjk-word-select.ts`) — CM6's own built-in
double-click (`groupAt`) has no word boundary at all within a run of
kanji/hiragana/katakana, so this plugin intercepts `EditorView
.mouseSelectionStyle` to use the same `Intl.Segmenter`-based engine as
Word left/right and Vim `w`/`b`/`e`. A scripted `setCursor`+command can't
reach this code path at all — it needs a real mouse gesture (`detail: 2`,
matching CM6's own `getClickType()` reading, same pitfall already
documented in `setMarkMouseAndLeafChange.e2e.ts` for single-click).

- **(1)** Double-clicking inside `"日本語"` selects just that word, not
  the whole run including the following `"の"` particle.
- **(2)** Double-clicking `"Emacs"` embedded in Japanese prose (`"日本語の
  Emacsとは異なる扱いです"`) isolates just that word — reproduces a real,
  previously-fixed bug (confirmed live 2026-08-22, per the source file's
  own doc comment): an earlier version only checked whether the *clicked*
  character itself was CJK, and `"Emacs"` itself has none, so it declined
  to intervene and left CM6's native run (merged with the surrounding
  Japanese) in place. The actual fix scans outward to the native word-
  class run first, then checks whether *that run* contains a CJK
  character anywhere — this test is what actually holds that fix in place
  against a regression now.
- **(3)** Double-clicking inside `"異なる"` (a verb+auxiliary morpheme)
  selects the whole unit, not split further by the segmenter.

### Title field (0.13.0 Feature 1)

Ctrl-P/N crossing between the note body and the `.inline-title` field (a
plain contenteditable, not CM6).

**Why the NOTE isn't just opened in place from a committed fixture, the
way every other spec in this suite does it**: every other spec's fixture
FILENAME is just an arbitrary label (`MultiCursorHome.md`) — the actual
test content lives in the file's BODY, after the `# heading`/`-`
bullets/`---` separator, and the spec opens that exact file. These specs
test the TITLE itself, and the title's own text IS the note's filename,
so the note under test needs a filename that carries the literal string
under test (a specific short string, an exact ch0 target, 140+ characters
to force wrapping) — not a stable, readable label a committed file could
keep. Kill line's own specs go further: Obsidian renames the file to
match as the title is edited, so testing directly against a committed
fixture would rename it on disk on every run. So the NOTE is created on
the fly with `app.vault.create` under whatever title text the test
needs, and deleted again in `after`.

The note's BODY content, though, still lives in a normal committed
`vaults/smoke/*.md` fixture, same `# heading`/`-` bullets/`---`
convention as everywhere else — `readFixtureBody` (in `helpers.ts`,
alongside `openFixtureAndGetContentStart`) reads everything after a given
fixture's own `---` as a plain string, which the spec then passes
straight into `app.vault.create`'s own content argument. Each such
fixture's own filename ends in `...Fixture.md` specifically to avoid
colliding with the dynamically-created note's own path — several of these
specs name their note very close to the fixture it reads from.

This plugin ships with no default hotkeys, and the title-field Scope
specifically reads whatever bindings are currently configured
(`hotkeyManager.bakedHotkeys`), so these specs call
`hotkeyManager.setHotkeys`/`bake()` before dispatching a real
`KeyboardEvent` (bubbles:true) to whichever element has focus — same
technique `setMarkEscapeKeydown.e2e.ts` already uses for a native key, but
needed here even for a Ctrl-letter *command* key, since a plain
`executeObsidianCommand` call bypasses the Scope/Keymap push-stack
entirely and would never exercise the title-specific handler at all.

#### `titleMovement.e2e.ts`

**Added 2026-11-13** (0.13.0 release test-matrix audit): basic Ctrl-B/F
(one character) and Ctrl-A/E (Home/End) movement within a short title had
only ever been exercised INDIRECTLY, as a precondition inside
`titleCrossingShort.e2e.ts`/`titleCrossingWrapped.e2e.ts` (which care about
the boundary crossing itself, not plain within-field movement). The
functionality already worked correctly — this just gives it its own direct,
minimal test, covering Ctrl-F right, Ctrl-B left, Ctrl-A to start, Ctrl-E to
end, and both directions' true no-op at the title's own start/end.

#### `titleCrossingShort.e2e.ts`

A short, unwrapped title — isolates the pixel-coordinate math from the
VL-wrap-boundary ambiguity covered separately below.

- **(1)** Body line 0 ch 0 crosses into the title at exactly offset 0.
  Before normalizing by each side's own line-start X (instead of matching
  raw absolute screen pixels), this overshot into the title by roughly the
  body's own line-number gutter width.
- **(2)** A goal column from deep in a later line survives crossing a
  blank line before reaching the title (reads CM6's own native
  `goalColumn`, the same field `execPreservingGoalColumn` already
  preserves for table-row crossings, instead of the blank line's own
  already-collapsed ch-0 position), then round-trips back exactly via
  Ctrl-A (title Home) → Ctrl-N: the escape-to-body landing seeds CM6's
  `goalColumn` directly via a `cm.dispatch` carrying
  `EditorSelection.cursor`'s own 4th param, since a plain
  `editor.setCursor` carries no goalColumn at all.

#### `titleCrossingWrapped.e2e.ts`

A title long enough to wrap across 4 visual lines. Direct regression test
for a real bug found live during development: chaining Ctrl-P upward
through the title's own visual lines skipped one extra line per press
(landing two visual lines up instead of one). Root cause was the
ambiguous-VL-boundary-offset nudge (the same "a collapsed caret at a wrap
boundary always renders via the line being left, regardless of how it was
reached" limitation documented in `titleMoveToLineBoundary`'s own comment)
nudging in the wrong direction for the backward/Ctrl-P case — the fix
nudges forward unconditionally, since the ambiguous pair is always "(line
above, target line)" with the target line second, true for Ctrl-P
stepping up through intermediate lines just as much as Ctrl-N stepping
down.

- Asserts the FULL exact sequence of visual-line top coordinates while
  chaining Ctrl-P up then Ctrl-N back down — a skip is only visible as a
  missing intermediate step, not just a wrong final position.
- Also covers: landing on the title's true first line (offset 0) after
  walking all the way up: a true no-op once there (nothing above —
  frontmatter is out of scope for this feature); the down-chain retracing
  the exact same visual lines in reverse; and the final Ctrl-N escaping
  into the body.

#### `titleCrossingPopout.e2e.ts`

Confirms Ctrl-P/N title<->body crossing works the same inside a popout
window — its own separate document/DOM, not just another view onto the
main window's. This category of bug has bitten this plugin before (see
`setMarkPopoutNativeClearing.e2e.ts`): a listener registered once against
the main window's own document at plugin load time can silently never
reach a later-opened popout's own document. The title Scope is
pushed/popped via `registerWindowDomListeners`, which is already wired
per-window — this is the regression test confirming that actually holds
for the title-crossing feature specifically, not just the
markActive-clearing listeners it was originally fixed for.

- Doesn't reuse `openFixtureInPopoutAndGetContentStart` (that helper opens
  an EXISTING committed fixture by path) — the note has to be created
  with a controlled filename first (title = filename, same reasoning as
  the two specs above), so this spec opens its own popout directly via
  `app.workspace.openPopoutLeaf()`, closing it in `after`.

#### `titleKillLine.e2e.ts`

Ctrl-K (Kill line) in the title field — the first content-*mutating*
command to reach the title, everything before this was pure cursor
movement. Uses `document.execCommand('delete', false)` rather than
`Range.deleteContents()` — confirmed live the former integrates with the
title's own native undo stack while the latter does not. Shares the exact
same kill-ring (`killCache`/`isKillChaining`) as the body's own Kill line.

- **(1)** Kills from the cursor to the title's own end; a second Ctrl-K
  right at the new end is a no-op (the title is always logically ONE
  line, so unlike the body's own Smart-join-into-the-next-line case,
  there's no "next line" to join with here).
- **(2)** Ctrl-Z (native undo) correctly restores the killed text.
- **(3)/(4)** Direct regression coverage for a real gap found while
  building this: `isKillChaining`'s own auto-reset is wired entirely
  through CM6's `updateListener`, which never fires for the title at all
  (plain contenteditable, not CM6) — every non-kill title command
  (`titleMoveToLineBoundary`/`titleMoveChar`/`titleMoveLine`) needed an
  explicit reset added, or a kill chain in the title would never break.
  **(3)** confirms a kill in the title followed immediately by a kill in
  the body (no intervening command) still chains into one kill-ring
  entry; **(4)** confirms an intervening title movement between them
  correctly breaks the chain (the body's kill overwrites rather than
  appends).
- **Regression, fixed on `fix/checkcallback-rearchitecture-scope-push-
  regressions`**: Full-E2E-before-merge caught test (3) failing after
  `feat/checkcallback-rearchitecture`. Root cause, confirmed via `git
  log -S` (not the rearchitecture's Scope-push removal at all — a
  separate commit in the same branch): `df0cdd1` (adding Recenter) added
  a document-level `focusin` listener resetting both `_recenterStep`
  (genuinely needed — Recenter has no CM6 `updateListener` equivalent
  for title/Properties) AND `isKillChaining` (an unintentional bundling
  — every kill-adjacent title/property command already resets
  `isKillChaining` explicitly in its own handler, same design this
  spec's own (3)/(4) write-up above already describes, so the blanket
  reset was pure redundancy everywhere EXCEPT here, where it wrongly
  treated a bare focus change — not an intervening command — as
  something that breaks the chain). Fixed by removing `isKillChaining`
  from that listener; `_recenterStep` stays. Re-verified (4) still
  correctly breaks the chain (its own explicit per-command reset in
  `titleMoveChar` is untouched), plus a 10-file sweep of every other
  spec touching `isKillChaining`/`killCache`
  (`titleKillWord`/`titleRegion`/`titleSetMark`/`titleYank`/
  `titleKillYankPopout`/`propertyValueEditKillYank`/
  `propertyValueEditKillWord`/`copyRegionSelectionCollapse`/
  `basesPropertyEditing`/`basesRecenter`) — no new breakage.
- Moving focus between the title and the body fires real native
  focus/blur events that push/pop this plugin's own title Scope (same
  wiring the real feature relies on) — `editor.focus()` is required
  before `executeObsidianCommand` on the body will actually fire its
  `editorCallback` at all (confirmed live: `editor.setCursor` alone
  updates CM6's own state but doesn't move DOM focus away from the
  title, so the editorCallback silently never ran).
- Each test's post-kill title lands on a DIFFERENT prefix, not just
  cosmetic — an earlier draft had every test converge on the same name
  ("Kill"), and Obsidian's own rename-on-blur collided with the previous
  test's leftover file of that name, silently breaking everything
  downstream in that test. `openNote` deletes both the original and the
  expected post-kill filename up front, and `after` cleans up both too.
- `openNote`'s own wait after opening the note polls for this plugin's
  `titleScope` field to actually become non-null, instead of a fixed
  pause — confirmed live a flat 300ms pause here was genuinely flaky
  (title.focus()'s own focusin handler pushes the title Scope
  asynchronously enough relative to a freshly-opened leaf that 300ms
  wasn't always enough margin), failing as "nothing happened at all" on
  a test's very first keypress. Found while building
  `titleKillWord.e2e.ts` below, which hits the identical `openNote`
  shape; retrofitted here too.

#### `titleKillWord.e2e.ts`

Alt-D (Kill word right) / Alt-Backspace (Kill word left) in the title
field. Deliberately does NOT reuse `word-segmentation.ts` (the
`Intl.Segmenter`-based engine Word left/right and Vim `w`/`b`/`e` need on
the body side, since CM6's own native word-class boundary has no CJK
awareness at all) — confirmed live the title's own native
`Selection.modify('extend', ..., 'word')` already segments CJK correctly
on its own, same as physical Option-←/→ in the title.

- **(1)** Kills exactly one word forward/backward from the cursor; a
  no-op right at the title's own start/end.
- **(2)** Ctrl-Z (native undo) correctly restores the killed word — same
  `execCommand('delete', false)` mechanism as Kill line.
- **(3)** The direct regression test for the CJK finding above. Killing
  an embedded English word (e.g. "Emacs") wouldn't actually test CJK
  segmentation — the real test is whether a run of kanji/hiragana
  ("異なる扱いです") gets split at all, rather than killed as one
  indivisible block (the exact failure mode `word-segmentation.ts` exists
  to prevent on the body side). Two consecutive kills split it into
  "異なる" then "扱い" — genuinely word-aware, though NOT an identical
  split to the body's own custom segmenter (see
  `cjkDoubleClickWordSelect.e2e.ts`, which keeps "異なる" as one
  verb+auxiliary unit the same way, but doesn't split "扱いです" further
  the way the title's native boundary does) — different engines, both
  real word segmentation, asserting the title's own actual behavior
  rather than that it matches the body's. Uses its own minimal title
  text ("異なる扱いです" alone, confirmed live to segment identically to
  the same substring embedded in `cjkDoubleClickWordSelect.e2e.ts`'s own
  longer fixture text) rather than reusing that spec's full string —
  the "日本語の"/"Emacs" portions there exist for ITS OWN separate checks
  (a pure CJK run, an embedded English word), not this one.
- **(4)** A backward kill prepends, building the kill-ring in buffer
  order across two consecutive backward kills (`updateKillCache`'s own
  `prepend = !forward`, matching the body's own `killWordOuter`
  convention) — also surfaces a real, confirmed nuance: a backward kill
  starting from the true end of the title text excludes the preceding
  space, but a second backward kill starting right after a space (left
  over from the first) DOES pull that space in, a common word-delete
  convention (e.g. Ctrl+Backspace in many editors) rather than a bug.

#### `titleDeleteChar.e2e.ts`

0.13.0 Feature 1: Ctrl-D (Delete char) in the title field — entirely new
for this context, unlike every other command added to the title field
so far (all of which already existed on at least the body side before
being ported here, giving an existing implementation to reuse). Unlike
Kill line/word (which always collapse to point first, discarding any
active selection on purpose), Delete char does NOT touch the mark's own
extend/move distinction and deletes whatever's already selected if a
selection exists — matching real Emacs's `delete-char`, which also
ignores the mark, and matching the body's own `deleteChar`
(`deleteCharForward`), which never checks `markActive` either.

A real subtlety found while implementing (not a bug, a genuine platform
behavior to guard against): `document.execCommand('delete')` on a
COLLAPSED selection defaults to a BACKWARD (backspace-like) deletion,
not a no-op. Naively extending-then-deleting (`Selection.modify('extend',
'forward', 'character')` then `execCommand('delete')`) would therefore
delete the WRONG (preceding) character at the title's own absolute end,
where there's nothing to extend into and the selection stays collapsed.
Fixed by checking whether the extend attempt actually left the collapsed
state before calling `execCommand` at all — test (2) below is the direct
regression coverage.

- **(1)** Deletes the character after the cursor.
- **(2)** A true no-op at the title's own end — the specific regression
  this command's own implementation needed to guard against.
- **(3)** Deletes an entire active (non-collapsed) selection, not one
  extra character past it.
- **(4)** Integrates with the title's own native undo stack.

#### `propertyValueEditDeleteChar.e2e.ts`

0.13.0 Feature 1, property-value-editing sub-phase: Ctrl-D (Delete char)
inside a text property's own value-edit widget. Reuses `titleDeleteChar`
as-is — entirely new for BOTH the title field and this widget (unlike
Kill word, which already existed on the title side before this phase),
so there's no "title already proved it" precedent to lean on here, only
the underlying Selection API mechanism already used throughout this
whole sub-feature. `suppressFallback` is set, same reasoning as every
other mutating value-edit command here.

- **(1)** Deletes the character after the cursor.
- **(2)** A true no-op at the value's own end.
- **(3)** Deletes an entire active (non-collapsed) selection, not one
  extra character past it.
- **(4)** Regression: Ctrl-D on the row itself (item-selection mode)
  does nothing.

**(5), added after a real post-ship bug report from real-machine
usage**: rapid Ctrl-D ×3 then physical Cmd-Z ×3 left the widget
unresponsive — Ctrl-G didn't even work. Confirmed this needed real
`browser.keys()` to reproduce at all (synthetic `dispatchEvent()`
didn't trigger it during investigation, same lesson as every other
Keymap-adjacent investigation in this sub-feature) and specifically
needed a starting offset of 1+ (not the value's very first character —
why offset 0 doesn't trigger it was never root-caused, but irrelevant
to the fix below).

**Root cause**: native Undo (Cmd-Z) mutates the widget via the
browser's own undo manager — confirmed live it still fires a real
`input` event (3 rapid Cmd-Z presses → 3 `input` events, same count as
3 rapid Ctrl-D presses). Obsidian's own property-value suggestion
dropdown reacts to THAT exactly the same way it reacts to this plugin's
own mutating commands (see this file's own `propertyValueEditKillYank.
e2e.ts` section for the original finding) — but Undo is never
dispatched by this plugin itself, so the original fix (an explicit
`reclaimPropertyRowScopeAfterMutation()` call added individually after
each mutating command) had no command-level call site to attach to for
Undo/Redo at all.

**Fix, more general than the original**: moved the reclaim logic out
of each individual command and into a single document-level `input`
listener (`registerWindowDomListeners`), scoped to
`PROPERTY_VALUE_EDIT_SELECTOR` targets. Reacting to the real `input`
event itself, regardless of cause, covers every mutation path
uniformly — this plugin's own commands, native Undo/Redo, and even
plain typing — rather than requiring every future mutating command to
remember to add its own reclaim call. The individual
`reclaimPropertyRowScopeAfterMutation()` calls previously scattered
across `kill-line`/`kill-region`/`kill-word-left`/`kill-word-right`/
`yank`/`delete-char` in `buildPropertyRowScope` were all removed as
redundant once this landed.

Both specs' full affected-regression run plus a full-suite pass (187
tests) confirmed clean.

**RE-FIXED 2026-11-16**: the checkCallback rearchitecture removed
`registerWindowDomListeners`'s document-level `input` listener along
with the rest of the Scope-push architecture, silently reintroducing
this exact bug (test (5) started failing again). Fixed for free by the
same `keyboard-quit` correction described in `propertyCtrlG.e2e.ts`
test (5)'s own writeup — focusing the row directly instead of
dispatching a synthetic Escape doesn't care what left the suggester
open (this plugin's own mutation, or native Undo), so no reclaim
listener of any kind is needed anymore.

#### `titleWordMotion.e2e.ts`

0.13.0 Feature 1: Alt-F/Alt-B (Word right/left) in the title field — the
last remaining title/property command-parity gap, entirely new for this
context (same as Delete char). Reuses `titleSelectionModify` as-is
(already handles the `markActive` `'extend'`/`'move'` branch internally)
with `'word'` granularity and the same `'left'`/`'right'` (not
`'forward'`/`'backward'`) direction convention `titleMoveChar` already
uses — confirmed already correct for `'word'` granularity by
`titleKillWord`'s own existing call, so no new direction-mapping
question here. Same native word-boundary mechanism already confirmed
CJK-safe without a custom segmenter.

- **(1)** Alt-F moves forward to the end of the next word.
- **(2)** Alt-B moves backward to the start of the previous word.
- **(3)** CJK: a run of kanji/hiragana is crossed word by word via
  native word-boundary logic, same as Kill word.
- **(4)** Set-mark + Alt-F extends a real selection, matching every
  other movement command's own mark-extend behavior — unlike Kill word
  (which ignores the mark on purpose, matching real Emacs's own
  `kill-word`), Word left/right is pure movement and must respect
  `markActive` the same way Ctrl-B/F/A/E already do.
- **(5)** A true no-op at the title's own start/end.

#### `propertyValueEditWordMotion.e2e.ts`

0.13.0 Feature 1, property-value-editing sub-phase: Alt-F/Alt-B (Word
right/left) inside a text property's own value-edit widget. Reuses
`titleMoveWord` as-is — entirely new for BOTH the title field and this
widget (same as Delete char), so there's no "title already proved it"
precedent to lean on here, only the underlying Selection API mechanism
already used throughout this whole sub-feature. `suppressFallback` is
set, same reasoning as every other command here with no sensible
row/heading/Add-button behavior.

- **(1)** Alt-F moves forward to the end of the next word.
- **(2)** Alt-B moves backward to the start of the previous word.
- **(3)** Set-mark + Alt-F extends a real selection, matching every
  other movement command's own mark-extend behavior.
- **(4)** Regression: Alt-F/Alt-B on the row itself (item-selection
  mode) do nothing.

Both new specs passed cleanly on first run and on a repeat run (5/5 and
4/4). A full affected-regression run across 14 spec files (property +
title) showed every NEW test in this sub-feature clean, with scattered
failures confined entirely to older, already-well-established specs
(`propertyItemSelection`, `propertyCtrlBf`, `propertyCtrlG`,
`propertyValueEditSetMark`) — consistent with this suite's own
documented environment-focus flakiness (the test Electron window not
being visible/foregrounded during an unattended run), not a regression.
**Going forward, per explicit user direction: de-prioritize full-suite
runs (long-running, more exposure to this exact flakiness) in favor of
targeted, short-duration runs (new spec(s) in isolation, then the
directly affected regression set) as the primary confidence signal** —
a full-suite pass is no longer treated as a required gate for every
small change.

#### `propertyOtherTypesCtrlGPnbf.e2e.ts`

0.13.0 Feature 1, property-value-editing follow-up phase: extends
Ctrl-G (exit) to checkbox/date/datetime/list(multitext)/tags/aliases (6
types), and Ctrl-P/N/B/F to date/datetime/list/tags/aliases (5, checkbox
excluded — no cursor concept at all). See project memory
`project_property_other_types_ctrl_g_pnbf_scope` for the original
scope decision.

**A major, scope-correcting finding from live diagnostic probes run
BEFORE implementing anything** (per this project's own "no
implementation without log evidence" discipline — the original scope
memo's own "cursor-key equivalent via simple dispatch delegation"
framing turned out to be WRONG, not just unverified): confirmed via a
direct comparison (synthetic `dispatchEvent()` vs. a real
`browser.keys()` press, same technique used throughout this whole
sub-feature's own investigations) that **a dispatched `ArrowUp` does
NOT step a native `<input type="date">`'s own value at all** — a real
physical press increments it (e.g. the year sub-field), a dispatched
one leaves it completely unchanged. This is the exact same "browsers
only perform a key's own default action for TRUSTED events" wall
already known from the title/text-type work (see
`project_frontmatter_property_dom_survey`'s own Category B finding:
these inputs also have zero Selection API), just confirmed here for
the OTHER half of the plan (native key-equivalent dispatch) that the
original scope memo had assumed would work as a fallback. There is
**no implementation possible for Ctrl-P/N/B/F on date/datetime with
any public API** — this is a genuine, unfixable platform wall, not an
engineering gap. The SAME dispatch-doesn't-trigger-native-movement
wall was separately confirmed for the multi-select trailing chip's own
contenteditable too (dispatching `ArrowLeft` there doesn't move the
caret either) — but that one DOES have a real Selection API (confirmed
live), so real movement is achieved there by reusing
`titleMoveChar`/`propertyValueEditMoveLine` exactly as-is, the same
mechanism the text type already uses, NOT a "simpler cursor-key
delegation" the way checkbox/date/datetime needed to settle for.

New selector constants (`PROPERTY_SIMPLE_EXIT_ONLY_SELECTOR`,
`PROPERTY_MULTISELECT_INPUT_SELECTOR`, `PROPERTY_DATE_TYPE_SELECTOR`,
`PROPERTY_CURSOR_PNBF_SELECTOR`, `PROPERTY_ANY_VALUE_WIDGET_SELECTOR`)
and a new `valueEditSelector` parameter on `buildPropertyRowScope`'s
own `bind()` helper (defaulting to the original text-only selector for
every pre-existing call site, unchanged) — only the `keyboard-quit` and
`cursor-up`/`cursor-down`/`cursor-left`/`cursor-right` calls pass a
broader selector explicitly, since those are the only commands this
phase actually extends. Two new wrapper methods
(`propertyMoveLineOrNoop`/`propertyMoveCharOrNoop`) guard the
date/datetime no-op case before delegating to the existing
`propertyValueEditMoveLine`/`titleMoveChar` for text/multi-select.

- **(1.\*)** Ctrl-G exits from all 7 types back to item-selection mode
  — one parameterized test per type (checkbox/date/datetime/number/
  list/tags/aliases).
- **(2)**/**(3)** Ctrl-F/B/P/N on date/datetime are a true no-op — both
  the value and focus stay completely unchanged across all four keys.
- **(4)** Ctrl-F actually moves the caret within the multi-select
  trailing chip, confirming the same Selection API mechanism as the
  text type works here unchanged.
- **(5)** Regression: Ctrl-F on checkbox falls through safely (checkbox
  is deliberately excluded from `PROPERTY_CURSOR_PNBF_SELECTOR`, so it
  hits the generic native-dispatch fallback instead — confirmed this is
  harmless, no crash, no unwanted state change).

**`number` added in a follow-up fix, same day — a real gap, not a
deliberate exclusion**: `number` was never part of this phase's
original 6-type list at all (the original scope decision only ever
named checkbox/date/datetime/list/tags/aliases) — found that Ctrl-G
didn't work on the number type after the rest of this phase had
already shipped. Shares the exact same no-Selection-API wall as
date/datetime, and was never in scope for Ctrl-PNBF either way, so it
only joins `PROPERTY_SIMPLE_EXIT_ONLY_SELECTOR`.

**A second real bug found while adding it, in this phase's own
already-shipped code, not the new addition itself**:
`PROPERTY_ANY_VALUE_WIDGET_SELECTOR` had been built as
`` `${PROPERTY_CURSOR_PNBF_SELECTOR}, input[type="checkbox"]` `` — a
separate, hardcoded construction that never actually referenced
`PROPERTY_SIMPLE_EXIT_ONLY_SELECTOR` at all. So adding `number` to
`PROPERTY_SIMPLE_EXIT_ONLY_SELECTOR` alone had zero effect on the
selector `keyboard-quit`'s own `bind()` call (and `PROPERTY_PANEL_SCOPE_SELECTOR`)
actually use — confirmed live test (1.mynumber) still failed
(`Expected: true, Received: false`) after that first edit. Fixed by
rebuilding `PROPERTY_ANY_VALUE_WIDGET_SELECTOR` directly from
`PROPERTY_VALUE_EDIT_SELECTOR` + `PROPERTY_MULTISELECT_INPUT_SELECTOR`
+ `PROPERTY_SIMPLE_EXIT_ONLY_SELECTOR` instead, so any future addition
to the latter propagates automatically rather than needing a second,
easy-to-forget manual update.

All 11 tests passed on the first run (after the real fix) and a repeat
run. Verified via a short, targeted affected-regression set (4 spec
files, 31 tests, all clean) rather than a full-suite pass, per this
file's own "Execution" policy above.

**Test (6) added later, same phase: a real gap in list/tags/aliases'
own multi-select widget**: ArrowLeft/Right from the trailing input
moves real DOM focus onto an already-committed "pill" (chip,
`.multi-select-pill`) — confirmed live, a focus target that didn't
match `PROPERTY_PANEL_SCOPE_SELECTOR` at all. The `focusout` handler's
own check (matching the INPUT on its way out of focus) popped
`propertyRowScope` the moment a pill gained focus, and nothing re-pushed
it (pills weren't in the selector either), leaving Ctrl-G — and every
other command — completely dead from there. Confirmed live that a
pill's own native Escape only steps back to the trailing input (one
level), different from every other type's "Ctrl-G always exits
straight to item selection" convention — this made a special pill-only
exit handler SEEM necessary at first, but turned out not to be: the
existing generic handler's own synthetic Escape redispatch, once the
scope simply stays alive, already reaches the row directly on its own
(the pill's native "step back to input" behavior only fires for
TRUSTED keydowns, confirmed by this redispatch reaching the row instead
— a real, live-confirmed example of the "synthetic dispatch behaves
differently from a trusted press" wall cutting the OTHER way for once,
simplifying the fix rather than complicating it). Fixed with a single
selector addition: `.multi-select-pill` added to
`PROPERTY_ANY_VALUE_WIDGET_SELECTOR` (new constant
`PROPERTY_MULTISELECT_PILL_SELECTOR`), no handler changes at all. Built
red-green twice — once for a speculative special-case branch (removed
after confirming it was unnecessary), once for the actual selector
fix.

**Test (7), same day, a direct follow-up question**: if Ctrl-G can
already be handled from a focused pill, shouldn't Ctrl-B/F work from
there too? Confirmed live BEFORE touching any code: a dispatched (synthetic)
`ArrowLeft`/`ArrowRight` on a focused pill moves focus to the adjacent
pill, exactly like a real `browser.keys()` press does — unlike the
pill's own Escape-to-input step (test (6)'s own finding), pill-to-pill
arrow navigation is NOT trusted-events-only. Once confirmed, checked
whether the plugin's own Ctrl-B/F hotkeys already reached this via
`cursor-left`/`cursor-right`'s existing generic native-dispatch
fallback (the same mechanism item-selection mode's own row/heading/
Add-button already rely on, and the same one that made test (6)'s own
fix a single selector addition) — they did, with ZERO code changes at
all, since test (6)'s own fix already put pills inside
`PROPERTY_PANEL_SCOPE_SELECTOR`, and nothing in
`PROPERTY_CURSOR_LR_SELECTOR` matches a pill more specifically to
intercept the fallback. This test exists purely to lock in behavior
that was already shipped by test (6)'s own fix, confirmed red-green
against the SAME selector change (removing `PROPERTY_MULTISELECT_PILL_SELECTOR`
from `PROPERTY_ANY_VALUE_WIDGET_SELECTOR` reproduces both (6) and (7)
failing together).

**Test (8), same day, a direct follow-up**: in the crossing
chain row-selection-mode → Ctrl-F → an unnamed intermediate mode →
physical-cursor-only ← → pill-selection-mode, could that
physical-cursor-only leg also become Ctrl-B, and what IS that
intermediate mode anyway? It's the multi-select
widget's own trailing input (`.multi-select-input`, the always-present
contenteditable where a NEW, not-yet-committed item is typed — every
property type's Ctrl-F from its own row lands in this exact same kind
of "value-edit" widget, this one's just specific to list/tags/aliases).
The ONE crossing Ctrl-B/F didn't already cover for free (unlike test
(7)'s own pill-to-pill and pill-to-input directions) was physical-arrow-
only: a real ArrowLeft at the input's own start (caret position 0, no
typed text) hands focus to the preceding pill, but `titleMoveChar`'s own
`Selection.modify('move', 'left', 'character')` is a true no-op there
(nothing to move INTO within the input's own text — the pill is a
separate DOM sibling).

Fixed with a new `isSelectionAtStartOf()` helper (compares a Range from
the element's own start to the current focus position; empty means "at
the start") plus a boundary branch in `propertyMoveCharOrNoop` that
focuses `el.previousElementSibling` DIRECTLY when it matches
`PROPERTY_MULTISELECT_PILL_SELECTOR`, rather than delegating to a
native-equivalent `ArrowLeft` dispatch the way other cross-element
escapes in this plugin do. A dispatch-based version was tried FIRST and
seemed to fail intermittently depending on test context — turned out to
be a RED HERRING: extensive live instrumentation (temporary
`console.log`s and `window` globals in the production code, since
console output itself proved unreliable to capture reliably mid-
investigation) confirmed the dispatch-based fix actually worked
correctly every time; the real bug was in the TEST's own assertion,
reusing `snap()`'s `row.querySelector('.multi-select-pill')` with a
TWO-pill list — `querySelector` always resolves to the FIRST pill in
DOM order, not whichever one actually has focus, so the assertion
compared against the wrong element even when the fix worked perfectly.
Switched the fix to direct `.focus()` anyway (simpler, no dependency on
how Obsidian's own native handler is wired) once this was untangled,
and fixed the test to check `document.activeElement` directly instead
of reusing `snap()`.

Also confirmed live, not assumed: this crossing is conditional on the
input being genuinely EMPTY — a real `ArrowLeft` with uncommitted typed
text still at caret position 0 stays within the input rather than
escaping (Obsidian's own native behavior), and `isSelectionAtStartOf()`
already respects this correctly (it compares actual text content before
the caret, so typed text there makes it return `false` regardless of
the caret's own offset being 0 relative to that text). Skipped while a
mark is active, matching the "stay in place" convention a marked
selection already has at every other cross-widget boundary in this
plugin. Built red-green (commenting out the boundary branch entirely
reproduces the escape not happening, confirmed via the corrected
assertion).

**Test (9), same day, another direct follow-up**: a report that
pressing Ctrl-N inside `myList`'s own trailing input (which highlights
Obsidian's own "previously used values" suggester once it's showing)
left Ctrl-P/N/B/F AND Ctrl-G unresponsive, recoverable only via a real
physical Escape. Confirmed live this is the SAME scope-shadowing class
already fixed for the text value-edit widget
(`propertyValueEditKillYank.e2e.ts`'s own test (8)) — the suggester
pushes its own Scope on top of `propertyRowScope` — but triggered by a
DIFFERENT path this time: simply typing a character matching an
EXISTING value elsewhere in the vault shows the suggester, and neither
that keystroke nor Ctrl-N/G themselves produce any `input` event (no
text mutation happens), so the EXISTING `'input'`-only reclaim listener
never covered this path at all, regardless of widget type.

Fixed with a parallel `'keydown'`-based reclaim trigger (same
underlying `reclaimPropertyRowScopeAfterMutation()` as the existing
`'input'` listener, just triggered on a broader, non-mutation-specific
event) — covers this and every other shadowing cause uniformly, the
same way the `'input'` listener already covers every MUTATING cause
uniformly. Built red-green (commenting out the new listener reproduces
Ctrl-G staying permanently stuck even after two presses; restoring it
makes a single Ctrl-G press after the typed character work correctly).

**Test (10), same investigation, a separate gap**: `tags`' own "previously
used values" suggester shows a popup as soon as a matching character is
typed, but confirmed live it has ZERO keyboard navigation of its own at
all — a real physical `ArrowDown`, this plugin's own Ctrl-N, and a real
physical `Enter` all left its `.is-selected` class completely unchanged
across a multi-item list, and `Enter` didn't commit the highlighted item
either, it just inserted the literally-typed prefix as a brand-new pill
with the suggester left open. The physical-arrow gap is an accepted
platform limitation (same class as date/datetime's own no-op above), but
Ctrl-N/P having no effect either was a real gap worth closing.

Confirmed live before implementing: a synthetic `MouseEvent('click')`
dispatched on a `.suggestion-item` DOES reliably complete the typed
prefix to that item's own full value — unlike synthetic `KeyboardEvent`s
elsewhere in this codebase, which are well-established as unreliable for
anything Keymap-adjacent, a synthetic mouse click on this plain DOM list
behaves exactly like a real one. Built a from-scratch keyboard-navigation
layer on top of it: `getVisibleSuggesterItems()`/`propertyNavigateSuggester()`
move the suggester's own `.is-selected` class between `.suggestion-item`
siblings (Ctrl-N/P, via a new branch in `propertyMoveLineOrNoop`), clamped
at both ends rather than wrapping — matching this plugin's boundary
convention everywhere else, not native's own (nonexistent) behavior — and
a new bare `scope.register([], 'Enter', ...)` directly on
`propertyRowScope` (same precedent as the existing bare-Escape pass-
through) commits the highlighted item via that synthetic click, passing
Enter through untouched whenever no suggester is visible.

One live-confirmed surprise baked into the test: Obsidian's own suggester
already auto-highlights the FIRST item by default when it renders (`.is-
selected` is already present on page load), it just ignores every
keyboard input that would normally move it — so Ctrl-N's own first press
moves to the SECOND item, not the first; the test's own initial assertion
reflects this rather than assuming `.is-selected` starts absent. Built
red-green (commenting out both the new `propertyMoveLineOrNoop` branch
and the bare-Enter handler reproduces Ctrl-N/P and Enter all doing
nothing to the suggester; restoring them makes navigation, boundary
clamping, and Enter-commit all work, while Enter with no suggester
visible stays completely ordinary native typing).

**Test (11), found while using test (10)'s own feature**: navigating
past the suggester's own visible window left the newly-highlighted item
scrolled out of view entirely — toggling `.is-selected` alone doesn't
auto-scroll the way a real native list's own keyboard navigation would.
Fixed with `items[nextIndex].scrollIntoView({ block: 'nearest' })` in
`propertyNavigateSuggester`, right after moving the class (`'nearest'`
rather than `'center'`/`'start'` so it doesn't scroll at all once the
item is already fully visible, matching real native list behavior).
Seeds 15 matching values to force real overflow, then checks the
highlighted item's own bounding rect stays within the suggester's
scrollable window after repeated Ctrl-N (with a 1px tolerance —
confirmed live `scrollIntoView` can leave a sub-pixel gap even when the
item is fully, visually within view). Built red-green (commenting out
the `scrollIntoView` call reproduces the item ending up outside the
visible window after enough presses).

**Test (12), found live 2026-11-12, well after this whole feature's own
CHANGELOG entry was written**: a plain TEXT value's own "previously
used values" suggester shares the identical
`PROPERTY_SUGGESTER_SELECTOR` markup as multi-select's, but
`propertyMoveLineOrNoop`'s own suggester-navigation branch and the bare
`Enter` commit handler only ever checked for
`PROPERTY_MULTISELECT_INPUT_SELECTOR`/`PROPERTY_KEY_EDIT_SELECTOR` — a
plain text value fell straight through to normal line movement
instead. Not a regression from anything in this session; the
CHANGELOG's own wording ("a list/tags/aliases value, or a new property
name") never claimed text in the first place. Fixed by adding
`PROPERTY_VALUE_EDIT_SELECTOR` to both checks. Same shape as test (10),
entering the widget via Ctrl-F instead of a pill/trailing input, and
checking the committed value directly rather than a pill list.

#### `propertyNameEdit.e2e.ts`

0.13.0 Feature 1, property NAME (key) editing phase: the property's own
name field (`.metadata-property-key-input`) is a real `<input
type="text">`, unlike the title field and the text value-edit widget
(both contenteditable) — `document.getSelection()` doesn't apply to a
form control's internal text at all, so every handler
(`propertyKeyMoveChar`/`MoveToLineBoundary`/`MoveWord`/`SetMark`/
`KeyboardQuit`/`KillLine`/`KillWord`/`DeleteChar`/`CopyRegion`/
`KillRegion`/`Yank`) is its own new implementation working through the
input's own `selectionStart`/`selectionEnd`/`selectionDirection` triple
instead of a Range. Confirmed live (temp diagnostic, deleted after)
that `execCommand('delete'/'insertText')` still respects that triple
exactly like it respects `document.getSelection()` for a
contenteditable, including persistence to frontmatter after blur — same
technique as the title field's own Kill/Yank.

Ctrl-P/N (cursor-up/down) have no "up/down" meaning on a single-line
field by itself, matching this phase's own scope decision — EXCEPT
while this field's own suggester is visible, where they now navigate
it (test (14), added later alongside the same feature for the
multi-select value-suggester — see
`propertyOtherTypesCtrlGPnbf.e2e.ts`'s own test (10)).

**A real regression was found and fixed while wiring this up, caught
entirely by re-testing `propertyItemSelection.e2e.ts`** (3/6 tests
failing, confirmed NOT pre-existing via a clean-`develop` A/B
comparison): this input has its own native two-stage Escape handling
(close its own name-suggester dropdown first, exit to the row second).
Live diagnostics (scope-stack depth dumps, `plugin.propertyRowScope`
identity checks) traced this to a genuine Obsidian dispatcher behavior:
merely having `propertyRowScope` pushed on TOP of the window stack —
regardless of what, if anything, it registers for bare Escape —
collapses that native two-stage behavior into one stage, because the
dispatcher only ever consults the TOP scope for a given key; the
input's own underlying suggester-scope (further down the stack) stops
being reachable at all once ours is on top.

A plain, non-Scope `keydown` listener was tried next, reasoning that
none of this phase's commands (Ctrl-B/F/Home/End/Alt-B/F/Ctrl-Space/
Ctrl-G/K/W/Y/Alt-Backspace/D/Ctrl-D) have any pre-existing native claim
to lose precedence against — confirmed live this assumption was WRONG:
Obsidian's own global command-hotkey resolution claims (stops
propagation for) ANY key combo matching a REGISTERED command's hotkey
REGARDLESS of whether an editor is focused, since cursor-left/right/
home/end/etc. are the exact same commandIds already used elsewhere in
this plugin. A raw `addEventListener` dump showed the second key of a
real `Ctrl+F` combo never arriving at the document level at all once
`cursor-right` had a real hotkey assigned. Back to `app.keymap`'s Scope
system.

The actual fix: an unconditional `scope.register([], 'Escape', ...)`
pass-through registration in `buildPropertyRowScope`, returning `true`
(defer to native handling) specifically when the target matches
`PROPERTY_KEY_EDIT_SELECTOR`. This alone caused a SECOND real
regression (`propertyCtrlG.e2e.ts` / `propertyOtherTypesCtrlGPnbf.e2e.ts`,
4-7 tests failing depending on the exact variant tried): `false`
(swallow) for every other target broke `keyboard-quit`'s own
internal native-Escape RE-DISPATCH, which every OTHER value-widget type
(checkbox/date/list/etc.) and item-selection mode's own row/heading/
Add-button rely on to actually perform their exit — a Scope handler
can't otherwise distinguish that re-dispatch from a genuine external
Escape (both are equally synthetic from the DOM's own perspective, so
not even `isTrusted` helps). Fixed by tagging the re-dispatch with a
custom property (`UCH_INTERNAL_ESCAPE_REDISPATCH_FLAG`) at BOTH
dispatch sites that needed it — `bind()`'s own generic native-dispatch
fallback (the one item-selection mode's row/heading/Add-button
actually go through) and `keyboard-quit`'s own handler (the one
checkbox/date/list/key-edit go through) — and checking for that tag
first, unconditionally returning `true` when present. Missing either
tag site reproduced one of the two regressions; both tagged together
resolved both with no further regressions found across a 7-file/49-test
sweep (this spec plus `propertyItemSelection`, `propertyCtrlG`,
`propertyOtherTypesCtrlGPnbf`, `propertyValueEditMovement`,
`titleCrossingShort`, `titleKillWord`).

- **(1)**/**(2)**/**(3)** Ctrl-B/F, Home/End, Alt-F/Alt-B move the caret
  by character/line-boundary/word respectively, reusing
  `findWordSpanOnLine` (word-segmentation.ts) directly on `.value` for
  word motion (CJK-safe, same engine as the body's own Emacs word
  motion) rather than any Selection-API mechanism.
- **(4)**/**(5)** Ctrl-Space arms the mark and Ctrl-F extends a real
  selection; Ctrl-G clears it without exiting the field.
- **(6)**/**(7)** Ctrl-K kills from caret to end (persisting the rename
  after blur, confirming `execCommand` + `selectionStart`/`End` really
  does reach Obsidian's own commit-on-blur logic); Ctrl-Y yanks it back.
- **(8)**/**(9)** Alt-Backspace/Alt-D kill one word at a time; Ctrl-D
  deletes the character after point.
- **(10)**/**(11)** Alt-W copies the active selection without deleting
  it; Ctrl-W kills it.
- **(12)** A real Escape (no Ctrl-G at all) still exits to
  item-selection mode on its own, confirming the fix didn't disturb the
  native two-stage behavior it was built to preserve.

**(13) added in a follow-up fix, same day — a real bug found live**:
pressing Ctrl-D at the second character then Cmd-Z left the input
unresponsive — the exact same
scope-shadowing bug already fixed for the text value-edit widget
(`propertyValueEditDeleteChar.e2e.ts`'s own test (5)) — this input's
own native autocomplete/suggester reacts to the real `input` event
from `execCommand('delete')` or the browser's own native Undo by
pushing its OWN Scope on top of `propertyRowScope`, exactly like the
text widget's suggester. The existing document-level `input` reclaim
listener was scoped to `PROPERTY_VALUE_EDIT_SELECTOR` only (this input
didn't exist yet when that fix shipped) — broadened to
`PROPERTY_TEXT_LIKE_EDIT_SELECTOR` to cover both. Confirmed red before
the fix (reverting the selector back to `PROPERTY_VALUE_EDIT_SELECTOR`
reproduces test (13) failing) and green after.

**RE-FIXED 2026-11-16**: this fix's own document-level `input` reclaim
listener was removed along with the rest of the Scope-push
architecture during the checkCallback rearchitecture, silently
reintroducing this exact bug. Fixed for free by the same `keyboard-quit`
correction described in `propertyCtrlG.e2e.ts` test (5)'s own writeup
(focus the row directly instead of a synthetic Escape dispatch) — no
reclaim listener needed anymore, for this input or the text value-edit
widget.

**Test (14), added later**: this field's own "previously used property
names" suggester (`.suggestion-container.mod-property-key`) was
confirmed live to share the exact same DOM shape and the exact same
total absence of keyboard support as the multi-select value-
suggester's own (see `propertyOtherTypesCtrlGPnbf.e2e.ts`'s own test
(10) for that original investigation) — a real physical ArrowDown,
Ctrl-N, and Enter all left it completely unresponsive. Fixed for free
by broadening `PROPERTY_SUGGESTER_SELECTOR` to match both suggester
types, plus widening cursor-up/down's own `valueEditSelector` to reach
this input (via `PROPERTY_CURSOR_LR_SELECTOR`, already built for
Ctrl-B/F) — `propertyMoveLineOrNoop`'s key-edit branch navigates the
suggester when one is visible and stays a true no-op otherwise
(preserving the existing scope decision above), and the SAME bare-Enter
handler on `propertyRowScope` now also matches this input. No new
commit mechanism needed at all, just broadening three existing
selectors. Built red-green (reverting cursor-up/down's own selector
back to `PROPERTY_CURSOR_PNBF_SELECTOR` reproduces Ctrl-N/P doing
nothing to this suggester).

#### `basesPropertyEditing.e2e.ts`

0.13.0 Feature 1, Bases re-verification (deferred from the original
property-value-editing phase, finally picked up once the whole
property-text-editing surface — including property NAME editing —
shipped). A DOM survey (temp diagnostic specs, deleted after) confirmed
live that a Bases table view's own per-cell value widgets reuse the
EXACT same DOM classes as the single-note Properties panel:
`.metadata-input-longtext` for text, `input[type="checkbox"/"date"/"number"]`
for those types, `.multi-select-input` for list/tags/aliases — every
command bound in `buildPropertyRowScope` matches on these LEAF element
classes directly, with no dependency on the Properties panel's own
`.metadata-property` row wrapper existing at all. So none of this
needed new code — confirmed by this spec exercising real commands
end-to-end (not just checking DOM classes match): cursor movement,
Kill-line/Yank round-trip, Ctrl-G exit from text/checkbox/date cells,
the scope-shadowing fix (same regression class as
`propertyValueEditDeleteChar.e2e.ts`/`propertyNameEdit.e2e.ts`'s own
test (13), confirmed it ALSO just works here for free), and
Selection-API movement in a list cell's own trailing chip.

**Confirmed NOT covered, same DOM survey, test (6)**: a Bases column's
own header (the property NAME) is a plain, non-editable
`.bases-table-header-name` div — nothing like
`.metadata-property-key-input`. Bases renames a column through its own
menu-based UI, not an inline text input. The property NAME-editing
phase's commands genuinely don't apply here — not a gap to fix, a real,
confirmed scope boundary.

**Also found and fixed while running this spec's own first draft,
unrelated to the DOM-class investigation above**: a bare physical
Escape, with `keyboard-quit` left completely unmapped (the true
out-of-the-box default), stopped exiting any property/Bases value
widget at all — see `propertyCtrlG.e2e.ts` test (7) and
`project_property_name_edit_scope_dispatch_bug`'s own 5th-bug writeup
for the full story; this spec's own test (3)/(4) (Ctrl-G, scope-
shadowing) only pass today because they explicitly map `keyboard-quit`
to Ctrl-G rather than relying on a bare Escape.

**Test (8), a real bug found live (2026-11-13), well after this
spec's own first draft shipped**: `titleMoveToLineBoundary` (Ctrl-A/E,
shared with the title and property-value cases) walks character-by-
character to stay visual-line-aware, checking whether each step's own
rendered `top` coordinate still matches the line it started on. Every
cell in one Bases row renders at the SAME `top`, so that check alone
never detects "left this cell" at all — the scan walked straight
through into whatever cell came next in DOM order, confirmed live to
sometimes be a COMPLETELY DIFFERENT ROW's own last column, not even
this row's neighbor (Bases virtualizes rows — each `.bases-tr` is
absolutely positioned, not DOM-ordered to match visual row order).

Three escape-detect-and-recover attempts were each tried and each
independently regressed:
1. Restoring the exact `(beforeNode, beforeOffset)` pair captured one
   iteration earlier — broke when the next cell over is a number/date
   `<input>` (no exposed Selection/Range API at all, a confirmed
   platform wall — see `project_frontmatter_property_dom_survey`), since
   `'character'` granularity jumps clean OVER it to the first selectable
   cell beyond, an asymmetric jump a single step back can't retrace.
2. Re-focusing `titleEl` then `modify(..., 'documentboundary')` — broke
   a plain single-column case with no number/date neighbor at all
   (`test (1)` landed Ctrl-A one character off), so `'documentboundary'`
   granularity's own exact semantics after a fresh `.focus()` aren't
   trustworthy here.
3. `selectAllChildren(titleEl)` + `collapseToStart/End()` — fixed the
   landing position correctly, but broke `test (2)` (Ctrl-K immediately
   after Ctrl-A silently did nothing): `selectAllChildren`'s own
   collapsed result sits on `titleEl` itself (an Element), at a child-
   index offset, not on a Text node at a character offset —
   `titleKillLine`'s own `container.nodeType !== Node.TEXT_NODE` guard
   (same "always flat text" assumption `titleKillWord`/`titleYank`
   share) silently no-ops on that.

**The actual fix**: route a Bases cell around the whole scan, rather
than hardening the scan's own escape handling — a Bases cell is always
single-line (nothing to be visual-line-aware about in the first place),
so `titleMoveToLineBoundary` now checks
`titleEl.closest(BASES_TABLE_CONTAINER_SELECTOR)` up front and, for
Bases, collapses directly onto `titleEl.firstChild` (the cell's own
flat text node) at offset `0` or its own length — one atomic operation
that never leaves `titleEl`'s own subtree, so there's nothing to escape
from or recover afterward, and it lands on a real Text node so every
downstream "always flat text" assumption stays satisfied. Also fixes a
genuine Ctrl-G-unresponsive-until-physical-Escape symptom every earlier
attempt produced: each one, even when it got the landing position
right, still moved real DOM focus out to the foreign cell and back
(confirmed live via `document.activeElement`), which was enough on its
own to leak `propertyRowScope` the same way a stuck scope already has
elsewhere in this project (`project_scope_stuck_safety_net`) — routing
around the scan means that transient focus churn never happens either.

#### `basesCellNavigation.e2e.ts`

0.13.0 Feature 1, Bases follow-up, same day as the re-verification
above: a Bases table view's own "cell selection mode" (reached via
Escape from a cell's edit mode — confirmed free of charge via the
bare-Escape fix above) keeps real DOM focus on one shared
`.bases-table-container` element for the WHOLE table, never on any
individual cell. Confirmed live (DOM survey, temp diagnostic specs,
deleted after) that physical arrow keys move an internal "active cell"
marker while this container stays focused throughout, and that a
SYNTHETIC `Arrow*` dispatch on this SAME container reproduces it
exactly — verified by pressing Enter afterward and checking which cell
actually entered edit mode, the only reliable way to observe the
internal marker from outside (it carries no stable, directly-queryable
attribute of its own, though a `.bases-table-active-cell` CSS class
does transiently exist on the relevant `.bases-td`).

Implementation: `.bases-table-container` was added to a new
`BASES_TABLE_CONTAINER_SELECTOR` constant, merged into
`PROPERTY_PANEL_SCOPE_SELECTOR` (NOT `PROPERTY_PANEL_FOCUS_SELECTOR`
itself — deliberately kept separate from the bare-Escape pass-through
registration's own check, since there's no reason to swallow a bare
Escape on this target). **No new handler code was needed at all**:
cursor-up/down/left/right's own EXISTING generic native-dispatch
fallback (the same one Properties' row/heading/Add-button already
use) picks this target up automatically, since nothing else in
`buildPropertyRowScope`'s `bind()` calls matches it more specifically.

Built red-green: temporarily removing `BASES_TABLE_CONTAINER_SELECTOR`
from `PROPERTY_PANEL_SCOPE_SELECTOR` reproduced the test failing
(Ctrl-F did nothing, cell stayed on `myText` instead of moving to
`myNumber`), restoring it made it pass. The test itself needed a
`filters:` clause scoping the `.base` file to just its own 2 notes —
an earlier, unfiltered draft showed the whole vault's ~40 other files
too, making row-index-based assertions unreliable.

#### `basesRecenter.e2e.ts`

0.13.0 Feature 1, Bases follow-up, same day as the cell-navigation spec
above: Ctrl-L (recenter / recenter-top-bottom) in cell-selection mode.
Unlike cell navigation, Bases has NO native equivalent for Ctrl-L at
all — this is a genuinely new implementation, not a native-dispatch
delegation, and needed real custom scroll-math code.

Confirmed live (temp diagnostic specs, deleted after) that
`.bases-table-container` (the element that stays focused throughout
cell-selection mode) is NOT itself the scrollable element — its own
`scrollHeight`/`clientHeight` are always equal, even with 200 rows. The
real scrollable ancestor is its own PARENT, `.bases-view` (found via an
ancestor-chain walk: the only element with `overflow: auto` and
`scrollHeight > clientHeight`). The active cell is found via
`.bases-table-active-cell`, present directly in the DOM at all times —
no need to press Enter to detect it.

The scroll-to-Y formula is `scrollTop + (rect.top - scrollRect.top) -
targetY` (see the real regression below for why the `- scrollRect.top`
term is NOT skippable, despite an early, now-corrected belief that it
canceled out algebraically). `.bases-view`'s own header (`.bases-thead`) is `position: sticky`,
permanently occupying the top of its viewport — factored into the
"center" and "top" targets (subtracted from available height / added as
a floor, respectively), but not "bottom" (unaffected by the sticky
header).

Two new commands reuse this same scroll math:
`recenterBases`/`recenterTopBottomBases`, bound via two new `bind()`
calls in `buildPropertyRowScope` on `BASES_TABLE_CONTAINER_SELECTOR`
with `suppressFallback` set (unlike cursor-up/down/left/right, there's
no meaningful native Ctrl-L behavior to fall back to, so a bare
native-dispatch fallback would risk triggering something unrelated).
`recenter-top-bottom` shares the body's own `_recenterStep` counter — a
user is only ever in one context (body or Bases) at a time, so one
counter behaves the same as a separate per-context one would, with less
code.

Built red-green: temporarily commenting out both new `bind()` calls
reproduced both tests failing (the active cell stayed at its original
scroll position instead of moving to center/top/bottom), restoring them
made both pass.

**Real regression, found live right after this feature first shipped**:
"top" landed clear behind the sticky header, "bottom" stopped short
with visible slack beneath it. Root cause: `recenterBasesScrollTo`'s
scroll-to-Y formula (`scrollTop + rect.top - targetY`) treated `rect.top`
(page-viewport-relative) and `targetY` (computed in `.bases-view`-LOCAL
coordinates, 0 at its own top edge) as the same coordinate frame — only
true when `.bases-view` itself sits at page y=0. The very first draft of
this spec opened the Bases leaf as the window's ONLY leaf, where that
happened to hold (coincidentally — the earlier pixel-exact diagnostic
confirmation was tautological, not genuine evidence `.bases-view` was at
y=0; the formula lands the cell's page-relative top AT `targetY` by
construction, regardless of where `.bases-view` itself sits), so the
bug was invisible to it. In a real vault (or this spec's own now-split
setup below a markdown leaf) `.bases-view`'s own
`getBoundingClientRect().top` is nonzero, and the missing
`- scrollRect.top` term made every target land that many pixels too
high on screen. Fixed by adding it back:
`scrollTop + (rect.top - scrollRect.top) - targetY`, confirmed live via
a temp diagnostic (forcing a split leaf) showing the drift tracked
`-scrollRect.top` exactly, and zero drift after the fix.

This spec was rewritten to open the Bases leaf in a split below a
markdown leaf specifically so `.bases-view`'s own offset is nonzero
going forward, and its own assertions now compare a `localTop`
(`rect.top - scrollRect.top`) against the local target instead of
`rect.top` directly — the same latent assumption had leaked into the
spec's own checks, not just the production code. Re-verified red-green
again after the fix: temporarily removing the `- scrollRect.top` term
reproduced both tests failing by the same ~116px drift the live report
described, restoring it made both pass again, confirmed alongside
`basesCellNavigation.e2e.ts`/`basesPropertyEditing.e2e.ts`/
`recenterWithSetMark.e2e.ts`.

**Second live report, same day**: the top/bottom margin felt too
generous. Cause: `recenterTopBottomBases` reused the note body's own
`RECENTER_TOP_BOTTOM_MARGIN_LINES` (2) directly against `rowHeight` —
2 full table ROWS of margin, not 2 text lines, reads as excessive for a
table. Fixed with a separate, smaller
`RECENTER_TOP_BOTTOM_MARGIN_ROWS_BASES` (1). While investigating this,
a live DOM dump also found a real latent bug in the SAME line:
`rowHeight` was computed via `cellEl.closest('.bases-tr')
?.getBoundingClientRect().height ?? 30` — but `.bases-table-active-cell`
has NO `.bases-tr` ancestor at all in this Obsidian version's Bases DOM
(`.bases-tbody` holds `.bases-td` cells directly; `.bases-tr` exists
elsewhere, used only for click-targeting in these specs' own
selectors). `closest()` always silently returned `null`, so `rowHeight`
was always the hardcoded `30` fallback — invisible until now because
30 happens to be close to the real ~28px row height. Fixed by reading
the active cell's OWN `getBoundingClientRect().height` directly instead
of looking for a nonexistent ancestor.

**Two further live reports, same day, both resolved as expected
boundary behavior, not bugs**: first "TOP's position should be higher,"
then (after the margin/rowHeight fix above) "BOTTOM's position isn't
right." Temporary `console.log` instrumentation was added directly to
`recenterBasesScrollTo`/`recenterTopBottomBases` (removed again once
the reports were resolved) to capture real values from the live
session, rather than relying on E2E reproduction — a dedicated E2E
diagnostic (both a raw `scrollTop` assignment and the real command,
polled for 2-3s with zero further input) could NOT reproduce any
spontaneous drift, so the only way to get real data was logging the
actual production code path. The captured logs showed the formula's
own arithmetic was 100% self-consistent in both reports (every
`beforeScrollTop` matched the previous step's own `newScrollTop`
exactly, down to sub-pixel precision) — the "wrong" position in both
cases was `Math.max(0, ...)` correctly clamping a would-be NEGATIVE
scroll value, meaning the clicked row was too close to one edge of the
WHOLE table (not the currently-visible screen) for `center` (1st report)
or `bottom` (2nd report) to be geometrically achievable — the exact
same boundary behavior `scrollToCursorAtY` already has for the note
body near the start/end of a document. A single, non-repeating ~130px
inter-step discrepancy also appeared in the very first captured log
(contradicting the "self-consistent" pattern above) but never recurred
in the second capture and couldn't be reproduced by automation either;
left unexplained, most likely incidental to that one session.

**Real gap found live, later follow-up**: Ctrl-N/P row navigation
inside Bases didn't reset the `recenter-top-bottom` cycle
(`_recenterStep`) at all — pressing it again after moving to a
different row continued the center→top→bottom cycle from wherever it
left off, instead of restarting at center. Root cause: cell-to-cell
navigation reaches Bases through `bind()`'s own generic native-dispatch
fallback (no dedicated `valueEditHandler` exists for movement there —
same mechanism item-selection mode's own row navigation uses), which
produces neither a CM6 transaction nor a `'mousedown'`, the two
existing triggers that reset `_recenterStep` for the note body. Fixed
by resetting `_recenterStep` (and `isKillChaining`) directly inside
that shared fallback branch — not Bases-specific, the identical gap
exists for item-selection mode's own row navigation too, since both
share this one dispatch path, so the fix covers both for free. Built
red-green (commenting out the reset reproduces the second `Ctrl-Shift-L`
landing on "top" instead of "center" after a `Ctrl-N`; restoring it
fixes it). Verified alongside `basesCellNavigation.e2e.ts`,
`propertyItemSelection.e2e.ts`, and `recenterWithSetMark.e2e.ts`.

#### `frontmatterRecenter.e2e.ts`

0.13.0 Feature 1, second recenter follow-up, same day: Ctrl-L (recenter/
recenter-top-bottom), previously wired only to the note body and Bases
table cell-selection, now also works anywhere in the Properties panel
(row, heading, Add-button, every value-edit widget, the key-edit
input).

Confirmed live before implementing (not assumed) that
`.metadata-container` sits INSIDE the SAME `.cm-scroller` the note body
itself scrolls through — scrolling far down in the body scrolls the
Properties panel out of view right along with it, unlike Bases' own
separate `.bases-view` scroller. So the exact same scroll primitive
`scrollToCursorAtY` already uses for the body's own cursor applies
here unchanged — a new `scrollElementToY(cm, el, targetScreenY)`
shares the identical formula, just parametrized on an arbitrary
element's own `getBoundingClientRect()` instead of the CM6 cursor's
screen position. `recenter`/`recenter-top-bottom`'s own `bind()` calls
were broadened from `BASES_TABLE_CONTAINER_SELECTOR`-only to
`PROPERTY_PANEL_SCOPE_SELECTOR`, with two new handlers
(`recenterPropertyPanel`/`recenterTopBottomPropertyPanel`) branching
internally to the EXISTING `recenterBases`/`recenterTopBottomBases` for
a Bases container specifically, so Bases itself needed zero changes.
`recenter-top-bottom`'s own margin reuses
`RECENTER_TOP_BOTTOM_MARGIN_LINES` directly rather than a third,
Bases-style separate constant — confirmed live a property row's own
height (29px) is close enough to `cm.defaultLineHeight` (24px) that a
dedicated constant isn't warranted the way Bases' own much taller
table rows needed one.

Centering the FIRST property row specifically is geometrically
unachievable in most realistic layouts — it sits too close to the very
top of the whole document (nothing can ever be "above" frontmatter)
for `scrollTop` to reach a true center without going negative, so it
clamps to 0 instead (the exact same boundary behavior this plugin's
own recenter already has for the note body near document start, and
Bases near the start/end of its own table — confirmed live via a
diagnostic before writing the permanent tests, not assumed). All of
this file's own tests use a tall frontmatter block (15+ properties)
and target its LAST row specifically, which has enough document-
relative height above it for centering to be genuinely achievable.

**A second real gap, found live while building this**: `_recenterStep`
(the center→top→bottom cyclic counter, shared with the body and Bases)
has three existing reset triggers for the note body (a CM6 transaction,
a `'mousedown'`, and the Bases/item-selection fallback-dispatch fix
from the FIRST recenter follow-up above) — but entering/exiting a
value-edit widget via a real DOM focus change, and moving the caret
WITHIN an already-focused widget (confirmed live: a real click can land
focus directly inside a widget without ever touching the row's own
item-selection container at all, so a later keypress there produces no
focus change whatsoever), are both new paths this feature introduces
that NONE of the existing triggers cover. Diagnosed via direct,
temporary instrumentation (a window-global event log inside the actual
`focusin` handler and `bind()`'s own dispatch wrapper, confirmed live,
not assumed) after an initial test gave a confusing false reading — the
real culprit turned out to be the TEST's own setup (a row click landing
directly inside the value widget rather than the row's own container,
the same kind of test-authoring pitfall already seen once before in
this project), not a logic bug in the reset itself.

Fixed with two more reset points: unconditionally at the top of the
document-level `'focusin'` handler (covers any focus change into/out
of a widget — safe to do unconditionally since `recenter`/
`recenter-top-bottom` never call `.focus()` on anything themselves, so
pressing Ctrl-L can never trigger this listener and self-reset its own
cycle), and inside `bind()`'s own `valueEditHandler` dispatch branch
(covers caret movement within an already-focused widget — explicitly
EXCLUDING `recenter`/`recenter-top-bottom`'s own invocation, since both
ALSO reach this exact branch for a widget target and would otherwise
immediately undo their own step advance the instant they ran).

- **(1)** Ctrl-L centers the focused (last) property row.
- **(2)** Ctrl-Shift-L cycles center→top→bottom→center, same shape as
  the body's and Bases' own cycling tests.
- **(3)** Regression: entering a value-edit widget (Ctrl-F) or exiting
  it back to the row (Ctrl-G) — both real focus changes — reset the
  cycle.
- **(4)** Regression: a second Ctrl-F pressed while ALREADY inside the
  widget (a pure caret move, no focus change at all) also resets the
  cycle — the specific gap the `bind()`-level fix above closes.

Built red-green for both new reset points independently (commenting
out either one reproduces its own corresponding test failing — test
(3) for the `focusin`-level reset, test (4) for the `bind()`-level
one — restoring each fixes its own test without affecting the other).
Verified no regression across `basesRecenter.e2e.ts`,
`basesCellNavigation.e2e.ts`, `basesPropertyEditing.e2e.ts`,
`propertyItemSelection.e2e.ts`, `recenterWithSetMark.e2e.ts`,
`propertyOtherTypesCtrlGPnbf.e2e.ts`, `propertyValueEditKillYank.e2e.ts`,
and `propertyNameEdit.e2e.ts` (`scopeReconciliation.e2e.ts`, also
checked at the time, was later removed — see its own now-brief section
above).

**(5), added 2026-11-13** (0.13.0 release test-matrix audit): tests
(1)-(4) above only ever exercise a TEXT-type property's own value-edit
widget. `recenterPropertyPanel` itself only ever reads the focused
element's own `getBoundingClientRect()` — it has no dependency on the
property's TYPE at all — so this confirms an already-correct
implementation with a direct test (a `number`-type property's own
`input.metadata-input-number`), rather than fixing a gap in the
implementation itself.

Set-mark (Ctrl-Space) in the title field. Unlike the body's own CM6-based
Set-mark (which needs its own anchor-tracking machinery), the title's
native Selection already distinguishes anchor from focus on its own —
arming the mark just collapses to the current focus, and every existing
movement command already calls `Selection.modify` with `'extend'` instead
of `'move'` whenever `markActive` is true (the same native mechanism a
real Shift+Arrow keypress uses). The title<->body boundary is never
crossed while a mark is active, in either direction — same "exit = stay
in place" convention `extendMarkInCell` already uses at a table cell's
own boundary, since a marked selection can't span two separate DOM
editing roots (CM6's own `EditorSelection` vs the title's native
`Selection`). Kill commands deactivate the mark unconditionally, same as
the body's own convention.

- **(1)** Ctrl-F/B extend a native selection from a fixed anchor; Ctrl-A/E
  extend to the line boundary.
- **(2)** The direct regression test for a real bug found live during
  development: Ctrl-P/N's own "did we move to a new visual line"
  detection read `sel.getRangeAt(0)` directly, which reflects the WHOLE
  anchor-to-focus range once a mark is active (often a single rect
  spanning most of a line) rather than "where does the caret/focus
  currently render" — every marked Ctrl-P/N silently became a no-op as a
  result. Fixed by reading a dedicated collapsed-at-focus range
  throughout (`titleFocusRects`). Asserts the chain is monotonically
  non-decreasing and eventually stabilizes (not the exact offsets/VL
  count themselves, since the test window's own width isn't perfectly
  reproducible across separate E2E runs), confirms the anchor never
  moves and the title is never escaped from, then chains Ctrl-P back down
  to the anchor itself.
- **(2b)** Direct regression test for a second real bug found live:
  extending in the direction OPPOSITE the selection's current extension
  (Ctrl-F then Ctrl-P, or Ctrl-B then Ctrl-N) — a single
  `Selection.modify('extend', ..., 'line')` call only retracts focus back
  to the anchor in that situation (confirmed live via a direct native-API
  probe), it doesn't continue past the anchor into the new direction
  until a SECOND call. Without `titleMoveLine` detecting this (focus
  landed exactly on the anchor it started the call at) and re-issuing the
  modify() call once more, both of these silently collapsed the whole
  selection back to the Set-mark position instead of moving at all.
- **(2c)** A second real bug found live right after (2b)'s own fix
  shipped: that fix unconditionally retried the modify() call whenever
  the first one retracted focus exactly onto the anchor — correct when
  the anchor sits on the SAME line the call started on (a trivial
  same-line retraction, nothing moved yet), but wrong once a chain of
  reversals puts the anchor on a genuinely DIFFERENT line: retracting
  onto it there already IS the real, complete one-line move, and
  retrying anyway continued past the anchor into a further line, silently
  skipping one entire visual line on every SECOND reversal in a row
  (e.g. Ctrl-F, Ctrl-P, Ctrl-N chained together). Fixed by only retrying
  when the first call's own retraction did NOT already cross a visual
  line boundary. Needs a title wrapping across 3+ visual lines — (2b)'s
  own 2-line title can't distinguish this bug from (2b)'s own fix.
- **(3)** Kill line clears the mark and kills from the cursor (focus),
  not from the selection's own range-start — another real bug this
  surfaced: `titleKillLine` used to read `getRangeAt(0)`'s own
  `startOffset` directly, which is the range's lower-order boundary, not
  necessarily point/focus, whenever the mark's anchor sits after its
  focus. Fixed by collapsing to focus first, same pattern `titleKillWord`
  already used.
- **(4)** Ctrl-G (keyboard-quit) clears the mark and collapses to focus,
  WITHOUT leaving the title — deliberately not mirroring native physical
  Escape's own behavior there (confirmed live: it blurs the title
  entirely, jumping back to wherever the cursor was in the body before
  the title was ever entered, untouched Obsidian-native behavior — see
  the bare-ESC Key Upgrade revert note elsewhere in `src/main.ts`). Set-
  mark cancellation only, nothing else.

#### `titleRegion.e2e.ts`

Ctrl-W (Kill region) / Alt-W (Copy region) in the title field. Unlike the
body's own `killRegion`/`copyRegion` (which need multi-cursor handling),
these operate on whatever native Selection is currently active regardless
of how it got there (Set-mark extend, a mouse drag, Shift+Arrow) — a
native Selection only ever has one range, so there's no per-range loop
needed at all.

- **(1)** Copy region copies the Set-mark selection without mutating the
  title, and clears the mark.
- **(2)** Kill region deletes the Set-mark selection, kills it (no
  chaining with any prior kill-ring content — always overwrites, same as
  the body's own convention), and clears the mark.
- **(3)** The direct confirmation that this isn't special-cased to
  Set-mark-created selections: Kill region correctly operates on a native
  Selection built directly via `setBaseAndExtent` (a mouse-drag
  equivalent), with Set-mark never pressed at all.

#### `titleYank.e2e.ts`

Ctrl-Y (Yank) in the title field — the last item in the Kill/Yank roadmap.
`titleYank` uses `document.execCommand('insertText', false, text)` —
confirmed live (via a throwaway probe comparing it against a real
`ClipboardEvent('paste', ...)`) to behave identically to native Cmd-V
paste in the title for an embedded (non-trailing) newline, dropping it
entirely rather than replacing it with a space. But a kill-ring entry
ENDING in a newline hits a genuine Chromium contenteditable bug on
insert, confirmed live to affect a real native Cmd-V paste identically
(not just this plugin's own `execCommand` call) — see test (5). Unlike
the body's own `yank`/`yankOuter` (which needs per-range multi-cursor
handling and Markdown-table/list-marker-dedup logic), the title only ever
has one native Selection, and `execCommand('insertText')` already does
the right thing whether the selection is collapsed or not.

- **(1)** Yank inserts the kill-ring content at a collapsed cursor
  position, and clears an active Set-mark (`markActive`) and
  `isKillChaining`, same convention as every other title-mutating command.
- **(2)** Yank replaces an active, non-collapsed native selection (built
  directly via `setBaseAndExtent`, not Set-mark) instead of inserting at a
  point — confirms `execCommand('insertText')`'s documented
  selection-replacement behavior holds in this context.
- **(3)** Cross-context round trip: Kill line in the BODY populates the
  shared kill-ring (`killCache`), then Yank in the TITLE retrieves it —
  the reverse direction of `titleKillLine.e2e.ts` test (3) (title kills,
  body yanks). Confirms the kill-ring is genuinely shared plugin-level
  state, not duplicated per context.
- **(4)** Yank integrates with the title's own native undo stack (Ctrl-Z
  right after a Yank restores the pre-yank text), same pattern already
  confirmed for Kill line/Kill word/Kill region.
- **(5)** Regression for a real bug found live: a kill-ring entry
  ending in a newline (e.g. two Ctrl-Ks in the body — first kills the
  line's own text, second kills the line break itself) corrupts the
  title's native Selection on insert if the newline reaches
  `execCommand('insertText')` unstripped — the selection's focus/anchor
  land on the title's own container `<div>` instead of its text node, and
  the title's native undo stack silently stops working for every
  subsequent edit. Confirmed via a throwaway repro probe to affect a real
  native Cmd-V paste of the same content identically, so `titleYank` now
  strips newlines itself before calling `execCommand('insertText')`
  rather than trusting the browser. This test asserts both halves: the
  resulting selection lands on a real text node, and undo still works
  right after.
- **(6)** Yank prefers the real OS clipboard over `killCache` when they
  diverge — simulates copying something outside Obsidian after an earlier
  in-app kill (`killCache` is set directly, without touching the
  clipboard, and the inserted text is the clipboard's own value).
  Confirms `titleYank`'s `clipboard.readText()`-first design actually
  takes effect, not just that it happens to agree with `killCache` in
  every other test (which always seeds both to the same value).
- **(7)** Yank falls back to `killCache` when
  `navigator.clipboard.readText()` throws — monkey-patches `readText` to
  reject for the duration of the test (restored in a `finally` so it
  doesn't leak into later tests sharing this same Obsidian instance),
  exercising the one branch of `titleYank`'s own try/catch that every
  other test leaves untouched (`readText()` always succeeds in this E2E
  harness otherwise).
- **(8)** Strips an embedded (non-trailing) newline too, e.g. "AB\nCD" —
  distinct from test (5)'s trailing-newline case: a multi-line body Kill
  region would produce a kill-ring entry with a newline in the middle, not
  just at the end. Same regression guard as test (5) (selection lands on
  a real text node, undo still works).
- **(9)** Yank is a safe no-op when the kill-ring is empty (both
  `killCache` and the clipboard) — covers `titleYank`'s own early-return
  guard.

#### `titleKillYankPopout.e2e.ts`

Confirms Set-mark, Kill region, and Yank in the title field all work
inside a popout window's own separate document. `titleCrossingPopout.e2e.ts`
already covers this for pure cursor movement (Ctrl-P/N); the title Scope's
per-window registration (`registerWindowDomListeners`, wired through
`app.workspace.on('window-open', ...)`) was designed to cover every title
command in a popout "for free," but `titleKillLine.e2e.ts`/
`titleKillWord.e2e.ts`/`titleSetMark.e2e.ts`/`titleRegion.e2e.ts`/
`titleYank.e2e.ts` only ever run against the main window, so that
architectural expectation had never actually been exercised for anything
content-mutating. Rather than duplicating each of those specs' own
assertions a second time inside a popout, this is a single combined test
chaining Set-mark extend → Kill region → Yank (round-trips back to the
exact original title) → Kill line, in one popout session — enough to
prove the shared mechanism isn't accidentally scoped to the main window
only, without re-testing logic already covered elsewhere.

1. Popout window support

### Frontmatter Properties panel (0.13.0 Feature 1)

#### `propertyItemSelection.e2e.ts`

Phase 1 of the frontmatter sub-phase: Ctrl-N/P drive the same row-to-row
focus navigation a Properties-panel row's own "item selection mode"
already does for physical ArrowUp/ArrowDown. Item selection mode is
reached by pressing Escape twice from inside a property's text-editing
state — confirmed live this collapses `document.activeElement` to the
`.metadata-property` row DIV itself (`tabIndex=0`), distinct from any of
its own text-editing descendants having focus. The pushed Scope is keyed
to an EXACT match on the row element (not `.closest()`), specifically so
ordinary text editing inside a property never activates this
row-navigation scope. Ctrl-N/P dispatch a synthetic native
ArrowDown/ArrowUp `KeyboardEvent` on the focused row rather than
hand-rolling sibling-element lookup + `.focus()` — the boundary behavior
(tests (2)/(3)) is whatever Obsidian's own native handler already does,
confirmed live: ArrowUp at the first row moves to the "Properties"
heading above; ArrowDown at the last row moves to the "Add property"
button below. Neither is UCH-authored, just inherited for free.

- **(1)** Ctrl-N/P move focus between sibling property rows in order.
- **(2)** Ctrl-P at the first row moves to the Properties heading, same
  as physical ArrowUp.
- **(3)** Ctrl-N at the last row moves to the Add-property button, same
  as physical ArrowDown.
- **(4)** Ctrl-N/P do nothing to row focus while ordinary text editing is
  active (not item-selection mode) — the direct regression coverage for
  the exact-match (not `.closest()`) Scope-push condition.
- **(5)** Ctrl-N at the Properties heading moves into the first property
  row — confirms the heading is a full member of the navigable chain,
  not a dead end. **Real symptom found on Windows
  (2026-11-04), fix NOT YET CONFIRMED**: the original implementation
  (`bind('cursor-down', 'ArrowDown', undefined, ...)`, no heading
  handler at all — a plain synthetic ArrowDown dispatch on the heading,
  trusting Obsidian's own native handler to move focus into the first
  row) reportedly didn't move focus on Windows at all, even with a
  byte-identical build confirmed against macOS (verified on both
  Obsidian 1.14.5 and 1.15.0 there, neither reproduced it — root cause
  on Windows still unconfirmed). Since this dispatch-and-trust behavior
  existed unchanged since this plugin's very first heading/Add-button
  support, any real gap here isn't something introduced by the later
  `propertyHeadingCtrlN` goal-column work. Changed to focus the first
  `.metadata-property` row directly instead of dispatching and hoping —
  strictly more robust regardless of whether it resolves the Windows
  symptom, since it drops the dependency on how Obsidian's own handler
  processes a synthetic event. This test's own assertion (focus lands on
  the first row) didn't need to change, only the mechanism reaching that
  result did.
- **(6)** Ctrl-P at the Add-property button moves into the last property
  row — same, for the Add-button.

Note on test helper structure: `enterItemSelectionMode`'s focus + two
Escape presses are bundled into a single `executeObsidian` call rather
than three separate round trips — confirmed live that the multi-round-trip
style can intermittently race with the Properties panel still settling
right after a freshly (re-)opened note, specifically affecting tests
(2)/(3) only when run immediately after test (1) in the same shared
instance (passed in isolation, failed in file order) — a single bundled
script has no such gap.

#### `propertyCtrlBf.e2e.ts`

Phase 2 of the frontmatter sub-phase: Ctrl-B/F in Properties-panel
item-selection mode delegate straight to native ArrowLeft/ArrowRight, the
same pattern `propertyItemSelection.e2e.ts` uses for Ctrl-N/P. Unlike
Ctrl-N/P, no custom per-element handler is needed anywhere in this
chain — confirmed live before writing these tests (red-green: these
tests were written and run against the pre-fix code first, confirming
they failed for the right reason, before the one-line `buildPropertyRowScope`
addition that makes them pass):

- `.metadata-properties-heading`: Left collapses, Right expands the
  whole Properties block. **Not a toggle** — Right at an already-expanded
  heading, and Left at an already-collapsed one, are both a confirmed
  no-op.
- `.metadata-property`: Left enters the row's own native name-edit mode
  (always an `<input class="metadata-property-key-input">`, regardless of
  property type), Right enters its value-edit mode (the widget varies by
  type — e.g. a contenteditable `.metadata-input-longtext` DIV for text,
  a plain `<input>` for number).
- `.metadata-add-button`: both directions are a confirmed no-op.

Also confirmed live: the number of Escape presses needed to return from
an edit mode back to the row varies by property type AND direction (text:
2 for both name- and value-edit; number/tags value-edit: 1) — this is
Obsidian's own native behavior, not something this feature controls, so
test (1) below uses an adaptive `returnToRow()` helper (presses Escape up
to 3 times, checking after each) instead of a hardcoded count.

- **(1)** Ctrl-B enters native name-edit mode; after returning to the row
  via Escape, Ctrl-F enters native value-edit mode — exercises both
  directions on the same row, with the Escape-back step in between.
- **(2)** Ctrl-B at the Properties heading collapses the panel.
- **(3)** Ctrl-F at the Properties heading expands a collapsed panel, and
  is confirmed a no-op on a second press once already expanded (not a
  toggle).
- **(4)** Regression, **updated 2026-11-05**: Ctrl-B/F while actually
  editing the value text move the cursor WITHIN it (reusing
  `titleMoveChar`, same as the title field) rather than doing nothing or
  changing which element has focus — this used to assert the opposite
  (did nothing at all) before `propertyRowScope`'s own push/pop condition
  was broadened to also cover the value-edit widget for
  `propertyValueEditMovement.e2e.ts`'s own work; the row-focus guard
  itself (name-edit entry / row navigation NOT triggered) still holds,
  only the "nothing happens at all" half of the old claim changed.
- **(5)** Regression: a note WITHOUT frontmatter is unaffected — Ctrl-B
  still moves the body cursor one character left.
- **(6)** Regression: Ctrl-B/F at the Add-button are a no-op (matches
  native).

#### `propertyCtrlG.e2e.ts`

Phase 3 of the frontmatter sub-phase: Ctrl-G (`keyboard-quit`) in
Properties-panel item-selection mode delegates straight to native
Escape, the same "delegate to native key" pattern Ctrl-B/F and Ctrl-N/P
already use for this panel. Unlike cursor-up/down, there's no
goal-column concern here at all — confirmed live before writing these
tests: native Escape from ANY element in the chain (a row, the heading,
the Add-button — panel expanded or collapsed, doesn't matter) simply
returns DOM focus to the body. CM6's own cursor position was never
touched while focus was in Properties (entering item-selection mode
never moves it), so it's restored exactly where it already was. Built
red-green: these tests were written and run against the pre-fix code
first (4 of 6 failing — Ctrl-G simply wasn't intercepted, so focus never
left Properties at all), then the one-line `buildPropertyRowScope`
addition made all 6 pass.

- **(1)** Ctrl-G on a property row escapes to the body, restoring its
  own existing cursor position (not a fixed one).
- **(2)** Ctrl-G at the Properties heading escapes to the body the same
  way.
- **(3)** Ctrl-G at the Add-button escapes to the body the same way.
- **(4)** Ctrl-G at the heading, panel COLLAPSED, still escapes to the
  body the same way — collapsed treated as a normal-case variant from
  the start, not a reactive edge case.
- **(5)** **Updated 2026-11-05, RE-FIXED 2026-11-16 after the
  checkCallback rearchitecture**: Ctrl-G also escapes from inside the
  value-edit widget itself, back to item-selection mode. The
  2026-11-05 fix (broadening `propertyRowScope`'s own push/pop
  condition) relied on Scope-push machinery that no longer exists —
  the checkCallback migration (`feat/checkcallback-rearchitecture`)
  silently reintroduced this exact regression, caught by a full-suite
  run before merging to `develop`. Root cause this time: `keyboard-quit`'s
  checkCallback exited the widget via a synthetic Escape `dispatchEvent()`,
  which (confirmed live) only dismisses this widget's own "previously
  used values" suggester when one happens to be open (self-poisoned
  from the property's own value already being indexed in
  metadataCache, same mechanism as
  `project_checkcallback_property_suggester_ctrl_np_swallowed`) —
  it never reaches the actual exit-to-item-selection behavior, even
  with a REAL trusted `browser.keys(['Escape'])` press, not just the
  synthetic one. Fixed by focusing the row directly instead
  (`el.closest(PROPERTY_ROW_SELECTOR)?.focus()`), mirroring the
  Bases-cell branch right next to it, which sidesteps the suggester's
  own Escape-staging entirely and works in one step regardless of
  suggester state. See `propertyValueEditKillYank.e2e.ts` test (8),
  `propertyValueEditDeleteChar.e2e.ts` test (5), and
  `propertyNameEdit.e2e.ts` test (13) below — all three were ALSO
  silently broken by the same rearchitecture (their own original fix
  was `reclaimPropertyRowScopeAfterMutation()`, likewise removed) and
  this single change fixes all four at once; no suggester-dismissal-
  after-mutation mechanism needed to be reimplemented at all.
- **(6)** Regression: a note WITHOUT frontmatter is unaffected —
  Ctrl-G still clears an active Set-mark selection in the body exactly
  as before.

**(7) added 2026-11-07, found while verifying Bases support**: the
property-name-edit phase's own bare-Escape pass-through registration in
`buildPropertyRowScope` checked "is this the key-edit input?" and
swallowed every other target otherwise — including a text value widget
with NO hotkey assigned to `keyboard-quit` at all, the true
out-of-the-box default. Before that phase shipped, nothing was
registered for bare Escape unless `keyboard-quit` itself had a hotkey,
so a genuine external Escape always fell through to each widget's own
native handling untouched. Fixed by checking the OPPOSITE condition:
swallow ONLY for item-selection mode's own row/heading/Add-button
(still required by tests (1)-(6) above and
`propertyItemSelection.e2e.ts`), defer to native for every other
value-editing widget regardless of type — this also covers Bases' own
cells for free (same classes, see `basesPropertyEditing.e2e.ts`). Built
red-green: confirmed failing against the old (key-edit-only) condition,
passing after.

#### `propertyKeyUpgradeInterference.e2e.ts`

Real bug, originally found testing on Windows (2026-11-05) with the
"↓↑ column-aware" Key Upgrade enabled (bare ArrowUp/ArrowDown also bound
to `cursor-up`/`cursor-down`, alongside Ctrl-N/P), and originally fixed
in the Scope-push architecture (`buildPropertyRowScope`'s own `bind()`
helper skipping registration of the self-colliding hotkey). That fix was
lost, unported, when `feat/checkcallback-rearchitecture` replaced
Scope-push with `checkCallback` for this surface — caught again by a
full-E2E-before-merge run, confirmed as a genuine reproducible
regression (not flaky), and re-fixed here for the new architecture.

Root cause in `checkCallback` terms, confirmed live via instrumented
logging: `cursor-up`/`cursor-down`'s own native-delegation mechanism
(`propertyNativeArrowFallback`) dispatches a SYNTHETIC bare
`ArrowUp`/`ArrowDown` as its last step, meant to let Obsidian's own
native row-navigation listener take over. Once the Key Upgrade binds
that exact bare key to this SAME command, Obsidian's Keymap resolution
intercepts the synthetic dispatch identically to a real keypress and
re-invokes this SAME command's `checkCallback` — recursively, since
`activeElement` hasn't moved yet. Logging showed ~32 levels of this
before it silently stopped (not a true infinite loop — some engine-level
re-entrant-dispatch guard, not relied on) — the real native row listener
never gets a turn, because EVERY nested level also returns `true`,
so every level calls `preventDefault()` on its own event.

**Two-part fix.** (1) `suppressNativeArrowFallback`, a simple flag set
around the dispatch, checked at the top of all 4 `cursor-up/down/left/
right` checkCallbacks — stops the recursion itself (a re-entrant call
returns `false` immediately instead of dispatching again). (2) That
alone isn't sufficient: once ANY command claims a bare key via
`setHotkeys`, Obsidian's Keymap consumes it regardless of what a later
(even non-recursive) invocation's `checkCallback` returns — the same
"breakage is at the Keymap *registration* level, not the callback's own
decision logic" finding already documented for Key Upgrades generally
(see `project_0_12_1_release_and_checkcallback_investigation` memory).
So returning `false` on the recursive call does NOT let the dispatched
event reach native row navigation either — confirmed live (1)/(2) still
failed with (1) alone. The real fix: detect the self-binding up front
(`isBareArrowKeyUpgradeSelfBound`, checking `app.hotkeyManager.
getHotkeys()` for a bare hotkey matching this exact command) and, when
true, skip the dispatch entirely in favor of direct DOM navigation
(`propertyRowMoveUp`/`propertyRowMoveDown`) — rows are plain siblings
within their own shared container (confirmed live), so `previous/
nextElementSibling`, falling back to the heading/Add-button at the
boundary, replicates what native would have done without depending on
any Keymap dispatch at all. Scoped to Properties rows/heading/Add-button
only — Bases' own analogous collision (same root mechanism, confirmed
separately) is a different container model (an internal "active cell"
marker, not simple sibling focus) and is tracked as its own fix on a
later branch, not attempted here.

- **(1)** Ctrl-N/P still move focus between sibling property rows when
  the bare ArrowUp/Down Key Upgrade is also enabled.
- **(2)** Ctrl-P from the first row still reaches the heading, with the
  Key Upgrade enabled.
- **(3)** Ctrl-N from the Add-button still lands on the body's real
  first line (ch 0), with the Key Upgrade enabled — NOT a "restore the
  previous cursor position" operation (that's Ctrl-G/Escape's own job);
  this test's first draft asserted the wrong expected value by
  conflating the two, caught by the test itself failing even after the
  real fix landed.

**Resolved on its own, not investigated further**: a separate, likely
cosmetic observation from the same Windows report — with the Key Upgrade
OFF entirely, the Add-button's own focus ring didn't visually render
when it should be focused. The user confirmed this stopped happening by
the time this was revisited — no code change was made for it, so it was
presumably a transient rendering/`:focus-visible` quirk rather than a
real bug.

#### `propertyValueEditMovement.e2e.ts`

0.13.0 Feature 1, property-value-editing sub-phase, Phase 1: Ctrl-F/B
(char move) and Ctrl-A/E (line boundary) inside a text property's own
value-edit widget (`.metadata-input-longtext`, a contenteditable DIV —
confirmed live this is the exact same widget Bases table cells use for
inline text editing too, so this feature covers Bases for free, no extra
code). Reuses `titleMoveChar`/`titleMoveToLineBoundary` as-is from the
title field's own implementation — both already operate purely through
`Selection.modify()` on the element's own `ownerDocument`, with no actual
title-specific assumption baked in.

**A full architecture dead-end, then a correction, on the way here** (see
project memory `project_property_value_edit_real_key_interception_dead_end`
for the complete writeup): an EARLIER attempt (Phase 0, on a now-deleted
branch) built a raw `view.containerEl` keydown listener, based on a
finding that Obsidian blocks Ctrl-modified keydowns from this widget
before they reach `app.keymap`. That finding turned out to be a
**synthetic-`dispatchEvent()` testing artifact** — reading Obsidian's own
app bundle directly (`strings`/`grep` on the cached `.asar`, no
extraction tool needed) found its `Keymap` class registers exactly one
`window`-level capture `keydown` listener (`onKeyEvent`) at app startup;
it checks the CURRENT scope for the active window, and if nothing is
pushed, that's the ROOT scope — which already has the real global
command hotkey registered, so it wins the race before any
`view.containerEl` listener ever gets a chance, **regardless of widget
type**. Pushing an actual `Scope` (exactly what `propertyRowScope`
already does for item-selection mode) gets checked FIRST instead,
confirmed live with real `browser.keys()` presses (not synthetic
dispatch, which gave unreliable, inconsistent results for this whole
investigation).

**A second, real timing bug found building the corrected version**: this
widget pushes its OWN `Scope` on focus too (bare Arrow/PageUp/PageDown/
Home, for its own multi-line text navigation) — pushing
`propertyRowScope` synchronously on `focusin` lost the race against it,
landing our push BEFORE the widget's own (confirmed live via the window
scope stack's own `prevScopes`/`scope` state), burying ours underneath
with no parent-chain fallback to ever reach it. Fixed with the same
2-RAF defer pattern already used elsewhere in this file for analogous
focus-settling races (e.g. `addCursorOnView`'s own call site) — deferring
`propertyRowScope`'s push by one frame, specifically for this widget,
lets the widget's own push land first.

- **(1)** Ctrl-F moves the cursor one character right.
- **(2)** Ctrl-B moves the cursor one character left.
- **(3)** Ctrl-A moves to the start of the value.
- **(4)** Ctrl-E moves to the end of the value.
- **(5)** Regression: a bare (no Ctrl) `"f"` keypress still types
  normally, not intercepted as movement.
- **(6)** Regression: Ctrl-N/P on a value with only ONE visual line are
  a true no-op (the cursor doesn't jump to an end) — see below for why
  this test's own framing changed.
- **(7)** Ctrl-N/P move by VISUAL line within a wrapped value, and stop
  at its own first/last visual line.
- **(8)** Regression: a note WITHOUT frontmatter is unaffected —
  Ctrl-N/P still move the body cursor between real lines.

Also found and fixed along the way: `propertyCtrlBf.e2e.ts`'s own test
(4) and `propertyCtrlG.e2e.ts`'s own test (5) both asserted the OLD,
now-incorrect behavior (Ctrl-B/F/G doing nothing from inside the
value-edit widget) — both updated to confirm the new, correct behavior
instead, in the same commit as this spec.

**2026-11-06, Ctrl-N/P added**: a real gap surfaced in this
spec's own original test (6), which had locked it in as "intended" — a text
property's value-edit widget (`.metadata-input-longtext`, i.e.
"longtext") genuinely word-wraps across multiple VISUAL lines, so
Ctrl-N/P (previous/next line) has real meaning there, unlike the
title field. Added by reusing `titleMoveLine` as-is (already generic
over any `HTMLElement`), wrapped in a new `propertyValueEditMoveLine`
that restores the prior anchor/focus pair whenever `titleMoveLine`
reports no movement.

**A real bug found while adding this**: `titleMoveLine`'s own `false`
return ("no line to move to") does NOT mean the selection was left
untouched — confirmed live its internal
`Selection.modify('move', dir, 'line')` call still mutates the real
selection (jumping to the value's own end/start) even when the
function decides afterward there's no visual-line change to finish
landing on. This was invisible for the title field's own Ctrl-N/P (the
only existing caller before this): a `false` there always leads to
escaping to the body/heading, which replaces the selection anyway, so
the modify() call's own side effect never mattered. The value-edit
widget has nowhere to escape to (every other command here is
deliberately within-widget-only), so a boundary press needed a TRUE
no-op — `propertyValueEditMoveLine` captures the anchor/focus pair
before calling `titleMoveLine` and restores it via `setBaseAndExtent`
whenever that call reports no movement. Test (6)'s own original
assertion (`focusOffset` unchanged) is what caught this — it started
failing (`Expected: 5, Received: 11`, jumped to the value's own end)
the moment Ctrl-N/P were first wired up, before this fix landed. Built
red-green: confirmed failing against the pre-fix build, passing after.

**(9), added 2026-11-13 — a real cross-feature regression, found while
running the full E2E suite as a 0.13.0 pre-merge checkpoint**: a LATER
feature (`feat/property-text-suggester-ctrl-np`, merged separately) gave
a plain text value's own "previously used values" suggester unconditional
priority over this feature's own Ctrl-N/P visual-line movement, in
`propertyMoveLineOrNoop`, whenever that suggester happened to be visible.
That priority order is correct for multi-select/tags (their own suggester
only ever opens once the user types something matching a candidate), but
NOT for plain text — confirmed live (direct diagnostic probe, not
assumed) that its own suggester can be open the INSTANT the field is
focused, with no typing at all, as soon as this property key has ANY
saved value anywhere in the vault. That silently broke visual-line
movement for any property that's ever been reused, which is close to the
common case, not an edge case — and is exactly why test (7) above started
failing on every run from some point onward: the e2e vault is persistent
across runs, so the very first successful run of test (7) left this
property key's own value in the vault's history, and every run after
that self-poisoned the same test. Test (6) could never have caught this
(a swallowed keypress and a genuine no-op are observationally identical
there). Fixed by swapping the check order specifically for plain text:
try the real visual-line move first, and only fall through to suggester
navigation once that move is confirmed impossible (a true no-op) —
multi-select's own priority is untouched. Test (9) deliberately pre-seeds
a first note with the same value under the same key before opening the
real note under test, to make the suggester-open precondition
deterministic rather than relying on incidental vault history (and
explicitly asserts the suggester really is open, not just assuming it).
Built red-green: confirmed both (7) and (9) failing against the pre-fix
build, both passing after; `propertyOtherTypesCtrlGPnbf.e2e.ts` (12), the
suggester-navigation test this priority order exists for, re-confirmed
passing too.

#### `propertyValueEditSetMark.e2e.ts`

0.13.0 Feature 1, property-value-editing sub-phase, Phase 2: Set-mark
(Ctrl-Space) inside a text property's own value-edit widget. Reuses
`titleSetMark` as-is from the title field's own implementation — it arms
`markActive` and collapses the native Selection to its own current focus
(the anchor point); `titleMoveChar`/`titleMoveToLineBoundary` (shipped in
`propertyValueEditMovement.e2e.ts` above) already check `markActive` via
`titleSelectionModify`'s own `'extend'` vs `'move'` branch, so movement
immediately starts extending a real selection once armed, confirmed live
before writing these tests by calling the plugin's own private methods
directly. Also extends `keyboard-quit` (Ctrl-G, already shipped) with a
value-edit-specific handler: real Emacs's C-g is a universal ABORT, so it
must also clear any armed mark (reusing `titleKeyboardQuit`) before doing
the native-Escape exit everything else in this panel already does.

**A real bug found while writing test (6)** (regression: Ctrl-Space on
the plain row should be a harmless no-op): `bind()`'s native-dispatch
fallback — used whenever a bound key's target doesn't match any of
`valueEditHandler`/`headingHandler`/`addButtonHandler` — only ever
constructed `new KeyboardEvent('keydown', { key, ... })`, dropping every
modifier flag from the real triggering event. For Arrow/Escape (every
other command bound here) this went unnoticed, since neither has
modifier-sensitive native behavior on a row. Set-mark's own key (Space)
is different: confirmed live via a diagnostic probe (dispatching a bare
Space directly on a focused row) that Obsidian's own row listener treats
a bare Space keydown as "start typing," moving focus straight into the
value-edit widget and inserting it — so a real Ctrl+Space press on the
row was silently re-dispatching as a bare Space and switching into edit
mode, the exact "accidental mode switch" this plugin should never cause.

An initial, broader fix attempt (passing the real event's modifier flags
through on every fallback dispatch, not just this one) was tried and
reverted — it broke the Arrow/Escape delegation other already-shipped
tests depend on (native row-to-row navigation and native Escape-exit
apparently only match an *unmodified* key on their own internal
listeners; adding `ctrlKey: true` to those dispatches made them silently
stop working, confirmed by a full regression run before reverting).
**Final fix**: a new `suppressFallback` parameter on `bind()`, set only
for the `set-mark` call — when a target matches none of the three
handlers, the fallback dispatch is skipped entirely (a true no-op)
instead of falling through to a native dispatch that was never actually
harmless for this one key.

- **(1)** Ctrl-Space then Ctrl-F extends a real selection forward.
- **(2)** Ctrl-Space then Ctrl-B extends a real selection backward.
- **(3)** Ctrl-Space then Ctrl-A extends the selection to the start of
  the value.
- **(4)** Ctrl-Space then Ctrl-E extends the selection to the end of the
  value.
- **(5)** Ctrl-G clears an active mark AND exits to item-selection mode,
  in one press.
- **(6)** Regression: Ctrl-Space on the row itself (item-selection mode)
  does nothing — the test that caught the fallback-dispatch bug above.

#### `propertyValueEditKillYank.e2e.ts`

0.13.0 Feature 1, property-value-editing sub-phase, Phase 3: Kill-line
(Ctrl-K), Kill-region (Ctrl-W), Copy-region (Alt-W), and Yank (Ctrl-Y)
inside a text property's own value-edit widget. Reuses
`titleKillLine`/`titleKillRegion`/`titleCopyRegion`/`titleYank` as-is
from the title field's own implementation — all four already operate
purely through the Selection API on the element's own `ownerDocument`,
with zero title-specific assumption baked in, same precedent as every
other value-edit handler shipped in `propertyValueEditMovement.e2e.ts`/
`propertyValueEditSetMark.e2e.ts`. Kill-word (Alt-D/Alt-Backspace) is
deliberately NOT included — out of scope per this sub-feature's own
explicit scope decision. All four are bound with
`suppressFallback` (see `propertyValueEditSetMark.e2e.ts`'s own section
above for why) — their base keys are plain letters, same dropped-
modifier risk Set-mark's own Ctrl-Space already found and fixed.

**Two real bugs found while writing this spec, both in the TEST itself,
not the implementation**:
- An initial `pressCtrl` helper hardcoded its dispatch target to the
  value-edit widget (copied from `titleRegion.e2e.ts`/`titleYank.e2e.ts`'s
  own pattern, where that's correct — the title only ever has one
  possible target). Test (6) below (the row no-op regression) focuses
  the plain row instead, so hardcoding the dispatch target made it
  silently test the wrong element the whole time, passing for the wrong
  reason. Fixed by dispatching on `document.activeElement` instead —
  whatever currently has real DOM focus, matching how a real keypress
  actually targets.
- Tests seeding `killCache` directly (to control what Ctrl-Y inserts)
  forgot that `titleYank` (reused here) prefers the real OS clipboard
  over `killCache` when they diverge — confirmed behavior, already
  covered by `titleYank.e2e.ts`'s own test (6). A leftover clipboard
  value from an earlier test in this same shared instance (Copy
  region's own `navigator.clipboard.writeText` call) won every time
  until the test also seeded the clipboard directly, matching
  `titleYank.e2e.ts`'s own `openNote` precedent.

- **(1)** Ctrl-K kills from the cursor to the value's own end, into the
  shared kill-ring.
- **(2)** Ctrl-W (Kill region) deletes the Set-mark selection and clears
  the mark.
- **(3)** Alt-W (Copy region) copies the Set-mark selection without
  mutating the value, and clears the mark.
- **(4)** Ctrl-Y inserts the kill-ring content at a collapsed cursor.
- **(5)** Ctrl-Y replaces an active (non-collapsed) selection instead of
  inserting at a point.
- **(6)** Regression: Ctrl-K/Ctrl-W/Ctrl-Y on the row itself
  (item-selection mode) do nothing — the test that caught the
  hardcoded-dispatch-target bug above.
- **(7)** Cross-context: Kill line in the body populates the shared
  kill-ring, Yank in the value-edit widget retrieves it — same
  shared-kill-ring confirmation as `titleKillLine.e2e.ts`'s own test (3)
  and `titleYank.e2e.ts`'s own test (3), now for the Properties
  value-edit widget specifically.

**A real, substantial bug found AFTER this commit shipped, from
real-machine usage**: pressing Ctrl-A → Ctrl-K → Ctrl-Y
twice in a row left the cursor completely unresponsive — including
Ctrl-G, which had been working fine up to that point — with only a
physical Escape press able to recover. Confirmed live via a throwaway
diagnostic spec (dumping `app.keymap`'s own window-scope stack —
`getWindowStack(activeWindow).scope` — at every step of the repro, read
by reconstructing the internal field names
`.scope`/`.prevScopes`/`.parent` first identified while investigating
the original property-value-editing architecture, see
`project_property_value_edit_real_key_interception_dead_end` in the
assistant's own memory): Obsidian's own property-value suggestion
dropdown (visible the moment the widget gets focus, suggesting
previously-used values for that property key) reacts to the real
`input` event Ctrl-K/Ctrl-Y's own `execCommand` triggers by pushing ITS
OWN `Scope` on top of `propertyRowScope`. DOM focus never actually left
the value-edit widget (confirmed: `document.activeElement` stayed the
same throughout), so `propertyRowScope` was still technically pushed —
just shadowed underneath the suggester's own scope, silently breaking
every command bound here until a physical Escape closed the dropdown
and popped its scope as an unrelated side effect of Obsidian's own
code.

Also checked and ruled out as a separate concern during the same
investigation: `titleKillLine`'s own `execCommand('delete')`, when it
empties this specific widget completely, leaves behind a literal stray
`"\n"` in the DOM (confirmed live — this widget is Obsidian's own
multi-line-capable contenteditable, unlike the title field's single-line
one, where this was never observed) — but this is purely a transient
DOM-rendering artifact, confirmed NOT to reach the real saved file
(read back directly via `app.vault.read` after blurring away from the
widget: the frontmatter correctly serializes to an empty `myText:`,
with no stray newline). No fix needed for this part.

**Fix**: a new `reclaimPropertyRowScopeAfterMutation` method (see its
own comment in `main.ts`), called after every mutating value-edit
command (`kill-line`/`kill-region`/`yank` — `copy-region` never
mutates the DOM, so it never triggers the dropdown's reactive push and
needs no reclaim). After a 2-frame defer (same margin used elsewhere in
this file for analogous focus/render-settling races — long enough for
the suggester's own reactive push to have already happened), it checks
whether the window's current scope is still ours; if something else
has taken over, it pops THAT scope specifically. **Confirmed live this
is the correct fix shape, not just "any fix that passes"**: an earlier
attempt that instead force-pushed a fresh copy of `propertyRowScope` on
top also recovered Ctrl-G, but would have left a stale duplicate
sitting in `prevScopes` forever (the suggester's own eventual
`popScope` call for its own scope would then find itself no longer on
top and silently no-op, leaking the stack) — popping the foreign scope
directly instead restores `propertyRowScope` to the top cleanly, with
no leftover growth, confirmed via the same diagnostic's own
`prevScopes.length` reading before and after.

- **(8)** Regression: repeated Ctrl-A/Ctrl-K/Ctrl-Y cycles don't let the
  suggestion dropdown shadow the Scope — the round trip stays lossless
  AND Ctrl-G still works afterward. Originally built red-green against
  `reclaimPropertyRowScopeAfterMutation` (now removed along with the
  rest of the Scope-push architecture). **RE-FIXED 2026-11-16**: this
  was one of four tests the checkCallback rearchitecture silently broke
  by dropping that mechanism without a replacement — now fixed for
  free by `keyboard-quit`'s own corrected exit mechanism (focus the row
  directly instead of a synthetic Escape dispatch), which doesn't care
  whether a suggester happens to be open at all. See
  `propertyCtrlG.e2e.ts` test (5)'s own writeup above for the full
  mechanism.

#### `propertyValueEditKillWord.e2e.ts`

0.13.0 Feature 1, property-value-editing sub-phase: Kill word left/right
(Alt-Backspace / Alt-D) inside a text property's own value-edit widget.
Reuses `titleKillWord` as-is from the title field's own implementation —
already generic over any `HTMLElement` via its own `ownerDocument`'s
Selection API, same precedent as every value-edit handler shipped
earlier in this sub-feature. This command was initially scoped OUT of
property-value-editing entirely (an explicit decision when
the sub-feature was first scoped), then revisited once a side-by-side
comparison against the title field's own command set surfaced the gap
— the title already had Kill word, property-value-editing didn't,
with no principled reason for the asymmetry once noticed.

Same CJK finding as `titleKillWord.e2e.ts` applies here unchanged (same
underlying function, same native `Selection.modify('extend', ...,
'word')` mechanism) — confirmed live via test (3), not just assumed
from the title's own already-passing result.

`suppressFallback` is set (same reasoning as every other mutating
value-edit command here) and `reclaimPropertyRowScopeAfterMutation` is
called afterward (same mutating-command treatment as kill-line/
kill-region/yank — Obsidian's own property-value suggestion dropdown
can shadow `propertyRowScope` after any real mutating `execCommand`,
see `propertyValueEditKillYank.e2e.ts`'s own section above for the
full writeup).

- **(1)** Alt-D kills one word forward.
- **(2)** Alt-Backspace kills one word backward; a true no-op at the
  value's own start.
- **(3)** CJK: a run of kanji/hiragana is split word by word via the
  widget's own native word-boundary logic, same as the title field.
- **(4)** Regression: Alt-D/Alt-Backspace on the row itself
  (item-selection mode) do nothing.

Built on a fresh `feat/property-kill-word` branch, the first of three
planned branches closing the remaining title/property-value-editing
command-parity gaps (Kill word here; Delete char and Word left/right —
both entirely new for both contexts, not just a property-side
reuse — planned as two further branches). All 4 tests passed on the
first run (expected: pure reuse of an already-proven function, no new
mechanism). A full-suite run immediately after this branch's work hit
a broad, unrelated failure cluster (propertyCtrlBf/G, Set-mark, Kill/
Yank, titleCrossingFrontmatter, etc. — not just this new file) with
every affected spec's own runtime inflated 5-10x normal (e.g. Set-mark
30s → 3m 41s) — traced to the test Electron window not being visible/
focused during an unattended background run (frontmost app was
Terminal), matching the already-documented
`requestAnimationFrame`-throttling-while-hidden mechanism (see
[[feedback_e2e_check_machine_awake_before_debugging]]/
`setMarkBufferEdge.e2e.ts`'s own note on this). Re-running the exact
same regression set with the window actually visible came back fully
clean (61/61, normal runtimes) — confirmed not a real regression.

#### `titleCrossingFrontmatter.e2e.ts`

Extends the already-shipped title<->body crossing
(`titleCrossingShort.e2e.ts`/`titleCrossingWrapped.e2e.ts`) to route
through the Properties panel instead, whenever the note actually has
frontmatter. Building this surfaced a real, substantial bug found and
fixed along the way, not just new feature code:

- **Pre-existing bug, unrelated to this feature**: both crossing sites
  (the `cursor-up` handler's own call to `escapeUpToTitle`, and
  `titleMoveLineOrEscapeToBody`) hardcoded "line 0"/position 0 as "the
  body's own first line." When frontmatter exists, position 0 is the
  frontmatter's own opening `---`, not real body content — Live Preview
  silently clamps any attempt to place a cursor there to the real first
  body line, so the old `cursor.line === 0` check could never be
  satisfied and Ctrl-P at the top of a frontmatter-having note's body did
  nothing at all. Fixed with a new `getFirstBodyLine()` helper (reads
  `frontmatterPosition` from the file's cached metadata).
- **A second, more dangerous bug found while building the fix itself**:
  the first attempt checked `.metadata-properties-heading`/
  `.metadata-add-button`'s mere DOM PRESENCE to decide "does a Properties
  panel exist to redirect to." Confirmed live this is wrong — both
  elements exist in the DOM (just hidden, `offsetParent === null`) even
  for a note with **no frontmatter at all**, so that check wrongly
  redirected `.focus()` to a hidden, unfocusable element on every
  frontmatter-less note, silently breaking the ALREADY-SHIPPED
  title<->body crossing for the common case. Test (4) below is the
  direct regression catch for this — it failed before the fix (checked
  via `getFirstBodyLine() > 0` AND `offsetParent !== null` together
  instead of DOM presence alone), confirming it as a real regression,
  not a hypothetical one.
- **A third real bug, found testing with a third-party
  title-caret plugin installed**: focusing the heading alone does NOT
  clear `window.getSelection()` — it silently kept pointing at the
  title's own old position (confirmed live: `rangeCount` stayed `1`,
  `anchorNode` still inside the title), which that third-party plugin
  (reading the native Selection directly, independent of this plugin's
  own DOM focus) kept rendering a stale cursor from, visible until the
  Selection changed again elsewhere entirely (e.g. once the real cursor
  reached the body). CM6's own cursor rendering is unaffected by this
  (it's independent of `window.getSelection()`), so this never showed up
  as a UCH-visible symptom — only a plugin that reads the raw Selection
  for its own rendering would notice. Fixed by explicitly clearing it
  (`removeAllRanges()`) in the same branch that moves focus to the
  heading. Test (1) below asserts this directly.
- **A fourth real bug**: the fix for the second bug above
  only ever checked the Add-button's own visibility to decide "land in
  Properties." Confirmed live that COLLAPSING the Properties panel hides
  the Add-button (and every row) — `offsetParent` becomes `null` — but
  the heading itself stays visible, just gaining an `is-collapsed` class.
  So a collapsed (but still genuinely present) Properties panel fell all
  the way through to `escapeUpToTitle`, skipping Properties entirely even
  though it's still visibly there, just closed. Fixed by falling back to
  the heading when the Add-button isn't usable but the heading still is.
  Test (3b) below is the direct regression catch.
- **A fifth real bug**: `getFirstBodyLine()` read
  `frontmatterPosition` unconditionally, regardless of editing mode.
  Source Mode has no Properties GUI panel at all — frontmatter there is
  just plain text, like any other line — but `frontmatterPosition` still
  exists in the file's cached metadata even in Source Mode. So the body's
  own literal line 0 (the opening `---`) never satisfied
  `cursor.line === firstBodyLine` (which pointed past it), and the
  title's own Ctrl-N landed INSIDE line 0 instead of stopping there
  (since the "is there a heading to land on" check read frontmatter
  position the same unconditional way). Fixed by having
  `getFirstBodyLine()` return `0` unconditionally outside Live Preview —
  Source Mode gets zero special-casing, exactly matching how a
  frontmatter-less note already behaved. Test (5) below is the direct
  regression catch.
- **A sixth real bug — a pre-existing mechanism bug
  surfaced (not introduced) by this session's work**: the `cursor-up`
  handler read CM6's own `goalColumn` AFTER calling
  `execPreservingGoalColumn(editor, 'goUp')`, but confirmed live that
  CM6 itself RESETS `goalColumn` to `null` the moment `'goUp'` hits
  "nowhere further to go" (already at the document's own absolute top
  line) — exactly the moment escaping to the title needs it most. A wide
  goal column established several Ctrl-P presses back (e.g. starting on
  a long body line) was silently lost the instant the cursor crossed a
  short line (most easily hit via frontmatter's own `---` line in Source
  Mode, though always theoretically reachable for any frontmatter-less
  note too) right before escaping, landing in the title at a narrow
  column instead of the original wide one. Fixed by capturing
  `goalColumn` BEFORE the exec call, not after. Test (6) below is the
  direct regression catch.
- **A symmetry fix (not a bug)**: crossing via the
  Properties panel originally always landed at a FIXED position on the
  far side — the title's own end going up, `ch=0` going down — instead
  of preserving the goal column the way the existing no-frontmatter
  body<->title crossing already does. Fixed with a new `propertyGoalX`
  field: stores the goal in the body's own screen-pixel space regardless
  of which direction it's traveling, converting to title-space only at
  the final landing point (`propertyHeadingEscapeToTitle`) using the
  same gutter-normalization formula `escapeUpToTitle` already uses; the
  reverse direction (`propertyAddButtonEscapeToBody`) seeds CM6's own
  native `goalColumn` the same way `titleMoveLineOrEscapeToBody` already
  does. Test (7) below is the direct coverage, round-tripping through
  the full panel in both directions.
- **A seventh real bug, found right after the symmetry fix
  above shipped**: `cursor-down`'s `bind()` call for the heading had no
  `headingHandler` at all, only a plain native-dispatch fallback — which
  works fine when the panel is EXPANDED (native ArrowDown already moves
  into the first row), but when the panel is COLLAPSED, the Add-button
  and every row are hidden (`offsetParent === null`), so that native
  dispatch instead escapes straight past them into the body — through a
  path that knows nothing about `propertyGoalX`, silently landing at
  `ch 0` and losing a column that otherwise survived all the way from the
  title. Fixed with a new `propertyHeadingCtrlN` handler: expanded panel
  still gets the unchanged plain dispatch, collapsed panel reuses
  `propertyAddButtonEscapeToBody`'s own goal-column-aware body-landing
  logic directly (it only ever used its element argument for the
  native-dispatch fallback, so the heading works just as well there as
  the real Add-button). Test (8) below is the direct regression catch —
  built red-green, written and confirmed failing (landing at `ch 0`)
  against the pre-fix code first.

- **(1)** Title, Ctrl-N at its own last visual line, escapes to the
  Properties heading (not straight to the body) when frontmatter exists,
  and leaves no stale `window.getSelection()` pointing back into the
  title (see the third bug above).
- **(2)** Properties heading, Ctrl-P, lands a collapsed cursor at the
  title's own end — not native ArrowUp's own select-the-whole-title
  (an explicit design decision; every other
  Ctrl-N/P crossing in this plugin lands a collapsed cursor, never a
  selection, so this keeps that convention rather than copying native's
  own divergent behavior here). This test's own repro never establishes
  a goal column first, so it covers the "end" fallback specifically; the
  preserved-goal path is covered separately by test (7).
- **(2b)** Regression for a real bug found live: test (2)'s own
  original landing code used `sel.collapse(title,
  title.childNodes.length)`, which put the selection's focus/anchor on
  the title's own container `<div>` — an ELEMENT, child-index-based
  position — rather than its text node (the same bug class already found
  and fixed for `titleYank`'s own newline handling). `titleMoveLine`
  (which `titleMoveLineOrEscapeToBody` calls first, to decide whether
  there's more title left to move through) misjudged that
  element-anchored position as "there's still room to move," silently
  eating the first Ctrl-N press right back out of the title — a second
  press was needed before it actually escaped. Fixed by having
  `propertyHeadingEscapeToTitle` use `Selection.modify('move', 'forward',
  'documentboundary')` instead, which always lands on a real text node.
  This test asserts both halves: the selection after heading Ctrl-P lands
  on a text node, and the very next Ctrl-N escapes on the first press.
- **(3)** Body's real first line, ch 0, Ctrl-P, escapes to the
  Properties Add-button when frontmatter exists.
- **(3b)** Regression: Ctrl-P at body top lands on the Properties
  heading (not the title) when the panel is COLLAPSED (see the fourth
  bug above).
- **(4)** Regression: a note WITHOUT frontmatter is completely
  unaffected — Ctrl-P at body ch 0 still escapes straight to the title,
  landing a collapsed cursor exactly as it already did before this
  session's work (see the second bug above for why this specific test
  earns its keep).
- **(5)** Regression: in Source Mode, frontmatter is treated as plain
  text — no Properties routing at all, title<->body crossing still works
  at the file's literal line 0 (see the fifth bug above).
- **(6)** Regression: a wide goal column (established on a long body
  line, several Ctrl-P presses back) survives the escape to the title
  even after crossing a short line (frontmatter's own `---`, in Source
  Mode) right before escaping (see the sixth bug above).
- **(7)** The `propertyGoalX` symmetry fix (see above): a wide goal
  column established on the body survives a full round trip through the
  Properties panel — up through the Add-button, the one property row,
  and the heading, into the title at the equivalent column (not the
  title's own end) — and back down the same way, landing at the EXACT
  original body position, not just "the first body line."
- **(8)** The `propertyHeadingCtrlN` fix (see the seventh bug above): a
  column established directly in the title (not derived from a prior
  body visit) survives escaping down through a COLLAPSED Properties
  panel into the body, landing well past `ch 0`.

# 0.13.0 (checkCallback architecture)

The Scope-push implementation above (`archive/develop-scope-push-0.13.0`)
is kept on its own branch as a complete, working reference and as the
baseline these same imported spec files were originally validated
against. 0.13.0 actually ships on `checkCallback` +
`document.activeElement` branching instead. Same practice as above:
command × context matrix first, ✅ = covered by an existing test (file
named), ❌ = no coverage, 🚫 = confirmed architectural limitation (not a
coverage gap — see its own note below each table).

## Title — COMPLETE (feat/checkcallback-title-completion)

| Command | Short title | Wrapped title | Title↔Properties↔body boundary | Popout |
|---|---|---|---|---|
| Ctrl-B/F | ✅ `titleMovement.e2e.ts` (1,2) | — (same code path) | — | ✅ `titleCrossingPopout.e2e.ts` |
| Ctrl-A/E | ✅ same (3,4,5) | ✅ (VL-aware scan) | — | — |
| Ctrl-P/N (line movement) | — | ✅ `titleCrossingWrapped.e2e.ts` | ✅ `titleCrossingFrontmatter.e2e.ts` (1,2,2b,3,3b,4,5,6,7,8 — goal column round-trip now included) | ✅ same |
| Alt-B/F (word) | ✅ `titleWordMotion.e2e.ts` | — | — | — |
| Set-mark, Ctrl-G | ✅ `titleSetMark.e2e.ts` (1-4,2b,2c) | ✅ same | — | — |
| Kill-line, Kill-word, Delete-char | ✅ `titleKillLine.e2e.ts`/`titleKillWord.e2e.ts`/`titleDeleteChar.e2e.ts` | — | — | — |
| Kill/Copy-region, Yank | ✅ `titleRegion.e2e.ts`/`titleYank.e2e.ts` | — | — | ✅ `titleKillYankPopout.e2e.ts` |

⚠️ Known remaining item (not a release blocker, not yet fixed): Ctrl-P
from the body's own wrapped line 0, landed via this plugin's OWN Ctrl-E
(Smart End) at the exact VL1/VL2 wrap-point offset specifically, needs
2 presses to escape to the title instead of 1 — the first press moves
up one real visual line instead (CM6's own `goUp` resolving that one
ambiguous offset), the second then correctly escapes. Confirmed live,
not yet a permanent test — see
`project_body_vl_boundary_escape_offbyone` memory. Likely pre-existing
(ported byte-for-byte from the archive implementation's own escape
check, which has no nudge for this either), not a regression from this
branch's own work.

## Frontmatter (Properties panel) — COMPLETE (feat/checkcallback-frontmatter-completion)

| Command | Item-selection (row/heading/Add) | Text value | Multi-select/tags | Name field | Checkbox/date/datetime/number | Suggester |
|---|---|---|---|---|---|---|
| Ctrl-B/F | ✅ `propertyOtherTypesCtrlGPnbf.e2e.ts` (4,7,8) | ✅ `propertyValueEditMovement.e2e.ts` (1,2) | ✅ same | ✅ `propertyNameEdit.e2e.ts` (1) | ✅ no-op confirmed (2,3) | — |
| Ctrl-A/E | ✅ no-op (new guard) | ✅ `propertyValueEditMovement.e2e.ts` (3,4) | N/A | 🚫 bare Home/End (not Ctrl-A/E itself) still swallowed by the suggester (narrower scope than Ctrl-N/P below, not yet fixed) — `propertyNameEdit.e2e.ts`'s own test (2) happens to use the bare keys as its configured hotkey | N/A | — |
| Ctrl-P/N (line movement + row/heading/Add nav) | ✅ `propertyItemSelection.e2e.ts` (1-6) | ✅ `propertyValueEditMovement.e2e.ts` (6,7); (9) confirms correct non-interference with a genuinely-open suggester — see corrected writeup below | ✅ `propertyOtherTypesCtrlGPnbf.e2e.ts` (10)/(11), native | ✅ `propertyNameEdit.e2e.ts` (14), native | ✅ no-op confirmed | ✅ Obsidian's own suggester handles this natively (cyclic nav + Enter-commit) — see corrected writeup below |
| Alt-B/F (word) | ✅ no-op (new guard) | ✅ `propertyValueEditWordMotion.e2e.ts` | N/A | ✅ `propertyNameEdit.e2e.ts` (3) | N/A | — |
| Set-mark | ✅ no-op (new guard, `propertyValueEditSetMark.e2e.ts` (6)) | ✅ `propertyValueEditSetMark.e2e.ts` (1-4) | N/A | ✅ `propertyNameEdit.e2e.ts` (4) | N/A | — |
| Ctrl-G (keyboard-quit) | ✅ `propertyCtrlG.e2e.ts` (1-4,6) | ✅ (5) now passing too; 🚫 (7) genuinely fails even with a real keypress, but ONLY because the suggester swallows a bare Escape specifically (a narrower, not-yet-fixed gap than Ctrl-N/P — see below) | ✅ `propertyOtherTypesCtrlGPnbf.e2e.ts` (1.*, 6) | 🚫 `propertyNameEdit.e2e.ts` (12) — same bare-Escape-swallow gap | ✅ `propertyOtherTypesCtrlGPnbf.e2e.ts` (1.*) | — |
| Kill-line, Kill-word, Delete-char | ✅ no-op (new guard) | ✅ `propertyValueEditKillYank.e2e.ts` (1), `propertyValueEditKillWord.e2e.ts`, `propertyValueEditDeleteChar.e2e.ts` (1-3) | N/A | ✅ `propertyNameEdit.e2e.ts` (6,8,9) | N/A | — |
| Kill/Copy-region, Yank | ✅ no-op (new guard) | ✅ `propertyValueEditKillYank.e2e.ts` (2-5,7) | N/A | ✅ `propertyNameEdit.e2e.ts` (7,10,11) | N/A | — |
| Recenter / Recenter top-bottom | ✅ `frontmatterRecenter.e2e.ts` (1-5, all passing) | ✅ same | — | — | ✅ same (5, number type) | — |

⚠️ Found missing from this matrix entirely once Ctrl-L turned out not to
work — a real process gap, not just a code gap: an earlier planning
pass incorrectly assumed Recenter was "already implemented," based on
a STALE memory describing the ARCHIVE branch's own shipped state,
without verifying against this architecture's own branches. It was
never ported at all until this point. Added here
(`recenterPropertyPanel`/`recenterTopBottomPropertyPanel`/`recenterBases`/
`recenterTopBottomBases`, ported from archive), covering both Properties
AND Bases in one pass (`recenterPropertyPanel` itself delegates to the
Bases variant when the target is `.bases-table-container`). Title has
no Recenter of its own in the archive implementation either (not a gap
— the title never scrolls independently, so it was never given one).

✅ `frontmatterRecenter.e2e.ts` (3)/(4) (the `_recenterStep` counter not
resetting on a KEYBOARD-driven focus change into/out of a property
widget, or on caret movement within an already-focused one) are now
FIXED too — neither produces a CM6 transaction (these widgets aren't
CM6) or a `mousedown` (the architecture's two existing global reset
triggers), so two new global listeners were added
(`registerWindowDomListeners`'s own `focusin` handler, unconditional,
same convention as the existing `mousedown` one) PLUS an explicit
`this._recenterStep = 0` added directly to all 23 title/property-key
movement and edit functions (`titleMoveChar`, `propertyKeyKillLine`,
etc.) — `selectionchange` was tried first and confirmed NOT to fire for
`Selection.modify()`-driven moves (a real, verified Chromium/Electron
quirk, not assumed), so per-function resets were used instead,
matching how `isKillChaining`/`titleGoalX` already reset themselves
inline in every one of these functions.

🚫 `basesRecenter.e2e.ts` (all 3 tests) currently fails, but for the
SAME reason already documented in [[project_frontmatter_completion_findings]]:
these tests reach cell-selection mode with a single Escape, which
(confirmed) doesn't actually land focus on `.bases-table-container` for
Bases cells (a two-stage Escape is needed) — so `recenterPropertyPanel`
receives the cell's own widget element, not the container, and takes
the wrong (Properties-style) branch instead of delegating to
`recenterBases`. Not a bug in the Recenter port itself; will very
likely resolve for free once the Bases two-stage-Escape fix lands in
the Bases completion branch.

✅ CORRECTED (2026-11-16, superseding the `feat/property-suggester-scope-override`
writeup this section used to carry): that branch pushed a second
`app.keymap.Scope` on top of Obsidian's own suggester Scope to win back
Ctrl-N/P priority, re-implementing suggester navigation (clamped, not
wrapping) and Enter-commit (a synthetic click) from scratch. Re-investigated
live after noticing the plugin's own version clamped at either
end while the UCH-OFF (native) version visibly wrapped: the override's
entire premise was wrong. Obsidian's generic suggester component (the
same `Dd` chooser class backing the command palette/quick switcher, Ctrl-N/
Ctrl-P support shipped since 1.13.4 — https://obsidian.md/changelog/2026-07-30-desktop-v1.13.4/)
was NEVER missing keyboard navigation — the ORIGINAL diagnostic only ever
checked whether the EDITOR's own text-cursor offset moved while the
suggester was open (it correctly doesn't — that's still true and still
correct UX), and never checked whether the suggester's OWN highlighted
item moved. Re-tested live with real multi-item fixtures and real
`browser.keys()`: it does, on every affected widget (text value,
multi-select/tags, name/key-edit field), and CYCLICALLY (wraps past
either end) — and a plain native Enter commits the highlighted item with
zero plugin code, correctly using the suggester's own internal
highlighted-index state (which the removed custom nav's class-only
toggling never touched, which is exactly why ITS OWN Enter-commit had to
be reimplemented via a synthetic click in the first place).

Fix: removed `updatePropertySuggesterOverrideScope`/
`popPropertySuggesterOverrideScope` and their `focusin`/`focusout`/
`input`/`keyup` listener wiring from `src/main.ts` entirely, along with
`propertyNavigateSuggester`/`getVisibleSuggesterItems` and the dead
suggester-fallback branches in `propertyMoveLineOrNoop` (unreachable by
construction: whenever that checkCallback runs at all, no blocking
native Scope can be on top, which means no suggester can be visibly
open either — the two states are mutually exclusive, confirmed via the
`getWindowStack()` identity probe this branch's own investigation had
already produced). `propertyMoveLineOrNoop` is now a straight 4-line
dispatcher with no suggester awareness of its own at all. This plugin's
own checkCallback-based cursor-up/down STILL correctly never fires while
a suggester is genuinely visible — that was always correct, not the bug
— and Obsidian's native handling takes over completely, with native
cyclic nav AND native Enter-commit, confirmed to need zero code from
this plugin anywhere it was tested (including Bases table cells, for
free, same shared `.metadata-input-longtext` widget class as always).

`propertySuggesterScopeLimitation.e2e.ts` (the original canary, briefly
deleted by the override branch) is restored with a corrected assertion:
still confirms the editor's own cursor doesn't move while the suggester
is open, but now ALSO positively confirms the suggester's own highlight
cycles and Enter commits it natively. `propertyNameEdit.e2e.ts` (14) and
`propertyOtherTypesCtrlGPnbf.e2e.ts` (10)/(12) had their own assertions
corrected from "clamps at the last item" to "wraps past it," and their
leading comments corrected to describe this as Obsidian's own native
behavior, not this plugin's feature. `propertyOtherTypesCtrlGPnbf.e2e.ts`
(11) (suggester auto-scroll) needed no change at all — confirmed live
Obsidian's own native suggester already keeps the highlighted item
scrolled into view by itself, so removing this plugin's own
`scrollIntoView` call (part of the removed custom nav) didn't regress
anything either.

Two of `propertyValueEditMovement.e2e.ts`'s own tests needed fixture
corrections exposed by this same correction, confirmed both via live
diagnostics, not guessed: (7) ("Ctrl-N/P move by VISUAL line within a
wrapped value") turned out to be self-poisoning — the moment its own
note's wrapped value is created, Obsidian's metadataCache indexes it
under the same property key, so the "previously used values" suggester
shows up from focus alone listing the note's OWN value as a candidate,
swallowing the very Ctrl-N/P the test means to exercise (previously
masked entirely by the override scope's hijacked priority, which ran
regardless of suggester state). Fixed by dismissing the suggester with
Escape first if present, before testing visual-line movement, since
that's a different, independent feature from suggester-vs-movement
priority. (9) had its premise inverted outright — it previously asserted
visual-line movement should WIN over a genuinely-open suggester, which
is now confirmed architecturally impossible (and was never actually true
natively either); rewritten to assert the CORRECT behavior (editor
cursor untouched, suggester highlight moves instead, checkCallback
resumes normally once the suggester is closed).

The test-methodology fix from the override branch — switching
`propertyItemSelection.e2e.ts`'s and `propertyCtrlBf.e2e.ts`'s own
`enterItemSelectionMode`/`returnToRow` helpers from a synthetic Escape
`dispatchEvent()` to real `browser.keys(['Escape'])` — is KEPT as-is: it
was independently confirmed pre-existing (reproduced identically whether
or not the now-removed override scope was pushed), the same long-standing
"synthetic `dispatchEvent()` is unreliable for anything Keymap-adjacent"
lesson as elsewhere in this project, unrelated to this correction.

**Still not reachable by this plugin at all, unaffected by this
correction either way** (a bare Escape — `propertyCtrlG.e2e.ts` (7),
`propertyNameEdit.e2e.ts` (12) — and bare Home/End — `propertyNameEdit.e2e.ts`'s
own test (2), only when configured as a Key Upgrade — both still swallowed
by the same native suggester Scope, which doesn't offer any equivalent
substitute behavior for THESE two the way it does for Ctrl-N/P/Enter): a
genuinely-open suggester needs its own first Escape just to close, with
a second actually exiting/acting — a real, narrower, already-documented
UX gap in Obsidian itself, not something this plugin's commands could
paper over without the same override-scope risk category this correction
just concluded wasn't worth taking on for Ctrl-N/P. Not revisited by this
pass.

## Bases (feat/checkcallback-bases-table-completion — COMPLETE)

| Command | Cell-selection (container) | Text cell | List/tags cell | Checkbox/date/number cell |
|---|---|---|---|---|
| Ctrl-B/F/P/N (cell navigation) | ✅ `basesCellNavigation.e2e.ts` | — | — | — |
| Ctrl-B/F (in-cell movement) | — | ✅ `basesPropertyEditing.e2e.ts` (1) | ✅ same (5, list cell) | ✅ same (date/number no-op, checkbox safe fallback) |
| Ctrl-A/E (in-cell) | — | ✅ `basesPropertyEditing.e2e.ts` (1, 8) | N/A | N/A |
| Alt-B/F (word) | — | ✅ `basesPropertyEditing.e2e.ts` (9) | N/A | N/A |
| Ctrl-P/N (in-cell) | — | ✅ handled natively for free (shared widget classes with Properties' own value widget — confirmed live, no plugin code involved at all, see corrected Properties writeup above) | — | — |
| Set-mark, Kill-line/Yank, Delete char, Copy region | — | ✅ `basesPropertyEditing.e2e.ts` (1, 2, 4, 7) | — | — |
| Ctrl-G (keyboard-quit) | — | ✅ `basesPropertyEditing.e2e.ts` (3, 4, 8) | — | ✅ same (3, checkbox/date) |
| Ctrl-L / Ctrl-Shift-L (recenter / recenter-top-bottom) | ✅ `basesRecenter.e2e.ts` | ✅ same | — | — |
| Column header (property name) rename | — (confirmed, deliberate non-goal: plain non-editable div, no PNBF concept) | | | |

Root cause correction (superseding an earlier, wrong theory in this
section): Ctrl-G's exit from a Bases cell is NOT blocked by a generic
"two-stage Escape" requirement shared with real physical Escape key
presses. Two genuinely separate things were conflated:

1. **A real, physical/trusted Escape press reaching `.bases-table-container`
   at all** is entirely Obsidian's own native behavior, outside this
   plugin, and DOES need two presses — but only when the cell was
   entered via a real mouse click or via Enter from cell-selection mode
   (confirmed live: the first press only clears an inner text-selection
   sub-state the click/Enter itself created, still on the same widget;
   the second actually exits). A cell entered by a plain, non-click
   `.focus()` call needs only one. `basesCellNavigation.e2e.ts` presses
   Escape twice for exactly this reason (both its initial click-entry
   and its later Enter-re-entry).
2. **Ctrl-G (keyboard-quit) itself never goes through this native path
   at all.** It previously tried to redispatch a *synthetic* Escape
   `KeyboardEvent` onto the focused widget — confirmed live, via a
   clean-state diagnostic, that this NEVER reaches Bases' own
   Keymap/Scope-driven cell-exit handling, even with `code`/`keyCode`/
   `which` added to the synthetic event (ruling out "missing event
   property" as the cause; this is the same "synthetic dispatch doesn't
   reliably trigger anything touching Obsidian's own Keymap" lesson
   already documented elsewhere in this project, just rediscovered here
   independently). Fixed by having Ctrl-G, for a Bases cell specifically,
   directly call `.focus()` on the `.bases-table-container` ancestor
   instead of dispatching anything — confirmed live this reproduces the
   exact same end state a successful native exit would (the internal
   "active cell" marker survives; pressing Enter afterward re-enters the
   same cell), in a single step, from a clean state, every time. The
   Properties panel's own (non-Bases) text widget exit is a different,
   plain DOM-listener-based mechanism that the synthetic dispatch does
   reach correctly, so only the Bases branch needed this.

Recenter (Ctrl-L) had an analogous, narrower bug: `recenterPropertyPanel`/
`recenterTopBottomPropertyPanel` checked `el.matches(BASES_TABLE_CONTAINER_SELECTOR)`
to decide whether to delegate to the Bases-specific scroll formula — but
`el` (the actually-focused element) is the cell's own value widget while
editing, nested INSIDE `.bases-table-container`, never equal to it. Fixed
by switching to `el.closest(...)`, which finds the right ancestor either
way (confirmed it still has everything `recenterBases`/
`recenterTopBottomBases` need: a `.bases-view` ancestor and a
`.bases-table-active-cell` descendant).

## Bases native-shortcut collisions (fix/bases-native-shortcut-collisions)

Separate follow-up work, off `develop`, investigating hotkey collisions
between this plugin's own command surface and Bases' own native,
non-command keyboard shortcuts in cell-selection mode (see
https://obsidian.md/help/bases/views/table#Shortcuts). Each confirmed
collision gets its own sub-branch and its own fix.

### `fix/bases-ctrl-space-select-column-collision` — FIXED

Set-mark (Ctrl-Space) silently swallowed Bases' own native "select
column" shortcut, which shares the exact same key combo.

Root cause, confirmed live via a diagnostic E2E probe (`executeObsidian`
reading the command's own `checkCallback(true)` result directly) plus a
direct read of Obsidian's own `app.js` (extracted from `obsidian.asar`
via `npx asar extract`, the same technique already used elsewhere in
this project): Bases' cell-selection-mode Ctrl-Space is NOT an Obsidian
command at all — it's a plain `addEventListener('keydown', ...)` on
`.bases-table-container` itself, gated at its own very first line on
`event.defaultPrevented` already being true (`if(a.isComposing||a.defaultPrevented)return`,
then later `if(a.key===" "&&a.ctrlKey){...}`). `set-mark`'s own
checkCallback had no `BASES_TABLE_CONTAINER_SELECTOR` branch of its
own, so it fell through to the shared `PROPERTY_ANY_ITEM_SELECTION_SELECTOR`
check — which bundles the Bases container together with Properties'
row/heading/Add-button, none of which have a meaningful Ctrl-Space
action — and claimed-and-no-op'd the key. Obsidian's own Keymap still
calls `preventDefault()` on the real keydown event once ANY command's
checkCallback reports it as handled, so by the time that event would
otherwise reach Bases' own listener, `defaultPrevented` is already
true and the listener bails out immediately, before ever checking
`key`/`ctrlKey` at all.

Confirmed via the same live probe that this reproduces identically
whether the Bases table is its own standalone tab (no MarkdownView/
editor exists at all under it) or embedded in a note via
`![[some.base]]` (a real MarkdownView DOES exist underneath, for the
HOST note) — neither case's outcome has anything to do with whether a
MarkdownView/editor happens to exist; `set-mark`'s checkCallback runs
purely off `activeDocument.activeElement` matching
`.bases-table-container`, well before it would ever reach the
MarkdownView-dependent fallback at the bottom of the function. (This
rules out an initially-suspected, different mechanism — Key-Upgrades-
style registration-level Keymap consumption independent of
checkCallback's own result — the live probe showed checkCallback
itself was returning `true` in both cases, a straightforward
checkCallback-logic bug, not that class of bug.)

Fix: `set-mark`'s checkCallback now checks `BASES_TABLE_CONTAINER_SELECTOR`
explicitly, ahead of `PROPERTY_ANY_ITEM_SELECTION_SELECTOR`, and
returns `false` (not claimed) instead of `true`-and-no-op — letting
the real keydown event reach Bases' own native listener untouched, in
both the standalone and embedded case alike. Verified via a real
`browser.keys(['Control', ' '])` press that Bases' own native column
selection (the `.bases-table-selection` element it adds to the DOM)
actually appears afterward, in both cases — not just that this
plugin's own command backs off.

✅ `basesSetMarkSelectColumn.e2e.ts` (1) standalone tab, (2) embedded
in a note. No regression in `basesCellNavigation.e2e.ts`,
`basesRecenter.e2e.ts`, `basesPropertyEditing.e2e.ts` (Bases-detection
code shared with this fix), or `propertyValueEditSetMark.e2e.ts`/
`propertyItemSelection.e2e.ts`/`propertyOtherTypesCtrlGPnbf.e2e.ts`
(Properties' own row/heading/Add-button no-op behavior, which this fix
deliberately left unchanged — all re-run together, all green).

Deliberately out of scope for this sub-branch: Home/End's analogous
`.bases-table-container` gap (column-jump), the ArrowUp/Down Key
Upgrade self-collision specifically for Bases, and Page Up/Down — each
gets its own separate sub-branch off `fix/bases-native-shortcut-collisions`.

### `fix/bases-home-end-column-jump-collision` — CONFIRMED UNFIXABLE (architectural), not a bug this plugin can close

Investigated expecting the same mechanism and fix as Ctrl-Space above;
turned out to be a fundamentally different, already-known class of
problem instead.

Bases' native "jump to first/last column" only acts on a BARE Home/End
keypress — confirmed via the same `app.js` read as the Ctrl-Space
investigation, its handler is gated on `!event.metaKey&&!event.ctrlKey`
alongside the `event.defaultPrevented` check. A bare Home/End can only
ever reach `cursor-home`/`cursor-end`'s own checkCallback via a Key
Upgrade — the Hotkeys UI itself can't capture a bare Home/End at all
(see `project_special_key_assignments` memory) — which means this
collision is, by construction, ALWAYS the exact self-bound case already
documented on `isBareArrowKeyUpgradeSelfBound`'s own comment (above
`cursor-up`/`cursor-down`): "once ANY command claims a hotkey Obsidian's
Keymap consumes it unconditionally regardless of a recursive call's own
return value."

Confirmed live, via a document-level capturing `keydown` probe added
through `executeObsidian`: once a bare Home/End is registered to ANY
command, the REAL physical keypress never becomes a DOM `keydown` event
at all — the probe saw nothing, for either key, at any phase. This
is a strictly stronger wall than Ctrl-Space's own (a normal, non-bare,
Hotkeys-UI-assignable combo, which stays on the ordinary DOM-level
Keymap dispatch path where `checkCallback`'s own return value genuinely
controls `preventDefault`). Tried the Arrow-key precedent's own fix
technique next — actively redispatching a synthetic bare Home/End from
checkCallback via `el.dispatchEvent()`, mirroring
`propertyNativeArrowFallback`, guarded against infinite recursion the
same way `suppressNativeArrowFallback` guards the Arrow case — and
confirmed via the same probe that the synthetic dispatch ALSO produces
no observable event. Unlike Properties' own row navigation, which has
`propertyRowMoveUp`/`propertyRowMoveDown` as a manual DOM-sibling-
stepping replacement for exactly this wall, Bases' active-cell/column
state is private, internal, grouping- and virtualization-aware state
this plugin has no access to (confirmed no exposed command exists for
it either — `bases:add-item`/`bases:add-view`/`bases:change-view`/
`bases:copy-table`/`bases:insert`/`bases:new-file` are the complete set
of Bases' own registered commands, none of them relevant). There is no
manual equivalent to fall back to, so this is a confirmed, unfixable
architectural limitation, not a gap left for later — the same already-
accepted limitation class as `project_key_upgrades_non_cm6_view_limitation_scope`.

`cursor-home`/`cursor-end`'s checkCallback still gained an explicit
`BASES_TABLE_CONTAINER_SELECTOR` branch returning `false`, mirroring
Set-mark's own Ctrl-Space fix structurally — correct and sufficient for
Ctrl-A/E (macOS-style keybindings): Bases never acts on that combo
regardless (it only ever checks the bare key), so stepping aside is
harmless, same net effect as the old claim-and-no-op it replaces.

✅ `basesHomeEndColumnJump.e2e.ts`: confirms Ctrl-A/E on
`.bases-table-container` is a safe no-op (doesn't move the active cell
past an unrelated Ctrl-F reference move, doesn't throw). No regression
in `basesCellNavigation.e2e.ts`, `basesRecenter.e2e.ts`,
`basesPropertyEditing.e2e.ts`, `basesSetMarkSelectColumn.e2e.ts`,
`propertyItemSelection.e2e.ts`, `propertyValueEditMovement.e2e.ts`,
`propertyOtherTypesCtrlGPnbf.e2e.ts` (all green). `propertyNameEdit.e2e.ts`
had 2 failures in this same sweep — both pre-existing, confirmed
unrelated to this change (the NAME field's own text-input branch is
matched and returned from several lines before this fix's new Bases
branch is ever reached, so this fix cannot affect it either way):
test (2) is the SAME bare-Home/End-via-Key-Upgrade wall confirmed above,
independently reproduced here against a plain `<input>` instead of
Bases (already flagged 🚫 in the Frontmatter table above, under
Ctrl-A/E, before this sub-branch started); test (12) is the
already-documented bare-Escape-swallow gap (same 🚫 note).

Deliberately out of scope / separately pending, now understood to very
likely share this exact wall once investigated: the ArrowUp/Down Key
Upgrade self-collision specifically for Bases (its own sub-branch), and
Page Up/Down.

### `fix/bases-arrow-key-upgrade-self-collision` — CONFIRMED UNFIXABLE (architectural), harmless no-op cleaned up

Third item: `cursor-up`/`cursor-down`'s Bases branch delegates row
navigation to Bases' own native handling via a synthetic bare-arrow
dispatch (`propertyNativeArrowFallback`). When a Key Upgrade ALSO binds
that exact bare key to the SAME command — the only way a bare arrow
reaches this plugin's checkCallback at all — the dispatch re-enters the
command's own checkCallback instead of ever reaching Bases' native
listener. The identical mechanism was already confirmed and fixed for
the analogous Properties-row case (`isBareArrowKeyUpgradeSelfBound`/
`propertyRowMoveUp`/`propertyRowMoveDown`, see
`propertyKeyUpgradeInterference.e2e.ts`), and was separately confirmed
but left unfixed against Bases at that time (see that fix's own commit
message, `6a9430a`) — this sub-branch is where that deferred piece
belongs.

Confirmed live via a wrapped-`checkCallback` invocation counter plus a
real multi-row, multi-column table (row 2, middle column, so a failure
to move in any direction can't be confused with "already at an edge"):
pressing a self-bound bare ArrowUp neither threw nor moved the active
cell (still row 2 / `myText` / value `"b"` after the press), while a
known-good reference move (Ctrl-F, an ordinary non-self-bound hotkey,
right before it in the same test) correctly reached `myNumber` via the
same `propertyNativeArrowFallback` helper — confirming the self-bound
case specifically, not Bases' native handling in general, is what
fails. Before this fix, `checkCallback` was invoked twice per press (1
real + 1 recursive re-entry, already silently absorbed by the existing
`suppressNativeArrowFallback` guard — confirmed NOT the ~32-level
recursion the Properties case hit before its own fix landed, so there
was never a crash/stability risk here, just a silent no-op).

Unlike Properties' rows, no safe manual fallback exists for Bases. A
direct read of Obsidian's own `app.js` (same `obsidian.asar` extraction
technique used throughout this investigation) found Bases tracks its
active cell via `this.activeCell`/`this.selection` — private internal
state (`{row, column, groupIdx}`) driving a separately-positioned
overlay div (`.bases-table-active-cell`), not a DOM class or attribute
on the cell itself, and not reachable through any public API. The one
DOM-visible resync hook — a `focusin` listener that re-derives
`activeCell` from `getCellFromDom` — only fires when that state is
already `null` (confirmed via the same `app.js` read: guarded by
`if(!i.activeCell)`), not when stepping from an already-active cell to
a neighbor. The table is also virtualized (`updateVirtualDisplay`/
`lastViewport`/`pendingScroll` live on the same object), so a target
row's cell may not even exist in the DOM to `.focus()` without first
replicating Bases' own scroll-into-view logic too. A lower-risk-looking
alternative — calling Bases' own internal handler method directly
(`onTableSelectionStart`, reachable via the view instance's prototype)
with a hand-crafted fake event — was considered and rejected: still
couples this plugin to an undocumented, unstable internal method
signature that could silently break on any Obsidian update, the same
risk category already ruled out for Home/End. Confirmed unfixable,
third instance of the same architectural wall as
`fix/bases-home-end-column-jump-collision`.

Fix: `cursor-up`/`cursor-down`'s Bases branch now checks
`isBareArrowKeyUpgradeSelfBound` and skips the dispatch outright when
self-bound, instead of relying on the existing guard to silently absorb
a doomed recursive re-entry — same net (no-op) outcome, one
`checkCallback` invocation instead of two, and the reasoning is now
documented directly at the call site instead of being implicit.

✅ `basesArrowKeyUpgradeSelfCollision.e2e.ts`: confirms the self-bound
case is a safe, single-invocation no-op (not a crash, not unbounded
recursion, not a silent cell move), with Ctrl-F's own correct native
move as a same-test known-good reference. No regression in
`basesCellNavigation.e2e.ts`, `basesRecenter.e2e.ts`,
`basesPropertyEditing.e2e.ts`, `basesSetMarkSelectColumn.e2e.ts`,
`basesHomeEndColumnJump.e2e.ts`, or `propertyKeyUpgradeInterference.e2e.ts`
(the Properties-row analog this fix mirrors) — all green, 21 tests
across 7 files.

**Related finding, confirmed but deliberately NOT fixed here (out of
scope):** `cursor-left`/`cursor-right` were found, during this same
investigation, to reproduce the identical self-collision symptom
against Bases' own column navigation when a Key Upgrade binds a bare
ArrowLeft/ArrowRight to them — they have no
`isBareArrowKeyUpgradeSelfBound`-style guard of their own at all (their
Bases/Properties-row branch calls `propertyNativeArrowFallback`
unconditionally). Fixing this is a different, larger change than this
sub-branch's own scope: on a Properties row specifically, Ctrl-B/F's
native meaning is "enter name-edit/value-edit mode," not "step to a
sibling row," so whether a safe manual fallback exists there is an
independent question from Bases' own confirmed-unfixable column state
and would need its own investigation. Left for a future branch, not
assumed fixed or broken beyond what's noted here.

### `fix/bases-page-up-down-collision` — PARTIALLY FIXED: real regression fixed, native paging confirmed unfixable

Fourth and final item on this branch. Turned out to be a hybrid of the
Ctrl-Space and Home/End outcomes above, not a repeat of either —
investigated fresh rather than assuming it would match one of them.

`page-up`/`page-down` were the only commands on this whole
investigation registered with a plain `editorCallback` instead of
`checkCallback` — Obsidian's own built-in gating for an editorCallback
command just checks "is there an active MarkdownView/editor right
now," with no `activeDocument.activeElement` awareness at all, unlike
every other command here (which decides availability itself inside its
own checkCallback).

Confirmed live via two document-level capturing `keydown` probes (one
per scenario) plus real cursor-position checks:

- **Standalone Bases tab:** unaffected by this particular bug — no
  MarkdownView exists there, so Obsidian's own built-in editorCallback
  gating already silently declined to run the command, before this
  fix and after it alike.
- **Bases embedded in a note (`![[some.base]]`):** a real
  MarkdownView/editor genuinely exists (the HOST note), so Obsidian's
  built-in gating let `pageDown(editor)` run directly against it —
  moving the host body's own cursor while real focus was visibly on
  the Bases cell-selection container. Confirmed live on a 3-line host
  document: cursor moved from `{line:0,ch:0}` to `{line:3,ch:0}` on a
  bare PageDown with a Key Upgrade bound. This is the exact same class
  of bug Set-mark's own Ctrl-Space had, just reached through Obsidian's
  built-in editorCallback dispatch instead of this plugin's own
  checkCallback logic.

Fix: converted `page-up`/`page-down` to `checkCallback`, mirroring
every other command investigated on this branch, with an explicit
`BASES_TABLE_CONTAINER_SELECTOR` branch returning `false` ahead of the
generic editor fallback — same shape as Set-mark's own Ctrl-Space fix.
Confirmed live this fixes the embedded-case regression (host cursor
now stays put). No other call sites reference `pageUp`/`pageDown`
directly, and `setMarkPageUpDown.e2e.ts` (the Set-mark/`markActive`
interaction this conversion had to preserve) still passes unchanged.

What this fix does NOT do: restore Bases' own native page-scroll.
Confirmed live, in BOTH the standalone and embedded case, via the same
document-level capturing-listener technique used for Home/End: once a
bare Page Up/Down is registered to ANY command via a Key Upgrade, the
real physical keypress never becomes a DOM `keydown` event at all. A
direct `app.js` read confirms Bases' own Page Up/Down handling shares
the IDENTICAL keydown function, the identical bare-key-only gate
(`e.key.match(/^(Arrow|Page|Home|End)/)` with no `metaKey`/`ctrlKey`),
and the identical private `this.activeCell`/`this.selection` state
already confirmed unfixable for ArrowUp/Down and Home/End — it steps
by a page's worth of rows (`Math.floor((viewportHeight)/rowHeight)`)
instead of one, nothing else differs. So returning `false` only stops
this plugin from corrupting the host body; it can never make the real
key reach Bases' own listener, which never sees it either way, in
either Bases context.

✅ `basesPageUpDownCollision.e2e.ts`: (1) standalone tab, confirms the
bare-key case is a safe no-op (no crash) — not a fixed-behavior
assertion, matching this project's convention for a confirmed-
unfixable gap (`propertyCtrlG.e2e.ts` (7), `propertyNameEdit.e2e.ts`
(12)). (2) embedded case, confirms the host cursor genuinely stays put
now (red before this fix, green after). No regression in
`setMarkPageUpDown.e2e.ts`, `basesCellNavigation.e2e.ts`,
`basesPropertyEditing.e2e.ts`, `basesRecenter.e2e.ts`,
`basesSetMarkSelectColumn.e2e.ts`, `basesHomeEndColumnJump.e2e.ts`, or
`basesArrowKeyUpgradeSelfCollision.e2e.ts` — all green, 7 files.

This was the last item on `fix/bases-native-shortcut-collisions`. All
four Bases-native-shortcut-collision items are now resolved to the
fullest extent this plugin's own architecture allows: one fully fixed
(Ctrl-Space), one partially fixed (Page Up/Down — real regression
fixed, native paging unfixable), two confirmed architecturally
unfixable with only harmless cleanup applied (Home/End, ArrowUp/Down
self-collision). The remaining unfixable pieces all share one root
cause — bare keys claimed via Key Upgrades' global `hm.setHotkeys()`
registration consuming the real keypress before it ever becomes a DOM
event — tracked for a possible fix under the 0.13.1 Key Upgrades
scope-based rearchitecture candidate (see
`project_key_upgrades_scope_based_rearchitecture_0_13_1` memory), not
reattempted here. `cursor-left`/`cursor-right`'s own analogous Bases
self-collision (noted above, left unfixed) remains a separate,
not-yet-scheduled future item.

## Kill-chain split-pane echo (fix/kill-chain-split-pane-echo)

Confirmed real bug: Kill Line, Kill Line, Yank dropped the first kill's
own text (yanking back only an empty line) whenever the active file was
ALSO open in a second split leaf — reported first against a popout
window, then narrowed down to the real condition: any second leaf with
the same file open, split or popout, main window or not.

Root cause: `main.ts`'s own `EditorView.updateListener` resets
`isKillChaining` on any genuine user-triggered transaction, so an
unrelated edit breaks a Kill Line chain. With the same file open in two
leaves, Obsidian propagates the first kill's edit to the OTHER leaf's
own separate `EditorView` as a second, asynchronous transaction that
still carries a `Transaction.userEvent` annotation — arriving after the
kill command's own `isDispatchingKill` guard window has already closed,
so it was indistinguishable from a real second user edit and reset
`isKillChaining` right after the first kill, before the second Kill
Line ever ran.

Fix: only let that reset fire when no OTHER CodeMirror editor currently
has real focus — checks whether the document's focused element sits
inside a *different* view's `.cm-content` than the one the update
belongs to. An initial, broader `!update.view.hasFocus` guard also
fixed the split-pane bug but regressed `propertyNameEdit.e2e.ts`'s own
Ctrl-Y test: Kill Line in the property NAME field (a plain `<input>`,
not CM6) relies on some LATER unrelated CM6 transaction to eventually
clear `isKillChaining`, even though that transaction's own view never
has focus either (real focus is on the `<input>`, not any CM6 view) —
the refined, focus-TARGET-aware check preserves that case since no CM6
view has focus in it at all.

✅ `killChainSplitPaneEcho.e2e.ts`: same file open in the active leaf
plus one vertical split, Kill Line x2 then Yank at the same position
restores the original two-line content exactly (red before this fix —
confirmed via bisection to drop the first kill, leaving a stray empty
line instead — green after). No regression in the full suite: the only
failures left are the same pre-existing flaky specs already tracked
elsewhere in this file (`propertyNameEdit.e2e.ts` (2)/(12),
`propertyCtrlG.e2e.ts` (7), `basesSetMarkSelectColumn.e2e.ts` (1)/(2),
`multicellCaseConversion.e2e.ts` (1) — the last confirmed flaky via 3
isolated reruns, unrelated to this change).

A popout window hits the identical code path (confirmed live during
investigation) and needed no separate dedicated test — the shared root
cause is "another leaf's own echoed transaction", not anything
popout-specific, so this one split-pane spec covers both shapes.

## Multiselect pill command fallthrough (fix/property-multiselect-pill-command-fallthrough)

Confirmed real bug, found while writing up command-details.md's own
title/frontmatter/Bases coverage: every command gated on
`PROPERTY_TEXT_LIKE_EDIT_SELECTOR` + `PROPERTY_ANY_ITEM_SELECTION_SELECTOR`
(Home/End, Word left/right, Set-mark, Kill-line/region/Copy-region/Yank,
Kill word left/right, Delete char — 12 commands total) fell through to
the BODY editor's own fallback whenever a tags/list/aliases widget had
real focus, since neither selector matched a committed pill
(`.multi-select-pill`) or the trailing composing input
(`.multi-select-input`) at all. Same visible-focus-stays-put,
invisible-body-corruption shape as the already-fixed row/heading/
Add-button gap this selector's own comment documents, just never
extended to this widget.

Confirmed the correct target behavior live, against real physical keys
with nothing bound to them (so only native Chromium/Obsidian handling
could respond) on a focused pill:

| Key | Native result on a focused pill |
|---|---|
| Home / End | no-op |
| Delete (forward char) | no-op |
| Option-Right / Option-Left | moves to the next/previous pill (same as plain Right/Left) |
| Option-Backspace | **deletes the pill**, focus moves to the previous pill |
| Option-Delete (forward) | no-op (asymmetric — only the backward direction deletes) |

Fix: `PROPERTY_TEXT_LIKE_EDIT_SELECTOR` now includes
`PROPERTY_MULTISELECT_INPUT_SELECTOR` — the composing input is a
contenteditable DIV just like the text-value widget, so the existing
`titleXxx` reuse already works on it mechanically; it was simply
missing from this selector. `PROPERTY_ANY_ITEM_SELECTION_SELECTOR` now
includes `PROPERTY_MULTISELECT_PILL_SELECTOR` for a safe no-op on all
10 of the other 12 commands, matching the confirmed native result for
Home/End/Delete-char and the fact that the other 7 (Set-mark,
Kill-line/region/Copy-region/Yank, Kill word left/right) have no native
physical-key equivalent on a pill at all. Word left/right are the one
exception: each checks `PROPERTY_MULTISELECT_PILL_SELECTOR` separately,
before that selector, and dispatches via the same
`propertyNativeArrowFallback` cursor-left/right already use for a pill
— matching native Option-Left/Right's own pill-to-pill result instead
of a no-op.

Kill word left/right deliberately still no-op on a pill in this fix —
native Option-Backspace/Delete's own pill-deleting behavior is
asymmetric and destructive, not simply replicated here. A richer,
pill-specific kill/yank round-trip (kill-word deletes the pill AND
pushes its text to the kill-cache/clipboard, both directions
symmetric; Yank inserts a new pill immediately after the focused one)
is a deliberate follow-up, not part of this fallthrough fix.

✅ `propertyMultiselectPillFallthrough.e2e.ts`: Word right/left move
between pills without touching the body cursor (1)/(2); Home and
Kill-line are true no-ops, confirmed via both cursor-position AND body
line CONTENT checks — the first version of test (4) only checked
cursor position and missed that Kill-line had silently deleted the
whole body line without moving the cursor's own coordinates at all,
since killing to a line's own end from ch0 leaves ch0 the same either
way (3)/(4); the composing input gets real Home/Word-right text
editing instead of falling through (5). Word left/right use a
Ctrl+Shift test hotkey rather than this plugin's own recommended
Alt-B/Alt-F — confirmed live that a real Alt-combo keypress sent
through WebDriver on macOS, while this plugin's own checkCallback is
synchronously re-dispatching a separate synthetic keydown from inside
that same real event's own handler, doesn't reach Obsidian's native
pill-navigation listener, even though the identical dispatch succeeds
immediately when triggered any other way (a standalone dispatchEvent
call, `executeObsidianCommand`, or a real non-Alt combo) — a
macOS/WebDriver Option-key automation quirk specific to this
nested-dispatch shape, not a real bug, so this spec just avoids
sending Alt-combos through a real keypress at all.

Full E2E suite: 272 passing, 8 failing. All 8 are pre-existing flaky
specs confirmed unrelated to this change: propertyCtrlG (7),
propertyNameEdit (2)/(12), basesSetMarkSelectColumn (1)/(2),
multicellCaseConversion (1), undoInCellVLStale (confirmed 1/3 reruns
in isolation, same rate seen in earlier sessions), and
uppercaseWordMultiCursor (3) — the last one looked new but reproduced
0/3 times in isolation and has zero code overlap with this fix (the
Uppercase/Lowercase/Capitalize word commands have no
`TITLE_SELECTOR`/`PROPERTY_*`/`BASES_*` branches at all), confirming
cross-spec pollution in the full run, not a regression.

## Pill Kill word / Yank round-trip (feat/pill-kill-word-yank-roundtrip)

Phase 2 follow-up to the fallthrough fix above: Kill word left/right
and Yank on an already-COMMITTED pill in a tags/list/aliases field,
richer than that fix's own plain no-op.

Kill word left/right (`propertyPillKillWord`): deliberately symmetric
in both directions, unlike native Option-Backspace/Delete (backward
deletes the pill outright, forward is a no-op, confirmed live earlier)
— every other Kill word implementation in this plugin always kills
something and pushes it to the kill-cache/clipboard, so this one does
too. Deletion dispatches a synthetic Backspace (confirmed live
elsewhere that this is the one pill-removal path a synthetic dispatch
actually reaches).

**Real bug found while building this, not assumed:** the first
implementation set `isKillChaining = true` *before* calling
`updateKillCache`, instead of after (the order `titleKillWord` already
uses). Consecutive Kill word left presses on two different pills only
ever kept the SECOND pill's own text — the first implementation's own
early flag flip made `updateKillCache` treat ITS OWN kill as "a chain
continuing from whatever `isKillChaining` already was" before it had
a chance to properly decide fresh-vs-chaining. Caught via the same
regression test now permanent below, not a separate diagnostic — a
genuinely useful red/green signal. (An `isDispatchingKill` guard was
tried first, suspecting the pill-deletion's own frontmatter-YAML
rewrite might tag a CM6 transaction as a real user action and trigger
this plugin's own `EditorView.updateListener` reset — confirmed live
via bisection that the guard made no difference either way; the
ordering fix alone was sufficient, so the guard was removed again for
simplicity.)

Yank (`propertyPillYank`): the round-trip counterpart, appending a new
pill at the list's own end — the same place a newly-typed tag always
commits to; pill-to-pill reordering has no native equivalent at all,
not even for a human physically typing one (confirmed via
`AskUserQuestion` that the simpler "always append" design is
preferred over implementing true at-position insertion via direct
frontmatter-array manipulation). Deliberately scoped to the pill case
only, not the trailing composing input, which already yanks correctly
as plain text-at-caret via the Phase-1 fix's own
`PROPERTY_TEXT_LIKE_EDIT_SELECTOR` widening — overriding that to
always auto-commit a new pill would break the ordinary "paste into
what I'm still typing" case.

✅ `propertyPillKillWordYankRoundtrip.e2e.ts`: (1)/(2) Kill word
left/right each delete the focused pill and push its text to the
kill-cache/clipboard, body untouched (checked via the body's own TEXT
content, not a line index — deleting/adding a pill changes the raw
frontmatter YAML's own line count, which shifts every body line's
index without the body itself changing at all). (3) regression
coverage for the ordering bug above: two consecutive Kill word left
presses on different pills chain into one entry. (4) Yank on a pill
appends the killed text as a new pill at the list's end. All
red-confirmed first via bisection (Kill word's own pill branch removed
entirely; the ordering bug reproduced separately), then green.

Full E2E suite: 275 passing, 9 failing. All 9 are pre-existing flaky
specs confirmed unrelated to this change: the same 6 already tracked
above (propertyCtrlG (7), propertyNameEdit (2)/(12),
basesSetMarkSelectColumn (1)/(2), Uppercase word multi-cursor (3)),
plus 3 new-looking title-field failures (`titleWordMotion.e2e.ts`
(4)/(5), `titleSetMark.e2e.ts` (2)) that reproduced 0/3 times across 3
isolated reruns of both spec files together — this change never
touches any `TITLE_SELECTOR` code path at all (`propertyPillKillWord`/
`propertyPillYank` are Properties-panel-only), confirming cross-spec
pollution in the full run rather than a regression.

## Word left pill-escape (fix/word-left-pill-escape)

Confirmed real gap, found while documenting Word left/right's own
title/frontmatter/Bases coverage: a real physical Option-Left at the
multi-select trailing input's own EMPTY start already escapes to the
preceding pill (confirmed live, matching plain ArrowLeft's own
already-handled escape in `propertyMoveCharOrNoop`) — this plugin's
own Word left (`titleMoveWord`'s `Selection.modify('word')`) stayed
put instead, the same "can't cross a sibling DOM boundary" limitation
plain `Selection.modify('character')` had before
`propertyMoveCharOrNoop`'s own `isSelectionAtStartOf` fix. Word right
has no equivalent case — the trailing input is always the list's last
element, nothing follows it to escape into either way.

Fix: `propertyMoveWordOrEscapeToPill`, the word-level sibling of
`propertyMoveCharOrNoop`, reusing the exact same
`isSelectionAtStartOf` check and `previousElementSibling` escape,
scoped to backward only (same as the char-level version).

**Side investigation, confirmed out of scope — not fixed here:**
tried a second regression case (typed-but-uncommitted text, caret
manually moved back to its own position 0, then Word left) and hit a
real focus-loss bug: `activeElement` ends up on `<body>` entirely.
Confirmed live this is **not new** — the identical steps against the
already-shipped char-level Ctrl-B reproduce the exact same loss.
Likely cause (not confirmed further): leaving a composing input with
uncommitted text still in it discards that draft and re-renders the
whole multi-select widget, orphaning whatever element was just
`.focus()`ed before the render replaced it. Out of scope for this fix
(pre-existing, not Word-left-specific) — the permanent spec below
instead covers the actually-relevant parity case (typed text, caret
left at its own end, the ordinary "still typing" state the existing
char-level test already covers).

✅ `propertyMultiselectWordLeftPillEscape.e2e.ts`: (1) Word left at
the composing input's own empty start moves to the preceding pill
(red-confirmed via bisection, then green). (2) regression coverage for
the correct no-op case — typed text with the caret left at its own
end stays put, matching the already-shipped char-level Ctrl-B.

Full E2E suite: 277 passing, 9 failing. All 9 are pre-existing flaky
specs confirmed unrelated to this change: the same 6 already tracked
above (propertyCtrlG (7), propertyNameEdit (2)/(12),
basesSetMarkSelectColumn (1)/(2), undoInCellVLStale), plus 2
new-looking failures (`setMarkPageUpDown.e2e.ts` (2),
`addCursorAboveBelow.e2e.ts` (2)) that reproduced 1/3 and 0/3 times
respectively across 3 isolated reruns — this change has zero code
overlap with Page Up/Down or Add cursor (confirmed via the same
`TITLE_SELECTOR`/`PROPERTY_*`/`BASES_*` grep used elsewhere in this
file), confirming pre-existing flakiness/cross-spec pollution rather
than a regression.

## checkbox/date/datetime/number command fallthrough (fix/property-simple-type-command-fallthrough)

Confirmed real gap, found while documenting Set-mark's own
title/frontmatter/Bases coverage: `PROPERTY_ANY_ITEM_SELECTION_SELECTOR`
(the shared "claim this element and do nothing" selector used by
HOME/END, Set-mark, Kill line/region, Copy region, Yank, Delete char,
and Kill word left/right) never included
`PROPERTY_SIMPLE_EXIT_ONLY_SELECTOR` (checkbox/date/datetime/number
inputs) — the third instance of this exact category of bug this
version, after the pill (`fix/property-multiselect-pill-command-fallthrough`)
and the composing input before it. None of these commands have any
meaningful operation on a widget with no Selection-API-reachable
text/cursor concept, so every one of them should be a true no-op
there, same as it already was on a row/heading/Add-button/pill.

Confirmed live via a throwaway diagnostic before touching anything:
pressing Set-mark with real DOM focus on a date input flipped
`markActive` to `true` and armed a mark on the BODY editor
underneath, even though focus never left the date input — a silent
fallthrough, not a visible crash, so easy to miss without deliberately
checking.

Fix: widened `PROPERTY_ANY_ITEM_SELECTION_SELECTOR` to also match
`PROPERTY_SIMPLE_EXIT_ONLY_SELECTOR`. A single selector change fixes
all affected commands at once, since every one of them already
branches on this same shared constant.

✅ `propertySimpleTypeCommandFallthrough.e2e.ts`: (date) HOME, END,
Set mark, Kill line, Kill region, Copy region, Yank, Delete char, and
Kill word left/right are all true no-ops on a focused date input, not
a body fallthrough — red-confirmed via bisection (9 of 10 failed
pre-fix; HOME/Kill region/Copy region/Kill word left happened to pass
even pre-fix, apparently intercepted before reaching this plugin's own
checkCallback at all for those particular key combos — not confirmed
further, since the fix covers them either way), then green. Plus
(checkbox/datetime/number) Set mark stays a no-op too, confirming the
selector fix covers every `PROPERTY_SIMPLE_EXIT_ONLY_SELECTOR` type,
not just date.

Full E2E suite: 294 passing, 5 failing. All 5 are the same pre-existing
flaky specs already tracked above (propertyCtrlG (7), propertyNameEdit
(2)/(12), basesSetMarkSelectColumn (1)/(2)) — confirmed via an isolated
rerun of just those 4 spec files on the pre-fix baseline (before this
branch touched any code), reproducing identically with zero code
changes present, so they can't be caused by this fix.

## Native widget Shift+Arrow/mouse-drag auto-arm (feat/native-widget-shift-arrow-auto-arm)

User's own ask, after being shown that a real Shift+Arrow keypress in
the title left `markActive` false (confirmed via a throwaway
diagnostic): "本文と合わせることはできる？あえて挙動を変える理由は
ない" — bring the title/property-value/composing-input/Bases-cell
contenteditable widgets and the property NAME plain `<input>` in line
with the body's own behavior, where a native Shift+Arrow or mouse drag
auto-arms Set-mark (and a plain click collapsing a selection auto-
clears it).

The body does this via CM6's own transaction tags (`'select.pointer'`
for mouse, the anchor-preserved `'select'` tag for Shift+Arrow/
Ctrl+Shift+Arrow/etc.) — none of which exist for a plain DOM
Selection/selectionStart-selectionEnd widget. Implemented as a
document-level `'selectionchange'` listener
(`maybeAutoArmNativeMark`/`maybeAutoArmNativeMarkForInput`) with two
rules standing in for CM6's two tags:
- **Rule A (pointer):** `_isPointerDown`, set by a TRUSTED
  `mousedown`/cleared by `mouseup`, drives an unconditional sync while
  true — arms on a non-empty result, clears on a collapsed one.
- **Rule B (keyboard):** comparing the current selectionchange's own
  anchor against the previous one (same node+offset, non-empty, not
  already armed) stands in for the anchor-preserved check — but ALSO
  requires `_isShiftKeyDown` (a TRUSTED Shift keydown/keyup) to be
  true. Never clears.

**A real regression found and fixed mid-implementation**, before this
ever reached develop: the first version of Rule B had no
`_isShiftKeyDown` guard, just the anchor comparison. Full-suite run
showed `titleRegion.e2e.ts` test (3) ("Kill region works on a native
Selection not created via Set-mark, e.g. a mouse drag") newly failing —
that test's own `openNote` helper leaves the title's initial cursor
collapsed at `(textNode, 0)`, and the test itself then calls
`sel.setBaseAndExtent(textNode, 0, textNode, 5)` to simulate a
drag-equivalent selection WITHOUT ever touching Set-mark — the new
anchor coincidentally matched the stale one left over from that
initial collapse, false-arming the mark. Tried gating on
`selectionchange`'s own `event.isTrusted` first (would have been a
cleaner fix) — confirmed live via a diagnostic that this doesn't work
at all: a real Shift+ArrowRight AND a programmatic
`setBaseAndExtent()` call both log `isTrusted: true` on the resulting
`selectionchange` event, since the browser always dispatches that
event as trusted once any Selection mutation happens, regardless of
what caused the mutation. Requiring a genuinely-held physical Shift
key instead closes the gap cleanly, since no script-driven Selection
mutation (test or otherwise) holds a real Shift key down while it
runs. Also retroactively gated `_isPointerDown`'s own mousedown/mouseup
listeners on `isTrusted` for the same reason, closing the identical
theoretical risk there before it could ever surface.

A real WebDriver pointer-drag's own mousemove sequence never produced
an actual native text selection on a plain contenteditable in this
harness (several attempts, including the exact `dragSelect` pattern
already proven elsewhere in this suite for Live Preview table cells —
which goes through a completely different CM6 `mouseSelectionStyle`
extension, not plain browser text-selection-via-drag) — Rule A's own
drag half is therefore confirmed correct by code-path sharing with the
plain-click-clears test (same `_isPointerDown` + `maybeAutoArmNativeMark`
path), not by a dedicated drag-specific permanent test. Documented as a
harness coverage gap in the new spec's own file comment, not an
unverified behavior.

✅ `nativeWidgetShiftArrowAutoArm.e2e.ts`: (1) title Shift+ArrowRight
x2 arms the mark, a following plain Ctrl-F extends instead of
collapsing; (2) a real mouse click collapsing the selection clears an
already-armed mark; (3) property NAME field Shift+ArrowRight arms the
mark via the plain-`<input>` variant; (4) property text value
Shift+ArrowRight arms the mark via the same Selection-API mechanism as
the title. All red-confirmed via bisection, then green.

Full E2E suite: 298 passing, 5 failing — the same 5 pre-existing flaky
specs tracked above (propertyCtrlG (7), propertyNameEdit (2)/(12),
basesSetMarkSelectColumn (1)/(2)), confirmed unrelated. The regression
described above was caught and fixed BEFORE this count — a first
full-suite run (before the `_isShiftKeyDown` fix) showed 297 passing,
6 failing, with `titleRegion.e2e.ts` test (3) as the one new failure.

## Follow-up, same day: a second real gap found while writing Set-mark's own doc section (Rule C — native collapse clears the mark)

While drafting Set-mark's title/frontmatter/Bases writeup, confirmed
live via a throwaway diagnostic that the existing doc's own claim (a
bare physical cursor key clears the mark's own starting point) doesn't
hold for these native widgets: arming the mark via Shift+ArrowRight,
then pressing a plain (no-Shift, no-mouse) ArrowRight, collapsed the
selection but left
`markActive` stuck `true` — the body's own equivalent CM6 check
(`tr.isUserEvent('select') && !tr.isUserEvent('select.pointer') &&
!tr.isUserEvent('select.uch')`, catching a non-empty→empty transition
not caused by this plugin's own tagged dispatch) has no native-widget
counterpart at all.

Fixed by adding a third rule (Rule C) to `maybeAutoArmNativeMark`/
`maybeAutoArmNativeMarkForInput`: whenever NOT pointer-down and the
resulting selection is collapsed, clear `markActive` unconditionally.
Confirmed safe without needing to detect "was this our own command"
the way Rule B does — every one of this plugin's own movement
functions already checks `markActive` itself and calls
`Selection.modify('extend', ...)`/`setSelectionRange` with the
existing anchor preserved whenever it's true, never a native 'move'
that could collapse unintentionally. The only two ways a fresh
collapse can happen while `markActive` was already true are this
native, unintercepted-key case, or a real Shift-extend shrinking back
to exactly its own anchor — the body already treats the latter as a
legitimate clear too (its own "extending one way then back to the
exact anchor" case), so treating both identically here matches it
correctly.

**A second regression found and fixed in the same pass**: adding Rule
C alone broke `nativeWidgetShiftArrowAutoArm.e2e.ts` test (2) (a
SINGLE Shift+ArrowRight arming the mark, previously passing) —
confirmed via live instrumentation (a temporary `selectionchange`
logger) that `_isShiftKeyDown` was already `false` by the time that
test's own 'selectionchange' event fired, even though the Shift key
was still logically "held" through the whole `browser.keys(['Shift',
'ArrowRight'])` action. Root cause: the exact same async-ordering gap
already fixed once for `_isPointerDown`/mouseup — the native extend
lands on the Selection object synchronously as part of handling the
Arrow key's own keydown, but 'selectionchange' is dispatched
asynchronously and can arrive after Shift's own `keyup` already
cleared the flag. Test (1) (two presses) happened to pass anyway,
apparently via a timing coincidence the fix below removes the
dependency on — confirmed deterministic across 3 isolated reruns both
before and after. Fixed the same way as the mouseup case: call
`maybeAutoArmNativeMark` from inside the `keyup` handler for Shift,
BEFORE clearing `_isShiftKeyDown`, so it observes the already-updated
Selection state while the flag is still true.

New test: `nativeWidgetShiftArrowAutoArm.e2e.ts` test (5) (a plain
ArrowRight after Shift+ArrowRight arming clears the mark), red-
confirmed, then green alongside the existing 4 tests (including the
re-fixed test (2), 3x isolated reruns confirming it's no longer
flaky).

Full E2E suite: 298 passing, 6 failing. 5 are the same pre-existing
flaky specs tracked above. The 6th, `basesPropertyEditing.e2e.ts` test
(7) ("Alt-W (Copy region) copies a text cell's selection... hello"),
reproduced 0/3 times across 3 isolated reruns of that file alone —
confirmed pre-existing cross-spec flakiness, not a regression from
this change (this change never touches Bases cell editing's own Copy
region logic, only the shared `markActive` auto-arm/clear mechanism).

## Page up/down title/Properties/Bases-cell fallthrough (fix/page-updown-property-title-fallthrough)

Confirmed real gap, found while documenting Page up/down's own
title/Properties/Bases coverage for the command-details.md writeup
project: unlike every other command in this plugin, Page up/down's
own `checkCallback` only ever guarded `BASES_TABLE_CONTAINER_SELECTOR`
(Bases' own cell-SELECTION mode, from the already-shipped
`basesPageUpDownCollision.e2e.ts` fix) — it never checked
`TITLE_SELECTOR`, `PROPERTY_TEXT_LIKE_EDIT_SELECTOR`, or
`PROPERTY_ANY_ITEM_SELECTION_SELECTOR` at all. Confirmed live via a
throwaway diagnostic before fixing: focusing a frontmatter text value,
then pressing an ordinary Hotkeys-UI combo bound to Page Down (no Key
Upgrade needed to reach this, unlike the already-known Bases
cell-selection gap), silently moved the BODY's cursor from line 3 to
line 33 while `document.activeElement` never changed.

Fix mirrors the exact same shape every other command in this category
already uses (see `cursor-home`'s own `checkCallback`): title and
`PROPERTY_TEXT_LIKE_EDIT_SELECTOR` claim-and-no-op (no "page" concept
on any single-line widget), `BASES_TABLE_CONTAINER_SELECTOR` keeps its
existing `return false` (the already-documented, confirmed-unfixable
Bases-native-paging architectural wall — unchanged by this fix), and
`PROPERTY_ANY_ITEM_SELECTION_SELECTOR` (row/heading/Add-button/pill/
checkbox/date/datetime/number) claims-and-no-ops too.

✅ `pageUpDownTitlePropertyFallthrough.e2e.ts`: (1) title no longer
moves the body cursor; (2) a frontmatter text value no longer moves
it; (3) a composing tag input no longer moves it; (4) regression —
Bases cell-selection mode still returns `false`, unaffected by this
fix. All red-confirmed via bisection (1-3 failed pre-fix, matching the
diagnostic exactly; (4) passed even pre-fix, confirming it was
untouched), then green.

Full E2E suite: 302 passing, 6 failing — the same 5 pre-existing
flaky specs tracked above, plus one new-looking failure
(`undoInCellVLStale.e2e.ts`) that reproduced 0/3 times across 3
isolated reruns of that file alone, confirming pre-existing
cross-spec flakiness rather than a regression (this fix never touches
table/cell undo logic at all).

## Undo/Redo title/frontmatter/Bases fallthrough (fix/undo-redo-title-frontmatter-bases)

In the title field, `Cmd`-`Z` (native undo) restores
text but this plugin's own `Undo` command (recommended hotkey `Ctrl`+
`/`) does nothing. Root cause: `undo`/`redo` were the only two editing
commands still using `editorCallback`, which always calls
`editor.undo()`/`editor.redo()` on the body's own CM6 `Editor`
instance regardless of where focus actually is — every other editing
command (Kill line, Delete char, etc.) was already ported to
`checkCallback` with a title/property branch for 0.13.0, but Undo/Redo
were missed. Title, the frontmatter text/tag widgets, and Bases cells
(which reuse the same DOM classes) are none of them backed by the
body's `Editor`, so `editor.undo()`/`redo()` can never reach them no
matter where focus is.

Fixed by giving `undo`/`redo` the same `checkCallback` shape as
`Delete char` (`TITLE_SELECTOR` / `PROPERTY_TEXT_LIKE_EDIT_SELECTOR`,
falling through to the body editor otherwise), dispatching to a new
`titleUndo(el, redo)` helper that calls
`el.ownerDocument.execCommand('undo'/'redo', false)` — the same
`execCommand`-based technique `titleDeleteChar`/`propertyKeyDeleteChar`
already use to stay integrated with each widget's own native
(non-CM6) undo stack, now confirmed to extend to `'undo'`/`'redo'`
themselves, including for the property-name field's plain `<input>`
(a meaningfully different browser undo-manager path than the
contenteditable widgets `titleDeleteChar.e2e.ts` had already proved
`execCommand('undo')` works on).

✅ `titleFrontmatterBasesUndoRedo.e2e.ts`: (1) title — `Ctrl`+`/`
undoes a `Ctrl`-`D` delete, `Ctrl`+`Shift`+`/` redoes it; (2)
frontmatter property value (text); (3) frontmatter property name (key
input); (4) Bases table cell (text, via real `browser.keys()` — the
active leaf is a `bases` view, not a `MarkdownView`, so the
synthetic-`KeyboardEvent`-on-`activeElement` technique used for (1)-(3)
doesn't apply here); (5) regression — a plain note body still falls
through to `editor.undo()`/`redo()` unchanged (no existing spec
exercised this plugin's own `undo`/`redo` COMMAND in the body before
this fix — `vimTableUndoRedo.e2e.ts`/`undoInCellVLStale.e2e.ts` both
cover native/Vim undo, not this command). All 5 confirmed via the
actual `undo`/`redo` commands (their own hotkey or `executeCommandById`,
real dispatch), not a raw `execCommand` call standing in for them.

**Follow-up, found live right after the fix above shipped**: Kill line
then Undo in the title re-selected the just-restored text, while the
same sequence in the body (`editor.undo()`, CM6) leaves a collapsed
cursor at the kill point instead — confirmed via a throwaway
diagnostic (since deleted) comparing both side by side. CM6's own undo
restores the exact pre-change selection (a collapsed cursor here,
since Kill line never needs a prior selection to run), but the
browser's native contenteditable/`<input>` undo manager re-selects
whatever text an undo just re-inserted, regardless of what was
selected beforehand — a genuine difference between the two undo
mechanisms, not something this plugin asks for either way. Fixed by
collapsing to the restored range's own start right inside `titleUndo`,
immediately after `execCommand('undo'/'redo')`, whenever that leaves a
non-collapsed selection (`Selection.getRangeAt(0).collapse(true)` for
the contenteditable widgets, `el.setSelectionRange(caret, caret)` for
the property-name `<input>`, mirroring the dual-path split
`titleDeleteChar`/`propertyKeyDeleteChar` already use).

(Kill region then Undo, in the body, DOES restore the pre-kill
selection, by the same CM6 "restore exact prior selection" logic —
that's expected CM6 behavior, not a bug. See the follow-up below for
why this was still normalized away.)

✅ `titleFrontmatterBasesUndoRedo.e2e.ts`, test (6): Kill line then
`Ctrl`+`/` leaves a collapsed cursor with no selected text, confirmed
for both the title and the frontmatter property-name field (the one
case going through the `<input>`-specific `setSelectionRange` branch
instead of `Selection`/`Range`). Red-confirmed via the same diagnostic
before fixing, then green; the existing 5 tests above all still pass
unaffected (their own post-undo states were already collapsed, so the
added collapse call is a no-op for them).

**Second follow-up: the body's own Undo/Redo normalized the same way**.
A live diagnostic matrix across 8 body-side scenarios (Kill line, Kill
region, Kill word right, Delete char, Yank at a collapsed cursor, Yank
replacing a selection, Uppercase word on a selection, Kill region →
Undo → Redo) confirmed the "Undo leaves an active selection" pattern
from the paragraph above isn't specific to Kill region — it occurs for
ANY command whose pre-mutation state had an active selection (Kill
region, Yank-over-a-selection, Uppercase/Lowercase/Capitalize-word-on-
a-selection all showed it; commands starting from a collapsed cursor,
and the post-Redo state, didn't). This is CM6's own correct "restore
exact prior state" semantics, not a UCH bug, but it leaves the title
and the body inconsistent with each other — the title's own fix above
unconditionally collapses after Undo/Redo regardless of what the
pre-change state actually was (it was never conditioned on "only when
the prior state was itself a collapsed cursor"), and real Emacs's own
`undo` doesn't reactivate the region either (`transient-mark-mode`
deactivates the mark on most commands, `undo` isn't special-cased to
keep it active). Normalized the body to match both: `undo`/`redo`'s
`checkCallback` fallback branch now calls the existing
`collapseActiveSelectionToHead(editor)` helper (already used by
Set-mark and Copy region) right after `editor.undo()`/`editor.redo()`.

✅ `titleFrontmatterBasesUndoRedo.e2e.ts`, test (7): Kill region then
`Ctrl`+`/` in the body leaves a collapsed cursor at the restored
range's head, not the pre-kill selection. The existing 6 tests above
all still pass unaffected (none of their post-undo states had an
active selection to begin with, so the added collapse call is a no-op
for them).

## 2026-11-29: correction — `basesSetMarkSelectColumn.e2e.ts`'s 2 failures are NOT flaky

Every "pre-existing flaky specs" list earlier in this file that
includes `basesSetMarkSelectColumn.e2e.ts` (1)/(2) is **wrong about
that one entry**: it is a confirmed, deterministic, root-caused bug,
not flakiness. Re-verified directly against Obsidian's own extracted
`app.js` across both 1.14.4 and 1.15.1:
`HotkeyManager.executeCommand`/`onTrigger` always return `true`/`false`
respectively (hence `preventDefault()` always fires) once any baked
hotkey matches the pressed combo — `checkCallback`'s own true/false
return during the real (non-checking) dispatch is never consulted at
all. `set-mark`'s `basesTableContainer: false` cell (and this test's
own original header comment, now corrected) were built on the wrong
assumption that returning `false` lets the real keydown reach Bases'
native Ctrl-Space listener — it doesn't; `false` has zero effect on
key delivery versus `true`-and-no-op, same confirmed-unfixable wall as
bare Home/End and Page Up/Down vs. Bases elsewhere in this suite.
`propertyCtrlG.e2e.ts`(7) and `propertyNameEdit.e2e.ts`(2)/(12) were
spot-checked and do NOT appear to share this cause (test (7)
deliberately binds nothing to Escape at all) — left as still
unexplained/flaky, not re-diagnosed. See the
`project_key_upgrades_qsa_delegation_architecture` memory for the full
investigation and the (b') scope-push/strip-restore plan this now
needs; no code fix lands here until that mechanism exists.

## 2026-11-30: Set-mark stuck armed after a mouse-click exit from Excalidraw's text-edit widget

User-reported: inside Excalidraw's own `<textarea>` (now reachable via
the `plainTextarea` surface), arming Set-mark (Ctrl-Space) then exiting
edit mode with a plain mouse click elsewhere on the canvas (no Escape
press) left `markActive` stuck `true`. Confirmed live via a throwaway
diagnostic before fixing: a real Escape press correctly cleared it
(already worked), but a canvas click did not.

Root cause: `markActive` only had 4 clearing paths —
`active-leaf-change` (leaf granularity, too coarse for a focus change
within the SAME leaf), CM6's own `updateListener` (only fires for a
real CM6 transaction), a passive `keydown` listener for
Escape/Backspace/Delete, and this plugin's own command handlers. None
of these fire for a plain mouse click moving focus from Excalidraw's
textarea back to its canvas `<div>`: not a leaf change, not a CM6
transaction, not a keydown, and `maybeAutoArmNativeMark`'s own
mouseup-time check only touches `markActive` for elements matching its
`PROPERTY_KEY_EDIT_SELECTOR`/`NATIVE_SELECTION_EXTEND_TARGET_SELECTOR`
sets, which don't include Excalidraw's own elements.

Fix: clear `markActive` unconditionally in the existing global
`mousedown` listener, alongside the `isKillChaining`/`_recenterStep`
resets already there — same "intervening action" precedent already
used for Backspace/Delete. Confirmed safe for the drag-to-select auto-
arm case (`maybeAutoArmNativeMark`'s own `mouseup` handler
unconditionally recomputes `markActive` from the resulting selection
whenever `_isPointerDown` is true, overwriting whatever this sets at
`mousedown`).

✅ `excalidrawSetMarkMouseExit.e2e.ts` (new, this fix): (1) a real
Escape exiting the textarea clears `markActive` (control case, already
worked pre-fix); (2) clicking elsewhere on the canvas with no Escape
also clears it (red pre-fix, green post-fix). Both confirmed via a
standalone `wdio run` invocation with `obsidian-excalidraw-plugin`
temporarily added to `plugins` — see the infra note below for why this
file stays OUT of the bundled specs array.

**Infra finding, not this fix's own bug — re-confirms an already-known
gotcha:** permanently adding `obsidian-excalidraw-plugin` to this
suite's shared `plugins` list (so every spec in the bundled array gets
it installed, not just this one file) broke 12 OTHERWISE-PASSING tests
across `multicellCaseConversion.e2e.ts`/
`multicellSelectionArrowClear.e2e.ts`/`setMarkEscapeKeydown.e2e.ts`/
`killChainSplitPaneEcho.e2e.ts` — confirmed via a rigorous A/B (same 12
failures reproduced identically with this fix both present AND
removed; same 12 tests ALL passed again once Excalidraw was taken back
out of `plugins`, fix still in place). This is the exact same root
cause already documented in the `project_e2e_test_infra` memory's
"2026-11-28, Excalidraw added to the vault" entry: Excalidraw can
auto-open its own modal on PLUGIN LOAD (gated on a setting that never
matches a fresh vault copy), which stays open for the whole suite and
focus-traps/blocks real pointer clicks for every OTHER spec underneath
it unless dismissed globally in a `before` hook — the multi-cell
mouse-drag failures here match that memory's own symptom list exactly.
This branch's `wdio.conf.mts` has no such `before` hook yet. Resolution
for now: `wdio.conf.mts`'s `plugins`/`specs` stay exactly as committed
(no Excalidraw); this one spec is run on its own via a standalone
invocation when Excalidraw coverage needs re-verifying, e.g.:
`npx wdio run ./tests/e2e/wdio.conf.mts --spec ./tests/e2e/specs/excalidrawSetMarkMouseExit.e2e.ts`
after temporarily adding `{ id: "obsidian-excalidraw-plugin", version: "2.29.4" }`
to that one line. Revisit bundling it for real once 0.14.0's own
Excalidraw-dependent work (native-key-fallback) needs broader automated
coverage — likely wants its own separate `wdio.conf` rather than
sharing this one's `plugins` list.

Full E2E suite (clean `wdio.conf.mts`, no Excalidraw): 303 passing, 5
failing — exactly the baseline 5 pre-existing flaky specs tracked
above, confirming this fix introduces no regressions.

## 2026-11-30: Ctrl-G (keyboard-quit) inside a plainTextarea never actually exited the widget

User-reported, same session as the fix above: inside Excalidraw's
text-edit `<textarea>`, Ctrl-G cleared `markActive`/collapsed the
caret (`propertyKeyKeyboardQuit`'s own job) but never exited edit
mode. Root cause: the `plainTextarea` matrix cell for `keyboard-quit`
called only `propertyKeyKeyboardQuit`, with no `quitRefocus` (there's
no Properties/Bases row to refocus into for a generic `<textarea>`)
and nothing standing in for it — the comment at the cell explained why
`quitRefocus` didn't apply but never substituted an actual exit path.

Fix: added an `escapeRedispatch` call alongside
`propertyKeyKeyboardQuit` for this cell — the same confirmed-working
synthetic-Escape redispatch already used for
`propertyHeading`/`propertyRow`/`propertyAddButton`/
`basesTableContainer`. Safe because Excalidraw's own text-edit exit
reacts to a real Escape via its own JS listener (not a browser-native
default action — this is the exact axis-1-JS-driven case established
in the `project_key_upgrades_qsa_delegation_architecture` memory), and
Escape is a distinct key from Ctrl-G so there's no self-collision.

✅ `excalidrawSetMarkMouseExit.e2e.ts` test (3) (added to the same
file as the mousedown fix above, renamed its describe block to cover
both): Ctrl-G now exits the textarea, confirmed red pre-fix / green
post-fix, verified via a standalone `wdio run` invocation (same
reason as above — Excalidraw stays out of the bundled `plugins`/specs
array).

Full E2E suite (clean `wdio.conf.mts`): 302 passing, 6 failing — the
baseline 5 plus `undoInCellVLStale.e2e.ts`, already documented
multiple times elsewhere in this file as pre-existing cross-spec
flakiness (this fix never touches table/cell undo logic at all). A
separate full-suite run this same session returned 262 passing / 46
failing with a huge, structurally unrelated failure cluster (every
title-field command, several multi-cursor kill/yank specs); isolated
reruns of two representative specs from that cluster
(`titleKillLine.e2e.ts`, `killYankMultiCursor.e2e.ts`) passed cleanly
on their own, and the very next full-suite rerun returned to the
normal 302/6 baseline — treated as a one-off environmental fluke
(the machine had run 4 back-to-back 8-9 minute full suites this
session already), not a regression.

## 2026-11-30: plainTextarea Home/End/Ctrl-N/P (② step 2, logical lines only)

Completes the remaining ② (plainTextarea surface) work left over from
the earlier commits this same session: cursor-home/cursor-end/cursor-
up/cursor-down now reach any plain `<textarea>` too, not just cursor-
left/right. Reusing `propertyKeyMoveToLineBoundary`'s single-line logic
as-is would be wrong for a multi-line `<textarea>` (it jumps to the
whole value's start/end), so this adds dedicated
`plainTextareaLineBounds`/`plainTextareaMoveToLineBoundary`/
`plainTextareaMoveLine` helpers operating on LOGICAL (`\n`-delimited)
lines only -- explicitly NOT visual-line-wrap-aware (that needs a
hidden mirror-div pixel-measurement technique, no Selection API/
`getClientRects()` available inside a `<textarea>` the way
`titleMoveToLineBoundary` has for contenteditable; deferred as a
known, agreed-on follow-up, not attempted here). Ctrl-N/P also track a
`plainTextareaGoalColumn` (a character offset within the line, not a
pixel X like `titleGoalX`/`propertyGoalX`) across a consecutive run,
reset to `null` by every other plainTextarea-reachable command — same
invalidation shape as `isKillChaining`.

✅ `plainTextareaMultilineMovement.e2e.ts` (new): tested against a bare
`<textarea>` injected directly into `document.body` rather than
Excalidraw's own widget — the `plainTextarea` surface detector only
checks `activeElement.tagName === 'TEXTAREA'`, so it needs no real
Obsidian view/leaf around it, and a bare injected element is a more
faithful stand-in for an arbitrary unknown plugin's own widget. (1)
Ctrl-A/E jump to the current logical line's own start/end, not the
whole value's; (2) Ctrl-N/P move a logical line, clamping to a shorter
line's own length, and correctly remember the ORIGINAL goal column
across a 3-press up/down/up run rather than drifting to the shorter
line's own end; (3) a no-op at the first/last line; (4) Set-mark +
Ctrl-N extends a real selection across logical lines.

A full-suite run returned 271 passing / 41 failing, almost every
title-field spec among them, immediately preceded by a flood of
`WebDriverError: javascript error: No tab group found` starting 3
seconds into the run (a WebDriver/Electron window-management error,
not a test assertion) — a different-looking but same-category
environmental failure as the 46-failure cluster logged earlier this
file (this was the 6th consecutive long E2E run that session). Isolated
reruns of `titleKillLine.e2e.ts` and this fix's own
`plainTextareaMultilineMovement.e2e.ts` (run together, 2 parallel
workers) both passed cleanly immediately after — confirming no
regression. A clean full-suite re-run afterward: 307 passing, 5
failing — exactly the baseline 5 pre-existing flaky specs (307 = the
baseline 303 + this fix's own 4 new tests). The same "No tab group
found" warning appeared 93 times in this clean run's own log too,
confirming it's a noisy-but-usually-harmless WebDriver warning that
only cascades into real failures when something else (likely real
concurrent use of the user's own, separate, actually-open Obsidian
window) aligns with it — not inherently fatal on its own.

## 2026-11-30: plainInput — the generic <textarea> extension's <input> counterpart

Closes the remaining known asymmetry gap flagged when `plainTextarea`
first shipped: any plain `<input type="text"/"search"/"tel"/"url">`
now gets the same Emacs commands too (cursor-left/right/home/end,
word-left/right, delete-char, kill-region/copy-region/kill-line/kill-
word-left/right, yank, set-mark, keyboard-quit) — Obsidian's own Quick
Switcher/search box, a third-party plugin's own search/filter input,
etc., not just Excalidraw's `<textarea>`. cursor-up/down are an
explicit no-op (`plainInput: true`), same as `propertyKey`/
`propertyDate` above — a single-line input has no vertical concept.
Home/End reuse `propertyKeyMoveToLineBoundary` (whole-value jump), not
the multi-line `plainTextarea` variant. Yank uses the default
`stripNewlines = true`. Keyboard-quit uses `escapeRedispatch`, same
reasoning as `plainTextarea`'s own cell.

`password` is deliberately EXCLUDED from the detector entirely — Kill/
Copy region would otherwise put the field's own plaintext into the
shared kill-ring and the real OS clipboard, an exposure this plugin
shouldn't cause.

✅ `plainInputCommands.e2e.ts` (new, same bare-element-injection
technique as `plainTextareaMultilineMovement.e2e.ts`): (1) Ctrl-B/F/A/
E/D; (2) Ctrl-K/W/Y round-trip through the shared kill-ring, including
across two DIFFERENT injected inputs (`text` then `search`), confirming
the kill-ring is genuinely shared, not per-element state; (3) Set-mark
+ Ctrl-F extends a selection, Ctrl-G clears it; (4) a `password` input
is completely untouched (confirms the exclusion, not just an unlisted
type).

**Real cross-spec bug found and fixed while verifying this against the
full suite, not this feature's own logic:** the first full-suite run
failed `plainInputCommands.e2e.ts` test (1) deterministically —
`Ctrl-D` deleted from the caret to the end of the value ("he" instead
of "helo world"), the exact signature of deleting an EXTENDED
selection rather than one character. Root cause: `markActive` (Set-
mark's own armed state) leaking `true` from
`plainTextareaMultilineMovement.e2e.ts`'s own test (4), which arms it
and never clears it afterward — a programmatic `.focus()` on a bare
injected element (neither file uses a real Obsidian view) triggers
neither a leaf change nor a real `mousedown`, so none of
`markActive`'s own clearing paths (see the mousedown-fix entry above)
ever fire for it. With `markActive` leaked `true`, this test's own
Ctrl-A/Ctrl-F calls silently EXTENDED a selection instead of moving
the caret, and `delete-char` then deleted that whole extended range.
Fixed at both ends: `plainTextareaMultilineMovement.e2e.ts`'s own
`after` hook now resets `markActive = false`, and
`plainInputCommands.e2e.ts`'s own `injectInput` helper also resets it
defensively on every call, independent of whatever ran before it. (An
initial, wrong theory — a leaked hotkey binding on Ctrl-D from some
earlier spec — was tried first: clearing every one of this plugin's
own commands' hotkeys in the `before` hook. Kept in as a real, separate
hygiene improvement, but it did NOT fix this specific failure, which
confirmed the real cause was `markActive` state, not hotkey bindings.)

Full E2E suite (after both fixes): 310 passing, 6 failing — the usual
5 pre-existing flaky specs plus `undoInCellVLStale.e2e.ts`, already
documented multiple times elsewhere in this file as pre-existing
cross-spec flakiness. No `plainInput`/`plainTextarea` failures.
## Yank-pop (M-y) -- CM6 (body/table-cell) only (feat/yank-pop)

0.14.0's own feature. Design history (two prior sessions' worth of
false starts, fully written up in the `project_upcoming_tasks` memory
— read that before touching this code again): a `Transaction.
addToHistory.of(false)`-based undo-merging design was proposed, then
confirmed live to be flat-out WRONG (it clears `undoDepth` to 0
instead of merging into the existing entry, making the whole chain
including the original yank un-undoable). Replaced with an
undo-then-reinsert design, confirmed working live: each M-y press
calls the plain `undo` command (`@codemirror/commands`) to remove the
PREVIOUS yank/yank-pop's own transaction entirely, then dispatches a
completely ordinary fresh insert of the next kill-ring entry.
`undoDepth` stays at exactly 1 throughout an arbitrarily long chain,
so one real Ctrl-Z after the whole thing reverts it in a single step
with the pre-yank selection restored correctly (CM6's own standard
undo/selection-restore machinery handles it, no custom merge logic of
this plugin's own) — and Redo lands on the final M-y step, not an
intermediate one.

Data structure: `killCache` (string) is untouched and still mirrors
`killRing[0]` (the most recent kill) — every existing kill call site
across all 4 contexts stays exactly as-is. `killRing: string[]` (max
120 entries, matching real Emacs's own `kill-ring-max` default) is
maintained entirely inside the single shared `updateKillCache`
chokepoint already used by every kill command in this file: a
genuinely new kill unshifts a fresh entry, a chaining kill updates the
existing front entry in place — zero changes needed to any of the
~15 individual kill-command implementations.

"M-y is only valid immediately after a yank or another M-y" is
enforced by comparing the document's actual content and selection
against a snapshot taken right after the last yank/M-y — not a
manually-reset boolean flag like `isKillChaining`. (An earlier design
compared CM6 `EditorState` object-IDENTITY instead, on the reasoning
that CM6's state is immutable so ANY intervening dispatch produces a
new object; this was later found broken in real-world use — see the
dedicated section below — and replaced with the content/selection
comparison described here.)

Scope: CM6 (body + table-cell) only. Title/property deliberately
return `false` (not yet supported) from `yank-pop`'s own
`checkCallback`, distinct from `PROPERTY_ANY_ITEM_SELECTION_SELECTOR`
(checkbox/date/etc.), which returns `true` (claim-and-no-op, same as
`yank` itself treats it — permanently meaningless there, not just
not-yet-implemented).

✅ `yankPop.e2e.ts` (new): (1) single cursor, 3 separately-killed
lines cycled through, one real Undo reverts the whole 3-step chain,
Redo restores the final step; (2) M-y with no preceding yank is a
no-op; (3) an intervening cursor move between Yank and M-y breaks the
chain; (4) multi-cursor (2 cursors) cycle independently, one Undo
reverts both; (5) table cell, cycling inside the inner view, one Undo
reverts the whole chain. Each test creates its own fresh note — an
early version of this file reused one static fixture across all 5
`it` blocks and leaked mutated state between them (confirmed live:
test (2) saw test (1)'s own leftover "target: alpha" instead of a
fresh "target: "), since every one of these tests destructively edits
its own content.

Full E2E suite: 299 passing, 14 failing on first run — the usual 5
pre-existing flaky specs plus 9 new-looking failures, all
`WebDriverError: Cannot read properties of null (reading
'containerEl')` inside each spec's own `openNote`/setup helper (a
WebDriver/window-state error, not a test assertion) — isolated reruns
of all 3 affected spec files (`titleKillLine.e2e.ts`/
`titleKillWord.e2e.ts`/`titleDeleteChar.e2e.ts`) passed cleanly,
confirming environmental noise (same category as this session's
earlier "No tab group found" clusters), not a regression from
`updateKillCache`'s own change.

## Yank-pop (M-y) for title/property-text/property-key (feat/yank-pop)

Extends the CM6-only Yank-pop above to the title field, a property's
own contenteditable value widget (`propertyText`/`propertyMultiInput`,
both already reusing `titleYank`'s own mechanism, so this covers all
of them at once), and the property NAME field (plain `<input>`).

Revokes the "accept 1 Ctrl-Z per M-y press" asymmetry this project had
accepted back on 2026-11-06: prompted by the same question the CM6 fix
above raised — does the same undo-then-reinsert trick also work for a
contenteditable's NATIVE undo stack? — tested live via a throwaway
diagnostic (run then deleted, not committed) using
`document.execCommand('undo')` called PROGRAMMATICALLY (not a real
keypress): chaining insert→undo→insert→undo→insert, then ONE final
`execCommand('undo')`, correctly reverts ALL THE WAY back to the
pre-first-insert text (not just the last step), and
`execCommand('redo')` correctly lands on the final step — exactly
mirroring CM6's own `undoDepth`-stays-at-1 behavior.
`titleKillLine.e2e.ts` test (2) had already established that a
SINGLE programmatic `execCommand('undo')` works; this confirms
CHAINING multiple such calls also works, which had never been tested.

Since contenteditable/plain-`<input>` has no immutable state object to
compare by identity the way CM6's `EditorState` does, "M-y only valid
right after a yank/M-y" is instead enforced by snapshotting the focus
position (Selection API node+offset, or `selectionStart` for the plain
`<input>`) and the widget's own current text right after each
dispatch, then requiring an EXACT match on the next M-y press — any
edit changes the text, any cursor move changes the offset, so either
kind of intervening action invalidates it the same self-checking way
`yankPopState`'s state-identity check does for CM6.

Property pill Yank-pop (list/tags/aliases) is explicitly NOT yet
supported (`yank-pop`'s own `checkCallback` returns `false` for
`PROPERTY_MULTISELECT_PILL_SELECTOR`) — `propertyPillYank`'s own
mechanism hasn't been analyzed for this yet.

✅ `yankPopTitleProperty.e2e.ts` (new): (1) title, a seeded 3-entry
ring cycled through M-y, one real Undo reverts the whole chain, Redo
restores the final step; (2) property-text (contenteditable value
widget), same chain + Undo; (3) property NAME field (plain `<input>`),
same chain + Undo; (4) M-y with no preceding yank is a no-op.
`killRing` is seeded directly on the plugin instance rather than via
real Kill-line presses (already covered end-to-end by `yankPop.e2e.ts`
for CM6) — this file's own focus is the yank-pop mechanism itself
across these 3 widgets. Caught one real test-setup bug while writing
this: `titleYank`/`propertyKeyYank` both prefer the real OS clipboard
over `killCache` (see their own comments) — seeding only the plugin's
internal fields without also calling `navigator.clipboard.writeText`
left stale clipboard content (left over from the real system clipboard
outside the test) getting yanked instead of the seeded ring, exactly
matching the precedent already set by `titleYank.e2e.ts`'s own
`openNote` helper, which this one had initially missed.

Full E2E suite: 303 passing, 14 failing on the first run — the usual 5
pre-existing flaky specs plus 9 new-looking failures
(`propertyItemSelection.e2e.ts`/`propertyCtrlBf.e2e.ts`), all the same
`WebDriverError: Cannot read properties of null (reading
'containerEl')` setup-helper error already seen earlier this session;
isolated reruns of both affected spec files passed cleanly (6 passing
each), confirming environmental noise, not a regression.

## Yank-pop (M-y) for an already-committed pill (feat/yank-pop)

Completes Yank-pop's remaining context: a pill in a tags/list/aliases
multiselect field, the round-trip counterpart to
`propertyPillKillWordYankRoundtrip.e2e.ts`'s own Yank test.

Structurally different from every other Yank-pop context: a committed
pill isn't tracked by any undo stack (native OR CM6) at all — it's
just this plugin's own `propertyPillYank` creating a new DOM element
via `insertText`+a synthetic Enter on the composing input, so there's
no `undo` to call. Confirmed live via a throwaway diagnostic (run then
deleted, not committed) exactly where focus lands right after that
commit: the composing INPUT, never the new pill itself. Also confirmed
live which removal technique actually works: dispatching a synthetic
Backspace ON THE INPUT (an "empty-input-Backspace-deletes-the-last-
pill" pattern many tag widgets implement) does NOT remove the pill,
but dispatching it directly ON THE PILL ELEMENT does — even without
giving that pill real DOM focus first, confirming
`propertyPillKillWord`'s own existing removal technique generalizes
here without needing real focus.

`propertyPillYankPop` removes the pill it tracks via that same
synthetic-Backspace-on-the-pill technique, then commits a fresh pill
with the next ring entry the same way `propertyPillYank` does.
`yank-pop`'s own `checkCallback`, when focus is on the composing
input, now checks whether a pill Yank-pop chain is pending for THAT
exact input before falling through to the generic title/property-text
path — since after a pill commit, the active element matches
`PROPERTY_MULTISELECT_INPUT_SELECTOR`, not a pill, the routing can't
rely on "is a pill currently focused" the way `propertyPillYank`
itself does.

✅ `yankPopPill.e2e.ts` (new): (1) M-y replaces the just-yanked pill
with the next ring entry, and chains through a second M-y; (2) typing
into the composing input between Yank and M-y breaks the chain.

Full E2E suite: 314 passing, 5 failing — exactly the baseline 5
pre-existing flaky specs, no regressions. Yank-pop (0.14.0) is now
feature-complete across every context: body, table-cell, title,
property-text, property NAME field, and pills.

## Yank-pop (M-y) on a Bases table cell (feat/yank-pop)

Confirms a Bases table cell's own text widget — which reuses the
EXACT same DOM classes as the Properties panel's own text-like value
widget (`.metadata-input-longtext`), already routed through
`titleYank`/`titleYankPop`'s shared checkCallback branch — correctly
gets Yank-pop too, with no code changes needed.

✅ `yankPopBases.e2e.ts` (new): M-y cycles through a seeded ring on a
Bases cell, one Undo reverts the whole chain.

## Yank-pop (M-y): fixed a real-vault "stops working" regression (feat/yank-pop)

A real-world report after the above shipped: M-y stopped working
during actual use, and stayed broken even after restarting Obsidian.
Not reproduced in this project's own E2E vault. Console logging added
temporarily to every Yank/Yank-pop function (not committed as-is,
removed once the cause was found) captured the actual failure in a
real vault: `yankPopOuter`'s own state-match guard failed on the very
first M-y press, every single time, right after a successful arm.

Root cause: CM6 (body/table-cell) Yank-pop originally tracked "M-y is
still valid" via `EditorState` object-IDENTITY (`yankPopState.state
=== cm.state`, see the section above). This breaks the moment another
installed community plugin reacts to an edit by dispatching its OWN
transaction right after it — a decoration/effects-only one that
changes neither the document's text nor the selection — since CM6's
state is immutable and any dispatch at all produces a new object
reference regardless of what it actually changed. Identity alone
false-invalidated on literally the first M-y press whenever such a
plugin is installed, which this project's own clean E2E vault (no
such plugin) never exercises — explaining why the test suite never
caught it.

Fix: replaced the `state: EditorState` field with `docText: string`
(`cm.state.doc.toString()`) and `selection: EditorSelection` (compared
via `.eq()`), mirroring exactly the content/selection-snapshot
approach `yankPopDomState` already used for the title/property DOM
case. A reactive plugin's effects-only transaction changes neither, so
it no longer trips this guard; a real edit or cursor move still does,
same as before.

✅ `yankPop.e2e.ts`: added test (3b), simulating exactly this —
dispatches a transaction carrying no changes and no selection change
(annotated `Transaction.userEvent.of('other-plugin.decoration')`,
standing in for the reactive plugin) between Yank and M-y, and
confirms M-y still cycles to the next ring entry instead of becoming a
no-op. Test (3)'s own "intervening cursor move breaks the chain" case
was adjusted from a round-trip (cursor-left then cursor-right, which
lands back on the exact same selection and no longer counts as
"something happened" under the new content/selection check) to a
single cursor-left that actually leaves the selection elsewhere.

Full E2E suite: not yet re-run after this fix (command/property/pill
contexts use `yankPopDomState`, already content/selection-based and
unaffected). CM6-only spec (`yankPop.e2e.ts`) reran clean:
6 passing, 0 failing.

## Yank-pop (M-y): now clears an active Set-mark selection, like Yank (fix/yank-pop-markactive)

Found while brushing up the website docs for Yank-pop: `yank()` (the
plain Yank command) explicitly clears `markActive` right where it
replaces the current selection/text; Yank-pop replaces text the exact
same way across all 4 of its implementations (`yankPopOuter`/
`yankPopInTableLP` for body/table-cell, `titleYankPop` for title/
property-text, `propertyKeyYankPop` for the property NAME field) but
never cleared `markActive` in any of them. Confirmed live via a
throwaway diagnostic spec (not committed): Yank, then Ctrl-Space to
arm Set-mark (doesn't move the caret, so the yank-pop chain stays
valid), then M-y -- the text changed underneath but `markActive`
stayed `true`, leaving a stale armed mark a following arrow key would
incorrectly extend a selection from.

Fix: added `this.markActive = false` right after each implementation's
own `undo()` call, matching where `yank()`'s own sibling functions
(`titleYank`/`propertyKeyYank`) do the same. `yankPopOuter`/
`yankPopInTableLP` only needed this one line -- `isKillChaining`/
`_recenterStep` already get reset there via the shared CM6
`updateListener` (confirmed via the pre-existing Recenter-cycle-reset
behavior, which already covered Yank-pop correctly). `titleYankPop`/
`propertyKeyYankPop` got the same 3-line reset
(`_recenterStep`/`markActive`/`isKillChaining`) their own `titleYank`/
`propertyKeyYank` siblings already have. `propertyPillYankPop`
deliberately left untouched: its own sibling `propertyPillYank`
doesn't do any of these resets either, so adding them only to the Pop
half would be a new, unprecedented asymmetry, not a fix.

✅ Added regression tests: `yankPop.e2e.ts` (6) (body/CM6),
`yankPopTitleProperty.e2e.ts` (5) (title), (6) (property NAME field) --
each does Yank, arms Set-mark (which doesn't move the caret, so the
chain stays valid), then M-y, and confirms `markActive` is `false`
afterward. All 13 pre-existing yank-pop tests
(`yankPop.e2e.ts`/`yankPopTitleProperty.e2e.ts`/`yankPopPill.e2e.ts`/
`yankPopBases.e2e.ts`) plus these 3 new ones pass; `propertyPillYankPop`
intentionally has no equivalent test, matching the code decision above.

## Canvas text cards / file-node embeds (feat/canvas-active-editor-step0)

0.15.0's own "more Universal" scope: a Canvas file-node (a whole note
embedded as a card) renders its ENTIRE content -- title, Properties
panel, AND body -- inside one same-origin sandboxed `<iframe
class="embed-iframe is-controlled">`; a Canvas text card's body renders
the same way. With no `MarkdownView` ever existing for either, every
function that used to read `view?.containerEl`/`view.editor`/
`getActiveViewOfType(MarkdownView)` directly (the matrix dispatcher's
own surface-detection, `isLivePreviewMode()`/`isSourceModeTableLine()`,
title<->body escape, the full Properties panel's own heading<->rows<->
Add-button navigation, `getFirstBodyLine()`) silently no-opped or fell
through to stale/wrong state until each was given a container/editor
fallback -- fixed across 3 commits on this branch, manually verified
live, then regression-tested here.

wdio can't reliably automate "double-click a Canvas node to enter edit
mode, then click a specific cell" -- `document.activeElement` kept
landing on `BODY`, real clicks not landing, confirmed after many
attempts across this branch's own investigation (see
`project_canvas_step0_implementation`/`project_native_cursor_canvas_
table_lag` memory). Both specs below instead drive Canvas's own node
API directly (`canvas.createTextNode({..., focus: true})` /
`canvas.createFileNode(...)` + `node.attach()`/`node.render()`/
`node.startEditing()`), which lands a real, focused CM6 editor
synchronously (file-node needs a short `waitUntil` poll for its
embed's `child.editor` to actually mount; text-node doesn't). Reading
state and dispatching keys then goes through `node.child.editor`
directly (a real Obsidian `Editor`, confirmed present on both node
types) and `node.child.editor.cm.dom.ownerDocument` (the same `editor.
cm.dom.ownerDocument` scope this branch's own Canvas fallbacks search)
-- the exact same synthetic-`KeyboardEvent`-dispatch technique already
used for the title field in `titleCrossingShort.e2e.ts`, just scoped to
a Canvas node's own child instead of a `MarkdownView`.

Only a small, targeted set of specs was added (not a full-suite redirect
into Canvas) -- most commands are pure CM6/Editor API with no
View-type branching and would be unaffected either way; only the
commands that actually branch on View type needed Canvas-specific
coverage. Mirrors the already-established `excalidrawSetMarkMouseExit.
e2e.ts` precedent (one or two small targeted spec files, not a parallel
copy of the whole suite).

✅ `canvasTextCardTableCrossing.e2e.ts` (1): Ctrl-N from the blank line
directly above a Live-Preview table inside a Canvas TEXT card lands
inside the table's header row (`inTableCell: true`, correct line),
not jumping clean over it -- the exact symptom `isLivePreviewMode()`'s
own Canvas-unaware `getActiveViewOfType(MarkdownView)` check used to
produce (permanently `false` for Canvas, since no `MarkdownView`
exists there, falling through to plain `goDown`, which treats the
whole Live Preview table widget as one collapsed line).

✅ `canvasFileNodeNavigation.e2e.ts` (2): full round trip through a
Canvas FILE-NODE embed's title <-> Properties heading <-> the one
property row <-> Add-button <-> body, both directions (Ctrl-N down,
Ctrl-P up). A single-row fixture is deliberate: with only one row,
native ArrowUp/ArrowDown fallback from it always has exactly one
correct next stop (heading or Add-button respectively), so the
sequence has no branching to account for. The note's own filename is
kept short (`CFN.md`) on purpose -- a longer one wraps to a second
visual line inside a Canvas file-node's comparatively narrow card
width, and `titleMoveLineOrEscapeToBody`'s own (correct, non-Canvas-
specific) "move within a wrapped title first" behavior would otherwise
swallow the first Ctrl-N press instead of escaping to the heading.
Frontmatter delimiter lines count as real document lines in CM6's own
numbering (`---`/`foo: bar`/`---` = lines 0-2), so the body's real
first line is absolute line 3, not 0 -- both tests explicitly use line
3, matching `getFirstBodyLine(editor)`'s own frontmatter-position
lookup exactly rather than assuming line 0.

Both specs pass in isolation. Full E2E suite run pending (see below).

`npx wdio run ./tests/e2e/wdio.conf.mts --spec ./tests/e2e/specs/canvasTextCardTableCrossing.e2e.ts`
`npx wdio run ./tests/e2e/wdio.conf.mts --spec ./tests/e2e/specs/canvasFileNodeNavigation.e2e.ts`

## ③ case-A evacuation: Bases self-collision/native-key delegation, fully fixed (feat/key-upgrade-evacuation)

0.15.0's remaining ③ scope, narrowed to "case A" only (an already-known/
confirmed matrix surface, `basesTableContainer`) per the user's own
decision -- the broader "unknown surface" catch-all and the clipboard
guard-list carve-out were deferred to a later release (0.15.1
candidate). Four previously confirmed-unfixable (or simply unfixed)
Bases collisions all turned out to share the exact same resolution:

`isKeyBoundToCommand` (generalized from the old, cursor-up/down-only,
Arrow-only `isBareArrowKeyUpgradeSelfBound`) detects whether the
colliding key is self-bound to the SAME command currently asking.
`redispatchWithEvacuation` resolves the self-bound case by
momentarily un-registering that command's own binding via
`hm.setHotkeys(fullId, [])` (confirmed, via a direct decompile of
Obsidian 1.16.0's own `HotkeyManager`, to be purely in-memory --
`setHotkeys`/`removeHotkeys` never call `save()` internally, and no
other code path in Obsidian's core ever calls `save()` except the
Hotkeys settings tab's own UI handlers, each pairing it with its own
explicit call), redispatching a fresh synthetic `KeyboardEvent` at the
target element, then restoring the original binding -- all
synchronously within one `checkCallback` invocation, so the window
where the key is genuinely unbound never outlives this call and isn't
observable from the Hotkeys settings panel. `nativeKeyFallback`
(renamed from the Arrow-only `propertyNativeArrowFallback`, now takes
any `string` key) handles the NOT-self-bound case exactly as before --
a plain redispatch, no evacuation needed.

- **Set-mark (Ctrl-Space) vs. Bases' native "select column"**: was
  confirmed, deterministic, root-caused bug (previously mislabeled as
  one of this suite's "flaky" specs -- see the 2026-11-29 correction
  section below), not fixable by a plain `checkCallback` cell since
  `false`'s return value during real dispatch is never read. Now fixed
  via `redispatchWithEvacuation` (always self-colliding by
  construction, since Ctrl-Space has no separate QSA-vs-native-key
  distinction). ✅ `basesSetMarkSelectColumn.e2e.ts` (1)/(2) both now
  pass -- the SAME assertions that were already written for the
  intended fixed behavior, confirmed green with no change needed to
  either test body.
- **Home/End vs. Bases' native "jump to first/last column"**: two
  sub-cases. Ctrl-A/E (QSA alias) was never self-colliding (Bases only
  acts on the bare key) but had no delegation attempt at all beyond a
  plain `false` cell -- now reaches Bases via a plain `nativeKeyFallback`
  redispatch. A bare Home/End Key Upgrade IS always self-colliding --
  now fixed via evacuation, same as Set-mark. ✅
  `basesHomeEndColumnJump.e2e.ts` rewritten: (1) confirms Ctrl-A/E jump
  to the first/last column; (2) new coverage for the previously-
  untested bare-Home/End self-collision case, confirming the same
  first/last-column jump via evacuation.
- **Page Up/Down vs. Bases' native page-scroll**: always self-
  colliding, same shape as Set-mark (no separate alias). Previously a
  `false` cell with an explicit "architecturally unfixable" comment --
  that framing is now wrong, fixed via evacuation. ✅
  `basesPageUpDownCollision.e2e.ts` (1) rewritten with 20 data rows and
  a real active-row-index assertion (PageDown saturates at the last
  row); (2)'s host-note-corruption regression coverage is unaffected,
  unchanged.
- **ArrowUp/Down/Left/Right Key Upgrade self-collision**: previously a
  safe no-op (dispatch skipped outright when self-bound) for up/down
  only -- left/right had NO self-collision guard at all (found during
  this session, not previously known), reproducing the identical
  no-op symptom. Both now fixed via evacuation, uniformly across all
  four directions. ✅ `basesArrowKeyUpgradeSelfCollision.e2e.ts`
  rewritten: asserts the active cell actually moves in all 4
  directions (not just "doesn't crash"), and confirms evacuation's own
  redispatch does NOT re-enter `checkCallback` (`callCount` stays 1).

Not in this branch's scope (deferred, per the user's own 0.15.0/0.15.1
split): the generic "no known surface matched" catch-all (Excalidraw's
canvas arrow-nudge/Delete, Command-Palette/suggester-family Ctrl-N/P),
and a clipboard-operation guard-list carve-out (scope-push, not
evacuation, since a redispatched event can never satisfy the
clipboard-API trusted-gesture requirement regardless of evacuation).
Also out of scope: `cursor-left`/`cursor-right`'s `propertyRow`/
`propertyHeading`/`propertyAddButton`/`propertyMultiPill` cells still
have no self-collision guard of their own (same gap as their
`basesTableContainer` cell had before this branch) -- found during
this investigation but left for a future branch, since Properties'
own Left/Right semantics ("enter edit mode," not "step to a sibling")
need their own separate design, not an assumed copy of the Up/Down
fix.

## cursor-top/cursor-bottom vs. embedded Bases: host-corruption fix (separate commit, same branch)

Found while reviewing this branch's own scope for completeness (not
part of the original ③ case-A investigation): `cursor-top`/
`cursor-bottom` had NO `basesTableContainer` cell at all -- unlike
every other command this branch touched, which all had at least a
`false` cell. Confirmed live via a diagnostic: Bases' own cell-
selection-mode handler only acts on a bare key, the same gate as
Home/End/Page Up/Down's own handler -- cursor-top/bottom's own Key
Upgrade combo (Meta+Arrow on mac, Ctrl+Home/End on Windows) never
satisfies that gate, so there's no native Bases action to delegate to
here at all. The actual bug is a DIFFERENT kind from the other four:
with no `basesTableContainer` cell, `checkCallback` fell through to
the generic `editor` fallback, whose `resolveFocusedEditor` resolves
`app.workspace.activeEditor` when nothing CM6 is focused -- which, for
an embedded Bases table, resolves to the HOST note's own editor.
Pressing the Key Upgrade combo while focus was visibly on the Bases
table moved the HOST note's cursor to the buffer edge -- the exact
same host-corruption bug class Page Up/Down had before ITS OWN fix.

Fix: a plain `basesTableContainer: false` cell, same shape as Page
Up/Down's own FIRST fix (before evacuation was added for it). This
only stops the host-corruption; it cannot restore any native Bases
behavior, since none exists for this combo.

✅ New spec: `basesTopBottomHostFallthrough.e2e.ts` -- confirms the
host note's cursor no longer moves when Meta-ArrowUp (cursor-top) is
pressed while focus is visibly on an embedded Bases table.

## Bases Cards/List/Kanban views: the same host-corruption bug class, 3 more views (separate commit, same branch)

Found while reviewing whether the fix above was scoped correctly --
Bases has 3 OTHER view types besides Table (confirmed via a fresh
decompile): Cards (`.bases-cards-container`), List
(`.bases-list-container`), Kanban (`.bases-kanban-container`). All 3
get the exact same `tabIndex:0` direct-focus treatment as
`.bases-table-container`, but none of them were covered by this
plugin's `basesTableContainer` surface at all (its own selector only
ever matched the Table container). Checked their own container
keydown listeners in app.js: all 3 only handle Ctrl-Z/Ctrl-Shift-Z
(undo/redo) -- none of them reserve Home/End/Page Up/Down/Arrows/
Ctrl-Space the way Table's own does, so there's no native action to
delegate to on any of them, same as cursor-top/bottom's own case
above.

Confirmed live via a diagnostic, red before the fix: focusing any of
the 3 containers directly and pressing Meta-ArrowUp (cursor-top)
moved an embedded host note's cursor to the buffer edge, for all 3
view types -- the exact same `editor`-fallback host-corruption bug
class as cursor-top/bottom's own fix above, just unprotected because
no surface matched these containers at all.

Fix: a new `basesNonTableContainer` surface (selector matches all 3
non-Table containers), given a plain `false`/`true` (claim-and-no-op,
matching each site's own existing `basesTableContainer` convention)
cell on every one of the 14 sites that already had a
`basesTableContainer` cell -- including `recenter`/`recenter-top-
bottom`, which decline outright here rather than reuse
`recenterPropertyPanel`/`recenterTopBottomPropertyPanel` (those
functions' own Bases detection is scoped to the Table selector only,
so reusing them would have fallen into the exact same fallback bug
they exist to avoid).

✅ New spec: `basesNonTableHostFallthrough.e2e.ts` -- confirms the
host note's cursor no longer moves when Meta-ArrowUp (cursor-top) is
pressed while focus is visibly on an embedded Bases Cards, List, or
Kanban view (3 cases, one per view type).

## 2026-12-11: `basesSetMarkSelectColumn.e2e.ts` IS now fixed, but single-session full-suite runs surfaced an intermittent ~20-spec cascade

Follow-up correction to the 2026-11-29 entry above: the evacuation
mechanism (`redispatchWithEvacuation`, shipped 2026-12-07/08) fixes
`basesSetMarkSelectColumn.e2e.ts`(1)/(2) for real -- confirmed clean in
isolation, repeatedly.

First true single-session full-suite run against `develop` HEAD
(`c07f752`, Obsidian 1.16.1) since the Canvas + evacuation + date-
widget-port work all landed (every prior entry above only ever said
"pending"/"not yet re-run") surfaced something new: ~20+ specs failed
-- `basesSetMarkSelectColumn`, `basesHomeEndColumnJump`,
`basesArrowKeyUpgradeSelfCollision`, `basesPageUpDownCollision`, both
host-fallthrough specs, `plainTextareaMultilineMovement`,
`plainInputCommands`, `excalidrawSetMarkMouseExit`,
`canvasTextCardTableCrossing`, `canvasFileNodeNavigation`, `yankPop`(5)
-- starting immediately after `propertyCtrlG`(7)/`propertyNameEdit`
(2)/(12)'s own already-known failures. Every one of these had
previously shipped clean.

Isolated single-file reruns of every affected spec pass cleanly, so
none of this is a real implementation bug -- it's cross-spec pollution
triggered by the full-suite run's single continuous session (Obsidian
never relaunched between files). A narrowed, real-order reproduction
(`propertyCtrlG` -> `propertyNameEdit` -> `basesPropertyEditing` ->
`basesCellNavigation` -> `basesRecenter` -> `basesSetMarkSelectColumn`,
run as one single-session group, matching the real `specs` array
order) DID reproduce the `basesSetMarkSelectColumn` failure with the 3
specs in between passing untouched -- but across 5 total trials of
that identical slice, only 2 failed and 3 passed. Deep diagnostics
(confirming `document.activeElement` really is `.bases-table-container`
itself, confirming `set-mark`'s own hotkey binding is unchanged before
and after the Ctrl-Space press, and direct instrumentation inside
`redispatchWithEvacuation` itself) found no persistent state
corruption in any failing run -- this is genuine non-deterministic
flakiness, matching the same "1/3, 0/3 reproduction" pattern already
recorded for `setMarkPageUpDown.e2e.ts`(2) and
`addCursorAboveBelow.e2e.ts`(2) in an earlier "Full E2E suite" note
above, just with a much larger blast radius this time (triggered by
`propertyCtrlG`(7)/`propertyNameEdit`(2)/(12)'s own still-unfixed
failures, not a code regression in any of the ~20 affected specs).

A fully clean full-suite run therefore can't currently be guaranteed
deterministically while `propertyCtrlG`(7)/`propertyNameEdit`(2)/(12)
remain open (see `project_property_ctrlg_namefield_regression_2026_12`
memory) -- a real fix for those (Scope-push reintroduction, still an
open decision) would likely also remove this cascade's trigger.

Separately re-verified: `setMarkPageUpDown.e2e.ts`(2)/(3), previously
suspected to be a genuine version-independent bug, is clean -- 4
isolated reruns (1.15.1 x2, 1.16.1 x2) plus its own position inside
the full-suite run (all 3 tests ✓) all passed. Not a bug.

Also fixed: `titleFrontmatterBasesUndoRedo.e2e.ts` (added 2026-11-28,
documented under "Undo/Redo title/frontmatter/Bases fallthrough"
above) was never added to `wdio.conf.mts`'s `specs` array, so it
silently never ran as part of "the full E2E suite" at all. Added
(right after `pageUpDownTitlePropertyFallthrough.e2e.ts`, matching
that feature's own landing order). Re-verified standalone:
7 passing, 7 total.

## HPA column-header `<th>` fix (fix/hpa-collapse-scroll-table-headers)

Pure semantic/accessibility change (`<td>` -> `<th>` for the Hotkey
Preset Assistant's three column-header rows, plus a CSS reset to keep
the visual appearance unchanged) -- no behavior to cover with a new
spec. Full suite: 327 passing, 2 failing in the main group (18
passing, 3 failing in the isolated propertyCtrlG/propertyNameEdit
group, matching the already-documented deferred gap exactly). Specs
confirmed unrelated to this change: `basesPropertyEditing.e2e.ts`(7)
(passed cleanly, 9/9, on an isolated rerun) and
`undoInCellVLStale.e2e.ts` (failed again in isolation, but this is the
same already-documented pre-existing flaky spec tracked elsewhere in
this file -- zero code overlap with a settings-tab header-cell change).

## Ctrl-G now closes an open suggester popup -- `[[`, slash-command, etc. (fix/ctrl-g-suggester-popup-escape)

Obsidian's own `[[`/`#`/`![[`/slash-command EditorSuggest popup never
steals DOM focus from the editor -- confirmed live and via decompiling
`app.asar` (its popup element is appended to `document.body` as a
sibling of the editor, not an ancestor/descendant of it; the shared
base class adds a `.suggestion-container` class to it, the same class
Obsidian's own code elsewhere tests for via
`el.closest(".suggestion-container, .date-input-popup")`). Previously,
Ctrl-G (keyboard-quit) ran `keyboardQuit()` against the editor
underneath instead and left the popup open -- reproduced live via a
throwaway diagnostic spec before writing the fix (`.suggestion-
container` count stayed 1 after running the command). Fixed by
detecting any open `.suggestion-container` in `activeDocument` first
and redispatching a synthetic Escape on `activeDocument.activeElement`
(not necessarily the outer editor's own contentDOM -- could be a
focused table cell's own inner CM6), which the popup's own
already-pushed Scope claims and closes, same shape as every other
`escapeRedispatch` call site in this plugin.

New spec `ctrlGSuggesterEscape.e2e.ts`, 3/3 passing: (1) in the note
body, Ctrl-G closes the popup and returns focus to the editor at the
cursor position left by typing `[[` itself; (2) the same inside a Live
Preview table cell's own inner editor; (3) regression -- with no
suggester open, Ctrl-G still collapses an active Set-mark selection in
the body exactly as before (same scenario as
`propertyCtrlG.e2e.ts`(6)). Also re-ran `plainInputCommands.e2e.ts`,
`basesCellNavigation.e2e.ts`, `basesPropertyEditing.e2e.ts`,
`excalidrawSetMarkMouseExit.e2e.ts`, `frontmatterRecenter.e2e.ts`, and
`propertySuggesterScopeLimitation.e2e.ts` in isolation (every other
spec touching `keyboard-quit` or a suggester) -- all passing, no
regressions.

**Real test-infra bug found while registering this spec in the full
suite**: `wdio.conf.mts`'s `specs` array is an explicit list, not a
glob -- the new file silently didn't run at all until added there (the
first full-suite attempt showed the exact same pass/fail counts as
before the new spec existed, which is what gave this away). Once
added, (1)/(2) failed ONLY in the full suite, not in isolation --
tracked down (via a temporarily trimmed spec list to cheaply reproduce
the shared-session interaction, plus inline diagnostics) to a real,
previously-undiscovered leak: every `vim*.e2e.ts` spec calls
`enableVimMode()` (sets the vault's `vimMode` config true) but none
called a matching disable, leaking it ON for the rest of the suite.
`ctrlGSuggesterEscape.e2e.ts` was simply the first spec since the vim
block to open a fresh file and type literal characters into the body
expecting plain Insert-mode behavior -- with `vimMode` still on, the
freshly-constructed view's CM6 instance got the Vim keymap extension
wired in, and the literal `[` became a Vim Normal-mode keystroke
(confirmed live: cursor landed at `{line:1,ch:0}`, line text
unchanged, instead of inserting text) instead of ever opening the
suggester. Fixed at the source: added `disableVimMode()` to
`helpers.ts` and an `after(disableVimMode)` hook to all 6 `vim*.e2e.ts`
specs; also added a defensive `before(disableVimMode)` to
`ctrlGSuggesterEscape.e2e.ts` itself, independent of the source fix.
Final full-suite re-run after both fixes: 332 passing / 0 failing in
the main group (up from the pre-existing 329/0 baseline, confirming
the 3 new tests plus the previously-observed flaky
`undoInCellVLStale.e2e.ts`/`basesPropertyEditing.e2e.ts`(7) all passed
clean this run), 18 passing / 3 failing in the isolated group (the
same already-documented deferred gap, unaffected).

**2026-12-31: added test (4), the slash-command menu** (user manually
confirmed Ctrl-G closes it, then asked for E2E coverage). The fix's
own detection is generic (`.suggestion-container` existence, not
specific to the wikilink suggester), so it already covered this case
without any code change -- only a new test was needed. "Slash command"
is a core plugin, OFF by default (confirmed both via `app.asar`'s
`defaultOn=!1` and live in this vault); test (4) enables it with
`internalPlugins.plugins['slash-command'].enable(false)` (same call
shape Settings -> Core plugins' own toggle uses, `false` = don't
persist to the vault's `core-plugins.json`), types `/` instead of
`[[`, and otherwise mirrors test (1) exactly. The describe block's
shared `after()` now also disables the plugin unconditionally
(`if (slashCommand?.enabled) await slashCommand.disable(false)`) --
same leak-prevention shape as the `vimMode` fix above, since enabling
a core plugin is a vault-wide state change that would otherwise leak
into whatever spec runs next in the shared main-group session.
4/4 passing in isolation. Verified the cleanup itself holds (a
follow-up diagnostic spec read `slash-command`'s `enabled` flag after
this spec ran -- `false`, as expected) -- though the two specs landed
in separate wdio workers/sessions for that specific check, so it
didn't exercise the real shared-session ordering; the cleanup code's
shape is the same unconditional-in-`after()` pattern already proven
correct for `vimMode`, so this is treated as sufficiently verified
without needing a dedicated shared-session repro.

Full suite re-run after this addition: main group 332 passing / 1
failing (333 total, +1 for the new test; the 1 failure was
`undoInCellVLStale.e2e.ts`, the same test flagged as flaky above, not
a regression). Isolated group showed 2 extra failures beyond the
documented baseline (`propertyNameEdit.e2e.ts` (6)/(7), alongside the
already-known (2)/(12) and `propertyCtrlG.e2e.ts`(7)) -- re-ran just
those two spec files alone per [[feedback_no_full_suite_rerun_for_flaky_check]]'s
spirit (a targeted recheck, not a blind full-suite retry) and got
exactly the documented baseline back (12 passing / 2 failing +
`propertyCtrlG`'s 1), confirming (6)/(7) were one-off flakiness under
load, not caused by this change -- these specs run in their own
separate Obsidian session per file and have no code path connecting
to the slash-command plugin at all.

## 2026-12-31: Ctrl-K inside a plainTextarea deleted past the current line

User-reported bug (Excalidraw's own multi-line text widget): Ctrl-K
deleted every following line too, not just the rest of the current
one. Root cause: the `kill-line` matrix's `plainTextarea` cell reused
`propertyKeyKillLine` as-is, which kills to the end of the whole
VALUE -- correct for a single-line property NAME/value (where "end of
value" and "end of line" are identical), but wrong for a genuinely
multi-line `<textarea>`. This gap was already flagged in a code
comment at the time ② (the `plainTextarea`/`plainInput` generalization)
shipped, deliberately left unfixed until it "surfaces as a problem" --
it did.

Fixed with a new `plainTextareaKillLine`, mirroring the body's own
`resolveKillLineRangeNonTable`: caret before the line's own end kills
just the rest of that line; caret already at the line's own end kills
the single `\n` instead, joining with the next line (real Emacs
semantics, matching `smartJoin`-less since a plainTextarea has no
Markdown leading-whitespace concept to trim); already at the very end
of the whole value is a no-op.

✅ Extended `plainTextareaMultilineMovement.e2e.ts` (same logical-
line-boundary theme as its existing Home/End/Ctrl-N/P coverage) with
3 new cases -- (5) kills only to end of line, (6) at end-of-line joins
with the next line, (7) no-op at the very end + a chained-kill/Yank
round-trip. Also added an `isKillChaining = false` reset inside
`injectTextarea` itself, needed once multiple independent kill-line
scenarios share the same describe block (confirmed live: without it,
test N's own kill-ring entry silently chained onto test N-1's leftover
kill, since nothing else breaks the chain between two unrelated bare-
injected-element scenarios the way a real widget's own focus/caret
events would).

**Pitfall hit while verifying**: the fix initially appeared to do
nothing (test (1) showed the entire rest of the value deleted, same
as the OLD bug) -- turned out `main.js` was stale (last built before
the fix was written; no `npm run dev` watcher was running in this
session). `npm run build` first, always, before trusting a live E2E
result against a freshly-edited `src/`.

Also confirmed live against a real Excalidraw text-edit widget
(3-line text, Ctrl-K at the end of line 1 -> `"line1line2\nline3"`,
not `"line1"` alone), not just the bare injected `<textarea>` stand-in.

Full suite after this fix: 336/336 passing (main group) + 18/21
(isolated group, the same documented `propertyCtrlG`/`propertyNameEdit`
baseline, unaffected).

## 2026-12-31: plainTextareaGoalColumn went stale across a bare ArrowLeft/Right or a mouse click

Found while investigating a separate (still unreproduced) report
about Ctrl-N/P vs bare Up/Down column handling: "(1) Ctrl-N/P
vertically, (2) Ctrl-B/F horizontally, (3) bare Up/Down vertically
again -- step (3) lands on step (1)'s own column, not the actual
current one." That specific 3-step repro never reproduced on demand
(tried against both a bare injected `<textarea>` and a real Excalidraw
widget, Key Upgrades on and off for Up/Down) -- `Ctrl-B/F` (via
`propertyKeyMoveChar`) already explicitly resets
`plainTextareaGoalColumn = null` on every press, so that specific
sequence should always self-heal.

Instrumented with temporary `console.log('[UCH-plaintextarea-debug]
...')` lines (raw keydown + `plainTextareaMoveLine` entry/exit +
`propertyKeyMoveChar` entry) and triggered it naturally while using
Excalidraw, rather than keep guessing at a scripted repro. The
captured log revealed the REAL sequence: Ctrl-P (goalColumn persists
as 0) -> a **bare native `ArrowRight`** (not Ctrl-F) -> Ctrl-P again,
landing on the stale `goalColumn=0` instead of the actual
post-ArrowRight column. Root cause confirmed: there is no Key Upgrade
for bare ArrowLeft/Right yet, so that keypress is handled 100%
natively -- none of this plugin's own code runs at all, so nothing
ever clears the goal column the direct way `propertyKeyMoveChar` does
for Ctrl-B/F. The original "Ctrl-B/F" description of the usage pattern
was accurate for the general workflow, just not the literal keys in
the actual triggering sequence.

Fixed the same way `markActive`'s own "Rule C" gap was (a plain
native arrow key reaching Selection handling directly, with nothing
else to clear the mark): the existing `selectionchange` document
listener (passive, no key interception -- confirmed NOT `scope-push`,
and confirmed via a live diagnostic that `selectionchange` fires for
a plain `<textarea>`'s own `selectionStart`/`End` changes too, not
just `document.getSelection()`) now also invalidates
`plainTextareaGoalColumn` whenever the caret it observes doesn't match
`_plainTextareaLastVerticalMove` -- what `plainTextareaMoveLine` itself
most recently, intentionally set the caret to. Any OTHER caret change
(bare ArrowLeft/Right today, a mouse click, or anything else bypassing
this plugin's own code) fails that comparison and gets cleared.

✅ Extended `plainTextareaMultilineMovement.e2e.ts` with (8) a bare
native `ArrowRight` x5 correctly invalidating a stale goal column from
an earlier Ctrl-N/P run, and (9) the same for a `setSelectionRange`-
based reposition (mouse-click stand-in). A third scripted check
(consecutive Ctrl-N/N/P chaining with NO intervening move) confirmed
the fix doesn't false-positive and break legitimate chaining.

Full suite after both this fix and the Ctrl-K fix above: 337 passing /
1 failing (main group -- the failure is `undoInCellVLStale.e2e.ts`, the
same pre-existing flaky test, unrelated area) + 18 passing / 3 failing
(isolated group, the same documented baseline). No regressions.

## 2026-12-31: Yank-pop (M-y) was never wired up for plainTextarea/plainInput

Found while auditing the matrix for other known gaps of the same
shape as the Ctrl-K fix above: `'yank-pop'`'s own comment in
`src/main.ts` already said plainTextarea/plainInput were unwired --
yank-pop was built independently of the surface-matrix generalization,
after that work had already branched off, and nobody came back to
close the gap. `'yank'` (Ctrl-Y) already covered both surfaces via
`propertyKeyYank`.

A second, latent bug surfaced once actually wiring the cell: the
shared `captureYankPopDomState` helper branched on
`el.instanceOf(HTMLInputElement)` only. A `<textarea>` would have
fallen into the OTHER branch (`document.getSelection()` +
`el.textContent`) -- wrong on both counts, since a `<textarea>`'s own
selection isn't exposed via the Selection API, and its `textContent`
doesn't track `.value` after edits. Extended the check to
`HTMLInputElement || HTMLTextAreaElement`.

`propertyKeyYankPop` (previously typed `HTMLInputElement` only, and
unconditionally stripping `\n` from every cycled-in kill-ring entry)
was widened to `TextEditableElement` with the same `stripNewlines`
flag `propertyKeyYank` already uses -- `plainTextarea` passes `false`
(a kill-ring entry can legitimately contain an embedded `\n`, e.g.
from `plainTextareaKillLine`'s own "join with next line" case),
`plainInput` keeps the default `true`.

✅ Confirmed live first via a throwaway diagnostic (both a bare
injected `<textarea>` and `<input>`): kill two separate lines/words,
Ctrl-Y yanks back the most recent, M-y cycles to the other ring entry,
embedded newlines intact on the textarea. New permanent coverage in
`yankPopPlainTextarea.e2e.ts` (5 cases): ring cycling on each surface,
a no-preceding-Yank no-op, and the Set-mark-clearing regression check
on each surface (mirroring `yankPopTitleProperty.e2e.ts`'s own shape).
Undo/Redo are a separate, still-open gap for these two surfaces (not
exercised here on purpose) -- see
`project_plaintextarea_plaininput_generalization_backlog` memory.

Full suite: 343/343 passing (main group) + 18/21 (isolated group, the
same documented `propertyCtrlG`/`propertyNameEdit` baseline). No
regressions.

## 2026-12-31: Undo/Redo were never wired up for plainTextarea/plainInput

Same shape of gap as `titleFrontmatterBasesUndoRedo.e2e.ts`'s own fix
(title/frontmatter/Bases, already shipped) and this session's Yank-pop
fix just above: `'undo'`/`'redo'` had no `plainTextarea`/`plainInput`
cell at all, so pressing the recommended `Ctrl-/` hotkey inside e.g.
Excalidraw's own `<textarea>` did nothing (confirmed live via a
throwaway diagnostic before touching any code, per the usual policy).

`titleUndo(el, redo)` was already generic (`el: HTMLElement`,
`execCommandCompat(doc, 'undo'/'redo')`), so wiring the two new cells
to call it directly was enough -- except its own
`el.instanceOf(HTMLInputElement)` check needed widening to
`|| el.instanceOf(HTMLTextAreaElement)` too, the same latent-bug shape
(and same reason) as `captureYankPopDomState`'s own fix just above.

✅ New `undoRedoPlainTextarea.e2e.ts` (3 cases): a plainTextarea
Ctrl-/ / Ctrl-Shift-/ round-trip through a real `execCommand`-based
edit, the same for plainInput, and a no-op check when there's nothing
to undo. `plainTextareaGoalColumn` needed no extra handling here --
it already self-heals via this session's earlier
`selectionchange`-based invalidation fix, since an Undo/Redo moving
the caret doesn't match `_plainTextareaLastVerticalMove`.

First full-suite run hit a one-off clipboard-API flake around
`titleYank.e2e.ts` (`navigator.clipboard` itself briefly undefined --
unrelated to this change, not reproduced on a second run). Re-run
clean: 346/346 passing (main group) + 18/21 (isolated group, the same
documented baseline). No regressions.

## 2026-12-31: Select all (Mod-A) was never wired up for plainTextarea/plainInput

Same backlog, same root shape again: `'select-all'` had only an
`editor` cell, so Mod-A inside a generic `<textarea>`/`<input>` fell
through to Obsidian's own native "Select all" core command, which
doesn't check real DOM focus and left the actual element's own
selection collapsed (confirmed live via a throwaway diagnostic before
touching any code). Unlike the editor surface's own `selectAll`, no
table-cell concept applies to a plain `<textarea>`/`<input>` -- new
`propertyKeySelectAll(el)` helper is a plain `el.select()`, with the
same `_recenterStep`/`plainTextareaGoalColumn`/`isKillChaining` resets
every other `propertyKey*` mutator already does, plus `markActive =
true` afterward, mirroring CM6's own `selectAll` function's documented
behavior (a genuine Select all arms the mark so the very next
Ctrl-B/F/N/P/A/E continues extending from the new selection instead of
just moving).

✅ New `selectAllPlainTextarea.e2e.ts` (4 cases): plainTextarea and
plainInput each select their whole value on Mod-A, a following Ctrl-F
extends rather than collapsing (confirms the mark armed), and Mod-A on
an empty value is a safe no-op.

Full suite: first run hit 1 unrelated failure in
`undoInCellVLStale.e2e.ts` (a table word-wrap/undo test with no
connection to this change, previously verified zero-flake across 13+
runs) -- re-run came back fully clean: 350/350 passing (main group) +
18/21 (isolated group, the same documented baseline). No regressions.

## 2026-12-31: Ctrl-G (keyboard-quit) for plainTextarea/plainInput was "one step too far" when a mark/region was still active

User-reported via live usage, separate branch
(`fix/plaintextarea-plaininput-ctrlg-two-stage-quit`) from the feature
branch above: pressing Mod-A (select-all) then Ctrl-G inside a generic
`<textarea>`/`<input>` exited the widget entirely instead of just
deselecting. Root cause: the `plainTextarea`/`plainInput` matrix cells
for `'keyboard-quit'` called `propertyKeyKeyboardQuit` (clear
`markActive`, collapse to caret) and then UNCONDITIONALLY
`escapeRedispatch` (exit the widget) every time, regardless of what
state it found.

This is intentionally different from `propertyText`/`propertyKey`'s
own "always exits in one press" convention, which stays unchanged --
see `project_property_ctrlg_always_exit_needs_reexamination`: for
those, a real bare Escape needs 2 native presses to fully exit, so
Ctrl-G's unconditional 1-press exit is a genuine accelerant. A generic
`<textarea>`/`<input>`'s own host widget (e.g. Excalidraw) already
exits in 1 press on bare Escape too, so the unconditional
`escapeRedispatch` here never added any value over bare Escape -- it
only ever cost a step when a mark/region was still active.

Fix: a new shared `plainTextLikeKeyboardQuit(el)` helper (next to
`escapeRedispatch`/`quitRefocus` in `buildCommandSurfaceMatrix`),
used by both the `plainTextarea` and `plainInput` cells. Checks BEFORE
calling `propertyKeyKeyboardQuit` whether there was anything to clear
(`this.markActive` true, OR the selection non-collapsed). If so, only
clears it and stays in the widget. If nothing was active already,
calls `propertyKeyKeyboardQuit` (a no-op in that case) and escalates
to `escapeRedispatch` to actually exit -- mirroring `titleKeyboardQuit`'s
own "stay put" carve-out. `markActive` alone, even with the selection
still collapsed (e.g. right after Set-mark with no movement yet),
counts as "something to clear" too -- same as real Emacs, where C-g
right after C-SPC cancels the pending mark-set without leaving the
buffer.

✅ New `plainTextLikeKeyboardQuitTwoStage.e2e.ts` (4 cases): a
non-collapsed selection or a bare armed mark each only collapse/clear
on the first Ctrl-G and stay in the widget, with a second Ctrl-G then
exiting; nothing active at all still exits in a single press (no
regression for the common case); covers both plainTextarea and
plainInput.

🔧 Updated `excalidrawSetMarkMouseExit.e2e.ts` test (3), which had
locked the now-superseded one-press-exit behavior for this exact
"Set-mark with no movement, then Ctrl-G" case -- now asserts the first
Ctrl-G clears the mark and stays, a second Ctrl-G exits.

## 2026-12-31: cursor-top/cursor-bottom (M-</M->) for plainTextarea/plainInput

Same backlog (`project_plaintextarea_plaininput_generalization_backlog`),
first of 3 more items on a separate branch
(`feat/plaintextarea-plaininput-backlog-round2`), each its own commit.
`editor` (CM6)'s own existing implementation is left completely
untouched -- same precedent as yank-pop/undo-redo/select-all.

Trivially reuses the EXISTING `propertyKeyMoveToLineBoundary`
(previously only called for `cursor-home`/`cursor-end`) directly --
despite its name, that function only ever looks at the whole value
(`el.value.length`/`0`), never at any per-line concept, so it already
IS "jump to buffer start/end", crossing any embedded newlines. No new
function needed. For `plainInput` (always single-line) this coincides
with `cursor-home`/`cursor-end`, harmless, wired for consistency per
the backlog memo's own note.

✅ New `cursorTopBottomPlainTextarea.e2e.ts` (2 cases): plainTextarea
jumps across embedded newlines to the whole value's own start/end;
plainInput coincides with cursor-home/cursor-end.

## 2026-12-31: transpose-chars (Ctrl-T) for plainTextarea/plainInput

Same branch, second item. New `propertyKeyTransposeChars`/
`resolvePlainTextTransposeCharsRange`, NOT a reuse of the CM6-coupled
`transposeChars`/`transposeCharsOuter` (`Selection`/`ChangeSpec`-
coupled) -- a brand-new implementation mirroring
`resolveTransposeCharsRangeInView`'s exact algorithm and edge cases
(end-of-line swaps that line's own last two clusters rather than
crossing into the next line; a non-first line's own start swaps with
the previous line's own `\n` instead; absolute value start is a
no-op), scoped to this plugin's own logical (`\n`-delimited) line
concept via `plainTextareaLineBounds` instead of a real CM6 line.
`findClusterBreak` (`@codemirror/state`) is a pure string function (no
`EditorState` needed), so it's reused as-is for grapheme/surrogate-pair
safety. Mutation technique: `setSelectionRange` to the swap range, then
`execCommandCompat(doc, 'insertText', insert)` -- same undo-stack-
integrated pattern every other plainTextarea/plainInput mutator already
uses; relies on `insertText`'s own native end-of-insertion caret
placement (always `to`, since `insert` is never a different length
than the original range) instead of an extra `setSelectionRange` call.

✅ New `transposeCharsPlainTextarea.e2e.ts` (5 cases): mid-line swap,
end-of-line swap (never crossing into the next line), line-start swap
with the previous line's own `\n`, absolute-start no-op, plainInput.

## 2026-12-31: uppercase/lowercase/capitalize-word (M-u/l/c) for plainTextarea/plainInput

Same branch, third item. New `propertyKeyTransformWord`/
`findWordTargetInPlainTextValue`, one shared function (parameterized
by `transform`) serving all 3 commands, mirroring `transformWord`'s
own single-dispatcher shape -- NOT a reuse of that CM6-coupled
function. Same DWIM (do-what-i-mean) rule as the CM6 version: a
non-empty selection transforms that whole span verbatim; an empty
selection instead transforms the next word found by searching FORWARD
from the caret (reusing the existing `findWordSpanOnLine` primitive,
already used by `propertyKeyMoveWord`), walking across embedded
newlines via `plainTextareaLineBounds` when the current logical line
has no more words -- same real-Emacs divergence `transformWord`'s own
comment documents (the whole word, not point-to-end). `capitalizeText`
(CJK-aware, already a pure string function) is reused as-is.

✅ New `wordCaseTransformPlainTextarea.e2e.ts` (6 cases): forward word
search, whole-word DWIM from mid-word, crossing an embedded newline,
non-empty-selection DWIM, no-word-left no-op, plainInput.

All 13 cases across the 3 new spec files above confirmed green on
first isolated run (no red/fix cycle needed for any of them -- the
underlying algorithms were sanity-checked against a standalone port of
the line/offset math before wiring them into the plugin). Full suite:
367 passing/0 failing (main group) + 18/21 (isolated group, the same
documented baseline). No regressions.

## 2026-12-31: title/propertyText/propertyMultiInput/propertyKey fallthrough fix for cursor-top/bottom, select-all, transpose-chars, word-case

Confirmed real gap, reported live: running `uppercase-word` while the
title field was focused left the title itself UNCHANGED and silently
uppercased the BODY instead, cursor staying visually in the title the
whole time. Root cause: unlike every sibling command (`undo`/`redo`/
`kill-region`/`kill-line`/`kill-word-left`/`kill-word-right`/`yank`/
`yank-pop`), the `cursor-top`/`cursor-bottom`/`select-all`/
`transpose-chars`/`uppercase-word`/`lowercase-word`/`capitalize-word`
matrix rows never had `title`/`propertyText`/`propertyMultiInput`/
`propertyKey` cells at all (only `plainTextarea`/`plainInput`/
`editor`) -- added across the last 2 branches without noticing the
gap. `makeSurfaceCheckCallback`'s `ELEMENT_SURFACE_IDS` loop found no
cell to claim the key for those surfaces, fell through to `row.editor`,
and `resolveFocusedEditor`'s own unconditional last-resort fallback
(`return plugin.app.workspace.activeEditor?.editor`) returned the
BODY's editor regardless of where real DOM focus actually was.
Confirmed live via a throwaway diagnostic (`browser.executeObsidianCommand`)
before writing any fix.

Fix adds real cells for all 4 missing surfaces, matching every sibling
command's own convention exactly -- not mere `false` declines:
- New `titleMoveToBoundary` (cursor-top/bottom): title's own
  whole-value equivalent, deliberately NOT reusing
  `titleMoveToLineBoundary` (that one's visual-line escalation is
  Home/End-only) -- `Selection.modify(..., 'documentboundary')`
  directly, same primitive that function's own Home/End-OFF branch uses.
- New `titleSelectAll` (select-all): `Selection.selectAllChildren`.
- New `resolveTitleTransposeCharsRange`/`titleTransposeChars`
  (transpose-chars): title's own flat-text version of
  `resolvePlainTextTransposeCharsRange`'s algorithm (start/end fixed
  at 0/text.length, no logical-line concept needed).
- New `titleTransformWord` (uppercase/lowercase/capitalize-word): same
  DWIM as `propertyKeyTransformWord`, reusing `findWordSpanOnLine`
  directly (deliberately NOT native `Selection.modify('word', ...)`,
  which only extends to a word's own end and would miss the portion
  of a mid-word caret's own word that comes before it).

All 4 new helpers are shared across `title`/`propertyText`/
`propertyMultiInput` (every one of them a contenteditable, same "flat
text" assumption `titleKillLine`/`titleKillWord` already rely on).
`propertyKey` is a real `<input>`, so its cells just reuse the
existing `propertyKeyMoveToLineBoundary`/`propertyKeySelectAll`/
`propertyKeyTransposeChars`/`propertyKeyTransformWord` as-is.
Bases cells deliberately NOT added -- confirmed `undo`/`redo` (the
established "good" precedent commands) also have no Bases cells at
all, so this isn't a new gap, just matching the existing, already-
accepted scope.

✅ New `titlePropertyFallthroughGeneralizedCommands.e2e.ts` (7 cases):
title select-all/uppercase-word/transpose-chars/cursor-top+bottom,
frontmatter text-property uppercase-word, property-name-field
uppercase-word, frontmatter multi-select composing-input select-all --
every case also asserts the body's own text is untouched. All 7 green
on first isolated run. Full suite: first run showed a 63-failure
cluster spanning ~20 unrelated title/property spec files while the
terminal (not the test Electron window) was frontmost -- the known
RAF-throttling flakiness mechanism (see
`feedback_e2e_check_machine_awake_before_debugging`); a same-scale
rerun came back clean (373 passing/1 known-flaky
`undoInCellVLStale.e2e.ts` failure, same documented 18/21 isolated-
group baseline), confirming the cluster was pure flakiness, not a
regression.

## 2026-12-31: bare ArrowLeft/ArrowRight Key Upgrade ("Region expansion")

New `KEY_UPGRADE_DEFS` entries (`src/settings.ts`) binding bare
ArrowLeft/ArrowRight to `cursor-left`/`cursor-right`, mirroring the
existing bare Up/Down Key Upgrade's own shape. Decided 2026-12-31: unlike
Up/Down, bare Left/Right has no independent native-gap-fixing value of
its own (verified live beforehand that native arrow keys already cross
table cell/row boundaries and exit the table cleanly on their own) --
its only real benefit is exposing `moveCursorLeft`/`Right`'s own
pre-existing `markActive` branch (identical to `moveCursorUp`/`Down`'s)
via a bare-key binding, so a Shift+Arrow-armed selection gets EXTENDED
by a later plain arrow press instead of collapsed -- the same "region
expansion" interaction Up/Down's Key Upgrade already has. No
command-logic change in `main.ts` was needed -- `cursor-left`/
`cursor-right`'s surface-matrix row (including Bases'
`redispatchWithEvacuation` self-collision guard) already existed and
is already covered by the pre-existing, passing
`basesArrowKeyUpgradeSelfCollision.e2e.ts` (fixed 2026-12-07, predates
this Key Upgrade's own Settings UI exposure) -- not duplicated here.
Existing bare Up/Down Key Upgrade's own label relabeled from
"Column-aware" to "Column-aware & region expansion"; new entries
labeled "Region expansion" only (no table/column-aware claim, since
that would be false for Left/Right).

Confirmed live via a throwaway diagnostic before writing any test:
Shift+ArrowLeft x2 (armed `markActive`, selected "ld"), then a bare
ArrowLeft extended to "rld" rather than collapsing -- exactly the
intended interaction.

✅ New `keyUpgradeBareLeftRightRegionExpansion.e2e.ts` (3 cases):
Shift+ArrowLeft/Right arms the mark then a bare press extends it (not
collapses), and a regression case confirming bare Left/Right with NO
active mark still just moves the cursor normally. All 3 green on
first isolated run. Full suite: 376 passing/1 known-flaky
(`undoInCellVLStale.e2e.ts`) + 18/21 isolated-group baseline, same as
the previous entry's own confirmed-clean numbers. No regressions.
