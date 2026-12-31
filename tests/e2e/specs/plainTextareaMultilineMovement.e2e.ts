import { browser, expect } from '@wdio/globals'
import { describe, it, after, before } from 'mocha'

// Home/End/Ctrl-N/P/Ctrl-K inside a generic plainTextarea (any third-
// party plugin's own <textarea>, tested here directly against a bare
// <textarea> injected into document.body -- the plainTextarea surface
// detector only checks el.tagName === 'TEXTAREA' via activeElement, so
// it doesn't need a real Obsidian view/leaf around it at all, and a
// bare injected element is a more faithful stand-in for an arbitrary
// unknown plugin's own widget than reusing Excalidraw's for this).
//
// LOGICAL (\n-delimited) lines only, by design -- see
// plainTextareaLineBounds' own comment in src/main.ts. Visual-line-
// wrap-awareness (matching exactly how a real wrapped <textarea> Home/
// End/Up/Down behaves) is a deferred follow-up, not attempted here.
describe('plainTextarea: Home/End/Ctrl-N/P/Ctrl-K respect logical (\\n) line boundaries', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-home', [{ modifiers: ['Ctrl'], key: 'A' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-end', [{ modifiers: ['Ctrl'], key: 'E' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-up', [{ modifiers: ['Ctrl'], key: 'P' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-down', [{ modifiers: ['Ctrl'], key: 'N' }])
			hm.setHotkeys('universal-cursor-hotkeys:set-mark', [{ modifiers: ['Ctrl'], key: ' ' }])
			hm.setHotkeys('universal-cursor-hotkeys:kill-line', [{ modifiers: ['Ctrl'], key: 'K' }])
			hm.setHotkeys('universal-cursor-hotkeys:yank', [{ modifiers: ['Ctrl'], key: 'Y' }])
			hm.bake()
		})
	})

	after(async function () {
		await browser.executeObsidian(({ app }) => {
			document.getElementById('uch-diag-textarea')?.remove()
			// Test (4) leaves markActive=true (Set-mark armed) with no
			// real leaf-change/mousedown ever happening afterward on this
			// bare injected element to clear it -- confirmed live this
			// leaked into plainInputCommands.e2e.ts (the next spec in the
			// bundled array) and silently turned its own Ctrl-A/Ctrl-F
			// into selection-extending moves. Clean up explicitly rather
			// than relying on whatever runs next to defend itself.
			;(app as any).plugins.plugins['universal-cursor-hotkeys'].markActive = false
			// Test (7) leaves isKillChaining=true after its last Ctrl-K --
			// same cross-spec-leak shape as markActive above, confirmed live
			// the same way (an unreset chaining flag would silently append
			// whatever the NEXT spec's own first kill does onto this one's
			// leftover kill-cache entry instead of starting fresh).
			;(app as any).plugins.plugins['universal-cursor-hotkeys'].isKillChaining = false
		})
	})

	async function injectTextarea(value: string) {
		await browser.executeObsidian(({ app }, value2) => {
			document.getElementById('uch-diag-textarea')?.remove()
			const el = document.createElement('textarea')
			el.id = 'uch-diag-textarea'
			el.value = value2
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(0, 0)
			// Each call starts a fresh, unrelated scenario -- break any
			// Kill Line chain a PREVIOUS test's own last Ctrl-K left armed,
			// same leak-prevention rationale as the after() hook's own
			// isKillChaining/markActive resets above (a real native widget
			// would have broken the chain itself via some intervening
			// focus/caret-move action; this bare injected element has none).
			;(app as any).plugins.plugins['universal-cursor-hotkeys'].isKillChaining = false
		}, value)
		await browser.pause(100)
	}

	function selection() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-textarea') as HTMLTextAreaElement
			return { start: el.selectionStart, end: el.selectionEnd }
		})
	}

	function setCaret(offset: number) {
		return browser.executeObsidian(({ }, off) => {
			const el = document.getElementById('uch-diag-textarea') as HTMLTextAreaElement
			el.setSelectionRange(off, off)
		}, offset)
	}

	it('(1) Ctrl-A/E jump to the current logical line\'s own start/end, not the whole value\'s', async function () {
		const value = 'alpha bravo\ncharlie delta\necho foxtrot'
		await injectTextarea(value)
		await setCaret(value.indexOf('delta')) // middle of line 2

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-home')
		await expect(await selection()).toEqual({ start: value.indexOf('charlie'), end: value.indexOf('charlie') })

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-end')
		await expect(await selection()).toEqual({ start: value.indexOf('\necho'), end: value.indexOf('\necho') })
	})

	it('(2) Ctrl-N/P move down/up a logical line, clamping to a shorter line\'s own length', async function () {
		const value = 'short\nmuch longer line here\nmid'
		await injectTextarea(value)
		await setCaret(2) // "sh|ort", column 2 on line 0

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		const line1Start = value.indexOf('much')
		await expect(await selection()).toEqual({ start: line1Start + 2, end: line1Start + 2 }) // same column, longer line

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		// line 2 ("mid") is only 3 chars -- clamp to its own end, not column 2 of line 1's text.
		const line2Start = value.indexOf('mid')
		await expect(await selection()).toEqual({ start: line2Start + 2, end: line2Start + 2 })

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-up')
		// Goal column should still be remembered as 2 from the original line 0 press, not drift to 3.
		await expect(await selection()).toEqual({ start: line1Start + 2, end: line1Start + 2 })
	})

	it('(3) Ctrl-N/P are a no-op at the first/last line', async function () {
		const value = 'only one line'
		await injectTextarea(value)
		await setCaret(3)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-up')
		await expect(await selection()).toEqual({ start: 3, end: 3 })

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await expect(await selection()).toEqual({ start: 3, end: 3 })
	})

	it('(4) Set-mark + Ctrl-N extends a real selection across logical lines', async function () {
		const value = 'one\ntwo\nthree'
		await injectTextarea(value)
		await setCaret(1) // "o|ne"

		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		await expect(await selection()).toEqual({ start: 1, end: value.indexOf('two') + 1 })
	})

	function value() {
		return browser.executeObsidian(() => (document.getElementById('uch-diag-textarea') as HTMLTextAreaElement).value)
	}

	// Regression coverage for a real reported bug: plainTextareaKillLine
	// (src/main.ts) used to reuse propertyKeyKillLine as-is, which kills to
	// the end of the whole VALUE -- correct for a single-line property NAME/
	// value, but in a genuinely multi-line <textarea> like Excalidraw's own
	// text widget, Ctrl-K deleted every following line too instead of just
	// the rest of the current one. Fixed by giving plainTextarea its own
	// logical-line-aware kill, mirroring the body's own
	// resolveKillLineRangeNonTable (end-of-line kills the rest of the line;
	// already-at-end-of-line kills just the \n, joining with the next line).
	it('(5) Ctrl-K kills only to the end of the current logical line, not past it', async function () {
		const value1 = 'short\nmuch longer line here\nmid'
		await injectTextarea(value1)
		await setCaret(2) // "sh|ort"

		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')
		await expect(await value()).toBe('sh\nmuch longer line here\nmid')
		await expect(await selection()).toEqual({ start: 2, end: 2 })
	})

	it('(6) Ctrl-K at the end of a non-last line kills just the \\n, joining with the next line', async function () {
		const value1 = 'alpha\nbravo\ncharlie'
		await injectTextarea(value1)
		await setCaret(5) // end of "alpha"

		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')
		await expect(await value()).toBe('alphabravo\ncharlie')
	})

	it('(7) Ctrl-K is a no-op at the very end of the value, and chained kills round-trip through Yank', async function () {
		const value1 = 'only one line'
		await injectTextarea(value1)
		await setCaret(value1.length)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line')
		await expect(await value()).toBe(value1) // no-op

		const value2 = 'alpha\nbravo'
		await injectTextarea(value2)
		await setCaret(0)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // kills "alpha" -> "\nbravo"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:kill-line') // chains: kills the \n too -> "bravo"
		await expect(await value()).toBe('bravo')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect(await value()).toBe('alpha\nbravo') // the full chained kill ("alpha\n"), not just the last piece
	})

	// Regression coverage for a real reported bug: plainTextareaGoalColumn
	// (src/main.ts) used to be cleared only by this plugin's OWN commands
	// (propertyKeyMoveChar etc.) -- a bare ArrowLeft/Right keypress (no Key
	// Upgrade exists for them yet, so it's handled 100% natively) or a
	// mouse click moves the caret with none of this plugin's own code
	// running at all, so the goal column from an earlier Ctrl-P/N run was
	// never invalidated. Confirmed live via console logging the user
	// captured while reproducing it by hand (Ctrl-P/N, then a bare native
	// ArrowRight, then Ctrl-P/N again landed on the STALE column instead of
	// the actual current one). Fixed by having the 'selectionchange'
	// listener invalidate it whenever the caret it observes doesn't match
	// what plainTextareaMoveLine itself most recently, intentionally set
	// it to -- same technique already proven for markActive's own "Rule C".
	it('(8) a bare ArrowRight (native, no Key Upgrade) invalidates a stale goal column from an earlier Ctrl-N/P run', async function () {
		const value1 = 'short\nmuch longer line here\nmid'
		await injectTextarea(value1)
		await setCaret(2) // "sh|ort"

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down') // goalColumn persists as 2
		const line1Start = value1.indexOf('much')
		await expect(await selection()).toEqual({ start: line1Start + 2, end: line1Start + 2 })

		for (let i = 0; i < 5; i++) await browser.keys(['ArrowRight']) // bare native move to column 7 -- UCH never runs
		await expect(await selection()).toEqual({ start: line1Start + 7, end: line1Start + 7 })

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		const line2Start = value1.indexOf('mid')
		// clamped to column 7 (-> "mid"'s own end, 3 chars), NOT the stale goalColumn=2.
		await expect(await selection()).toEqual({ start: line2Start + 3, end: line2Start + 3 })
	})

	it('(9) a mouse-click-equivalent reposition also invalidates a stale goal column', async function () {
		const value1 = 'short\nmuch longer line here\nmid'
		await injectTextarea(value1)
		await setCaret(2)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down') // goalColumn persists as 2

		const line1Start = value1.indexOf('much')
		await setCaret(line1Start + 10) // mouse-click stand-in: a selectionchange with no UCH command involved

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-down')
		const line2Start = value1.indexOf('mid')
		await expect(await selection()).toEqual({ start: line2Start + 3, end: line2Start + 3 }) // clamped to col10, not stale col2
	})
})
