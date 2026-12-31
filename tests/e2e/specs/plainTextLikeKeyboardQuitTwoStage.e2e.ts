import { browser, expect } from '@wdio/globals'
import { describe, it, before, after } from 'mocha'

// Ctrl-G (keyboard-quit) for a generic plainTextarea/plainInput used to
// unconditionally call propertyKeyKeyboardQuit (clear mark, collapse to
// caret) THEN escapeRedispatch (exit the widget) every time, no matter
// what state it found -- confirmed live: Mod-A (select-all) then Ctrl-G
// exited the widget in one press instead of just deselecting, "one step
// too far". Unlike propertyText/propertyKey (native bare Escape there
// needs 2 presses to fully exit, so Ctrl-G's unconditional 1-press exit
// is a genuine accelerant -- see
// project_property_ctrlg_always_exit_needs_reexamination, intentionally
// left unchanged), a generic <textarea>/<input>'s own host widget
// already exits in 1 press on bare Escape too, so the unconditional
// escapeRedispatch here only ever cost a step.
//
// Fixed with a two-stage quit, mirroring titleKeyboardQuit's own "stay
// put" carve-out: if there was anything to clear (markActive true,
// OR the selection was non-collapsed), Ctrl-G clears it and stays in
// the widget; only once a Ctrl-G finds NOTHING left to clear does it
// escalate to escapeRedispatch and actually exit. markActive alone
// (e.g. right after Set-mark with no movement yet, so the selection is
// still collapsed) must count as "something to clear" too -- same as
// real Emacs, where C-g right after C-SPC cancels the pending mark-set
// without leaving the buffer.
describe('Ctrl-G (keyboard-quit) two-stage quit for plainTextarea / plainInput', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:keyboard-quit', [{ modifiers: ['Ctrl'], key: 'G' }])
			hm.setHotkeys('universal-cursor-hotkeys:set-mark', [{ modifiers: ['Ctrl'], key: ' ' }])
			hm.bake()
		})
	})

	after(async function () {
		await browser.executeObsidian(() => {
			document.getElementById('uch-diag-textarea')?.remove()
			document.getElementById('uch-diag-input')?.remove()
		})
	})

	// Mirrors a real host widget's own exit reaction (e.g. Excalidraw's
	// text-edit mode): blur on a real Escape keydown, same confirmed-
	// working shape escapeRedispatch relies on everywhere else.
	async function injectTextarea(value: string, selStart: number, selEnd: number) {
		await browser.executeObsidian(({ app }, args) => {
			document.getElementById('uch-diag-textarea')?.remove()
			const el = document.createElement('textarea')
			el.id = 'uch-diag-textarea'
			el.value = args.value
			el.addEventListener('keydown', e => { if (e.key === 'Escape') el.blur() })
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(args.selStart, args.selEnd)
		}, { value, selStart, selEnd })
	}

	async function injectInput(value: string, selStart: number, selEnd: number) {
		await browser.executeObsidian(({ app }, args) => {
			document.getElementById('uch-diag-input')?.remove()
			const el = document.createElement('input')
			el.type = 'text'
			el.id = 'uch-diag-input'
			el.value = args.value
			el.addEventListener('keydown', e => { if (e.key === 'Escape') el.blur() })
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(args.selStart, args.selEnd)
		}, { value, selStart, selEnd })
	}

	function activeElementId() {
		return browser.executeObsidian(() => document.activeElement?.id ?? null)
	}
	function readMarkActive() {
		return browser.executeObsidian(({ app }) => (app as any).plugins.plugins['universal-cursor-hotkeys'].markActive)
	}
	function textareaSel() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-textarea') as HTMLTextAreaElement
			return { start: el.selectionStart, end: el.selectionEnd }
		})
	}

	it('(1) plainTextarea: a non-collapsed selection -- Ctrl-G collapses it and stays, a second Ctrl-G then exits', async function () {
		await injectTextarea('hello world', 0, 11)
		await expect(await activeElementId()).toBe('uch-diag-textarea')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:keyboard-quit')
		const sel = await textareaSel()
		await expect(sel.start).toEqual(sel.end) // collapsed
		await expect(await activeElementId()).toBe('uch-diag-textarea') // still inside -- stage 1 only

		await browser.executeObsidianCommand('universal-cursor-hotkeys:keyboard-quit')
		await expect(await activeElementId()).not.toBe('uch-diag-textarea') // nothing left to clear -- stage 2 exits
	})

	it('(2) plainTextarea: markActive with no region yet (right after Set-mark, no movement) -- Ctrl-G clears the mark and stays, a second Ctrl-G then exits', async function () {
		await injectTextarea('hello world', 3, 3)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await expect(await readMarkActive()).toBe(true)
		const selBefore = await textareaSel()
		await expect(selBefore.start).toEqual(selBefore.end) // still collapsed -- no movement since Set-mark

		await browser.executeObsidianCommand('universal-cursor-hotkeys:keyboard-quit')
		await expect(await readMarkActive()).toBe(false)
		await expect(await activeElementId()).toBe('uch-diag-textarea') // still inside -- mark alone counted as "something to clear"

		await browser.executeObsidianCommand('universal-cursor-hotkeys:keyboard-quit')
		await expect(await activeElementId()).not.toBe('uch-diag-textarea')
	})

	it('(3) plainTextarea: nothing active at all -- Ctrl-G exits in a single press (no regression for the common case)', async function () {
		await injectTextarea('hello world', 5, 5)
		await expect(await readMarkActive()).toBe(false)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:keyboard-quit')
		await expect(await activeElementId()).not.toBe('uch-diag-textarea')
	})

	it('(4) plainInput: a non-collapsed selection -- Ctrl-G collapses it and stays, a second Ctrl-G then exits', async function () {
		await injectInput('hello world', 0, 11)
		await expect(await activeElementId()).toBe('uch-diag-input')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:keyboard-quit')
		await expect(await activeElementId()).toBe('uch-diag-input') // still inside -- stage 1 only

		await browser.executeObsidianCommand('universal-cursor-hotkeys:keyboard-quit')
		await expect(await activeElementId()).not.toBe('uch-diag-input')
	})
})
