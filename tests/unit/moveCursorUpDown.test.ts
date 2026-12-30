import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@codemirror/language', () => ({
	syntaxTree: vi.fn(),
}))

import UniversalCursorHotkeysPlugin from '../../src/main.ts'

// moveCursorUp and moveCursorDown — callout/blockquote entry in Live Preview mode.
//
// goUp/goDown skip over collapsed callout/blockquote widgets entirely.
// setCursor is used instead to expand the widget and place the cursor inside.
//
// moveCursorDown: detects callout headers via regex on the next line's text.
//   Plain blockquotes ("> text") are handled by goDown without special treatment.
// moveCursorUp: detects quote context via isLineInQuote (syntax tree) on the prev line.
//   Precondition: current line must be empty/whitespace-only.

function makePlugin() {
	const plugin: any = Object.create(UniversalCursorHotkeysPlugin.prototype)
	// getFirstBodyLine (called unconditionally by moveCursorUpImpl) checks
	// for an active MarkdownView first; none of this file's scenarios are
	// about frontmatter detection, so reporting "no view" here is enough
	// to fall through to its no-frontmatter default (see the cm.state.field
	// mock in makeEditor below for the rest of that fallthrough).
	plugin.app = { workspace: { getActiveViewOfType: vi.fn().mockReturnValue(null) } }
	plugin.isLivePreviewMode    = vi.fn().mockReturnValue(true)
	plugin.isPositionInTable    = vi.fn().mockReturnValue(false)
	plugin.moveCursorUpInTable  = vi.fn()
	plugin.moveCursorUpIntoTable   = vi.fn()
	plugin.moveCursorDownInTable   = vi.fn()
	plugin.moveCursorDownIntoTable = vi.fn()
	plugin.setCursorViaCm       = vi.fn()
	return plugin
}

function makeEditor(lines: string[], line: number, ch: number) {
	const setCursor = vi.fn()
	const exec      = vi.fn()
	return {
		editor: {
			getCursor: vi.fn().mockReturnValue({ line, ch }),
			getLine:   vi.fn((l: number) => lines[l] ?? ''),
			lineCount: vi.fn().mockReturnValue(lines.length),
			setCursor,
			exec,
			// posToOffset is only reached when cursor.line === firstBodyLine
			// (the "cursor already on the first body line" goal-column-
			// preservation branch) -- a plain stub is enough since this
			// file's scenarios aren't testing that preservation itself.
			posToOffset: vi.fn().mockReturnValue(0),
			// Single-range selection: reconcileSecondaryRangesAfterTableCrossing/
			// dropSecondariesAboutToCrossTableBoundary (called by
			// moveCursorUp/Down's own wrappers) short-circuit on
			// ranges.length <= 1, so this file's single-cursor scenarios never
			// touch anything beyond this array's length.
			// field() backs getFirstBodyLine's no-MarkdownView fallthrough
			// (editorLivePreviewField lookup) -- undefined here means "not
			// a live-preview CM6 field in this fixture," which correctly
			// short-circuits getFirstBodyLine to its no-frontmatter 0.
			// coordsAtPos returning null short-circuits the goal-column
			// preservation's own `if (beforeCoords)` branch below it.
			cm: {
				state: { selection: { ranges: [{ head: 0 }] }, field: vi.fn().mockReturnValue(undefined) },
				coordsAtPos: vi.fn().mockReturnValue(null),
			},
		},
		setCursor,
		exec,
	}
}


// ===========================================================================
// moveCursorDown — callout entry (Ctrl-N)
// ===========================================================================

describe('moveCursorDown — callout entry', () => {
	let plugin: any

	beforeEach(() => {
		plugin = makePlugin()
	})

	const calloutHeaders: [string, string][] = [
		['> [!info]',         '> [!info] — bare type'],
		['> [!note] Title',   '> [!note] Title'],
		['> [!warning]+',     '> [!warning]+ — with + modifier'],
		['> [!tip]+ Note',    '> [!tip]+ Note'],
		['> [!danger]-',      '> [!danger]- — with - modifier'],
		['  > [!info]',       '  > [!info] — indented'],
	]

	for (const [header, desc] of calloutHeaders) {
		it(`setCursor when next line is ${desc}`, () => {
			const lines = ['some text', header]
			const { editor, setCursor, exec } = makeEditor(lines, 0, 4)
			plugin.moveCursorDown(editor)
			expect(setCursor).toHaveBeenCalledWith({ line: 1, ch: Math.min(4, header.length) })
			expect(exec).not.toHaveBeenCalled()
		})
	}

	it('ch clamped to next line length when cursor ch exceeds it', () => {
		const lines = ['very long line text here', '> [!note]']
		const { editor, setCursor } = makeEditor(lines, 0, 20)
		plugin.moveCursorDown(editor)
		// '> [!note]' is 9 chars; ch=20 is clamped to 9
		expect(setCursor).toHaveBeenCalledWith({ line: 1, ch: 9 })
	})

	it('exec goDown when next line is plain blockquote (not callout)', () => {
		const lines = ['some text', '> plain blockquote']
		const { editor, setCursor, exec } = makeEditor(lines, 0, 4)
		plugin.moveCursorDown(editor)
		expect(exec).toHaveBeenCalledWith('goDown')
		expect(setCursor).not.toHaveBeenCalled()
	})

	it('exec goDown when next line is regular text', () => {
		const lines = ['some text', 'regular text']
		const { editor, setCursor, exec } = makeEditor(lines, 0, 4)
		plugin.moveCursorDown(editor)
		expect(exec).toHaveBeenCalledWith('goDown')
		expect(setCursor).not.toHaveBeenCalled()
	})

	it('exec goDown when next line does not exist (last line)', () => {
		const lines = ['only line']
		const { editor, setCursor, exec } = makeEditor(lines, 0, 4)
		plugin.moveCursorDown(editor)
		expect(exec).toHaveBeenCalledWith('goDown')
		expect(setCursor).not.toHaveBeenCalled()
	})

	it('exec goDown when [!] has empty type name (not a valid callout)', () => {
		const lines = ['some text', '> [!] text']
		const { editor, setCursor, exec } = makeEditor(lines, 0, 4)
		plugin.moveCursorDown(editor)
		expect(exec).toHaveBeenCalledWith('goDown')
		expect(setCursor).not.toHaveBeenCalled()
	})

	it('exec goDown in non-LP mode', () => {
		plugin.isLivePreviewMode = vi.fn().mockReturnValue(false)
		const lines = ['some text', '> [!info] callout']
		const { editor, setCursor, exec } = makeEditor(lines, 0, 4)
		plugin.moveCursorDown(editor)
		expect(exec).toHaveBeenCalledWith('goDown')
		expect(setCursor).not.toHaveBeenCalled()
	})
})


// ===========================================================================
// moveCursorUp — callout/blockquote entry (Ctrl-P)
// ===========================================================================

describe('moveCursorUp — callout entry', () => {
	let plugin: any

	beforeEach(() => {
		plugin = makePlugin()
		plugin.isLineInQuote = vi.fn()
	})

	it('setCursor to prev line when current line is empty and prev is in quote', () => {
		const lines = ['> [!info] callout', '']
		const { editor, setCursor, exec } = makeEditor(lines, 1, 0)
		// A blank line is never itself "in quote" — only line 0 (the callout) is.
		plugin.isLineInQuote.mockImplementation((_e: unknown, line: number) => line === 0)
		plugin.moveCursorUp(editor)
		expect(setCursor).toHaveBeenCalledWith({ line: 0, ch: 0 })
		expect(exec).not.toHaveBeenCalled()
	})

	it('setCursor to prev line when current line is whitespace-only', () => {
		const lines = ['> blockquote', '   ']
		const { editor, setCursor, exec } = makeEditor(lines, 1, 0)
		plugin.isLineInQuote.mockImplementation((_e: unknown, line: number) => line === 0)
		plugin.moveCursorUp(editor)
		expect(setCursor).toHaveBeenCalledWith({ line: 0, ch: 0 })
		expect(exec).not.toHaveBeenCalled()
	})

	it('ch clamped to prev line length when cursor ch exceeds it', () => {
		// prev line '> short' = 7 chars; cursor ch=10 is clamped to 7
		const lines = ['> short', '']
		const { editor, setCursor } = makeEditor(lines, 1, 10)
		plugin.isLineInQuote.mockImplementation((_e: unknown, line: number) => line === 0)
		plugin.moveCursorUp(editor)
		expect(setCursor).toHaveBeenCalledWith({ line: 0, ch: 7 })
	})

	it('setCursor to prev line when current line starts a new block (no blank line needed) and prev is in quote — the live-confirmed gap vs. the physical ↑ key: list markers, ordered lists, checkboxes, headings, and fenced code blocks all end a blockquote/callout per CommonMark\'s laziness rules without a blank line, so the syntax tree no longer marks the current line as in-quote even though it is non-empty', () => {
		const lines = ['> [!info] callout', '- list item right after, no blank line']
		const { editor, setCursor, exec } = makeEditor(lines, 1, 4)
		// Only line 0 (the callout) is in-quote; line 1 (the list item) is not,
		// despite being non-empty — this is exactly the case the old
		// "current line must be blank" precondition missed.
		plugin.isLineInQuote.mockImplementation((_e: unknown, line: number) => line === 0)
		plugin.moveCursorUp(editor)
		expect(setCursor).toHaveBeenCalledWith({ line: 0, ch: Math.min(4, '> [!info] callout'.length) })
		expect(exec).not.toHaveBeenCalled()
	})

	it('exec goUp when current line is a non-blank lazy continuation still inside the quote (no entry — control case, must not regress)', () => {
		const lines = ['> [!info] callout', 'some text']
		const { editor, setCursor, exec } = makeEditor(lines, 1, 4)
		// Both lines are in-quote here — line 1 is a lazy continuation
		// (no blank line, no `>`, but still part of the same block).
		plugin.isLineInQuote.mockReturnValue(true)
		plugin.moveCursorUp(editor)
		expect(exec).toHaveBeenCalledWith('goUp')
		expect(setCursor).not.toHaveBeenCalled()
	})

	it('exec goUp when prev line is not in quote', () => {
		const lines = ['regular text', '']
		const { editor, setCursor, exec } = makeEditor(lines, 1, 0)
		plugin.isLineInQuote.mockReturnValue(false)
		plugin.moveCursorUp(editor)
		expect(exec).toHaveBeenCalledWith('goUp')
		expect(setCursor).not.toHaveBeenCalled()
	})

	it('exec goUp when cursor.line === 0', () => {
		const lines = ['']
		const { editor, setCursor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorUp(editor)
		expect(exec).toHaveBeenCalledWith('goUp')
		expect(setCursor).not.toHaveBeenCalled()
	})

	it('exec goUp in non-LP mode', () => {
		plugin.isLivePreviewMode = vi.fn().mockReturnValue(false)
		const lines = ['> [!info] callout', '']
		const { editor, setCursor, exec } = makeEditor(lines, 1, 0)
		plugin.isLineInQuote.mockReturnValue(true)
		plugin.moveCursorUp(editor)
		expect(exec).toHaveBeenCalledWith('goUp')
		expect(setCursor).not.toHaveBeenCalled()
	})
})


// ===========================================================================
// moveCursorDown — image/embed entry (Ctrl-N)
// ===========================================================================

describe('moveCursorDown — image/embed entry', () => {
	let plugin: any

	beforeEach(() => {
		plugin = makePlugin()
	})

	const imageCases: [string, string][] = [
		['![[note]]',       'Obsidian embed'],
		['![[image.png]]',  'Obsidian image embed'],
		['![alt](url)',     'Markdown image'],
		['![](url)',        'Markdown image no alt'],
	]

	for (const [line, desc] of imageCases) {
		it(`calls setCursorViaCm when next line is ${desc}`, () => {
			const lines = ['text above', line]
			const { editor, exec } = makeEditor(lines, 0, 0)
			plugin.moveCursorDown(editor)
			expect(plugin.setCursorViaCm).toHaveBeenCalledWith(editor, 1, 0)
			expect(exec).not.toHaveBeenCalled()
		})
	}

	it('falls through to goDown when next line has leading whitespace "  ![[...]]"', () => {
		const lines = ['text above', '  ![[note]]']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorDown(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goDown')
	})

	it('falls through to goDown when next line is plain text', () => {
		const lines = ['text above', 'plain text']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorDown(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goDown')
	})

	it('falls through to goDown in source mode', () => {
		plugin.isLivePreviewMode.mockReturnValue(false)
		const lines = ['text above', '![[note]]']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorDown(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goDown')
	})

	it('falls through to goDown when cursor is on the last line', () => {
		const lines = ['only line']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorDown(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goDown')
	})
})


// ===========================================================================
// moveCursorUp — image/embed entry (Ctrl-P)
// ===========================================================================

describe('moveCursorUp — image/embed entry', () => {
	let plugin: any

	beforeEach(() => {
		plugin = makePlugin()
		plugin.isLineInQuote = vi.fn().mockReturnValue(false)
	})

	const imageCases: [string, string][] = [
		['![[note]]',       'Obsidian embed'],
		['![[image.png]]',  'Obsidian image embed'],
		['![alt](url)',     'Markdown image'],
		['![](url)',        'Markdown image no alt'],
	]

	for (const [line, desc] of imageCases) {
		it(`calls setCursorViaCm when previous line is ${desc}`, () => {
			const lines = [line, 'text below']
			const { editor, exec } = makeEditor(lines, 1, 0)
			plugin.moveCursorUp(editor)
			expect(plugin.setCursorViaCm).toHaveBeenCalledWith(editor, 0, 0)
			expect(exec).not.toHaveBeenCalled()
		})
	}

	it('falls through to goUp when previous line has leading whitespace "  ![[...]]"', () => {
		const lines = ['  ![[note]]', 'text below']
		const { editor, exec } = makeEditor(lines, 1, 0)
		plugin.moveCursorUp(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goUp')
	})

	it('falls through to goUp when previous line is plain text', () => {
		const lines = ['plain text', 'text below']
		const { editor, exec } = makeEditor(lines, 1, 0)
		plugin.moveCursorUp(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goUp')
	})

	it('falls through to goUp in source mode', () => {
		plugin.isLivePreviewMode.mockReturnValue(false)
		const lines = ['![[note]]', 'text below']
		const { editor, exec } = makeEditor(lines, 1, 0)
		plugin.moveCursorUp(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goUp')
	})

	it('falls through to goUp when cursor is on line 0', () => {
		const lines = ['![[note]]']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorUp(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goUp')
	})
})


// ===========================================================================
// moveCursorDown — thematic break entry (Ctrl-N)
// ===========================================================================

describe('moveCursorDown — thematic break entry', () => {
	let plugin: any

	beforeEach(() => {
		plugin = makePlugin()
	})

	const thematicBreakCases: [string, string][] = [
		['---',    '--- (hyphen)'],
		['***',    '*** (asterisk)'],
		['___',    '___ (underscore)'],
		['----',   '---- (4 hyphens)'],
		['---   ', '--- with trailing spaces'],
	]

	for (const [line, desc] of thematicBreakCases) {
		it(`calls setCursorViaCm when next line is thematic break ${desc}`, () => {
			const lines = ['text above', line]
			const { editor, exec } = makeEditor(lines, 0, 0)
			plugin.moveCursorDown(editor)
			expect(plugin.setCursorViaCm).toHaveBeenCalledWith(editor, 1, 0)
			expect(exec).not.toHaveBeenCalled()
		})
	}

	it('falls through to goDown when next line is plain text', () => {
		const lines = ['text above', 'plain text']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorDown(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goDown')
	})

	it('falls through to goDown in source mode', () => {
		plugin.isLivePreviewMode.mockReturnValue(false)
		const lines = ['text above', '---']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorDown(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goDown')
	})

	it('falls through to goDown when cursor is on the last line', () => {
		const lines = ['only line']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorDown(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goDown')
	})
})


// ===========================================================================
// moveCursorUp — thematic break entry (Ctrl-P)
// ===========================================================================

describe('moveCursorUp — thematic break entry', () => {
	let plugin: any

	beforeEach(() => {
		plugin = makePlugin()
		plugin.isLineInQuote = vi.fn().mockReturnValue(false)
	})

	const thematicBreakCases: [string, string][] = [
		['---',    '--- (hyphen)'],
		['***',    '*** (asterisk)'],
		['___',    '___ (underscore)'],
		['----',   '---- (4 hyphens)'],
		['---   ', '--- with trailing spaces'],
	]

	for (const [line, desc] of thematicBreakCases) {
		it(`calls setCursorViaCm when previous line is thematic break ${desc}`, () => {
			const lines = [line, 'text below']
			const { editor, exec } = makeEditor(lines, 1, 0)
			plugin.moveCursorUp(editor)
			expect(plugin.setCursorViaCm).toHaveBeenCalledWith(editor, 0, 0)
			expect(exec).not.toHaveBeenCalled()
		})
	}

	it('falls through to goUp when previous line is plain text', () => {
		const lines = ['plain text', 'text below']
		const { editor, exec } = makeEditor(lines, 1, 0)
		plugin.moveCursorUp(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goUp')
	})

	it('falls through to goUp in source mode', () => {
		plugin.isLivePreviewMode.mockReturnValue(false)
		const lines = ['---', 'text below']
		const { editor, exec } = makeEditor(lines, 1, 0)
		plugin.moveCursorUp(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goUp')
	})

	it('falls through to goUp when cursor is on line 0', () => {
		const lines = ['---']
		const { editor, exec } = makeEditor(lines, 0, 0)
		plugin.moveCursorUp(editor)
		expect(plugin.setCursorViaCm).not.toHaveBeenCalled()
		expect(exec).toHaveBeenCalledWith('goUp')
	})
})
