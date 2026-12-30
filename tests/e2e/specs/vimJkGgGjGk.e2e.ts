import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'
import { openFixtureAndGetContentStart, enableVimMode, disableVimMode, waitForInTableCell } from '../helpers'

// Priority-1 Vim motion coverage: j/k, gj/gk, gg/G, $ sticky goal — all scoped
// to table-crossing/table-cell behavior, since outside tables these are
// vanilla codemirror-vim, unmodified. Existing unit tests for these
// (vimMoveByLinesInCell.test.ts, vimMoveByDisplayLinesInCell.test.ts, etc.)
// mock CM6 entirely; this suite is the first REAL-Obsidian coverage —
// catching things a mock can't: real table-widget rendering, real
// goal-column pixel math, real async table-entry timing.
//
// A real production gotcha hit while writing this suite (2026-10-22, not
// kept as its own test): every table here needs a blank line before it.
// Obsidian's Live Preview table widget does not render without one when
// the preceding line is plain text (or even a heading) directly above with
// no blank line — confirmed by querying for `.cm-table-widget` elements in
// the DOM. Skipping that blank line looks like "vim's own `j` can't enter a
// table at all" (zero movement, repeatable, not a timing issue — tried
// longer pauses and repeated presses) when it's actually "there's no table
// to enter in the first place." Every fixture in this suite keeps that
// blank line deliberately.
describe('Vim motions: j/k, gj/gk, gg/G, $ sticky (table-crossing)', function () {
	after(disableVimMode) // restore the vault's default Vim-mode-off state for whatever runs next

	function getState() {
		return browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const editor = view.editor as any
			return {
				cursor: view.editor.getCursor(),
				inTableCell: editor.inTableCell as boolean,
				line: view.editor.getLine(view.editor.getCursor().line),
			}
		})
	}

	async function setCursorOnExactLine(exact: string, ch: number) {
		await browser.executeObsidian(({ app, obsidian }, exact2, ch2) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			for (let i = 0; i < view.editor.lineCount(); i++) {
				if (view.editor.getLine(i).trim() === exact2) {
					view.editor.setCursor({ line: i, ch: ch2 })
					return
				}
			}
			throw new Error(`line "${exact2}" not found`)
		}, exact, ch)
	}

	it('(1) j crosses outer -> table header row -> data row -> outer, preserving column', async function () {
		await enableVimMode()
		await openFixtureAndGetContentStart('VimJkGgGjGk.md')
		await setCursorOnExactLine('alpha bravo charlie', 6)
		// Captured live rather than hardcoded: Obsidian's own table auto-
		// formatter can rewrite this fixture's column padding on disk the
		// first time its table is rendered/touched, shifting raw ch offsets
		// — confirmed live (the same table read back with different padding
		// across separate fresh-file-open runs in this same suite). Cell
		// *content* equality (.toContain) and "did the column survive the
		// round trip" (compared against this starting value) are the only
		// padding-independent things worth asserting here.
		const startCh = (await getState()).cursor.ch

		await browser.keys(['j']) // skip the blank line before the table
		await browser.pause(250)
		await browser.keys(['j']) // enter the table's header row
		// Table-entry assertion race, same class already documented for
		// setMarkPageUpDown.e2e.ts/addCursorAboveBelow.e2e.ts: a fixed pause
		// here was flaky under the full suite's own load (cell-focus
		// reconciliation not always settling within it) — poll instead.
		await waitForInTableCell(true, 3000)
		let state = await getState()
		await expect(state.inTableCell).toBe(true)
		await expect(state.line).toContain('short')

		await browser.keys(['j']) // cross to the data row
		await browser.pause(300)
		state = await getState()
		await expect(state.inTableCell).toBe(true)
		await expect(state.line).toContain('one')

		await browser.keys(['j']) // exit below, onto the blank line
		await browser.pause(300)
		await browser.keys(['j']) // onto the trailing plain-text line
		await browser.pause(300)
		state = await getState()
		await expect(state.inTableCell).toBe(false)
		await expect(state.line).toBe('delta echo foxtrot')
		// Previously flaky under the full suite (2026-10-23): this assertion
		// used to read ch 4 (the clamped end of "short", the header cell's
		// own content) instead of startCh, deterministically, only when this
		// spec ran as part of the full suite. Root cause was an async race in
		// scheduleTableEntry's deferred resync (setTimeout+RAF) losing to the
		// very next keystroke under the suite's accumulated load, not a
		// cross-spec state leak as first suspected — see
		// project_vim_e2e_cross_spec_column_leak in the assistant's own
		// memory. Fixed by making table entry's resync synchronous.
		await expect(state.cursor.ch).toBe(startCh) // original column preserved throughout
	})

	it('(2) gj/gk move through a cell\'s own real <br>-separated sub-lines, then cross the row boundary', async function () {
		await enableVimMode()
		await openFixtureAndGetContentStart('VimJkGgGjGk.md')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			for (let i = 0; i < view.editor.lineCount(); i++) {
				if (view.editor.getLine(i).includes('alpha<br>bravo')) {
					const ch = view.editor.getLine(i).indexOf('alpha') + 2
					view.editor.setCursor({ line: i, ch })
					return
				}
			}
			throw new Error('cell not found')
		})
		await waitForInTableCell(true, 3000)

		await browser.keys(['g', 'j'])
		await browser.pause(250)
		let state = await getState()
		await expect(state.line).toContain('bravo charlie')

		await browser.keys(['g', 'j'])
		await browser.pause(250)
		state = await getState()
		await expect(state.line).toContain('delta echo')

		await browser.keys(['g', 'k'])
		await browser.pause(250)
		await browser.keys(['g', 'k'])
		await browser.pause(250)
		state = await getState()
		await expect(state.inTableCell).toBe(true)
		await expect(state.line).toContain('alpha')

		// One more gk from the cell's own first sub-line crosses the row
		// boundary, landing in the row above (same convention as plain k).
		await browser.keys(['g', 'k'])
		await browser.pause(300)
		state = await getState()
		await expect(state.line).toBe('| long | b |')
	})

	it('(3) gg/G reach the real document start/end', async function () {
		await enableVimMode()
		await openFixtureAndGetContentStart('VimJkGgGjGk.md')
		await setCursorOnExactLine('line two', 3)

		await browser.keys(['g', 'g'])
		await browser.pause(200)
		let state = await getState()
		await expect(state.cursor.line).toBe(0)

		await browser.keys(['G'])
		await browser.pause(200)
		state = await getState()
		const lastLine = await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return view.editor.lastLine()
		})
		await expect(state.cursor.line).toBe(lastLine)
	})

	it('(4) $ sticky goal survives a j crossing a table row, landing at each cell\'s own end', async function () {
		await enableVimMode()
		await openFixtureAndGetContentStart('VimJkGgGjGk.md')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			for (let i = 0; i < view.editor.lineCount(); i++) {
				if (view.editor.getLine(i).includes('short')) {
					view.editor.setCursor({ line: i, ch: 2 })
					return
				}
			}
			throw new Error('not found')
		})
		await waitForInTableCell(true, 3000)

		await browser.keys(['$'])
		await browser.pause(150)
		let state = await getState()
		await expect(state.line).toContain('short')
		// End of the "short" cell's own content — padding-independent:
		// wherever "short" actually sits in the (possibly auto-formatted)
		// line, $ should land right after it.
		await expect(state.cursor.ch).toBe(state.line.indexOf('short') + 'short'.length - 1)

		await browser.keys(['j'])
		await browser.pause(300)
		state = await getState()
		await expect(state.inTableCell).toBe(true)
		await expect(state.line).toContain('one')
		// Sticky goal carried the "this cell's own end" intent forward across
		// the row crossing, landing at the end of "one" (not "short"'s own
		// raw ch, and not clamped to column 1's width from the row above).
		await expect(state.cursor.ch).toBe(state.line.indexOf('one') + 'one'.length - 1)
	})

	it('(5) $ sticky goal entering a table FROM PLAIN TEXT lands in the rightmost cell and stays there', async function () {
		// Regression test for a real bug (found 2026-11-18, reported from
		// actual use): entering a table from plain text via a sticky `$`
		// goal flashed into the correct rightmost cell for one tick, then
		// immediately bounced back out to the pre-entry line. Root cause:
		// scheduleTableEntry runs synchronously (since 8d2666c, 2026-10-23)
		// and already moves the real cursor correctly before this motion
		// function returns -- but moveByLines used to return a stale "stay
		// put" placeholder regardless, and vim.js's own post-motion handling
		// then re-applied THAT placeholder via its own cm.setCursor call,
		// using the OUTER view's still-sticky (Infinity) vim.lastHPos left
		// over from `$`, undoing the correct landing. Test (4) above doesn't
		// catch this -- it starts already inside the table (row-crossing),
		// never exercising the plain-text ENTRY path this bug lives in.
		// Uses the fixture's own Scenario 4 (a table at the very end of the
		// document), confirmed live to reproduce the bug equally for a
		// non-EOF table (Scenario 1's) -- EOF-adjacency isn't the trigger,
		// the sticky goal is.
		await enableVimMode()
		await openFixtureAndGetContentStart('VimJkGgGjGk.md')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			for (let i = 0; i < view.editor.lineCount(); i++) {
				if (view.editor.getLine(i).trim() === 'short' && view.editor.getLine(i + 2)?.includes('aa')) {
					view.editor.setCursor({ line: i, ch: 2 })
					return
				}
			}
			throw new Error('Scenario 4 "short" line not found')
		})

		await browser.keys(['$'])
		await browser.pause(150)
		await browser.keys(['j']) // skip the blank line before the table
		await browser.pause(250)
		await browser.keys(['j']) // enter the table -- the interesting one
		await waitForInTableCell(true, 3000)

		// Settle, then re-check after a further pause: the original bug's
		// own bounce-back happened within ~30-60ms of landing, so a single
		// immediate check right after waitForInTableCell resolves could
		// still pass by catching the transient "flash" before it reverted.
		await browser.pause(300)
		const state = await getState()
		await expect(state.inTableCell).toBe(true)
		await expect(state.line).toContain('cc')
		// Rightmost cell ("cc"), not the leftmost ("aa") fallback used for a
		// fresh entry with no sticky goal.
		await expect(state.cursor.ch).toBe(state.line.indexOf('cc') + 'cc'.length - 1)
	})
})
