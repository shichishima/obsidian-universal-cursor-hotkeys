import { Editor, Plugin, MarkdownView, Platform, editorInfoField, editorLivePreviewField } from 'obsidian';
import { UniversalCursorHotkeysSettingTab, DisplacedCommand } from './settings';
import { VimSupport } from './vim-support';
import { InCellLineInfo, getCellBounds, getStartOfCellContent, getEndOfCellContent,
	getEndOfCellContentByCellIndex, getRightmostCellIndex, getCellIndex, getChByCellIndex,
	getInCellLineInfo, getPipePositions } from './table-cell-utils';
import { setTimeoutOnActiveWindow, requestAnimationFrameOnActiveWindow } from './dom-timers';
import { execCommandCompat } from './dom-exec-command';
import { syntaxTree } from '@codemirror/language';
import { EditorView } from "@codemirror/view";
import { EditorSelection, SelectionRange, Transaction, findClusterBreak } from '@codemirror/state';
import { deleteCharForward, cursorPageDown, cursorPageUp, undo } from '@codemirror/commands';
import { getWordSpans, getBigWordSpans, findWordSpanOnLine } from './word-segmentation';
import { exitTable, jumpAdjacentCell } from './table-navigation';
import { cjkWordSelectionStyle } from './cjk-word-select';

// checkCallback-based note title sample (feat/checkcallback-title-sample):
// the native inline-title element, a plain contenteditable, not CM6-backed.
const TITLE_SELECTOR = ".inline-title[contenteditable='true']";

// checkCallback-based Properties sample (feat/checkcallback-properties-sample):
// the FULL Ctrl-P/N set for the Properties panel — deliberately broader
// than Title's own B/F-only sample, to stress-test how complex
// checkCallback's own dispatch gets when one key has to route to many
// different target-element types (value-edit widget of several types,
// heading, Add-button, plain row) instead of just one. Ported from the
// archive Scope-push implementation's propertyMoveLineOrNoop and its
// own heading/Add-button escape handlers.
//
// Simplified relative to archive: propertyGoalX (the pixel-column
// round-trip that carries a goal column across the body<->Properties
// boundary) is NOT ported — that's an orthogonal body-editor/CM6
// integration concern, not part of the checkCallback-vs-Scope-push
// question this sample exists to test. Heading/Add-button escapes here
// land at a fixed position (title's end / body's line 0 ch 0) instead.
const PROPERTY_VALUE_EDIT_SELECTOR = '.metadata-input-longtext';
const PROPERTY_MULTISELECT_INPUT_SELECTOR = '.multi-select-input';
const PROPERTY_MULTISELECT_PILL_SELECTOR = '.multi-select-pill';
const PROPERTY_KEY_EDIT_SELECTOR = '.metadata-property-key-input';
// Checkbox deliberately excluded (no cursor concept); date/datetime are
// a confirmed platform wall on Obsidian pre-1.16 (no Selection API, and
// a synthetic Arrow-key dispatch doesn't trigger their native stepping
// either) — included here only so Ctrl-P/N still gets cleanly swallowed
// on them instead of falling through to the body editor underneath.
// Obsidian 1.16.0+ replaced that native <input type="date">/
// <input type="datetime-local"> with a segmented widget (one
// contenteditable span per year/month/day/hour/minute, class
// date-input-segment) -- both forms matched here since users are
// spread across Obsidian versions. (The new widget's own Selection API
// support is NOT currently exploited for real character movement here;
// it's still treated as the same no-op wall, matching pre-1.16 behavior
// -- see project_date_widget_segment_navigation_followup memory for the
// follow-up idea of actually using it.)
const PROPERTY_DATE_TYPE_SELECTOR =
	'input[type="date"], input[type="datetime-local"], .date-input-segment';
// feat/checkcallback-frontmatter-completion: every command that's
// meaningful on BOTH the text value-edit widget (contenteditable) and
// the name/key-edit input (plain <input>) — Home/End, Word left/right,
// Set-mark, Kill-line/region/Copy-region/Yank, Kill word, Delete char.
// Each handler branches internally on PROPERTY_KEY_EDIT_SELECTOR to
// pick the right implementation (propertyKeyXxx for the input,
// titleXxx reused as-is for the contenteditable) — same command set,
// two different underlying selection models.
//
// Also includes PROPERTY_MULTISELECT_INPUT_SELECTOR (the trailing,
// not-yet-committed chip in a tags/list/aliases field): confirmed a
// real gap found live (same category as the row/heading/Add-button fix
// below) — it's a contenteditable DIV just like PROPERTY_VALUE_EDIT_SELECTOR,
// so titleXxx already works on it mechanically. A single committed pill
// (PROPERTY_MULTISELECT_PILL_SELECTOR) has no "line"/"word"/"region"
// concept of its own text to operate on, nor do checkbox/date/row/
// heading/Add-button — none of these atoms get a text-editing cell in
// COMMAND_SURFACE_MATRIX for commands in this family.
// feat/native-widget-shift-arrow-auto-arm: the Selection-API-based
// subset of what used to be one PROPERTY_TEXT_LIKE_EDIT_SELECTOR (everything except
// PROPERTY_KEY_EDIT_SELECTOR, which is a plain <input> with no
// Selection API of its own — handled separately via selectionStart/
// selectionEnd/selectionDirection instead), plus TITLE_SELECTOR, which
// shares the exact same contenteditable + Selection API mechanism.
// Bases cell text reuses PROPERTY_VALUE_EDIT_SELECTOR/
// PROPERTY_MULTISELECT_INPUT_SELECTOR's own DOM classes already (see
// BASES_TABLE_CONTAINER_SELECTOR's own comment), so it's covered here
// for free.
const NATIVE_SELECTION_EXTEND_TARGET_SELECTOR = `${TITLE_SELECTOR}, ${PROPERTY_VALUE_EDIT_SELECTOR}, ${PROPERTY_MULTISELECT_INPUT_SELECTOR}`;
// checkbox/date/datetime/number — Ctrl-G is the ONE command that
// reaches these too (unlike Ctrl-PNBF above): there's no mark/Selection
// concept to clear there, just the native-Escape-dispatch exit.
const PROPERTY_HEADING_SELECTOR = '.metadata-properties-heading';
const PROPERTY_ADD_BUTTON_SELECTOR = '.metadata-add-button';
// Item-selection mode's own row container — native ArrowUp/Down already
// drives row-to-row navigation there with no handler needed at all, so
// checkCallback just has to get out of its way (return false) rather
// than Scope-push's own synthetic re-dispatch-and-self-collision-avoidance
// workaround (see buildPropertyRowScope's own bind() comment in the
// archive implementation for why THAT needed to exist at all).
const PROPERTY_ROW_SELECTOR = '.metadata-property';
// checkCallback-based Bases sample (feat/checkcallback-bases-sample):
// per the archive implementation's own re-verification memory, Bases
// table cells reuse the EXACT same DOM classes as the Properties panel
// for every value type (text/multi-select/date/etc.), so
// PROPERTY_CURSOR_LR_SELECTOR and friends already cover Bases cell
// editing for free — no new selector needed there. The ONE genuinely
// new target is this: a Bases table's own "cell selection mode" (Escape
// out of a cell's edit mode) keeps real DOM focus on this ONE shared
// container for the whole table, never on an individual cell — same
// "delegate to a native arrow-key dispatch" shape as
// PROPERTY_ROW_SELECTOR/HEADING/ADD_BUTTON/PILL above, so it's added to
// the same native-fallback branches rather than needing its own
// handler. Column header (property NAME) rename is a confirmed,
// deliberate non-goal — Bases renders it as a plain non-editable div
// with no PNBF concept at all, not something Ctrl-N/P/B/F could ever
// reach.
const BASES_TABLE_CONTAINER_SELECTOR = '.bases-table-container';
// Bases' other 3 view types (Cards/List/Kanban) -- confirmed via a fresh
// decompile that all 4 share the same `fc` base class but each wires its
// OWN container keydown listener separately: Table's own listens for
// Home/End/Page Up/Down/Arrows/Ctrl-Space/Shift-Space (the native
// shortcuts this plugin's evacuation mechanism delegates to elsewhere in
// this matrix); these 3 listen only for Ctrl-Z/Ctrl-Shift-Z (undo/redo),
// nothing else. Their containers get the exact same `tabIndex:0` direct-
// focus treatment as .bases-table-container (confirmed live), so every
// command below that reaches .bases-table-container can equally reach
// one of these -- but since nothing native is reserved here to delegate
// to, every cell for this surface is a plain claim-and-no-op/decline,
// never a real nativeKeyFallback/redispatchWithEvacuation target. Without
// this surface at all, a Key Upgrade pressed while focused on one of
// these 3 containers fell through to the generic `editor` fallback,
// reproducing the exact same host-note-cursor-corruption bug class
// cursor-top/bottom had on the table container before ITS OWN fix --
// confirmed live via a diagnostic for all 3 view types.
const BASES_NON_TABLE_CONTAINER_SELECTOR = '.bases-cards-container, .bases-list-container, .bases-kanban-container';
// fix/ctrl-g-suggester-popup-escape: Obsidian's own EditorSuggest/
// PopoverSuggest popups (the `[[` wikilink/tag/embed suggester, the
// slash-command menu, etc.) are appended to document.body as a sibling
// of the editor, not a DOM ancestor/descendant of it, and never steal
// focus away from the editor -- confirmed live and via decompiling
// app.asar (the shared base class adds this exact class to its popup
// element; Obsidian's own code elsewhere tests for an open suggester
// the same way, via `el.closest(".suggestion-container, .date-input-
// popup")`). So it can't be found via `.closest()` from the focused
// editor element -- a plain existence check in the active document is
// enough, and matches every suggester type (confirmed live for the
// wikilink suggester; also covers the Properties value suggester's own
// `.suggestion-container.mod-property-value`, though that one is
// already handled via quitRefocus on its own distinct surface types).
const SUGGESTION_CONTAINER_SELECTOR = '.suggestion-container';
// feat/checkcallback-frontmatter-completion / fix/property-multiselect-
// pill-command-fallthrough / fix/property-simple-type-command-
// fallthrough: three real gaps found live, one per atom (row/heading/
// Add-button/Bases-container, then the multiselect pill, then checkbox/
// date/datetime/number) — each one has no "line"/"word"/"region"/
// Selection-API concept of its own, so a text-structural command
// (Home/End, Word motion, Set-mark, Kill-line/word, Delete-char, Kill/
// Copy-region, Yank) silently fell through to the BODY editor's own
// current line/mark instead of doing nothing, until each was explicitly
// given a `true` (claim-and-no-op) cell in COMMAND_SURFACE_MATRIX
// instead (confirmed live via a throwaway diagnostic for the date-input
// case: Set-mark there armed markActive on the body underneath, before
// this fix).
//
// Word left/right, Kill word left/right, and Yank are the exceptions for
// the multiselect pill specifically — their own `propertyMultiPill` cell
// below runs a real handler instead of `true`. Word left/right:
// confirmed live that native Option-Left/Right moves to the previous/
// next pill (the same result cursor-left/right's own native-fallback
// dispatch already produces for plain Left/Right on a pill). Kill word
// left/right (feat/pill-kill-word-yank-roundtrip): native Option-
// Backspace deletes the pill outright (Option-Delete forward is a
// no-op) — this plugin's own version is deliberately symmetric instead
// (every other Kill word always kills something and pushes it to the
// kill-cache/clipboard), see propertyPillKillWord's own comment. Yank:
// the round-trip counterpart, appending a new pill at the list's own
// end — see propertyPillYank's own comment for why it's scoped to the
// pill only, not the composing input.

// feat/checkcallback-surface-matrix: every command above this point (and
// every one still to be ported) had its own hand-written checkCallback,
// independently re-deriving the same title/property/Bases branching shape
// -- confirmed live, reading through all of them, that this was genuinely
// repetitive, not just superficially similar. Below is a declarative
// replacement: one row per command in COMMAND_SURFACE_MATRIX, one column
// per atomic surface a focused element can actually be, dispatched by the
// single generic makeSurfaceCheckCallback below instead of 24 hand-rolled
// copies of the same shape.
//
// The 13 element-based surfaces are the ATOMS the existing composed
// selectors above (PROPERTY_TEXT_LIKE_EDIT_SELECTOR, PROPERTY_CURSOR_LR_
// SELECTOR, PROPERTY_ANY_ITEM_SELECTION_SELECTOR, etc.) are built from --
// confirmed via Obsidian's own extracted property-widget source that
// checkbox/number/date/datetime are four genuinely distinct DOM structures
// (`.metadata-input-checkbox`, `.metadata-input-number`, `.metadata-input-
// text.mod-date`, `.metadata-input-text.mod-datetime`), even though this
// plugin's own commands currently treat several of them identically --
// and that tags/aliases/multitext all share the exact same `.multi-select-
// input`/`.multi-select-pill` DOM classes regardless of Obsidian's own
// (different) internal type name for each, so they're deliberately NOT
// split further here. `editor` (the CM6 body fallback) is kept separate
// from the 13 DOM-selector-matched ones below: its own "is this
// applicable" check is "does an active MarkdownView have an editor",
// not a selector match against activeElement, and its handler needs the
// real `Editor` object, not an `HTMLElement`.
type ElementSurfaceId =
	| 'title' | 'propertyText' | 'propertyMultiInput' | 'propertyMultiPill'
	| 'propertyKey' | 'propertyCheckbox' | 'propertyNumber' | 'propertyDate'
	| 'propertyDatetime' | 'propertyHeading' | 'propertyAddButton' | 'propertyRow'
	| 'basesTableContainer' | 'basesNonTableContainer' | 'plainTextarea' | 'plainInput';

// HTMLInputElement and HTMLTextAreaElement expose the exact same
// selectionStart/End/Direction/value/setSelectionRange surface -- the
// propertyKeyXxx family below (originally written for the property NAME
// <input>) is generic over this shared shape, which is also what the
// `plainTextarea` matrix surface reuses it for.
type TextEditableElement = HTMLInputElement | HTMLTextAreaElement;

// `title` alone uses `.closest()` rather than `.matches()` -- confirmed
// via grep across every existing checkCallback that this asymmetry is
// already deliberate and consistent (every other selector is checked with
// plain `.matches()` against activeElement itself, never a `.closest()`
// walk), preserved here rather than normalized away.
const ELEMENT_SURFACE_DETECTORS: Record<ElementSurfaceId, (el: HTMLElement) => HTMLElement | null> = {
	title:               el => el.closest<HTMLElement>(TITLE_SELECTOR),
	propertyText:        el => el.matches(PROPERTY_VALUE_EDIT_SELECTOR) ? el : null,
	propertyMultiInput:  el => el.matches(PROPERTY_MULTISELECT_INPUT_SELECTOR) ? el : null,
	propertyMultiPill:   el => el.matches(PROPERTY_MULTISELECT_PILL_SELECTOR) ? el : null,
	propertyKey:         el => el.matches(PROPERTY_KEY_EDIT_SELECTOR) ? el : null,
	propertyCheckbox:    el => el.matches('input.metadata-input-checkbox') ? el : null,
	propertyNumber:      el => el.matches('input.metadata-input-number') ? el : null,
	// Obsidian 1.16.0+ replaced the native <input class="metadata-input-
	// text mod-date/mod-datetime"> with a segmented widget (.date-input-
	// segment spans, identical markup for date and datetime -- scoped by
	// the ancestor's own data-property-type so the two surfaces stay
	// distinct, matching every other Obsidian version's own behavior
	// here) -- both forms matched since users are spread across Obsidian
	// versions.
	propertyDate:        el => el.matches('input.metadata-input-text.mod-date, .metadata-property-value[data-property-type="date"] .date-input-segment') ? el : null,
	propertyDatetime:    el => el.matches('input.metadata-input-text.mod-datetime, .metadata-property-value[data-property-type="datetime"] .date-input-segment') ? el : null,
	propertyHeading:     el => el.matches(PROPERTY_HEADING_SELECTOR) ? el : null,
	propertyAddButton:   el => el.matches(PROPERTY_ADD_BUTTON_SELECTOR) ? el : null,
	propertyRow:         el => el.matches(PROPERTY_ROW_SELECTOR) ? el : null,
	basesTableContainer: el => el.matches(BASES_TABLE_CONTAINER_SELECTOR) ? el : null,
	basesNonTableContainer: el => el.matches(BASES_NON_TABLE_CONTAINER_SELECTOR) ? el : null,
	// Generic -- ANY plain <textarea>, not just Excalidraw's own
	// `textarea.excalidraw-wysiwyg`, so any third-party plugin's own
	// textarea widget gets the same Emacs commands for free. Confirmed
	// safe against Obsidian's own core textarea usages (rename-textarea,
	// copy-search-result-textarea, debug-textarea, file-recovery-text):
	// none of them lose anything by this, since once a bare/modified key
	// is bound to ANY command it's unconditionally swallowed app-wide
	// regardless of this matrix's own decision (see
	// project_key_upgrades_qsa_delegation_architecture memory) -- adding
	// textarea coverage only ever replaces "swallowed and nothing
	// happens" with "swallowed and UCH's own Emacs command runs," never
	// the other way around. Deliberately NOT narrowed to
	// `.excalidraw-wysiwyg` or any other plugin-specific class.
	plainTextarea:       el => el.tagName === 'TEXTAREA' ? el : null,
	// Generic -- ANY plain <input> whose type genuinely supports text
	// selection (selectionStart/End/setSelectionRange throw or return
	// null on the other types -- number/date/email/checkbox/etc. --
	// same reason propertyNumber/propertyDate/propertyCheckbox above are
	// their own narrow selectors rather than falling through to here).
	// password is EXCLUDED deliberately, unlike every other type here:
	// Kill/Copy region would put the password's own plaintext into the
	// shared kill-ring and the real OS clipboard, a real exposure this
	// plugin shouldn't cause even though the field's own native
	// behavior already allows manual copy -- erring toward not touching
	// password fields at all rather than relying on that symmetry.
	plainInput:          el => el.tagName === 'INPUT' && ['text', 'search', 'tel', 'url'].includes((el as HTMLInputElement).type) ? el : null,
};
const ELEMENT_SURFACE_IDS = Object.keys(ELEMENT_SURFACE_DETECTORS) as ElementSurfaceId[];

// A cell's value: `true` claims the key and does nothing (matches the
// original code's own "no meaning here; claim the key and do nothing"
// convention); `false` means this surface IS recognized but is
// deliberately NOT claimed here (falls through to native handling) --
// kept distinct from simply omitting the key so a reader can tell
// "considered and rejected" from "never considered," matching this
// codebase's own convention of documenting *why* a surface is left
// unclaimed (e.g. cursor-home's Bases branch) rather than leaving that
// reasoning implicit; a function claims the key and runs the handler.
type SurfaceCell<El = HTMLElement> = true | false | ((el: El) => void);
type CommandSurfaceRow = { [K in ElementSurfaceId]?: SurfaceCell } & {
	editor?: SurfaceCell<Editor>;
	// cursor-up/down/left/right's own unconditional top-of-function guard
	// (`if (this.suppressNativeArrowFallback) return false;`) -- short-
	// circuits every surface below, including title, so it can't be
	// expressed as a per-surface cell. Checked first, before any surface
	// detection, when present.
	preGuard?: () => boolean;
};

// Built once per plugin instance (see buildCommandSurfaceMatrix, called
// from onload) rather than as a bare module-level constant: every cell's
// handler closes over `this` to call the plugin's own methods (same
// pattern every pre-existing checkCallback already used), so the matrix
// itself has to live where `this` is available.
type CommandSurfaceMatrix = Partial<Record<string, CommandSurfaceRow>>;

// Replaces 24 independently hand-written checkCallbacks (and, once
// editorCallback-based commands are ported too, every remaining one) with
// a single generic dispatcher reading from the plugin's own
// commandSurfaceMatrix. Order among the 13 element surfaces never
// matters: they're mutually exclusive DOM element classes (an
// activeElement can match at most one), confirmed by their own
// underlying CSS selectors/widget implementations never overlapping.
// app.workspace.activeEditor is a manually-maintained cache -- each view
// sets it on its own focus()/onFileFocus() call, and it's only ever
// cleared on active-leaf-change (confirmed via Obsidian's own app.js:
// `Object.defineProperty(..., "activeEditor", { get() { return this.
// _activeEditor ?? this.getActiveViewOfType(MarkdownView) }, set(e) {
// if (!(e instanceof MarkdownView)) this._activeEditor = e } })`).
// Confirmed live this goes stale for a Canvas file-node specifically:
// clicking from one already-open node into a table cell inside it
// didn't reliably re-fire that node's own focus hook, leaving
// activeEditor pointing at a completely unrelated editor elsewhere in
// the app (inTableCell was true, but editor.cm.dom wasn't even inside
// the canvas node's own DOM). Walk up from the real DOM focus target
// instead -- EditorView.findFromDOM + editorInfoField have no caching
// layer, so they're always current. Falls through to the cached
// activeEditor only if DOM resolution finds nothing (e.g. focus isn't
// inside a CM6 editor's DOM at all).
// Canvas file-node embeds ("is-controlled") render their WHOLE content
// -- title included, not just the body -- inside a same-origin sandboxed
// <iframe>. Confirmed live: once ANYTHING inside that iframe has focus
// (body OR title), the outer document's own activeElement is the
// <iframe> tag itself the entire time, since focus inside an iframe
// never reports up through the host document's own activeElement chain
// (that's how iframes work generally, not Canvas-specific) -- closest()
// can't cross that boundary. Dive into contentDocument first and resume
// from ITS own activeElement, which is never stale (no caching layer).
function resolveFocusedElement(el: HTMLElement | null): HTMLElement | null {
	let node: HTMLElement | null = el;
	for (let guard = 0; node && node.tagName === 'IFRAME' && guard < 3; guard++) {
		let inner: HTMLElement | null = null;
		try {
			inner = (node as HTMLIFrameElement).contentDocument?.activeElement as HTMLElement | null;
		} catch {
			break;
		}
		if (!inner) break;
		node = inner;
	}
	return node;
}

function resolveFocusedEditor(plugin: universalCursorHotkeysPlugin, el: HTMLElement | null): Editor | undefined {
	let node: HTMLElement | null = resolveFocusedElement(el);
	for (let i = 0; node && i < 4; i++) {
		const cmRoot = node.closest<HTMLElement>('.cm-editor');
		if (!cmRoot) break;
		const view = EditorView.findFromDOM(cmRoot);
		const info = view?.state.field(editorInfoField, false);
		if (info?.editor) return info.editor;
		// This cm-editor has no editorInfoField (e.g. a bare, non-
		// Obsidian-managed CM6 instance) -- keep walking outward in case
		// it's nested inside another one, same shape as a table cell's
		// own inner EditorView nested in the outer note editor.
		node = cmRoot.parentElement;
	}
	return plugin.app.workspace.activeEditor?.editor;
}

// Title<->body boundary crossing (titleMoveLineOrEscapeToBody/
// escapeUpToTitle) needs "the body editor that goes with THIS title,"
// not "whatever's currently focused" -- resolveFocusedEditor's own
// activeElement-based walk doesn't apply here (the title element isn't
// itself inside a .cm-editor). For a Canvas file-node (no MarkdownView
// at all), title and body share the same iframe document with nothing
// else in it, so the lone .cm-editor there is unambiguous.
function findEditorInDocument(doc: Document): Editor | undefined {
	const cmRoot = doc.querySelector<HTMLElement>('.cm-editor');
	if (!cmRoot) return undefined;
	const view = EditorView.findFromDOM(cmRoot);
	return view?.state.field(editorInfoField, false)?.editor;
}

function makeSurfaceCheckCallback(plugin: universalCursorHotkeysPlugin, commandId: string) {
	return (checking: boolean): boolean => {
		const row = plugin.commandSurfaceMatrix[commandId];
		if (row?.preGuard && !row.preGuard()) return false;
		// Dive through a Canvas file-node's sandboxed iframe first -- a
		// raw activeDocument.activeElement only ever shows the <iframe>
		// tag itself while anything inside it (body OR title) has real
		// focus, so every surface detector below would otherwise never
		// match once focus is inside one of these cards.
		const el = resolveFocusedElement(activeDocument.activeElement as HTMLElement | null);
		if (row && el) {
			for (const id of ELEMENT_SURFACE_IDS) {
				const cell = row[id];
				if (cell === undefined) continue;
				const matched = ELEMENT_SURFACE_DETECTORS[id](el);
				if (!matched) continue;
				if (cell === false) return false;
				if (cell !== true && !checking) cell(matched);
				return true;
			}
		}
		if (row?.editor !== undefined) {
			const editor = resolveFocusedEditor(plugin, el);
			if (editor) {
				if (row.editor === false) return false;
				if (row.editor !== true && !checking) row.editor(editor);
				return true;
			}
		}
		return false;
	};
}

// Extend the Obsidian Editor interface to include the internal CodeMirror 6 instance (EditorView)
declare module "obsidian" {
	interface Editor {
		cm: EditorView;
		inTableCell: boolean;
		// Active CM view: the inner EditorView when inTableCell is true, otherwise editor.cm.
		activeCM: EditorView;
	}
}


// Minimal shape for Obsidian's private app.hotkeyManager — avoids an
// `any` cast (and the no-unsafe-* lint family it triggers) while still
// reaching this undocumented API. setHotkeys is read-modify-write only
// against in-memory state: confirmed via a direct decompile of
// Obsidian 1.16.0's own HotkeyManager that it never calls its own
// save() internally (3 lines: assign, flip `baked`, re-render the
// desktop menu bar) — only the Hotkeys settings tab's own UI handlers
// ever call save(), always as a separate, explicit statement. This is
// what makes redispatchWithEvacuation below safe to call on every
// matching keypress without ever touching hotkeys.json.
interface HotkeyManagerLike {
	getHotkeys(commandId: string): { modifiers: string[]; key: string }[] | undefined;
	setHotkeys(commandId: string, hotkeys: { modifiers: string[]; key: string }[]): void;
}

interface UniversalCursorHotkeysSettings {
	visualLineMovement: boolean;
	smartHomeStandard: boolean;
	smartHomeAdvanced: boolean;
	smartJoin: boolean;
	crossRowNavigation: boolean;
	// Double-click word selection, CJK-aware (Intl.Segmenter, same engine as
	// word-right/left and Vim w/b/e) — only intervenes when the click lands
	// on a Hiragana/Katakana/CJK-Ideograph character; every other case falls
	// through to CM6's own default. On by default: this corrects an
	// objectively broken native result (an entire unbroken CJK run selected
	// as one "word") rather than introducing an opinionated new behavior —
	// same category as Smart home (standard)/Visual line movement/Cross-row
	// navigation above, not Smart join (which stays opt-in precisely because
	// it makes a markdown-aware judgment call). Latin-only text is
	// unaffected either way.
	cjkDoubleClickWordSelect: boolean;
	// Gates isTableLineSourceMode()'s own return value — on by default
	// (preserves existing behavior). OFF disables Source Mode table-row
	// awareness entirely for every command that checks it (HOME/END, Select
	// all, Delete char, Transpose chars, Kill line, Kill word left/right,
	// Uppercase/Lowercase/Capitalize word, Kill region/Copy region, Yank,
	// and Vim's own tx/tX), so a table row in Source Mode behaves exactly
	// like any other line — e.g. HOME lands at the line's own literal ch=0
	// instead of stopping at cell content start. Live Preview is completely
	// unaffected either way (isTableLineSourceMode is only ever checked
	// alongside !isLivePreviewMode()).
	tableAwareSourceModeEditing: boolean;
	qsaDisplacedCommands: DisplacedCommand[];
	qsaIndividualVisible: boolean;
	// Every block under Hotkey settings is collapsible now (uniform ▶/▼
	// affordance signaling "this is a child of Hotkey settings"), but the
	// default open/closed state per block is unchanged from before that:
	// the 3 core command blocks and Displaced commands stay open by
	// default; Table structure/Table navigation stay closed (secondary,
	// supplementary sections not owned by this plugin).
	qsaCursorMovementVisible: boolean;
	qsaEditingVisible: boolean;
	qsaOtherHotkeysVisible: boolean;
	qsaTableStructureVisible: boolean;
	qsaTableNavVisible: boolean;
	qsaDisplacedVisible: boolean;
	// "Add cursor" block on the For everyone tab (settings.ts's
	// renderKeyUpgradesTabContent) — a real Obsidian command block (unlike
	// Key Upgrades above it), reusing the same QSA renderBlock machinery as
	// the macOS tab's own 3 core blocks. Open by default, same as those.
	qsaAddCursorVisible: boolean;
	vimHlSupport: boolean;
	vimJkSupport: boolean;
	vimJoinSupport: boolean;
	vimCaretSupport: boolean;
	vimWordSupport: boolean;
	vimGgSupport: boolean;
	vimDisplayLineSupport: boolean;
	vimEolSupport: boolean;
	// Bundles the leader-key table-structure commands (currently just
	// insert-row-below — more follow the same wiring later). Off by
	// default like every other Vim feature.
	vimTableStructureSupport: boolean;
	// Pure cursor movement (exit table, jump to adjacent cell) — see
	// vim-support.ts's own doc comment for how this differs from
	// vimTableStructureSupport above.
	vimTableNavigationSupport: boolean;
	// Leader key for table-structure/table-navigation commands. false
	// (default) = Space; true = backslash. Only has an effect once one of
	// those is on — a preference, not an on/off feature of its own.
	vimLeaderUseBackslash: boolean;
	// Always-visible 3-tab bar (settings.ts's renderQsaFrame) — this selects
	// which one is currently showing. 'general' = For everyone (no Vim/Emacs
	// knowledge needed), 'vim' = Vim mode, 'emacs' = macOS (Emacs) style.
	activeSettingsTab: 'general' | 'vim' | 'emacs';
	// Whether the settings tab has already auto-switched to the Vim tab, on
	// the theory that a Vim-mode user wants to land there first, in response
	// to Obsidian's own "Vim key bindings" core setting being on. Fires at
	// most once ever, so it never fights a user's own subsequent manual tab
	// choice.
	vimAutoExpandDone: boolean;
}

const DEFAULT_SETTINGS: UniversalCursorHotkeysSettings = {
	visualLineMovement: true,
	smartHomeStandard: true,
	smartHomeAdvanced: true,
	smartJoin: false,
	crossRowNavigation: true,
	cjkDoubleClickWordSelect: true,
	tableAwareSourceModeEditing: true,
	qsaDisplacedCommands: [],
	qsaIndividualVisible: false,
	qsaCursorMovementVisible: true,
	qsaEditingVisible: true,
	qsaOtherHotkeysVisible: true,
	qsaTableStructureVisible: false,
	qsaTableNavVisible: false,
	qsaDisplacedVisible: true,
	qsaAddCursorVisible: true,
	vimHlSupport: true,
	vimJkSupport: true,
	vimJoinSupport: true,
	vimCaretSupport: true,
	vimWordSupport: true,
	vimGgSupport: true,
	vimDisplayLineSupport: true,
	vimEolSupport: true,
	vimTableStructureSupport: false,
	vimTableNavigationSupport: false,
	vimLeaderUseBackslash: false,
	activeSettingsTab: 'general',
	vimAutoExpandDone: false,
};


export default class universalCursorHotkeysPlugin extends Plugin {

	settings: UniversalCursorHotkeysSettings;

	private readonly TABLE_DELIMITER_REGEX = /^\s*\|?[:\s]*?-+[:\s-]*\|[:\s-|]*$/;
	// Lines of margin above/below cursor for recenter-top-bottom top/bottom positions.
	private readonly RECENTER_TOP_BOTTOM_MARGIN_LINES = 2;

	vimSupport: VimSupport;

	private isKillChaining: boolean = false;
	private isDispatchingKill: boolean = false;
	// Goal column for Ctrl-P/N chains through the title/property value
	// widget's own wrapped visual lines — see titleMoveLine's own comment.
	private titleGoalX: number | null = null;
	// Goal column carried across a title<->body detour THROUGH the
	// Properties panel (heading/Add-button) — body-space pixels, same
	// convention CM6's own goalColumn uses, since both landing sides of
	// a Properties detour eventually need to seed or read it in that
	// space. titleGoalX/propertyGoalX are deliberately two separate
	// fields rather than one shared one: whichever side the cursor is
	// NOT currently on has no meaning for that side's own coordinate
	// space until actually converted at the point of crossing.
	private propertyGoalX: number | null = null;
	// Goal column for Ctrl-P/N through a plainTextarea's own logical
	// lines (plain character-offset-within-line, NOT a pixel X like
	// titleGoalX/propertyGoalX above -- there's no Selection API/
	// getClientRects() inside a <textarea> to measure a visual column
	// with, so this intentionally only tracks LOGICAL (\n-delimited)
	// lines for now, same simplification as plainTextareaLineBounds
	// below. Reset to null by every other plainTextarea-reachable
	// command, same invalidation shape as isKillChaining -- PLUS, see
	// _plainTextareaLastVerticalMove's own comment just below, an
	// unconditional invalidation on any OTHER caret move the
	// 'selectionchange' listener observes, since a bare ArrowLeft/Right
	// (no Key Upgrade exists for them yet) or a mouse click never runs
	// any of this plugin's own code at all to clear it the direct way.
	private plainTextareaGoalColumn: number | null = null;
	// What plainTextareaMoveLine itself most recently, intentionally set
	// the caret to -- confirmed live as a real bug without this: a bare
	// ArrowLeft/Right keypress (plain textarea surface has no Key Upgrade
	// for them, so it's handled 100% natively, never reaching
	// propertyKeyMoveChar's own plainTextareaGoalColumn = null) moves the
	// caret with NONE of this plugin's own code running at all, leaving
	// plainTextareaGoalColumn stale for the NEXT Ctrl-P/N. The
	// 'selectionchange' listener below (same technique already proven for
	// markActive's own "Rule C" -- a plain native arrow collapsing a
	// selection reaches Selection handling directly, with nothing else to
	// clear the mark) catches this after the fact: if the caret it
	// observes doesn't match what THIS field says was just intentionally
	// set, some other, uninstrumented action moved it, so the goal column
	// is stale and gets cleared. el is tracked alongside the caret so a
	// coincidental same-offset match on a DIFFERENT element can't false-
	// positive as "no change".
	private _plainTextareaLastVerticalMove: { el: HTMLTextAreaElement; caret: number } | null = null;
	private killCache: string = '';
	// Yank-pop (M-y, CM6 only for now -- title/property not yet
	// supported, see project_upcoming_tasks memory). killCache above
	// always mirrors killRing[0] (the most recent kill) and keeps every
	// existing kill call site untouched; killRing adds the OLDER
	// entries a yank-pop cycle can reach. Max length matches real
	// Emacs's own kill-ring-max default.
	private killRing: string[] = [];
	private static readonly KILL_RING_MAX = 120;
	// "M-y is only valid immediately after a yank or another M-y."
	// Originally tracked via CM6 state-OBJECT identity (any intervening
	// dispatch makes a new, immutable EditorState, so comparing by
	// reference was meant to be self-invalidating with no manual reset
	// needed) -- CONFIRMED LIVE BROKEN in a real vault: other installed
	// community plugins commonly react to ANY document change by
	// dispatching their OWN decoration/effect-only transaction right
	// after it, which still swaps in a new EditorState object even
	// though neither the document's own text nor the selection actually
	// changed again. Identity alone false-invalidated on the very first
	// M-y press, every time, whenever such a plugin is installed (this
	// project's own E2E vault has none, which is why the test suite
	// never caught this). Fixed to compare actual CONTENT (`docText`)
	// and SELECTION instead, the same way `yankPopDomState` below
	// already handles the DOM (title/property) case -- a decoration/
	// effect-only transaction from another plugin changes neither, so
	// it no longer false-trips this. ringIndex is which killRing entry
	// is currently showing; the next M-y press cycles to ringIndex+1.
	private yankPopState: { cm: EditorView; docText: string; selection: EditorSelection; ringIndex: number } | null = null;
	// DOM (contenteditable title/property-text, and plain property-key
	// <input>) counterpart of yankPopState above -- there's no immutable
	// state object to compare by identity here, so this snapshots the
	// focus position (Selection API node+offset for contenteditable,
	// selectionStart for the plain <input>) and the element's own
	// current text, right after the last yank/yank-pop dispatch. "M-y
	// still valid" means BOTH match the live DOM exactly: any edit
	// changes the text, any cursor move changes the offset, so either
	// kind of intervening action invalidates this the same
	// self-checking way yankPopState's state-identity check does for
	// CM6, confirmed live (see project_upcoming_tasks memory's
	// 2026-12-01 entry) that a plain execCommand('undo') chains
	// correctly here too, same as CM6's own undo().
	private yankPopDomState: { el: HTMLElement; focusNode: Node | null; focusOffset: number; text: string; ringIndex: number } | null = null;
	// Pill-specific counterpart (list/tags/aliases multiselect fields):
	// a committed pill isn't tracked by any undo stack at all (native
	// OR CM6), it's just this plugin's own propertyPillYank creating a
	// new DOM element via insertText+Enter on the composing input --
	// so there's no undo() to call. M-y instead removes the pill it
	// tracks via the same synthetic-Backspace-on-the-pill technique
	// propertyPillKillWord already uses (confirmed live this works
	// even without real DOM focus on that pill), then commits a fresh
	// one with the next ring entry the same way propertyPillYank does.
	// `input` is where focus actually lands right after a pill commit
	// (confirmed live, NOT the new pill itself) -- yank-pop's own
	// checkCallback needs this to route an input-focused M-y press here
	// instead of the generic title/property-text path.
	private yankPopPillState: { input: HTMLElement; pill: HTMLElement; ringIndex: number } | null = null;
	private _recenterStep = 0; // 0=center, 1=top, 2=bottom

	// Emacs-style Set-mark: session-only, not persisted to settings (real
	// Emacs's own mark is per-buffer, non-persistent too). The mark position
	// itself is never stored separately — it's just whichever range's
	// anchor is already sitting at the point Set mark was pressed; motion
	// commands extend the selection from there while this is true.
	private markActive: boolean = false;

	// feat/checkcallback-surface-matrix: built once by buildCommandSurfaceMatrix
	// (called from onload, before any addCommand), consulted by every
	// command's checkCallback via makeSurfaceCheckCallback above.
	commandSurfaceMatrix: CommandSurfaceMatrix = {};

	// feat/native-widget-shift-arrow-auto-arm: mirrors the body's own
	// CM6 updateListener auto-arm logic (mouse drag / Shift+Arrow arms
	// Set-mark automatically) for the title/property-value/composing-
	// input/Bases-cell contenteditable widgets and the property NAME
	// plain <input>, none of which carry CM6's own transaction tags to
	// detect "something else just extended a selection with the anchor
	// preserved." Tracked via the document-level 'selectionchange'
	// listener in registerWindowDomListeners instead: _isPointerDown
	// (set by a TRUSTED mousedown/mouseup only, standing in for CM6's
	// 'select.pointer' tag) drives an unconditional sync while a drag is
	// in progress (arms on a non-empty result, clears on a collapsed
	// one, exactly like the body's own pointer rule); otherwise, a
	// same-anchor comparison against the PREVIOUS selectionchange's own
	// anchor, ANDed with _isShiftKeyDown (set by a TRUSTED keydown/keyup
	// on the Shift key itself, standing in for CM6's own anchor-
	// preserved extend tag), arms the mark the same way a real
	// Shift+Arrow keypress does, never clears it.
	//
	// Confirmed live BEFORE settling on this shape that `isTrusted` on
	// the 'selectionchange' EVENT itself is useless for distinguishing
	// a real user action from a script-driven one: a plain diagnostic
	// comparing a programmatic Selection.setBaseAndExtent() call against
	// a real Shift+ArrowRight keypress logged `true` for BOTH — the
	// browser always dispatches 'selectionchange' as a trusted event
	// once ANY Selection mutation happens, regardless of what caused the
	// mutation. Confirmed via a real regression instead (titleRegion.
	// e2e.ts test (3), which sets up a selection via setBaseAndExtent at
	// the exact same anchor openNote's own initial collapsed cursor
	// placement left behind): without the _isShiftKeyDown gate, that
	// anchor coincidence alone false-armed the mark. Requiring a
	// genuinely-held Shift key closes this, since no test or real
	// script-driven Selection mutation holds a real physical Shift key
	// down while it runs.
	//
	// _nativeSelAnchorNode/_nativeSelAnchorOffset serve the Selection-
	// API widgets (title, property text value/composing input, Bases
	// cell text — all contenteditable); _nativeInputAnchor serves the
	// property NAME field's own plain <input>, which has no Selection
	// API but exposes the same anchor/focus split via
	// selectionStart/selectionEnd/selectionDirection.
	private _isPointerDown = false;
	private _isShiftKeyDown = false;
	private _nativeSelAnchorNode: Node | null = null;
	private _nativeSelAnchorOffset = 0;
	private _nativeInputAnchor: number | null = null;

	// Guards nativeKeyFallback's own synthetic dispatch against
	// re-entering this SAME checkCallback: a Key Upgrade can bind the exact
	// bare Arrow key this dispatch uses to the SAME cursor-up/down command
	// (e.g. the "Column-aware" Key Upgrade), and Obsidian's own Keymap
	// resolution intercepts a dispatched keydown identically to a real one
	// -- confirmed live this recurses into checkCallback with activeElement
	// unchanged (the real native row listener never gets a turn), and since
	// every nested call also unconditionally returns true, every level
	// calls preventDefault, so the dispatch never bubbles anywhere either.
	// Set true immediately before dispatching, checked at the top of the
	// item-selection-mode native-arrow branch: a re-entrant call returns
	// false instead of re-dispatching, letting Obsidian's Keymap resolution
	// treat THIS keydown as unclaimed and continue its own normal bubble
	// path to whatever native listener actually moves row focus.
	private suppressNativeArrowFallback: boolean = false;

	// Guards every editorCallback below against firing mid-IME-composition.
	// Confirmed live (2026-09-26): during active composition, CM6's own
	// `composing` flag stays true even once the IME itself stops consuming
	// further Ctrl+letter presses (e.g. after a few Ctrl-N/Ctrl-P candidate
	// cycles) and lets them reach Obsidian's command dispatcher instead —
	// so every one of this plugin's editor commands must no-op while either
	// the outer view or the focused table cell's inner view reports
	// composing, rather than only checking on entry.
	private isComposing(editor: Editor): boolean {
		return !!(editor.cm?.composing || editor.activeCM?.composing);
	}

	// feat/checkcallback-surface-matrix: one row per command, replacing
	// each one's own hand-written checkCallback. `ANY_ITEM_SELECTION_NOOP`
	// factors out the repeated "no meaning here; claim the key and do
	// nothing" group (PROPERTY_ANY_ITEM_SELECTION_SELECTOR's own 9 atoms)
	// that most commands below spread in as-is, overriding only the
	// specific cells that genuinely differ for that command -- matching
	// each command's own PRE-EXISTING behavior exactly, confirmed against
	// every one of its original checkCallback branches (including real
	// gaps like cursor-up/down/left/right never claiming checkbox/number/
	// a multiselect pill at all, left as a deliberate, faithful omission
	// here rather than "fixed" as part of this refactor).
	private buildCommandSurfaceMatrix(): CommandSurfaceMatrix {
		const ANY_ITEM_SELECTION_NOOP: CommandSurfaceRow = {
			propertyMultiPill: true, propertyRow: true, propertyHeading: true,
			propertyAddButton: true, basesTableContainer: true, basesNonTableContainer: true,
			propertyCheckbox: true, propertyNumber: true, propertyDate: true, propertyDatetime: true,
		};
		// keyboard-quit's own two repeated shapes (ANY_VALUE_WIDGET's own
		// internal branching, re-derived per atom since the original
		// branched WITHIN one selector match rather than across several).
		const quitRefocus = (el: HTMLElement) => {
			const basesContainer = el.closest<HTMLElement>(BASES_TABLE_CONTAINER_SELECTOR);
			if (basesContainer) basesContainer.focus();
			else el.closest<HTMLElement>(PROPERTY_ROW_SELECTOR)?.focus();
		};
		const quitTitleLikeThenRefocus = (el: HTMLElement) => { this.titleKeyboardQuit(el); quitRefocus(el); };
		const escapeRedispatch = (el: HTMLElement) =>
			el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		// keyboard-quit's plainTextarea/plainInput shape: unlike propertyText/
		// propertyKey (native bare Escape there needs 2 presses to fully
		// exit, so Ctrl-G's unconditional 1-press exit is a genuine
		// accelerant -- see project_property_ctrlg_always_exit_needs_
		// reexamination), a generic <textarea>/<input>'s own host widget
		// (e.g. Excalidraw) already exits in 1 press on bare Escape too, so
		// an unconditional escapeRedispatch here added no value over bare
		// Escape -- it only ever cost a step when a mark/region was still
		// active (confirmed live: Mod-A then Ctrl-G left the widget instead
		// of just deselecting). Two-stage instead, mirroring titleKeyboardQuit's
		// own "stay put" carve-out: clear mark/selection first, escalate to
		// escapeRedispatch only once a second Ctrl-G finds nothing left to
		// clear. markActive alone (no region yet, e.g. right after Set-mark
		// with no movement) must also count as "something to clear" -- same
		// as real Emacs, where C-g right after C-SPC cancels the pending
		// mark-set without leaving the buffer.
		const plainTextLikeKeyboardQuit = (el: TextEditableElement) => {
			const hadSomethingToClear = this.markActive || el.selectionStart !== el.selectionEnd;
			this.propertyKeyKeyboardQuit(el);
			if (!hadSomethingToClear) escapeRedispatch(el);
		};

		return {
			'cursor-home': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleMoveToLineBoundary(el, false),
				propertyText: el => this.titleMoveToLineBoundary(el, false),
				propertyMultiInput: el => this.titleMoveToLineBoundary(el, false),
				propertyKey: el => this.propertyKeyMoveToLineBoundary(el as HTMLInputElement, false),
				// Logical-line-only -- see plainTextareaLineBounds' own comment.
				plainTextarea: el => this.plainTextareaMoveToLineBoundary(el as HTMLTextAreaElement, false),
				// A plain <input> is always single-line -- same whole-
				// value jump as propertyKey above, not the multi-line
				// plainTextarea variant.
				plainInput: el => this.propertyKeyMoveToLineBoundary(el as HTMLInputElement, false),
				// Bases' cell-selection-mode bare Home/End ("jump to first/
				// last column") is a plain addEventListener('keydown', ...)
				// on .bases-table-container, not an Obsidian command. When
				// Ctrl-A triggered this with no bare-Home Key Upgrade active,
				// 'Home' is unclaimed and a plain redispatch reaches it
				// directly; when a bare-Home Key Upgrade IS also bound to
				// this command, that redispatch would just re-intercept
				// itself, so evacuate first (see redispatchWithEvacuation's
				// own comment). See tests/E2E.md's "Bases native-shortcut
				// collisions" section.
				basesTableContainer: el => { if (this.isKeyBoundToCommand('cursor-home', [], 'Home')) this.redispatchWithEvacuation('cursor-home', el); else this.nativeKeyFallback(el, 'Home'); },
				// See BASES_NON_TABLE_CONTAINER_SELECTOR's own comment -- no
				// native action exists to delegate to here, unlike the table.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.moveCursorHome(editor); },
			},
			'cursor-end': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleMoveToLineBoundary(el, true),
				propertyText: el => this.titleMoveToLineBoundary(el, true),
				propertyMultiInput: el => this.titleMoveToLineBoundary(el, true),
				propertyKey: el => this.propertyKeyMoveToLineBoundary(el as HTMLInputElement, true),
				plainTextarea: el => this.plainTextareaMoveToLineBoundary(el as HTMLTextAreaElement, true),
				plainInput: el => this.propertyKeyMoveToLineBoundary(el as HTMLInputElement, true),
				// See cursor-home's own identical basesTableContainer cell above.
				basesTableContainer: el => { if (this.isKeyBoundToCommand('cursor-end', [], 'End')) this.redispatchWithEvacuation('cursor-end', el); else this.nativeKeyFallback(el, 'End'); },
				// See cursor-home's own identical basesNonTableContainer cell above.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.moveCursorEnd(editor); },
			},
			'cursor-up': {
				preGuard: () => !this.suppressNativeArrowFallback,
				title: el => this.titleMoveLine(el, false),
				propertyText: el => this.propertyMoveLineOrNoop(el, false),
				propertyMultiInput: el => this.propertyMoveLineOrNoop(el, false),
				propertyKey: el => this.propertyMoveLineOrNoop(el, false),
				propertyDate: el => this.propertyMoveLineOrNoop(el, false),
				propertyDatetime: el => this.propertyMoveLineOrNoop(el, false),
				plainTextarea: el => this.plainTextareaMoveLine(el as HTMLTextAreaElement, false),
				plainInput: true, // always single-line -- no vertical concept, same as propertyKey/propertyDate above
				propertyHeading: el => this.propertyHeadingEscapeToTitle(el),
				// isKeyBoundToCommand guards against self-collision: if a Key
				// Upgrade binds this exact bare key to this exact command,
				// dispatching a synthetic ArrowUp would just re-intercept
				// itself instead of reaching Obsidian's own native
				// row-navigation listener -- move focus directly instead,
				// replicating what native would have done.
				propertyRow: el => { if (this.isKeyBoundToCommand('cursor-up', [], 'ArrowUp')) this.propertyRowMoveUp(el); else this.nativeKeyFallback(el, 'ArrowUp'); },
				propertyAddButton: el => { if (this.isKeyBoundToCommand('cursor-up', [], 'ArrowUp')) this.propertyRowMoveUp(el); else this.nativeKeyFallback(el, 'ArrowUp'); },
				// Same self-collision risk as propertyRow above, but Bases'
				// own active-cell state is private/internal with no public
				// API and no manual own-replica available -- unlike
				// propertyRow above, use evacuation (temporarily un-register
				// the colliding binding, redispatch, restore) to reach
				// Bases' real native listener instead of giving up.
				basesTableContainer: el => { if (this.isKeyBoundToCommand('cursor-up', [], 'ArrowUp')) this.redispatchWithEvacuation('cursor-up', el); else this.nativeKeyFallback(el, 'ArrowUp'); },
				// See cursor-home's own identical basesNonTableContainer cell above.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.moveCursorUp(editor); },
			},
			'cursor-down': {
				preGuard: () => !this.suppressNativeArrowFallback,
				title: el => this.titleMoveLineOrEscapeToBody(el),
				propertyText: el => this.propertyMoveLineOrNoop(el, true),
				propertyMultiInput: el => this.propertyMoveLineOrNoop(el, true),
				propertyKey: el => this.propertyMoveLineOrNoop(el, true),
				propertyDate: el => this.propertyMoveLineOrNoop(el, true),
				propertyDatetime: el => this.propertyMoveLineOrNoop(el, true),
				plainTextarea: el => this.plainTextareaMoveLine(el as HTMLTextAreaElement, true),
				plainInput: true, // see cursor-up's own identical cell above
				propertyHeading: el => this.propertyHeadingCtrlN(el),
				propertyAddButton: el => this.propertyAddButtonEscapeToBody(el),
				propertyRow: el => { if (this.isKeyBoundToCommand('cursor-down', [], 'ArrowDown')) this.propertyRowMoveDown(el); else this.nativeKeyFallback(el, 'ArrowDown'); },
				// See cursor-up's own identical basesTableContainer cell above.
				basesTableContainer: el => { if (this.isKeyBoundToCommand('cursor-down', [], 'ArrowDown')) this.redispatchWithEvacuation('cursor-down', el); else this.nativeKeyFallback(el, 'ArrowDown'); },
				// See cursor-home's own identical basesNonTableContainer cell above.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.moveCursorDown(editor); },
			},
			'cursor-left': {
				preGuard: () => !this.suppressNativeArrowFallback,
				title: el => this.titleMoveChar(el, false),
				propertyText: el => this.propertyMoveCharOrNoop(el, false),
				propertyMultiInput: el => this.propertyMoveCharOrNoop(el, false),
				propertyDate: el => this.propertyMoveCharOrNoop(el, false),
				propertyDatetime: el => this.propertyMoveCharOrNoop(el, false),
				propertyKey: el => this.propertyKeyMoveChar(el as HTMLInputElement, false),
				propertyHeading: el => this.nativeKeyFallback(el, 'ArrowLeft'),
				propertyRow: el => this.nativeKeyFallback(el, 'ArrowLeft'),
				propertyAddButton: el => this.nativeKeyFallback(el, 'ArrowLeft'),
				propertyMultiPill: el => this.nativeKeyFallback(el, 'ArrowLeft'),
				// Unlike cursor-up/down's basesTableContainer cell, this one
				// was never guarded against self-collision at all -- a bare
				// Key Upgrade on ArrowLeft would have silently done nothing
				// here before. Same evacuation fallback as cursor-up/down.
				basesTableContainer: el => { if (this.isKeyBoundToCommand('cursor-left', [], 'ArrowLeft')) this.redispatchWithEvacuation('cursor-left', el); else this.nativeKeyFallback(el, 'ArrowLeft'); },
				// See cursor-home's own identical basesNonTableContainer cell above.
				basesNonTableContainer: false,
				// Pure caret-index arithmetic (clamped to [0, el.value.length])
				// -- unlike Home/End or cursor-up/down, char movement has no
				// "which line" ambiguity: crossing a \n is just crossing one
				// more index, exactly matching real Emacs Ctrl-F/B's own
				// end-of-line-wraps-to-next-line behavior. Safe to reuse
				// as-is for a genuinely multi-line <textarea>.
				plainTextarea: el => this.propertyKeyMoveChar(el as HTMLTextAreaElement, false),
				plainInput: el => this.propertyKeyMoveChar(el as HTMLInputElement, false),
				editor: editor => { if (this.isComposing(editor)) return; this.moveCursorLeft(editor); },
			},
			'cursor-right': {
				preGuard: () => !this.suppressNativeArrowFallback,
				title: el => this.titleMoveChar(el, true),
				propertyText: el => this.propertyMoveCharOrNoop(el, true),
				propertyMultiInput: el => this.propertyMoveCharOrNoop(el, true),
				propertyDate: el => this.propertyMoveCharOrNoop(el, true),
				propertyDatetime: el => this.propertyMoveCharOrNoop(el, true),
				propertyKey: el => this.propertyKeyMoveChar(el as HTMLInputElement, true),
				propertyHeading: el => this.nativeKeyFallback(el, 'ArrowRight'),
				propertyRow: el => this.nativeKeyFallback(el, 'ArrowRight'),
				propertyAddButton: el => this.nativeKeyFallback(el, 'ArrowRight'),
				propertyMultiPill: el => this.nativeKeyFallback(el, 'ArrowRight'),
				// See cursor-left's own identical basesTableContainer cell above.
				basesTableContainer: el => { if (this.isKeyBoundToCommand('cursor-right', [], 'ArrowRight')) this.redispatchWithEvacuation('cursor-right', el); else this.nativeKeyFallback(el, 'ArrowRight'); },
				// See cursor-home's own identical basesNonTableContainer cell above.
				basesNonTableContainer: false,
				// See cursor-left's own identical comment above.
				plainTextarea: el => this.propertyKeyMoveChar(el as HTMLTextAreaElement, true),
				plainInput: el => this.propertyKeyMoveChar(el as HTMLInputElement, true),
				editor: editor => { if (this.isComposing(editor)) return; this.moveCursorRight(editor); },
			},
			// Bases' own cell-selection-mode handler gates on bare keys only
			// (`!event.metaKey&&!event.ctrlKey`, confirmed via app.js) --
			// cursor-top/bottom's own Key Upgrade keys (Meta+Arrow on mac,
			// Ctrl+Home/End on Windows) never match that gate, so there is
			// no native Bases action to delegate to here at all (unlike
			// Page-Up/Down/Home/End/Arrow above). Without a
			// basesTableContainer cell at all, this row fell through to the
			// generic `editor` fallback -- confirmed live that
			// resolveFocusedEditor's own `app.workspace.activeEditor`
			// fallback resolves to the HOST note's editor when Bases is
			// embedded (`![[some.base]]`), moving the host's cursor to the
			// buffer edge while the user is visibly focused on the Bases
			// table -- the same host-corruption bug class Page-Up/Down had
			// before its own fix. `false` here only stops that corruption;
			// it does not (and cannot) restore any native Bases behavior.
			'cursor-top': {
				basesTableContainer: false,
				// See BASES_NON_TABLE_CONTAINER_SELECTOR's own comment -- same
				// host-corruption class, same fix, on Bases' other 3 views.
				basesNonTableContainer: false,
				// titleMoveToBoundary is title's own whole-value equivalent
				// (NOT titleMoveToLineBoundary -- that one's visual-line
				// escalation is Home/End-only, see its own comment).
				// propertyKeyMoveToLineBoundary already operates on the WHOLE
				// value (el.value.length/0), not on any per-line concept --
				// exactly "jump to buffer start/end" for a plainTextarea too,
				// crossing any embedded newlines (see that function's own
				// comment). For plainInput this coincides with cursor-home,
				// same as propertyKey/plainInput's own cursor-home cell
				// above -- harmless, wired for consistency.
				title: el => this.titleMoveToBoundary(el, false),
				propertyText: el => this.titleMoveToBoundary(el, false),
				propertyMultiInput: el => this.titleMoveToBoundary(el, false),
				propertyKey: el => this.propertyKeyMoveToLineBoundary(el as HTMLInputElement, false),
				plainTextarea: el => this.propertyKeyMoveToLineBoundary(el as HTMLTextAreaElement, false),
				plainInput: el => this.propertyKeyMoveToLineBoundary(el as HTMLInputElement, false),
				editor: editor => { if (this.isComposing(editor)) return; this.jumpToBufferEdge(editor, false); },
			},
			'cursor-bottom': {
				// See cursor-top's own identical basesTableContainer/
				// basesNonTableContainer cells above.
				basesTableContainer: false,
				basesNonTableContainer: false,
				// See cursor-top's own identical title/propertyText/
				// propertyMultiInput/propertyKey/plainTextarea/plainInput
				// cells above.
				title: el => this.titleMoveToBoundary(el, true),
				propertyText: el => this.titleMoveToBoundary(el, true),
				propertyMultiInput: el => this.titleMoveToBoundary(el, true),
				propertyKey: el => this.propertyKeyMoveToLineBoundary(el as HTMLInputElement, true),
				plainTextarea: el => this.propertyKeyMoveToLineBoundary(el as HTMLTextAreaElement, true),
				plainInput: el => this.propertyKeyMoveToLineBoundary(el as HTMLInputElement, true),
				editor: editor => { if (this.isComposing(editor)) return; this.jumpToBufferEdge(editor, true); },
			},
			'word-right': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleMoveWord(el, true),
				propertyText: el => this.propertyMoveWordOrEscapeToPill(el, true),
				propertyMultiInput: el => this.propertyMoveWordOrEscapeToPill(el, true),
				propertyKey: el => this.propertyKeyMoveWord(el as HTMLInputElement, true),
				propertyMultiPill: el => this.nativeKeyFallback(el, 'ArrowRight'),
				plainTextarea: el => this.propertyKeyMoveWord(el as HTMLTextAreaElement, true),
				plainInput: el => this.propertyKeyMoveWord(el as HTMLInputElement, true),
				editor: editor => { if (this.isComposing(editor)) return; this.moveCursorWord(editor, true); },
			},
			'word-left': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleMoveWord(el, false),
				propertyText: el => this.propertyMoveWordOrEscapeToPill(el, false),
				propertyMultiInput: el => this.propertyMoveWordOrEscapeToPill(el, false),
				propertyKey: el => this.propertyKeyMoveWord(el as HTMLInputElement, false),
				propertyMultiPill: el => this.nativeKeyFallback(el, 'ArrowLeft'),
				plainTextarea: el => this.propertyKeyMoveWord(el as HTMLTextAreaElement, false),
				plainInput: el => this.propertyKeyMoveWord(el as HTMLInputElement, false),
				editor: editor => { if (this.isComposing(editor)) return; this.moveCursorWord(editor, false); },
			},
			'select-all': {
				title: el => this.titleSelectAll(el),
				propertyText: el => this.titleSelectAll(el),
				propertyMultiInput: el => this.titleSelectAll(el),
				propertyKey: el => this.propertyKeySelectAll(el as HTMLInputElement),
				plainTextarea: el => this.propertyKeySelectAll(el as HTMLTextAreaElement),
				plainInput: el => this.propertyKeySelectAll(el as HTMLInputElement),
				editor: editor => { if (this.isComposing(editor)) return; this.selectAll(editor); },
			},
			'delete-char': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleDeleteChar(el),
				propertyText: el => this.titleDeleteChar(el),
				propertyMultiInput: el => this.titleDeleteChar(el),
				propertyKey: el => this.propertyKeyDeleteChar(el as HTMLInputElement),
				plainTextarea: el => this.propertyKeyDeleteChar(el as HTMLTextAreaElement),
				plainInput: el => this.propertyKeyDeleteChar(el as HTMLInputElement),
				editor: editor => { if (this.isComposing(editor)) return; this.deleteChar(editor); },
			},
			'transpose-chars': {
				// titleTransposeChars is a separate, contenteditable-Selection-
				// based implementation (see its own comment) -- the flat-text
				// assumption titleKillLine/titleKillWord already rely on.
				title: el => this.titleTransposeChars(el),
				propertyText: el => this.titleTransposeChars(el),
				propertyMultiInput: el => this.titleTransposeChars(el),
				propertyKey: el => this.propertyKeyTransposeChars(el as HTMLInputElement),
				// See propertyKeyTransposeChars's own comment for why this is
				// a brand-new implementation, not a reuse of transposeChars
				// above -- one shared function works for both surfaces here,
				// same as propertyKeySelectAll above (a plainInput's lack of
				// any \n just makes plainTextareaLineBounds return the whole
				// value as "the line", same as the CM6 version's own single-
				// line case).
				plainTextarea: el => this.propertyKeyTransposeChars(el as HTMLTextAreaElement),
				plainInput: el => this.propertyKeyTransposeChars(el as HTMLInputElement),
				editor: editor => { if (this.isComposing(editor)) return; this.transposeChars(editor); },
			},
			'undo': {
				title: el => this.titleUndo(el, false),
				propertyText: el => this.titleUndo(el, false),
				propertyMultiInput: el => this.titleUndo(el, false),
				propertyKey: el => this.titleUndo(el, false),
				plainTextarea: el => this.titleUndo(el, false),
				plainInput: el => this.titleUndo(el, false),
				editor: editor => {
					if (this.isComposing(editor)) return;
					this.markActive = false;
					editor.undo();
					this.collapseActiveSelectionToHead(editor);
				},
			},
			'redo': {
				title: el => this.titleUndo(el, true),
				propertyText: el => this.titleUndo(el, true),
				propertyMultiInput: el => this.titleUndo(el, true),
				propertyKey: el => this.titleUndo(el, true),
				plainTextarea: el => this.titleUndo(el, true),
				plainInput: el => this.titleUndo(el, true),
				editor: editor => {
					if (this.isComposing(editor)) return;
					this.markActive = false;
					editor.redo();
					this.collapseActiveSelectionToHead(editor);
				},
			},
			'table-cell-left': {
				editor: editor => { if (this.isComposing(editor)) return; this.markActive = false; if (editor.inTableCell) jumpAdjacentCell(editor, this, 'h'); },
			},
			'table-cell-right': {
				editor: editor => { if (this.isComposing(editor)) return; this.markActive = false; if (editor.inTableCell) jumpAdjacentCell(editor, this, 'l'); },
			},
			'table-cell-down': {
				editor: editor => { if (this.isComposing(editor)) return; this.markActive = false; if (editor.inTableCell) jumpAdjacentCell(editor, this, 'j'); },
			},
			'table-cell-up': {
				editor: editor => { if (this.isComposing(editor)) return; this.markActive = false; if (editor.inTableCell) jumpAdjacentCell(editor, this, 'k'); },
			},
			'table-exit-down': {
				editor: editor => {
					if (this.isComposing(editor)) return;
					this.markActive = false;
					const inSourceTable = this.isSourceModeTableLine(editor, editor.getLine(editor.getCursor().line));
					if (editor.inTableCell || inSourceTable) exitTable(editor, this, true);
				},
			},
			'table-exit-up': {
				editor: editor => {
					if (this.isComposing(editor)) return;
					this.markActive = false;
					const inSourceTable = this.isSourceModeTableLine(editor, editor.getLine(editor.getCursor().line));
					if (editor.inTableCell || inSourceTable) exitTable(editor, this, false);
				},
			},
			'kill-region': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleKillRegion(el),
				propertyText: el => this.titleKillRegion(el),
				propertyMultiInput: el => this.titleKillRegion(el),
				propertyKey: el => this.propertyKeyKillRegion(el as HTMLInputElement),
				plainTextarea: el => this.propertyKeyKillRegion(el as HTMLTextAreaElement),
				plainInput: el => this.propertyKeyKillRegion(el as HTMLInputElement),
				editor: editor => { if (this.isComposing(editor)) return; this.killRegion(editor); },
			},
			'copy-region': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleCopyRegion(el),
				propertyText: el => this.titleCopyRegion(el),
				propertyMultiInput: el => this.titleCopyRegion(el),
				propertyKey: el => this.propertyKeyCopyRegion(el as HTMLInputElement),
				plainTextarea: el => this.propertyKeyCopyRegion(el as HTMLTextAreaElement),
				plainInput: el => this.propertyKeyCopyRegion(el as HTMLInputElement),
				editor: editor => { if (this.isComposing(editor)) return; this.copyRegion(editor); },
			},
			'kill-line': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleKillLine(el),
				propertyText: el => this.titleKillLine(el),
				propertyMultiInput: el => this.titleKillLine(el),
				propertyKey: el => this.propertyKeyKillLine(el as HTMLInputElement),
				// plainTextareaKillLine, NOT propertyKeyKillLine -- a
				// genuinely multi-line <textarea> (e.g. Excalidraw's own
				// text widget) needs its own logical-line-aware kill, or
				// Ctrl-K deletes every following line too. See that
				// function's own comment for the fix history (confirmed
				// live as a real bug, not just a theoretical gap).
				plainTextarea: el => this.plainTextareaKillLine(el as HTMLTextAreaElement),
				plainInput: el => this.propertyKeyKillLine(el as HTMLInputElement),
				editor: editor => { if (this.isComposing(editor)) return; this.killLine(editor); },
			},
			'kill-word-left': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleKillWord(el, false),
				propertyText: el => this.titleKillWord(el, false),
				propertyMultiInput: el => this.titleKillWord(el, false),
				propertyKey: el => this.propertyKeyKillWord(el as HTMLInputElement, false),
				propertyMultiPill: el => this.propertyPillKillWord(el, false),
				plainTextarea: el => this.propertyKeyKillWord(el as HTMLTextAreaElement, false),
				plainInput: el => this.propertyKeyKillWord(el as HTMLInputElement, false),
				editor: editor => { if (this.isComposing(editor)) return; this.killWord(editor, false); },
			},
			'kill-word-right': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleKillWord(el, true),
				propertyText: el => this.titleKillWord(el, true),
				propertyMultiInput: el => this.titleKillWord(el, true),
				propertyKey: el => this.propertyKeyKillWord(el as HTMLInputElement, true),
				propertyMultiPill: el => this.propertyPillKillWord(el, true),
				plainTextarea: el => this.propertyKeyKillWord(el as HTMLTextAreaElement, true),
				plainInput: el => this.propertyKeyKillWord(el as HTMLInputElement, true),
				editor: editor => { if (this.isComposing(editor)) return; this.killWord(editor, true); },
			},
			'uppercase-word': {
				// titleTransformWord is a separate, contenteditable-Selection-
				// based implementation (see its own comment), one shared
				// function serving all 3 commands here same as
				// propertyKeyTransformWord does below.
				title: el => this.titleTransformWord(el, s => s.toUpperCase()),
				propertyText: el => this.titleTransformWord(el, s => s.toUpperCase()),
				propertyMultiInput: el => this.titleTransformWord(el, s => s.toUpperCase()),
				propertyKey: el => this.propertyKeyTransformWord(el as HTMLInputElement, s => s.toUpperCase()),
				// See propertyKeyTransformWord's own comment for why this is a
				// brand-new implementation, not a reuse of transformWord above.
				plainTextarea: el => this.propertyKeyTransformWord(el as HTMLTextAreaElement, s => s.toUpperCase()),
				plainInput: el => this.propertyKeyTransformWord(el as HTMLInputElement, s => s.toUpperCase()),
				editor: editor => { if (this.isComposing(editor)) return; this.transformWord(editor, s => s.toUpperCase()); },
			},
			'lowercase-word': {
				// See uppercase-word's own identical title/propertyText/
				// propertyMultiInput/propertyKey/plainTextarea/plainInput
				// cells above.
				title: el => this.titleTransformWord(el, s => s.toLowerCase()),
				propertyText: el => this.titleTransformWord(el, s => s.toLowerCase()),
				propertyMultiInput: el => this.titleTransformWord(el, s => s.toLowerCase()),
				propertyKey: el => this.propertyKeyTransformWord(el as HTMLInputElement, s => s.toLowerCase()),
				plainTextarea: el => this.propertyKeyTransformWord(el as HTMLTextAreaElement, s => s.toLowerCase()),
				plainInput: el => this.propertyKeyTransformWord(el as HTMLInputElement, s => s.toLowerCase()),
				editor: editor => { if (this.isComposing(editor)) return; this.transformWord(editor, s => s.toLowerCase()); },
			},
			'capitalize-word': {
				// See uppercase-word's own identical title/propertyText/
				// propertyMultiInput/propertyKey/plainTextarea/plainInput
				// cells above.
				title: el => this.titleTransformWord(el, s => universalCursorHotkeysPlugin.capitalizeText(s)),
				propertyText: el => this.titleTransformWord(el, s => universalCursorHotkeysPlugin.capitalizeText(s)),
				propertyMultiInput: el => this.titleTransformWord(el, s => universalCursorHotkeysPlugin.capitalizeText(s)),
				propertyKey: el => this.propertyKeyTransformWord(el as HTMLInputElement, s => universalCursorHotkeysPlugin.capitalizeText(s)),
				plainTextarea: el => this.propertyKeyTransformWord(el as HTMLTextAreaElement, s => universalCursorHotkeysPlugin.capitalizeText(s)),
				plainInput: el => this.propertyKeyTransformWord(el as HTMLInputElement, s => universalCursorHotkeysPlugin.capitalizeText(s)),
				editor: editor => { if (this.isComposing(editor)) return; this.transformWord(editor, s => universalCursorHotkeysPlugin.capitalizeText(s)); },
			},
			'yank': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => void this.titleYank(el),
				propertyText: el => void this.titleYank(el),
				propertyMultiInput: el => void this.titleYank(el),
				propertyKey: el => void this.propertyKeyYank(el as HTMLInputElement),
				propertyMultiPill: el => void this.propertyPillYank(el),
				plainTextarea: el => void this.propertyKeyYank(el as HTMLTextAreaElement, false),
				// Default stripNewlines=true -- a plain <input> is single-line,
				// same reason propertyKey above doesn't pass false either.
				plainInput: el => void this.propertyKeyYank(el as HTMLInputElement),
				editor: editor => { if (this.isComposing(editor)) return; void this.yank(editor); },
			},
			'yank-pop': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleYankPop(el),
				propertyText: el => this.titleYankPop(el),
				// A pill-yank's own commit always leaves focus on the
				// composing input, never the new pill itself (confirmed live)
				// -- route there instead of the generic titleYankPop whenever
				// THIS input is the one a pill Yank-pop chain is still
				// pending for.
				propertyMultiInput: el => {
					if (this.yankPopPillState?.input === el) this.propertyPillYankPop(el);
					else this.titleYankPop(el);
				},
				propertyKey: el => this.propertyKeyYankPop(el as HTMLInputElement),
				// Default stripNewlines=true -- a plain <input> is single-line,
				// same reason the 'yank' cell above doesn't pass false either.
				plainTextarea: el => this.propertyKeyYankPop(el as HTMLTextAreaElement, false),
				plainInput: el => this.propertyKeyYankPop(el as HTMLInputElement),
				// A pill ITSELF is never the active element right after a
				// pill-yank (see propertyMultiInput's own comment above) --
				// nothing to continue here, unlike ANY_ITEM_SELECTION_NOOP's
				// default claim-and-noop for a pill.
				propertyMultiPill: false,
				editor: editor => { if (this.isComposing(editor)) return; this.yankPop(editor); },
			},
			// Bases' cell-selection-mode bare Page Up/Down ("scroll the
			// table") is a plain addEventListener('keydown', ...) on
			// .bases-table-container. Unlike cursor-up/down/left/right/home/
			// end, this command has no separate QSA-style alias distinct
			// from whatever physical key is bound to it -- that binding IS
			// the native key Bases is already watching for, so it's always
			// self-colliding whenever this cell is reached at all.
			// redispatchWithEvacuation handles this directly, with no
			// isKeyBoundToCommand check needed first. See tests/E2E.md's
			// "Bases native-shortcut collisions" section.
			'page-down': {
				...ANY_ITEM_SELECTION_NOOP,
				title: true,
				propertyText: true,
				propertyMultiInput: true,
				propertyKey: true,
				basesTableContainer: el => this.redispatchWithEvacuation('page-down', el),
				// See BASES_NON_TABLE_CONTAINER_SELECTOR's own comment -- no
				// native action exists to delegate to here, unlike the table.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.pageDown(editor); },
			},
			'page-up': {
				...ANY_ITEM_SELECTION_NOOP,
				title: true,
				propertyText: true,
				propertyMultiInput: true,
				propertyKey: true,
				// See page-down's own identical basesTableContainer cell above.
				basesTableContainer: el => this.redispatchWithEvacuation('page-up', el),
				// See page-down's own identical basesNonTableContainer cell above.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.pageUp(editor); },
			},
			'recenter': {
				propertyText: el => this.recenterPropertyPanel(el),
				propertyMultiInput: el => this.recenterPropertyPanel(el),
				propertyMultiPill: el => this.recenterPropertyPanel(el),
				propertyKey: el => this.recenterPropertyPanel(el),
				propertyCheckbox: el => this.recenterPropertyPanel(el),
				propertyNumber: el => this.recenterPropertyPanel(el),
				propertyDate: el => this.recenterPropertyPanel(el),
				propertyDatetime: el => this.recenterPropertyPanel(el),
				propertyRow: el => this.recenterPropertyPanel(el),
				propertyHeading: el => this.recenterPropertyPanel(el),
				propertyAddButton: el => this.recenterPropertyPanel(el),
				basesTableContainer: el => this.recenterPropertyPanel(el),
				// recenterPropertyPanel's own .closest(BASES_TABLE_CONTAINER_
				// SELECTOR) check never matches Cards/List/Kanban, so reusing
				// it here would just fall into its OWN generic-editor
				// fallback -- the same host-corruption class this surface
				// exists to stop. No real recenter target exists on these 3
				// views anyway (no scroll concept has been confirmed for
				// them), so decline rather than guess.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.recenter(editor); },
			},
			'recenter-top-bottom': {
				propertyText: el => this.recenterTopBottomPropertyPanel(el),
				propertyMultiInput: el => this.recenterTopBottomPropertyPanel(el),
				propertyMultiPill: el => this.recenterTopBottomPropertyPanel(el),
				propertyKey: el => this.recenterTopBottomPropertyPanel(el),
				propertyCheckbox: el => this.recenterTopBottomPropertyPanel(el),
				propertyNumber: el => this.recenterTopBottomPropertyPanel(el),
				propertyDate: el => this.recenterTopBottomPropertyPanel(el),
				propertyDatetime: el => this.recenterTopBottomPropertyPanel(el),
				propertyRow: el => this.recenterTopBottomPropertyPanel(el),
				propertyHeading: el => this.recenterTopBottomPropertyPanel(el),
				propertyAddButton: el => this.recenterTopBottomPropertyPanel(el),
				basesTableContainer: el => this.recenterTopBottomPropertyPanel(el),
				// See recenter's own identical basesNonTableContainer cell above.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.recenterTopBottom(editor); },
			},
			'set-mark': {
				...ANY_ITEM_SELECTION_NOOP,
				title: el => this.titleSetMark(el),
				propertyText: el => this.titleSetMark(el),
				propertyMultiInput: el => this.titleSetMark(el),
				propertyKey: el => this.propertyKeySetMark(el as HTMLInputElement),
				plainTextarea: el => this.propertyKeySetMark(el as HTMLTextAreaElement),
				plainInput: el => this.propertyKeySetMark(el as HTMLInputElement),
				// Bases' cell-selection-mode Ctrl-Space ("select column") is
				// NOT an Obsidian command at all -- a plain addEventListener
				// ('keydown', ...) on .bases-table-container, gated on the
				// REAL event's own defaultPrevented. A redispatched event
				// starts with defaultPrevented:false, so this still reaches
				// Bases' own listener correctly. Same self-collision shape
				// as page-up/page-down above (no QSA-distinct alias --
				// Ctrl-Space IS the native key Bases is watching for) --
				// redispatchWithEvacuation needs no isKeyBoundToCommand
				// check first, same reasoning. basesSetMarkSelectColumn.e2e.ts's
				// own 2 failures were this bug, not flakiness -- see
				// project_key_upgrades_qsa_delegation_architecture memory.
				basesTableContainer: el => this.redispatchWithEvacuation('set-mark', el),
				// See BASES_NON_TABLE_CONTAINER_SELECTOR's own comment -- Ctrl-
				// Space has no equivalent listener on Cards/List/Kanban.
				basesNonTableContainer: false,
				editor: editor => { if (this.isComposing(editor)) return; this.setMark(editor); },
			},
			// quitRefocus (focus the Bases container or the closest property
			// row directly) replaces an earlier assumption that a synthetic
			// Escape dispatch reaches each widget's own native exit --
			// re-confirmed live this is wrong whenever that widget's own
			// "previously used values" suggester is genuinely open (its own
			// native Scope claims Escape first, same mechanism documented in
			// project_checkcallback_property_suggester_ctrl_np_swallowed
			// memory): focusing the row directly sidesteps the suggester's
			// own Escape-staging entirely, confirmed live to both exit to
			// item-selection mode AND cleanly close a still-open suggester.
			'keyboard-quit': {
				title: el => this.titleKeyboardQuit(el),
				propertyText: quitTitleLikeThenRefocus,
				propertyMultiInput: quitTitleLikeThenRefocus,
				propertyMultiPill: quitTitleLikeThenRefocus,
				propertyKey: el => { this.propertyKeyKeyboardQuit(el as HTMLInputElement); quitRefocus(el); },
				// quitRefocus doesn't apply here -- that's Properties/Bases-
				// panel chrome (focus the row/container "exited" into),
				// meaningless for a generic <textarea> with no such panel
				// structure around it. plainTextLikeKeyboardQuit's escalation
				// path (see its own comment above) uses escapeRedispatch
				// instead: a generic <textarea>'s own host widget (e.g.
				// Excalidraw's text-edit mode) exits on a real Escape via
				// its own JS listener, not a browser-native default action,
				// and Escape is a distinct key from Ctrl-G so this doesn't
				// self-collide -- same confirmed-working redispatch shape
				// already used below for propertyHeading/propertyRow/
				// propertyAddButton/basesTableContainer.
				plainTextarea: el => plainTextLikeKeyboardQuit(el as HTMLTextAreaElement),
				// Same reasoning as plainTextarea above -- a generic <input>
				// (e.g. a modal's own search/prompt field) has no row to
				// refocus into either, and its host's own Escape-close
				// behavior is typically its own JS listener (e.g. Obsidian's
				// Modal class), not a browser-native default action.
				plainInput: el => plainTextLikeKeyboardQuit(el as HTMLInputElement),
				propertyCheckbox: quitRefocus,
				propertyNumber: quitRefocus,
				propertyDate: quitRefocus,
				propertyDatetime: quitRefocus,
				propertyHeading: escapeRedispatch,
				propertyRow: escapeRedispatch,
				propertyAddButton: escapeRedispatch,
				basesTableContainer: escapeRedispatch,
				// escapeRedispatch would just bubble to nothing on Cards/
				// List/Kanban (confirmed via decompile: they listen for
				// Ctrl-Z/Ctrl-Shift-Z only) -- decline outright instead of
				// dispatching a synthetic event nobody claims.
				basesNonTableContainer: false,
				// A `[[`/`#`/`![[`/slash-command EditorSuggest popup never
				// steals DOM focus from the editor (see
				// SUGGESTION_CONTAINER_SELECTOR's own comment), so without
				// this check this command would run keyboardQuit() against
				// the editor underneath and leave the popup open --
				// confirmed live. escapeRedispatch on the actually-focused
				// element (not necessarily `editor`'s own contentDOM --
				// could be a focused table cell's own inner CM6) reaches
				// the popup's own pushed Scope, which already claims
				// Escape, closing it -- same confirmed-working shape as
				// every other escapeRedispatch call site above.
				editor: editor => {
					if (this.isComposing(editor)) return;
					if (activeDocument.querySelector(SUGGESTION_CONTAINER_SELECTOR)) {
						escapeRedispatch(activeDocument.activeElement as HTMLElement);
						return;
					}
					this.keyboardQuit(editor);
				},
			},
			'add-cursor-below': {
				editor: editor => { if (this.isComposing(editor)) return; this.addCursorVertically(editor, true); },
			},
			'add-cursor-above': {
				editor: editor => { if (this.isComposing(editor)) return; this.addCursorVertically(editor, false); },
			},
		};
	}

	async onload() {
		await this.loadSettings();
		this.vimSupport = new VimSupport(this);
		this.commandSurfaceMatrix = this.buildCommandSurfaceMatrix();
		this.addSettingTab(new UniversalCursorHotkeysSettingTab(this.app, this));

		// feat/checkcallback-surface-matrix: every command below dispatches
		// through makeSurfaceCheckCallback, reading its own row from
		// buildCommandSurfaceMatrix (declared above onload) instead of each
		// one hand-writing its own title/property/Bases checkCallback
		// branching -- see that method's own comment, and the matrix type
		// definitions further up this file, for the full rationale and the
		// per-cell "why" comments that used to live here inline.
		this.addCommand({ id: 'cursor-home', name: 'HOME', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'cursor-home') });
		this.addCommand({ id: 'cursor-end', name: 'END', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'cursor-end') });
		this.addCommand({ id: 'cursor-up', name: 'UP', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'cursor-up') });
		this.addCommand({ id: 'cursor-down', name: 'DOWN', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'cursor-down') });
		this.addCommand({ id: 'cursor-left', name: 'LEFT', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'cursor-left') });
		this.addCommand({ id: 'cursor-right', name: 'RIGHT', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'cursor-right') });
		this.addCommand({ id: 'cursor-top', name: 'TOP',
			checkCallback: makeSurfaceCheckCallback(this, 'cursor-top') });
		this.addCommand({ id: 'cursor-bottom', name: 'BOTTOM',
			checkCallback: makeSurfaceCheckCallback(this, 'cursor-bottom') });
		this.addCommand({ id: 'word-right', name: 'Word right', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'word-right') });
		this.addCommand({ id: 'word-left', name: 'Word left', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'word-left') });
		this.addCommand({ id: "select-all", name: "Select all",
			checkCallback: makeSurfaceCheckCallback(this, 'select-all') });
		this.addCommand({ id: 'delete-char', name: 'Delete char', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'delete-char') });
		this.addCommand({ id: 'transpose-chars', name: 'Transpose chars', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'transpose-chars') });
		this.addCommand({ id: 'undo', name: 'Undo', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'undo') });
		this.addCommand({ id: 'redo', name: 'Redo', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'redo') });

		// Table navigation — shares its implementation with the Vim leader-key
		// commands of the same name (tx/tX/th/tj/tk/tl, see table-navigation.ts)
		// rather than duplicating the logic; this file already implements
		// TableNavHost (isLinePartOfTable/getBeginningOfLinePosition/
		// crossTableRowForCell are all defined below), so `this` is passed
		// directly. No recommended hotkey, same as Redo above — these are
		// opt-in via Settings → Hotkeys / the Quick setup assistant, not bound
		// by default. Editor-only (no title/property/Bases meaning), so each
		// row below only ever populates the `editor` cell.
		this.addCommand({ id: 'table-cell-left', name: 'Move to cell left', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'table-cell-left') });
		this.addCommand({ id: 'table-cell-right', name: 'Move to cell right', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'table-cell-right') });
		this.addCommand({ id: 'table-cell-down', name: 'Move to cell below', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'table-cell-down') });
		this.addCommand({ id: 'table-cell-up', name: 'Move to cell above', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'table-cell-up') });
		this.addCommand({ id: 'table-exit-down', name: 'Exit table below', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'table-exit-down') });
		this.addCommand({ id: 'table-exit-up', name: 'Exit table above', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'table-exit-up') });

		this.addCommand({ id: 'kill-region', name: 'Kill region',
			checkCallback: makeSurfaceCheckCallback(this, 'kill-region') });
		this.addCommand({ id: 'copy-region', name: 'Copy region',
			checkCallback: makeSurfaceCheckCallback(this, 'copy-region') });
		this.addCommand({ id: 'kill-line', name: 'Kill line', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'kill-line') });
		this.addCommand({ id: 'kill-word-left', name: 'Kill word left', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'kill-word-left') });
		this.addCommand({ id: 'kill-word-right', name: 'Kill word right', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'kill-word-right') });
		this.addCommand({ id: 'uppercase-word', name: 'Uppercase word', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'uppercase-word') });
		this.addCommand({ id: 'lowercase-word', name: 'Lowercase word', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'lowercase-word') });
		this.addCommand({ id: 'capitalize-word', name: 'Capitalize word', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'capitalize-word') });
		this.addCommand({ id: 'yank', name: 'Yank', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'yank') });
		this.addCommand({ id: 'yank-pop', name: 'Yank-pop', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'yank-pop') });
		this.addCommand({ id: 'page-down', name: 'Page down', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'page-down') });
		this.addCommand({ id: 'page-up', name: 'Page up', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'page-up') });
		this.addCommand({ id: 'recenter', name: 'Recenter',
			checkCallback: makeSurfaceCheckCallback(this, 'recenter') });
		this.addCommand({ id: 'recenter-top-bottom', name: 'Recenter top-bottom',
			checkCallback: makeSurfaceCheckCallback(this, 'recenter-top-bottom') });
		this.addCommand({ id: 'set-mark', name: 'Set mark',
			checkCallback: makeSurfaceCheckCallback(this, 'set-mark') });
		this.addCommand({ id: 'keyboard-quit', name: 'Deselect',
			checkCallback: makeSurfaceCheckCallback(this, 'keyboard-quit') });

		// No recommended hotkey yet — undecided (candidates: Option-↓/↑ on
		// macOS, Alt-↓/↑ on Windows). Opt-in via Settings → Hotkeys for now.
		this.addCommand({ id: 'add-cursor-below', name: 'Add cursor below', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'add-cursor-below') });
		this.addCommand({ id: 'add-cursor-above', name: 'Add cursor above', repeatable: true,
			checkCallback: makeSurfaceCheckCallback(this, 'add-cursor-above') });

		this.registerEditorExtension(
			EditorView.updateListener.of((update) => {
				// Mouse click/drag: the "select.pointer" tag covers both (CM6
				// tags them identically); a click collapses to an empty
				// selection and clears the mark, a drag leaves a real
				// selection in place and that selection itself becomes the
				// new region (no anchor-setting code needed beyond flipping
				// the flag — the drag's own anchor/head already are it).
				if (update.selectionSet && update.transactions.some(tr => tr.isUserEvent('select.pointer'))) {
					this.markActive = !update.state.selection.main.empty;
				}

				// Shift+Arrow (and anything else sharing CM6's own
				// extendSel/"select" tag while preserving the anchor) arms
				// the mark exactly like mouse drag just above — same
				// proactive precedent, same reasoning: the anchor staying
				// put while the head moves, ending non-empty, means
				// something other than this plugin just extended a
				// selection from a fixed anchor. Confirmed live (scratch
				// diagnostic, not kept) that Shift+ArrowRight dispatches
				// with the bare "select" tag and leaves the anchor
				// untouched — unlike a plain arrow key collapsing an
				// existing selection, which actually *moves* the anchor to
				// meet the new head (confirmed via the same diagnostic),
				// so that case can't accidentally satisfy this check too.
				// Once armed this way, this plugin's own Ctrl-B/F/N/P/A/E
				// extend from the exact same anchor/head CM6 already
				// tracks — no separate anchor-setting code needed, unifying
				// Shift+cursor range-selection with this plugin's own
				// Set-mark under one shared selection model (something
				// emacs-text-editor, a competing plugin, doesn't offer).
				// Confirmed by reading @codemirror/commands directly that
				// every Shift-bound selection command this plugin doesn't
				// already own (char/line/page/line-boundary/doc-boundary)
				// goes through this same anchor-preserving shape, so this
				// one check covers all of them without enumerating keys —
				// Shift+Ctrl+Home/End (selectDocStart/End) don't call the
				// shared extendSel helper the others do, but still pass the
				// *same* prior anchor through explicitly, so they still
				// satisfy this check.
				//
				// Native selectAll (Ctrl-A/Cmd-A, if bound outside this
				// plugin's own "Select all" command) is a real, confirmed
				// false-positive risk this anchor check alone doesn't
				// catch: it always dispatches anchor 0/head doc.length
				// under the same bare "select" tag, and if the cursor
				// already happened to sit at position 0, the "anchor
				// unchanged" check above passes purely by coincidence
				// (confirmed live: simulating that exact dispatch armed
				// the mark). selectAll's own resulting range is
				// state-identical to a genuine Shift-Ctrl-End extend made
				// from position 0 in a short document — nothing in the
				// transaction or resulting state can tell those two apart,
				// so excluding "the whole buffer, start to end" is a
				// deliberate, narrow trade: it only sacrifices arming for
				// that one indistinguishable case, falling back to the
				// older (still correct, just non-proactive) collapse-first
				// behavior there, while fixing the much more commonly hit
				// selectAll collision.
				const mainRange = update.state.selection.main;
				const spansWholeBuffer = mainRange.from === 0 && mainRange.to === update.state.doc.length;
				if (update.selectionSet && !this.markActive &&
					update.startState.selection.main.anchor === mainRange.anchor &&
					!mainRange.empty && !spansWholeBuffer &&
					update.transactions.some(tr =>
						tr.isUserEvent('select') && !tr.isUserEvent('select.pointer') && !tr.isUserEvent('select.uch')
					)
				) {
					this.markActive = true;
				}

				// Native physical cursor movement (bare arrow keys, Home/End,
				// Page Up/Down, etc. — none of this plugin's own commands)
				// collapses an active selection on the first press without
				// extending it, same as Escape/cut/copy/paste/Backspace/Delete
				// above, and the same gap applies: none of these reach a
				// command callback that could clear markActive. Unlike those,
				// there's no fixed key list to listen for — every one of
				// @codemirror/commands' own plain-movement commands (arrows,
				// Home/End, Page Up/Down, Ctrl-Home/End, ...) dispatches
				// through the same shared `setSel` helper, tagged `userEvent:
				// "select"` (confirmed by reading that source directly), so
				// one check here covers all of them without enumerating keys.
				//
				// This plugin's own extend/collapse dispatches (the 5
				// extendMark* functions plus collapseActiveSelectionToHead,
				// shared by Set-mark's own re-press and Ctrl-G) use the more
				// specific `"select.uch"` tag instead of bare `"select"` —
				// confirmed via scratch diagnostic logging that plain `tr.
				// isUserEvent('select')` cannot tell these apart from a
				// native collapse by tag alone, since CM6 tags both
				// identically. The distinction matters for two real,
				// traced-through cases that would otherwise misfire: Set-
				// mark's own re-press (markActive is set true *before*
				// collapseActiveSelectionToHead's own dispatch collapses the
				// prior selection to empty) and extending one way then back
				// to the exact anchor (a legitimate non-empty -> empty
				// transition that is this plugin's own doing, not a native
				// collapse). Requiring an actual non-empty -> empty
				// transition (not just "ended up empty") also leaves
				// Set-mark's own still-empty state (armed but not yet
				// extended) alone — deliberately out of scope, see the
				// 2026-10-17 planning note.
				if (update.selectionSet && this.markActive &&
					!update.startState.selection.main.empty && update.state.selection.main.empty &&
					update.transactions.some(tr =>
						tr.isUserEvent('select') && !tr.isUserEvent('select.pointer') && !tr.isUserEvent('select.uch')
					)
				) {
					this.markActive = false;
				}

				if (!this.isKillChaining && this._recenterStep === 0) return;
				if (!update.docChanged && !update.selectionSet) return;
				// Only reset on genuine user actions (keystrokes, arrow keys, etc.).
				// Programmatic dispatches (our own, Obsidian's table editor re-dispatches)
				// carry no Transaction.userEvent annotation and are ignored here.
				const isUserAction = update.transactions.some(
					tr => tr.annotation(Transaction.userEvent) !== undefined
				);
				// Confirmed live with the SAME file open in two split leaves:
				// killing in the focused leaf gets propagated to the OTHER
				// (unfocused) leaf's own separate EditorView via a
				// userEvent-tagged transaction there too, asynchronously
				// (after this function's own isDispatchingKill guard window
				// has already closed) — incorrectly resetting isKillChaining
				// right after the FIRST kill of a chain, so the second Ctrl-K
				// starts a fresh kill instead of appending, discarding the
				// first kill's own text.
				//
				// A plain `!update.view.hasFocus` guard (tried first) is too
				// broad: it also suppresses this same reset acting as a
				// cross-widget-type safety net — e.g. Ctrl-K in the property
				// NAME field (a plain <input>, not CM6 at all) relies on some
				// LATER unrelated CM6 transaction to eventually clear
				// isKillChaining even though that transaction's own view
				// never has focus either (real focus is on the <input>, not
				// any CM6 view) — regressed exactly that in
				// propertyNameEdit.e2e.ts's own Ctrl-Y test, confirmed via a
				// red/green bisection against the pre-fix baseline.
				//
				// The real distinguishing signal is specifically "is ANOTHER
				// CM6 editor currently focused" (the split-pane echo's own
				// shape) vs. "nothing CM6 is focused right now" (the
				// property-field case, where this reset should still fire
				// unconditionally as before).
				const focusedCmContent = (activeDocument.activeElement as HTMLElement | null)?.closest?.('.cm-content');
				const anotherViewHasFocus = !!focusedCmContent && !update.view.dom.contains(focusedCmContent);
				if (isUserAction && !anotherViewHasFocus && !this.isDispatchingKill) {
					this.isKillChaining = false;
					this._recenterStep = 0;
				}
			})
		);

		this.registerEditorExtension(
			EditorView.mouseSelectionStyle.of(
				cjkWordSelectionStyle(() => this.settings.cjkDoubleClickWordSelect)
			)
		);

		this.registerEvent(this.app.workspace.on('active-leaf-change', () => {
			this.markActive = false;
		}));

		// registerWindowDomListeners below is registered once here for the
		// main window, and again for every popout as it opens (confirmed
		// live via a dedicated E2E_POPOUT suite pass: without the
		// 'window-open' half, a popout's own native copy/cut/paste/
		// Backspace/Delete/Escape never reached these listeners at all,
		// since registerDomEvent(activeDocument, ...) binds to whichever
		// document is active at the moment it's called — permanently the
		// main window's own document, since no popout exists yet when
		// onload runs. No symmetric 'window-close' teardown needed:
		// registerDomEvent's own cleanup is tied to this plugin's
		// lifecycle, not the window's, and a closed popout's listeners
		// simply stop firing once its document is gone.
		this.registerWindowDomListeners(activeDocument);
		this.registerEvent(this.app.workspace.on('window-open', (_, win) => {
			this.registerWindowDomListeners(win.document);
		}));

		this.vimSupport.setup();
	}

	// See onload's own call site for why this exists per-window rather than
	// being called once for activeDocument alone.
	private registerWindowDomListeners(doc: Document) {
		this.registerDomEvent(doc, 'mousedown', (e: MouseEvent) => {
			this.isKillChaining = false;
			this._recenterStep = 0;
			// Unconditional clear, same rationale as the Escape/Backspace/
			// Delete keydown listener below: a plain click away from
			// wherever Set-mark was armed is an intervening action none of
			// this plugin's own commands ever see, so nothing else clears
			// it. Confirmed as a real gap via Excalidraw's own text-edit
			// widget (clicking elsewhere on the canvas to exit edit mode,
			// with no Escape press, left markActive stuck true) — that
			// widget isn't covered by maybeAutoArmNativeMark's own
			// selectors below, and clicking its canvas isn't a leaf change
			// or a CM6 transaction either, so none of markActive's other
			// clearing paths fire. Safe even for a drag-to-select inside a
			// widget maybeAutoArmNativeMark DOES recognize: its own mouseup
			// handler below unconditionally recomputes markActive from the
			// resulting selection whenever _isPointerDown is true,
			// overwriting whatever this sets here.
			this.markActive = false;
			// feat/native-widget-shift-arrow-auto-arm: stands in for CM6's
			// own 'select.pointer' transaction tag, consulted below by
			// maybeAutoArmNativeMark. isTrusted-gated — see
			// _isShiftKeyDown's own comment for why (a synthetic
			// dispatchEvent must never count as a real drag). Left true
			// if the eventual mouseup happens outside this document
			// entirely (dragged out the window) — self-corrects on the
			// next mousedown either way, not worth tracking further.
			if (e.isTrusted) this._isPointerDown = true;
		});
		this.registerDomEvent(doc, 'mouseup', () => {
			// Confirmed live: a plain (non-drag) click's own native
			// collapse-selection action already lands on the Selection
			// object synchronously by the time 'mouseup' fires, but the
			// matching 'selectionchange' EVENT is dispatched asynchronously
			// (batched) — arriving well after this handler already flips
			// _isPointerDown back to false, so Rule A's own check inside
			// maybeAutoArmNativeMark would see isPointerDown=false by then
			// and never observe the click actually collapsed anything.
			// Re-checking here, BEFORE flipping the flag, catches that
			// synchronously-already-updated Selection state while Rule A
			// can still see it as a pointer action.
			this.maybeAutoArmNativeMark(doc);
			this._isPointerDown = false;
		});

		// Title/Properties widgets aren't CM6 at all, so the updateListener
		// below (which resets _recenterStep on any real
		// `update.selectionSet`/`docChanged`) never sees anything happening
		// inside them — and a KEYBOARD-driven focus change into/out of one
		// (Ctrl-F entering the text widget, Escape exiting it) produces
		// neither a CM6 transaction NOR a 'mousedown', so recenter's own
		// cycle never broke on either until now. 'focusin' fires on ANY
		// focus change regardless of cause (mouse or keyboard), so this
		// alone covers entering/exiting a widget; same unconditional-reset
		// convention as the 'mousedown' listener above —
		// recenter/recenter-top-bottom themselves only ever scroll, never
		// touching focus, so pressing Ctrl-L can't self-reset its own cycle
		// through this.
		//
		// isKillChaining is deliberately NOT reset here (confirmed live,
		// fixing a real regression this introduced): unlike recenter, every
		// kill-adjacent command already resets isKillChaining explicitly in
		// its OWN handler (titleMoveChar, propertyKeyMoveChar, etc. — see
		// their own "this.isKillChaining = false" sites), so a blanket
		// reset here was pure redundancy for every case EXCEPT one it
		// wrongly broke: titleKillLine.e2e.ts test (3)'s cross-widget kill
		// chain (title Ctrl-K -> move focus into the body with no
		// intervening command -> body Ctrl-K should still chain onto the
		// SAME kill-ring entry, same as real Emacs). A focus change on its
		// own was never meant to be "something intervened" for this flag —
		// only an actual non-kill command is.
		this.registerDomEvent(doc, 'focusin', () => {
			this._recenterStep = 0;
		});

		// Covers the other half 'focusin' above can't: caret movement
		// WITHIN an already-focused widget (e.g. an arrow key moving the
		// cursor inside the text value-edit widget, with no focus change
		// at all) — 'selectionchange' fires for any Selection change
		// anywhere in the document, native or programmatic, independent
		// of focus. Recenter/recenter-top-bottom never touch
		// document.getSelection() either, so this is equally safe from
		// self-resetting on its own press.
		this.registerDomEvent(doc, 'selectionchange', () => {
			this._recenterStep = 0;
			this.maybeAutoArmNativeMark(doc);
			// plainTextareaGoalColumn invalidation -- see
			// _plainTextareaLastVerticalMove's own field comment. A bare
			// ArrowLeft/Right keypress (no Key Upgrade exists for them yet)
			// or a mouse click moves a plainTextarea's caret with none of
			// this plugin's own code running at all, so nothing else ever
			// clears a stale goal column left over from an earlier Ctrl-P/
			// N run. Confirmed live as a real bug this way. Reading the
			// caret fresh here (not anything captured per-event) is safe
			// even if plainTextareaMoveLine fires again before this queued
			// listener call runs -- both sides always compare against
			// whatever the LATEST state actually is.
			const active = doc.activeElement;
			if (this.plainTextareaGoalColumn !== null && active instanceof HTMLTextAreaElement) {
				const last = this._plainTextareaLastVerticalMove;
				if (!last || last.el !== active || last.caret !== this.propertyKeyCaret(active)) {
					this.plainTextareaGoalColumn = null;
				}
			}
		});

		// A bare-ESC Key Upgrade (app.hotkeyManager.setHotkeys claiming the
		// key globally) was tried and reverted (2026-10-17): it broke
		// Escape in non-CM6 contexts that rely on it natively (Excalidraw,
		// the note title field's own deselect). This listener is purely
		// passive instead — no preventDefault/stopPropagation, so native
		// Escape handling everywhere (CM6's own simplifySelection included)
		// proceeds completely untouched. It only solves the mark-active
		// desync this was meant to fix: without it, pressing Escape to
		// collapse a Set-mark selection leaves markActive true (this
		// keydown never reaches any of this plugin's own commands), so the
		// very next Ctrl-B/F/N/P/A/E would silently re-arm a new region
		// from wherever the cursor ended up.
		//
		// Backspace/Delete joined the same listener for the identical
		// reason (2026-10-17): consuming a Set-mark selection via a native
		// Backspace/Delete press, instead of this plugin's own Kill
		// region/Delete char commands, never reaches any command callback
		// either. Cleared unconditionally — same precedent as Delete
		// char's own existing unconditional clear — rather than only when
		// a selection was actually present: a Backspace/Delete pressed
		// right after Set-mark but before any extension (empty selection,
		// anchor armed) is already an unrelated edit, and keeping the mark
		// armed for a later extend command to silently re-arm from would
		// be the more surprising behavior. (A selection-only-when
		// condition was considered and found technically possible — the
		// confirming check would need this listener registered on the
		// capture phase, since CM6's own contentDOM-level Backspace/Delete
		// keymap handling runs before any bubble-phase document listener
		// — but it added real complexity for no behavioral upside, so
		// dropped in favor of this simpler unconditional clear.)
		this.registerDomEvent(doc, 'keydown', (e: KeyboardEvent) => {
			if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'Delete') this.markActive = false;
			// feat/native-widget-shift-arrow-auto-arm: see
			// _isShiftKeyDown's own field comment. isTrusted-gated for the
			// same reason as _isPointerDown above.
			if (e.key === 'Shift' && e.isTrusted) this._isShiftKeyDown = true;
		});
		this.registerDomEvent(doc, 'keyup', (e: KeyboardEvent) => {
			if (e.key !== 'Shift') return;
			// Same async-ordering fix as mouseup's own comment: the
			// native extend already landed on the Selection object
			// synchronously by the time THIS keyup fires (it happened
			// while the Arrow key's own keydown was handled, before
			// this), but 'selectionchange' is dispatched asynchronously
			// and can arrive after Shift's own keyup already cleared
			// _isShiftKeyDown — confirmed live as a real regression
			// (nativeWidgetShiftArrowAutoArm.e2e.ts test (2), a single
			// Shift+ArrowRight, consistently failed to arm until this
			// was added; test (1)'s two presses happened to pass anyway,
			// apparently via a timing coincidence this fix removes the
			// dependency on). Re-checking here, before clearing the
			// flag, catches it.
			this.maybeAutoArmNativeMark(doc);
			this._isShiftKeyDown = false;
		});

		// copy/cut/paste: same rationale as Backspace/Delete above — these
		// are native actions, not this plugin's own Copy region/Kill
		// region/Yank commands, so they never reach any command callback
		// to clear markActive themselves. Confirmed live that CM6's own
		// copy/cut/paste handling (on the editor's contentDOM) never calls
		// stopPropagation, so a plain bubble-phase document listener sees
		// every one of these after CM6's own handling completes — unlike
		// Backspace/Delete above, no capture-phase trick is needed here,
		// since this clear is unconditional regardless of ordering.
		this.registerDomEvent(doc, 'copy', () => {
			this.killCache = '';
			this.markActive = false;
		});

		this.registerDomEvent(doc, 'cut', () => {
			this.killCache = '';
			this.markActive = false;
		});

		this.registerDomEvent(doc, 'paste', () => {
			this.markActive = false;
		});
	}

	// See the _isPointerDown/_nativeSelAnchorNode/_nativeInputAnchor
	// fields' own comment for the full rationale. Dispatches to the
	// plain-<input> variant for the NAME field (no Selection API there),
	// otherwise handles every Selection-API-based widget this applies to
	// (title, property text value/composing input, Bases cell text).
	private maybeAutoArmNativeMark(doc: Document) {
		const el = doc.activeElement as HTMLElement | null;
		if (el?.matches?.(PROPERTY_KEY_EDIT_SELECTOR)) {
			this.maybeAutoArmNativeMarkForInput(el as HTMLInputElement);
			return;
		}
		if (!el?.matches?.(NATIVE_SELECTION_EXTEND_TARGET_SELECTOR)) {
			// Not one of ours right now — drop any stale anchor so a LATER
			// focus into one of these widgets never compares against a
			// leftover position from a completely unrelated element.
			this._nativeSelAnchorNode = null;
			return;
		}
		const sel = doc.getSelection();
		if (!sel) return;
		if (this._isPointerDown) {
			// Unconditional sync, exactly like the body's own
			// 'select.pointer' rule: a drag arms the mark on its very
			// first extending step, a plain click (ending collapsed)
			// clears it even if a mark was already active.
			this.markActive = !sel.isCollapsed;
		} else if (sel.isCollapsed) {
			// Rule C: confirmed live as a real gap (found while writing
			// Set-mark's own doc section) — a plain physical arrow key
			// with no Key Upgrade bound reaches native Selection handling
			// directly, with none of this plugin's own movement
			// functions ever running at all, so nothing else clears the
			// mark when it collapses the selection this way. Safe to
			// clear unconditionally here: every one of this plugin's OWN
			// movement functions already checks markActive itself and
			// calls Selection.modify('extend', ...)/setSelectionRange
			// with the existing anchor preserved whenever it's true,
			// never 'move' — the only way collapsed can be freshly true
			// while markActive was already true is either this native
			// case, or a real extend shrinking exactly back to its own
			// anchor (e.g. Shift+Arrow reversing to zero width), which
			// the body's own equivalent clearing logic already treats as
			// a legitimate clear too (see its own "extending one way
			// then back to the exact anchor" comment).
			if (this.markActive) this.markActive = false;
		} else if (this._isShiftKeyDown && !this.markActive &&
			sel.anchorNode === this._nativeSelAnchorNode && sel.anchorOffset === this._nativeSelAnchorOffset
		) {
			// Anchor unchanged from the previous selectionchange, result
			// non-empty, a real Shift key genuinely held down: a real
			// Shift+Arrow (or Shift+Home/End/Ctrl+Arrow, anything sharing
			// the same held-Shift shape) just extended the selection —
			// arm the mark the same way Set-mark would. The
			// _isShiftKeyDown requirement is load-bearing, not redundant
			// with the anchor check alone — see its own field comment
			// for the real regression (titleRegion.e2e.ts test (3)) this
			// closes.
			this.markActive = true;
		}
		this._nativeSelAnchorNode = sel.anchorNode;
		this._nativeSelAnchorOffset = sel.anchorOffset;
	}

	// NAME field counterpart: selectionStart/selectionEnd/
	// selectionDirection stand in for Selection's own anchorOffset/
	// focusOffset — selectionDirection names which end is the anchor
	// ('forward': start; 'backward': end; 'none': collapsed, either end).
	private maybeAutoArmNativeMarkForInput(el: HTMLInputElement) {
		const start = el.selectionStart, end = el.selectionEnd;
		if (start === null || end === null) { this._nativeInputAnchor = null; return; }
		const collapsed = start === end;
		const anchor = el.selectionDirection === 'backward' ? end : start;
		if (this._isPointerDown) {
			this.markActive = !collapsed;
		} else if (collapsed) {
			// Rule C — see the Selection-API variant's own comment.
			if (this.markActive) this.markActive = false;
		} else if (this._isShiftKeyDown && !this.markActive && anchor === this._nativeInputAnchor) {
			this.markActive = true;
		}
		this._nativeInputAnchor = anchor;
	}

	onunload() {
		this.vimSupport.teardown();
	}


	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData()) as UniversalCursorHotkeysSettings;
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}


	//===========================================================================
	// Entry points: Ctrl-A / Ctrl-E / Ctrl-B / Ctrl-F
	//===========================================================================

	private moveCursorHome(editor: Editor) {
		if (this.markActive) {
			this.extendMarkHome(editor);
			return;
		}
		const cursor = editor.getCursor();

		if (editor.inTableCell) {
			this.moveCursorHomeInTable(editor);
			return;
		}

		if (!this.isLivePreviewMode(editor) && this.isTableLineSourceMode(editor.getLine(cursor.line))) {
			this.moveCursorHomeInTableSourceMode(editor);
			return;
		}

		this.moveCursorHomeNonTable(editor);
	}


	private moveCursorEnd(editor: Editor) {
		if (this.markActive) {
			this.extendMarkEnd(editor);
			return;
		}
		if (editor.inTableCell) {
			this.moveCursorEndInTable(editor);
			return;
		}

		if (!this.isLivePreviewMode(editor) && this.isTableLineSourceMode(editor.getLine(editor.getCursor().line))) {
			this.moveCursorEndInTableSourceMode(editor);
			return;
		}

		this.moveCursorEndNonTable(editor);
	}


	// checkCallback-based note title sample: the title is a plain
	// contenteditable (no CM6 Editor), so cursor movement goes through
	// the native Selection API instead of editor.exec(). 'extend' while
	// markActive keeps Selection's own anchor fixed and only moves focus
	// — the same mechanism a real Shift+Arrow keypress uses, so no
	// separate anchor-tracking is needed here the way the body's CM6
	// Set-mark needs.
	private titleSelectionModify(titleEl: HTMLElement, direction: string, granularity: string) {
		const sel = titleEl.ownerDocument.getSelection();
		sel?.modify(this.markActive ? 'extend' : 'move', direction, granularity);
	}

	// Deliberately does NOT use Selection.modify('lineboundary') —
	// confirmed live on a wrapped title that it can resolve the
	// ambiguous wrap-point offset with the WRONG side's affinity (Ctrl-A
	// on VLn landing on VLn-1's own right edge instead of VLn's left
	// edge). What actually works: step one character at a time using
	// the same primitive Ctrl-B/F already use reliably, checking the
	// vertical (Y) position after each step, and stop as soon as a step
	// crosses onto a different visual line, using the last position
	// still on the starting line.
	//
	// Also honors Visual line movement (settings.visualLineMovement,
	// Home/End-only — Ctrl-N/P's line movement is unrelated), mirroring
	// the body's own Smart Home/End: ON moves to the visual line edge
	// first, escalating to the title's absolute start/end only once
	// already there; OFF always goes straight to the absolute start/end.
	private titleMoveToLineBoundary(titleEl: HTMLElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		const sel = titleEl.ownerDocument.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		this.titleGoalX = null; // horizontal-intent move, not a vertical-goal continuation
		this.isKillChaining = false;
		const alter = this.markActive ? 'extend' : 'move';

		// A Bases cell is always single-line (no wrap to be visual-line-
		// aware about) — jump straight to this cell's own boundary via a
		// single, atomic Range operation rather than the character-
		// walking scan below, which was confirmed live to genuinely move
		// real DOM focus out to an adjacent cell and back on a Bases
		// cell's own boundary, leaking focus state. Collapses onto
		// titleEl's own first/last TEXT NODE directly, not via
		// selectAllChildren(titleEl) — that lands on titleEl itself (an
		// Element, child-index-based position), not a Text node at a
		// character offset, which titleKillLine/titleKillWord/titleYank
		// all defensively no-op against.
		if (titleEl.closest(BASES_TABLE_CONTAINER_SELECTOR)) {
			const textNode = titleEl.firstChild;
			const markAnchorNode = this.markActive ? sel.anchorNode : null;
			const markAnchorOffset = this.markActive ? sel.anchorOffset : 0;
			if (textNode && textNode.nodeType === Node.TEXT_NODE) {
				sel.collapse(textNode, forward ? (textNode as Text).length : 0);
			} else {
				sel.collapse(titleEl, 0); // empty cell — nothing to land on but titleEl itself
			}
			if (markAnchorNode) {
				sel.setBaseAndExtent(markAnchorNode, markAnchorOffset, sel.focusNode!, sel.focusOffset);
			}
			return;
		}

		if (!this.settings.visualLineMovement) {
			sel.modify(alter, forward ? 'forward' : 'backward', 'documentboundary');
			return;
		}

		const startNode = sel.focusNode, startOffset = sel.focusOffset;
		const startRect = sel.getRangeAt(0).getClientRects()[0] ?? sel.getRangeAt(0).getBoundingClientRect();
		const stepDir = forward ? 'right' : 'left';
		const backDir = forward ? 'left' : 'right';

		for (let i = 0; i < 2000; i++) {
			const beforeNode = sel.focusNode, beforeOffset = sel.focusOffset;
			sel.modify(alter, stepDir, 'character');
			if (sel.focusNode === beforeNode && sel.focusOffset === beforeOffset) break; // hit the title's absolute start/end
			// The exact wrap-point character is genuinely ambiguous: a
			// collapsed caret there always renders on the PREVIOUS
			// line's side, regardless of direction reached — correct for
			// End (forward), wrong for Home (backward), which must never
			// land on that ambiguous offset.
			const rects = sel.getRangeAt(0).getClientRects();
			const sameLine = forward
				? (rects.length > 0
					? Array.from(rects).some(r => Math.abs(r.top - startRect.top) < 1)
					: Math.abs(sel.getRangeAt(0).getBoundingClientRect().top - startRect.top) < 1)
				: (rects.length === 1 && Math.abs(rects[0].top - startRect.top) < 1);
			if (!sameLine) {
				sel.modify(alter, backDir, 'character'); // undo the one step that left the line
				break;
			}
		}

		if (sel.focusNode === startNode && sel.focusOffset === startOffset) {
			// Never actually moved — already at this line's edge.
			sel.modify(alter, forward ? 'forward' : 'backward', 'documentboundary');
		}
	}

	private titleMoveChar(titleEl: HTMLElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.titleGoalX = null; // horizontal-intent move, not a vertical-goal continuation
		this.isKillChaining = false; // see titleMoveToLineBoundary's own comment
		this.titleSelectionModify(titleEl, forward ? 'right' : 'left', 'character');
	}

	// Alt-F/Alt-B (word right/left): reuses titleSelectionModify as-is
	// (already handles the markActive 'extend'/'move' branch), same
	// 'left'/'right' direction convention as titleMoveChar. The title's
	// own native word-boundary resolution for 'word' granularity is
	// already confirmed CJK-safe without a custom segmenter (same
	// mechanism physical Option-←/→ in the title already uses).
	private titleMoveWord(titleEl: HTMLElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.titleGoalX = null; // horizontal-intent move, not a vertical-goal continuation
		this.isKillChaining = false;
		this.titleSelectionModify(titleEl, forward ? 'right' : 'left', 'word');
	}

	// Ported from the archive Scope-push implementation as-is (pure
	// Selection-API + titleGoalX state, no Scope dependency at all) —
	// the goal-column tracking and VL-boundary-ambiguity nudge are
	// orthogonal to the checkCallback-vs-Scope-push question this sample
	// exists to test, so this is reused rather than reinvented.
	private titleMoveLine(titleEl: HTMLElement, forward: boolean): boolean {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		const doc = titleEl.ownerDocument;
		const sel = doc.getSelection();
		if (!sel || sel.rangeCount === 0) return false;
		this.isKillChaining = false;
		const markAnchorNode = sel.anchorNode, markAnchorOffset = sel.anchorOffset;
		const beforeRect = this.titleFocusRects(doc, sel)[0] ?? sel.getRangeAt(0).getBoundingClientRect();
		const goalX = this.titleGoalX ?? beforeRect.left;

		this.titleSelectionModify(titleEl, forward ? 'forward' : 'backward', 'line');

		// Set-mark: a reversal-direction chain only retracts to the
		// anchor on this first modify() call; detect that exact case
		// (focus landed back on the anchor, same line) and issue a
		// second call to actually complete the line move.
		if (this.markActive && markAnchorNode &&
				sel.focusNode === markAnchorNode && sel.focusOffset === markAnchorOffset &&
				!this.titleFocusRects(doc, sel).some(r => Math.abs(r.top - beforeRect.top) >= 1)) {
			this.titleSelectionModify(titleEl, forward ? 'forward' : 'backward', 'line');
		}

		const afterRects = this.titleFocusRects(doc, sel);
		const movedRect = afterRects.find(r => Math.abs(r.top - beforeRect.top) >= 1) ?? null;
		if (!movedRect) return false; // no line to move to; leave as-is

		this.titleGoalX = goalX;
		const targetY = movedRect.top + movedRect.height / 2;
		const docCRFP = doc as unknown as { caretRangeFromPoint(x: number, y: number): Range | null };
		const range = docCRFP.caretRangeFromPoint(goalX, targetY);
		if (range && titleEl.contains(range.startContainer)) {
			if (this.markActive && markAnchorNode) {
				(sel as unknown as { setBaseAndExtent(aNode: Node, aOff: number, fNode: Node, fOff: number): void })
					.setBaseAndExtent(markAnchorNode, markAnchorOffset, range.startContainer, range.startOffset);
			} else {
				sel.removeAllRanges();
				sel.addRange(range);
			}
		}

		// The ambiguous VL-boundary offset always renders via whichever
		// adjacent line comes first in text order — nudge one character
		// forward when the landed position doesn't actually match the
		// target line we just moved to.
		const landedRects = this.titleFocusRects(doc, sel);
		if (landedRects.length > 1 && Math.abs(landedRects[0].top - movedRect.top) >= 1) {
			(sel as unknown as { modify(alter: string, direction: string, granularity: string): void })
				.modify(this.markActive ? 'extend' : 'move', 'right', 'character');
		}
		return true;
	}

	private titleFocusRects(doc: Document, sel: Selection): DOMRect[] {
		if (!sel.focusNode) return [];
		const r = doc.createRange();
		r.setStart(sel.focusNode, sel.focusOffset);
		r.collapse(true);
		return Array.from(r.getClientRects());
	}

	// Ctrl-N within the title: titleMoveLine itself already handles
	// "moved to a different visual line" vs "nothing further down" —
	// this just adds what happens on that second case: escape into
	// Properties (if a panel is actually visible, not merely present in
	// the DOM — same offsetParent check used throughout this sample) or
	// straight into the body otherwise, preserving the goal column
	// through either crossing (propertyGoalX in body-space, titleGoalX
	// stays null once we've actually left — it has no meaning outside
	// the title).
	private titleMoveLineOrEscapeToBody(titleEl: HTMLElement) {
		const sel = titleEl.ownerDocument.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		const beforeRect = sel.getRangeAt(0).getClientRects()[0] ?? sel.getRangeAt(0).getBoundingClientRect();
		const goalX = this.titleGoalX ?? beforeRect.left;
		if (this.titleMoveLine(titleEl, true)) return; // moved to a new visual line, done
		// Set-mark never crosses the title<->body boundary, in either
		// direction — a marked selection can't span two separate DOM
		// editing roots (CM6's own EditorSelection vs the title's native
		// Selection).
		if (this.markActive) return;

		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		// Canvas file-node (and any other "controlled" embed) has no
		// MarkdownView at all -- fall back to finding the lone editor in
		// the title's own document directly. getFirstBodyLine(editor)
		// resolves frontmatter position from the editor's own CM6 state
		// in this case too, so landing on the Properties heading below
		// works the same as the MarkdownView case.
		//
		// Known gap, confirmed live, not fixed here: if the body has
		// never been interacted with at all (title entered directly,
		// e.g. by clicking straight into it), the body is still a
		// static preview (.markdown-preview-view) with no CM6 editor
		// mounted yet -- findEditorInDocument then finds nothing, and
		// this just no-ops (titleMoveLine already moved to end-of-line
		// above). A synthetic click on the preview does NOT lazily
		// trigger Obsidian's own edit-mode swap for it (tried, verified
		// live), so working around this would need either exact
		// click-coordinate hit-testing or reaching into Canvas's own
		// undocumented node API -- not worth the added fragility for
		// this edge case. Once the body has been touched once by any
		// means (click, or this same escape from the other direction),
		// it stays a live editor from then on and this path works.
		const editor = view?.editor ?? findEditorInDocument(titleEl.ownerDocument);
		if (!editor) return;
		const container: ParentNode = view?.containerEl ?? titleEl.ownerDocument;

		// Checking mere DOM presence isn't enough — heading/Add-button
		// exist (hidden) even for a note with no frontmatter at all.
		const heading = (this.getFirstBodyLine(editor) > 0)
			? container.querySelector<HTMLElement>(PROPERTY_HEADING_SELECTOR)
			: null;
		if (heading && heading.offsetParent !== null) {
			this.titleGoalX = null; // leaving the title; title-local goal has no meaning inside Properties
			const cmForGoal = editor.cm;
			const firstLineCoordsForGoal = cmForGoal.coordsAtPos(editor.posToOffset({ line: this.getFirstBodyLine(editor), ch: 0 }));
			if (firstLineCoordsForGoal) {
				const titleStartXForGoal = titleEl.getBoundingClientRect().left;
				this.propertyGoalX = goalX - titleStartXForGoal + firstLineCoordsForGoal.left;
			}
			heading.focus();
			// Focusing a non-text element doesn't itself clear
			// window.getSelection() — the native Selection silently
			// keeps pointing at wherever it was in the title's own text.
			titleEl.ownerDocument.getSelection()?.removeAllRanges();
			return;
		}

		const cm = editor.cm;
		const firstLineCoords = cm.coordsAtPos(editor.posToOffset({ line: this.getFirstBodyLine(editor), ch: 0 }));
		if (!firstLineCoords) return;
		const targetY = (firstLineCoords.top + firstLineCoords.bottom) / 2;

		// The body has its own line-number gutter the title doesn't —
		// normalize by each side's own line-start X rather than matching
		// absolute screen pixels.
		const titleStartX = titleEl.getBoundingClientRect().left;
		const bodyLineStartX = firstLineCoords.left;
		const adjustedX = goalX - titleStartX + bodyLineStartX;

		const pos = cm.posAtCoords({ x: adjustedX, y: targetY }, false);
		this.titleGoalX = null; // leaving the title; the body has its own separate goal-column system
		if (pos != null) {
			// Seed CM6's own native goalColumn, not a plain
			// editor.setCursor — a fresh selection dispatch carries no
			// goalColumn at all, so a Ctrl-P/N chain continuing in the
			// body right after this landing would otherwise forget the
			// title's own column.
			const rect = cm.contentDOM.getBoundingClientRect();
			const goalColumnToSeed = adjustedX - rect.left;
			cm.dispatch({
				selection: EditorSelection.create(
					[EditorSelection.cursor(pos, 1, undefined, goalColumnToSeed)],
					0,
				),
				scrollIntoView: true,
				userEvent: 'move',
			});
		}
		// Dispatch BEFORE focus, not after: confirmed live that
		// EditorView.focus() synchronously redraws CM6's own cursor
		// widget against whatever selection the view CURRENTLY holds
		// (Obsidian's own app.js: `focus(){this.observer.ignore(()=>
		// {Aq(this.contentDOM),this.docView.updateSelection()})}`) —
		// calling it before the dispatch above redrew the cursor at the
		// body's stale/default position, and the getBoundingClientRect()
		// read just above forced the browser to flush/paint that stale
		// redraw before the corrective dispatch could ever run, causing
		// a one-frame visible flash at the body's left edge. Calling
		// focus() last means its one-and-only redraw reads the
		// already-corrected selection instead.
		editor.focus();
	}

	// Ctrl-P at the body's own absolute top (line 0, Live Preview only —
	// Source Mode has no title/Properties crossing concept): the native
	// 'goUp' exec is tried first just to learn whether anything actually
	// moved — a wrapped line 0 has further VISUAL lines above that goUp
	// already handles correctly on its own, which must NOT trigger an
	// escape. Comparing Y coordinates before/after (not cursor.line,
	// which goUp's own ch-0 snap-in-place fallback can make look like
	// "moved" even when it didn't) distinguishes a genuine "nothing
	// above" from a real within-line-0 visual move. Simplified relative
	// to the archive implementation: no goal-column preservation across
	// the boundary, same as titleMoveLineOrEscapeToBody above.
	// Frontmatter's own lines still exist in the body's real CM6 document
	// (Live Preview just visually replaces them with the Properties UI)
	// — the body's real first line is NOT line 0 whenever frontmatter is
	// present, so title<->body crossing must check against this, not a
	// hardcoded 0 (confirmed by a real titleCrossingFrontmatter.e2e.ts
	// failure without it: Ctrl-P at the body's true first line did
	// nothing at all, since cursor.line !== 0 there).
	// Accepts an optional editor for the Canvas file-node case (no
	// MarkdownView at all) -- app.workspace.getActiveFile() tracks the
	// active LEAF (the .canvas file itself for a Canvas tab), not
	// whichever note happens to be open inside one of its cards, so it
	// can't be reused there. editorInfoField (same public StateField
	// resolveFocusedEditor already reads) gives the real file straight
	// off the editor's own CM6 state instead. Callers that only have a
	// title/Properties DOM element in hand, not yet an editor, still
	// fall through to 0 (assume no frontmatter) -- a narrower version of
	// the same gap, not fixed here.
	private getFirstBodyLine(editor?: Editor): number {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view) {
			if (view.getMode() !== "source" || view.getState().source) return 0;
			const file = this.app.workspace.getActiveFile();
			const fmPos = file ? this.app.metadataCache.getFileCache(file)?.frontmatterPosition : undefined;
			return fmPos ? fmPos.end.line + 1 : 0;
		}
		if (!editor?.cm || !editor.cm.state.field(editorLivePreviewField, false)) return 0;
		const file = editor.cm.state.field(editorInfoField, false)?.file;
		const fmPos = file ? this.app.metadataCache.getFileCache(file)?.frontmatterPosition : undefined;
		return fmPos ? fmPos.end.line + 1 : 0;
	}

	// Ctrl-K in the title: kills from the cursor to the title's own text
	// end. Title is always logically ONE line — already at the end is
	// simply a no-op. Shares the exact same kill-ring
	// (killCache/updateKillCache/navigator.clipboard) as the body's own
	// Kill line, so Yank and cross-buffer kill-chaining both just work.
	// Uses document.execCommand('delete', false) rather than
	// Range.deleteContents() — the former integrates with the title's
	// own native undo stack (Ctrl-Z correctly restores the killed text),
	// the latter does not.
	private titleKillLine(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.titleGoalX = null;
		this.markActive = false; // kill commands deactivate the mark unconditionally
		const doc = titleEl.ownerDocument;
		const sel = doc.getSelection();
		if (!sel || sel.rangeCount === 0 || !sel.focusNode) return;
		// Collapse to focus first, discarding any active (marked)
		// selection — kill-line always goes "from point to end of line."
		sel.collapse(sel.focusNode, sel.focusOffset);
		const cur = sel.getRangeAt(0);
		const container = cur.startContainer;
		if (container.nodeType !== Node.TEXT_NODE) return; // defensive: the title is always flat text
		const textLen = (container as Text).length;
		const cursorOffset = cur.startOffset;
		if (cursorOffset >= textLen) return; // already at the title's own end

		const range = doc.createRange();
		range.setStart(container, cursorOffset);
		range.setEnd(container, textLen);
		sel.removeAllRanges();
		sel.addRange(range);
		const killedText = range.toString();

		execCommandCompat(doc, 'delete');

		this.updateKillCache(killedText);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		this.isKillChaining = true;
	}

	// Alt-Backspace/Alt-D in the title: kills one word left/right from
	// the cursor. Collapses to focus first — kill-word operates from
	// point only, ignoring any active region. Extending with 'word'
	// granularity and checking range.collapsed afterward tells a genuine
	// no-op (already at the title's own start/end) apart from a real
	// kill. prepend = !forward matches the body's own convention: a
	// backward kill builds the kill-ring in buffer order across
	// consecutive kills, a forward kill appends.
	private titleKillWord(titleEl: HTMLElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.titleGoalX = null;
		this.markActive = false;
		const doc = titleEl.ownerDocument;
		const sel = doc.getSelection();
		if (!sel || sel.rangeCount === 0 || !sel.focusNode) return;
		sel.collapse(sel.focusNode, sel.focusOffset);

		sel.modify('extend', forward ? 'right' : 'left', 'word');
		const range = sel.getRangeAt(0);
		if (range.collapsed) return; // already at the title's own start/end
		const killedText = range.toString();

		execCommandCompat(doc, 'delete');

		this.updateKillCache(killedText, !forward);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		this.isKillChaining = true;
	}

	// Ctrl-Space (set-mark) in the title: arms markActive and collapses
	// any active selection to its own focus point — the native-Selection
	// equivalent of the body's own collapseActiveSelectionToHead. No
	// separate anchor-tracking is needed: the title's native Selection
	// already distinguishes anchor from focus, and every move command
	// above already calls Selection.modify with 'extend' instead of
	// 'move' whenever markActive is true (the same mechanism a real
	// Shift+Arrow keypress uses). The title<->body boundary is never
	// crossed while a mark is active, in either direction — a marked
	// selection can't span two separate DOM editing roots.
	private titleSetMark(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = true;
		const sel = titleEl.ownerDocument.getSelection();
		if (!sel || !sel.focusNode) return;
		sel.collapse(sel.focusNode, sel.focusOffset);
	}

	// Ctrl-G (keyboard-quit) in the title: deactivates the mark and
	// collapses any active selection to its own focus — set-mark
	// cancellation only. Deliberately does NOT mirror the body's own
	// keyboardQuit any further (no multi-range concept exists in a
	// native Selection). Must NOT leave the title the way a bare
	// physical Escape does (that blurs it entirely, back to wherever the
	// cursor was in the body) — staying put with only the mark/selection
	// affected is what distinguishes Ctrl-G from that native behavior.
	private titleKeyboardQuit(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		const sel = titleEl.ownerDocument.getSelection();
		if (!sel || !sel.focusNode) return;
		sel.collapse(sel.focusNode, sel.focusOffset);
	}

	// Ctrl-D (Delete char) in the title: deletes the character after
	// point, same as the body's own deleteChar — doesn't collapse to
	// point first the way Kill line/word do (this command's whole job is
	// the active region, if any). If a non-empty selection already
	// exists, deletes exactly that; if collapsed, extends one character
	// forward first, then deletes. Guards against Selection.modify's own
	// collapsed-selection fallback for execCommand('delete') (which
	// defaults to backward/backspace-like deletion when still collapsed)
	// by checking whether the extend attempt actually left collapsed
	// state — a true no-op at the title's own end, never a
	// wrong-direction delete.
	private titleDeleteChar(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		const doc = titleEl.ownerDocument;
		const sel = doc.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		if (sel.isCollapsed) {
			sel.modify('extend', 'forward', 'character');
			if (sel.isCollapsed) return; // already at the title's own end
		}
		execCommandCompat(doc, 'delete');
	}

	// Alt-</Alt-> (cursor-top/cursor-bottom) in the title/propertyText/
	// propertyMultiInput: these are always logically flat text (same
	// assumption titleKillLine/titleKillWord already rely on), so "top"/
	// "bottom of buffer" is simply this field's own absolute start/end —
	// deliberately NOT visual-line-aware the way titleMoveToLineBoundary's
	// Home/End escalation is (that's Home/End-only, see its own comment);
	// M-</M-> always jumps straight to the absolute edge, mirroring
	// propertyKeyMoveToLineBoundary's own reuse for plainTextarea/
	// plainInput's cursor-top/bottom. 'forward'/'backward' direction
	// (not 'left'/'right') matches titleMoveToLineBoundary's own
	// 'documentboundary' call exactly.
	private titleMoveToBoundary(titleEl: HTMLElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.titleGoalX = null; // horizontal-intent move, not a vertical-goal continuation
		this.isKillChaining = false;
		const sel = titleEl.ownerDocument.getSelection();
		if (!sel) return;
		sel.modify(this.markActive ? 'extend' : 'move', forward ? 'forward' : 'backward', 'documentboundary');
	}

	// Mod-A in the title/propertyText/propertyMultiInput: selects this
	// field's entire content, the Selection-API equivalent of
	// propertyKeySelectAll's el.select(). selectAllChildren anchors on
	// titleEl itself rather than a Text node — harmless here since
	// select-all's job is "select everything," never the precise
	// collapse-to-offset titleMoveToLineBoundary's own comment warns
	// against.
	private titleSelectAll(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.isKillChaining = false;
		const sel = titleEl.ownerDocument.getSelection();
		if (!sel) return;
		sel.selectAllChildren(titleEl);
		this.markActive = true;
	}

	// Ctrl-T's own flat-text math for the title/propertyText/
	// propertyMultiInput — the exact same algorithm
	// resolvePlainTextTransposeCharsRange uses, with start/end fixed at
	// 0/text.length since these fields have no embedded-\n "logical
	// line" concept at all (every character is on the one line).
	private resolveTitleTransposeCharsRange(text: string, pos: number):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; insert: string } {
		if (pos === text.length) {
			const localMid = findClusterBreak(text, text.length, false);
			const localFrom = findClusterBreak(text, localMid, false);
			if (localFrom === localMid) return { kind: 'noop' }; // fewer than two clusters
			const insert = text.slice(localMid) + text.slice(localFrom, localMid);
			return { kind: 'found', from: localMid, to: text.length, insert };
		}
		if (pos === 0) return { kind: 'noop' }; // absolute start, nothing before
		const from = findClusterBreak(text, pos, false);
		const to = findClusterBreak(text, pos, true);
		const insert = text.slice(pos, to) + text.slice(from, pos);
		return { kind: 'found', from, to, insert };
	}

	// Ctrl-T in the title/propertyText/propertyMultiInput: collapses any
	// active selection to point first (same convention titleKillLine/
	// titleKillWord use), then swaps clusters via
	// resolveTitleTransposeCharsRange above, same undo-stack-integrated
	// execCommandCompat('insertText', ...) + native end-of-insertion
	// caret placement propertyKeyTransposeChars already relies on.
	private titleTransposeChars(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.isKillChaining = false;
		this.markActive = false;
		const doc = titleEl.ownerDocument;
		const sel = doc.getSelection();
		if (!sel || sel.rangeCount === 0 || !sel.focusNode) return;
		sel.collapse(sel.focusNode, sel.focusOffset);
		const container = sel.focusNode;
		if (container.nodeType !== Node.TEXT_NODE) return; // defensive: these fields are always flat text
		const text = (container as Text).data;
		const result = this.resolveTitleTransposeCharsRange(text, sel.focusOffset);
		if (result.kind === 'noop') return;
		const range = doc.createRange();
		range.setStart(container, result.from);
		range.setEnd(container, result.to);
		sel.removeAllRanges();
		sel.addRange(range);
		execCommandCompat(doc, 'insertText', result.insert);
	}

	// Alt-U/L/C in the title/propertyText/propertyMultiInput: same DWIM
	// convention as propertyKeyTransformWord — a non-empty selection
	// transforms that whole span verbatim; a collapsed caret instead
	// searches forward via findWordSpanOnLine, the same primitive
	// propertyKeyTransformWord uses (deliberately NOT native
	// Selection.modify('word', ...), which only extends to a word's own
	// end and would miss the portion of a mid-word caret's own word that
	// comes before it).
	private titleTransformWord(titleEl: HTMLElement, transform: (s: string) => string) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.isKillChaining = false;
		this.markActive = false;
		const doc = titleEl.ownerDocument;
		const sel = doc.getSelection();
		if (!sel || sel.rangeCount === 0) return;
		if (!sel.isCollapsed) {
			const text = sel.toString();
			if (text === '') return;
			execCommandCompat(doc, 'insertText', transform(text));
			return;
		}
		if (!sel.focusNode) return;
		const container = sel.focusNode;
		if (container.nodeType !== Node.TEXT_NODE) return; // defensive: these fields are always flat text
		const value = (container as Text).data;
		const span = findWordSpanOnLine(value, sel.focusOffset, true);
		if (!span) return; // no word left forward -- no-op
		const range = doc.createRange();
		range.setStart(container, span.from);
		range.setEnd(container, span.to);
		sel.removeAllRanges();
		sel.addRange(range);
		execCommandCompat(doc, 'insertText', transform(value.slice(span.from, span.to)));
	}

	// Ctrl-/ / Redo's own binding, when focus is in the title, a
	// frontmatter text/tag widget (contenteditable or the name/key
	// <input>), or a Bases cell (reuses the same DOM classes, see
	// BASES_TABLE_CONTAINER_SELECTOR's own comment) — none of these are
	// backed by the body's CM6 Editor, so editor.undo()/redo() can never
	// reach them no matter where focus is. execCommand('undo'/'redo')
	// targets whichever element currently has focus directly, the same
	// mechanism titleDeleteChar/propertyKeyDeleteChar already rely on
	// for 'delete'/'insertText' to stay integrated with that element's
	// own native undo stack — so this round-trips through that same
	// stack instead.
	//
	// Confirmed live: after undoing a Kill line, the body's own
	// editor.undo() (CM6) leaves a collapsed cursor at the kill point,
	// but the browser's native contenteditable/input undo manager
	// re-SELECTS the just-restored text instead — a genuine behavioral
	// difference between the two undo mechanisms, not something this
	// plugin asks for either way. Collapsed here (to the restored
	// range's own start, matching where the body's cursor lands) so
	// Undo's visible result stays consistent across every surface this
	// command now reaches, regardless of which underlying undo manager
	// is doing the work.
	private titleUndo(el: HTMLElement, redo: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		execCommandCompat(el.ownerDocument, redo ? 'redo' : 'undo');
		if (el.instanceOf(HTMLInputElement) || el.instanceOf(HTMLTextAreaElement)) {
			if (el.selectionStart !== el.selectionEnd) {
				const caret = el.selectionStart ?? 0;
				el.setSelectionRange(caret, caret);
			}
			return;
		}
		const sel = el.ownerDocument.getSelection();
		if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
		const range = sel.getRangeAt(0);
		range.collapse(true);
		sel.removeAllRanges();
		sel.addRange(range);
	}

	private titleCopyRegion(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		const sel = titleEl.ownerDocument.getSelection();
		if (!sel || sel.isCollapsed) return; // nothing selected
		const text = sel.toString();
		this.markActive = false;
		this.isKillChaining = false;
		if (sel.focusNode) sel.collapse(sel.focusNode, sel.focusOffset);
		this.updateKillCache(text);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
	}

	private titleKillRegion(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		const doc = titleEl.ownerDocument;
		const sel = doc.getSelection();
		if (!sel || sel.isCollapsed) return; // nothing selected
		const text = sel.toString();
		execCommandCompat(doc, 'delete'); // same undo-stack-integrated technique as titleKillLine/titleKillWord
		this.markActive = false;
		this.isKillChaining = false;
		this.updateKillCache(text);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
	}

	// Ctrl-Y (Yank) in the title: reads the OS clipboard (falling back to
	// the kill-ring if that throws, same as the body's own yank), then
	// inserts via execCommand('insertText', false, raw) — the insertion
	// counterpart to the 'delete' command used above, same undo-stack
	// integration. Replaces an active selection automatically.
	//
	// Embedded newlines need manual stripping: a kill-ring entry ending
	// in a newline hits a genuine Chromium contenteditable bug on insert
	// (confirmed to affect a real native Cmd-V paste identically) — the
	// selection's focus/anchor land on the title's own container element
	// instead of its text node afterward, and the title's native undo
	// stack silently stops working for every subsequent edit.
	private async titleYank(titleEl: HTMLElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		this.isKillChaining = false;
		let raw: string;
		try {
			raw = await navigator.clipboard.readText();
		} catch {
			raw = this.killCache;
		}
		if (!raw) return;
		const text = raw.replace(/\n/g, '');
		if (!text) return;

		this.titleGoalX = null;
		execCommandCompat(titleEl.ownerDocument, 'insertText', text);
		this.yankPopDomState = this.captureYankPopDomState(titleEl, 0);
	}

	// Shared by titleYank/titleYankPop/propertyKeyYank/propertyKeyYankPop
	// -- captures the snapshot yankPopDomState's own field comment
	// describes, right after a dispatch, for the NEXT M-y press to
	// compare against.
	private captureYankPopDomState(el: HTMLElement, ringIndex: number): { el: HTMLElement; focusNode: Node | null; focusOffset: number; text: string; ringIndex: number } {
		if (el.instanceOf(HTMLInputElement) || el.instanceOf(HTMLTextAreaElement)) {
			return { el, focusNode: null, focusOffset: el.selectionStart ?? 0, text: el.value, ringIndex };
		}
		const sel = el.ownerDocument.getSelection();
		return { el, focusNode: sel?.focusNode ?? null, focusOffset: sel?.focusOffset ?? 0, text: el.textContent ?? '', ringIndex };
	}

	// M-y for title/property-text/property-multi-input -- all three
	// share titleYank's own Selection-API mechanism already, so this
	// covers all of them too. Mirrors yankPop's CM6 design exactly,
	// just using execCommandCompat(doc, 'undo') in place of CM6's
	// `undo` command -- confirmed live this chains correctly here too
	// (project_upcoming_tasks memory's 2026-12-01 entry): one real
	// Ctrl-Z after an arbitrarily long M-y chain reverts it in a single
	// step via the widget's own native undo stack, no custom merge
	// logic needed.
	private titleYankPop(titleEl: HTMLElement) {
		const current = this.captureYankPopDomState(titleEl, -1); // ringIndex unused for the comparison itself
		if (!this.yankPopDomState || this.yankPopDomState.el !== current.el ||
			this.yankPopDomState.focusNode !== current.focusNode ||
			this.yankPopDomState.focusOffset !== current.focusOffset ||
			this.yankPopDomState.text !== current.text) return;
		if (this.killRing.length === 0) return;
		const doc = titleEl.ownerDocument;
		if (!execCommandCompat(doc, 'undo')) return;
		this._recenterStep = 0; // matches titleYank's own call site
		this.markActive = false;
		this.isKillChaining = false;

		const ringIndex = (this.yankPopDomState.ringIndex + 1) % this.killRing.length;
		const text = this.killRing[ringIndex].replace(/\n/g, '');
		this.titleGoalX = null;
		if (text) execCommandCompat(doc, 'insertText', text);
		this.yankPopDomState = this.captureYankPopDomState(titleEl, ringIndex);
	}

	// feat/pill-kill-word-yank-roundtrip: Kill word left/right on an
	// already-COMMITTED pill in a tags/list/aliases field — the whole
	// pill IS the "word" here, there's no partial-word concept within
	// one. Confirmed live that native Option-Backspace deletes the
	// pill outright (Option-Delete forward is a no-op) — deliberately
	// NOT mirrored as asymmetric: every other Kill word implementation
	// in this plugin always kills something and pushes it to the
	// kill-cache/clipboard, so both directions delete the pill here
	// too, differing only in which side of the kill-cache the text
	// joins (same `!forward` convention titleKillWord uses). Deletion
	// itself always dispatches a synthetic Backspace regardless of
	// direction — confirmed live this is the one pill-removal path
	// that responds to a synthetic dispatch at all; a real physical
	// Delete is a no-op on a pill either way, so there's no working
	// forward-specific equivalent to reach for.
	private propertyPillKillWord(pillEl: HTMLElement, forward: boolean) {
		const text = pillEl.textContent ?? '';
		if (!text) return;
		// isKillChaining must be set AFTER updateKillCache reads its OLD
		// value, not before — confirmed live as a real bug while building
		// this: setting it first made this call treat ITS OWN kill as "a
		// chain continuing from whatever isKillChaining already was"
		// (true leftover state from an unrelated earlier action), instead
		// of correctly deciding whether to start a fresh kill-cache entry.
		// Same order titleKillWord already uses.
		this.updateKillCache(text, !forward);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		pillEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
		this.isKillChaining = true;
	}

	// feat/pill-kill-word-yank-roundtrip: Yank while focus is on an
	// already-committed pill — the round-trip counterpart to
	// propertyPillKillWord above. Always appends a new pill at the
	// list's own end, the same place a newly-TYPED tag always commits
	// to: pill-to-pill reordering has no native equivalent at all, not
	// even for a human physically typing a new tag (Source Mode's raw
	// YAML is the only way to reorder one). Strips newlines first, same
	// as titleYank — a pill's own text is always flat, single-line.
	// Deliberately scoped to the PILL case only, not the trailing
	// composing input — Yank there already works correctly as plain
	// text insertion at the caret via PROPERTY_TEXT_LIKE_EDIT_SELECTOR's
	// own titleYank reuse (added in fix/property-multiselect-pill-command-fallthrough),
	// and overriding that to always auto-commit a new pill would break
	// the ordinary "paste into what I'm still typing" case.
	private async propertyPillYank(pillEl: HTMLElement) {
		let raw: string;
		try {
			raw = await navigator.clipboard.readText();
		} catch {
			raw = this.killCache;
		}
		if (!raw) return;
		const text = raw.replace(/\n/g, '');
		if (!text) return;

		const row = pillEl.closest<HTMLElement>(PROPERTY_ROW_SELECTOR);
		const input = row?.querySelector<HTMLElement>(PROPERTY_MULTISELECT_INPUT_SELECTOR);
		if (!input) return;
		input.focus();
		execCommandCompat(input.ownerDocument, 'insertText', text);
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		this.yankPopPillState = this.capturePillYankPopState(row!, input, 0);
	}

	// Shared by propertyPillYank/propertyPillYankPop -- the newly-
	// committed pill is always the LAST .multi-select-pill in the row
	// right after the Enter dispatch above (propertyPillYank's own
	// comment: "always appends a new pill at the list's own end").
	private capturePillYankPopState(row: HTMLElement, input: HTMLElement, ringIndex: number): { input: HTMLElement; pill: HTMLElement; ringIndex: number } | null {
		const pills = row.querySelectorAll<HTMLElement>(PROPERTY_MULTISELECT_PILL_SELECTOR);
		const pill = pills[pills.length - 1];
		return pill ? { input, pill, ringIndex } : null;
	}

	// M-y for an already-committed pill, reached via the composing
	// INPUT (confirmed live that's where focus actually lands right
	// after propertyPillYank's own commit, not the new pill itself).
	// No undo() to call -- a committed pill isn't tracked by any undo
	// stack -- so this removes the tracked pill via the same
	// synthetic-Backspace-on-the-pill technique propertyPillKillWord
	// already uses (confirmed live this works without real DOM focus
	// on that pill), then commits a fresh one with the next ring entry
	// the same way propertyPillYank does.
	private propertyPillYankPop(input: HTMLElement) {
		const row = input.closest<HTMLElement>(PROPERTY_ROW_SELECTOR);
		if (!row) return;
		const state = this.yankPopPillState;
		if (!state || state.input !== input || !state.pill.isConnected) return;
		const pills = row.querySelectorAll<HTMLElement>(PROPERTY_MULTISELECT_PILL_SELECTOR);
		if (pills[pills.length - 1] !== state.pill) return; // something else changed the pill list since
		if ((input.textContent ?? '') !== '') return; // something typed into the input since, chain broken
		if (this.killRing.length === 0) return;

		state.pill.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));

		const ringIndex = (state.ringIndex + 1) % this.killRing.length;
		const text = this.killRing[ringIndex].replace(/\n/g, '');
		if (!text) { this.yankPopPillState = null; return; }
		input.focus();
		execCommandCompat(input.ownerDocument, 'insertText', text);
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		this.yankPopPillState = this.capturePillYankPopState(row, input, ringIndex);
	}

	// Dispatches to whichever of Add-button/heading/title is actually
	// reachable, carrying targetX (body-space pixels) through as the
	// preserved goal column either way. Only reached from within Live
	// Preview with frontmatter present AND a visible panel (the
	// hasFrontmatter gate below) — Source Mode has no Properties UI to
	// route through at all, and escapeUpToTitle is reached directly in
	// that case.
	private escapeUpFromBodyToTitleOrProperties(editor: Editor, targetX: number) {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		// Canvas file-node has no MarkdownView -- title/body/Properties
		// all share editor.cm.dom's own document there (confirmed live,
		// same as escapeUpToTitle's own fallback), so that's the right
		// scope to search when view is absent.
		const container: ParentNode = view?.containerEl ?? editor.cm.dom.ownerDocument;
		const hasFrontmatter = this.getFirstBodyLine(editor) > 0;
		const addButton = hasFrontmatter
			? container.querySelector<HTMLElement>(PROPERTY_ADD_BUTTON_SELECTOR)
			: null;
		const heading = hasFrontmatter
			? container.querySelector<HTMLElement>(PROPERTY_HEADING_SELECTOR)
			: null;
		if (addButton && addButton.offsetParent !== null) {
			this.propertyGoalX = targetX;
			addButton.focus();
			return;
		}
		if (heading && heading.offsetParent !== null) {
			this.propertyGoalX = targetX;
			heading.focus();
			heading.ownerDocument.getSelection()?.removeAllRanges();
			return;
		}
		this.escapeUpToTitle(editor, targetX);
	}

	// The body and the title don't share the same pixel coordinate space
	// (the body has its own line-number gutter the title doesn't) —
	// normalize by each side's own line-start X, same convention as
	// titleMoveLineOrEscapeToBody's own opposite-direction crossing.
	private escapeUpToTitle(editor: Editor, targetX: number) {
		const cm = editor.cm;
		const doc = cm.dom.ownerDocument;
		// A window can contain more than one `.inline-title` at once
		// (another leaf/pane, hover preview, linked view) — scope the
		// lookup to the active view's own container.
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const titleScopeEl = view?.containerEl ?? doc;
		const title = titleScopeEl.querySelector<HTMLElement>(TITLE_SELECTOR);
		if (!title) return;

		const bodyLineStartX = cm.coordsAtPos(0)?.left;
		const titleStartX = title.getBoundingClientRect().left;
		const adjustedX = bodyLineStartX != null ? targetX - bodyLineStartX + titleStartX : targetX;

		this.titleGoalX = adjustedX;
		title.focus();
		const titleRect = title.getBoundingClientRect();
		const targetY = titleRect.bottom - 1; // aim at the title's last visual line
		// Clamp to the title's own actual box: a short, unwrapped title
		// is often narrower than the body.
		const clampedX = Math.min(Math.max(adjustedX, titleRect.left), titleRect.right - 1);
		const range = (doc as unknown as { caretRangeFromPoint(x: number, y: number): Range | null })
			.caretRangeFromPoint(clampedX, targetY);
		if (range && title.contains(range.startContainer)) {
			const sel = doc.getSelection();
			sel?.removeAllRanges();
			sel?.addRange(range);

			// The ambiguous VL-boundary offset always renders via
			// whichever adjacent line comes first in text order — we're
			// always landing on the title's LAST (bottommost) visual
			// line here, so nudge forward if the default-rendered rect
			// isn't that one.
			const landedRects = sel ? Array.from(sel.getRangeAt(0).getClientRects()) : [];
			if (landedRects.length > 1) {
				const targetRect = landedRects.reduce((a, b) => (b.top > a.top ? b : a));
				if (Math.abs(landedRects[0].top - targetRect.top) >= 1) {
					sel?.modify('move', 'right', 'character');
				}
			}
		}
	}

	// checkCallback-based Properties sample: reuses titleMoveLine as-is
	// for the text value-edit widget's own multi-line visual-line move
	// (same contenteditable + Selection API, no title-specific
	// assumption baked in) — restores the pre-move selection when it
	// turns out to be a true no-op, same as the archive implementation.
	private propertyValueEditMoveLine(valueEl: HTMLElement, forward: boolean): boolean {
		const sel = valueEl.ownerDocument.getSelection();
		if (!sel || sel.rangeCount === 0) return false;
		const anchorNode = sel.anchorNode, anchorOffset = sel.anchorOffset;
		const focusNode = sel.focusNode, focusOffset = sel.focusOffset;
		const moved = this.titleMoveLine(valueEl, forward);
		if (!moved && anchorNode && focusNode) {
			(sel as unknown as { setBaseAndExtent(aNode: Node, aOff: number, fNode: Node, fOff: number): void })
				.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
		}
		return moved;
	}


	// True when the Selection's own focus sits at the very start of el's
	// text content — used by propertyMoveCharOrNoop below to detect the
	// multi-select trailing input's own left boundary, where native
	// ArrowLeft hands focus off to the preceding pill instead of staying
	// in place the way Selection.modify does at any other character
	// boundary.
	private isSelectionAtStartOf(el: HTMLElement): boolean {
		const sel = el.ownerDocument.getSelection();
		if (!sel || !sel.focusNode) return false;
		const range = el.ownerDocument.createRange();
		range.selectNodeContents(el);
		try {
			range.setEnd(sel.focusNode, sel.focusOffset);
		} catch {
			return false;
		}
		return range.toString().length === 0;
	}

	// Ctrl-B/F's own dispatcher for PROPERTY_CURSOR_PNBF_SELECTOR (text/
	// multi-select/date-type). date/datetime are a true no-op (same
	// platform wall as Ctrl-P/N). Text and multi-select both reuse
	// titleMoveChar as-is — both are a real contenteditable with the
	// same Selection API, no title-specific assumption baked in.
	// Multi-select additionally hands focus to the preceding pill when
	// Ctrl-B is pressed at the trailing input's own left boundary
	// (empty-selection start), matching native ArrowLeft's own behavior
	// there — skipped while a mark is active, since extending across
	// this boundary has no defined meaning.
	private propertyMoveCharOrNoop(el: HTMLElement, forward: boolean) {
		if (el.matches(PROPERTY_DATE_TYPE_SELECTOR)) return;
		if (!forward && !this.markActive && el.matches(PROPERTY_MULTISELECT_INPUT_SELECTOR) && this.isSelectionAtStartOf(el)) {
			const prevPill = el.previousElementSibling as HTMLElement | null;
			if (prevPill?.matches(PROPERTY_MULTISELECT_PILL_SELECTOR)) prevPill.focus();
			return;
		}
		this.titleMoveChar(el, forward);
	}

	// Word left's own identical escape from the multi-select trailing
	// input's own left boundary to the preceding pill — found live as a
	// real gap while documenting Word left/right's title/Properties/
	// Bases coverage: a real physical Option-Left there already escapes
	// to the preceding pill (same as plain ArrowLeft, already handled by
	// propertyMoveCharOrNoop above), but titleMoveWord's own
	// Selection.modify('word') has the same "can't cross a sibling DOM
	// boundary" limitation plain Selection.modify('character') always
	// had before that fix. Word right has no equivalent — the trailing
	// input is always the last element, nothing follows it to escape
	// into either way (same scoping as the char-level version).
	private propertyMoveWordOrEscapeToPill(el: HTMLElement, forward: boolean) {
		if (!forward && !this.markActive && el.matches(PROPERTY_MULTISELECT_INPUT_SELECTOR) && this.isSelectionAtStartOf(el)) {
			const prevPill = el.previousElementSibling as HTMLElement | null;
			if (prevPill?.matches(PROPERTY_MULTISELECT_PILL_SELECTOR)) prevPill.focus();
			return;
		}
		this.titleMoveWord(el, forward);
	}

	// Property NAME (key) editing's own char movement — a plain
	// <input type="text">, NOT a contenteditable, so document.getSelection()
	// doesn't apply to its internal text at all. Works through the
	// input's own selectionStart/End/Direction triple instead, which
	// plays the same anchor/focus role a native Selection's anchor/focus
	// does for the contenteditable case. Signatures below accept
	// TextEditableElement (not just HTMLInputElement) since
	// HTMLTextAreaElement exposes the exact same selectionStart/End/
	// Direction/value/setSelectionRange surface -- this is also what the
	// generic `plainTextarea` matrix surface reuses for any plain
	// <textarea> (e.g. Excalidraw's own text-editing widget).
	private propertyKeyCaret(el: TextEditableElement): number {
		return el.selectionDirection === 'backward' ? (el.selectionStart ?? 0) : (el.selectionEnd ?? 0);
	}

	private propertyKeyAnchor(el: TextEditableElement): number {
		return el.selectionDirection === 'backward' ? (el.selectionEnd ?? 0) : (el.selectionStart ?? 0);
	}

	// Mirrors Selection.modify's own 'move' vs 'extend' branch: mark
	// inactive fully collapses to target; mark active grows from the
	// existing anchor instead.
	private propertyKeySelect(el: TextEditableElement, target: number) {
		if (!this.markActive) {
			el.setSelectionRange(target, target);
			return;
		}
		const anchor = this.propertyKeyAnchor(el);
		const start = Math.min(anchor, target);
		const end = Math.max(anchor, target);
		el.setSelectionRange(start, end, target >= anchor ? 'forward' : 'backward');
	}

	private propertyKeyMoveChar(el: TextEditableElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.isKillChaining = false;
		this.plainTextareaGoalColumn = null; // horizontal-intent move, not a vertical-goal continuation
		const caret = this.propertyKeyCaret(el);
		const target = forward ? Math.min(caret + 1, el.value.length) : Math.max(caret - 1, 0);
		this.propertyKeySelect(el, target);
	}

	// Despite the name, this only ever looks at the WHOLE value
	// (el.value.length/0), never at any notion of "line" -- correct for
	// a plain <input> (always single-line, so "line" and "whole value"
	// coincide) and, not coincidentally, exactly what cursor-top/
	// cursor-bottom need too (jump to the start/end of the whole value,
	// crossing any embedded newlines) -- see those cells' own comments
	// below for why they reuse this same function for plainTextarea.
	private propertyKeyMoveToLineBoundary(el: TextEditableElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.isKillChaining = false;
		this.plainTextareaGoalColumn = null; // horizontal-intent move, not a vertical-goal continuation
		this.propertyKeySelect(el, forward ? el.value.length : 0);
	}

	// Multi-line counterpart of propertyKeyMoveToLineBoundary above, for
	// a plainTextarea's own LOGICAL (\n-delimited) lines -- jumping to
	// the whole value's start/end like the single-line version above
	// would be wrong for a <textarea> with more than one line. Visual-
	// line-wrap-awareness (matching real Home/End inside a <textarea>
	// exactly) is intentionally NOT attempted here: that needs a hidden
	// mirror-div pixel-measurement technique (no Selection API/
	// getClientRects() inside a <textarea> to measure with, unlike
	// titleMoveToLineBoundary's contenteditable equivalent), deferred
	// until there's a real need for it.
	private plainTextareaLineBounds(value: string, offset: number): { start: number; end: number } {
		const start = value.lastIndexOf('\n', offset - 1) + 1; // 0 if no earlier \n
		const nextNewline = value.indexOf('\n', offset);
		const end = nextNewline === -1 ? value.length : nextNewline;
		return { start, end };
	}

	private plainTextareaMoveToLineBoundary(el: HTMLTextAreaElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.isKillChaining = false;
		this.plainTextareaGoalColumn = null; // horizontal-intent move, not a vertical-goal continuation
		const { start, end } = this.plainTextareaLineBounds(el.value, this.propertyKeyCaret(el));
		this.propertyKeySelect(el, forward ? end : start);
	}

	// Ctrl-P/N inside a plainTextarea: same logical-line restriction as
	// plainTextareaMoveToLineBoundary above. plainTextareaGoalColumn is
	// a plain character-offset-within-line (not a pixel X), persisted
	// across a consecutive Ctrl-P/N run the same way titleGoalX is, so
	// crossing a short line in the middle of a run doesn't lose the
	// original column. A no-op at the first/last line, matching
	// ANY_ITEM_SELECTION_NOOP's "claim and no-op" convention elsewhere
	// for a target with nowhere further to go.
	private plainTextareaMoveLine(el: HTMLTextAreaElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.isKillChaining = false;
		const value = el.value;
		const caret = this.propertyKeyCaret(el);
		const current = this.plainTextareaLineBounds(value, caret);
		const column = this.plainTextareaGoalColumn ?? (caret - current.start);

		let targetStart: number, targetEnd: number;
		if (forward) {
			if (current.end >= value.length) { this.plainTextareaGoalColumn = null; return; } // already the last line
			targetStart = current.end + 1;
			const nextNewline = value.indexOf('\n', targetStart);
			targetEnd = nextNewline === -1 ? value.length : nextNewline;
		} else {
			if (current.start === 0) { this.plainTextareaGoalColumn = null; return; } // already the first line
			targetEnd = current.start - 1; // the \n just before this line
			targetStart = value.lastIndexOf('\n', targetEnd - 1) + 1;
		}

		const target = targetStart + Math.min(column, targetEnd - targetStart);
		this.propertyKeySelect(el, target);
		this.plainTextareaGoalColumn = column; // persist across a consecutive run
		// Record this as the last intentional move so the 'selectionchange'
		// listener can tell it apart from some other, uninstrumented caret
		// move -- see _plainTextareaLastVerticalMove's own field comment.
		this._plainTextareaLastVerticalMove = { el, caret: target };
	}

	// Ctrl-K inside a plainTextarea: same logical-line restriction as
	// plainTextareaMoveLine/plainTextareaMoveToLineBoundary above — kills to
	// the end of the current logical (\n-delimited) line only, NOT to the
	// end of the whole value (propertyKeyKillLine's own convention, correct
	// for a single-line property NAME/value but wrong here: confirmed live
	// as a real bug in a genuinely multi-line <textarea> like Excalidraw's
	// own text widget, where it silently deleted every following line too).
	// Mirrors the body's own resolveKillLineRangeNonTable: caret before the
	// line's own end kills just the rest of that line; caret already at the
	// line's own end kills the single \n instead, joining with the next
	// line (real Emacs semantics) — no smartJoin equivalent here, since a
	// plainTextarea has no Markdown leading-whitespace concept to trim.
	private plainTextareaKillLine(el: HTMLTextAreaElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		this.plainTextareaGoalColumn = null;
		const caret = this.propertyKeyCaret(el);
		const value = el.value;
		const { end: lineEnd } = this.plainTextareaLineBounds(value, caret);

		let killTo: number;
		if (caret < lineEnd) killTo = lineEnd;
		else if (lineEnd < value.length) killTo = lineEnd + 1; // also consume the \n, joining with the next line
		else { el.setSelectionRange(caret, caret); return; } // already at the very end of the value

		el.setSelectionRange(caret, killTo);
		const killedText = value.slice(caret, killTo);
		const doc = el.ownerDocument;
		execCommandCompat(doc, 'delete');
		this.updateKillCache(killedText);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		this.isKillChaining = true;
	}

	// Alt-B/Alt-F: reuses findWordSpanOnLine (word-segmentation.ts) — the
	// body's own Emacs word-motion engine, operating directly on the
	// input's .value string — rather than titleMoveWord's native
	// Selection.modify('word', ...), which has no equivalent for a plain
	// <input>'s internal text. No-ops at the value's own start/end.
	private propertyKeyMoveWord(el: TextEditableElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.isKillChaining = false;
		this.plainTextareaGoalColumn = null; // horizontal-intent move, not a vertical-goal continuation
		const caret = this.propertyKeyCaret(el);
		const span = findWordSpanOnLine(el.value, caret, forward);
		const target = span ? (forward ? span.to : span.from) : caret;
		this.propertyKeySelect(el, target);
	}

	// Ctrl-Space: arms markActive and collapses to the current caret —
	// the input-selection equivalent of titleSetMark.
	private propertyKeySetMark(el: TextEditableElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.plainTextareaGoalColumn = null; // arming the mark is not a vertical-goal continuation
		const caret = this.propertyKeyCaret(el);
		this.markActive = true;
		el.setSelectionRange(caret, caret);
	}

	// Mod-A: selects the whole current value, the input-selection
	// equivalent of CM6's own selectAll (see that function's own comment).
	// No table-cell concept here (a plain <input>/<textarea> is never a
	// Live Preview table cell), so unlike selectAll this never needs the
	// inTable branch — it's always the "select everything" case.
	private propertyKeySelectAll(el: TextEditableElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.plainTextareaGoalColumn = null; // selecting everything is not a vertical-goal continuation
		this.isKillChaining = false;
		el.select();
		this.markActive = true;
	}

	// Ctrl-T for a generic plainTextarea/plainInput — a brand-new, self-
	// contained implementation operating on a plain string + offsets,
	// NOT a reuse/generalization of resolveTransposeCharsRangeInView
	// above (that function is coupled to a real CM6 EditorView's own
	// line/doc model, not directly reusable here). Mirrors its exact
	// algorithm and edge cases though (end-of-line swaps the line's own
	// last two clusters rather than crossing into the next line; a
	// non-first line's own start swaps with the previous line's own
	// \n instead; absolute document start is a no-op), scoped to this
	// plugin's own logical (\n-delimited) line concept via
	// plainTextareaLineBounds — same scoping plainTextareaKillLine
	// already uses. For a plainInput there is never a \n, so the
	// "line" is always the whole value, same as the CM6 version's
	// single-line case. findClusterBreak is a pure string function (no
	// EditorState needed), so it's reused as-is for surrogate-pair/
	// grapheme safety without any custom Unicode logic of its own.
	private resolvePlainTextTransposeCharsRange(value: string, pos: number):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; insert: string } {
		const { start, end } = this.plainTextareaLineBounds(value, pos);
		if (pos === end) {
			const text = value.slice(start, end);
			const localMid = findClusterBreak(text, text.length, false);
			const localFrom = findClusterBreak(text, localMid, false);
			if (localFrom === localMid) return { kind: 'noop' }; // fewer than two clusters
			const insert = text.slice(localMid) + text.slice(localFrom, localMid);
			return { kind: 'found', from: start + localFrom, to: end, insert };
		}
		if (pos === 0) return { kind: 'noop' }; // absolute value start, nothing before
		const lineText = value.slice(start, end);
		const localPos = pos - start;
		const from = pos === start ? pos - 1 : findClusterBreak(lineText, localPos, false) + start;
		const to = findClusterBreak(lineText, localPos, true) + start;
		const insert = value.slice(pos, to) + value.slice(from, pos);
		return { kind: 'found', from, to, insert };
	}

	// execCommandCompat('insertText', ...) replaces the selection it's
	// given and leaves the native caret at the end of the inserted text
	// -- since `insert` is always exactly (to - from) long (a pure
	// swap, never a length change), that's already `to`, matching
	// real Ctrl-T's own resulting caret position with no extra
	// setSelectionRange call needed (same reliance on execCommand's
	// own native placement propertyKeyYank above already uses).
	private propertyKeyTransposeChars(el: TextEditableElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.plainTextareaGoalColumn = null;
		this.isKillChaining = false;
		this.markActive = false;
		const result = this.resolvePlainTextTransposeCharsRange(el.value, this.propertyKeyCaret(el));
		if (result.kind === 'noop') return;
		el.setSelectionRange(result.from, result.to);
		execCommandCompat(el.ownerDocument, 'insertText', result.insert);
	}

	// Pure (no dispatch): forward-only word search across el.value's own
	// logical (\n-delimited) lines -- same role as
	// findWordTargetPlainTextForTransform above, reusing the identical
	// findWordSpanOnLine primitive, but walking plainTextareaLineBounds
	// instead of an Editor's own line model (this file's established
	// generic-surface substitute, same one plainTextareaKillLine/
	// propertyKeyMoveWord already use).
	private findWordTargetInPlainTextValue(value: string, from: number): { kind: 'noMove' } | { kind: 'found'; from: number; to: number } {
		let pos = from;
		for (;;) {
			const { start, end } = this.plainTextareaLineBounds(value, pos);
			const span = findWordSpanOnLine(value.slice(start, end), pos - start, true);
			if (span) return { kind: 'found', from: start + span.from, to: start + span.to };
			if (end >= value.length) return { kind: 'noMove' }; // no more lines
			pos = end + 1; // skip the \n, continue searching on the next logical line
		}
	}

	// Alt-U/L/C for a generic plainTextarea/plainInput -- a brand-new
	// implementation (not a reuse of transformWord above, which is
	// coupled to a real CM6 EditorView/Selection), but the exact same
	// DWIM (do-what-i-mean) rule: a non-empty selection transforms that
	// whole span verbatim; an empty selection instead transforms the
	// next word found by searching forward from the caret
	// (findWordTargetInPlainTextValue above) -- same real-Emacs
	// divergence transformWord's own comment documents (the whole word,
	// not point-to-end). One shared function serves uppercase/
	// lowercase/capitalize-word, parameterized by `transform`, mirroring
	// transformWord's own single-dispatcher shape. Assumes the
	// transform never changes the span's own length (same assumption
	// transformWordOrSelectionNonTable's own comment makes) -- execCommand's
	// native end-of-insertion caret placement then already matches the
	// original span's own `to`, no extra setSelectionRange call needed
	// (same reliance propertyKeyTransposeChars above already uses).
	private propertyKeyTransformWord(el: TextEditableElement, transform: (s: string) => string) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.plainTextareaGoalColumn = null;
		this.isKillChaining = false;
		this.markActive = false;
		const start = el.selectionStart ?? 0;
		const end = el.selectionEnd ?? 0;
		let from: number, to: number;
		if (start !== end) {
			from = start; to = end;
		} else {
			const wordResult = this.findWordTargetInPlainTextValue(el.value, start);
			if (wordResult.kind === 'noMove') return;
			from = wordResult.from; to = wordResult.to;
		}
		el.setSelectionRange(from, to);
		execCommandCompat(el.ownerDocument, 'insertText', transform(el.value.slice(from, to)));
	}

	// Ctrl-G: clears markActive and collapses to the current caret — the
	// input-selection equivalent of titleKeyboardQuit. Does NOT touch
	// focus itself; the native Escape dispatch at the call site handles
	// the actual exit to item-selection mode.
	private propertyKeyKeyboardQuit(el: TextEditableElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.plainTextareaGoalColumn = null;
		const caret = this.propertyKeyCaret(el);
		this.markActive = false;
		el.setSelectionRange(caret, caret);
	}

	// Ctrl-K: kills from caret to the end of the value, ignoring any
	// active region — same "always from point" convention as
	// titleKillLine.
	private propertyKeyKillLine(el: TextEditableElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		this.plainTextareaGoalColumn = null;
		const caret = this.propertyKeyCaret(el);
		const doc = el.ownerDocument;
		if (caret >= el.value.length) { el.setSelectionRange(caret, caret); return; } // already at the end
		el.setSelectionRange(caret, el.value.length);
		const killedText = el.value.slice(caret, el.value.length);
		execCommandCompat(doc, 'delete');
		this.updateKillCache(killedText);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		this.isKillChaining = true;
	}

	// Alt-Backspace/Alt-D: kills one word left/right from the caret,
	// discarding any active region first. prepend = !forward matches
	// titleKillWord's own buffer-order convention for consecutive kills.
	private propertyKeyKillWord(el: TextEditableElement, forward: boolean) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		this.plainTextareaGoalColumn = null;
		const doc = el.ownerDocument;
		const caret = this.propertyKeyCaret(el);
		const span = findWordSpanOnLine(el.value, caret, forward);
		const target = span ? (forward ? span.to : span.from) : caret;
		if (target === caret) return; // already at the value's own start/end
		el.setSelectionRange(Math.min(caret, target), Math.max(caret, target));
		const killedText = el.value.slice(Math.min(caret, target), Math.max(caret, target));
		execCommandCompat(doc, 'delete');
		this.updateKillCache(killedText, !forward);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		this.isKillChaining = true;
	}

	// Ctrl-D: deletes the character after point, ignoring the mark
	// entirely (matches titleDeleteChar). If a non-empty selection
	// already exists, deletes exactly that; if collapsed, extends one
	// character forward first, then deletes.
	private propertyKeyDeleteChar(el: TextEditableElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		this.plainTextareaGoalColumn = null;
		const doc = el.ownerDocument;
		if (el.selectionStart === el.selectionEnd) {
			const caret = el.selectionStart ?? 0;
			if (caret >= el.value.length) return; // already at the value's own end
			el.setSelectionRange(caret, caret + 1);
		}
		execCommandCompat(doc, 'delete');
	}

	// Alt-W (Copy region): copies the active selection without mutating
	// the value, same as titleCopyRegion.
	private propertyKeyCopyRegion(el: TextEditableElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		if (el.selectionStart === el.selectionEnd) return; // nothing selected
		const text = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
		this.markActive = false;
		this.isKillChaining = false;
		this.plainTextareaGoalColumn = null;
		const caret = this.propertyKeyCaret(el);
		el.setSelectionRange(caret, caret);
		this.updateKillCache(text);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
	}

	// Ctrl-W (Kill region): same as titleKillRegion, operating on the
	// input's own active selectionStart/End rather than a native
	// Selection.
	private propertyKeyKillRegion(el: TextEditableElement) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		if (el.selectionStart === el.selectionEnd) return; // nothing selected
		const doc = el.ownerDocument;
		const text = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
		execCommandCompat(doc, 'delete');
		this.markActive = false;
		this.isKillChaining = false;
		this.plainTextareaGoalColumn = null;
		this.updateKillCache(text);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
	}

	// Ctrl-Y (Yank): reads the OS clipboard (falling back to the
	// kill-ring if that throws, same as titleYank), replacing any active
	// selection. Strips embedded newlines for the same reason titleYank
	// does -- the property NAME input (and title) are genuinely single-
	// line, so an embedded newline would only corrupt the value; a plain
	// <textarea> can legitimately hold multiple lines, so its own
	// `plainTextarea` cell below passes stripNewlines=false instead.
	private async propertyKeyYank(el: TextEditableElement, stripNewlines = true) {
		this._recenterStep = 0; // see onload's own focusin/selectionchange listeners' comment for why keyboard-driven widget entry/caret-move needs an explicit reset too
		this.markActive = false;
		this.isKillChaining = false;
		this.plainTextareaGoalColumn = null;
		let raw: string;
		try {
			raw = await navigator.clipboard.readText();
		} catch {
			raw = this.killCache;
		}
		if (!raw) return;
		const text = stripNewlines ? raw.replace(/\n/g, '') : raw;
		if (!text) return;
		execCommandCompat(el.ownerDocument, 'insertText', text);
		this.yankPopDomState = this.captureYankPopDomState(el, 0);
	}

	// M-y for the property NAME field (plain <input>) and, with
	// stripNewlines=false, a generic plainTextarea -- see titleYankPop's
	// own comment for the shared design. Default stripNewlines=true
	// matches propertyKeyYank's own default, same single-line reasoning.
	private propertyKeyYankPop(el: TextEditableElement, stripNewlines = true) {
		const current = this.captureYankPopDomState(el, -1);
		if (!this.yankPopDomState || this.yankPopDomState.el !== current.el ||
			this.yankPopDomState.focusOffset !== current.focusOffset ||
			this.yankPopDomState.text !== current.text) return;
		if (this.killRing.length === 0) return;
		const doc = el.ownerDocument;
		if (!execCommandCompat(doc, 'undo')) return;
		this._recenterStep = 0; // matches propertyKeyYank's own call site
		this.markActive = false;
		this.isKillChaining = false;

		const ringIndex = (this.yankPopDomState.ringIndex + 1) % this.killRing.length;
		const raw = this.killRing[ringIndex];
		const text = stripNewlines ? raw.replace(/\n/g, '') : raw;
		if (text) execCommandCompat(doc, 'insertText', text);
		this.yankPopDomState = this.captureYankPopDomState(el, ringIndex);
	}

	// Item-selection mode's own row/heading/Add-button targets only ever
	// respond to a REAL physical arrow key (Ctrl-B/F/N/P are this
	// plugin's own Emacs-style aliases, meaningless to Obsidian's native
	// row-navigation listener on their own) — so claiming the key here
	// means translating it ourselves, the same mechanism the archive
	// Scope-push implementation needed for this exact case (see its own
	// bind() comment on why a plain "return false" / unclaimed key isn't
	// enough: there's nothing downstream listening for Ctrl-N itself).
	// Shared by moveCursorUp/Down/Left/Right: detects the same real
	// multi-cell `is-selected` rectangle transformMulticellSelection reacts
	// to. Confirmed live: a physical arrow key collapses this rectangle and
	// moves from its edge in one step, but this plugin's own
	// cursor-up/down/left/right previously left the rectangle untouched and
	// moved only the anchor cell's own cursor -- showing a stale multi-cell
	// selection AND this plugin's own moved caret at once, since no real
	// cursor is visible while a multi-cell selection is active.
	//
	// Deliberately does NOT scope the lookup to "the active cell's own
	// table" via editor.activeCM the way transformMulticellSelection does --
	// confirmed live (non-deterministically reproducible across otherwise
	// identical runs) that editor.activeCM briefly equals editor.cm right
	// after a cell-crossing move, before Obsidian has (re)mounted the new
	// active cell's own inner CM6 view; `editor.cm.domAtPos` doesn't help
	// either, confirmed live it fails to resolve into the table widget's
	// own DOM at all. A plain global class query has none of this race --
	// confirmed reliable in the exact runs where both of the above failed
	// -- and a stray unrelated table elsewhere in the same note having its
	// own leftover `is-selected` state while the cursor sits inside a
	// DIFFERENT table isn't a real scenario: Obsidian only ever tracks one
	// such rectangle at a time, and entering a different table's cell
	// already clears it.
	private hasActiveMulticellSelection(editor: Editor): boolean {
		if (!editor.inTableCell) return false;
		return activeDocument.querySelectorAll('td.is-selected, th.is-selected').length >= 2;
	}

	// Plain (non-evacuating) redispatch -- safe whenever `key` is NOT also
	// separately bound to the SAME command as `commandId` reaching this
	// (see isKeyBoundToCommand below). Widened from the original Arrow-
	// only union to `string` so cursor-home/cursor-end's bare Home/End
	// can reuse it too, not just cursor-up/down/left/right's bare Arrows.
	private nativeKeyFallback(el: HTMLElement, key: string) {
		this.suppressNativeArrowFallback = true;
		try {
			el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
		} finally {
			this.suppressNativeArrowFallback = false;
		}
	}

	// A "Column-aware" Key Upgrade binds a bare Arrow/Home/End key directly
	// to the SAME command whose checkCallback is asking (not just to its
	// Ctrl-N/P/A/E-style QSA alias) -- in that case nativeKeyFallback's own
	// dispatch is self-defeating: it re-enters this exact command's
	// checkCallback before reaching Obsidian's own native row-navigation
	// listener at all (confirmed live; suppressNativeArrowFallback above
	// only stops the resulting infinite recursion, it doesn't make the
	// dispatch reach anywhere useful, since once ANY command claims a
	// hotkey Obsidian's Keymap consumes it unconditionally regardless of a
	// recursive call's own return value). Generalized from the original
	// cursor-up/down-only, Arrow-only check to any commandId x (modifiers,
	// key) pair, so it also covers cursor-home/end and, via
	// redispatchWithEvacuation below, page-up/page-down/set-mark (whose
	// own bound key IS the fallback target, not a separate alias -- see
	// that function's own comment). Checked once per keypress, not
	// cached -- Key Upgrades/hotkeys can be changed live from Settings.
	private isKeyBoundToCommand(commandId: string, modifiers: string[], key: string): boolean {
		const hotkeyManager = (this.app as unknown as { hotkeyManager?: HotkeyManagerLike }).hotkeyManager;
		const hotkeys = hotkeyManager?.getHotkeys(`${this.manifest.id}:${commandId}`);
		const normalized = [...modifiers].sort().join(',');
		return !!hotkeys?.some(hk => hk.key === key && [...hk.modifiers].sort().join(',') === normalized);
	}

	// The self-collision case nativeKeyFallback can't resolve on its own:
	// commandId's OWN binding IS the exact key we need Bases' (or any
	// other JS-listener-driven surface's) native handler to see. Since
	// once bound Obsidian's Keymap swallows that key unconditionally
	// (same dispatch-mechanism finding as everywhere else in this
	// codebase), the only way a fresh redispatch of the SAME key can
	// reach the native listener is to momentarily make Obsidian forget
	// the binding exists, dispatch, then put it back -- all synchronously,
	// so the window where it's genuinely unbound never outlives this one
	// call (not observable from the Hotkeys settings panel, confirmed
	// live against Obsidian 1.16.0's own setHotkeys/onTrigger/bake --
	// see HotkeyManagerLike's own comment above). `commandId`'s own
	// currently-bound hotkeys are redispatched as-is (not a fixed key
	// like nativeKeyFallback's callers pass) because for page-up/
	// page-down/set-mark there IS no separate "native key equivalent"
	// distinct from whatever is actually bound -- that binding IS the
	// physical key Bases' own listener is already watching for.
	private redispatchWithEvacuation(commandId: string, el: HTMLElement) {
		const hotkeyManager = (this.app as unknown as { hotkeyManager?: HotkeyManagerLike }).hotkeyManager;
		const fullId = `${this.manifest.id}:${commandId}`;
		const original = hotkeyManager?.getHotkeys(fullId);
		if (!hotkeyManager || !original || original.length === 0) return;
		const isMac = Platform.isMacOS || Platform.isIosApp; // same convention as settings.ts's isMacStyle
		try {
			hotkeyManager.setHotkeys(fullId, []);
			for (const hk of original) {
				// 'Mod' is Obsidian's own cross-platform alias -- it means
				// Cmd/metaKey on macOS and Ctrl/ctrlKey everywhere else. An
				// explicit 'Ctrl'/'Meta' entry (distinct from 'Mod') is left
				// as the literal key it names, same as formatHotkey's own
				// MAC_MOD lookup in settings.ts does for display.
				el.dispatchEvent(new KeyboardEvent('keydown', {
					key: hk.key,
					ctrlKey: hk.modifiers.includes('Ctrl') || (hk.modifiers.includes('Mod') && !isMac),
					metaKey: hk.modifiers.includes('Meta') || (hk.modifiers.includes('Mod') && isMac),
					altKey: hk.modifiers.includes('Alt'),
					shiftKey: hk.modifiers.includes('Shift'),
					bubbles: true,
					cancelable: true,
				}));
			}
		} finally {
			hotkeyManager.setHotkeys(fullId, original);
		}
	}

	// Manual replacement for native row-to-row focus movement, used only
	// when isKeyBoundToCommand makes the dispatch-based fallback
	// unreachable. Mirrors propertyHeadingCtrlN's own direction (first row
	// <-> heading) and propertyAddButtonEscapeToBody's sibling (last row <->
	// Add-button) -- rows are plain DOM siblings within their own shared
	// container (confirmed live), so previous/nextElementSibling is enough.
	private propertyRowMoveUp(el: HTMLElement) {
		// Canvas file-node has no MarkdownView -- the Properties panel
		// lives in el's own document there, same fallback shape as
		// titleMoveLineOrEscapeToBody's own container resolution.
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const container: ParentNode = view?.containerEl ?? el.ownerDocument;
		if (el.matches(PROPERTY_ADD_BUTTON_SELECTOR)) {
			const rows = container.querySelectorAll(PROPERTY_ROW_SELECTOR);
			(rows[rows.length - 1] as HTMLElement | undefined)?.focus();
			return;
		}
		const prevRow = el.previousElementSibling as HTMLElement | null;
		if (prevRow?.matches(PROPERTY_ROW_SELECTOR)) {
			prevRow.focus();
			return;
		}
		container.querySelector<HTMLElement>(PROPERTY_HEADING_SELECTOR)?.focus();
	}

	private propertyRowMoveDown(el: HTMLElement) {
		const nextRow = el.nextElementSibling as HTMLElement | null;
		if (nextRow?.matches(PROPERTY_ROW_SELECTOR)) {
			nextRow.focus();
			return;
		}
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const container: ParentNode = view?.containerEl ?? el.ownerDocument;
		container.querySelector<HTMLElement>(PROPERTY_ADD_BUTTON_SELECTOR)?.focus();
	}

	// Ctrl-P/N's own dispatcher once we already know focus is somewhere
	// inside PROPERTY_CURSOR_LR_SELECTOR. date/datetime are a true no-op
	// (confirmed platform wall). The name/key-edit input and multi-select
	// have no multi-line concept of their own, so they're a no-op here
	// too whenever this even runs -- and it only ever does while no
	// suggester is visibly open: Obsidian's own built-in suggester (the
	// same one backing the command palette/quick switcher) pushes its
	// own app.keymap Scope the instant it's shown, registering Ctrl-N/P
	// itself (see project_checkcallback_property_suggester_ctrl_np_swallowed
	// memory) -- so this checkCallback never runs while it's up, and
	// Obsidian's native handling takes over navigating/cycling the
	// suggester instead, with a correctly-working Enter-commit, confirmed
	// live to need zero code from this plugin.
	private propertyMoveLineOrNoop(el: HTMLElement, forward: boolean) {
		if (el.matches(PROPERTY_DATE_TYPE_SELECTOR)) return;
		if (el.matches(PROPERTY_KEY_EDIT_SELECTOR)) return;
		if (el.matches(PROPERTY_MULTISELECT_INPUT_SELECTOR)) return;
		this.propertyValueEditMoveLine(el, forward);
	}

	// Ctrl-P on the Properties heading: escapes to the title, landing at
	// its goal-column equivalent if one survived the Properties detour
	// (propertyGoalX, in body-space), or at the title's own end
	// otherwise. Mirrors escapeUpToTitle's own landing logic
	// (caretRangeFromPoint + the ambiguous-VL nudge), just reached from
	// the heading instead of the body.
	private propertyHeadingEscapeToTitle(heading: HTMLElement) {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const scopeEl = view?.containerEl ?? heading.ownerDocument;
		const title = scopeEl.querySelector<HTMLElement>(TITLE_SELECTOR);
		if (!title) return;
		title.focus();
		const doc = title.ownerDocument;
		const sel = doc.getSelection();

		// Canvas file-node has no MarkdownView -- fall back to the lone
		// editor in the heading's own document, same shape as
		// titleMoveLineOrEscapeToBody's own escape-to-body direction.
		const editor = view?.editor ?? findEditorInDocument(heading.ownerDocument);
		if (this.propertyGoalX != null && editor) {
			const cm = editor.cm;
			const bodyLineStartX = cm.coordsAtPos(editor.posToOffset({ line: this.getFirstBodyLine(editor), ch: 0 }))?.left;
			const titleStartX = title.getBoundingClientRect().left;
			const adjustedX = bodyLineStartX != null ? this.propertyGoalX - bodyLineStartX + titleStartX : this.propertyGoalX;
			this.propertyGoalX = null;
			this.titleGoalX = adjustedX;
			const titleRect = title.getBoundingClientRect();
			const targetY = titleRect.bottom - 1;
			const clampedX = Math.min(Math.max(adjustedX, titleRect.left), titleRect.right - 1);
			const range = (doc as unknown as { caretRangeFromPoint(x: number, y: number): Range | null })
				.caretRangeFromPoint(clampedX, targetY);
			if (range && title.contains(range.startContainer)) {
				sel?.removeAllRanges();
				sel?.addRange(range);
				const landedRects = sel ? Array.from(sel.getRangeAt(0).getClientRects()) : [];
				if (landedRects.length > 1) {
					const targetRect = landedRects.reduce((a, b) => (b.top > a.top ? b : a));
					if (Math.abs(landedRects[0].top - targetRect.top) >= 1) {
						sel?.modify('move', 'right', 'character');
					}
				}
				return;
			}
			// Landing failed (hit-test fell outside the title) — fall
			// through to the default end-of-title landing below.
		}

		this.propertyGoalX = null;
		sel?.modify('move', 'forward', 'documentboundary');
	}

	// Ctrl-N on the Properties heading: when expanded with at least one
	// row, focuses the first row directly; otherwise falls back to
	// propertyAddButtonEscapeToBody (it only ever uses its element
	// argument for the body-landing fallback, so the heading works just
	// as well there as the real Add-button). Doesn't itself depend on
	// propertyGoalX.
	private propertyHeadingCtrlN(heading: HTMLElement) {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const container: ParentNode = view?.containerEl ?? heading.ownerDocument;
		const addButton = container.querySelector<HTMLElement>(PROPERTY_ADD_BUTTON_SELECTOR);
		if (addButton && addButton.offsetParent !== null) {
			const firstRow = container.querySelector<HTMLElement>(PROPERTY_ROW_SELECTOR);
			if (firstRow) {
				firstRow.focus();
				return;
			}
		}
		this.propertyAddButtonEscapeToBody(heading);
	}

	// Ctrl-N on the Properties Add-button: lands in the body at the
	// preserved goal column (propertyGoalX, already in body-space) if
	// one survived the Properties detour, reusing the same CM6
	// goalColumn-seeding technique titleMoveLineOrEscapeToBody's own
	// body-landing uses. Falls back to plain native ArrowDown delegation
	// (lands at the body's real first line, ch 0) when there's no
	// preserved goal.
	private propertyAddButtonEscapeToBody(addButton: HTMLElement) {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		// Canvas file-node has no MarkdownView -- fall back to the lone
		// editor in the Add-button's own document, same shape as
		// titleMoveLineOrEscapeToBody's own escape-to-body direction.
		const editor = view?.editor ?? findEditorInDocument(addButton.ownerDocument);
		if (this.propertyGoalX == null || !editor) {
			addButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
			return;
		}
		const cm = editor.cm;
		const firstLineCoords = cm.coordsAtPos(editor.posToOffset({ line: this.getFirstBodyLine(editor), ch: 0 }));
		if (!firstLineCoords) {
			addButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
			return;
		}
		const targetY = (firstLineCoords.top + firstLineCoords.bottom) / 2;
		const targetX = this.propertyGoalX;
		this.propertyGoalX = null;
		const pos = cm.posAtCoords({ x: targetX, y: targetY }, false);
		if (pos == null) {
			editor.focus();
			return;
		}
		const rect = cm.contentDOM.getBoundingClientRect();
		const goalColumnToSeed = targetX - rect.left;
		cm.dispatch({
			selection: EditorSelection.create(
				[EditorSelection.cursor(pos, 1, undefined, goalColumnToSeed)],
				0,
			),
			scrollIntoView: true,
			userEvent: 'move',
		});
		// focus() last, not first: same landing-flash mechanism as
		// titleMoveLineOrEscapeToBody (EditorView.focus() synchronously
		// redraws CM6's cursor widget against whatever selection the view
		// CURRENTLY holds) — calling it before dispatch() paints the
		// body's stale/default selection first, which the
		// getBoundingClientRect() read above forces the browser to flush.
		editor.focus();
	}

	// Wrapper: see reconcileSecondaryRangesAfterTableCrossing's own doc
	// comment for why this runs after every LEFT/RIGHT/UP/DOWN whose
	// current position starts outside a table cell (multi-cursor + table
	// boundary policy).
	private moveCursorLeft(editor: Editor) {
		if (this.markActive) {
			this.extendMarkHorizontalChar(editor, false);
			return;
		}
		if (editor.inTableCell && this.hasActiveMulticellSelection(editor)) {
			this.nativeKeyFallback(activeDocument.activeElement as HTMLElement, 'ArrowLeft');
			return;
		}
		const startedInTable = editor.inTableCell;
		this.moveCursorLeftImpl(editor);
		if (!startedInTable) this.reconcileSecondaryRangesAfterTableCrossing(editor);
	}

	private moveCursorLeftImpl(editor: Editor) {
		const cursor = editor.getCursor();

		if (editor.inTableCell) {
			const line = editor.getLine(cursor.line);
			const startOfCell = getStartOfCellContent(line, cursor.ch);
			const endOfCell = getEndOfCellContent(line, cursor.ch);
			if (startOfCell === endOfCell || cursor.ch <= startOfCell) {
				this.moveToLeftCellEnd(editor);
			} else {
				editor.exec('goLeft');
			}
			return;
		}

		if (this.isLivePreviewMode(editor) && cursor.ch === 0 && cursor.line > 0
				&& this.isPositionInTable(editor, cursor.line - 1, 1)) {
			const targetLine = cursor.line - 1;
			const lineText   = editor.getLine(targetLine);
			const lastCell   = getRightmostCellIndex(lineText);
			const endCh      = getEndOfCellContentByCellIndex(lineText, lastCell);
			this.setCursorViaCm(editor, targetLine, endCh);
			return;
		}
		editor.exec('goLeft');
	}


	private moveCursorRight(editor: Editor) {
		if (this.markActive) {
			this.extendMarkHorizontalChar(editor, true);
			return;
		}
		if (editor.inTableCell && this.hasActiveMulticellSelection(editor)) {
			this.nativeKeyFallback(activeDocument.activeElement as HTMLElement, 'ArrowRight');
			return;
		}
		const startedInTable = editor.inTableCell;
		this.moveCursorRightImpl(editor);
		if (!startedInTable) this.reconcileSecondaryRangesAfterTableCrossing(editor);
	}

	private moveCursorRightImpl(editor: Editor) {
		const cursor = editor.getCursor();

		if (editor.inTableCell) {
			const line = editor.getLine(cursor.line);
			const endOfCell = getEndOfCellContent(line, cursor.ch);
			if (cursor.ch >= endOfCell) {
				this.moveToRightCellStart(editor);
			} else {
				editor.exec('goRight');
			}
			return;
		}

		if (this.isLivePreviewMode(editor) && cursor.ch >= editor.getLine(cursor.line).length
				&& this.isPositionInTable(editor, cursor.line + 1, 1)) {
			this.moveCursorDownIntoTable(editor);
			return;
		}
		editor.exec('goRight');
	}


	// Alt-F / Alt-B — forward-word/backward-word. forward=true lands the caret
	// right after the found word's last character (mirroring Emacs's own
	// "forward-word always stops at a word end" convention); forward=false
	// lands right before the found word's first character. See
	// moveCursorWordInTable/moveCursorWordPlainText further below for the two
	// underlying search strategies (table cell vs. everything else).
	private moveCursorWord(editor: Editor, forward: boolean) {
		if (this.markActive) {
			this.extendMarkWord(editor, forward);
			return;
		}
		if (editor.inTableCell) {
			this.moveCursorWordInTable(editor, forward);
			return;
		}
		this.moveCursorWordPlainText(editor, forward);
	}


	//===========================================================================
	// Ctrl-A — Home helpers
	//===========================================================================

	// In-cell Home: VL edge (if visualLineMovement) → smart home → sub-line start → left cell.
	// Multi-cursor-safe: computes each existing inner-view range's own
	// target independently (pure, no dispatch) via computeHomeTargetInCell
	// below, same shape as moveCursorWordPlainText's own multi-cursor loop
	// — no native CM6 command involved here either, just coordinate/text
	// math, so every range's target is knowable up front.
	private moveCursorHomeInTable(editor: Editor) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) {
			// Fallback: no-op if inner view is unavailable (cursor not in LP table cell).
			return;
		}
		this.dispatchInCellMotion(
			inner,
			range => this.computeHomeTargetInCell(inner, range),
			() => this.moveToLeftCellEnd(editor),
		);
	}

	// Pure (no dispatch) per-range Home target within the current cell.
	// 'exit' means this range is at the cell's own first sub-line start —
	// pressing Home again means leaving this cell (a different inner view)
	// via moveToLeftCellEnd.
	private computeHomeTargetInCell(inner: EditorView, range: SelectionRange):
			{ kind: 'exit' } | { kind: 'stay'; pos: number; assoc?: -1 | 1 } {
		const head    = range.head;
		const subLine = inner.state.doc.lineAt(head);

		// First sub-line: skip leading whitespace to reach content start.
		// Middle/last sub-lines: content starts right after the \n boundary.
		const isFirstSubLine = subLine.number === 1;
		const startOfSubLine = isFirstSubLine
			? subLine.from + subLine.text.search(/\S|$/)
			: subLine.from;

		if (head <= startOfSubLine) {
			if (isFirstSubLine) return { kind: 'exit' };
			return { kind: 'stay', pos: startOfSubLine };
		}

		// VL step: when on VL2+ within a sub-line, move to the VL left edge first.
		if (this.settings.visualLineMovement) {
			// Use assoc to pick the correct side at wrap points: assoc=-1 means the cursor
			// is visually at the right end of VL_N, so coordsAtPos with side=-1 returns VL_N
			// coords. Without this, default side=1 would return VL_N+1 coords and make the
			// VL step appear to be a no-op (vlStartPos === head).
			const assoc = range.assoc;
			const coords = inner.coordsAtPos(head, assoc < 0 ? -1 : 1);
			if (coords) {
				// x=0 is left of all inner-view content; posAtCoords snaps to the leftmost
				// character on the current visual line. y = midpoint of that line (height ≈ 18 px).
				const vlStartPos = inner.posAtCoords({ x: 0, y: coords.top + 9 }, false);
				if (vlStartPos !== null && vlStartPos > startOfSubLine && head > vlStartPos) {
					return { kind: 'stay', pos: vlStartPos };
				}
			}
		}

		// Smart home: apply prefix detection on content slice (from startOfSubLine).
		const contentText    = subLine.text.slice(startOfSubLine - subLine.from);
		const smartHomeInner = startOfSubLine + this.getBeginningOfLinePosition(contentText, head - startOfSubLine);

		if (head > smartHomeInner) return { kind: 'stay', pos: smartHomeInner };
		return { kind: 'stay', pos: startOfSubLine };
	}


	private moveCursorHomeInTableSourceMode(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);
		const info = getInCellLineInfo(line, cursor.ch);
		if (!info) return;

		if (info.isEmpty || cursor.ch <= info.startOfInCellLine) {
			if (info.lineType === 'single' || info.lineType === 'first') {
				this.moveToLeftCellEndSourceMode(editor);
			}
			return;
		}

		const bounds = getCellBounds(line, cursor.ch);
		if (!bounds) return;
		const cellContent = line.slice(info.startOfInCellLine, bounds.close);
		const smartHomePos = info.startOfInCellLine + this.getBeginningOfLinePosition(cellContent, cursor.ch - info.startOfInCellLine);

		if (cursor.ch > smartHomePos) {
			editor.setCursor({ line: cursor.line, ch: smartHomePos });
			return;
		}
		editor.setCursor({ line: cursor.line, ch: info.startOfInCellLine });
	}


	// Non-table Home: visual-line-aware 2-step home, markdown-aware smart home.
	// Loops over every existing selection range (not just the primary one) so
	// pressing Home with multiple cursors active moves each of them to its
	// own line's Home position instead of collapsing to a single cursor.
	private moveCursorHomeNonTable(editor: Editor) {
		const cm = editor.cm;
		if (!cm) {
			// No cm: smart home only, single cursor (multi-cursor is a CM6-level
			// concept — nothing to loop over without cm.state.selection).
			const cursor = editor.getCursor();
			const line = editor.getLine(cursor.line);
			const position = this.getBeginningOfLinePosition(line, cursor.ch);
			editor.setCursor({ line: cursor.line, ch: position });
			return;
		}
		this.setCursorsViaCm(editor, (range) => this.computeHomeTargetNonTable(editor, cm, range));
	}

	// Pure (no dispatch) per-range Home target outside a table — same VL-step
	// then Smart-Home logic moveCursorHomeNonTable always used inline, pulled
	// out so extendMarkHome (Set-mark) can reuse it unchanged: the target is
	// already a pure function of (line text, current ch), not separate
	// mutable step-counter state, so extending under Set-mark needs no
	// different Smart-Home behavior at all — just a different dispatch shape
	// (range extend instead of cursor collapse) built from the same target.
	private computeHomeTargetNonTable(editor: Editor, cm: EditorView, range: SelectionRange): { pos: number; assoc?: -1 | 1 } {
		const pos = editor.offsetToPos(range.head);
		const lineText = editor.getLine(pos.line);
		if (this.settings.visualLineMovement) {
			const lineFrom = editor.posToOffset({ line: pos.line, ch: 0 });
			const vlStart = cm.moveToLineBoundary(range, false, true);
			const vlCh = vlStart.head - lineFrom;
			// Only treat as VL2+ if vlCh is past the smart home position.
			// Prevents widget decorations (e.g. footnote [^1]: ) from causing a false VL dispatch.
			const lineSmartHomePos = this.getBeginningOfLinePosition(lineText, lineText.length || 1);

			if (vlStart.head !== range.head && vlCh > lineSmartHomePos) {
				// Case (1a): VL2+, not at VL left edge -> move to VL left edge.
				return { pos: vlStart.head, assoc: vlStart.assoc as -1 | 1 };
			}
			// Case (1b): VL2+ at left edge, or Case (2): VL1 -> fall through to smart home.
		}

		// Smart home: content start -> ch=0.
		const position = this.getBeginningOfLinePosition(lineText, pos.ch);
		return { pos: editor.posToOffset({ line: pos.line, ch: position }) };
	}


	//===========================================================================
	// Ctrl-E — End helpers
	//===========================================================================

	// In-cell End: VL edge (if visualLineMovement) → sub-line end → right cell.
	// Multi-cursor-safe — see moveCursorHomeInTable's own identical note.
	private moveCursorEndInTable(editor: Editor) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) {
			// Fallback: no-op if inner view is unavailable (cursor not in LP table cell).
			return;
		}
		this.dispatchInCellMotion(
			inner,
			range => this.computeEndTargetInCell(inner, range),
			() => this.moveToRightCellStart(editor),
		);
	}

	// Pure (no dispatch) per-range End target within the current cell.
	// 'exit' means this range is at the cell's own last sub-line end —
	// pressing End again means leaving this cell via moveToRightCellStart.
	private computeEndTargetInCell(inner: EditorView, range: SelectionRange):
			{ kind: 'exit' } | { kind: 'stay'; pos: number; assoc?: -1 | 1 } {
		const head    = range.head;
		const subLine = inner.state.doc.lineAt(head);

		// Last sub-line: trim trailing whitespace; non-last: end is at \n boundary.
		const isLastSubLine = subLine.number === inner.state.doc.lines;
		const endOfSubLine  = isLastSubLine
			? subLine.from + subLine.text.trimEnd().length
			: subLine.to;

		if (head >= endOfSubLine) {
			if (isLastSubLine) return { kind: 'exit' };
			return { kind: 'stay', pos: head }; // first/middle at end: no-op
		}

		// VL step: when on a non-last VL within the sub-line, move to the VL right edge first.
		if (this.settings.visualLineMovement) {
			const vlEnd = inner.moveToLineBoundary(range, true, true);
			if (vlEnd.head !== head && vlEnd.head < endOfSubLine) {
				return { kind: 'stay', pos: vlEnd.head, assoc: vlEnd.assoc as -1 | 1 };
			}
		}

		return { kind: 'stay', pos: endOfSubLine };
	}


	private moveCursorEndInTableSourceMode(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);

		// Cursor is before the first pipe (outside any cell): snap to cell 0 content start.
		if (cursor.ch === 0) {
			const targetCh = getChByCellIndex(line, 0);
			if (targetCh !== -1) editor.setCursor({ line: cursor.line, ch: targetCh });
			return;
		}

		const info = getInCellLineInfo(line, cursor.ch);
		if (!info) return;

		if (info.isEmpty || cursor.ch >= info.endOfInCellLine) {
			if (info.lineType === 'single' || info.lineType === 'last') {
				this.moveToRightCellStartSourceMode(editor);
			} else if (cursor.ch > info.endOfInCellLine) {
				// 'first' or 'middle' with cursor strictly inside <br> text: skip to next segment's end.
				const brLen = line.slice(info.endOfInCellLine).match(/^<[bB][rR]>([ \t]*)/)?.[0].length ?? 0;
				if (brLen > 0) {
					const nextInfo = getInCellLineInfo(line, info.endOfInCellLine + brLen);
					if (nextInfo) editor.setCursor({ line: cursor.line, ch: nextInfo.endOfInCellLine });
				}
			}
			// 'first' or 'middle' at exactly endOfInCellLine: do nothing.
			return;
		}
		editor.setCursor({ line: cursor.line, ch: info.endOfInCellLine });
	}


	// Non-table End: visual-line-aware 2-step end.
	// Loops over every existing selection range the same way
	// moveCursorHomeNonTable above does, for the same multi-cursor reason.
	private moveCursorEndNonTable(editor: Editor) {
		const cm = editor.cm;
		if (!cm) {
			// No cm: single cursor (see moveCursorHomeNonTable's identical fallback).
			const cursor = editor.getCursor();
			const line = editor.getLine(cursor.line);
			if (cursor.ch !== line.length) {
				editor.setCursor({ line: cursor.line, ch: line.length });
			}
			return;
		}
		this.setCursorsViaCm(editor, (range) => this.computeEndTargetNonTable(editor, cm, range));
	}

	// Pure (no dispatch) per-range End target outside a table — see
	// computeHomeTargetNonTable's identical note on why this is pulled out
	// (reused unchanged by extendMarkEnd). Returning null means "already at
	// the logical line end, nothing to move" — the collapsing caller
	// (setCursorsViaCm) skips the dispatch for that range; the extending
	// caller leaves that range's head untouched.
	private computeEndTargetNonTable(editor: Editor, cm: EditorView, range: SelectionRange): { pos: number; assoc?: -1 | 1 } | null {
		if (this.settings.visualLineMovement) {
			const vlEnd = cm.moveToLineBoundary(range, true, true);
			if (vlEnd.head !== range.head) {
				// Not yet at VL end: move to VL end.
				return { pos: vlEnd.head, assoc: vlEnd.assoc as -1 | 1 };
			}
			// Fell through: already at VL end.
		}
		// visualLineMovement OFF, or already at VL end -> move to logical line end.
		const pos = editor.offsetToPos(range.head);
		const lineText = editor.getLine(pos.line);
		if (pos.ch === lineText.length) return null;
		return { pos: editor.posToOffset({ line: pos.line, ch: lineText.length }) };
	}


	//===========================================================================
	// Entry points: Ctrl-P / Ctrl-N
	//===========================================================================

	// Bare native goUp/goDown can silently drop the live SelectionRange.goalColumn
	// when clamped at a document boundary (cursor already on the first/last
	// line, so the command can't actually move it) — @codemirror/commands still
	// returns a fresh selection for the identical position, but without the
	// goalColumn field, discarding the column a later table re-entry depends on
	// (computeRowCrossPixelGoal reads it straight off this same field). Confirmed
	// via direct logging: pressing goDown at EOF measured goalColumn going from
	// a real pixel value to undefined despite the cursor not moving at all.
	// Restores the pre-call goalColumn onto the post-call selection whenever the
	// position provably didn't change and the command itself didn't set its own.
	private execPreservingGoalColumn(editor: Editor, command: 'goUp' | 'goDown'): void {
		const cm = editor.cm;
		// This is the generic fast path: reached only when the caller has
		// already confirmed main itself isn't crossing a table boundary this
		// step (moveCursorUpImpl/DownImpl route that case to
		// moveCursorUpIntoTable/DownIntoTable instead, before ever reaching
		// here). editor.exec('goUp'/'goDown') below has no per-row
		// table-entry awareness for any OTHER range in the selection — only
		// those main-only helpers provide that — so a secondary range
		// sitting right at a table's edge would otherwise skip over the
		// entire table in one jump instead of landing in its first/last row.
		// Confirmed live: the skipped range's final position then happens to
		// read as "not in table" again, same as main's, so a later
		// post-motion table-status comparison (reconcileSecondaryRangesAfterTableCrossing)
		// can't catch it — this has to be filtered out beforehand instead.
		this.dropSecondariesAboutToCrossTableBoundary(editor, command === 'goDown' ? 1 : -1);
		const beforeCursor = editor.getCursor();
		const beforeGoal = cm?.state?.selection?.main?.goalColumn;
		editor.exec(command);
		if (beforeGoal === undefined || !cm?.state) return;
		const afterCursor = editor.getCursor();
		if (afterCursor.line !== beforeCursor.line || afterCursor.ch !== beforeCursor.ch) return;
		const main = cm.state.selection.main;
		if (main.goalColumn !== undefined) return;
		// Restore the goalColumn onto main only, keeping every other range
		// (multi-cursor) exactly as exec just left it — this dispatch used
		// to always collapse to a single range regardless of how many were
		// active (same class of bug as everywhere else in this file).
		const ranges = cm.state.selection.ranges.map(range =>
			range === main
				? EditorSelection.cursor(main.head, main.assoc, undefined, beforeGoal)
				: range
		);
		cm.dispatch({ selection: EditorSelection.create(ranges, cm.state.selection.mainIndex) });
	}

	// Multi-cursor + table-boundary policy, called from
	// execPreservingGoalColumn's own generic UP/DOWN fast path right before
	// editor.exec('goUp'/'goDown') — see that function's own doc comment for
	// why this has to run beforehand rather than after, unlike
	// reconcileSecondaryRangesAfterTableCrossing's own after-the-fact check.
	// Uses only the CURRENT (pre-motion) selection, so — unlike a before/after
	// position diff — it needs no range-identity tracking across the
	// dispatch (EditorSelection always keeps its ranges sorted by position,
	// so index-based before/after correspondence isn't reliable once a range
	// jumps far enough to cross another range's position).
	private dropSecondariesAboutToCrossTableBoundary(editor: Editor, verticalDirection: 1 | -1) {
		const cm = editor.cm;
		if (!cm) return;
		const sel = cm.state.selection;
		if (sel.ranges.length <= 1) return;
		const main = sel.main;
		const mainPos = editor.offsetToPos(main.head);
		const mainWillCross = this.isPositionInTable(editor, mainPos.line + verticalDirection, 1);
		const kept = sel.ranges.filter(range => {
			if (range === main) return true;
			const pos = editor.offsetToPos(range.head);
			return this.isPositionInTable(editor, pos.line + verticalDirection, 1) === mainWillCross;
		});
		if (kept.length === sel.ranges.length) return;
		cm.dispatch({
			selection: EditorSelection.create(kept, kept.indexOf(main)),
			userEvent: 'move',
		});
	}

	// Wrapper: see reconcileSecondaryRangesAfterTableCrossing's own doc
	// comment for why this runs after every LEFT/RIGHT/UP/DOWN whose
	// current position starts outside a table cell (multi-cursor + table
	// boundary policy). Set-mark extension bypasses all of this entirely —
	// see extendMarkVertically's own doc comment for why it needs none of
	// the drop/collapse machinery below.
	private moveCursorUp(editor: Editor) {
		if (this.markActive) {
			this.extendMarkVertically(editor, false);
			return;
		}
		if (editor.inTableCell && this.hasActiveMulticellSelection(editor)) {
			this.nativeKeyFallback(activeDocument.activeElement as HTMLElement, 'ArrowUp');
			return;
		}
		const startedInTable = editor.inTableCell;
		this.moveCursorUpImpl(editor);
		if (!startedInTable) this.reconcileSecondaryRangesAfterTableCrossing(editor);
	}

	private moveCursorUpImpl(editor: Editor) {
		const cursor = editor.getCursor();

		const firstBodyLine = this.getFirstBodyLine(editor);
		if (cursor.line === firstBodyLine || !this.isLivePreviewMode(editor)) {
			const cm = editor.cm;
			const beforeCoords = cursor.line === firstBodyLine ? cm?.coordsAtPos(editor.posToOffset(cursor)) : null;
			// Captured BEFORE exec, not after — CM6 resets goalColumn to
			// null as part of its own top-of-document handling once
			// 'goUp' hits "nowhere further to go," which would otherwise
			// silently lose a wide column from an earlier Ctrl-P chain
			// exactly when escaping to the title needs it most.
			const goalColumnBeforeExec = cm?.state?.selection?.main?.goalColumn;
			this.execPreservingGoalColumn(editor, 'goUp');
			if (beforeCoords) {
				const afterCoords = cm?.coordsAtPos(editor.posToOffset(editor.getCursor()));
				if (afterCoords && Math.abs(afterCoords.top - beforeCoords.top) < 1) {
					// Prefer the pre-exec goal column over the current
					// cursor's own X — on a short/blank line the current
					// X may have already collapsed to ch 0, forgetting a
					// wider column from several Ctrl-P presses back.
					const rect = cm?.contentDOM.getBoundingClientRect();
					const targetX = (goalColumnBeforeExec !== undefined && rect) ? rect.left + goalColumnBeforeExec : beforeCoords.left;
					this.escapeUpFromBodyToTitleOrProperties(editor, targetX);
				}
			}
			return;
		}

		if (editor.inTableCell) {
			this.moveCursorUpInTable(editor);
			return;
		}
		if (this.isPositionInTable(editor, cursor.line - 1, 1)) {
			this.moveCursorUpIntoTable(editor);
			return;
		}

		// Enter a blockquote/callout from a line directly below it that is no
		// longer part of it — not just a blank line: Markdown doesn't require
		// a blank line to end a blockquote/callout, a block-starting construct
		// (list marker, ordered list, checkbox, heading, fenced code block,
		// etc.) ends it too, per CommonMark's laziness rules, with no blank
		// line needed (live-confirmed: the physical ↑ key enters/expands the
		// callout from any of those, but this plugin's own UP used to pass
		// straight through since it only checked "current line is blank").
		// goUp skips over the collapsed widget; setCursor triggers LP expansion (same mechanism as goLeft).
		// Precondition: current line is NOT itself part of the quote/callout
		// (a blank line never is, so this subsumes the old blank-only check).
		// Detection: syntax tree at end of the line has HyperMD-quote (covers > lines and lazy continuation).
		if (!this.isLineInQuote(editor, cursor.line) &&
			this.isLineInQuote(editor, cursor.line - 1)) {
			const prevLine = cursor.line - 1;
			const prevLen  = editor.getLine(prevLine).length;
			editor.setCursor({ line: prevLine, ch: Math.min(cursor.ch, prevLen) });
			return;
		}

		if (this.isLineSkippableWidget(editor.getLine(cursor.line - 1))) {
			this.setCursorViaCm(editor, cursor.line - 1, 0);
			return;
		}

		this.execPreservingGoalColumn(editor, 'goUp');
	}


	private moveCursorDown(editor: Editor) {
		if (this.markActive) {
			this.extendMarkVertically(editor, true);
			return;
		}
		if (editor.inTableCell && this.hasActiveMulticellSelection(editor)) {
			this.nativeKeyFallback(activeDocument.activeElement as HTMLElement, 'ArrowDown');
			return;
		}
		const startedInTable = editor.inTableCell;
		this.moveCursorDownImpl(editor);
		if (!startedInTable) this.reconcileSecondaryRangesAfterTableCrossing(editor);
	}

	//===========================================================================
	// Set-mark (Ctrl-Space / Ctrl-G) — Ctrl-N/P (first increment),
	// Ctrl-B/F/A/E (second increment)
	//===========================================================================

	// Extends every range's own selection one line up/down instead of just
	// moving a collapsed cursor — real Emacs's own Set-mark semantics, via
	// CM6's own anchor/head (no separate mark position is ever stored; see
	// markActive's own doc comment). No primary/secondary distinction is
	// needed anywhere here, unlike plain (non-mark) multi-cursor table
	// crossing: a range extending from inside a cell can only ever be
	// sharing that cell with other ranges also confined to it (the
	// pre-existing "all ranges share one view" invariant), so each range's
	// own crossing is independent of every other range's.
	//
	// No table-aware logic needed at all for the outer-view case, which was
	// NOT expected going in — confirmed live: an un-focused table in Live
	// Preview renders as one collapsed visual block for the outer view's
	// own purposes, so EditorView.moveVertically already treats the whole
	// table as a single visual line and skips straight past it in one
	// call — the table's own rows end up inside the region exactly like a
	// mouse-drag selection already renders it, which native Shift+cursor
	// cannot do. A hand-rolled "scan past the whole table" fallback was
	// built and tested first (an isPositionInTable-driven version mirroring
	// table-navigation.ts's own exitTable scan) but turned out to be
	// entirely redundant once this was discovered, so it was removed
	// rather than kept as unreachable insurance.
	private extendMarkVertically(editor: Editor, forward: boolean) {
		const inner = editor.activeCM;
		const view = (editor.inTableCell && inner && inner !== editor.cm) ? inner : editor.cm;
		const sel = view.state.selection;
		const ranges = sel.ranges.map(range => {
			// A range's own goalColumn is only meaningful as "the column to
			// preserve" when it's the product of a previous vertical move —
			// a genuine pixel offset from the content area's left edge can
			// never be negative. Confirmed live: a real mouse-drag selection's
			// resulting range carries goalColumn = -1 natively (not
			// undefined/no-goal), which moveVertically otherwise trusts
			// as-is, making every first extend after a drag land at column 0
			// regardless of where the drag's own head actually was.
			const startRange = (range.goalColumn ?? 0) < 0
				? EditorSelection.range(range.anchor, range.head)
				: range;
			const head = view.moveVertically(startRange, forward);
			return EditorSelection.range(range.anchor, head.head, head.goalColumn, head.bidiLevel ?? undefined, head.assoc);
		});
		view.dispatch({ selection: EditorSelection.create(ranges, sel.mainIndex), userEvent: 'select.uch', scrollIntoView: true });
	}

	// Generic extend-dispatch helper for HOME/End's *outer* (non-table) case:
	// calls computeTarget once per existing range (computeHomeTargetNonTable/
	// computeEndTargetNonTable — the exact same pure functions the plain,
	// collapsing path already uses, since Smart-Home's target is a pure
	// function of (line text, current ch), not separate step-counter state,
	// so there's nothing different to compute here under Set-mark), and
	// extends range.anchor -> target.pos instead of collapsing to a cursor.
	// A null target leaves that one range untouched ("already there");
	// skips the dispatch entirely if no range changed, mirroring
	// setCursorsViaCm's own no-op guard.
	private extendMarkHorizontalLine(editor: Editor, computeTarget: (range: SelectionRange) => { pos: number; assoc?: -1 | 1 } | null) {
		const cm = editor.cm;
		const sel = cm.state.selection;
		let changed = false;
		const ranges = sel.ranges.map(range => {
			const target = computeTarget(range);
			if (!target) return range;
			changed = true;
			return EditorSelection.range(range.anchor, target.pos, undefined, undefined, target.assoc);
		});
		if (!changed) return;
		cm.dispatch({ selection: EditorSelection.create(ranges, sel.mainIndex), userEvent: 'select.uch', scrollIntoView: true });
	}

	// Generic extend-dispatch helper for HOME/End's *in-cell* case: calls
	// computeResult once per existing inner-view range (computeHomeTargetInCell/
	// computeEndTargetInCell, unmodified) and extends to its 'stay' target.
	// 'exit' (the cell's own first/last sub-line boundary) clamps instead of
	// delegating to the plain path's onPrimaryExit — a single CM6 range
	// can't span this cell's own inner EditorState and the outer one, so
	// extending to an adjacent cell is structurally impossible (same
	// reasoning as extendMarkVertically's own in-cell clamp).
	private extendMarkInCell(inner: EditorView, computeResult: (range: SelectionRange) => { kind: 'exit' } | { kind: 'stay'; pos: number; assoc?: -1 | 1 }) {
		const sel = inner.state.selection;
		let changed = false;
		const ranges = sel.ranges.map(range => {
			const result = computeResult(range);
			if (result.kind === 'exit' || result.pos === range.head) return range;
			changed = true;
			return EditorSelection.range(range.anchor, result.pos, undefined, undefined, result.assoc);
		});
		if (!changed) return;
		inner.dispatch({ selection: EditorSelection.create(ranges, sel.mainIndex), userEvent: 'select.uch', scrollIntoView: true });
	}

	//===========================================================================
	// Add cursor above/below (Option/Alt-↑/↓ candidate)
	//===========================================================================

	// Native Obsidian's own 'editor:add-cursor-below'/'-above' were confirmed
	// (live, via E2E) to mis-step vertically. Two separate findings, not one:
	// (1) native steps by LOGICAL line + character column, not by visual
	// (soft-wrapped) line/pixel goal-column — confirmed by placing the cursor
	// mid-way through a long word-wrapped line and pressing 'below': it jumps
	// straight to the exact same character column on the NEXT LOGICAL line,
	// skipping every remaining visual sub-line of the current one, rather
	// than moving to the next visual line the way a plain arrow-key Down
	// press (and this plugin's own Ctrl-N/P) would. This is a deliberate
	// difference from ordinary vertical motion, not an accident, and matches
	// the real use case for "add a cursor per line to batch-edit several
	// lines" better than visual-line stepping would. (2) despite that
	// correct design, native's own line-index arithmetic has a genuine
	// off-by-one bug — confirmed live across multiple different line
	// lengths — that skips an extra logical line every press (e.g. line 0 ->
	// line 2 -> line 4, never landing on 1 or 3). This plugin re-implements
	// the *intended* behavior directly instead of reusing any native
	// primitive: next/previous logical line (CM6's own Text.lineAt/Text.line,
	// not moveVertically), column clamped by character count against that
	// line's own length (not a pixel goal-column) — no memory of any
	// "original" column is kept across presses, by design (confirmed
	// explicitly acceptable: repeated presses aren't guaranteed to be
	// consecutive, so remembering an original intent across a clamp isn't a
	// coherent idea here the way goalColumn is for real pixel-based vertical
	// motion) — each press just clamps whatever the current primary's own
	// column actually is against the next/previous line's own length. At a
	// document boundary (no further logical line in that direction), clamps
	// within the current line to its own start/end, matching native's own
	// confirmed (non-buggy) behavior there.
	//
	// Only ever adds ONE new cursor relative to the current primary (every
	// other range in the selection is left untouched) and makes the new
	// cursor primary — pressing again stacks one more line further in the
	// same direction. markActive is left exactly as it was: if a mark was
	// already active, the new cursor is added as a fresh, not-yet-extended
	// mark point (anchor === head, ready to grow on the next Ctrl-N/P), since
	// extendMarkVertically already treats every range in the selection
	// uniformly — no special-casing needed here for that to work.
	//
	// userEvent is 'select.uch' (this plugin's own standard tag for a
	// programmatic selection-shape change, same as extendMarkVertically etc.)
	// rather than bare 'select' — confirmed live this isn't just cosmetic:
	// a bare-'select'-tagged dispatch into a table cell's own inner view
	// silently lost the OLDEST range on the second+ add-cursor press inside
	// that cell (e.g. [0,74] -> [0,74,93] regressed to just [74,93]), while
	// a real Option/Alt-click adding a cursor the same way (confirmed via a
	// monkey-patched dispatch to inspect its actual transaction) tags
	// itself 'select.pointer' and never loses a range. Rewriting only the
	// userEvent tag (nothing else) on an otherwise-identical dispatch
	// reproduced the fix, isolating the tag itself as the cause — some
	// Obsidian-internal table-cell-widget resync evidently keys off it.
	// 'select.pointer' itself can't be reused here (main.ts's own
	// updateListener unconditionally forces markActive to the new main
	// range's emptiness for that exact tag), but 'select.uch' fixes the
	// same loss and is already exempted from every markActive side effect
	// this file's updateListener has, by design.
	private addCursorVertically(editor: Editor, forward: boolean) {
		const inner = editor.activeCM;
		if (editor.inTableCell && inner && inner !== editor.cm) {
			// A second, separate race from the tag issue above: any
			// preceding command run against a table cell's own inner view —
			// even a no-op one, confirmed live with add-cursor-above itself
			// right before add-cursor-below — can leave an async
			// Obsidian-internal resync pending. If our own dispatch below
			// lands before that resync fires, it silently clobbers our
			// freshly-added range back down to just the newest one, even
			// though the dispatch we actually sent (confirmed via a
			// monkey-patched dispatch) was already correct. Same race
			// category as exitCellWithSelection's own 2-RAF-frame deferral
			// elsewhere in this file; waiting it out first — then reading,
			// computing and dispatching only once fully settled — confirmed
			// stable (dispatching immediately without this wait reproduced
			// the loss on the very first add-cursor press after ANY
			// preceding in-cell command, not just a prior add-cursor one).
			requestAnimationFrameOnActiveWindow(() => {
				requestAnimationFrameOnActiveWindow(() => {
					this.addCursorOnView(inner, forward);
				});
			});
			return;
		}
		this.addCursorOnView(editor.cm, forward);
	}

	private addCursorOnView(view: EditorView, forward: boolean) {
		const sel = view.state.selection;
		const primary = sel.main;
		const doc = view.state.doc;
		const primaryLine = doc.lineAt(primary.head);
		const col = primary.head - primaryLine.from;

		const targetLineNumber = primaryLine.number + (forward ? 1 : -1);
		let targetPos: number;
		if (targetLineNumber < 1 || targetLineNumber > doc.lines) {
			targetPos = forward ? primaryLine.to : primaryLine.from;
		} else {
			const targetLine = doc.line(targetLineNumber);
			targetPos = targetLine.from + Math.min(col, targetLine.length);
		}
		if (targetPos === primary.head) return; // already at the buffer start/end in that direction

		view.dispatch({
			selection: sel.addRange(EditorSelection.cursor(targetPos), true),
			userEvent: 'select.uch',
			scrollIntoView: true,
		});
	}

	// Ctrl-A (Set-mark candidate): extends every range to its own Home
	// target, same Smart-Home/VL-step behavior as the plain command.
	private extendMarkHome(editor: Editor) {
		if (editor.inTableCell) {
			const inner = editor.activeCM;
			if (!inner || inner === editor.cm) return;
			this.extendMarkInCell(inner, range => this.computeHomeTargetInCell(inner, range));
			return;
		}
		const cm = editor.cm;
		this.extendMarkHorizontalLine(editor, range => this.computeHomeTargetNonTable(editor, cm, range));
	}

	// Ctrl-E (Set-mark candidate): extends every range to its own End
	// target, same VL-step behavior as the plain command.
	private extendMarkEnd(editor: Editor) {
		if (editor.inTableCell) {
			const inner = editor.activeCM;
			if (!inner || inner === editor.cm) return;
			this.extendMarkInCell(inner, range => this.computeEndTargetInCell(inner, range));
			return;
		}
		const cm = editor.cm;
		this.extendMarkHorizontalLine(editor, range => this.computeEndTargetNonTable(editor, cm, range));
	}

	// Pure (no dispatch, no document mutation — Set-mark extension must
	// never mutate the document, unlike exitTable's own forward
	// EOF-blank-line-append case): scans past a whole contiguous table
	// block when extending LEFT/RIGHT crosses into one, mirroring
	// extendMarkVertically's own "treat the whole table as one atomic
	// unit" policy. moveVertically gets this for free via pixel-based
	// visual-line geometry (an unfocused table renders as one visual
	// block); EditorView.moveByChar operates on raw logical lines instead
	// (confirmed by reading @codemirror/view's own source: it steps
	// straight into doc.line(line.number ± 1), no visual-block awareness),
	// so this needs its own scan — same trimStart().startsWith('|')
	// pre-filter + isPositionInTable confirm convention as
	// table-navigation.ts's own exitTable. No Smart-Home landing
	// refinement either, unlike exitTable — matches extendMarkVertically's
	// own plain, un-refined landing precedent (confirmed by
	// setMarkTableSkip.e2e.ts's own assertion landing at raw ch: 0).
	// Returns null if the table runs all the way to that edge of the
	// document — the caller clamps instead of landing anywhere.
	private findOffsetPastWholeTableHorizontal(editor: Editor, fromLine: number, forward: boolean): number | null {
		const lastLine = editor.lastLine();
		let line = fromLine;
		while (forward ? line < lastLine : line > 0) {
			line += forward ? 1 : -1;
			const text = editor.getLine(line);
			if (text.trimStart().startsWith('|')) continue;
			if (this.isPositionInTable(editor, line, 1)) continue;
			return editor.posToOffset({ line, ch: forward ? 0 : text.length });
		}
		return null;
	}

	// Ctrl-B/F (Set-mark candidate): extends every range one character
	// left/right. No goalColumn concept here at all (that's vertical-
	// movement-only) and no primary/secondary distinction needed (same
	// reasoning as extendMarkVertically). In-cell ranges clamp for free —
	// inner.moveByChar can't go past the inner EditorState's own document,
	// which is just this cell's own content.
	private extendMarkHorizontalChar(editor: Editor, forward: boolean) {
		const inner = editor.activeCM;
		const isInCell = !!(editor.inTableCell && inner && inner !== editor.cm);
		const view = isInCell ? inner : editor.cm;
		const sel = view.state.selection;
		const ranges = sel.ranges.map(range => {
			if (!isInCell && this.isLivePreviewMode(editor)) {
				const pos = editor.offsetToPos(range.head);
				const lineLen = editor.getLine(pos.line).length;
				const atLineEdge = forward
					? pos.ch >= lineLen && pos.line < editor.lastLine()
					: pos.ch === 0 && pos.line > 0;
				if (atLineEdge) {
					const adjacentLine = pos.line + (forward ? 1 : -1);
					if (this.isPositionInTable(editor, adjacentLine, 1)) {
						const target = this.findOffsetPastWholeTableHorizontal(editor, pos.line, forward);
						if (target === null) return range; // table runs to the document's edge: clamp
						return EditorSelection.range(range.anchor, target);
					}
				}
			}
			const head = view.moveByChar(range, forward);
			return EditorSelection.range(range.anchor, head.head, undefined, head.bidiLevel ?? undefined, head.assoc);
		});
		view.dispatch({ selection: EditorSelection.create(ranges, sel.mainIndex), userEvent: 'select.uch', scrollIntoView: true });
	}

	// Alt-F/Alt-B (Set-mark candidate): extends every range to its own
	// word-search target. Self-contained like extendMarkHorizontalChar
	// above (not routed through extendMarkHorizontalLine's generic
	// 2-outcome contract, since the outer case here has a third outcome —
	// "search reached a table row" — that needs its own handling), but
	// otherwise reuses the plain (non-mark) implementation's own per-range
	// pure functions unchanged: findWordTargetPlainText (outer) and
	// findWordTargetInCellForRange (in-cell, via the shared extendMarkInCell
	// helper already built for Home/End) were already structured as pure,
	// multi-cursor-safe searches, so no new search logic was needed here at
	// all.
	//
	// Table-crossing policy matches extendMarkHorizontalChar's own: skip
	// the whole table atomically via findOffsetPastWholeTableHorizontal,
	// rather than entering it the way the plain (non-mark) path's own
	// enterTableWithWordFromPlainText does — a selection can't span the
	// outer view and a table cell's own inner view at once. fromLine is
	// the line just *before* the table (tableLine ∓ 1), matching
	// extendMarkHorizontalChar's own calling convention for the same
	// function.
	private extendMarkWord(editor: Editor, forward: boolean) {
		const inner = editor.activeCM;
		if (editor.inTableCell && inner && inner !== editor.cm) {
			const lineText = editor.getLine(editor.getCursor().line);
			const cellIndex = getCellIndex(lineText, editor.getCursor().ch);
			const cellStartCh = getChByCellIndex(lineText, cellIndex);
			const firstSegInfo = getInCellLineInfo(lineText, cellStartCh);
			if (!firstSegInfo) return;
			this.extendMarkInCell(inner, range =>
				this.findWordTargetInCellForRange(inner, range, lineText, firstSegInfo, forward));
			return;
		}

		const cm = editor.cm;
		const sel = cm.state.selection;
		const ranges = sel.ranges.map(range => {
			const result = this.findWordTargetPlainText(editor, editor.offsetToPos(range.head), forward);
			if (result.kind === 'noMove') return range;
			if (result.kind === 'table') {
				const fromLine = forward ? result.tableLine - 1 : result.tableLine + 1;
				const target = this.findOffsetPastWholeTableHorizontal(editor, fromLine, forward);
				if (target === null) return range; // table runs to the document's edge: clamp
				return EditorSelection.range(range.anchor, target);
			}
			return EditorSelection.range(range.anchor, result.pos);
		});
		cm.dispatch({ selection: EditorSelection.create(ranges, sel.mainIndex), userEvent: 'select.uch', scrollIntoView: true });
	}

	// Shared by extendMarkBufferEdge's own in-cell branch below (see its
	// own comment for why): scans from fromLine in scanForward's own
	// direction, as long as the next line is still part of the same
	// table (same trimStart().startsWith('|') + isPositionInTable
	// convention as findOffsetPastWholeTableHorizontal), stopping at the
	// table's own last line still inside it — then returns that line's
	// own far edge (ch 0 scanning backward toward the table's start, ch
	// length scanning forward toward its end). Pure, no dispatch.
	private findTableOwnEdge(editor: Editor, fromLine: number, scanForward: boolean): { line: number; ch: number } {
		const lastLine = editor.lastLine();
		let line = fromLine;
		while (scanForward ? line < lastLine : line > 0) {
			const nextLine = line + (scanForward ? 1 : -1);
			const text = editor.getLine(nextLine);
			if (!text.trimStart().startsWith('|') && !this.isPositionInTable(editor, nextLine, 1)) break;
			line = nextLine;
		}
		return { line, ch: scanForward ? editor.getLine(line).length : 0 };
	}

	// Alt-< / Alt-> (Set-mark candidate, TOP/BOTTOM): extends to the real
	// buffer edge — a common real Emacs idiom (set mark at a note's own
	// start, then jump to its end, selecting the whole note). Previously
	// mark-unaware entirely (jumpToBufferEdge below had no markActive
	// check at all, and its own dispatch is tagged "move", not "select"
	// — invisible to the generic native-collapse-clearing rule too), so
	// pressing this while marked silently left markActive stuck true
	// while the selection jumped to an unrelated position, risking a
	// wildly wrong extend on the next Ctrl-B/F/N/P/A/E.
	//
	// User intent is always the real document edge, even from inside a
	// table cell — unlike HOME/END/Word-left-right's own in-cell clamp,
	// TOP/BOTTOM should reach past the cell, including the whole
	// containing table in the result (same "unfocused table = one
	// atomic block" rendering Ctrl-N/P's own moveVertically-based
	// extend already relies on when crossing INTO a table from
	// outside this is the mirror case, extending back OUT).
	//
	// That "whole table, atomic" policy means the anchor itself can't
	// stay at the exact character position Set-mark was pressed at
	// in-cell — e.g. marking inside a table's own last row, then BOTTOM,
	// must still sweep in the table's earlier rows (header, delimiter,
	// any rows above the one the mark was set in), not just extend
	// forward from that one exact spot and leave them out. Snaps the
	// anchor to the table's own far edge in the direction OPPOSITE the
	// extend instead — BOTTOM (forward) snaps to the table's own first
	// line (its start is "behind" the extend, toward the anchor side);
	// TOP (backward) snaps to the table's own last line — via
	// findTableOwnEdge above.
	//
	// Reaching the real boundary from inside a cell requires actually
	// exiting the cell to the outer view first — a single CM6 range
	// can't span the cell's own inner EditorState and the outer one at
	// once. A direct "dispatch the final anchor/head, then focus the
	// outer view" races against Obsidian's own async cell-exit
	// reconciliation: confirmed live (repeatable both ways depending on
	// exact timing) that actually moving DOM focus off a cell always
	// eventually collapses whatever selection was in place back to a
	// point, regardless of dispatch ordering relative to the focus()
	// call. Letting that collapse happen and settle FIRST, then
	// applying the real anchor/head in a SECOND, later dispatch (two
	// frames of deferral, matching every other "wait for Obsidian's
	// async cell-focus reconciliation to settle" spot in this
	// codebase — see nudgeInnerViewVisible's own identical reasoning)
	// avoids the race entirely, confirmed via 8+ repeated live runs.
	// Exits the current cell to the outer view, ending with {anchor, head}
	// applied as the real final selection two frames later. Shared by
	// extendMarkBufferEdge's own in-cell branch and extendMarkPage's own
	// "landed inside a table" branch — both need to leave a cell while
	// applying a selection that spans past it, not just collapse to a
	// point inside it.
	//
	// A direct dispatch-then-focus races against Obsidian's own async
	// cell-exit reconciliation: confirmed live (repeatable both ways
	// depending on exact timing) that actually moving DOM focus off a
	// cell always eventually collapses whatever selection was in place
	// back to a point, regardless of dispatch ordering relative to the
	// focus() call. Letting that collapse happen and settle FIRST (via a
	// throwaway dispatch to some genuinely safe position), then applying
	// the real anchor/head in a SECOND, later dispatch (two frames of
	// deferral, matching every other "wait for Obsidian's async
	// cell-focus reconciliation to settle" spot in this codebase — see
	// nudgeInnerViewVisible's own identical reasoning) avoids the race
	// entirely.
	//
	// The throwaway target's own value only exists to trigger a clean
	// exit — it's discarded once the real selection is applied. Using
	// `head` directly for it breaks the exit itself when that position
	// is ALSO inside a table (confirmed live: a table sitting at the
	// document's own start/end, with no buffering blank line —
	// editor.inTableCell stays permanently stuck true even though the
	// eventual selection's own anchor/head values end up numerically
	// correct regardless). Landing one step past awayFromLine in
	// awayDirection instead (same scan this plugin's own
	// horizontal-extend table-skip already uses) is guaranteed to be a
	// genuine non-table line; falls back to the opposite direction, and
	// finally to `head` itself, only in the degenerate case where even
	// neither scan can find one (the whole document is one table).
	private exitCellWithSelection(editor: Editor, awayFromLine: number, awayDirection: boolean, anchor: number, head: number) {
		const cm = editor.cm;
		const safeExitPos = this.findOffsetPastWholeTableHorizontal(editor, awayFromLine, awayDirection)
			?? this.findOffsetPastWholeTableHorizontal(editor, awayFromLine, !awayDirection)
			?? head;
		cm.dispatch({ selection: { anchor: safeExitPos, head: safeExitPos }, scrollIntoView: true, userEvent: 'move' });
		this.focusAfterCursorMove(editor, cm, false);
		requestAnimationFrameOnActiveWindow(() => {
			requestAnimationFrameOnActiveWindow(() => {
				cm.dispatch({ selection: { anchor, head }, userEvent: 'select.uch', scrollIntoView: true });
			});
		});
	}

	private extendMarkBufferEdge(editor: Editor, forward: boolean) {
		const cm = editor.cm;
		const inner = editor.activeCM;
		const targetPos = forward ? cm.state.doc.length : 0;

		if (editor.inTableCell && inner && inner !== cm) {
			const edge = this.findTableOwnEdge(editor, editor.getCursor().line, !forward);
			const anchor = editor.posToOffset(edge);
			this.exitCellWithSelection(editor, edge.line, !forward, anchor, targetPos);
			return;
		}

		const sel = cm.state.selection;
		const ranges = sel.ranges.map(range => EditorSelection.range(range.anchor, targetPos));
		cm.dispatch({ selection: EditorSelection.create(ranges, sel.mainIndex), userEvent: 'select.uch', scrollIntoView: true });
	}

	// Shared by Set-mark's own re-set semantics (pressing Ctrl-Space again
	// while already active abandons whatever's currently selected and
	// re-anchors fresh from the current head — explicit, not just "already
	// active, leave it alone") and Ctrl-G's mark-clear: collapses whichever
	// view currently holds the selection (outer or one inner cell) to a
	// plain cursor at each range's own head.
	private collapseActiveSelectionToHead(editor: Editor) {
		const view = editor.activeCM ?? editor.cm;
		const sel = view.state.selection;
		if (sel.ranges.every(r => r.empty)) return;
		const ranges = sel.ranges.map(r => EditorSelection.cursor(r.head));
		view.dispatch({ selection: EditorSelection.create(ranges, sel.mainIndex), userEvent: 'select.uch' });
	}

	// Ctrl-Space (set-mark candidate): re-anchors at the current position —
	// a no-op the first time (nothing selected yet to abandon), but an
	// explicit re-set when pressed again while a region is already active.
	private setMark(editor: Editor) {
		this.markActive = true;
		this.collapseActiveSelectionToHead(editor);
	}

	// Ctrl-G (keyboard-quit candidate): deactivates the mark, then performs
	// one step of CM6's own simplifySelection cascade (bound to bare Escape
	// by default: multiple ranges -> collapse to the main range only;
	// otherwise a non-empty single range -> collapse to a cursor at its
	// head). This command is the planned target of a future bare-ESC Key
	// Upgrade — without mirroring simplifySelection here, remapping ESC to
	// it would quietly take away the "Escape clears multi-cursor" capability
	// users already have today (confirmed live: bare ESC already does this
	// natively), and would also leave Ctrl-G with nothing useful to offer a
	// user who never touches Set-mark at all.
	private keyboardQuit(editor: Editor) {
		this.markActive = false;
		const view = editor.activeCM ?? editor.cm;
		const sel = view.state.selection;
		if (sel.ranges.length > 1) {
			view.dispatch({ selection: EditorSelection.create([sel.main]), userEvent: 'select.uch' });
			return;
		}
		this.collapseActiveSelectionToHead(editor);
	}

	private moveCursorDownImpl(editor: Editor) {
		const cursor = editor.getCursor();

		if (!this.isLivePreviewMode(editor)) {
			this.execPreservingGoalColumn(editor, 'goDown');
			return;
		}

		if (editor.inTableCell) {
			this.moveCursorDownInTable(editor);
			return;
		}
		if (this.isPositionInTable(editor, cursor.line + 1, 1)) {
			this.moveCursorDownIntoTable(editor);
			return;
		}

		// Enter a callout from the line directly above it.
		// goDown skips over the collapsed callout widget; setCursor triggers LP expansion.
		// Plain blockquotes are already handled by goDown; only callout headers need this.
		// Callout header pattern: > [!type], > [!type]+, > [!type]-, > [!type]+ Title, etc.
		const nextIdx = cursor.line + 1;
		if (nextIdx < editor.lineCount() &&
			/^\s*>\s*\[![^\]]+\]([+-]?(\s|$))/.test(editor.getLine(nextIdx))) {
			const nextLen = editor.getLine(nextIdx).length;
			editor.setCursor({ line: nextIdx, ch: Math.min(cursor.ch, nextLen) });
			return;
		}

		if (nextIdx < editor.lineCount() && this.isLineSkippableWidget(editor.getLine(nextIdx))) {
			this.setCursorViaCm(editor, nextIdx, 0);
			return;
		}

		this.execPreservingGoalColumn(editor, 'goDown');
	}


	//===========================================================================
	// Ctrl-P/N table entry helpers
	//===========================================================================

	// Handles goUp when the cursor is inside a table cell in Live Preview mode.
	private moveCursorUpInTable(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);
		const startOfCellContent = getStartOfCellContent(line, cursor.ch);
		const cellIndex = getCellIndex(line, cursor.ch);
		const eoc = getEndOfCellContent(line, cursor.ch);
		// Captured once, before anything below crosses a row — see
		// computeRowCrossPixelGoal's own doc comment.
		const pixelGoal = this.computeRowCrossPixelGoal(editor);

		// Empty cell: no navigable content, so go directly to the previous row.
		if (startOfCellContent === eoc) {
			this.setCursorToPrevRow(editor, cellIndex);
			this.placeAtBottomVL(editor, pixelGoal);
			return;
		}

		const innerBeforeGoUp = editor.activeCM;
		const innerHeadBeforeGoUp = (innerBeforeGoUp && innerBeforeGoUp !== editor.cm)
			? innerBeforeGoUp.state.selection.main.head
			: undefined;

		// At VL wrap-point edges, assoc may misidentify which VL the cursor is on,
		// causing goUp to skip an extra visual line. Fix assoc before goUp:
		//   left edge  → assoc=1  (start of this VL, not end of the line above)
		//   right edge → assoc=-1 (end of this VL, not start of the line below)
		//
		// resolvedAssocForOriginalHead records which of the two interpretations
		// actually won for innerHeadBeforeGoUp, so handleCellStartSnap can reuse
		// it below instead of independently re-guessing (and possibly
		// contradicting) the same ambiguous position — see that function's own
		// doc comment for why a second, disagreeing guess there was itself a bug.
		let resolvedAssocForOriginalHead: number | undefined;
		if (innerBeforeGoUp && innerBeforeGoUp !== editor.cm && innerHeadBeforeGoUp !== undefined) {
			const h = innerHeadBeforeGoUp;
			const currentAssoc = innerBeforeGoUp.state.selection.main.assoc;
			resolvedAssocForOriginalHead = currentAssoc;
			const coords = innerBeforeGoUp.coordsAtPos(h);
			// Fix only when assoc >= 0: assoc=-1 means the cursor is already correctly
			// placed at the right edge of VL_N (end-of-VL), so goUp works as expected.
			// Firing for assoc=-1 would incorrectly flip the cursor to the left edge of
			// VL_N+1 and cause goUp to skip the wrong number of visual lines.
			if (coords && currentAssoc >= 0) {
				const vlStartPos = innerBeforeGoUp.posAtCoords({ x: 0, y: coords.top + 9 }, false);
				if (vlStartPos !== null && vlStartPos === h) {
					// Carry the live goalColumn through — EditorSelection.cursor's
					// own 4th param, dropped if omitted (confirmed via
					// @codemirror/state's own type: cursor(pos, assoc?, bidiLevel?,
					// goalColumn?)). Without this, the very next editor.exec('goUp')
					// below (CM6's native cursorLineUp) sees no goalColumn on this
					// fresh selection and computes a brand-new one from wherever
					// this dispatch's own position happens to be — silently
					// resetting whatever wide goal the up/down chain was carrying.
					// This fix condition (VL wrap-point left edge) is true on
					// essentially every visit to a blank in-cell sub-line (no
					// content to be anywhere but the edge), which is why the loss
					// showed up specifically when crossing blank lines within a
					// cell, not on plain-text blank lines or row crossings (which
					// go through a different goal-tracking path entirely).
					const goalColumn = innerBeforeGoUp.state.selection.main.goalColumn;
					innerBeforeGoUp.dispatch({
						selection: EditorSelection.create([EditorSelection.cursor(h, 1, undefined, goalColumn)]),
					});
					resolvedAssocForOriginalHead = 1;
				}
			}
		}

		editor.exec('goUp');

		const cursorAfter = editor.getCursor();
		if (cursorAfter.line !== cursor.line) {
			// goUp moved to a different logical line (previous table row or outside table).
			if (editor.inTableCell) {
				const targetCh = getChByCellIndex(editor.getLine(cursorAfter.line), cellIndex);
				if (targetCh !== -1) {
					this.setCursorViaCm(editor, cursorAfter.line, targetCh);
				}
			}
			this.placeAtBottomVL(editor, pixelGoal);
			return;
		}

		// goUp stayed on the same logical line.
		if (cursor.ch <= startOfCellContent) {
			// Was at cell start -> go to previous row.
			this.setCursorToPrevRow(editor, cellIndex);
			this.placeAtBottomVL(editor, pixelGoal);
			return;
		}

		if (cursorAfter.ch === startOfCellContent) {
			// goDown from VL1 start in a non-wrapped cell lands at VL1 end (= originalCh),
			// which causes the goDown probe in handleCellStartSnap to give a false case-b.
			// Detect this directly: if cursor was at end of cell content, it's VL1 end
			// of a non-wrapped cell -> go to previous row without probing.
			const endOfCellContent = getEndOfCellContent(line, cursor.ch);
			if (cursor.ch >= endOfCellContent) {
				// VL1 end of non-wrapped cell -> go to previous row.
				this.setCursorToPrevRow(editor, cellIndex);
				this.placeAtBottomVL(editor, pixelGoal);
			} else {
				this.handleCellStartSnap(editor, cursor.line, cursor.ch, cellIndex, pixelGoal, innerHeadBeforeGoUp, resolvedAssocForOriginalHead);
			}
		}
		// else: goUp moved within the cell to the visual line above - done.
	}


	// Handles goUp when the cursor is on the line directly below a table in Live Preview mode.
	//
	// Always lands in the leftmost cell (cellIndex 0) — like Vim's own gj/gk
	// table entry (scheduleDisplayLineEntry), no pixel-to-cell resolution is
	// attempted (Obsidian's Live Preview table widget gives the outer view no
	// per-character position info for an unfocused row, so there's no way to
	// tell which cell a column falls under before landing in one). Once
	// landed, though, the column *within* that cell is preserved — same
	// gj/gk-mirroring shape as the rest of this feature: a rough landing at
	// cellIndex 0 first, then placeAtBottomVL's own pixelGoal threading
	// refines the horizontal position against the now-mounted, now-real
	// inner view (see computeRowCrossPixelGoal's own doc comment).
	private moveCursorUpIntoTable(editor: Editor) {
		const cursor = editor.getCursor();
		// Captured before crossing, while editor.activeCM is still the outer
		// (plain-text) view.
		const pixelGoal = this.computeRowCrossPixelGoal(editor);
		// Only enter the table if on VL1; if on VL2+, a regular goUp suffices.
		editor.exec('goUp');
		if (editor.getCursor().line === cursor.line) {
			// VL2+: goUp moved within visual lines, result already applied.
			return;
		}
		// VL1: goUp moved to the table's last row; reposition to the bottom-left cell.
		const targetLine = cursor.line - 1;
		const targetCh = getChByCellIndex(editor.getLine(targetLine), 0);
		if (targetCh !== -1) {
			editor.setCursor({ line: targetLine, ch: targetCh });
		}
		this.placeAtBottomVL(editor, pixelGoal);
	}


	// Handles goDown when the cursor is inside a table cell in Live Preview mode.
	private moveCursorDownInTable(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);
		const cellIndex = getCellIndex(line, cursor.ch);
		const eoc = getEndOfCellContent(line, cursor.ch);
		// Captured once, before anything below crosses a row — see
		// computeRowCrossPixelGoal's own doc comment.
		const pixelGoal = this.computeRowCrossPixelGoal(editor);

		// Empty cell: no navigable content, so go directly to the next row.
		if (getStartOfCellContent(line, cursor.ch) === eoc) {
			this.setCursorToNextRow(editor, cellIndex);
			this.applyRowCrossGoalColumn(editor, pixelGoal);
			return;
		}

		// Not on the last sub-line (inner doc has more lines below) → goDown navigates
		// within the cell.  No post-check needed — we never exit the row here.
		const inner = editor.activeCM;
		if (inner && inner !== editor.cm) {
			const head = inner.state.selection.main.head;
			const subLine = inner.state.doc.lineAt(head);

			// At VL wrap-point edges, assoc may misidentify which VL the cursor is on,
			// causing goDown to skip an extra visual line. Fix assoc before any goDown:
			//   left edge  → assoc=1  (start of this VL, not end of the line above)
			//   right edge → assoc=-1 (end of this VL, not start of the line below)
			const currentAssoc = inner.state.selection.main.assoc;
			const coords = inner.coordsAtPos(head);
			// Fix only when assoc >= 0 (same rationale as moveCursorUpInTable).
			if (coords && currentAssoc >= 0) {
				const vlStartPos = inner.posAtCoords({ x: 0, y: coords.top + 9 }, false);
				if (vlStartPos !== null && vlStartPos === head) {
					// Carry the live goalColumn through — see moveCursorUpInTable's
					// own identical fix and doc comment for why.
					const goalColumn = inner.state.selection.main.goalColumn;
					inner.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(head, 1, undefined, goalColumn)]) });
				}
			}

			if (subLine.number < inner.state.doc.lines) {
				editor.exec('goDown');
				return;
			}
		}

		// type is 'single' or 'last'.
		// If cursor is already at/past cell content end, we are at VL_N end.
		// goDown from this position is unreliable (no-op in LP even when a row exists
		// below).  Navigate to the next row directly.
		if (cursor.ch >= eoc) {
			this.setCursorToNextRow(editor, cellIndex);
			this.applyRowCrossGoalColumn(editor, pixelGoal);
			return;
		}

		// Determine whether the cursor is already on the last visual line (VL_N).
		// Used below to resolve the VL_N-1 vs VL_N clip ambiguity after goDown:
		//   VL_N-1 clip → goDown moved into VL_N and clipped to eoc → stay in cell.
		//   VL_N   clip → goDown could not move further → exit to next row.
		// Default true: safe fallback to old clip→exit when inner view is unavailable.
		let isOnLastVL = true;
		if (inner && inner !== editor.cm) {
			const head = inner.state.selection.main.head;
			const lastSubLine = inner.state.doc.line(inner.state.doc.lines);
			const contentEnd = lastSubLine.from + lastSubLine.text.trimEnd().length;
			// Use assoc to pick the correct side at wrap points: assoc=-1 means the cursor is
			// visually at the right end of VL_N-1, so coordsAtPos with side=-1 returns VL_N-1
			// coords. Without this, default side=1 returns VL_N coords (= same as contentEnd's
			// VL), causing isOnLastVL to be true even when we are still on VL_N-1.
			const assoc = inner.state.selection.main.assoc;
			const headCoords = inner.coordsAtPos(head, assoc < 0 ? -1 : 1);
			const endCoords  = inner.coordsAtPos(contentEnd);
			if (headCoords && endCoords) {
				// 4 px: same-VL diff is always 0.0; adjacent-VL diff is ≥ line-height (~18 px).
				isOnLastVL = Math.abs(headCoords.top - endCoords.top) < 4;
			}
		}

		// Native goDown's own standard behavior, independent of this plugin
		// entirely, is "an active selection collapses in place on this press
		// without also moving" (confirmed live: identical with this plugin
		// disabled entirely — Cmd-X, Cmd-Z, then a bare physical Down arrow).
		// So a no-op `ch` reading right after goDown below can mean either
		// "genuinely nothing below" or "a selection — e.g. one an Undo just
		// restored — simply collapsed in place," and those must not be
		// treated the same way. Captured as plain from/to, not an inner-view
		// check, matching every other in-cell selection read in this file
		// (e.g. getValidatedRegionText) — editor.getCursor('from'/'to')
		// already proxies to whichever view is active.
		const hadSelectionBeforeGoDown = (() => {
			const from = editor.getCursor('from');
			const to = editor.getCursor('to');
			return from.line !== to.line || from.ch !== to.ch;
		})();

		// Call goDown once and inspect where the cursor lands.
		editor.exec('goDown');
		const after = editor.getCursor();

		if (after.line !== cursor.line) {
			// Exited to a different logical line.
			const afterText = editor.getLine(after.line);
			const isDelim = this.TABLE_DELIMITER_REGEX.test(afterText);
			if (isDelim) {
				this.setCursorToNextRow(editor, cellIndex);
				this.applyRowCrossGoalColumn(editor, pixelGoal);
			}
			return;
		}

		if (after.ch === cursor.ch) {
			if (hadSelectionBeforeGoDown) {
				// Just collapsed the selection in place — stay in the cell,
				// matching native convention (collapse-only, no move, on
				// this press) rather than reading "no visible movement" as
				// "nothing below."
				return;
			}
			// Complete no-op: nothing below (file-end).
			this.setCursorToNextRow(editor, cellIndex);
			this.applyRowCrossGoalColumn(editor, pixelGoal);
			return;
		}

		const eocAfter = getEndOfCellContent(line, after.ch);
		if (after.ch >= eocAfter) {
			if (isOnLastVL) {
				// Was already on VL_N: goDown clipped in place → exit to next row.
				this.setCursorToNextRow(editor, cellIndex);
				this.applyRowCrossGoalColumn(editor, pixelGoal);
			}
			// Was on VL_N-1: goDown moved to VL_N and clipped to eoc → VL advance, stay.
			return;
		}

		// ch moved within cell: soft-wrap VL advance.
	}


	// Handles goDown when the cursor is on the line directly above a table in Live Preview mode.
	//
	// Always lands in the leftmost cell (cellIndex 0) — confirmed live
	// (2026-08-27/28) that the outer CM6 view has no per-character position
	// info for an unfocused table row (fully replaced by the Live Preview
	// table widget: posAtCoords at varying x all resolved to the identical
	// offset), so there's no way to tell which cell a column falls under
	// before landing in one — same as Vim's own gj/gk table entry
	// (scheduleDisplayLineEntry), which has the identical restriction for
	// the identical reason. Once landed, though, the column *within* that
	// cell is preserved via applyRowCrossGoalColumn's own pixelGoal
	// threading, refined against the now-mounted, now-real inner view —
	// mirroring gj/gk's own "rough landing, then refine" two-step shape.
	private moveCursorDownIntoTable(editor: Editor) {
		const cursor = editor.getCursor();
		// Captured before crossing, while editor.activeCM is still the outer
		// (plain-text) view.
		const pixelGoal = this.computeRowCrossPixelGoal(editor);
		const targetCh = getChByCellIndex(editor.getLine(cursor.line + 1), 0);
		editor.setCursor({ line: cursor.line + 1, ch: targetCh });
		this.applyRowCrossGoalColumn(editor, pixelGoal);
	}


	//===========================================================================
	// Shared table actions
	//===========================================================================

	// move to Left cell / Right edge
	//	(a)->(A) : same row
	//	(b)->(B) : if leftmost cell, move to upper row & rightmost cell
	//	(c)->(C) : if left edge of 1st row, leftmost column, exit table above
	// shared by moveCursorHome (Ctrl-A) and moveCursorLeft (Ctrl-B)
	//
	//  cellIndex=0          1           lastCellIndex
	// (C)
	// +--------------+-------------+---+--------------+
	// |(c)Header     | Header      |...|              |
	// +--------------+-------------+---+--------------+
	// | some text in |(a)some text |...| some text in |
	// | the cell(A)  | in the cell |   | the cell(B)  |
	// +--------------+-------------+---+--------------+
	// |(b)some text  |             |...|              |
	// | in the cell  |             |   |              |
	// +--------------+-------------+---+--------------+
	private moveToLeftCellEnd(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);
		const cellIndex = getCellIndex(line, cursor.ch);

		if (cellIndex > 0) {
			// Same row: move to left cell's end
			const targetCh = getEndOfCellContentByCellIndex(line, cellIndex - 1);
			if (targetCh !== -1) {
				this.setCursorViaCm(editor, cursor.line, targetCh);
			}
			return;
		}

		// Leftmost cell: stop here when row wrapping is disabled
		if (!this.settings.crossRowNavigation) return;

		// Leftmost cell: go to previous row
		const targetLine = this.getPrevRowLine(editor);
		if (targetLine === -1) {
			// Header row: go outside table. (c)->(C)
			if (cursor.line > 0) {
				this.setCursorViaCm(editor, cursor.line - 1, 0);
			}
			return;
		}
		// Previous row: rightmost cell end
		const targetLineText = editor.getLine(targetLine);
		const rightmostIndex = getRightmostCellIndex(targetLineText);
		const targetCh = getEndOfCellContentByCellIndex(targetLineText, rightmostIndex);
		if (targetCh !== -1) {
			this.setCursorViaCm(editor, targetLine, targetCh);
		}
	}


	// move to Right cell / Left edge
	//	(a)->(A) : same row
	//	(b)->(B) : if rightmost cell, move to lower row & leftmost cell
	//	(c)->(C) : if right edge of bottom row, rightmost column, exit table below
	// shared by moveCursorEnd (Ctrl-E) and moveCursorRight (Ctrl-F)
	//
	//  cellIndex=0      lastCellIndex-1  lastCellIndex
	// +-------------+---+---------------+---------------+
	// |             |...| some text in |(A)some text in |
	// |             |   | the cell(a)  | the cell(b)    |
	// +-------------+---+--------------+----------------+
	// |(B)some text |...|              | some text in   |
	// | in the cell |   |              | the cell(c)    |
	// +-------------+----+-------------+----------------+
	// (C)
	private moveToRightCellStart(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);
		const cellIndex = getCellIndex(line, cursor.ch);
		const lastCellIndex = getRightmostCellIndex(line);

		if (cellIndex < lastCellIndex) {
			// Same row: move to right cell's start
			const targetCh = getChByCellIndex(line, cellIndex + 1);
			if (targetCh !== -1) {
				this.setCursorViaCm(editor, cursor.line, targetCh);
			}
			return;
		}

		// Rightmost cell: stop here when row wrapping is disabled
		if (!this.settings.crossRowNavigation) return;

		// Rightmost cell: go to next row
		const targetLine = this.getNextRowLine(editor);
		if (targetLine === -1) {
			// Last row: go outside table (c)->(C), skipping any remaining table rows (e.g. delimiter).
			let exitLine = cursor.line + 1;
			while (exitLine < editor.lineCount() && this.isPositionInTable(editor, exitLine, 1, true)) {
				exitLine++;
			}
			if (exitLine >= editor.lineCount()) {
				editor.replaceRange('\n', { line: exitLine - 1, ch: editor.getLine(exitLine - 1).length });
			}
			this.setCursorViaCm(editor, exitLine, 0);
			return;
		}
		// Next row: leftmost cell start
		const targetCh = getChByCellIndex(editor.getLine(targetLine), 0);
		if (targetCh !== -1) {
			this.setCursorViaCm(editor, targetLine, targetCh);
		}
	}


	//===========================================================================
	// Ctrl-B/F — cell boundary helpers — Source Mode
	//===========================================================================

	private moveToLeftCellEndSourceMode(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);
		const cellIndex = getCellIndex(line, cursor.ch);

		if (cellIndex > 0) {
			const targetCh = getEndOfCellContentByCellIndex(line, cellIndex - 1);
			if (targetCh !== -1) {
				editor.setCursor({ line: cursor.line, ch: targetCh });
			}
			return;
		}

		if (!this.settings.crossRowNavigation) return;

		const targetLine = this.getPrevRowLineSourceMode(editor);
		if (targetLine === -1) {
			if (cursor.line > 0) {
				editor.setCursor({ line: cursor.line - 1, ch: 0 });
			}
			return;
		}
		const targetLineText = editor.getLine(targetLine);
		const rightmostIndex = getRightmostCellIndex(targetLineText);
		const targetCh = getEndOfCellContentByCellIndex(targetLineText, rightmostIndex);
		if (targetCh !== -1) {
			editor.setCursor({ line: targetLine, ch: targetCh });
		}
	}


	private moveToRightCellStartSourceMode(editor: Editor) {
		const cursor = editor.getCursor();
		const line = editor.getLine(cursor.line);
		const cellIndex = getCellIndex(line, cursor.ch);
		const lastCellIndex = getRightmostCellIndex(line);

		if (cellIndex < lastCellIndex) {
			const targetCh = getChByCellIndex(line, cellIndex + 1);
			if (targetCh !== -1) {
				editor.setCursor({ line: cursor.line, ch: targetCh });
			}
			return;
		}

		if (!this.settings.crossRowNavigation) return;

		const targetLine = this.getNextRowLineSourceMode(editor);
		if (targetLine === -1) {
			let exitLine = cursor.line + 1;
			while (exitLine < editor.lineCount() && this.isTableLineSourceMode(editor.getLine(exitLine))) {
				exitLine++;
			}
			if (exitLine >= editor.lineCount()) {
				editor.replaceRange('\n', { line: exitLine - 1, ch: editor.getLine(exitLine - 1).length });
			}
			editor.setCursor({ line: exitLine, ch: 0 });
			return;
		}
		const targetCh = getChByCellIndex(editor.getLine(targetLine), 0);
		if (targetCh !== -1) {
			editor.setCursor({ line: targetLine, ch: targetCh });
		}
	}


	//===========================================================================
	// Table row navigation
	//===========================================================================

	// Pure computation: given whether the adjacent line is in the table and its text,
	// returns the target line number for upward navigation.
	// Extracted from getPrevRowLine to allow unit testing of delimiter detection logic.
	private computePrevRowLine(currentLine: number, prevLineInTable: boolean, prevLineText: string): number {
		if (!prevLineInTable) return -1;
		return this.TABLE_DELIMITER_REGEX.test(prevLineText) ? currentLine - 2 : currentLine - 1;
	}


	// Pure computation: given whether adjacent lines are in the table and the next line's text,
	// returns the target line number for downward navigation.
	// Extracted from getNextRowLine to allow unit testing of delimiter detection logic.
	private computeNextRowLine(currentLine: number, nextLineInTable: boolean, nextLineText: string, lineAfterNextInTable: boolean): number {
		if (!nextLineInTable) return -1;
		if (this.TABLE_DELIMITER_REGEX.test(nextLineText)) {
			// Verify cursor.line+2 exists and is actually a data row inside the table.
			// Without this, a header-only table would return a line outside the table.
			if (!lineAfterNextInTable) return -1;
			return currentLine + 2;
		}
		return currentLine + 1;
	}


	// Returns the line number of the previous table data row.
	// Returns -1 when the current row is the header row (caller should go outside the table).
	// fromLine defaults to the live cursor (all existing Ctrl-P callers); Vim's
	// multi-row crossing passes an explicit line to walk multiple rows without
	// moving the real cursor between steps.
	private getPrevRowLine(editor: Editor, fromLine: number = editor.getCursor().line): number {
		// fromLine - 1 doesn't exist when the table's own header row is the
		// document's first line — same bounds guard getPrevRowLineSourceMode
		// already has. Without it, isPositionInTable/getLine(-1) throws
		// ("Invalid line number 0 in N-line document", CM6's own 1-indexed
		// line() call underneath) — a real, reproducible crash pressing k on
		// such a header row.
		if (fromLine <= 0) return -1;
		return this.computePrevRowLine(
			fromLine,
			this.isPositionInTable(editor, fromLine - 1, 1, true),
			editor.getLine(fromLine - 1),
		);
	}


	// Returns the line number of the next table data row.
	// Returns -1 when the current row is the last row (caller should go outside the table).
	// fromLine defaults to the live cursor — see getPrevRowLine's own note.
	private getNextRowLine(editor: Editor, fromLine: number = editor.getCursor().line): number {
		const nextLineExists = fromLine + 1 < editor.lineCount();
		const lineAfterNextInTable = fromLine + 2 < editor.lineCount()
			&& this.isPositionInTable(editor, fromLine + 2, 1, true);
		return this.computeNextRowLine(
			fromLine,
			nextLineExists && this.isPositionInTable(editor, fromLine + 1, 1, true),
			editor.getLine(fromLine + 1),
			lineAfterNextInTable,
		);
	}


	private getPrevRowLineSourceMode(editor: Editor): number {
		const cursor = editor.getCursor();
		if (cursor.line === 0) return -1;
		const prevLineText = editor.getLine(cursor.line - 1);
		return this.computePrevRowLine(
			cursor.line,
			this.isTableLineSourceMode(prevLineText),
			prevLineText,
		);
	}


	private getNextRowLineSourceMode(editor: Editor): number {
		const cursor = editor.getCursor();
		const nextLineExists = cursor.line + 1 < editor.lineCount();
		const nextLineText = nextLineExists ? editor.getLine(cursor.line + 1) : '';
		const lineAfterNextInTable = cursor.line + 2 < editor.lineCount()
			&& this.isTableLineSourceMode(editor.getLine(cursor.line + 2));
		return this.computeNextRowLine(
			cursor.line,
			nextLineExists && this.isTableLineSourceMode(nextLineText),
			nextLineText,
			lineAfterNextInTable,
		);
	}


	// Moves the cursor to the beginning of the specified column in the previous row.
	//
	// (*1)                     <-- BlankLine
	// | header | (*2)header |  <-- HeaderRow
	// | ------ | ---------- |  <-- DelimiterLine
	// | text   | (*3)text   |  <-- FirstDataRow
	// | text   | (*4)text   |
	//
	// (*2)->(*1) if above is outside table (header row), go out.
	// (*3)->(*2) if above is delimiter line, go to cursor.line-2.
	// (*4)->(*3) go to cursor.line-1.
	// fromLine defaults to the live cursor (all existing Ctrl-P callers); Vim's
	// multi-row crossing passes its own walked-to line, since by the time this
	// runs the real cursor hasn't moved yet (see crossTableRowForCell).
	private setCursorToPrevRow(editor: Editor, cellIndex: number, fromLine: number = editor.getCursor().line) {
		const targetLine = this.getPrevRowLine(editor, fromLine);

		if (targetLine === -1) {
			// Header row: go outside table — but only if there's a line above to
			// go to. When the table's own header row is the document's first
			// line, fromLine - 1 doesn't exist; unlike setCursorToNextRow's own
			// "append a blank line at EOF" symmetric fix for the last-row case,
			// there's no equivalent "prepend a line" convention here, so this
			// just stays put (matches real vim: k on the document's first line
			// is a no-op) instead of dispatching to an invalid negative line
			// (previously landed the cursor at an unrelated position).
			if (fromLine > 0) this.setCursorViaCm(editor, fromLine - 1, 0);
			return;
		}
		const targetCh = getChByCellIndex(editor.getLine(targetLine), cellIndex);
		if (targetCh !== -1) {
			this.setCursorViaCm(editor, targetLine, targetCh);
		}
	}


	// Moves the cursor to the beginning of the specified column in the next row.
	//
	// | header | (*1)header |  <-- HeaderRow
	// | ------ | ---------- |  <-- DelimiterLine
	// | text   | (*2)text   |
	// | text   | (*3)text   |
	// (*4)
	//
	// (*1)->(*2) if below is delimiter line, go to cursor.line+2.
	// (*2)->(*3) go to cursor.line+1.
	// (*3)->(*4) go outside table.
	// fromLine defaults to the live cursor — see setCursorToPrevRow's own note.
	private setCursorToNextRow(editor: Editor, cellIndex: number, fromLine: number = editor.getCursor().line) {
		const targetLine = this.getNextRowLine(editor, fromLine);

		if (targetLine === -1) {
			// Last data row: exit below, skipping any remaining table rows (e.g. delimiter).
			let exitLine = fromLine + 1;
			while (exitLine < editor.lineCount() && this.isPositionInTable(editor, exitLine, 1, true)) {
				exitLine++;
			}
			if (exitLine >= editor.lineCount()) {
				editor.replaceRange('\n', { line: exitLine - 1, ch: editor.getLine(exitLine - 1).length });
			}
			this.setCursorViaCm(editor, exitLine, 0);
			return;
		}
		const targetCh = getChByCellIndex(editor.getLine(targetLine), cellIndex);
		if (targetCh !== -1) {
			this.setCursorViaCm(editor, targetLine, targetCh);
		}
	}


	//===========================================================================
	// Ctrl-P/N deeper helpers
	//===========================================================================

	// Called when goUp snapped the cursor to startOfCellContent.
	// Distinguishes VL1-middle (→ go to previous row) from VL2+ left edge (→ stay).
	//
	// Primary: compare y-coordinates via coordsAtPos — no cursor side-effects.
	//   originalHead was on VL2+  →  its y > VL1-start y  →  stay
	//   originalHead was on VL1   →  its y ≈ VL1-start y  →  previous row
	//
	// Fallback: goDown probe using CM6's goal-column memory.
	private handleCellStartSnap(
		editor: Editor,
		originalLine: number,
		originalCh: number,
		cellIndex: number,
		pixelGoal: number | null,
		innerHeadBeforeGoUp?: number,
		resolvedAssocForOriginalHead?: number,
	) {
		const inner = editor.activeCM;
		if (innerHeadBeforeGoUp !== undefined && inner && inner !== editor.cm) {
			const vl1Coords = inner.coordsAtPos(inner.state.selection.main.head);
			// innerHeadBeforeGoUp may sit exactly on a VL wrap boundary (the right
			// edge of VL1 is the same raw offset as the left edge of VL2), so which
			// visual line coordsAtPos reports for it is genuinely ambiguous without
			// a side. This used to hardcode side=-1 ("treat it as VL1's own right
			// edge") to fix a real bug (2026-08-28: an unforced query silently
			// misreported a genuine VL1-right-edge position as VL2, wrongly
			// concluding "already VL2+, stay" for a cursor that should have
			// crossed to the row above). But hardcoding -1 unconditionally
			// re-decides the same ambiguity moveCursorUpInTable's own assoc-fix
			// block already resolved moments earlier for this exact position —
			// and can resolve it the *opposite* way, wrongly concluding "VL1
			// middle, cross rows" for a cursor that was actually a genuine VL2+
			// left edge (confirmed live: a cursor forced to assoc=1/"VL2 start"
			// there, re-queried here with side=-1, read back as VL1's own right
			// edge). Reusing whatever side that block already settled on keeps
			// both cases correct instead of trading one bug for the other.
			const side = resolvedAssocForOriginalHead !== undefined && resolvedAssocForOriginalHead >= 0 ? 1 : -1;
			const originalCoords = inner.coordsAtPos(innerHeadBeforeGoUp, side);
			if (vl1Coords && originalCoords) {
				if (originalCoords.top > vl1Coords.top + 2) {
					// VL2+ left edge: cursor already at VL1 start — nothing to do.
					return;
				}
				// VL1 middle: go to previous row.
				this.setCursorToPrevRow(editor, cellIndex);
				this.placeAtBottomVL(editor, pixelGoal);
				return;
			}
		}

		// Fallback: goDown probe (exploits CM6 goal-column to tell VL1 from VL2+).
		editor.exec('goDown');
		const backTest = editor.getCursor();
		if (backTest.line === originalLine && backTest.ch === originalCh) {
			// VL2+ left edge: undo probe, stay at VL1 start.
			editor.exec('goUp');
		} else {
			// VL1 middle: undo probe, go to previous row.
			editor.exec('goUp');
			this.setCursorToPrevRow(editor, cellIndex);
			this.placeAtBottomVL(editor, pixelGoal);
		}
	}


	// Move to the bottom visual line synchronously if the inner view is already
	// mounted, otherwise defer via scheduleBottomVisualLine. `pixelGoal`
	// (moveCursorUpInTable's row-crossing goal column, or null/omitted for the
	// unrelated moveCursorUpIntoTable caller) is applied right after each of
	// this function's own two completion points, rather than polled
	// independently, so it can't race against them.
	private placeAtBottomVL(editor: Editor, pixelGoal: number | null = null) {
		const inner = editor.activeCM;
		if (inner && inner !== editor.cm) {
			// Check cursor position (not content end) for on-screen detection:
			// when entering a cell from an adjacent row, the cursor start (ch=cellStart)
			// is always on-screen even if the cell content end is off-screen.
			// moveToBottomVisualLineOfCell handles the off-screen content end via goDown fallback.
			if (inner.coordsAtPos(inner.state.selection.main.head)) {
				this.moveToBottomVisualLineOfCell(editor);
				this.applyRowCrossGoalColumnSync(editor, pixelGoal);
				return;
			}
			this.scheduleBottomVisualLine(editor, pixelGoal);
			return;
		}
		// No distinct inner view: the crossing exited the table entirely (not
		// "not yet mounted" — the outer document view is always already
		// mounted). moveToBottomVisualLineOfCell is cell-specific and doesn't
		// apply here; just re-seed the preserved column directly against the
		// now-current outer-view landing (refineDisplayLineColumn's own
		// outer-view branch handles this — see its doc comment).
		this.applyRowCrossGoalColumnSync(editor, pixelGoal);
	}


	// Schedules moveToBottomVisualLineOfCell for the next event loop tick.
	// Used after synchronous cursor placement to let the DOM settle first.
	private scheduleBottomVisualLine(editor: Editor, pixelGoal: number | null = null) {
		if (this._inScrollPage) return;
		setTimeoutOnActiveWindow(() => {
			if (editor.inTableCell) {
				this.moveToBottomVisualLineOfCell(editor);
				this.applyRowCrossGoalColumnSync(editor, pixelGoal);
			}
		}, 0);
	}


	// Move to the bottom visual line of the current table cell.
	// Primary: use coordsAtPos + posAtCoords on the inner EditorView to jump directly.
	// Fallback: goDown loop for cases where the inner view or coordinates are unavailable.
	private moveToBottomVisualLineOfCell(editor: Editor) {
		const cursor = editor.getCursor();
		const startLine = cursor.line;
		const line = editor.getLine(startLine);
		const endOfCellContent = getEndOfCellContent(line, cursor.ch);

		const inner = editor.activeCM;
		if (inner && inner !== editor.cm) {
			const lastSubLine = inner.state.doc.line(inner.state.doc.lines);
			const contentEnd  = lastSubLine.from + lastSubLine.text.trimEnd().length;
			// side=-1: contentEnd may sit exactly on a VL wrap boundary — always
			// resolve it to "the end of the line this position terminates" (the
			// actual bottom visual line), not the line after (which, for the true
			// end of the cell's content, doesn't visually exist).
			const endCoords = inner.coordsAtPos(contentEnd, -1);
			if (endCoords) {
				// x=0 is left of all inner-view content; posAtCoords snaps to the leftmost
				// character on the bottom visual line. y = midpoint of that line (height ≈ 18 px).
				const pos = inner.posAtCoords({ x: 0, y: endCoords.top + 9 }, false);
				if (pos !== null) {
					// assoc=1: pos is a VL-start position by construction (the leftmost
					// character of the bottom visual line) — explicit here defensively,
					// matching the explicit side=-1 above, so this dispatch's own
					// intent doesn't depend on CM6's default resolution at a wrap
					// boundary. Confirmed live (2026-09-19, isolation-tested against
					// this exact line reverted) that this particular dispatch was
					// never actually the cause of any observed bug on its own — the
					// real bug was entirely in applyRowCrossGoalColumnSync, called
					// right after this function returns (from placeAtBottomVL/
					// scheduleBottomVisualLine), which used to unconditionally force
					// assoc=-1 two animation frames later regardless of whether any
					// realignment was actually needed — silently overwriting this
					// dispatch's own assoc, both flickering the caret's first paint
					// and causing a second immediate Cursor UP to overshoot by one
					// extra visual line. Fixed at the source in
					// applyRowCrossGoalColumnSync itself (see its own doc comment).
					inner.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(pos, 1)]) });
					return;
				}
			}
		}

		// Fallback: goDown loop.
		// goRight works around a Live Preview issue where goDown from the leftmost
		// cell position (placed by cm.dispatch) exits the table immediately.
		editor.exec('goRight');
		if (editor.getCursor().line !== startLine) {
			editor.setCursor(cursor);
			return;
		}
		editor.exec('goLeft');

		let lastPos = editor.getCursor();
		let breakReason: 'endOfCell' | 'noMove' | 'exitedLine' = 'noMove';

		while (true) {
			editor.exec('goDown');
			const newPos = editor.getCursor();

			if (newPos.line !== startLine) {
				breakReason = 'exitedLine';
				break;
			}
			if (newPos.ch === lastPos.ch) {
				breakReason = 'noMove';
				break;
			}
			if (newPos.ch >= endOfCellContent) {
				breakReason = 'endOfCell';
				break;
			}

			lastPos = { line: newPos.line, ch: newPos.ch };
		}

		if (breakReason === 'endOfCell') {
			// Move back to lastPos using goLeft while the inner view is still active.
			// Dispatching to the outer CM view (setCursorViaCm) would destroy the inner
			// view, causing native-cursor to lose coordsAtPos and drop the cursor display.
			let pos = editor.getCursor();
			for (let step = 0; step < 64 && pos.ch > lastPos.ch; step++) {
				editor.exec('goLeft');
				const newP = editor.getCursor();
				if (newP.ch >= pos.ch) break;
				pos = newP;
			}
			return;
		}

		if (breakReason === 'exitedLine') {
			editor.exec('goUp');
		}
	}


	// Reads the pixel-x "goal column" to preserve across a table row-crossing
	// (or table entry from plain text), straight off CM6's own native
	// SelectionRange.goalColumn — the same field @codemirror/commands'
	// cursorLineUp/cursorLineDown maintain, which is why intra-cell goUp/
	// goDown already preserve column "for free" (see handleCellStartSnap's
	// own "CM6 goal-column memory" comment). No new plugin-owned tracking:
	// typing/clicking dispatch a fresh selection with no goalColumn set, so a
	// later read here naturally falls back to the live coordsAtPos position —
	// the same reset-for-free behavior real Vim/Emacs curswant semantics
	// need. Must be called BEFORE the crossing happens, while the source view
	// (an inner cell view, or the outer plain-text view when entering a
	// table fresh — see moveCursorUpIntoTable/moveCursorDownIntoTable) is
	// still the active one. editor.activeCM already resolves to whichever of
	// those is current, so no inner-vs-outer branching is needed here.
	private computeRowCrossPixelGoal(editor: Editor): number | null {
		const view = editor.activeCM;
		const goalColumn = view.state.selection.main.goalColumn;
		const rect = view.contentDOM.getBoundingClientRect();
		if (goalColumn !== undefined) return rect.left + goalColumn;
		// side=-1: head may sit exactly on a visual-line wrap boundary (e.g.
		// right after a trailing space that wraps) — without it, CM6 defaults
		// to reporting the *next* visual line's start (x = rect.left) instead
		// of the true end of the line the cursor is visually on.
		const coords = view.coordsAtPos(view.state.selection.main.head, -1);
		return coords ? coords.left : null;
	}

	// Re-seeds the destination cell's own inner view with the preserved goal
	// column, once the row-crossing has already landed. Reuses
	// refineDisplayLineColumn (vim-mode gj/gk's own step-2 primitive)
	// unmodified for the horizontal correction itself, then re-reads
	// editor.activeCM afterward — refineDisplayLineColumn dispatches via
	// setCursorViaCm, which can trigger Obsidian's own inner-view (re)focus —
	// and writes goalColumn onto that settled view's own selection, same
	// same-position-dispatch-for-metadata idiom the assoc-fix blocks in
	// moveCursorUpInTable/moveCursorDownInTable already use. Assumes the
	// destination inner view is already mounted; callers that aren't sure
	// (moveCursorDownInTable has no existing placement step to piggyback on)
	// go through applyRowCrossGoalColumn instead. No-op if there's no goal to
	// preserve. Re-seeds onto editor.activeCM — the inner cell view, or the
	// outer document view if the crossing exited the table entirely — since
	// goalColumn still matters in plain text: without writing it here, a
	// landing on a blank line (content-less, so refineDisplayLineColumn can
	// only place the cursor at ch 0) would otherwise leave nothing for a
	// later native goDown/goUp to inherit, silently forgetting the preserved
	// column the moment the crossing passes through any zero-width line.
	//
	// The actual correction is deferred two animation frames past whatever
	// tick this is called on. Confirmed live (2026-08-28, via a dedicated
	// frame-by-frame diagnostic, not guessed) that entering a table cell from
	// plain text triggers an Obsidian-internal cell-focus reconciliation that
	// silently resets the cursor back to that cell's own line-start,
	// asynchronously, one animation frame after the frame this function's
	// own (otherwise-correct) dispatches land on — i.e. calling this
	// synchronously wins the position for exactly one frame and then loses
	// it to that reset. Landed empirically on two frames of deferral (the
	// reset was fully settled by the second frame in every observed run);
	// there is no public Obsidian API to await that reconciliation directly.
	private applyRowCrossGoalColumnSync(editor: Editor, pixelGoal: number | null) {
		if (pixelGoal === null) return;
		requestAnimationFrameOnActiveWindow(() => {
			requestAnimationFrameOnActiveWindow(() => {
				const viewBeforeRefine = editor.activeCM;
				const headBeforeRefine = viewBeforeRefine.state.selection.main.head;
				const assocBeforeRefine = viewBeforeRefine.state.selection.main.assoc;
				this.refineDisplayLineColumn(editor, pixelGoal, true);
				const view = editor.activeCM;
				const head = view.state.selection.main.head;
				const rect = view.contentDOM.getBoundingClientRect();
				// assoc: head may sit exactly on a visual-line wrap boundary, so
				// whether it should render as "this line's own right edge" or
				// "the next line's own left edge" is genuinely ambiguous without
				// checking. Originally hardcoded to -1 unconditionally (2026-08-28
				// fix: reusing whatever assoc the selection already carried
				// defaulted to rendering a same-cell row-crossing's clamped
				// landing as the destination's *second* visual line's left edge
				// instead of its first (intended) visual line's right edge).
				//
				// But a hardcoded -1 is wrong whenever refineDisplayLineColumn
				// didn't actually need to move/clamp anything — e.g.
				// moveToBottomVisualLineOfCell's own VL_n-start landing, called
				// right before this in placeAtBottomVL/scheduleBottomVisualLine,
				// where pixelGoal already matches (or falls short of) that
				// landing's own position: forcing -1 there relabels a genuine
				// VL_n-start as the line ABOVE's own right edge instead, silently
				// undoing that landing's own assoc=1 two frames later (confirmed
				// live 2026-09-19: caused a second immediate Cursor UP to
				// overshoot by one extra visual line). A pure geometric check
				// ("is head a line-start") can't tell these two cases apart
				// either — at a wrap boundary, "this line's own start" and "the
				// line above's own end" describe the identical offset, so that
				// check is true for both regardless of which one is intended.
				//
				// The signal that actually distinguishes them: did this call's
				// own refinement move the position at all, AND are we still
				// inside a genuine table-cell inner view (moveToBottomVisualLineOfCell
				// never runs against the outer, plain-text view, so an
				// unchanged head there can't be one of its deliberate
				// landings — e.g. a blank/short exit line where there's
				// nothing to clamp to; that case must still force -1, same as
				// before). If head is unchanged from before refineDisplayLineColumn
				// ran AND we're still in a distinct inner view, no clamping
				// happened — whatever assoc was already there (e.g.
				// moveToBottomVisualLineOfCell's own 1) was already correct for
				// it and must be preserved, not re-decided. Otherwise the
				// original -1 rule applies (confirmed live 2026-09-19: still
				// correct for the clamped-to-a-wrap-boundary case).
				const stillInDistinctInnerView = view !== editor.cm;
				const assoc = (stillInDistinctInnerView && head === headBeforeRefine) ? assocBeforeRefine : -1;
				view.dispatch({
					selection: EditorSelection.create([
						EditorSelection.cursor(head, assoc, undefined, pixelGoal - rect.left),
					]),
				});
			});
		});
	}

	// Sync-or-deferred wrapper for moveCursorDownInTable's row-crossings,
	// mirroring scheduleBottomVisualLine's own "mounted? apply now : defer one
	// tick" idiom (moveCursorUpInTable's own crossings instead piggyback on
	// placeAtBottomVL's existing split — see its own call sites below).
	private applyRowCrossGoalColumn(editor: Editor, pixelGoal: number | null) {
		if (pixelGoal === null) return;
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) {
			// Exited the table entirely — the outer document view is always
			// already mounted (no "not yet mounted" concern like a fresh
			// inner cell view), so this applies immediately, no defer needed.
			this.applyRowCrossGoalColumnSync(editor, pixelGoal);
			return;
		}
		if (inner.coordsAtPos(inner.state.selection.main.head)) {
			this.applyRowCrossGoalColumnSync(editor, pixelGoal);
			return;
		}
		if (this._inScrollPage) return;
		setTimeoutOnActiveWindow(() => {
			if (editor.inTableCell) {
				this.applyRowCrossGoalColumnSync(editor, pixelGoal);
			}
		}, 0);
	}


	//===========================================================================
	// Infrastructure
	//===========================================================================

	private isPositionInTable(editor: Editor, line: number, ch: number, alreadyInTable = false): boolean {
		// A leading `|` isn't required — GFM tables may omit both edge pipes
		// (see table-cell-utils.ts's own getCellBoundaries) — so this cheap
		// fast-path (callers already know we're walking line-by-line from a
		// confirmed table context, just need to tell "still in it" from
		// "walked off the end") checks for any real separator pipe instead.
		// A genuinely table-less line never has one (ignoring the degenerate,
		// unparseable 1-cell/both-edges-omitted row, which isn't recognizable
		// as a table at all to begin with).
		if (alreadyInTable) return getPipePositions(editor.getLine(line)).length > 0;
		const cm = editor.cm;
		if (!cm) return false;

		const posObj = (line !== undefined && ch !== undefined)
			? { line, ch }
			: editor.getCursor();
		const pos = editor.posToOffset(posObj);

		const tree = syntaxTree(cm.state);

		let node = tree.resolveInner(pos, -1);
		while (node) {
			if (node.name.includes('Table') || node.name.includes('table')) {
				return true;
			}
			node = node.parent!;
		}

		return false;
	}


	// Returns true if the given line is part of a blockquote or callout block,
	// including lazy continuation lines (HyperMD-quote-lazy).
	private isLineInQuote(editor: Editor, line: number): boolean {
		const cm = editor.cm;
		if (!cm) return false;

		const lineText = editor.getLine(line);
		const pos = editor.posToOffset({ line, ch: lineText.length });

		let node = syntaxTree(cm.state).resolveInner(pos, -1);
		while (node) {
			if (node.name.includes('HyperMD-quote')) return true;
			node = node.parent!;
		}
		return false;
	}


	// Scroll the view so the cursor appears at targetScreenY pixels from the top of the
	// scroll area. Works for both regular text and LP table cells: uses getCursorScreenY()
	// (window.getSelection) rather than cm.state.selection.main.head, so the result is
	// correct even when the outer CM head points to the row start (VL1) instead of the
	// actual inner cursor position in a wrapped cell.
	private scrollToCursorAtY(editor: Editor, targetScreenY: number) {
		const cm = editor.cm;
		if (!cm) return;
		const cursorTop = this.getCursorScreenY(cm);
		if (cursorTop === null) return;
		const scrollRect = cm.scrollDOM.getBoundingClientRect();
		const docY = cursorTop - scrollRect.top + cm.scrollDOM.scrollTop;
		cm.scrollDOM.scrollTop = Math.max(0, docY - targetScreenY);
	}

	// Use cm.dispatch directly to avoid triggering Obsidian's table editor
	// interference that occurs when moving the cursor within a Live Preview table.
	private recenter(editor: Editor) {
		const cm = editor.cm;
		if (!cm) return;
		this.scrollToCursorAtY(editor, cm.scrollDOM.clientHeight / 2);
	}

	// Cycles center → top → bottom on successive presses; resets on any other action.
	private recenterTopBottom(editor: Editor) {
		const cm = editor.cm;
		if (!cm) return;
		const h      = cm.scrollDOM.clientHeight;
		const margin = this.RECENTER_TOP_BOTTOM_MARGIN_LINES * cm.defaultLineHeight;

		const targetY = this._recenterStep === 0 ? h / 2
		              : this._recenterStep === 1 ? margin
		              :                            h - margin - cm.defaultLineHeight;

		this.scrollToCursorAtY(editor, targetY);
		this._recenterStep = (this._recenterStep + 1) % 3;
	}

	// Ctrl-L (recenter/recenter-top-bottom) in a Bases table view's own
	// cell-selection mode: `.bases-table-container` itself is NOT the
	// scrollable element (its own scrollHeight/clientHeight are always
	// equal) — the real scrollable ancestor is its own parent,
	// `.bases-view`. The scroll-to-Y formula is
	// `scrollTop + (rect.top - scrollRect.top) - targetY` — the
	// `- scrollRect.top` term matters once `.bases-view` doesn't sit at
	// page y=0 (a tab bar/split above it), confirmed live via a forced
	// nonzero-offset diagnostic — dropping it drifts "top" behind the
	// sticky header and "bottom" short by exactly that offset.
	// `.bases-thead` is `position: sticky`, permanently occupying the
	// top of its own viewport — subtracted from available height for
	// "center" and added as a floor for "top"; "bottom" needs no such
	// adjustment since the sticky header never affects the bottom edge.
	private recenterBasesScrollTo(container: HTMLElement, targetY: number) {
		const scrollEl = container.closest<HTMLElement>('.bases-view');
		const cellEl = container.querySelector<HTMLElement>('.bases-table-active-cell');
		if (!scrollEl || !cellEl) return;
		const rect = cellEl.getBoundingClientRect();
		const scrollRect = scrollEl.getBoundingClientRect();
		scrollEl.scrollTop = Math.max(0, scrollEl.scrollTop + (rect.top - scrollRect.top) - targetY);
	}

	private getBasesHeaderHeight(scrollEl: HTMLElement): number {
		const headerEl = scrollEl.querySelector<HTMLElement>('.bases-thead');
		return headerEl?.getBoundingClientRect().height ?? 0;
	}

	private recenterBases(container: HTMLElement) {
		const scrollEl = container.closest<HTMLElement>('.bases-view');
		if (!scrollEl) return;
		const headerHeight = this.getBasesHeaderHeight(scrollEl);
		this.recenterBasesScrollTo(container, headerHeight + (scrollEl.clientHeight - headerHeight) / 2);
	}

	// Cycles center → top → bottom, sharing the SAME `_recenterStep`
	// state as the note body's own recenterTopBottom — a user is only
	// ever in one context at a time. rowHeight uses the active cell's
	// own getBoundingClientRect().height directly — `.bases-table-active-cell`
	// has no `.bases-tr` ancestor in this Obsidian version's own Bases
	// DOM (`.bases-tr` is used for click-targeting in E2E specs only,
	// never a parent of the cells).
	private recenterTopBottomBases(container: HTMLElement) {
		const scrollEl = container.closest<HTMLElement>('.bases-view');
		const cellEl = container.querySelector<HTMLElement>('.bases-table-active-cell');
		if (!scrollEl || !cellEl) return;
		const headerHeight = this.getBasesHeaderHeight(scrollEl);
		const h = scrollEl.clientHeight;
		const rowHeight = cellEl.getBoundingClientRect().height || 30;
		const margin = this.RECENTER_TOP_BOTTOM_MARGIN_LINES * rowHeight;
		const targetY = this._recenterStep === 0 ? headerHeight + (h - headerHeight) / 2
		              : this._recenterStep === 1 ? headerHeight + margin
		              :                            h - margin - rowHeight;
		this.recenterBasesScrollTo(container, targetY);
		this._recenterStep = (this._recenterStep + 1) % 3;
	}

	// Shared scroll-to-Y primitive, same formula as scrollToCursorAtY but
	// parametrized on an arbitrary element's rect instead of the CM6
	// cursor's screen position.
	private scrollElementToY(cm: EditorView, el: HTMLElement, targetScreenY: number) {
		const rect = el.getBoundingClientRect();
		const scrollRect = cm.scrollDOM.getBoundingClientRect();
		const docY = rect.top - scrollRect.top + cm.scrollDOM.scrollTop;
		cm.scrollDOM.scrollTop = Math.max(0, docY - targetScreenY);
	}

	// Ctrl-L, broadened from Bases-only to the rest of the Properties
	// panel: `.metadata-container` sits INSIDE the SAME `.cm-scroller`
	// the note body itself scrolls through (confirmed live via a DOM
	// dump — scrolling far down in the body scrolls the Properties panel
	// out of view right along with it), unlike Bases' own separate
	// `.bases-view` scroller — so the same scroll primitive the body's
	// own cursor-based recenter uses applies here unchanged, just
	// targeting the focused property element's own rect instead of the
	// CM6 cursor's screen position.
	private recenterPropertyPanel(el: HTMLElement) {
		// .closest(), not .matches() -- el is whatever's actually focused,
		// which while editing a Bases cell is the cell's own value widget
		// nested INSIDE .bases-table-container, never the container
		// itself. Confirmed live: recenterBases/recenterTopBottomBases
		// only need an element they can reach .bases-view and
		// .bases-table-active-cell from, which this ancestor lookup finds
		// just as well as the container itself would.
		const basesContainer = el.closest<HTMLElement>(BASES_TABLE_CONTAINER_SELECTOR);
		if (basesContainer) { this.recenterBases(basesContainer); return; }
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const cm = (view?.editor ?? findEditorInDocument(el.ownerDocument))?.cm;
		if (!cm) return;
		this.scrollElementToY(cm, el, cm.scrollDOM.clientHeight / 2);
	}

	private recenterTopBottomPropertyPanel(el: HTMLElement) {
		const basesContainer = el.closest<HTMLElement>(BASES_TABLE_CONTAINER_SELECTOR);
		if (basesContainer) { this.recenterTopBottomBases(basesContainer); return; }
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const cm = (view?.editor ?? findEditorInDocument(el.ownerDocument))?.cm;
		if (!cm) return;
		const h = cm.scrollDOM.clientHeight;
		const margin = this.RECENTER_TOP_BOTTOM_MARGIN_LINES * cm.defaultLineHeight;
		const targetY = this._recenterStep === 0 ? h / 2
		              : this._recenterStep === 1 ? margin
		              :                            h - margin - cm.defaultLineHeight;
		this.scrollElementToY(cm, el, targetY);
		this._recenterStep = (this._recenterStep + 1) % 3;
	}


	//===========================================================================
	// Page down / Page up
	//===========================================================================

	private pageDown(editor: Editor) {
		if (this.markActive) { this.extendMarkPage(editor, true); return; }
		this.scrollPage(editor, 1);
	}
	private pageUp(editor: Editor) {
		if (this.markActive) { this.extendMarkPage(editor, false); return; }
		this.scrollPage(editor, -1);
	}

	// Page Up/Down (Set-mark candidate): rather than reimplementing
	// scrollPage's own pixel-measurement/table-callout-embed-aware
	// step logic (real coordinate reads against the actually-rendered
	// page, not something crunchable as a pure function), this computes
	// the real target by temporarily disabling the mark and letting
	// scrollPage run its own already-proven PLAIN-cursor logic
	// unchanged, then reads back wherever the plain cursor actually
	// landed once it's genuinely settled (scrollPage's own onSettled
	// hook — reading any earlier risks Obsidian's own LP normalizer
	// still being mid-correction). The real extend is applied as a
	// separate, final dispatch on top of that reading, matching every
	// other extendMark* command's own "this plugin's own dispatch,
	// never scrollPage's internal ones" convention.
	//
	// Anchor: unchanged if starting outside a table. If starting inside
	// one, snapped to that table's own edge BEHIND the extend direction
	// (findTableOwnEdge, same convention as extendMarkBufferEdge) so the
	// whole table you started in is swept into the selection as one
	// block, not just the exact cell Set-mark happened to be pressed in
	// — this is required behavior, not optional.
	//
	// Head: if the plain landing settles outside any table, used as-is.
	// If it settles inside one, snapped to that table's own edge AHEAD
	// of the extend direction (the one actually being passed through) —
	// same "whole table, atomic" policy, now applied to the landing
	// side instead of the starting side — which means exiting that cell
	// via exitCellWithSelection rather than ending with DOM focus parked
	// inside it.
	//
	// Multi-cursor is deliberately out of scope here, same simplification
	// extendMarkBufferEdge's own in-cell branch already makes: only
	// cm.state.selection.main is read/written throughout. A deliberate
	// scope decision (2026-10-17): multi-cursor + Set-mark + table-crossing
	// Page Up/Down is a separate, accepted limitation, not blocking this.
	private extendMarkPage(editor: Editor, forward: boolean) {
		const cm = editor.cm;
		const inner = editor.activeCM;
		const startedInCell = !!(editor.inTableCell && inner && inner !== cm);

		const anchor = startedInCell
			? editor.posToOffset(this.findTableOwnEdge(editor, editor.getCursor().line, !forward))
			: cm.state.selection.main.anchor;

		const wasActive = this.markActive;
		this.markActive = false;
		// scrollPage's plain-cursor commands (CM6's own cursorPageUp/Down in
		// the fast path, this plugin's moveCursorUp/Down -> goUp/goDown in
		// the slow path) all special-case a non-empty range by collapsing
		// to its near edge instead of actually paging — confirmed by
		// reading @codemirror/commands' cursorByPage directly. Toggling
		// markActive alone doesn't touch the real CM6 selection, so without
		// this collapse, scrollPage never sees a plain cursor and the whole
		// page-move silently degenerates into a same-page edge collapse.
		this.collapseActiveSelectionToHead(editor);
		this.scrollPage(editor, forward ? 1 : -1, () => {
			this.markActive = wasActive;

			const landedInner = editor.activeCM;
			const landedInCell = !!(editor.inTableCell && landedInner && landedInner !== editor.cm);
			if (!landedInCell) {
				const head = editor.cm.state.selection.main.head;
				editor.cm.dispatch({ selection: { anchor, head }, userEvent: 'select.uch', scrollIntoView: true });
				return;
			}

			const landedLine = editor.getCursor().line;
			const farEdge = this.findTableOwnEdge(editor, landedLine, forward);
			const head = editor.posToOffset(farEdge);
			this.exitCellWithSelection(editor, farEdge.line, forward, anchor, head);
		});
	}

	// Returns the viewport-relative Y coordinate of the current browser cursor.
	// Works inside LP table cells (unlike cm.coordsAtPos). Returns null when off-screen.
	// view: when provided, used as a precise fallback via coordsAtPos when the selection
	// rect has zero height (e.g. cursor at ch=0 of the first line).
	private getCursorScreenY(view?: EditorView): number | null {
		// In a popout window, the native DOM Selection can lag several
		// frames behind CM6's own state while stepping across a table's
		// inner-view boundaries (Obsidian recreates that DOM async) — its
		// rect stays non-zero-height but frozen at a stale position for many
		// calls in a row, then jumps once it finally catches up. coordsAtPos
		// reads CM6's own layout directly and doesn't have this lag, so
		// prefer it whenever we're actually in a popout (activeWindow !==
		// window); the main window's own existing DOM-Selection-first
		// behavior is left untouched since it isn't affected by this and is
		// already known-working there.
		if (view && activeWindow !== window) {
			const coords = view.coordsAtPos(view.state.selection.main.head);
			if (coords) return coords.top;
		}
		const sel = activeWindow.getSelection();
		if (!sel || sel.rangeCount === 0 || !sel.focusNode) return null;
		// Collapse to the focus (head/cursor) end specifically — sel.getRangeAt(0)'s
		// own getBoundingClientRect() returns the UNION box of the whole anchor..head
		// span whenever a real (non-empty) selection is active (e.g. Set-mark), not
		// the caret/head's own position. Confirmed live 2026-10-22: with Set-mark
		// active and the selection extended downward, Recenter centered on the mark
		// (anchor, near the top of the union box) instead of the actual cursor.
		const range = activeDocument.createRange();
		range.setStart(sel.focusNode, sel.focusOffset);
		range.collapse(true);
		const rect = range.getBoundingClientRect();
		if (rect.height > 0) return rect.top;
		// Collapsed range with zero height: try coordsAtPos for accurate line top.
		if (view) {
			const coords = view.coordsAtPos(view.state.selection.main.head);
			if (coords) return coords.top;
		}
		const node = range.startContainer;
		const el   = node.instanceOf(Element) ? node : node.parentElement;
		return el?.getBoundingClientRect().top ?? null;
	}

	// Page down/up: move cursor one screen, then restore cursor screen position.
	// Uses moveCursorDown/Up to traverse tables and callouts correctly.
	private _inScrollPage    = false;
	private _scrollPageGenId = 0;

	// scrollPage operates in four phases:
	//   1. Record prevScreenY — cursor's Y within the scroll area before any movement.
	//   2. Loop — advance cursor one page via moveCursorDown/Up, measuring real pixel progress.
	//   3. Scroll — call scrollToCursorAtY to restore the cursor to prevScreenY on screen.
	//   4. Watch — detect LP cursor normalization and re-run scrollToCursorAtY after it settles.
	// onSettled (optional, default none, no behavior change for every
	// existing caller): fires once Phase 4 below has genuinely finished —
	// either no LP-normalizer correction was needed (5 clean RAF frames),
	// or one was and its own 100ms-later fixup has already run. Added for
	// extendMarkPage, which needs to read the real, final landing position
	// before applying its own extend dispatch — reading it any earlier
	// risks capturing a position LP's normalizer is about to move out
	// from under it.
	private scrollPage(editor: Editor, direction: 1 | -1, onSettled?: () => void) {
		const cm = editor.cm;
		if (!cm) { onSettled?.(); return; }

		const target = cm.scrollDOM.clientHeight;

		// Phase 1: record cursor's scroll-area-relative Y (viewport Y minus scrollRect.top).
		// Used by phase 3 to restore the cursor to the same on-screen position after scrolling.
		const scrollRect  = cm.scrollDOM.getBoundingClientRect();
		const rawY        = this.getCursorScreenY(cm);
		const prevScreenY = rawY !== null ? rawY - scrollRect.top : cm.scrollDOM.clientHeight / 2;

		// Phase 1.5: scan the traversal range for special content that needs the step loop.
		// Tables and callouts require moveCursorDown/Up for correct cell/line navigation.
		// Embeds can have unpredictable heights that confuse delta tracking.
		// Scan from the cursor to ~1 page ahead (not just cm.viewport) so that tables just
		// outside the rendered viewport but within the scroll distance are also detected.
		const estimatedLines = Math.ceil(target / cm.defaultLineHeight) + 5;
		const curLine  = editor.getCursor().line;
		const docLines = cm.state.doc.lines;
		const scanFrom = direction > 0
			? cm.state.selection.main.head
			: cm.state.doc.line(Math.max(1, curLine - estimatedLines)).from;
		const scanTo   = direction > 0
			? cm.state.doc.line(Math.min(docLines, curLine + estimatedLines)).to
			: cm.state.selection.main.head;
		let hasSpecialInView = false;
		syntaxTree(cm.state).iterate({
			from: scanFrom, to: scanTo,
			enter: (node) => {
				if (hasSpecialInView) return false;
				if (node.name.includes('HyperMD-table') || node.name.includes('HyperMD-quote')) {
					hasSpecialInView = true; return false;
				}
			},
		});
		// String-based fallback: syntax tree node names vary by Obsidian version/mode.
		if (!hasSpecialInView) {
			const scanText = cm.state.doc.sliceString(scanFrom, scanTo);
			hasSpecialInView = /^\|/m.test(scanText)           // table rows
				|| /^>/m.test(scanText)                        // blockquotes / callouts
				|| /^!(?:\[\[|\[)/m.test(scanText);            // embeds
		}
		// Phase 2: move cursor one page.
		if (!hasSpecialInView) {
			// Fast path: single CM6 native command (no intermediate scrollIntoView calls).
			if (direction > 0) {
				cursorPageDown(cm);
			} else {
				cursorPageUp(cm);
			}
		} else {
			// Slow path: step loop handles tables, callouts, and variable-height widgets.
			// scrollIntoView each step keeps the cursor on-screen so table navigation
			// functions (which rely on coordsAtPos) work correctly.
			const getDocY = (): number | null => {
				// Re-checked every call, not captured once: the active view can
				// switch between the outer document and a table cell's own
				// inner view as the loop steps across a table's boundary.
				// coordsAtPos on the outer view alone would read a stale outer
				// selection head while the real cursor has already moved into
				// the inner view. The scroll container itself stays the outer
				// document's own scrollDOM regardless.
				const currentView = editor.activeCM ?? cm;
				const y = this.getCursorScreenY(currentView);
				return y !== null ? y + cm.scrollDOM.scrollTop : null;
			};
			const moveCursor = direction > 0
				? (e: Editor) => this.moveCursorDown(e)
				: (e: Editor) => this.moveCursorUp(e);
			let prev     = editor.getCursor();
			let consumed = 0;
			// Confirmed live in a popout window: coordsAtPos/DOM-Selection-based
			// measurement of a table cell's inner view can return a frozen,
			// stale Y for many consecutive steps in a row (each one a real,
			// different logical position — the loop's own no-op check doesn't
			// catch it) before suddenly "catching up" with one big jump —
			// unlike the main window, where every step measures correctly.
			// Cross-window layout reads apparently don't force the same
			// synchronous reflow same-window ones do. A single zero/near-zero
			// delta is still treated as genuine (the horizontal-move-only case
			// this branch was originally written for), but once it repeats,
			// treat it as an unmeasurable stale read and fall back to
			// defaultLineHeight instead of silently accumulating nothing —
			// this bounds both the stall and the eventual overshoot.
			let consecutiveZeroDelta = 0;
			this._inScrollPage = true;
			try {
				while (consumed < target) {
					const prevDocY = getDocY();
					moveCursor(editor);
					const cur = editor.getCursor();
					if (cur.line === prev.line && cur.ch === prev.ch) break;
					prev = cur;
					cm.dispatch({
						effects: EditorView.scrollIntoView(cm.state.selection.main.head, { y: 'nearest' }),
					});
					const curDocY = getDocY();
					const delta   = (prevDocY !== null && curDocY !== null)
					              ? (curDocY - prevDocY) * direction : null;
					let step: number;
					if (delta !== null && delta >= 1) {
						consecutiveZeroDelta = 0;
						step = delta;
					} else if (delta !== null && consecutiveZeroDelta === 0) {
						// |delta| < 1: horizontal movement on the same visual line, no vertical progress.
						consecutiveZeroDelta++;
						step = 0;
					} else {
						step = cm.defaultLineHeight;
					}
					consumed += step;
				}
			} finally {
				this._inScrollPage = false;
			}
		}

		// Phase 3: scrollIntoView only guarantees the cursor is visible, not at prevScreenY.
		// scrollToCursorAtY adjusts scrollTop so the cursor lands at the recorded position.
		this.scrollToCursorAtY(editor, prevScreenY);

		const savedHead = cm.state.selection.main.head;
		const genId     = ++this._scrollPageGenId;

		// Phase 4: Obsidian's LP normalizer fires in the first rAF (~20ms) after the loop's
		// scrollIntoView calls, moving the cursor to an invalid position. LP widget heights
		// also shift during the transition, so savedScrollTop would place the cursor at the
		// wrong Y — re-run scrollToCursorAtY instead once LP has stabilized (~100ms later).
		// genId cancels a stale watcher when a new scrollPage call arrives first.
		let frames = 0;
		const watchNormalization = () => {
			if (this._scrollPageGenId !== genId) return; // superseded by a newer call — no onSettled, that call owns it now
			if (cm.state.selection.main.head !== savedHead) {
				setTimeoutOnActiveWindow(() => {
					if (this._scrollPageGenId !== genId) return;
					cm.dispatch({ selection: { anchor: savedHead, head: savedHead } });
					this.scrollToCursorAtY(editor, prevScreenY);
					onSettled?.();
				}, 100);
				return;
			}
			if (++frames < 5) { requestAnimationFrameOnActiveWindow(watchNormalization); return; }
			onSettled?.();
		};
		requestAnimationFrameOnActiveWindow(watchNormalization);
	}


	// preserveActiveSelection (default false, unchanged behavior for every
	// existing caller): when true and the live selection is currently
	// non-empty (anchor !== head — e.g. Vim's Visual/Visual Line mode),
	// keeps that anchor and only moves head to the new position, instead of
	// collapsing to a bare point. A collapsed-point dispatch reads to Vim as
	// "the user cleared the selection externally", silently dropping back
	// to Normal mode — this is what gg/G's own jumpToDocumentLine opts into
	// (see its own call site) to fix that without changing this method's
	// behavior for its many other callers (Ctrl-N/P, row/cell crossings,
	// etc.), none of which are expected to run mid-selection today.
	private setCursorViaCm(editor: Editor, line: number, ch: number, preserveActiveSelection = false) {
		const targetInTable = this.isPositionInTable(editor, line, ch);
		const cm = editor.cm;
		const pos = editor.posToOffset({ line, ch });
		// Short-circuits before touching cm.state at all when
		// preserveActiveSelection is false (the default) — every other
		// caller's own test mocks only stub what setCursorViaCm actually
		// used to read.
		const current = preserveActiveSelection ? cm.state.selection.main : null;
		const anchor = current && current.anchor !== current.head ? current.anchor : pos;
		cm.dispatch({ selection: { anchor, head: pos }, userEvent: 'move' });
		this.focusAfterCursorMove(editor, cm, targetInTable);
	}

	// Multi-cursor-safe sibling of setCursorViaCm above: computeTarget is
	// called once per EXISTING selection range (not just the primary one),
	// and every range is repositioned in a single dispatch instead of
	// collapsing the selection down to one cursor. Returning null for a
	// given range leaves it exactly where it was (e.g. already at the
	// target, or a no-op for that specific range) — and when every range
	// returns null, skips the dispatch entirely, matching the old
	// single-cursor callers' own "already there, do nothing" guards (no
	// spurious selectionSet transaction, e.g. from pressing End already at
	// a line's end). Targets are raw CM6 offsets (not {line, ch}) so
	// callers that already have an offset (e.g. from moveToLineBoundary)
	// can pass it straight through, along with its assoc — needed at VL
	// wrap points, same as the single-cursor callers below already relied
	// on. Table-entry/exit focus handling only looks at the resulting MAIN
	// range: only one view (outer or one inner table cell) can hold DOM
	// focus at a time, so secondary ranges can't affect this independently.
	private setCursorsViaCm(editor: Editor, computeTarget: (range: SelectionRange) => { pos: number; assoc?: -1 | 1 } | null) {
		const cm = editor.cm;
		let changed = false;
		const ranges = cm.state.selection.ranges.map(range => {
			const target = computeTarget(range);
			if (!target) return range;
			changed = true;
			return EditorSelection.cursor(target.pos, target.assoc);
		});
		if (!changed) return;
		const selection = EditorSelection.create(ranges, cm.state.selection.mainIndex);
		cm.dispatch({ selection, scrollIntoView: true, userEvent: 'move' });
		const mainPos = editor.offsetToPos(selection.main.head);
		// Probes with ch=1, not mainPos.ch — matching every other
		// isPositionInTable call site in this file (see
		// reconcileSecondaryRangesAfterTableCrossing's own identical fix,
		// 2026-10-14). Currently unreachable (Home/End never land on a
		// table's own line), but setCursorsViaCm is a general-purpose
		// multi-cursor helper any future caller could reuse for a motion
		// that does.
		this.focusAfterCursorMove(editor, cm, this.isPositionInTable(editor, mainPos.line, 1));
	}

	// Shared by setCursorViaCm/setCursorsViaCm above.
	private focusAfterCursorMove(editor: Editor, cm: EditorView, targetInTable: boolean) {
		if (!targetInTable) {
			// Exiting the table: outer CM must receive keyboard events.
			cm.focus();
		} else {
			// Navigating to a table cell: do NOT call cm.focus().
			// Normally Obsidian auto-creates and auto-focuses the inner view when
			// cm.dispatch places the cursor in a table cell.  However, if the outer
			// CM already held DOM focus before the dispatch (e.g. after editor.setLine
			// in Kill Line), Obsidian skips auto-focus.  Transfer focus explicitly in
			// the next frame to cover that case without risking destroying the inner view.
			if (!this._inScrollPage) {
				requestAnimationFrameOnActiveWindow(() => {
					const inner = editor.activeCM;
					if (inner && inner !== cm && !inner.hasFocus) {
						inner.focus();
					}
				});
			}
		}
	}

	// Multi-cursor-safe dispatcher for in-cell motion (Home/End-in-table's
	// own shared shape, see their respective compute* functions): computes
	// every existing inner-view range's own result first (pure, no
	// dispatch). A range's own result is either 'exit' (this range needs to
	// leave the current cell — a different inner view) or 'stay' (a target
	// position within the SAME cell, possibly unchanged). Same
	// table-boundary policy as everywhere else in this file, just at CELL
	// granularity instead of table granularity: if the primary's own result
	// is 'exit', hands off entirely to onPrimaryExit, which already
	// collapses the whole selection on its own (tearing down this inner
	// view for a new one via the outer, single-cursor setCursorViaCm) — no
	// extra handling needed for that case. Otherwise batches every 'stay'
	// range into one dispatch and drops any OTHER range whose own result is
	// 'exit' when the primary's isn't (can't coexist with the primary in
	// the same cell's inner view).
	private dispatchInCellMotion(
		inner: EditorView,
		computeResult: (range: SelectionRange) => { kind: 'exit' } | { kind: 'stay'; pos: number; assoc?: -1 | 1 },
		onPrimaryExit: () => void,
	) {
		const sel = inner.state.selection;
		const main = sel.main;
		const mainIndex = sel.ranges.indexOf(main);
		const results = sel.ranges.map(computeResult);

		if (results[mainIndex].kind === 'exit') {
			onPrimaryExit();
			return;
		}

		let changed = false;
		let newMainIndex = -1;
		const kept: SelectionRange[] = [];
		sel.ranges.forEach((range, i) => {
			const result = results[i];
			const isMain = range === main;
			if (!isMain && result.kind === 'exit') {
				// Would leave this cell while the primary isn't — dropped.
				changed = true;
				return;
			}
			let keptRange = range;
			if (result.kind === 'stay' && result.pos !== range.head) {
				changed = true;
				keptRange = EditorSelection.cursor(result.pos, result.assoc);
			}
			if (isMain) newMainIndex = kept.length;
			kept.push(keptRange);
		});
		if (!changed) return;
		inner.dispatch({ selection: EditorSelection.create(kept, newMainIndex), userEvent: 'move' });
	}

	// Multi-cursor + table-boundary policy, shared by LEFT/RIGHT/UP/DOWN's
	// own wrappers above. A table cell is rendered through a separate inner
	// EditorView/EditorState from the outer document, and only one view can
	// hold DOM focus at a time — so once the PRIMARY range's motion settles
	// on one side (in a table cell or not), any OTHER range that ends up on
	// the opposite side cannot coexist with it in the same selection and is
	// dropped. The primary itself is never dropped — it defines which side
	// "wins" — which also makes this a no-op for the common single-cursor
	// case (ranges.length === 1) and for the case where the primary's own
	// move already collapsed the whole selection to one range (the existing
	// single-cursor table-entry/exit helpers already do this on their own,
	// matching this same policy by construction).
	private reconcileSecondaryRangesAfterTableCrossing(editor: Editor) {
		const cm = editor.cm;
		if (!cm) return;
		const sel = cm.state.selection;
		if (sel.ranges.length <= 1) return;
		const main = sel.main;
		const mainPos = editor.offsetToPos(main.head);
		// Probes with ch=1, not the range's own ch, matching every other
		// isPositionInTable call site in this file (e.g. moveCursorLeft's
		// own cursor.line ± 1, 1). Confirmed live: ch=0 exactly at a table's
		// own left/top edge resolves (via the syntax tree's side=-1 lean) as
		// "still outside" — a secondary landing exactly there via a plain
		// goRight reads as not-in-table for one extra step, visibly
		// rendering as stuck astride the table edge until the next motion
		// pushes it one character further in. What's actually being asked
		// here is "is this LINE part of a table", not the exact horizontal
		// position, so ch=1 (same fix as every existing caller already
		// uses) is the right probe regardless of where on the line the
		// range's own head happens to sit.
		const mainInTable = this.isPositionInTable(editor, mainPos.line, 1);
		const kept = sel.ranges.filter(range => {
			if (range === main) return true;
			const pos = editor.offsetToPos(range.head);
			return this.isPositionInTable(editor, pos.line, 1) === mainInTable;
		});
		if (kept.length === sel.ranges.length) return;
		cm.dispatch({
			selection: EditorSelection.create(kept, kept.indexOf(main)),
			userEvent: 'move',
		});
	}

	// Confirmed live in a popout window (see
	// project_popout_window_cursor_investigation memory): the cursor can
	// render invisible after landing in a table cell there, even though the
	// logical position is already correct. A bare second setCursorViaCm call
	// alone doesn't fix it (tried and reverted); what does is a real layout
	// measurement (coordsAtPos/posAtCoords) on the freshly-created inner view
	// immediately before that second call. Two frames of deferral, matching
	// every other "wait for Obsidian's async cell-focus reconciliation to
	// settle" spot in this codebase. No-op outside a table cell.
	private nudgeInnerViewVisible(editor: Editor) {
		requestAnimationFrameOnActiveWindow(() => {
			requestAnimationFrameOnActiveWindow(() => {
				const inner = editor.activeCM;
				if (inner && inner !== editor.cm) {
					const head = inner.state.selection.main.head;
					const coords = inner.coordsAtPos(head);
					if (coords) inner.posAtCoords({ x: coords.left, y: coords.top + 9 }, false);
				}
				const current = editor.getCursor();
				this.setCursorViaCm(editor, current.line, current.ch);
			});
		});
	}

	// Explicit scroll-into-view follow-up, same idiom jumpToDocumentLine/
	// jumpToBufferEdge already use for their own big jumps: setCursorViaCm
	// itself never requests one (left as-is to avoid changing behavior for
	// its many other, already-working callers, which are all short,
	// already-on-screen hops). A cross-line word jump can travel arbitrarily
	// far — skipping many blank lines, or exiting a table into more blank
	// lines beyond it — and can land outside the current viewport, so it
	// needs its own separate follow-up dispatch to the position it already
	// landed on (read back from the live selection rather than recomputed,
	// since setCursorViaCm may have already applied a further correction on
	// top of the original landing).
	// Re-asserts the CURRENT selection as-is (every range, not just main) so
	// the scrollIntoView transaction effect below can run without
	// collapsing a multi-cursor selection down to one range — confirmed
	// live (2026-10-14): moveCursorWordPlainText's own multi-range dispatch
	// was getting silently collapsed by this call immediately afterward,
	// whenever the primary's own word-motion crossed to a different line.
	private scrollCursorIntoView(editor: Editor) {
		const cm = editor.cm;
		cm.dispatch({ selection: cm.state.selection, scrollIntoView: true, userEvent: 'move' });
	}


	// Navigate to (targetLine, targetCh) via editor.exec goLeft/goRight, keeping the
	// inner CM view active. Dispatching to the outer CM view (setCursorViaCm) causes
	// Obsidian to destroy and recreate the inner view, which breaks native-cursor's
	// coordsAtPos. Falls back to setCursorViaCm if the loop cannot reach the target.

	// getActiveViewOfType(MarkdownView) returned undefined for a Canvas
	// file-node's own editor (no MarkdownView exists there at all),
	// permanently forcing every caller's table-aware logic off for
	// Canvas -- confirmed live as the actual cause of cursor-down not
	// entering/crossing a table cell there, even after
	// resolveFocusedEditor itself started resolving the right editor.
	// editorLivePreviewField is the same public StateField
	// resolveFocusedEditor already uses one level up (editorInfoField) --
	// reading it straight off the editor's own CM6 state needs no View
	// lookup at all, so it's current for any surface, not just
	// MarkdownView-backed ones.
	private isLivePreviewMode(editor: Editor): boolean {
		return !!editor.cm?.state.field(editorLivePreviewField, false);
	}


	// Returns the ch position of the content-start for smart Home in non-table lines.
	// When smartHomeStandard is OFF, always returns 0 (plain logical line start).
	// Public: also used by vim-support.ts's Vim J (joinLines) override, via the
	// VimSupportHost bridge.
	getBeginningOfLinePosition(line: string, ch: number): number {

		if (!this.settings.smartHomeStandard) {
			return 0;
		}

		// Strip blockquote prefix so the downstream pattern checks run on the content.
		// bqEnd is 0 for non-blockquote lines and added back to every return value.
		let bqEnd = 0;
		const bqMatch = line.match(/^(\s*>)+\s*/);
		if (bqMatch) {
			bqEnd = bqMatch[0].length;
			line = line.slice(bqEnd);
			ch -= bqEnd;
		}

		let result: RegExpMatchArray | null = null;
		if (this.settings.smartHomeAdvanced) {
			// Callout type marker: > [!type] Title → stop before Title (blockquote lines only)
			if (bqEnd > 0) {
				result = line.match(/^\[![^\]]+\][+-]?\s*/);
				if (result !== null && result[0].length < ch) return bqEnd + result[0].length;
			}
			// Headings in an unordered list (Adv.)
			// `- # heading-text`, 1st after `# `, 2nd after `- `
			result = line.match(/^(\s*[-+*]\s)?#+\s/);
			if (result !== null && result[0].length < ch) return bqEnd + result[0].length;
			result = line.match(/^#{1,6}\s/); // Headings (Adv.)
			if (result === null) result = line.match(/^\[\^.+?\]:\s*/); // Footnotes (Adv.)
		}
		if (result === null) result = line.match(/^\s*\d+[.)]\s(\[.\]\s)?/); // Ordered lists (+ optional task checkbox)
		if (result === null) result = line.match(/^\s*([-+*]\s(\[.\]\s)?)?/); // Indents, Unordered lists, Task lists

		if (result !== null && result[0].length < ch) return bqEnd + result[0].length;
		return 0;
	}


	private isTableLineSourceMode(line: string): boolean {
		if (!this.settings.tableAwareSourceModeEditing) return false;
		const trimmed = line.trimEnd();
		return trimmed.startsWith('|') && trimmed.endsWith('|');
	}

	// VimSupportHost's own exposed version of the isLivePreviewMode() +
	// isTableLineSourceMode() combo every Source-Mode-aware command in this
	// file already repeats inline — vim-support.ts has no direct access to
	// either private method, and tx/tX (tableExitDown/tableExitUp) are its
	// first callers that need this check.
	isSourceModeTableLine(editor: Editor, line: string): boolean {
		return !this.isLivePreviewMode(editor) && this.isTableLineSourceMode(line);
	}


	private isLineSkippableWidget(lineText: string): boolean {
		// Obsidian embed ![[...]] or Markdown image ![...](...) starting at column 0
		if (/^!(\[\[|\[)/.test(lineText)) return true;
		// Thematic break --- / *** / ___ (3+ identical chars, optional trailing spaces)
		return /^[-*_]{3,}\s*$/.test(lineText);
	}


	//===========================================================================
	// Select all
	//===========================================================================

	// Real Emacs's mark-whole-buffer (the "Select all" equivalent, C-x h)
	// doesn't deactivate an existing mark — it pushes a fresh one at the
	// buffer's own start and activates the region spanning the whole
	// buffer. Mirrored here: a genuine (non-no-op) Select all arms
	// markActive on the new selection it just created, the same way a
	// mouse drag or Shift+Arrow does, so the very next Ctrl-B/F/N/P/A/E
	// continues extending from this new region instead of just moving.
	private selectAll(editor: Editor) {
		const cursor   = editor.getCursor();
		const line     = editor.getLine(cursor.line);
		const inTable  = (editor.inTableCell)
		              || (!this.isLivePreviewMode(editor) && this.isTableLineSourceMode(line));

		if (inTable) {
			const start = getStartOfCellContent(line, cursor.ch);
			const end   = getEndOfCellContent(line, cursor.ch);
			if (start === end) return;
			editor.setSelection({ line: cursor.line, ch: start }, { line: cursor.line, ch: end });
			this.markActive = true;
			return;
		}

		editor.setSelection(
			{ line: 0, ch: 0 },
			{ line: editor.lastLine(), ch: editor.getLine(editor.lastLine()).length }
		);
		this.markActive = true;
	}


	//===========================================================================
	// Delete char (Ctrl-D)
	//===========================================================================

	private deleteChar(editor: Editor) {
		this.markActive = false;
		if (editor.inTableCell) {
			this.deleteCharInTableLP(editor);
			return;
		}

		const cursor = editor.getCursor();
		const lineText = editor.getLine(cursor.line);
		const inSourceTable = !this.isLivePreviewMode(editor) && this.isTableLineSourceMode(lineText);
		if (inSourceTable) {
			this.deleteCharInTableSource(editor);
			return;
		}

		const cm = editor.cm;
		if (cm) deleteCharForward(cm);
	}


	private deleteCharInTableLP(editor: Editor) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) {
			// Fallback: no-op if inner view is unavailable (cursor not in LP table cell).
			return;
		}

		// Inner view path: use sub-line boundaries directly.
		const head    = inner.state.selection.main.head;
		const subLine = inner.state.doc.lineAt(head);
		const isLastSubLine = subLine.number === inner.state.doc.lines;

		if (isLastSubLine) {
			const endOfSubLine = subLine.from + subLine.text.trimEnd().length;
			if (head >= endOfSubLine) return;  // cell boundary: no-op
		} else if (head >= subLine.to) {
			// At \n boundary: delete the \n to join sub-lines.
			inner.dispatch({ changes: { from: subLine.to, to: subLine.to + 1, insert: '' }, selection: { anchor: subLine.to }, userEvent: 'delete' });
			return;
		}

		const cm = editor.cm;
		if (cm) deleteCharForward(cm);
	}


	private deleteCharInTableSource(editor: Editor) {
		const cursor = editor.getCursor();
		const lineText = editor.getLine(cursor.line);
		const bounds = getCellBounds(lineText, cursor.ch);

		if (!bounds) {
			const cm = editor.cm;
			if (cm) deleteCharForward(cm);
			return;
		}

		// At or past trailing whitespace before closing pipe: no-op (cell boundary)
		const cellEnd = bounds.open + 1 + lineText.slice(bounds.open + 1, bounds.close).trimEnd().length;
		if (cursor.ch >= cellEnd) return;

		// Within cell: delete one character forward (no HTML-tag awareness in Source Mode)
		const cm = editor.cm;
		if (cm) deleteCharForward(cm);
	}


	//===========================================================================
	// Transpose chars
	//===========================================================================

	// Pure (no dispatch) per-range resolution shared by the plain-text
	// (outer) and Live Preview table-cell (inner) cases — both are a real,
	// complete CM6 EditorView of their own, so the line-boundary math is
	// identical either way (a <br>-separated in-cell line is represented as
	// a real CM6 line inside the inner view, so crossing into it is no
	// different from crossing a real line boundary in plain text).
	//
	// At a line's own end, swaps that line's own last two grapheme clusters
	// (never crossing into the next line) — a deliberate override of CM6's
	// own stock transposeChars, which instead swaps with the next line's
	// own first character there; this plugin matches real Emacs's own
	// end-of-line special case instead. Everywhere else (mid-line, or at a
	// non-first line's own start, which swaps with the previous line's own
	// line-break character) mirrors CM6's own stock transposeChars formula
	// exactly (see @codemirror/commands' own source for the original) —
	// cluster boundaries via findClusterBreak, the same primitive CM6 uses
	// internally, so this stays surrogate-pair/grapheme safe without any
	// custom Unicode logic of its own.
	private resolveTransposeCharsRangeInView(view: EditorView, pos: number):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; insert: string; resultPos: number } {
		const line = view.state.doc.lineAt(pos);
		if (pos === line.to) {
			const text = line.text;
			const localMid = findClusterBreak(text, text.length, false);
			const localFrom = findClusterBreak(text, localMid, false);
			if (localFrom === localMid) return { kind: 'noop' }; // fewer than two clusters
			const insert = text.slice(localMid) + text.slice(localFrom, localMid);
			return { kind: 'found', from: line.from + localFrom, to: line.to, insert, resultPos: line.to };
		}
		if (pos === 0) return { kind: 'noop' }; // absolute document/cell start, nothing before
		const from = pos === line.from ? pos - 1 : findClusterBreak(line.text, pos - line.from, false) + line.from;
		const to = findClusterBreak(line.text, pos - line.from, true) + line.from;
		const insert = view.state.sliceDoc(pos, to) + view.state.sliceDoc(from, pos);
		return { kind: 'found', from, to, insert, resultPos: to };
	}

	// Pure (no dispatch) per-range resolution for a Source Mode table row.
	// Only the true cell boundary (`|`) is a hard stop; a `<br>` (in-cell
	// line) boundary is crossable backward, swapped as one atomic
	// 4-character unit (never partially) with the following grapheme
	// cluster — e.g. "A<br>B<br>C" with the cursor at the start of "B"
	// becomes "AB<br><br>C". At the in-cell line's own end, swaps its own
	// last two clusters (same rationale as resolveTransposeCharsRangeInView's
	// own identical case) rather than crossing a following `<br>` forward.
	private resolveTransposeCharsRangeSourceMode(editor: Editor, pos: { line: number; ch: number }, lineText: string, info: InCellLineInfo):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; insert: string; resultPos: number } {
		if (info.isEmpty) return { kind: 'noop' }; // matches the plain-text empty-line case

		const lineStart = editor.posToOffset({ line: pos.line, ch: 0 });

		if (pos.ch <= info.startOfInCellLine) {
			// 'single'/'first': nothing precedes this in-cell line but the
			// cell's own opening `|` — a genuine hard wall, matching Kill
			// word's/multi-cell selection's established cell-scoping rule.
			if (info.lineType === 'single' || info.lineType === 'first') return { kind: 'noop' };

			// 'middle'/'last': a <br> tag immediately precedes this in-cell
			// line. Swap the whole 4-character tag with the following
			// grapheme cluster.
			const brStart = info.startOfInCellLine - 4; // '<br>' (any case) is always exactly 4 chars
			const brTag = lineText.slice(brStart, info.startOfInCellLine);
			const after = lineText.slice(info.startOfInCellLine);
			const clusterEnd = findClusterBreak(after, 0);
			const firstCluster = after.slice(0, clusterEnd);
			return {
				kind: 'found',
				from: lineStart + brStart,
				to: lineStart + info.startOfInCellLine + clusterEnd,
				insert: firstCluster + brTag,
				resultPos: lineStart + brStart + firstCluster.length + brTag.length,
			};
		}

		if (pos.ch >= info.endOfInCellLine) {
			const text = lineText.slice(info.startOfInCellLine, info.endOfInCellLine);
			const localMid = findClusterBreak(text, text.length, false);
			const localFrom = findClusterBreak(text, localMid, false);
			if (localFrom === localMid) return { kind: 'noop' }; // fewer than two clusters
			const insert = text.slice(localMid) + text.slice(localFrom, localMid);
			return {
				kind: 'found',
				from: lineStart + info.startOfInCellLine + localFrom,
				to: lineStart + info.endOfInCellLine,
				insert,
				resultPos: lineStart + info.endOfInCellLine,
			};
		}

		// Mid-line: same CM6-stock-mirroring math as
		// resolveTransposeCharsRangeInView's own identical case, scoped to
		// [startOfInCellLine, endOfInCellLine) instead of the whole raw line.
		const chFrom = findClusterBreak(lineText, pos.ch, false);
		const chTo = findClusterBreak(lineText, pos.ch, true);
		const insert = lineText.slice(pos.ch, chTo) + lineText.slice(chFrom, pos.ch);
		return { kind: 'found', from: lineStart + chFrom, to: lineStart + chTo, insert, resultPos: lineStart + chTo };
	}

	// Pure (no dispatch) per-range mode resolution for transposeCharsOuter's
	// own multi-range loop below: a Source Mode table row gets its own
	// <br>-aware handling, decided independently per range — same pattern as
	// resolveKillLineRangeOuter.
	private resolveTransposeCharsRangeOuter(editor: Editor, pos: { line: number; ch: number }):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; insert: string; resultPos: number } {
		const lineText = editor.getLine(pos.line);
		const inSourceTable = !this.isLivePreviewMode(editor) && this.isTableLineSourceMode(lineText);
		if (inSourceTable) {
			const info = getInCellLineInfo(lineText, pos.ch);
			if (info) return this.resolveTransposeCharsRangeSourceMode(editor, pos, lineText, info);
		}
		return this.resolveTransposeCharsRangeInView(editor.cm, editor.posToOffset(pos));
	}

	// Table-aware, multi-cursor-safe: each range resolves independently
	// (plain text, or a Source Mode table row) and all changes/selections
	// are dispatched together in one transaction.
	private transposeChars(editor: Editor) {
		this.markActive = false;
		if (editor.inTableCell) {
			this.transposeCharsInTableLP(editor);
			return;
		}
		this.transposeCharsOuter(editor);
	}

	private transposeCharsOuter(editor: Editor) {
		const cm = editor.cm;
		const sel = cm.state.selection;
		const main = sel.main;
		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: ({ kind: 'cursor'; pos: number })[] = [];
		let newMainIndex = -1;

		sel.ranges.forEach(range => {
			const isMain = range === main;
			const result = this.resolveTransposeCharsRangeOuter(editor, editor.offsetToPos(range.head));
			if (result.kind === 'noop') {
				if (isMain) newMainIndex = entries.length;
				entries.push({ kind: 'cursor', pos: range.head });
				return;
			}
			changes.push({ from: result.from, to: result.to, insert: result.insert });
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: result.resultPos });
		});
		if (changes.length === 0) return;

		const selection = EditorSelection.create(this.mapSelectionAfterChanges(cm, changes, entries), newMainIndex);
		cm.dispatch({ changes, selection, userEvent: 'move.character' });
	}

	// Multi-cursor-safe, operating on the cell's own inner view coordinates
	// directly — same shape as transposeCharsOuter above.
	private transposeCharsInTableLP(editor: Editor) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return;

		const sel = inner.state.selection;
		const main = sel.main;
		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: ({ kind: 'cursor'; pos: number })[] = [];
		let newMainIndex = -1;

		sel.ranges.forEach(range => {
			const isMain = range === main;
			const result = this.resolveTransposeCharsRangeInView(inner, range.head);
			if (result.kind === 'noop') {
				if (isMain) newMainIndex = entries.length;
				entries.push({ kind: 'cursor', pos: range.head });
				return;
			}
			changes.push({ from: result.from, to: result.to, insert: result.insert });
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: result.resultPos });
		});
		if (changes.length === 0) return;

		const selection = EditorSelection.create(this.mapSelectionAfterChanges(inner, changes, entries), newMainIndex);
		inner.dispatch({ changes, selection, userEvent: 'move.character' });
	}


	//===========================================================================
	// Kill line (Ctrl-K)
	//===========================================================================

	// The selection-vs-table-row choice is made per range (resolveKillLineRangeOuter
	// below), not once for the whole command based on primary alone — same
	// philosophy as transformWordOrSelectionNonTable's own per-range mode
	// resolution. Only the LP-cell case is still gated at this top level,
	// since a focused cell is a structurally distinct inner EditorView,
	// not something any range can independently "be in."
	private killLine(editor: Editor) {
		// Unconditional, same simplification as Delete char/Transpose
		// chars/Kill word/Kill region/Copy region/Yank (c79622c and
		// fix/set-mark-clearing-gaps): real Emacs's kill-line deactivates
		// the mark like virtually every other editing command does by
		// default (transient-mark-mode's own deactivate-mark convention),
		// regardless of whether it operated on a selection — unlike Kill
		// region/Copy region/Yank, kill-line never even looks at the
		// selection's extent (it always kills from point to end of line),
		// so there's no "did this actually consume a selection" guard to
		// write here at all.
		this.markActive = false;
		if (editor.inTableCell) {
			this.killLineInTableLP(editor);
			return;
		}
		this.killLineOuter(editor);
	}


	// Pure (no dispatch) per-range resolution for killLineInTableLP's own
	// multi-range loop below — mirrors the single-cursor logic exactly:
	// kill to end of the current sub-line, or (already there) join with
	// the next sub-line via Smart join; a no-op only at the cell's own
	// last sub-line's own end.
	private resolveKillLineRangeInCell(inner: EditorView, head: number):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; killText: string } {
		const subLine       = inner.state.doc.lineAt(head);
		const isLastSubLine = subLine.number === inner.state.doc.lines;
		const endOfSubLine  = isLastSubLine
			? subLine.from + subLine.text.trimEnd().length
			: subLine.to;

		if (head < endOfSubLine) {
			return { kind: 'found', from: head, to: endOfSubLine, killText: inner.state.doc.sliceString(head, endOfSubLine) };
		}

		if (!isLastSubLine) {
			// Scoped to just the immediately-next sub-line's own content (not
			// sliced to the document end) — getBeginningOfLinePosition's regexes
			// can match across a \n (it's in \s), so an unscoped slice let a
			// blank next sub-line's own separator get treated as skippable
			// leading whitespace, consuming an extra sub-line per kill whenever
			// the sub-line after the one being joined was itself blank.
			const nextSubLine = inner.state.doc.lineAt(subLine.to + 1);
			const afterNl = inner.state.doc.sliceString(subLine.to + 1, nextSubLine.to);
			// Matches killLineNonTable's own "current line must be non-empty"
			// guard — Smart join shouldn't trim the next sub-line's leading
			// Markdown when killing from a genuinely blank in-cell line.
			const trimLen = (this.settings.smartJoin && subLine.text.length > 0)
				? this.getBeginningOfLinePosition(afterNl, afterNl.length || 1)
				: 0;
			// The trimmed leading Markdown (trimLen chars) is deleted from the
			// cell right alongside the newline below — it must go into the
			// kill cache too, or Yank can never restore it.
			return { kind: 'found', from: subLine.to, to: subLine.to + 1 + trimLen, killText: '\n' + afterNl.slice(0, trimLen) };
		}

		return { kind: 'noop' };
	}

	// Multi-cursor-safe — same shape as killLineNonTable above, operating
	// on the cell's own inner view coordinates directly.
	private killLineInTableLP(editor: Editor) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return;

		const sel = inner.state.selection;
		const main = sel.main;
		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: ({ kind: 'cursor'; pos: number })[] = [];
		let newMainIndex = -1;
		const killedTexts: string[] = [];

		sel.ranges.forEach(range => {
			const isMain = range === main;
			const result = this.resolveKillLineRangeInCell(inner, range.head);
			if (result.kind === 'noop') {
				if (isMain) newMainIndex = entries.length;
				entries.push({ kind: 'cursor', pos: range.head });
				return;
			}
			changes.push({ from: result.from, to: result.to, insert: '' });
			killedTexts.push(result.killText);
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: result.from });
		});
		if (killedTexts.length === 0) return;

		this.updateKillCache(killedTexts.join('\n'));
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		const selection = EditorSelection.create(this.mapSelectionAfterChanges(inner, changes, entries), newMainIndex);
		this.isDispatchingKill = true;
		inner.dispatch({ changes, selection, userEvent: 'delete' });
		this.isDispatchingKill = false;
		this.isKillChaining = true;
	}


	// Pure (no dispatch) per-range resolution for a Source Mode table row —
	// mirrors the single-cursor logic exactly: kill to the end of the
	// current in-cell line; or (already there) kill a following <br>
	// forward (only possible when lineType is 'first'/'middle'), honoring
	// Smart join the same way killLineNonTable's own "current line must be
	// non-empty" guard does; or (cursor snapped to a <br>'s own end) kill
	// that <br> backward. A no-op (not every one of these three forms
	// applies at every position) falls through to resolveKillLineRangeOuter's
	// own plain-text fallback — matches isValidRegionRangeOuter's own "not
	// actually in a table row" fallback philosophy.
	private resolveKillLineRangeSourceMode(editor: Editor, pos: { line: number; ch: number }, lineText: string, info: InCellLineInfo):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; killText: string } {
		if (pos.ch < info.endOfInCellLine) {
			const text = lineText.slice(pos.ch, info.endOfInCellLine);
			return {
				kind: 'found',
				from: editor.posToOffset(pos),
				to: editor.posToOffset({ line: pos.line, ch: info.endOfInCellLine }),
				killText: this.normalizeKillText(text),
			};
		}

		// kill <br> forward from endOfInCellLine (only possible when lineType is 'first'/'middle')
		const brMatch = lineText.slice(info.endOfInCellLine).match(/^<[bB][rR]>([ \t]*)/);
		if (brMatch) {
			const brLen   = '<br>'.length;
			const afterBr = lineText.slice(info.endOfInCellLine + brLen);
			const trimLen = (this.settings.smartJoin && !info.isEmpty)
				? this.getBeginningOfLinePosition(afterBr, afterBr.length || 1)
				: 0;
			const toCh     = info.endOfInCellLine + brLen + trimLen;
			const targetCh = info.endOfInCellLine;
			// The trimmed leading Markdown (trimLen chars) is deleted from the
			// cell right alongside the <br> below — it must go into the kill
			// cache too, or Yank can never restore it.
			return {
				kind: 'found',
				from: editor.posToOffset({ line: pos.line, ch: targetCh }),
				to: editor.posToOffset({ line: pos.line, ch: toCh }),
				killText: '\n' + afterBr.slice(0, trimLen),
			};
		}

		// cursor snap: cursor may land at br.end (= startOfInCellLine of 'middle'/'last')
		// rather than br.start. Kill the <br> that ends at cursor.ch.
		const brSnapMatch = lineText.slice(0, pos.ch).match(/<[bB][rR]>([ \t]*)$/);
		if (brSnapMatch && pos.ch === info.startOfInCellLine) {
			const brStart = pos.ch - brSnapMatch[0].length;
			return {
				kind: 'found',
				from: editor.posToOffset({ line: pos.line, ch: brStart }),
				to: editor.posToOffset(pos),
				killText: '\n',
			};
		}

		return { kind: 'noop' };
	}


	// Pure (no dispatch) per-range mode resolution for killLineOuter's own
	// multi-range loop below: a Source Mode table row gets its own
	// <br>-aware handling (resolveKillLineRangeSourceMode); everything else
	// falls back to plain-text line/Smart-join handling
	// (resolveKillLineRangeNonTable) — decided independently per range,
	// not once for the whole command based on primary alone.
	private resolveKillLineRangeOuter(editor: Editor, pos: { line: number; ch: number }):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; killText: string } {
		const lineText = editor.getLine(pos.line);
		const inSourceTable = !this.isLivePreviewMode(editor) && this.isTableLineSourceMode(lineText);
		if (inSourceTable) {
			const info = getInCellLineInfo(lineText, pos.ch);
			if (info) return this.resolveKillLineRangeSourceMode(editor, pos, lineText, info);
		}
		return this.resolveKillLineRangeNonTable(editor, pos);
	}

	// Pure (no dispatch) per-range resolution for the plain-text case —
	// operates from `pos` (a given range's own head, ignoring any
	// selection that range might have, same as the single-cursor version's
	// own `editor.getCursor()` convention), mirrors the single-cursor
	// logic exactly: kill to end of line, or (at the line's own end
	// already) join with the next line via Smart join.
	private resolveKillLineRangeNonTable(editor: Editor, pos: { line: number; ch: number }):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; killText: string } {
		const lineText = editor.getLine(pos.line);
		if (pos.ch < lineText.length) {
			return {
				kind: 'found',
				from: editor.posToOffset(pos),
				to: editor.posToOffset({ line: pos.line, ch: lineText.length }),
				killText: lineText.slice(pos.ch),
			};
		}
		if (pos.line >= editor.lineCount() - 1) return { kind: 'noop' };

		const nextLineText = editor.getLine(pos.line + 1);
		const joinTrimLen = (this.settings.smartJoin && lineText.length > 0)
			? this.getBeginningOfLinePosition(nextLineText, nextLineText.length || 1)
			: 0;
		// Smart join's own trimmed leading Markdown (joinTrimLen chars) is
		// deleted from the document right alongside the newline below — it
		// must go into the kill cache too, or Yank can never restore it.
		return {
			kind: 'found',
			from: editor.posToOffset({ line: pos.line, ch: lineText.length }),
			to: editor.posToOffset({ line: pos.line + 1, ch: joinTrimLen }),
			killText: '\n' + nextLineText.slice(0, joinTrimLen),
		};
	}

	// Multi-cursor-safe: each range kills from its own head independently
	// (ignoring any selection that range might have — Kill Line has no
	// selection-DWIM, matching the single-cursor version), joined with
	// '\n' into one kill-cache entry (same convention as Kill Region).
	// isKillChaining is deliberately never reset to false here — chaining
	// across consecutive Kill Line presses is this command's whole point,
	// controlled externally (any other selection-consuming command resets
	// it elsewhere), so a 'noop' range is simply left in place.
	private killLineOuter(editor: Editor) {
		const cm = editor.cm;
		const sel = cm.state.selection;
		const main = sel.main;
		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: ({ kind: 'cursor'; pos: number })[] = [];
		let newMainIndex = -1;
		const killedTexts: string[] = [];

		sel.ranges.forEach(range => {
			const isMain = range === main;
			const result = this.resolveKillLineRangeOuter(editor, editor.offsetToPos(range.head));
			if (result.kind === 'noop') {
				if (isMain) newMainIndex = entries.length;
				entries.push({ kind: 'cursor', pos: range.head });
				return;
			}
			changes.push({ from: result.from, to: result.to, insert: '' });
			killedTexts.push(result.killText);
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: result.from });
		});
		if (killedTexts.length === 0) return;

		this.updateKillCache(killedTexts.join('\n'));
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		const selection = EditorSelection.create(this.mapSelectionAfterChanges(cm, changes, entries), newMainIndex);
		this.isDispatchingKill = true;
		cm.dispatch({ changes, selection, userEvent: 'delete' });
		this.isDispatchingKill = false;
		this.isKillChaining = true;
	}


	//===========================================================================
	// Kill word left / right (Emacs Alt-Backspace / Alt-D)
	//===========================================================================

	// The boundary that matters is the CELL (a different cell/row is a
	// different document), not the <br>-segment (that's just how one cell's
	// own single continuous piece of text represents a line break — the
	// in-cell equivalent of a plain-text newline). So killWordInTableLP/
	// SourceMode below cross <br>-segments freely within the same cell
	// (mirroring killWordNonTable's own free line-crossing, and mirroring
	// moveCursorWordInTable's own walkSegments-based in-cell walk), and only
	// no-op once genuinely at the cell's own first/last segment edge. Word-
	// boundary lookup reuses the same findWordSpanOnLine primitive Word
	// right/left (moveCursorWord) already use.
	// The selection-vs-table-row choice is made per range (resolveKillWordRangeOuter
	// below), not once for the whole command based on primary alone — same
	// philosophy as Kill Line's own killLineOuter. Only the LP-cell case is
	// still gated here, since a focused cell is a structurally distinct
	// inner EditorView, not something any range can independently "be in."
	private killWord(editor: Editor, forward: boolean) {
		this.markActive = false;
		if (editor.inTableCell) {
			this.killWordInTableLP(editor, forward);
			return;
		}
		this.killWordOuter(editor, forward);
	}

	// Pure (no dispatch) per-range mode resolution for killWordOuter's own
	// multi-range loop below: a Source Mode table row gets its own
	// walkSegments-based handling (resolveKillWordRangeSourceMode);
	// everything else falls back to plain-text line-crossing word search
	// (resolveKillWordRangeNonTable) — decided independently per range.
	private resolveKillWordRangeOuter(editor: Editor, pos: { line: number; ch: number }, forward: boolean):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; killText: string } {
		const lineText = editor.getLine(pos.line);
		const inSourceTable = !this.isLivePreviewMode(editor) && this.isTableLineSourceMode(lineText);
		if (inSourceTable) {
			const info = getInCellLineInfo(lineText, pos.ch);
			if (info) return this.resolveKillWordRangeSourceMode(editor, pos, lineText, info, forward);
		}
		return this.resolveKillWordRangeNonTable(editor, pos, forward);
	}

	// Pure (no dispatch) per-range resolution for the plain-text case —
	// free to cross line boundaries (mirroring moveCursorWordPlainText's
	// own plain-text search), since a plain-text document has no
	// structural segment boundary to respect, and real Emacs's own
	// kill-word/backward-kill-word don't stop at line breaks either.
	// Stops at a table boundary instead of searching into it (same
	// "isPositionInTable(..., 1)" check moveCursorRight/Left already use
	// for the identical plain-text-to-table edge) — the search itself
	// doesn't know what a table is, so without this guard it would happily
	// treat an adjacent table row's raw Markdown (e.g. a leading `|`) as
	// ordinary word/punctuation text, corrupting the table by killing into it.
	private resolveKillWordRangeNonTable(editor: Editor, pos: { line: number; ch: number }, forward: boolean):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; killText: string } {
		let lineNum = pos.line;
		let ch = pos.ch;
		let target: { line: number; ch: number } | null = null;
		for (;;) {
			const lt = editor.getLine(lineNum);
			const span = findWordSpanOnLine(lt, ch, forward);
			if (span) {
				target = { line: lineNum, ch: forward ? span.to : span.from };
				break;
			}
			const nextLine = forward ? lineNum + 1 : lineNum - 1;
			if (nextLine < 0 || nextLine >= editor.lineCount()) break;
			if (this.isPositionInTable(editor, nextLine, 1)) break;
			lineNum = nextLine;
			ch = forward ? 0 : editor.getLine(lineNum).length;
		}
		if (!target) return { kind: 'noop' };

		const from = forward ? pos : target;
		const to   = forward ? target : pos;
		return {
			kind: 'found',
			from: editor.posToOffset(from),
			to: editor.posToOffset(to),
			killText: editor.getRange(from, to),
		};
	}

	// Multi-cursor-safe: each range kills its own word independently
	// (forward or backward from its own head), joined with '\n' into one
	// kill-cache entry (same convention as Kill Region/Kill Line). The
	// resulting cursor always lands at each range's own `from` (the word's
	// own start either way — forward kill's `from` is the original head
	// unmoved; backward kill's `from` is the found target, behind the
	// original head). `prepend` (backward kill builds the cache in buffer
	// order across consecutive kills) applies to the whole joined text,
	// same as the single-cursor version's own updateKillCache(text, !forward)
	// — range order within one press is always document order regardless.
	private killWordOuter(editor: Editor, forward: boolean) {
		const cm = editor.cm;
		const sel = cm.state.selection;
		const main = sel.main;
		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: ({ kind: 'cursor'; pos: number })[] = [];
		let newMainIndex = -1;
		const killedTexts: string[] = [];

		sel.ranges.forEach(range => {
			const isMain = range === main;
			const result = this.resolveKillWordRangeOuter(editor, editor.offsetToPos(range.head), forward);
			if (result.kind === 'noop') {
				if (isMain) newMainIndex = entries.length;
				entries.push({ kind: 'cursor', pos: range.head });
				return;
			}
			changes.push({ from: result.from, to: result.to, insert: '' });
			killedTexts.push(result.killText);
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: result.from });
		});
		if (killedTexts.length === 0) return;

		this.updateKillCache(killedTexts.join('\n'), !forward);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		const selection = EditorSelection.create(this.mapSelectionAfterChanges(cm, changes, entries), newMainIndex);
		this.isDispatchingKill = true;
		cm.dispatch({ changes, selection, userEvent: 'delete' });
		this.isDispatchingKill = false;
		this.isKillChaining = true;
	}

	// LP table cell: mirrors killLineInTableLP's own inner-view-coordinate
	// approach (each <br>-segment is its own doc line there). Unlike the old
	// version of this method, walks forward/backward across further
	// in-cell doc lines (via inner.state.doc.line — the inner-view
	// equivalent of killWordNonTable's own editor.getLine walk) whenever the
	// current segment has no word left, only stopping once nextLineNum falls
	// outside [1, inner.state.doc.lines] — i.e. genuinely at the cell's own
	// first/last segment, not just any segment edge. The final deletion
	// range can span the \n between segments (the inner view's own <br>
	// representation — see moveByWords' identical comment elsewhere in this
	// codebase), so no separate <br>-stripping step is needed here the way
	// Kill Line's own <br>-removal branch requires.
	// Pure (no dispatch) per-range resolution for killWordInTableLP's own
	// multi-range loop below — mirrors the single-cursor logic exactly:
	// walks further in-cell doc lines (the inner-view equivalent of
	// resolveKillWordRangeNonTable's own editor.getLine walk) whenever the
	// current segment has no word left, only stopping once nextLineNum
	// falls outside [1, inner.state.doc.lines] — i.e. genuinely at the
	// cell's own first/last segment, not just any segment edge. The final
	// deletion range can span the \n between segments (the inner view's
	// own <br> representation), so no separate <br>-stripping step is
	// needed here the way Kill Line's own <br>-removal branch requires.
	private resolveKillWordRangeInCell(inner: EditorView, head: number, forward: boolean):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; killText: string } {
		let subLine = inner.state.doc.lineAt(head);
		let localHead = head - subLine.from;
		let target: number | null = null;

		for (;;) {
			const span = findWordSpanOnLine(subLine.text, localHead, forward);
			if (span) {
				target = subLine.from + (forward ? span.to : span.from);
				break;
			}
			const nextLineNum = forward ? subLine.number + 1 : subLine.number - 1;
			if (nextLineNum < 1 || nextLineNum > inner.state.doc.lines) break;
			subLine = inner.state.doc.line(nextLineNum);
			localHead = forward ? 0 : subLine.text.length;
		}
		if (target === null) return { kind: 'noop' };

		const from = forward ? head : target;
		const to   = forward ? target : head;
		return { kind: 'found', from, to, killText: inner.state.doc.sliceString(from, to) };
	}

	// Multi-cursor-safe — same shape as killWordOuter above, operating on
	// the cell's own inner view coordinates directly.
	private killWordInTableLP(editor: Editor, forward: boolean) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return;

		const sel = inner.state.selection;
		const main = sel.main;
		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: ({ kind: 'cursor'; pos: number })[] = [];
		let newMainIndex = -1;
		const killedTexts: string[] = [];

		sel.ranges.forEach(range => {
			const isMain = range === main;
			const result = this.resolveKillWordRangeInCell(inner, range.head, forward);
			if (result.kind === 'noop') {
				if (isMain) newMainIndex = entries.length;
				entries.push({ kind: 'cursor', pos: range.head });
				return;
			}
			changes.push({ from: result.from, to: result.to, insert: '' });
			killedTexts.push(result.killText);
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: result.from });
		});
		if (killedTexts.length === 0) return;

		this.updateKillCache(killedTexts.join('\n'), !forward);
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		const selection = EditorSelection.create(this.mapSelectionAfterChanges(inner, changes, entries), newMainIndex);
		this.isDispatchingKill = true;
		inner.dispatch({ changes, selection, userEvent: 'delete' });
		this.isDispatchingKill = false;
		this.isKillChaining = true;
	}

	// Pure (no dispatch) per-range resolution for a Source Mode table row —
	// mirrors the single-cursor logic exactly: walks further in-cell lines
	// via walkSegments (the same primitive moveCursorWordInTable already
	// uses for its own in-cell walk) whenever the current segment has no
	// word left, stopping only once walkSegments reports steps===0
	// (genuinely the cell's own first/last segment). Reads/writes outer
	// (raw markdown) coordinates, so — unlike the LP branch above —
	// normalizeKillText is needed (escaped \| in the raw source); a
	// crossed <br> tag is included in the raw slice and normalized to \n
	// the same way a crossed-segment kill already handles it elsewhere in
	// this file.
	private resolveKillWordRangeSourceMode(editor: Editor, pos: { line: number; ch: number }, lineText: string, info: InCellLineInfo, forward: boolean):
			{ kind: 'noop' } | { kind: 'found'; from: number; to: number; killText: string } {
		let segInfo = info;
		let localCh = pos.ch - segInfo.startOfInCellLine;
		let target: number | null = null;

		for (;;) {
			const scopedText = lineText.slice(segInfo.startOfInCellLine, segInfo.endOfInCellLine);
			const span = findWordSpanOnLine(scopedText, localCh, forward);
			if (span) {
				target = segInfo.startOfInCellLine + (forward ? span.to : span.from);
				break;
			}
			const { segInfo: nextSeg, steps } = this.walkSegments(lineText, segInfo, forward, 1);
			if (steps === 0) break;
			segInfo = nextSeg;
			localCh = forward ? 0 : segInfo.endOfInCellLine - segInfo.startOfInCellLine;
		}
		if (target === null) return { kind: 'noop' };

		const from = forward ? pos.ch : target;
		const to   = forward ? target : pos.ch;
		return {
			kind: 'found',
			from: editor.posToOffset({ line: pos.line, ch: from }),
			to: editor.posToOffset({ line: pos.line, ch: to }),
			killText: this.normalizeKillText(lineText.slice(from, to)),
		};
	}


	//===========================================================================
	// Uppercase word / Lowercase word / Capitalize word (Emacs Alt-U/L/C)
	//===========================================================================

	// DWIM (do-what-i-mean): a non-empty selection transforms the whole
	// selection (same table-awareness as Copy/Kill Region — Source Mode
	// table rows stay single-cell only, see isValidRegionRangeOuter);
	// otherwise transforms the WHOLE word at the cursor. Deliberately
	// diverges from real Emacs's own upcase-word/downcase-word/
	// capitalize-word, which only transform from point to the word's own end
	// (e.g. "he|llo" -> "heLLO", leaving "he" untouched) — mid-word partial
	// transforms are unintuitive, and the divergence matters most visibly
	// for capitalize-word, where a partially-capitalized word looks broken.
	// Table-aware: unlike Kill word, crosses into an adjacent cell/row when
	// the current one has no further word (matching Word right/left) rather
	// than stopping — case transformation never touches non-letter
	// characters, so there's no `|`/`<br>` corruption risk the way a kill
	// has, and the design principle established for Kill word ("cell is a
	// document boundary") only exists to guard against that risk.
	//
	// The selection-vs-word choice is made per RANGE, not once for the
	// whole command based on primary alone — see
	// transformWordOrSelectionNonTable/InTableLP below, which each decide
	// independently per range. Only two things are still structurally
	// primary-only, both because they collapse the whole selection by
	// their very nature: entering a table row (reaching a hand-off to
	// Word right/left's own crossing logic), and Source Mode table-row
	// word search (transformWordInTableSourceMode, unchanged, out of
	// scope — Source Mode has no inner view to loop ranges over the way
	// Live Preview cells do).
	private transformWord(editor: Editor, transform: (s: string) => string) {
		if (editor.inTableCell) {
			if (this.transformMulticellSelection(editor, transform)) return;
			this.transformWordOrSelectionInTableLP(editor, transform);
			return;
		}

		const from = editor.getCursor('from');
		const to = editor.getCursor('to');
		if (from.line === to.line && from.ch === to.ch) {
			const lineText = editor.getLine(from.line);
			const inSourceTable = !this.isLivePreviewMode(editor) && this.isTableLineSourceMode(lineText);
			if (inSourceTable) {
				const info = getInCellLineInfo(lineText, from.ch);
				if (info) {
					this.transformWordInTableSourceMode(editor, transform, info);
					return;
				}
			}
		}

		this.transformWordOrSelectionNonTable(editor, transform);
	}

	// Splits on literal `<br>` tags (case-insensitive, same pattern as
	// getInCellLineInfo's own scan) and transforms only the text segments
	// between them, leaving the tags themselves untouched. Needed because
	// transformMulticellSelection edits raw outer-document text directly
	// (unlike transformWordOrSelectionInTableLP's single-cell path, which
	// edits the INNER CM6 view's own document — that document never
	// contains a literal "<br>" string at all, multi-line cell content is
	// real separate lines there) — toUpperCase() on a raw cell's own text
	// would otherwise mangle "<br>" into "<BR>".
	private static transformCellTextPreservingBr(text: string, transform: (s: string) => string): string {
		return text.split(/(<[bB][rR]>)/g)
			.map(part => /^<[bB][rR]>$/i.test(part) ? part : transform(part))
			.join('');
	}

	// Walks one raw table row (header or data) in the given direction from
	// fromLine, skipping the delimiter row automatically. Deliberately NOT
	// getNextRowLine/getPrevRowLine: those treat the header row as
	// "outside the table" on purpose, matching Ctrl-N/P's own row-
	// navigation convention (skip straight past it) — but a real mouse-
	// drag multi-cell selection's own rectangle can genuinely include the
	// header row, so this plain step must reach it too. Returns -1 at the
	// document's own edge (shouldn't happen in practice: the caller only
	// ever walks as far as the DOM's own already-rendered table rows, and
	// a rendered table row always has real document lines backing it).
	private stepTableRowLine(editor: Editor, fromLine: number, forward: boolean): number {
		const next = forward ? fromLine + 1 : fromLine - 1;
		if (next < 0 || next >= editor.lineCount()) return -1;
		if (this.TABLE_DELIMITER_REGEX.test(editor.getLine(next))) {
			const afterDelim = forward ? next + 1 : next - 1;
			if (afterDelim < 0 || afterDelim >= editor.lineCount()) return -1;
			return afterDelim;
		}
		return next;
	}

	// Real multi-cell mouse-drag selection support for Uppercase/Lowercase/
	// Capitalize word, confirmed live (not guessed) against Obsidian's own
	// Live Preview table: dragging across cells visually spans them with a
	// purple rectangle, but this is a DOM/CSS decoration only — Obsidian
	// marks every cell inside the rectangle with an `is-selected` class on
	// its `<td>`/`<th>` (confirmed still accurate as of this plugin's own
	// 1.15.1 Obsidian install; a dedicated E2E test locks this down going
	// forward), and only the single cell actually being edited gets a real
	// mounted CM6 inner view — editor.getSelection()/activeCM both report
	// nothing useful for any OTHER cell in the rectangle. A synthetic
	// MouseEvent/PointerEvent dispatchEvent sequence produces NO selection
	// at all when tested live — this is real browser cross-cell behavior,
	// only reproducible with genuine OS-level input, not something a
	// future regression test can simulate without WebDriver's own Actions
	// API.
	//
	// Returns true when it actually handled a genuine multi-cell selection
	// (caller must not fall through to the single-cell path then); false
	// for every other case (a plain click, or a selection confined to one
	// cell) — transformWord's own single-cell path already handles those
	// correctly and is left completely untouched.
	//
	// Unlike the single-cell path, this edits the OUTER document directly
	// (editor.cm, via plain getLine/table-cell-utils.ts helpers) for EVERY
	// selected cell, including the one with a live inner view — the outer
	// document already holds the complete raw text for every cell in a
	// Live Preview table (confirmed by every existing table-crossing
	// command in this file, which already reads/writes table rows this
	// way), so there's no need to special-case the anchor cell through its
	// own inner view at all. Safe only because Uppercase/Lowercase/
	// Capitalize never changes a span's own length (already an established
	// invariant elsewhere in this section) — every computed {from, to} stays
	// valid across the whole batched edit without needing to re-resolve
	// positions after each individual change.
	private transformMulticellSelection(editor: Editor, transform: (s: string) => string): boolean {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return false;
		const table = inner.dom.closest('table');
		if (!table) return false;
		const selectedCells = Array.from(table.querySelectorAll<HTMLElement>('td.is-selected, th.is-selected'));
		// A plain click (even one that lands inside a cell with no drag at
		// all) never gets is-selected on its own single cell — confirmed
		// live. Fewer than 2 selected cells means there's no real
		// rectangle to handle; let the existing single-cell path run.
		if (selectedCells.length < 2) return false;

		const allRows = Array.from(table.querySelectorAll('tr'));
		const anchorCell = inner.dom.closest('td,th');
		const anchorRow = anchorCell?.closest('tr');
		if (!anchorCell || !anchorRow) return false;
		// Unconditional once a genuine multi-cell selection is confirmed —
		// matching transformWordOrSelectionInTableLP's own unconditional
		// clear, rather than only clearing it when `changes` ends up
		// non-empty below (e.g. every selected cell happens to contain no
		// letters at all — still a real, handled invocation of this
		// command, same as the single-cell path's own policy).
		this.markActive = false;
		const anchorRowIndex = allRows.indexOf(anchorRow);
		const anchorColIndex = Array.from(anchorRow.children).indexOf(anchorCell);
		const anchorLine = editor.getCursor().line;

		// Cache each unique row-delta's resolved outer line once, instead
		// of re-walking stepTableRowLine for every cell in that row.
		const lineByRowDelta = new Map<number, number>();
		lineByRowDelta.set(0, anchorLine);

		const changes: { from: number; to: number; insert: string }[] = [];
		for (const td of selectedCells) {
			const tr = td.closest('tr');
			if (!tr) continue;
			const rowDelta = allRows.indexOf(tr) - anchorRowIndex;
			const colIndex = Array.from(tr.children).indexOf(td);
			// The anchor cell is handled separately, below, through its own
			// live inner view instead of a raw outer-text edit — confirmed
			// live that editing it here instead corrupts it: Obsidian's own
			// table-widget reconciliation, triggered by the outer document
			// changing underneath a cell whose inner view is still mounted,
			// appended two extra trailing `<br>` tags to THIS cell's own
			// content specifically (confirmed via a diagnostic dump of this
			// function's own computed `original`/`transformed` values —
			// already correct, with no extra `<br>` at all — so the
			// corruption happens strictly AFTER this function's own
			// dispatch, as an Obsidian-side side effect of the raw outer
			// edit landing on a still-live decorated cell, not a bug in the
			// transform itself). Reproduced specifically after a real
			// Shift+ArrowUp escape (not a plain click or a programmatic
			// selection set) put the inner view into this "doubly-escaped"
			// cross-row-selection state — a mouse-drag selection never
			// leaves the inner view in this state, which is presumably why
			// this plugin's own regression sweep for mouse-drag scenarios
			// never caught it.
			if (rowDelta === 0 && colIndex === anchorColIndex) continue;
			let targetLine = lineByRowDelta.get(rowDelta);
			if (targetLine === undefined) {
				targetLine = anchorLine;
				for (let i = 0; i < Math.abs(rowDelta) && targetLine !== -1; i++) {
					targetLine = this.stepTableRowLine(editor, targetLine, rowDelta > 0);
				}
				lineByRowDelta.set(rowDelta, targetLine);
			}
			if (targetLine === -1) continue; // defensive: shouldn't happen for an already-rendered row.

			const lineText = editor.getLine(targetLine);
			const cellStart = getChByCellIndex(lineText, colIndex);
			const cellEnd = getEndOfCellContentByCellIndex(lineText, colIndex);
			if (cellStart === -1 || cellEnd === -1 || cellEnd < cellStart) continue; // defensive: malformed/mismatched row.

			const original = lineText.slice(cellStart, cellEnd);
			const transformed = universalCursorHotkeysPlugin.transformCellTextPreservingBr(original, transform);
			if (transformed === original) continue; // e.g. a cell with no letters at all.
			changes.push({
				from: editor.posToOffset({ line: targetLine, ch: cellStart }),
				to: editor.posToOffset({ line: targetLine, ch: cellEnd }),
				insert: transformed,
			});
		}
		// Outer changes (every OTHER selected cell) dispatch first, using
		// offsets computed against the still-untouched document — order
		// relative to the inner dispatch below doesn't matter either way,
		// since they target disjoint lines, but doing this one first keeps
		// the anchor cell's own inner view as the very last thing touched.
		if (changes.length > 0) editor.cm.dispatch({ changes, userEvent: 'input' });

		// Anchor cell: edit through its own live inner view instead, same
		// mechanism transformWordOrSelectionInTableLP's single-cell path
		// already uses safely — that view's own document uses real `\n`
		// between sub-lines (confirmed live), not literal `<br>`, so no
		// transformCellTextPreservingBr call is needed here at all.
		const innerText = inner.state.doc.toString();
		const innerTransformed = transform(innerText);
		if (innerTransformed !== innerText) {
			inner.dispatch({ changes: { from: 0, to: inner.state.doc.length, insert: innerTransformed }, userEvent: 'input' });
		}
		return true;
	}

	// Pure (no dispatch) per-range validity check for a non-empty range:
	// inside a Source Mode table row, the range must stay on one line and
	// within a single cell's own bounds (same constraint
	// getValidatedRegionText used to enforce for Kill Region/Copy Region's
	// own primary-only selection, now shared by all three of those commands
	// plus Uppercase/Lowercase/Capitalize word's own selection-mode, each
	// looping this per range instead of checking primary alone).
	private isValidRegionRangeOuter(editor: Editor, from: { line: number; ch: number }, to: { line: number; ch: number }): boolean {
		const fromLine = editor.getLine(from.line);
		const toLine   = editor.getLine(to.line);
		const inSourceTable = !this.isLivePreviewMode(editor) && (
			this.isTableLineSourceMode(fromLine) ||
			this.isTableLineSourceMode(toLine)
		);
		if (!inSourceTable) return true;

		if (from.line !== to.line) return false;
		const fromBounds = getCellBounds(fromLine, from.ch);
		const toBounds   = getCellBounds(fromLine, to.ch);
		return !!fromBounds && !!toBounds && fromBounds.open === toBounds.open;
	}

	// Pure (no dispatch) per-range mode resolution for
	// transformWordOrSelectionNonTable's own loop: a non-empty range
	// transforms its own selection span (DWIM); an empty range falls back
	// to a forward word search from point, reusing the existing
	// findWordTargetPlainTextForTransform walk unchanged.
	private resolveWordOrSelectionRangeOuter(editor: Editor, range: SelectionRange):
			{ kind: 'selection'; from: number; to: number }
			| { kind: 'invalid' }
			| { kind: 'word-found'; from: number; to: number }
			| { kind: 'word-noMove' }
			| { kind: 'table'; tableLine: number } {
		if (range.from !== range.to) {
			const from = editor.offsetToPos(range.from);
			const to = editor.offsetToPos(range.to);
			if (!this.isValidRegionRangeOuter(editor, from, to)) return { kind: 'invalid' };
			return { kind: 'selection', from: range.from, to: range.to };
		}
		const wordResult = this.findWordTargetPlainTextForTransform(editor, editor.offsetToPos(range.head));
		if (wordResult.kind === 'table') return { kind: 'table', tableLine: wordResult.tableLine };
		if (wordResult.kind === 'noMove') return { kind: 'word-noMove' };
		return { kind: 'word-found', from: wordResult.from, to: wordResult.to };
	}

	// Multi-cursor-safe: each range independently either transforms its own
	// non-empty selection, or searches forward for a word from point —
	// see resolveWordOrSelectionRangeOuter above. Uppercase/Lowercase/
	// Capitalize never change a span's own length (only character case), so
	// each range's resulting cursor is simply its own unchanged `to` offset
	// — no position-remapping through the changeset is needed.
	private transformWordOrSelectionNonTable(editor: Editor, transform: (s: string) => string) {
		// Unconditional, same simplification as Delete char/Transpose
		// chars/Kill word (c79622c): a precise "did a selection actually
		// get consumed" guard would need to be per-range, and markActive
		// is a single global flag — clearing it here is harmless even when
		// every range turns out to be in word-search mode (no selection
		// existed to begin with, so the mark was never active).
		this.markActive = false;
		const cm = editor.cm;
		const sel = cm.state.selection;
		const main = sel.main;
		const mainIndex = sel.ranges.indexOf(main);
		const results = sel.ranges.map(range => this.resolveWordOrSelectionRangeOuter(editor, range));
		const mainResult = results[mainIndex];

		if (mainResult.kind === 'table') {
			// Primary's own search reaches a table row: hand off entirely to
			// the existing single-cursor entry+continuation path, which
			// already collapses the whole selection down to primary on its
			// own (setCursorViaCm inside landInRowEdgeCellForWord) — same as
			// moveCursorWordPlainText's own primary-crosses case. A real
			// selection on primary can never reach this branch (only an
			// empty range's own word search returns 'table').
			this.continueWordTransformAfterLanding(editor, this.landInRowEdgeCellForWord(editor, mainResult.tableLine, true, false, false), transform);
			return;
		}

		let changed = false;
		let newMainIndex = -1;
		const changes: { from: number; to: number; insert: string }[] = [];
		const kept: SelectionRange[] = [];
		sel.ranges.forEach((range, i) => {
			const result = results[i];
			const isMain = range === main;
			if (!isMain && result.kind === 'table') {
				// Would cross into a table the primary isn't — dropped entirely
				// (no sensible position to keep it at once collapsed).
				changed = true;
				return;
			}
			if (result.kind === 'table') return; // unreachable: mainResult.kind !== 'table' was already checked above.
			if (result.kind === 'invalid' || result.kind === 'word-noMove') {
				// Left untouched: an invalid selection (e.g. crosses a Source
				// Mode table-row boundary) or a word search that found nothing
				// further on this range's own line — primary's own
				// invalidity no longer blocks the whole command; other valid
				// ranges still proceed.
				if (isMain) newMainIndex = kept.length;
				kept.push(range);
				return;
			}
			changed = true;
			const original = editor.getRange(editor.offsetToPos(result.from), editor.offsetToPos(result.to));
			changes.push({ from: result.from, to: result.to, insert: transform(original) });
			if (isMain) newMainIndex = kept.length;
			kept.push(EditorSelection.cursor(result.to));
		});
		if (!changed) return;
		cm.dispatch({ changes, selection: EditorSelection.create(kept, newMainIndex), userEvent: 'input' });
	}

	// Pure (no dispatch) per-range word search for
	// transformWordOrSelectionNonTable's own loop above — same walk as
	// findWordTargetPlainText, but forward-only (Uppercase/Lowercase/
	// Capitalize always search forward from point, unlike Word left/right)
	// and returns the found word's own {from, to} span rather than just a
	// landing ch, since the caller needs to read and replace that span's
	// text.
	private findWordTargetPlainTextForTransform(editor: Editor, from: { line: number; ch: number }):
			{ kind: 'noMove' }
			| { kind: 'found'; from: number; to: number }
			| { kind: 'table'; tableLine: number } {
		let lineNum = from.line;
		let ch = from.ch;
		for (;;) {
			const lineText = editor.getLine(lineNum);
			const span = findWordSpanOnLine(lineText, ch, true);
			if (span) {
				return {
					kind: 'found',
					from: editor.posToOffset({ line: lineNum, ch: span.from }),
					to: editor.posToOffset({ line: lineNum, ch: span.to }),
				};
			}
			const nextLine = lineNum + 1;
			if (nextLine >= editor.lineCount()) return { kind: 'noMove' };
			if (this.isPositionInTable(editor, nextLine, 1)) {
				return { kind: 'table', tableLine: nextLine };
			}
			lineNum = nextLine;
			ch = 0;
		}
	}

	// Pure (no dispatch) per-range mode resolution for
	// transformWordOrSelectionInTableLP's own loop: a non-empty range
	// transforms its own selection span (DWIM) — always valid here, since
	// a single cell's own inner view can't span multiple cells/rows to
	// begin with, unlike the outer case above. An empty range falls back
	// to a forward word search within the cell, reusing the existing
	// findWordTargetInCellForTransform walk unchanged.
	private resolveWordOrSelectionRangeInCell(inner: EditorView, range: SelectionRange):
			{ kind: 'selection'; from: number; to: number }
			| { kind: 'word-found'; from: number; to: number }
			| { kind: 'exit' } {
		if (range.from !== range.to) return { kind: 'selection', from: range.from, to: range.to };
		const wordResult = this.findWordTargetInCellForTransform(inner, range);
		if (wordResult.kind === 'exit') return { kind: 'exit' };
		return { kind: 'word-found', from: wordResult.from, to: wordResult.to };
	}

	// Multi-cursor-safe — same shape as transformWordOrSelectionNonTable
	// above, but this cell's own word search is already expressed in the
	// INNER view's own coordinates (unlike moveCursorWordInTable's
	// OUTER-raw-line search), so no inner/outer bridging is needed here at
	// all.
	private transformWordOrSelectionInTableLP(editor: Editor, transform: (s: string) => string) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return;
		// Unconditional — see transformWordOrSelectionNonTable's identical
		// comment above.
		this.markActive = false;

		const sel = inner.state.selection;
		const main = sel.main;
		const mainIndex = sel.ranges.indexOf(main);
		const results = sel.ranges.map(range => this.resolveWordOrSelectionRangeInCell(inner, range));
		const mainResult = results[mainIndex];

		if (mainResult.kind === 'exit') {
			// Primary's own search exhausted this cell: hand off entirely to
			// the existing single-cursor cross-row/cell continuation path,
			// which already collapses to one range on its own (setCursorViaCm
			// inside crossTableRowForWord) — same policy as everywhere else.
			// A real selection on primary can never reach this branch (only
			// an empty range's own word search returns 'exit').
			const outerCursor = editor.getCursor();
			const outerLineText = editor.getLine(outerCursor.line);
			const cellIndex = getCellIndex(outerLineText, outerCursor.ch);
			this.continueWordTransformAfterLanding(editor, this.crossTableRowForWord(editor, cellIndex, true, false, false, true), transform);
			return;
		}

		let changed = false;
		let newMainIndex = -1;
		const changes: { from: number; to: number; insert: string }[] = [];
		const kept: SelectionRange[] = [];
		sel.ranges.forEach((range, i) => {
			const result = results[i];
			const isMain = range === main;
			if (!isMain && result.kind === 'exit') {
				// Would leave this cell while the primary isn't — dropped
				// entirely (no sensible position to keep it at once collapsed).
				changed = true;
				return;
			}
			if (result.kind === 'exit') return; // unreachable: mainResult.kind !== 'exit' was already checked above.
			changed = true;
			const original = inner.state.doc.sliceString(result.from, result.to);
			changes.push({ from: result.from, to: result.to, insert: transform(original) });
			if (isMain) newMainIndex = kept.length;
			kept.push(EditorSelection.cursor(result.to));
		});
		if (!changed) return;
		inner.dispatch({ changes, selection: EditorSelection.create(kept, newMainIndex), userEvent: 'input' });
	}

	// Pure (no dispatch) per-range word search within the current cell, for
	// transformWordOrSelectionInTableLP's multi-cursor loop above.
	private findWordTargetInCellForTransform(inner: EditorView, range: SelectionRange):
			{ kind: 'exit' } | { kind: 'found'; from: number; to: number } {
		let subLine = inner.state.doc.lineAt(range.head);
		let localHead = range.head - subLine.from;
		for (;;) {
			const span = findWordSpanOnLine(subLine.text, localHead, true);
			if (span) {
				return { kind: 'found', from: subLine.from + span.from, to: subLine.from + span.to };
			}
			const nextLineNum = subLine.number + 1;
			if (nextLineNum > inner.state.doc.lines) return { kind: 'exit' };
			subLine = inner.state.doc.line(nextLineNum);
			localHead = 0;
		}
	}

	// Source Mode table cell: like moveCursorWordInTable/killWordInTableSourceMode
	// (the Source Mode side), walks further in-cell lines via walkSegments,
	// then crosses into the adjacent cell/row once the cell is exhausted.
	private transformWordInTableSourceMode(editor: Editor, transform: (s: string) => string, info: InCellLineInfo) {
		const cursor = editor.getCursor();
		const lineText = editor.getLine(cursor.line);

		let segInfo = info;
		let localCh = cursor.ch - segInfo.startOfInCellLine;

		for (;;) {
			const scopedText = lineText.slice(segInfo.startOfInCellLine, segInfo.endOfInCellLine);
			const span = findWordSpanOnLine(scopedText, localCh, true);
			if (span) {
				const from = { line: cursor.line, ch: segInfo.startOfInCellLine + span.from };
				const to = { line: cursor.line, ch: segInfo.startOfInCellLine + span.to };
				const original = editor.getRange(from, to);
				editor.replaceRange(transform(original), from, to);
				// replaceRange has no cursor-positioning parameter, defaults
				// to the replaced range's own start rather than its end.
				this.setCursorViaCm(editor, cursor.line, to.ch);
				return;
			}
			const { segInfo: nextSeg, steps } = this.walkSegments(lineText, segInfo, true, 1);
			if (steps === 0) break;
			segInfo = nextSeg;
			localCh = 0;
		}

		const cellIndex = getCellIndex(lineText, cursor.ch);
		this.continueWordTransformAfterLanding(editor, this.crossTableRowForWord(editor, cellIndex, true, false, false, true), transform);
	}

	// Shared tail for transformWordOrSelectionNonTable's table-entry case
	// and transformWordOrSelectionInTableLP/SourceMode's own
	// cell-exhausted case: landed is already sitting exactly at the target
	// word's own start (forward=true, wordEnd=false — the crossing
	// functions' own word-START convention, no +1 caret correction needed
	// since there's no word-END involved here the way Word right/left
	// needs). Hands off to whichever branch matches where the crossing
	// actually landed — including handing back to
	// transformWordOrSelectionNonTable if it exited the table entirely, so
	// a wordless exit line doesn't just strand the search the way it used
	// to for Word right/left before that was fixed.
	private continueWordTransformAfterLanding(editor: Editor, landed: { line: number; ch: number } | null, transform: (s: string) => string) {
		if (!landed) return;
		if (editor.inTableCell) {
			this.transformWordOrSelectionInTableLP(editor, transform);
			return;
		}
		const lineText = editor.getLine(landed.line);
		const info = getInCellLineInfo(lineText, landed.ch);
		if (info) {
			this.transformWordInTableSourceMode(editor, transform, info);
		} else {
			this.transformWordOrSelectionNonTable(editor, transform);
		}
	}

	// CJK-aware (via getWordSpans): capitalizes each word independently
	// (first character upper, rest lower), leaving whitespace/punctuation
	// between words untouched — matches real Emacs's own capitalize-region
	// behavior for multi-word text, and naturally handles both the
	// single-word (no-selection) and multi-word (selection) cases with the
	// same function.
	private static capitalizeText(text: string): string {
		const spans = getWordSpans(text);
		let result = '';
		let last = 0;
		for (const span of spans) {
			result += text.slice(last, span.from);
			const word = text.slice(span.from, span.to);
			result += word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
			last = span.to;
		}
		result += text.slice(last);
		return result;
	}


	private normalizeKillText(text: string): string {
		return text.replace(/<[bB][rR]>/g, '\n').replace(/\\\|/g, '|');
	}


	// prepend is for backward kills (Kill word left): consecutive backward
	// kills must build the cache in the same order the text appeared in the
	// buffer, so newly killed text goes in front of what's already cached,
	// not after it — the reverse of every other (forward) kill in this file.
	private updateKillCache(text: string, prepend = false): void {
		if (!this.isKillChaining) {
			this.killCache = text;
			// A genuinely new kill (not chaining an existing one) pushes a
			// fresh ring entry -- chaining below updates THIS SAME entry
			// in place instead, matching killCache's own chaining shape.
			this.killRing.unshift(text);
			if (this.killRing.length > universalCursorHotkeysPlugin.KILL_RING_MAX) this.killRing.length = universalCursorHotkeysPlugin.KILL_RING_MAX;
			return;
		}
		this.killCache = prepend ? text + this.killCache : this.killCache + text;
		this.killRing[0] = this.killCache;
	}


	// CM6's own TransactionSpec.selection contract: "offsets in this
	// selection should refer to the document as it is AFTER the
	// transaction" — unlike Uppercase/Lowercase/Capitalize word's own
	// multi-range dispatches (safe to use pre-change offsets directly,
	// since every one of those changes preserves its own span's length
	// exactly, making old and new offsets always identical), a kill's own
	// changes shrink the document, a yank's own changes can grow or shrink
	// it — so every "kept"/"cursor" entry computed from PRE-change offsets
	// must be re-expressed in POST-change coordinates before being handed
	// to dispatch, or every range after an earlier, differently-sized
	// change ends up silently pointing at the wrong place. `entries` is
	// built with pre-change offsets throughout the caller's own loop, then
	// mapped through the real ChangeSet in one pass here, once `changes`
	// is final.
	//
	// `assoc=1` for the 'cursor' case specifically: a zero-width position
	// sitting exactly at a change's own boundary is ambiguous about which
	// side it should stick to, and mapPos's own default resolves to
	// BEFORE the change — confirmed live (a cursor placed via an empty
	// range, e.g. Yank's own common case, mapped back to its pre-insert
	// position instead of landing after the just-inserted text). assoc=1
	// forces "stick to the content after," which is always what every
	// caller here wants (both Yank's own insertion-end placement and Kill
	// Region's own deletion-collapse, confirmed safe for the latter too —
	// a NON-zero-width original span has no such ambiguity to begin with,
	// so assoc is a no-op there regardless of its value).
	private mapSelectionAfterChanges(
		cm: EditorView,
		changes: { from: number; to: number; insert: string }[],
		entries: ({ kind: 'cursor'; pos: number } | { kind: 'range'; from: number; to: number })[],
	): SelectionRange[] {
		const changeSet = cm.state.changes(changes);
		return entries.map(e => e.kind === 'cursor'
			? EditorSelection.cursor(changeSet.mapPos(e.pos, 1))
			: EditorSelection.range(changeSet.mapPos(e.from), changeSet.mapPos(e.to)));
	}

	// Pure (no dispatch) per-range text extractor for Copy/Kill Region's own
	// multi-range loops below — empty or invalid (isValidRegionRangeOuter)
	// ranges return null, same "nothing to do with this one" signal as
	// resolveWordOrSelectionRangeOuter's own 'invalid' kind.
	private extractRegionRangeTextOuter(editor: Editor, range: SelectionRange): string | null {
		if (range.from === range.to) return null;
		const from = editor.offsetToPos(range.from);
		const to = editor.offsetToPos(range.to);
		if (!this.isValidRegionRangeOuter(editor, from, to)) return null;
		const rawText = editor.getRange(from, to);
		const fromLine = editor.getLine(from.line);
		const inSourceTable = !this.isLivePreviewMode(editor) && this.isTableLineSourceMode(fromLine);
		return inSourceTable ? this.normalizeKillText(rawText) : rawText;
	}


	//===========================================================================
	// Copy region (Alt-W)
	//===========================================================================

	// Non-destructive kill-ring-save: same per-range validation/normalization
	// as Kill Region, breaks any in-progress Kill Line chain the same way
	// Kill Region does (a copy is not a "kill", so it shouldn't silently
	// append to a pending kill-line sequence, nor become chainable itself —
	// unlike every kill command below, this never sets isKillChaining back
	// to true), but never mutates the editor — every selection stays exactly
	// as the user left it, matching a plain Copy.
	private copyRegion(editor: Editor) {
		if (editor.inTableCell) {
			this.copyRegionInTableLP(editor);
			return;
		}

		const sel = editor.cm.state.selection;
		const texts: string[] = [];
		sel.ranges.forEach(range => {
			const text = this.extractRegionRangeTextOuter(editor, range);
			if (text !== null) texts.push(text);
		});
		if (texts.length === 0) return;

		this.markActive = false;
		this.isKillChaining = false;
		this.collapseActiveSelectionToHead(editor);
		this.updateKillCache(texts.join('\n'));
		navigator.clipboard.writeText(this.killCache).catch(() => {});
	}

	// Multi-cursor-safe: every non-empty range within the active cell's own
	// inner view is a valid selection (a single cell's own inner view can't
	// span multiple cells/rows to begin with — same reasoning
	// transformWordOrSelectionInTableLP's own selection-mode branch uses).
	private copyRegionInTableLP(editor: Editor) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return;

		const sel = inner.state.selection;
		const texts: string[] = [];
		sel.ranges.forEach(range => {
			if (range.from === range.to) return;
			texts.push(inner.state.doc.sliceString(range.from, range.to));
		});
		if (texts.length === 0) return;

		this.markActive = false;
		this.isKillChaining = false;
		this.collapseActiveSelectionToHead(editor);
		this.updateKillCache(texts.join('\n'));
		navigator.clipboard.writeText(this.killCache).catch(() => {});
	}


	//===========================================================================
	// Kill region (Ctrl-W)
	//===========================================================================

	// Multi-cursor-safe: every range independently kills its own selection
	// (or is left untouched — not removed, same as Uppercase/Lowercase/
	// Capitalize word's own invalid-selection policy — if it's empty or its
	// own selection is invalid), joining all killed texts with '\n' into one
	// kill-cache entry (matching native Obsidian's own observed multi-cut
	// behavior) rather than tracking a separate entry per cursor — Yank's
	// own multi-cursor distribution reconstructs per-cursor pieces from this
	// single joined string by matching line count to cursor count at paste
	// time, not from any memory of how many cursors produced it.
	private killRegion(editor: Editor) {
		if (editor.inTableCell) {
			this.killRegionInTableLP(editor);
			return;
		}

		const cm = editor.cm;
		const sel = cm.state.selection;
		const main = sel.main;
		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: ({ kind: 'cursor'; pos: number } | { kind: 'range'; from: number; to: number })[] = [];
		let newMainIndex = -1;
		const killedTexts: string[] = [];

		sel.ranges.forEach(range => {
			const isMain = range === main;
			const text = this.extractRegionRangeTextOuter(editor, range);
			if (text === null) {
				if (isMain) newMainIndex = entries.length;
				entries.push({ kind: 'range', from: range.from, to: range.to });
				return;
			}
			killedTexts.push(text);
			changes.push({ from: range.from, to: range.to, insert: '' });
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: range.from });
		});
		if (killedTexts.length === 0) return;

		this.markActive = false;
		this.isKillChaining = false;
		this.updateKillCache(killedTexts.join('\n'));
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		const selection = EditorSelection.create(this.mapSelectionAfterChanges(cm, changes, entries), newMainIndex);
		this.isDispatchingKill = true;
		cm.dispatch({ changes, selection, userEvent: 'delete' });
		this.isDispatchingKill = false;
		this.isKillChaining = true;
	}

	// Multi-cursor-safe LP-cell counterpart — plain selection delete per
	// range, matching real Emacs's own kill-region (only ever removes
	// exactly what's selected; see project_kill_region_lp_cell_edge_newline_bug
	// for why the single-cursor version of this once auto-consumed the
	// following newline too, and why that was removed). savedScroll
	// preserves the pre-existing single-cursor behavior of not letting the
	// deletion itself cause a visible scroll jump.
	private killRegionInTableLP(editor: Editor) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return;

		const sel = inner.state.selection;
		const main = sel.main;
		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: ({ kind: 'cursor'; pos: number } | { kind: 'range'; from: number; to: number })[] = [];
		let newMainIndex = -1;
		const killedTexts: string[] = [];

		sel.ranges.forEach(range => {
			const isMain = range === main;
			if (range.from === range.to) {
				if (isMain) newMainIndex = entries.length;
				entries.push({ kind: 'range', from: range.from, to: range.to });
				return;
			}
			killedTexts.push(inner.state.doc.sliceString(range.from, range.to));
			changes.push({ from: range.from, to: range.to, insert: '' });
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: range.from });
		});
		if (killedTexts.length === 0) return;

		this.markActive = false;
		this.isKillChaining = false;
		this.updateKillCache(killedTexts.join('\n'));
		navigator.clipboard.writeText(this.killCache).catch(() => {});
		const selection = EditorSelection.create(this.mapSelectionAfterChanges(inner, changes, entries), newMainIndex);
		const savedScroll = editor.cm?.scrollDOM?.scrollTop;
		this.isDispatchingKill = true;
		inner.dispatch({ changes, selection });
		this.isDispatchingKill = false;
		this.isKillChaining = true;
		if (savedScroll !== undefined) editor.cm.scrollDOM.scrollTop = savedScroll;
	}


	//===========================================================================
	// Yank (Ctrl-Y)
	//===========================================================================

	// Pure: splits `raw` by '\n' into exactly `cursorCount` pieces if the
	// line count matches: one piece per cursor, in document order — the
	// VS Code/Sublime-style distribution added on top of native Obsidian's
	// own observed Cmd-V behavior. Otherwise returns `cursorCount` copies
	// of the whole `raw` string (today's single-cursor-equivalent
	// behavior, replicated at every cursor), matching that native
	// fallback. By design: which cursor count originally produced a kill
	// is never tracked anywhere —
	// only whether the clipboard's CURRENT line count matches the CURRENT
	// cursor count at paste time ("3-cursor kill -> 3-cursor yank" and
	// "1-cursor 3-line kill -> 3-cursor yank" are indistinguishable, and
	// that's fine).
	private splitYankTextForCursors(raw: string, cursorCount: number): string[] {
		const lines = raw.split('\n');
		if (lines.length === cursorCount) return lines;
		return new Array<string>(cursorCount).fill(raw);
	}

	// Pure: detects whether `text` begins with a list-marker token — bullet
	// (`-`/`*`/`+`) or ordered (`N.`/`N)`), optionally followed by a task
	// checkbox (`[ ]`/`[x]`/etc) — tolerating (and consuming) any leading
	// whitespace before the marker itself. Confirmed live against native
	// Obsidian's own paste dedup (1.14+): a leading space before the pasted
	// marker doesn't block detection, but extra whitespace AFTER the marker
	// beyond the single space this regex consumes is left untouched as
	// ordinary content (see dedupListMarkerOnPaste below). Returns null if
	// `text` has no list marker at all.
	private parseListMarkerToken(text: string): { checkboxState: string | null; afterMarker: number } | null {
		const m = text.match(/^\s*(?:[-*+]|\d+[.)])\s(?:\[(.)\]\s)?/);
		if (!m) return null;
		return { checkboxState: m[1] ?? null, afterMarker: m[0].length };
	}

	// Pure: the single point of control for Yank's own list-marker paste
	// dedup (see the external 0.12.0 planning note's "Yankペースト重複排除"
	// section for the full spec and decision matrix this implements).
	// Deliberately not built on getBeginningOfLinePosition — that function's
	// Smart-Home-advanced prefix stripping covers headings/footnotes/callouts
	// too, which must never be in scope here regardless of that setting:
	// dedup only applies where a construct both (1) auto-continues its own
	// marker on Enter and (2) doubling that marker is meaningless, which
	// lands exactly on list markers (never blockquote `>` — doubling it is a
	// valid nested quote, not noise). `targetLineBeforeCursor` is the target
	// line's own text from its start up to (not including) the insertion
	// point; dedup only triggers when that text is itself nothing but an
	// (optionally blockquote-prefixed) list marker — i.e. the cursor is
	// sitting right where Enter just auto-continued one.
	private dedupListMarkerOnPaste(targetLineBeforeCursor: string, pasteText: string): string {
		if (!/^\s*(?:>\s?)*(?:[-*+]|\d+[.)])\s(?:\[.\]\s)?$/.test(targetLineBeforeCursor)) return pasteText;
		const pasteMarker = this.parseListMarkerToken(pasteText);
		if (!pasteMarker) return pasteText;
		const rest = pasteText.slice(pasteMarker.afterMarker);
		// Target's own list type (and existing checkbox, if any) is already
		// on the line and left untouched here — only a checkbox the PASTE
		// itself specifies gets re-inserted, overriding/adding on top of it.
		return (pasteMarker.checkboxState !== null ? `[${pasteMarker.checkboxState}] ` : '') + rest;
	}

	private async yank(editor: Editor) {
		this.markActive = false;
		this.isKillChaining = false;
		let raw: string;
		try {
			raw = await navigator.clipboard.readText();
		} catch {
			raw = this.killCache;
		}
		if (!raw) return;

		if (editor.inTableCell) {
			this.yankInTableLP(editor, raw);
			return;
		}

		this.yankOuter(editor, raw);
	}

	// Multi-cursor-safe: each range independently receives its own piece
	// (see splitYankTextForCursors), escaped for Source Mode table syntax
	// per that range's own line — a range landing on a table row while
	// another doesn't is handled per-range, same as every other multi-
	// range command in this file. Resulting cursor positions are computed
	// via mapSelectionAfterChanges (see its own doc comment): insertions
	// have no length-preservation guarantee the way Uppercase/Lowercase/
	// Capitalize word's own transforms do, so pre-change offsets can't be
	// reused directly once more than one range is involved.
	private yankOuter(editor: Editor, raw: string) {
		const cm = editor.cm;
		const sel = cm.state.selection;
		const main = sel.main;
		const pieces = this.splitYankTextForCursors(raw, sel.ranges.length);

		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: { kind: 'cursor'; pos: number }[] = [];
		let newMainIndex = -1;

		sel.ranges.forEach((range, i) => {
			const isMain = range === main;
			const from = editor.offsetToPos(range.from);
			const lineText = editor.getLine(from.line);
			const inTable = this.isTableLineSourceMode(lineText);
			const piece = this.dedupListMarkerOnPaste(lineText.slice(0, from.ch), pieces[i]);
			const text = inTable ? piece.replace(/\|/g, '\\|').replace(/\n/g, '<br>') : piece;
			changes.push({ from: range.from, to: range.to, insert: text });
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: range.to });
		});

		const selection = EditorSelection.create(this.mapSelectionAfterChanges(cm, changes, entries), newMainIndex);
		cm.dispatch({ changes, selection, userEvent: 'input' });
		// Arms Yank-pop (M-y): ringIndex 0 regardless of whether `raw`
		// actually came from killRing[0] or the OS clipboard diverging
		// from it (see yank's own clipboard-first fallback) -- the first
		// M-y press after this always cycles to killRing[1], treating
		// whatever was just inserted as the conceptual "front" of the
		// ring. See yankPopState's own field comment for why this needs
		// no manual invalidation elsewhere.
		this.yankPopState = { cm, docText: cm.state.doc.toString(), selection: cm.state.selection, ringIndex: 0 };
	}

	// Multi-cursor-safe LP-cell counterpart. The inner view uses real '\n'
	// for in-cell line breaks — no <br> conversion needed, matching every
	// other in-cell branch in this file. savedScroll preserves the
	// pre-existing single-cursor behavior of not letting the insertion
	// itself cause a visible scroll jump.
	private yankInTableLP(editor: Editor, raw: string) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return;

		const sel = inner.state.selection;
		const main = sel.main;
		const pieces = this.splitYankTextForCursors(raw, sel.ranges.length);

		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: { kind: 'cursor'; pos: number }[] = [];
		let newMainIndex = -1;

		sel.ranges.forEach((range, i) => {
			const isMain = range === main;
			const subLine = inner.state.doc.lineAt(range.from);
			const beforeCursor = subLine.text.slice(0, range.from - subLine.from);
			const piece = this.dedupListMarkerOnPaste(beforeCursor, pieces[i]);
			changes.push({ from: range.from, to: range.to, insert: piece });
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: range.to });
		});

		const selection = EditorSelection.create(this.mapSelectionAfterChanges(inner, changes, entries), newMainIndex);
		const scrollEl    = editor.cm?.scrollDOM;
		const savedScroll = scrollEl?.scrollTop;
		inner.dispatch({ changes, selection, userEvent: 'input' });
		if (scrollEl && savedScroll !== undefined) scrollEl.scrollTop = savedScroll;
		// See yankOuter's own identical comment above.
		this.yankPopState = { cm: inner, docText: inner.state.doc.toString(), selection: inner.state.selection, ringIndex: 0 };
	}

	// M-y (Yank-pop): cycles the just-yanked text backward through the
	// shared kill-ring, CM6 (body/table-cell) only for now -- title/
	// property not yet supported, see project_upcoming_tasks memory's
	// 2026-12-01 entries for the full design history (an earlier
	// Transaction.addToHistory.of(false)-based design was tried and
	// confirmed BROKEN live: it clears undoDepth to 0 instead of
	// merging into the existing entry). This instead calls the plain
	// `undo` command to remove the PREVIOUS yank/yank-pop's own
	// transaction entirely (document AND history), then dispatches a
	// completely ordinary fresh insert of the next ring entry --
	// undoDepth stays at exactly 1 throughout an arbitrarily long
	// chain, confirmed live, so one real Ctrl-Z after the whole chain
	// reverts it in a single step with the pre-yank selection restored
	// correctly, using CM6's own already-trusted undo machinery with no
	// custom merge logic of this plugin's own.
	private yankPop(editor: Editor) {
		if (editor.inTableCell) {
			this.yankPopInTableLP(editor);
			return;
		}
		this.yankPopOuter(editor);
	}

	// Mirrors yankOuter's own per-range logic exactly (table-escape
	// included) -- duplicated rather than shared, same precedent as
	// every other outer/inner pair in this file (e.g. copyRegion/
	// copyRegionInTableLP), to avoid touching yankOuter's own already-
	// proven code just to extract a shared helper.
	private yankPopOuter(editor: Editor) {
		const cm = editor.cm;
		if (!this.yankPopState || this.yankPopState.cm !== cm ||
			this.yankPopState.docText !== cm.state.doc.toString() ||
			!this.yankPopState.selection.eq(cm.state.selection)) return;
		if (this.killRing.length === 0) return;
		if (!undo(cm)) return;
		this.markActive = false; // matches yankOuter's own call site (yank() clears it) -- this replaces that same text, so the mark shouldn't survive it either

		const ringIndex = (this.yankPopState.ringIndex + 1) % this.killRing.length;
		const raw = this.killRing[ringIndex];
		const sel = cm.state.selection;
		const main = sel.main;
		const pieces = this.splitYankTextForCursors(raw, sel.ranges.length);

		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: { kind: 'cursor'; pos: number }[] = [];
		let newMainIndex = -1;

		sel.ranges.forEach((range, i) => {
			const isMain = range === main;
			const from = editor.offsetToPos(range.from);
			const lineText = editor.getLine(from.line);
			const inTable = this.isTableLineSourceMode(lineText);
			const piece = this.dedupListMarkerOnPaste(lineText.slice(0, from.ch), pieces[i]);
			const text = inTable ? piece.replace(/\|/g, '\\|').replace(/\n/g, '<br>') : piece;
			changes.push({ from: range.from, to: range.to, insert: text });
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: range.to });
		});

		const selection = EditorSelection.create(this.mapSelectionAfterChanges(cm, changes, entries), newMainIndex);
		cm.dispatch({ changes, selection, userEvent: 'input' });
		this.yankPopState = { cm, docText: cm.state.doc.toString(), selection: cm.state.selection, ringIndex };
	}

	// Mirrors yankInTableLP's own per-range logic exactly.
	private yankPopInTableLP(editor: Editor) {
		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) return;
		if (!this.yankPopState || this.yankPopState.cm !== inner ||
			this.yankPopState.docText !== inner.state.doc.toString() ||
			!this.yankPopState.selection.eq(inner.state.selection)) return;
		if (this.killRing.length === 0) return;
		if (!undo(inner)) return;
		this.markActive = false; // see yankPopOuter's own identical call site

		const ringIndex = (this.yankPopState.ringIndex + 1) % this.killRing.length;
		const raw = this.killRing[ringIndex];
		const sel = inner.state.selection;
		const main = sel.main;
		const pieces = this.splitYankTextForCursors(raw, sel.ranges.length);

		const changes: { from: number; to: number; insert: string }[] = [];
		const entries: { kind: 'cursor'; pos: number }[] = [];
		let newMainIndex = -1;

		sel.ranges.forEach((range, i) => {
			const isMain = range === main;
			const subLine = inner.state.doc.lineAt(range.from);
			const beforeCursor = subLine.text.slice(0, range.from - subLine.from);
			const piece = this.dedupListMarkerOnPaste(beforeCursor, pieces[i]);
			changes.push({ from: range.from, to: range.to, insert: piece });
			if (isMain) newMainIndex = entries.length;
			entries.push({ kind: 'cursor', pos: range.to });
		});

		const selection = EditorSelection.create(this.mapSelectionAfterChanges(inner, changes, entries), newMainIndex);
		const scrollEl    = editor.cm?.scrollDOM;
		const savedScroll = scrollEl?.scrollTop;
		inner.dispatch({ changes, selection, userEvent: 'input' });
		if (scrollEl && savedScroll !== undefined) scrollEl.scrollTop = savedScroll;
		this.yankPopState = { cm: inner, docText: inner.state.doc.toString(), selection: inner.state.selection, ringIndex };
	}


	//===========================================================================
	// VimSupportHost bridge implementation
	//
	// Methods vim-support.ts calls through the VimSupportHost duck-typed interface,
	// grouped here (rather than scattered near whichever existing method each one
	// happens to reuse) since more are expected as table-entry/multi-row-crossing
	// support is added. These exist only because vim-support.ts deliberately does
	// not import main.ts (file-split risk-isolation) but still needs to reuse
	// private, stateful methods below (setCursorViaCm depends on this._inScrollPage
	// and dispatches to CM6 directly) that can't be pure-function-extracted the way
	// table-cell-utils.ts's string helpers were.
	//===========================================================================

	// See vim-support.ts's scheduleRowCrossing. Reuses the same row-finding logic
	// Ctrl-N/P rely on (getNextRowLine/getPrevRowLine), but lands on the target
	// cell's first/last <br>-segment at goalCh, rather than always at
	// cell-content-start — Vim's j/k need the column preserved across the row
	// boundary, which Ctrl-N/P's own setCursorToNextRow/PrevRow don't do.
	// Returns the outer {line, ch} landed on (or null if it couldn't compute one),
	// so vim-support.ts can re-sync its own goal-column continuity cache against
	// the actual post-crossing position — see scheduleRowCrossing's own comment
	// for why that resync is necessary.
	// overshoot is how many logical lines (row-crossings and/or <br>-segments
	// combined) still need to be consumed beyond the current cell's own range —
	// see vim-support.ts's moveByLines for how it's computed. Walks row by row
	// (via getNextRowLine/PrevRowLine, so delimiter rows stay invisible exactly
	// as they are for Ctrl-N/P), consuming each row's cellIndex's own <br>-segment
	// count, until the remainder fits within one row — then lands there via
	// landInCellSegment. All reads only; no view is touched until that final landing.
	crossTableRowForCell(editor: unknown, cellIndex: number, forward: boolean, goalCh: number, overshoot: number): { line: number; ch: number } | null {
		const e = editor as Editor;
		const startLine = forward ? this.getNextRowLine(e) : this.getPrevRowLine(e);
		if (startLine === -1) {
			// Exiting the table entirely without crossing any row first (the
			// current cell is already the last/first row). fromLine = the live
			// cursor, since no walk has happened yet.
			return this.exitTableWithColumn(e, cellIndex, forward, goalCh, e.getCursor().line, overshoot);
		}
		return this.walkTableRows(e, cellIndex, forward, startLine, overshoot, goalCh);
	}

	// See vim-support.ts's own VimSupportHost.getAdjacentRowLine doc comment
	// for why this exists as its own read-only check, separate from
	// crossTableRowForCell above.
	getAdjacentRowLine(editor: unknown, forward: boolean): number {
		const e = editor as Editor;
		return forward ? this.getNextRowLine(e) : this.getPrevRowLine(e);
	}

	// See vim-support.ts's own VimSupportHost.setCursorAcrossTableBoundary doc
	// comment for why table-navigation.ts's own exitTable needs this instead
	// of the plain EditorBridge setCursor used elsewhere. exitTable's own
	// jumps can cross arbitrarily many lines (the whole height of a table) —
	// unlike setCursorViaCm's other, already-onscreen-range callers, this
	// needs the same explicit scroll-into-view follow-up
	// exitTableWithColumn/jumpToDocumentLine already use for their own
	// long-distance jumps (confirmed live: without it, the cursor can land
	// off-screen with no visible scroll).
	setCursorAcrossTableBoundary(editor: unknown, line: number, ch: number): void {
		const e = editor as Editor;
		this.setCursorViaCm(e, line, ch);
		const cm = e.cm;
		const pos = e.posToOffset({ line, ch });
		cm.dispatch({ selection: { anchor: pos, head: pos }, scrollIntoView: true, userEvent: 'move' });
	}

	// See vim-support.ts's own VimSupportHost.appendBlankLineAndLand doc
	// comment — mirrors setCursorToNextRow's own identical EOF fix.
	// preserveActiveSelection (default false, unchanged behavior for the
	// no-selection caller): same idiom as setCursorViaCm's own param — when
	// true, keeps the live selection's existing anchor and only extends head
	// through the newly inserted line, instead of collapsing to a point. See
	// jumpToDocumentLine's own call site for why this matters for gg/G.
	appendBlankLineAndLand(editor: unknown, preserveActiveSelection = false): void {
		const e = editor as Editor;
		const cm = e.cm;
		const current = preserveActiveSelection ? cm.state.selection.main : null;
		const hadActiveSelection = current !== null && current.anchor !== current.head;
		const lastLine = e.lastLine();
		e.replaceRange('\n', { line: lastLine, ch: e.getLine(lastLine).length });
		const pos = e.posToOffset({ line: lastLine + 1, ch: 0 });
		if (hadActiveSelection) {
			// Single dispatch, no setCursorViaCm call — its own default
			// collapsed-point dispatch would drop Visual mode here too.
			cm.dispatch({ selection: { anchor: current.anchor, head: pos }, scrollIntoView: true, userEvent: 'move' });
			// This dispatch is external to vim.js's own cm.operation(), so its
			// own cursorActivity handler (handleExternalSelection) reinterprets
			// it as if it came from a mouse drag: it shifts vim's own internal
			// selection model (vim.sel — a *separate* {anchor, head} vim.js
			// keeps for Visual mode, read by every operator: y/d/c/p all derive
			// their range from vim.sel, not this dispatch's own CM6 selection)
			// back by one character. Left alone, that stale vim.sel would still
			// point at the table's own last row, one line short of what's
			// actually highlighted — so a y/d/c run immediately after this
			// landing would silently miss the blank line just inserted (and a
			// delete would leave it behind, unremoved). Same technique
			// vim-support.ts's own resyncAfterDeferredMove already uses for
			// vim.state.lastHPos/lastHSPos after its own deferred moves — vim.js
			// assigns its per-view state directly onto cm.state.vim (not a
			// proper StateField), so it's writable from here too. Silently
			// skipped if vim.state.vim isn't there (defensive only — same
			// optional-chaining posture as that other call site).
			const vimState = (cm.state as unknown as { vim?: { visualMode?: boolean; sel?: { anchor: unknown; head: unknown } } }).vim;
			if (vimState?.visualMode && vimState.sel) {
				vimState.sel.anchor = e.offsetToPos(current.anchor);
				vimState.sel.head = e.offsetToPos(pos);
			}
		} else {
			this.setCursorViaCm(e, lastLine + 1, 0);
			// Same explicit scroll-into-view follow-up as
			// setCursorAcrossTableBoundary — see its own doc comment.
			cm.dispatch({ selection: { anchor: pos, head: pos }, scrollIntoView: true, userEvent: 'move' });
		}
	}

	// See vim-support.ts's own VimSupportHost.enterTableRowSmartHome doc
	// comment — the same enterTableAtLine + refineTableLandingForSmartHome
	// combo jumpToDocumentLine (gg/G) already uses below, including its own
	// explicit scroll-into-view follow-up (see jumpToDocumentLine's own doc
	// comment on why setCursorViaCm's underlying dispatches don't request one
	// on their own).
	enterTableRowSmartHome(editor: unknown, targetLine: number): { line: number; ch: number } | null {
		const e = editor as Editor;
		let result = this.enterTableAtLine(e, targetLine, 0, true, 0, 0);
		if (result) result = this.refineTableLandingForSmartHome(e, result);
		if (result) {
			const cm = e.cm;
			const pos = e.posToOffset(result);
			cm.dispatch({ selection: { anchor: pos, head: pos }, scrollIntoView: true, userEvent: 'move' });
		}
		return result;
	}

	// See vim-support.ts's own VimSupportHost.refineDisplayLineColumn doc
	// comment for the full rationale (step 2 of gj/gk's own row-crossing,
	// always preceded by a crossTableRowForCell(..., 0, 1) rough landing).
	// Re-finds the actual x=pixelGoal position on the cell's own newly-landed
	// visual line via coordsAtPos/posAtCoords (the same idiom
	// moveCursorUpInTable's/moveCursorDownInTable's own assoc-correction
	// already uses — see their own comments for why a small +9 y-offset
	// reliably samples a point within the line's own visual band), and
	// re-dispatches via setCursorViaCm — never a raw EditorView.dispatch — if
	// it differs from the rough landing. Never lets the correction change
	// which (inner) line the cursor is on; its job is purely horizontal.
	// allowLineEnd: Vim's gj/gk (the only other caller) needs Normal-mode-legal
	// clamping — the cursor may never rest past a line's last character. The
	// new Emacs Ctrl-N/P row-crossing (main.ts's own
	// applyRowCrossGoalColumnSync) is not modal and must be able to land one
	// past the last character (e.g. "shortcuts|"), so it passes true here.
	refineDisplayLineColumn(editor: unknown, pixelGoal: number, allowLineEnd = false): { line: number; ch: number } | null {
		const e = editor as Editor;
		const inner = e.activeCM;
		if (inner && inner !== e.cm) {
			const head = inner.state.selection.main.head;
			const resolved = universalCursorHotkeysPlugin.resolveSameLineOffset(inner, head, pixelGoal, allowLineEnd);
			if (resolved === null) return e.getCursor();

			// Convert the (confirmed same-line) refined inner ch back into an
			// outer {line, ch} — setCursorViaCm dispatches via the *outer*
			// document, same as every other table-cell landing in this file.
			const headLine = inner.state.doc.lineAt(head);
			const outerCursor = e.getCursor();
			const outerLineText = e.getLine(outerCursor.line);
			const segInfo = getInCellLineInfo(outerLineText, outerCursor.ch);
			if (!segInfo) return e.getCursor(); // shouldn't happen — we're inside a cell
			const targetOuterCh = segInfo.startOfInCellLine + (resolved - headLine.from);
			this.setCursorViaCm(e, outerCursor.line, targetOuterCh);
			return e.getCursor();
		}

		// No distinct inner view — either an empty cell, or (more commonly
		// here) the rough landing already exited the table entirely into
		// plain text, where there's no cell view left to refine against.
		// Correct directly against the outer view instead — same idiom, no
		// inner-to-outer ch conversion needed since outer ch is already real.
		const outer = e.cm;
		const outerCursor = e.getCursor();
		const head = e.posToOffset(outerCursor);
		const resolved = universalCursorHotkeysPlugin.resolveSameLineOffset(outer, head, pixelGoal, allowLineEnd);
		if (resolved === null) return outerCursor;
		const headLine = outer.state.doc.lineAt(head);
		this.setCursorViaCm(e, outerCursor.line, resolved - headLine.from);
		return e.getCursor();
	}

	// Obsidian internal API (not in obsidian.d.ts) — narrower than
	// settings.ts's own like-named ObsidianInternals, which also needs
	// hotkeyManager/setting/vault; this file only ever touches commands.
	executeObsidianCommand(commandId: string): boolean {
		return (this.app as unknown as { commands?: { executeCommandById?(id: string): boolean } })
			.commands?.executeCommandById?.(commandId) ?? false;
	}

	// Shared by both branches of refineDisplayLineColumn above: finds the
	// pixel-correct, same-line, offset on `view` by sampling within the
	// current line's own visual band (see refineDisplayLineColumn's own
	// comment for the +9 y-offset rationale). Returns null if no correction
	// should be applied (unresolvable, would cross a line, or unchanged).
	private static resolveSameLineOffset(view: EditorView, head: number, pixelGoal: number, allowLineEnd = false): number | null {
		const coords = view.coordsAtPos(head);
		if (!coords) return null;
		const targetPos = view.posAtCoords({ x: pixelGoal, y: coords.top + 9 }, false);
		if (targetPos === null) return null;
		const headLine = view.state.doc.lineAt(head);
		const targetLine = view.state.doc.lineAt(targetPos);
		if (targetLine.number !== headLine.number) return null;
		const maxCh = Math.max(0, headLine.length - (allowLineEnd ? 0 : 1));
		const clamped = Math.min(targetPos, headLine.from + maxCh);
		return clamped === head ? null : clamped;
	}

	// Vim's w/b/e cell-crossing. Unlike Ctrl-N/P and Vim's own j/k (which move
	// between *rows*, same column), w/b/e read a table row the same way vim
	// reads any line — linearly, left to right through the row's raw markdown
	// text. So the adjacent cell in the *same row* comes first; only once
	// that row's own leftmost/rightmost cell is exhausted does this move to
	// the next/prev row at all (landing on that row's opposite edge cell —
	// forward wraps to the next row's leftmost cell, backward to the prev
	// row's rightmost, mirroring how the raw text would read one row into the
	// next). Single cell/row crossing only (no multi-cell count precision),
	// mirroring crossTableRowForCell's own "known gap" scope cut.
	// respectCrossRowNav: true for every Emacs-side caller (Word right/left,
	// Uppercase/Lowercase/Capitalize word) — Cross-row navigation is their
	// own documented setting, and it already gates LEFT/RIGHT/HOME/END the
	// same way. False for Vim's own w/b/e (see scheduleWordCrossing): real
	// Vim's word motions have no concept of stopping at a row/line boundary
	// at all (they run to the buffer's own edge), Cross-row navigation isn't
	// exposed on the Vim tab, and there is no native behavior to preserve by
	// adding one — so Vim's own crossing here stays unconditional.
	crossTableRowForWord(editor: unknown, cellIndex: number, forward: boolean, bigWord: boolean, wordEnd: boolean, respectCrossRowNav: boolean): { line: number; ch: number } | null {
		const e = editor as Editor;
		const currentLine = e.getCursor().line;
		const lineText = e.getLine(currentLine);
		const rightmostCellIndex = getRightmostCellIndex(lineText);

		if (forward && cellIndex < rightmostCellIndex) {
			const landed = this.landInCellSegment(e, currentLine, cellIndex + 1, true, 0, 0);
			if (!landed) return null;
			return this.refineWordLanding(e, landed, forward, bigWord, wordEnd);
		}
		if (!forward && cellIndex > 0) {
			const landed = this.landInCellSegment(e, currentLine, cellIndex - 1, false, 0, Number.MAX_SAFE_INTEGER);
			if (!landed) return null;
			return this.refineWordLanding(e, landed, forward, bigWord, wordEnd);
		}

		// Already at this row's own edge cell — cross to the next/prev row's
		// opposite edge cell (or exit the table if there is no next/prev row).
		// Both sub-paths respect Cross-row navigation the same way LEFT/RIGHT
		// do at their own edge: OFF means staying put, whether the boundary
		// would have crossed to an adjacent row or exited the table entirely.
		// exitTableWithWord's own setCursorToNextRow/PrevRow calls have no
		// such check themselves (they're shared with unrelated callers like
		// Ctrl-N/P's row crossing), so this must gate the call here instead.
		if (respectCrossRowNav && !this.settings.crossRowNavigation) return null;
		const startLine = forward ? this.getNextRowLine(e) : this.getPrevRowLine(e);
		if (startLine === -1) {
			return this.exitTableWithWord(e, cellIndex, forward, bigWord, wordEnd, currentLine);
		}
		return this.landInRowEdgeCellForWord(e, startLine, forward, bigWord, wordEnd);
	}

	// Shared by crossTableRowForWord's own row-to-row crossing (above) and
	// moveCursorWordPlainText's table-entry case (Emacs Word right/left
	// reaching an adjacent table row from plain text) — both need the exact
	// same landing: forward enters the target row's leftmost cell (its first
	// segment), backward enters the rightmost cell (its last segment), then
	// refines to the nearest actual word boundary. targetLine is assumed
	// already known to be a real table row (crossTableRowForWord finds it via
	// getNextRowLine/PrevRowLine; the plain-text case confirms it via
	// isPositionInTable before ever calling this).
	private landInRowEdgeCellForWord(editor: Editor, targetLine: number, forward: boolean, bigWord: boolean, wordEnd: boolean): { line: number; ch: number } | null {
		const rowText = editor.getLine(targetLine);
		const targetCellIndex = forward ? 0 : getRightmostCellIndex(rowText);
		// goalCh: 0 lands at the first segment's own start (forward); a large
		// sentinel clamps to the last segment's own end (backward) — landInCellSegment's
		// own maxOffset clamp handles that, same as exitTableWithColumn's goalCh does.
		const landed = this.landInCellSegment(editor, targetLine, targetCellIndex, forward, 0, forward ? 0 : Number.MAX_SAFE_INTEGER);
		if (!landed) return null;
		return this.refineWordLanding(editor, landed, forward, bigWord, wordEnd);
	}

	// Vim's gg/G (and count-prefixed "5gg"/"5G"). explicitLine is the
	// 0-indexed absolute target line for a count-prefixed jump; null targets
	// the document's own first/last line. Checks whether the target is itself
	// a table row and, if so, reuses enterTableAtLine to land inside that
	// row's leftmost cell rather than on its raw markdown text.
	jumpToDocumentLine(editor: unknown, forward: boolean, explicitLine: number | null): { line: number; ch: number } | null {
		const e = editor as Editor;
		const cm = e.cm;
		const lastLine = e.lineCount() - 1;
		const targetLine = explicitLine !== null
			? Math.max(0, Math.min(explicitLine, lastLine))
			: (forward ? lastLine : 0);

		// Vim's own synchronous motion (moveToLineOrEdgeOfDocument, run inside
		// vim.js's own cm.operation()) already sets the CM6 selection correctly
		// for an active Visual/Visual Line selection, using vim.js's own
		// line/char-mode selection conventions (e.g. Visual Line's head at
		// end-of-line, not column 0). Any *external* dispatch we make below
		// (this method's own raw cm.dispatch calls, running outside that
		// operation) gets reinterpreted by vim.js's handleExternalSelection as
		// if it came from a mouse drag: it shifts the forward-direction
		// endpoint back by one character to match its own mouse-selection
		// convention. Since our own targetCh below targets column ~0 (not
		// Visual Line's end-of-line convention), that shift crosses the line
		// boundary backward — landing one line short of the true target. So
		// once there's an active selection to preserve, we must not
		// re-dispatch a selection at all here; only scroll (see the bottom of
		// this method) — vim.js's own already-correct state is left standing.
		const hadActiveSelection = cm.state.selection.main.anchor !== cm.state.selection.main.head;

		// Bare G (not count-prefixed — see below) landing on a table that runs
		// all the way to the document's own last line: mirror tx's own EOF fix
		// (appendBlankLineAndLand, already used for exiting a table that hits
		// EOF) instead of landing inside the table's own last row — G means
		// "reach the real end", and a table swallowing that end is the same
		// problem tx already solves. Deliberately asymmetric with gg (kept
		// as-is, no "prepend a line" equivalent, matching tx/tX's own
		// precedent) and with count-prefixed jumps ("5G"), which target a
		// specific line the user named explicitly, not "the very end" — those
		// still land inside the table normally, even if that line happens to
		// also be the document's last line.
		//
		// Also runs while a Vim selection is active (hadActiveSelection), by
		// design — confirmed against Obsidian's own native Vim mode (UCH's
		// table handling bypassed): V/v+G onto a table at true EOF selects the
		// table and moves the cursor past it, but there's no
		// real line there to land on, so Live Preview renders a glitchy,
		// full-table-height caret off to the side of the widget instead of a
		// normal one. Actually creating that trailing line (same mutation as
		// the no-selection case) gives the caret a real place to render —
		// appendBlankLineAndLand's own preserveActiveSelection param keeps the
		// selection extended through it instead of collapsing it.
		if (explicitLine === null && forward && this.isPositionInTable(e, targetLine, 1)) {
			this.appendBlankLineAndLand(e, hadActiveSelection);
			return { line: lastLine + 1, ch: 0 };
		}

		let result: { line: number; ch: number } | null;
		if (!hadActiveSelection && this.isPositionInTable(e, targetLine, 1)) {
			// gg/G always land at the *start* of the target line's content
			// (first non-blank), regardless of forward/backward — so an
			// explicit-count jump ("2gg"/"2G") landing on the same target
			// line must land identically either way. enterTableAtLine's own
			// forward param controls its delimiter-row redirect direction
			// (and which <br>-segment to land on) — hardcoding true here
			// (not the keystroke's own forward) keeps that landing consistent
			// regardless of which key was actually pressed. Skipped while a
			// Vim selection is active — see hadActiveSelection's own comment
			// above and the identical reasoning just above this block: cell-
			// precision landing is a Normal-mode-only concern (Visual Line
			// selects whole lines regardless of column; Visual mode is better
			// served by vim.js's own native selection extension across the
			// table's raw text, matching Obsidian's own native Vim mode with no
			// table-precision handling involved at all).
			result = this.enterTableAtLine(e, targetLine, 0, true, 0, 0);
			if (result) result = this.refineTableLandingForSmartHome(e, result);
		} else {
			const lineText = e.getLine(targetLine);
			// Same std/adv-aware position `^` itself uses when Smart home
			// (standard) is on; vim's own native whitespace-only skip otherwise —
			// matches moveToFirstNonWhiteSpaceCharacter's own two-path design
			// (getBeginningOfLinePosition hardcodes 0, not whitespace-skip, when
			// smartHomeStandard is off, so it can't be used unconditionally here).
			const targetCh = this.settings.smartHomeStandard
				? this.getBeginningOfLinePosition(lineText, lineText.length || 1)
				: (lineText.search(/\S/) === -1 ? lineText.length : lineText.search(/\S/));
			// See hadActiveSelection's own comment above: skip this dispatch
			// entirely while Vim's own Visual/Visual Line selection is active,
			// to avoid corrupting the state vim.js already set correctly.
			if (!hadActiveSelection) {
				this.setCursorViaCm(e, targetLine, targetCh, true);
			}
			result = { line: targetLine, ch: targetCh };
		}

		// gg/G can jump across the whole document — unlike the short,
		// already-on-screen hops setCursorViaCm's other callers make (row/
		// cell crossings), this one needs an explicit scroll-into-view.
		// setCursorViaCm itself doesn't request one (left as-is to avoid
		// changing behavior for its other, already-working callers); done as
		// its own follow-up dispatch to the same (already landed-on) position
		// instead. When there's an active selection to preserve, this dispatch
		// carries no `selection` field at all — scrollIntoView is a pure
		// StateEffect, so it can't itself trigger vim.js's
		// handleExternalSelection (which only reacts to an actual selection
		// change) the way re-asserting {anchor, head} would (see
		// hadActiveSelection's own comment above).
		if (result) {
			const pos = e.posToOffset(result);
			if (hadActiveSelection) {
				cm.dispatch({ effects: EditorView.scrollIntoView(pos), userEvent: 'move' });
			} else {
				cm.dispatch({ selection: { anchor: pos, head: pos }, scrollIntoView: true, userEvent: 'move' });
			}
		}
		return result;
	}

	// gg/G's own table-landing refinement: enterTableAtLine's shared landing
	// (via landInCellSegment) only ever skips leading whitespace
	// (getInCellLineInfo's own startOfInCellLine) — never Smart Home, unlike
	// gg/G's plain-text landing just above, which respects it. landInCellSegment
	// is also shared by crossTableRowForCell (Ctrl-N/P and Vim j/k's own
	// goal-column-preserving row crossing), which must NOT gain Smart Home, so
	// this can't be baked into that shared primitive itself — mirrors
	// refineWordLanding's own "land roughly via the shared primitive, then
	// refine for this caller's own needs" shape instead. No-op when Smart Home
	// (standard) is off; when it's on but the segment's own content has
	// nothing for it to skip past (the common case — table cells rarely start
	// with list/checkbox/blockquote/heading syntax), targetCh just comes back
	// equal to landed.ch and no re-dispatch happens.
	private refineTableLandingForSmartHome(editor: Editor, landed: { line: number; ch: number }): { line: number; ch: number } {
		if (!this.settings.smartHomeStandard) return landed;
		const lineText = editor.getLine(landed.line);
		const segInfo = getInCellLineInfo(lineText, landed.ch);
		if (!segInfo) return landed;
		const segmentText = lineText.slice(segInfo.startOfInCellLine, segInfo.endOfInCellLine);
		const targetCh = segInfo.startOfInCellLine + this.getBeginningOfLinePosition(segmentText, segmentText.length || 1);
		if (targetCh !== landed.ch) {
			this.setCursorViaCm(editor, landed.line, targetCh);
		}
		return { line: landed.line, ch: targetCh };
	}

	// Alt-Shift-,/. (Emacs beginning-of-buffer/end-of-buffer). Deliberately
	// separate from jumpToDocumentLine (Vim's gg/G, left untouched) — real
	// vim's gg/G always land at a line's own first non-blank character
	// (optionally Smart-Home-enhanced), but real Emacs has no such concept
	// for buffer edges: it's the true edge of the buffer, full stop. So
	// forward=false (TOP) lands at literal ch=0 of the first line, no skip
	// of any kind; forward=true (BOTTOM) lands at the end of the last line.
	// Table-aware, but asymmetrically so, matching the same "true edge"
	// framing: TOP lands in the leftmost cell's own content start (there's
	// no position "before" that inside a rendered cell — already the true
	// edge there), while BOTTOM lands in the *rightmost* cell's own content
	// *end* (the actual end of that row's raw text) — unlike gg/G, which
	// always targets the leftmost cell regardless of direction.
	jumpToBufferEdge(editor: unknown, forward: boolean): { line: number; ch: number } | null {
		const e = editor as Editor;
		if (this.markActive) {
			this.extendMarkBufferEdge(e, forward);
			return null;
		}
		const targetLine = forward ? e.lineCount() - 1 : 0;

		let result: { line: number; ch: number } | null;
		if (this.isPositionInTable(e, targetLine, 1)) {
			result = forward
				? this.enterTableAtLine(e, targetLine, getRightmostCellIndex(e.getLine(targetLine)), false, Number.MAX_SAFE_INTEGER, 0, true)
				: this.enterTableAtLine(e, targetLine, 0, true, 0, 0);
		} else {
			const lineText = e.getLine(targetLine);
			const targetCh = forward ? lineText.length : 0;
			this.setCursorViaCm(e, targetLine, targetCh);
			result = { line: targetLine, ch: targetCh };
		}

		// Same reasoning as jumpToDocumentLine's own identical follow-up: a
		// buffer-edge jump can land far outside the current viewport.
		if (result) {
			const cm = e.cm;
			const pos = e.posToOffset(result);
			cm.dispatch({ selection: { anchor: pos, head: pos }, scrollIntoView: true, userEvent: 'move' });
		}
		return result;
	}

	// Full (syntax-tree-based) table-membership check, same one Ctrl-N/P's own
	// moveCursorUpIntoTable/DownIntoTable use to detect table *entry* specifically
	// (as opposed to the cheap text-based shortcut used elsewhere for "already
	// confirmed inside a table"). Exposed as-is for vim-support.ts's
	// scheduleTableEntry to confirm its own cheap pre-filter before committing to
	// an entry landing.
	isLinePartOfTable(editor: unknown, line: number, ch: number): boolean {
		return this.isPositionInTable(editor as Editor, line, ch);
	}

	// Lands on cellIndex's <br>-segment at goalCh, remaining logical lines in from
	// targetLine's own first/last segment — used when vim-support.ts's
	// moveByLines' plain-text walk reaches a table row (remaining is however much
	// of the original repeat count is left to consume from there). cellIndex is
	// vim-support.ts's goalCellIndex (falls back to 0, matching Ctrl-N/P's own
	// moveCursorUpIntoTable/DownIntoTable convention, when there's no remembered
	// cell to return to).
	// allowPastLastChar: lets the final landing rest at the segment's true end
	// (past its last character) instead of the Vim-Normal-mode-legal "on the
	// last character" clamp landInCellSegment applies by default — only
	// jumpToBufferEdge's own BOTTOM case wants this (real Emacs has no
	// Normal-mode-style edge restriction); every other caller here is Vim's
	// own gg/G, j/k table entry, or Ctrl-N/P, which do need the clamp since
	// this position is read back as Vim's next head.
	enterTableAtLine(editor: unknown, targetLine: number, cellIndex: number, forward: boolean, goalCh: number, remaining: number, allowPastLastChar = false): { line: number; ch: number } | null {
		const e = editor as Editor;
		let line = targetLine;
		if (this.TABLE_DELIMITER_REGEX.test(e.getLine(line))) {
			// Shouldn't be reachable now that moveByLines' plain-text walk moves
			// one line at a time (it always reaches the header/last-data-row
			// before it could reach a delimiter) — kept as a defensive fallback
			// in case some other path still lands here directly. Without this
			// redirect, landInCellSegment would treat the delimiter's "---" text
			// as if it were real cell content. Redirect to the nearest real row
			// instead: forward → the first data row (line + 1); backward → the
			// header row (line - 1).
			line = forward ? line + 1 : line - 1;
			if (line < 0 || line >= e.lineCount() || !this.isPositionInTable(e, line, 1, true)) return null;
		}
		return this.walkTableRows(e, cellIndex, forward, line, remaining, goalCh, allowPastLastChar);
	}

	// Shared by crossTableRowForCell and enterTableAtLine: starting at startLine
	// (a row already known to be part of the table, whose own cellIndex segments
	// haven't been consumed yet), consumes `remaining` logical lines — first
	// against startLine's own <br>-segment count, then (if that's not enough)
	// walking further rows via getNextRowLine/PrevRowLine — landing via
	// landInCellSegment once remaining fits within one row's segments. All reads
	// only until that final landing; exits the table via exitTableWithColumn if
	// it runs out of rows first, deferring to exitTableWithColumn — which
	// itself falls back to landing on this walk's own last-reached row
	// (fromLine) when even that exit hits a genuine dead end (the table's own
	// edge row is also the document's own edge, e.g. a table starting at the
	// document's very first line).
	private walkTableRows(editor: Editor, cellIndex: number, forward: boolean, startLine: number, remaining: number, goalCh: number, allowPastLastChar = false): { line: number; ch: number } | null {
		let targetLine = startLine;
		let fromLine = startLine;
		for (;;) {
			const segCount = this.countCellSegments(editor.getLine(targetLine), cellIndex);
			if (remaining <= segCount) {
				return this.landInCellSegment(editor, targetLine, cellIndex, forward, remaining - 1, goalCh, allowPastLastChar);
			}
			remaining -= segCount;
			fromLine = targetLine;
			const nextLine = forward ? this.getNextRowLine(editor, fromLine) : this.getPrevRowLine(editor, fromLine);
			if (nextLine === -1) {
				return this.exitTableWithColumn(editor, cellIndex, forward, goalCh, fromLine, remaining);
			}
			targetLine = nextLine;
		}
	}

	// Exits the table entirely (fromLine's next/prev row doesn't exist). Reuses
	// the existing exit logic (line-finding, delimiter-row skipping, EOF newline
	// insertion) as-is via setCursorToNextRow/PrevRow, then separately corrects
	// the column — those hardcode ch=0, which is fine for Ctrl-N/P but loses
	// goalCh for Vim. This follow-up move stays within the (now plain-text) line
	// just landed on, so it doesn't cross any view boundary and carries none of
	// the row-crossing crash risk. fromLine is passed explicitly rather than
	// relying on setCursorToNextRow/PrevRow's own live-cursor default, since the
	// real cursor hasn't moved from its original (pre-walk) position yet.
	//
	// setCursorToPrevRow (backward) can itself be a genuine no-op — when
	// fromLine is the document's own first line, there's no line above the
	// table to exit to at all, so it deliberately stays put (see its own
	// comment) rather than dispatching to an invalid negative line. Comparing
	// against the position from *before* calling setCursorToPrevRow/NextRow
	// detects that case.
	//
	// Bug fixed here: when detected, this used to return null unconditionally
	// — correct for a plain (non-walked) call, since fromLine there already
	// equals the live cursor's own row (before === landed for that reason
	// alone; see the still-passing regression test below). But
	// walkTableRows' own multi-row callers never move the real cursor while
	// walking (fromLine is a purely local variable) — so on that path,
	// fromLine can be several rows away from the real (stale) cursor, which
	// the walk had already legitimately reached before hitting this dead end.
	// Returning null there silently discarded that progress instead of
	// landing where the walk had actually gotten to. Only fall back to
	// landing on fromLine's own edge segment (the same "no further walk"
	// convention landInCellSegment already uses elsewhere) when fromLine
	// differs from where the walk started (`before`) — a genuine multi-row
	// walk that dead-ended, matching real vim's own "count overshoots past
	// the document's edge, land at the edge" behavior. When fromLine equals
	// before.line (no walk happened), preserve the exact old no-op untouched.
	//
	// remaining is the total logical-line count this exit itself must
	// consume, matching landInCellSegment's own "remaining=1 lands on this
	// very edge, no further walk" convention: landing on the immediate exit
	// line consumes 1, and any leftover (remaining > 1) continues as
	// ordinary plain-text lines beyond the table, clamped at the document's
	// own edge if it runs out first. Bug fixed here: a count-prefixed
	// crossing/entry that outlived the table's own rows used to silently
	// drop this leftover the moment exitTableWithColumn took over — walking
	// the *table's* own rows respected the count, but the plain-text
	// continuation beyond the table's own exit line did not.
	private exitTableWithColumn(editor: Editor, cellIndex: number, forward: boolean, goalCh: number, fromLine: number, remaining: number): { line: number; ch: number } | null {
		const before = editor.getCursor();
		if (forward) this.setCursorToNextRow(editor, cellIndex, fromLine);
		else this.setCursorToPrevRow(editor, cellIndex, fromLine);
		const landed = editor.getCursor();
		if (landed.line === before.line && landed.ch === before.ch) {
			if (fromLine !== before.line) {
				return this.landInCellSegment(editor, fromLine, cellIndex, forward, 0, goalCh);
			}
			return null;
		}
		let line = landed.line;
		let stepsLeft = remaining - 1;
		while (stepsLeft > 0) {
			const nextLine = forward ? line + 1 : line - 1;
			if (nextLine < 0 || nextLine >= editor.lineCount()) break;
			line = nextLine;
			stepsLeft -= 1;
		}
		const landedLineText = editor.getLine(line);
		const targetCh = Math.min(goalCh, Math.max(0, landedLineText.length - 1));
		if (line !== landed.line || targetCh !== landed.ch) {
			this.setCursorViaCm(editor, line, targetCh);
		}
		// A table's own last/first row can itself sit right at the screen's
		// edge, with the plain-text line just beyond it entirely off-screen —
		// unlike crossing *between* rows (movement that stays within an
		// already-onscreen table), exiting can land the cursor somewhere the
		// viewport was never scrolled to show. setCursorViaCm (used just above
		// and by setCursorToNextRow/PrevRow themselves) deliberately doesn't
		// request a scroll — see jumpToDocumentLine's own identical comment on
		// why — so this follows the same pattern it uses: an explicit
		// follow-up dispatch to the already-landed (and possibly just-
		// corrected) position, requesting scrollIntoView only here.
		const cm = editor.cm;
		const pos = editor.posToOffset({ line, ch: targetCh });
		cm.dispatch({ selection: { anchor: pos, head: pos }, scrollIntoView: true, userEvent: 'move' });
		return { line, ch: targetCh };
	}

	// Word-motion's own table-exit — same setCursorToNextRow/PrevRow reuse as
	// exitTableWithColumn, but refines to the nearest word afterward instead
	// of clamping to a remembered goal column (Vim's w/b/e have no goal-column
	// concept; landing at the cell's own content-start/end isn't precise
	// enough since real vim always lands exactly on a word).
	private exitTableWithWord(editor: Editor, cellIndex: number, forward: boolean, bigWord: boolean, wordEnd: boolean, fromLine: number): { line: number; ch: number } | null {
		if (forward) this.setCursorToNextRow(editor, cellIndex, fromLine);
		else this.setCursorToPrevRow(editor, cellIndex, fromLine);
		return this.refineWordLanding(editor, editor.getCursor(), forward, bigWord, wordEnd);
	}

	// Narrows a landing at a cell's/line's own content-start/end (from
	// crossTableRowForWord/exitTableWithWord) down to the actual nearest word
	// on that line, re-dispatching only if the refined position differs.
	// Bug fixed here: scanning the *whole* raw row line (rather than just the
	// landed <br>-segment) always found the leftmost cell's first word,
	// regardless of which cell was actually landed on — getInCellLineInfo
	// scopes the scan to the landed cell/segment's own [start, end) range;
	// null (plain text, not a table row at all) falls back to the whole line.
	// wordEnd (Vim's `e`/`ge`) lands on the first/last word's own *end*,
	// matching w/b's own word-*start* convention only when wordEnd is false.
	private refineWordLanding(editor: Editor, landed: { line: number; ch: number }, forward: boolean, bigWord: boolean, wordEnd: boolean): { line: number; ch: number } {
		const lineText = editor.getLine(landed.line);
		const segInfo = getInCellLineInfo(lineText, landed.ch);
		const scopeStart = segInfo ? segInfo.startOfInCellLine : 0;
		const scopeEnd = segInfo ? segInfo.endOfInCellLine : lineText.length;
		const scopedText = lineText.slice(scopeStart, scopeEnd);
		const targetCh = scopeStart + this.findWordBoundaryOnLine(scopedText, forward, bigWord, wordEnd);
		if (targetCh !== landed.ch) {
			this.setCursorViaCm(editor, landed.line, targetCh);
		}
		return { line: landed.line, ch: targetCh };
	}

	// A from-a-clean-edge-only scan (always starts at this scoped segment's
	// own start or end, never mid-word — refineWordLanding always hands it a
	// fresh landing position), so unlike vim-support.ts's own w/b/e port
	// (which must resolve from an arbitrary mid-line position, and needs a
	// char-by-char scan for that), this can just take the first/last span
	// directly from the shared word-segmentation.ts module.
	private findWordBoundaryOnLine(lineText: string, forward: boolean, bigWord: boolean, wordEnd: boolean): number {
		const spans = bigWord ? getBigWordSpans(lineText) : getWordSpans(lineText);
		if (forward) {
			const first = spans[0];
			if (!first) return 0; // entirely whitespace — vim's own "empty line is a word" convention
			return wordEnd ? first.to - 1 : first.from;
		}
		const last = spans[spans.length - 1];
		if (!last) return Math.max(0, lineText.length - 1);
		return wordEnd ? last.to - 1 : last.from;
	}

	// Alt-F/Alt-B in plain text (raw table Markdown text in Source Mode is
	// still deliberately untouched here, same as Ctrl-B/F's own goLeft/
	// goRight, which never special-cases Source Mode tables either — Source
	// Mode table rows read as plain text either way). Walks line by line via
	// getWordSpans until a word is found, a Live Preview table row is
	// reached (see landInRowEdgeCellForWord below), or the document's own
	// start/end is reached (a real Emacs buffer would signal "End/Beginning
	// of buffer" and simply not move further — same here, via the early
	// return once there's no further line to try).
	// Multi-cursor-safe: unlike Ctrl-P/N/B/F, this never calls a native CM6
	// command (findWordSpanOnLine is our own plain text search), so every
	// range's own target can be computed directly up front with no "native
	// exec skips the whole table" risk to guard against beforehand — see
	// findWordTargetPlainText below. Still applies this file's established
	// table-boundary policy: a secondary range whose own search would cross
	// into a table that the primary isn't crossing into this step can't
	// coexist with the primary in the same view, and is dropped outright.
	private moveCursorWordPlainText(editor: Editor, forward: boolean) {
		const cm = editor.cm;
		const sel = cm.state.selection;
		const main = sel.main;
		const mainIndex = sel.ranges.indexOf(main);
		const results = sel.ranges.map(range =>
			this.findWordTargetPlainText(editor, editor.offsetToPos(range.head), forward));
		const mainResult = results[mainIndex];

		if (mainResult.kind === 'table') {
			// Primary's own search reaches a table row: hand off entirely to
			// the existing single-cursor entry path below, which already
			// collapses the whole selection down to primary on its own
			// (setCursorViaCm inside landInRowEdgeCellForWord/
			// landInCellSegment) — same as moveCursorUpIntoTable/
			// DownIntoTable's own primary-crosses case, no change needed here.
			this.enterTableWithWordFromPlainText(editor, mainResult.tableLine, forward);
			return;
		}

		let changed = false;
		let newMainIndex = -1;
		const kept: SelectionRange[] = [];
		sel.ranges.forEach((range, i) => {
			const result = results[i];
			const isMain = range === main;
			if (!isMain && result.kind === 'table') {
				// Would cross into a table the primary isn't — dropped.
				changed = true;
				return;
			}
			let keptRange = range;
			if (result.kind === 'found') {
				changed = true;
				keptRange = EditorSelection.cursor(result.pos);
			}
			if (isMain) newMainIndex = kept.length;
			kept.push(keptRange);
		});
		if (!changed) return;
		cm.dispatch({ selection: EditorSelection.create(kept, newMainIndex), userEvent: 'move' });
		if (mainResult.kind === 'found' && mainResult.crossedLines) this.scrollCursorIntoView(editor);
	}

	// Pure (no dispatch) word search for a single range, starting from
	// `from` — the shared target-computation core moveCursorWordPlainText's
	// multi-cursor loop above runs once per range before dispatching
	// anything. Walks line by line via findWordSpanOnLine until a word is
	// found, a Live Preview table row is reached, or the document's own
	// start/end is reached (a real Emacs buffer would signal "End/Beginning
	// of buffer" and simply not move further — same here, via 'noMove').
	private findWordTargetPlainText(editor: Editor, from: { line: number; ch: number }, forward: boolean):
			{ kind: 'noMove' }
			| { kind: 'found'; pos: number; crossedLines: boolean }
			| { kind: 'table'; tableLine: number } {
		let lineNum = from.line;
		let ch = from.ch;
		for (;;) {
			const lineText = editor.getLine(lineNum);
			const span = findWordSpanOnLine(lineText, ch, forward);
			if (span) {
				const targetCh = forward ? span.to : span.from;
				if (lineNum === from.line && targetCh === from.ch) return { kind: 'noMove' };
				return {
					kind: 'found',
					pos: editor.posToOffset({ line: lineNum, ch: targetCh }),
					crossedLines: lineNum !== from.line,
				};
			}
			const nextLine = forward ? lineNum + 1 : lineNum - 1;
			if (nextLine < 0 || nextLine >= editor.lineCount()) return { kind: 'noMove' }; // document edge — stay put
			if (this.isPositionInTable(editor, nextLine, 1)) {
				return { kind: 'table', tableLine: nextLine };
			}
			lineNum = nextLine;
			ch = forward ? 0 : editor.getLine(lineNum).length;
		}
	}

	// Primary's own word-search reached a table row (moveCursorWordPlainText's
	// 'table' case above) — unchanged from the original single-cursor logic.
	private enterTableWithWordFromPlainText(editor: Editor, tableLine: number, forward: boolean) {
		// Reaching a Live Preview table row: enter it the same way
		// crossTableRowForWord's own row-crossing does (leftmost cell
		// forward, rightmost cell backward), then apply the same +1 caret
		// correction moveCursorWordInTable's own crossing already needs
		// (landInRowEdgeCellForWord/refineWordLanding land using vim's
		// block-cursor word-end convention, one char short of where Emacs's
		// own caret should rest — see moveCursorWordInTable's identical
		// comment).
		const landed = this.landInRowEdgeCellForWord(editor, tableLine, forward, false, forward);
		if (landed && forward) {
			const landedLineText = editor.getLine(landed.line);
			const targetCh = Math.min(landed.ch + 1, landedLineText.length);
			if (targetCh !== landed.ch) this.setCursorViaCm(editor, landed.line, targetCh);
		}
		if (landed) this.scrollCursorIntoView(editor);
	}

	// Alt-F/Alt-B inside a Live Preview table cell. First searches the
	// cursor's own <br>-segment, then walks further segments within the SAME
	// cell (walkSegments — mirrors how vim.js's own inner-view line iteration
	// covers in-cell segments for free, since each <br>-segment is its own
	// doc line there); only once the whole cell is exhausted does it cross
	// into the next/prev cell or row via crossTableRowForWord — single
	// cell/row crossing only, matching that function's own documented "no
	// multi-cell count precision" scope (see its own comment).
	// crossTableRowForWord/refineWordLanding land using vim's block-cursor
	// word-end convention (wordEnd -> last char's own index); this caret
	// cursor needs one further to the right, hence the +1 correction applied
	// only on the forward landing.
	// Multi-cursor-safe: this cell's own word search (walkSegments/
	// getInCellLineInfo etc.) is expressed in OUTER raw-line coordinates
	// (shared with Vim's own w/b/e — deliberately left untouched, see
	// exitCellWithWord's own comment), while the actual selection ranges
	// live in the INNER view's own offsets. <br>-segment number and inner
	// sub-line number are always the same count, so findWordTargetInCellForRange
	// bridges the two by walking from the cell's own first segment the same
	// number of segments as a given range's own inner sub-line is from 1 —
	// uniformly for every range, no primary/secondary distinction needed
	// for this part. Falls back to the original single-range implementation
	// (moveCursorWordInTableSingle) when no inner view is available at all.
	private moveCursorWordInTable(editor: Editor, forward: boolean) {
		const cursor = editor.getCursor();
		const lineText = editor.getLine(cursor.line);
		const primarySegInfo = getInCellLineInfo(lineText, cursor.ch);
		if (!primarySegInfo) return;

		const inner = editor.activeCM;
		if (!inner || inner === editor.cm) {
			this.moveCursorWordInTableSingle(editor, forward, cursor, lineText, primarySegInfo);
			return;
		}

		const cellIndex = getCellIndex(lineText, cursor.ch);
		const cellStartCh = getChByCellIndex(lineText, cellIndex);
		const firstSegInfo = getInCellLineInfo(lineText, cellStartCh);
		if (!firstSegInfo) return;

		this.dispatchInCellMotion(
			inner,
			range => this.findWordTargetInCellForRange(inner, range, lineText, firstSegInfo, forward),
			() => this.exitCellWithWord(editor, cellIndex, forward),
		);
	}

	// Original single-range implementation, unchanged — used both as the
	// no-inner-view fallback above and, per range, is what
	// findWordTargetInCellForRange below mirrors (returning a result
	// instead of dispatching, and tracking the inner sub-line number in
	// lockstep with each segment walked).
	private moveCursorWordInTableSingle(
		editor: Editor, forward: boolean, cursor: { line: number; ch: number }, lineText: string, segInfo: InCellLineInfo,
	) {
		let localCh = cursor.ch - segInfo.startOfInCellLine;
		for (;;) {
			const scopeStart = segInfo.startOfInCellLine;
			const scopedText = lineText.slice(scopeStart, segInfo.endOfInCellLine);
			const fromCh = Math.max(0, Math.min(localCh, scopedText.length));
			const span = findWordSpanOnLine(scopedText, fromCh, forward);
			if (span) {
				const targetCh = scopeStart + (forward ? span.to : span.from);
				if (targetCh !== cursor.ch) this.setCursorViaCm(editor, cursor.line, targetCh);
				return;
			}
			const { segInfo: nextSeg, steps } = this.walkSegments(lineText, segInfo, forward, 1);
			if (steps === 0) break; // no further segment in this cell
			segInfo = nextSeg;
			localCh = forward ? 0 : segInfo.endOfInCellLine - segInfo.startOfInCellLine;
		}

		const cellIndex = getCellIndex(lineText, cursor.ch);
		this.exitCellWithWord(editor, cellIndex, forward);
	}

	// Pure (no dispatch) per-range word search within the current cell.
	// Seeds this range's own starting segment purely from its inner
	// sub-line number (not from the primary's own position) — walking
	// (subLineNumber - 1) segments from the cell's first segment — so every
	// range is computed the same uniform way. Converts the eventual OUTER
	// landing ch back to an inner offset via inner.state.doc.line(N), where
	// N is tracked in lockstep with each segment walked during the search.
	private findWordTargetInCellForRange(
		inner: EditorView, range: SelectionRange, lineText: string, firstSegInfo: InCellLineInfo, forward: boolean,
	): { kind: 'exit' } | { kind: 'stay'; pos: number } {
		const startSubLine = inner.state.doc.lineAt(range.head);
		let subLineNumber = startSubLine.number;
		let segInfo = subLineNumber > 1
			? this.walkSegments(lineText, firstSegInfo, true, subLineNumber - 1).segInfo
			: firstSegInfo;
		let localCh = range.head - startSubLine.from;

		for (;;) {
			const scopeStart = segInfo.startOfInCellLine;
			const scopedText = lineText.slice(scopeStart, segInfo.endOfInCellLine);
			const fromCh = Math.max(0, Math.min(localCh, scopedText.length));
			const span = findWordSpanOnLine(scopedText, fromCh, forward);
			if (span) {
				const targetCh = scopeStart + (forward ? span.to : span.from);
				const targetSubLine = inner.state.doc.line(subLineNumber);
				return { kind: 'stay', pos: targetSubLine.from + (targetCh - scopeStart) };
			}
			const { segInfo: nextSeg, steps } = this.walkSegments(lineText, segInfo, forward, 1);
			if (steps === 0) return { kind: 'exit' };
			segInfo = nextSeg;
			subLineNumber += forward ? 1 : -1;
			localCh = forward ? 0 : segInfo.endOfInCellLine - segInfo.startOfInCellLine;
		}
	}

	// Primary's own search exhausted this cell: hand off entirely to the
	// existing single-cursor cross-row/cross-cell logic, which already
	// collapses the whole selection down to primary on its own
	// (setCursorViaCm inside crossTableRowForWord) — same table-boundary
	// policy as everywhere else in this file, no change needed here.
	//
	// crossTableRowForWord/exitTableWithWord are shared with Vim's own
	// w/b/e, and real vim's own word motion treats a blank line as a word
	// in its own right — correct for Vim, so that shared code is
	// deliberately left alone. Real Emacs has no such convention: its own
	// word motion skips blank lines entirely (moveCursorWordPlainText
	// already does this for the all-plain-text case). So when exiting the
	// table lands on a genuinely wordless line — the exact situation where
	// the shared code's own "stop here" fallback kicks in — hand off to
	// moveCursorWordPlainText to keep searching from here, purely as a
	// post-processing step on top of the untouched shared landing (the real
	// cursor is already sitting there; crossTableRowForWord's own
	// setCursorToPrevRow/NextRow dispatch already moved it).
	private exitCellWithWord(editor: Editor, cellIndex: number, forward: boolean) {
		const landed = this.crossTableRowForWord(editor, cellIndex, forward, false, forward, true);
		if (landed && forward) {
			const landedLineText = editor.getLine(landed.line);
			const targetCh = Math.min(landed.ch + 1, landedLineText.length);
			if (targetCh !== landed.ch) this.setCursorViaCm(editor, landed.line, targetCh);
		}
		if (landed && !this.isPositionInTable(editor, landed.line, 1)
				&& getWordSpans(editor.getLine(landed.line)).length === 0) {
			this.moveCursorWordPlainText(editor, forward);
		}
	}

	// Shared by crossTableRowForCell and enterTableAtLine: given a target row
	// already known to exist, lands on the specified cell's <br>-segment at
	// segmentOffset steps in from the entry edge (first segment if forward, last
	// segment if backward; segmentOffset=0 is that edge segment itself — the
	// single-row-crossing/entry case). A segmentOffset > 0 is only reached via
	// crossTableRowForCell's multi-row walk, when a single row-boundary jump
	// doesn't consume the whole repeat count. cellIndex is clamped to the row's
	// rightmost cell — the caller may be remembering a wider goal cell index from
	// a table with more columns, which this row doesn't have; clamping only
	// affects this landing, not whatever goal value the caller keeps.
	private landInCellSegment(editor: Editor, targetLine: number, cellIndex: number, forward: boolean, segmentOffset: number, goalCh: number, allowPastLastChar = false): { line: number; ch: number } | null {
		const lineText = editor.getLine(targetLine);
		const clampedCellIndex = Math.min(cellIndex, getRightmostCellIndex(lineText));
		const cellStartCh = getChByCellIndex(lineText, clampedCellIndex);
		if (cellStartCh === -1) return null;

		// cellStartCh already lands in the cell's first <br>-segment.
		let segInfo = getInCellLineInfo(lineText, cellStartCh);
		if (!segInfo) return null;
		// Landing backward (up) starts from the LAST segment instead of the first —
		// reaching it always means walking *toward* increasing segment indices
		// (true), regardless of the outer crossing's own direction. (Bug fixed
		// here: this previously passed `forward` itself, which is false for a
		// backward landing — walking "backward" from the already-first segment
		// is a no-op, so it silently stayed on the first segment instead of the last.)
		if (!forward) {
			segInfo = this.walkSegments(lineText, segInfo, true, Infinity).segInfo;
		}
		// Walk segmentOffset further steps toward the opposite edge.
		segInfo = this.walkSegments(lineText, segInfo, forward, segmentOffset).segInfo;

		// Same normal-mode "can't rest past last char" clamp as vim-support.ts's
		// maxNormalModeCh — this position is read back as vim's next head once
		// focus moves to the new inner view, so it must already be vim-legal.
		// Skipped when allowPastLastChar is set (jumpToBufferEdge's own BOTTOM
		// case): real Emacs has no such restriction, and clamping there landed
		// one character short of the cell's actual content end.
		const segLen = segInfo.endOfInCellLine - segInfo.startOfInCellLine;
		const maxOffset = allowPastLastChar ? segLen : Math.max(0, segLen - 1);
		const targetCh = segInfo.startOfInCellLine + Math.min(goalCh, maxOffset);
		this.setCursorViaCm(editor, targetLine, targetCh);
		// Re-reads the logical cursor rather than closing over targetCh —
		// callers like crossTableRowForWord synchronously refine this rough
		// segment-edge landing to the real word boundary (refineWordLanding)
		// immediately after this function returns, well before nudgeInnerViewVisible's
		// two frames elapse; re-dispatching the stale targetCh here would
		// silently stomp that refinement back to the raw segment edge.
		this.nudgeInnerViewVisible(editor);
		return { line: targetLine, ch: targetCh };
	}

	// Walks from segInfo toward the next segment (forward) or previous segment
	// (backward) up to maxSteps times, stopping early if there's no further
	// segment. Returns the resulting segment and how many steps were actually
	// taken (steps < maxSteps only when it ran out of segments).
	private walkSegments(lineText: string, segInfo: InCellLineInfo, forward: boolean, maxSteps: number): { segInfo: InCellLineInfo; steps: number } {
		let current = segInfo;
		let steps = 0;
		while (steps < maxSteps) {
			if (forward) {
				if (current.lineType === 'last' || current.lineType === 'single') break;
				const brLen = lineText.slice(current.endOfInCellLine).match(/^<[bB][rR]>/)?.[0].length ?? 0;
				if (brLen === 0) break;
				const next = getInCellLineInfo(lineText, current.endOfInCellLine + brLen);
				if (!next) break;
				current = next;
			} else {
				if (current.lineType === 'first' || current.lineType === 'single') break;
				const prev = getInCellLineInfo(lineText, current.startOfInCellLine - 1);
				if (!prev) break;
				current = prev;
			}
			steps++;
		}
		return { segInfo: current, steps };
	}

	// Total <br>-segment count of the given cell (clamped to the row's rightmost
	// cell, matching landInCellSegment's own clamping) — used by
	// crossTableRowForCell's multi-row walk to know how much of the remaining
	// overshoot each row's cell can consume.
	private countCellSegments(lineText: string, cellIndex: number): number {
		const clampedCellIndex = Math.min(cellIndex, getRightmostCellIndex(lineText));
		const cellStartCh = getChByCellIndex(lineText, clampedCellIndex);
		if (cellStartCh === -1) return 0;
		const segInfo = getInCellLineInfo(lineText, cellStartCh);
		if (!segInfo) return 0;
		return 1 + this.walkSegments(lineText, segInfo, true, Infinity).steps;
	}

}
