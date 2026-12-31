import { browser, expect } from '@wdio/globals'
import { describe, it, before, after } from 'mocha'

// transpose-chars (Ctrl-T) was never wired up for plainTextarea/plainInput
// -- same backlog shape as yank-pop/undo-redo/select-all/cursor-top-bottom
// (see project_plaintextarea_plaininput_generalization_backlog). A
// brand-new generic implementation (propertyKeyTransposeChars), NOT a
// reuse of the CM6-coupled transposeChars -- mirrors its exact algorithm
// (findClusterBreak for grapheme/surrogate-pair safety; end-of-line swaps
// the line's own last two clusters rather than crossing into the next
// line; a non-first line's own start swaps with the previous line's own
// \n instead; absolute value start is a no-op) scoped to this plugin's
// own logical (\n-delimited) line concept.
describe('transpose-chars (Ctrl-T) for plainTextarea / plainInput', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:transpose-chars', [{ modifiers: ['Ctrl'], key: 'T' }])
			hm.bake()
		})
	})

	after(async function () {
		await browser.executeObsidian(() => {
			document.getElementById('uch-diag-textarea')?.remove()
			document.getElementById('uch-diag-input')?.remove()
		})
	})

	async function injectTextarea(value: string, caret: number) {
		await browser.executeObsidian(({ app }, args) => {
			document.getElementById('uch-diag-textarea')?.remove()
			const el = document.createElement('textarea')
			el.id = 'uch-diag-textarea'
			el.value = args.value
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(args.caret, args.caret)
		}, { value, caret })
	}

	async function injectInput(value: string, caret: number) {
		await browser.executeObsidian(({ app }, args) => {
			document.getElementById('uch-diag-input')?.remove()
			const el = document.createElement('input')
			el.type = 'text'
			el.id = 'uch-diag-input'
			el.value = args.value
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(args.caret, args.caret)
		}, { value, caret })
	}

	function textareaState() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-textarea') as HTMLTextAreaElement
			return { value: el.value, caret: el.selectionStart }
		})
	}
	function inputState() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-input') as HTMLInputElement
			return { value: el.value, caret: el.selectionStart }
		})
	}

	it('(1) plainTextarea: mid-line swaps the two characters around the caret', async function () {
		await injectTextarea('abcd', 2)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:transpose-chars')
		await expect(await textareaState()).toMatchObject({ value: 'acbd', caret: 3 })
	})

	it('(2) plainTextarea: end of a non-final logical line swaps that line\'s own last two chars, never crossing into the next line', async function () {
		await injectTextarea('ab\ncd', 2) // caret at the end of "ab"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:transpose-chars')
		await expect(await textareaState()).toMatchObject({ value: 'ba\ncd', caret: 2 })
	})

	it('(3) plainTextarea: a non-first line\'s own start swaps with the previous line\'s own newline', async function () {
		await injectTextarea('ab\ncd', 3) // caret at the start of "cd"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:transpose-chars')
		await expect(await textareaState()).toMatchObject({ value: 'abc\nd', caret: 4 })
	})

	it('(4) plainTextarea: absolute start of the whole value is a safe no-op', async function () {
		await injectTextarea('abcd', 0)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:transpose-chars')
		await expect(await textareaState()).toMatchObject({ value: 'abcd', caret: 0 })
	})

	it('(5) plainInput: end of the value (single line) swaps its own last two characters', async function () {
		await injectInput('abcd', 4)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:transpose-chars')
		await expect(await inputState()).toMatchObject({ value: 'abdc', caret: 4 })
	})
})
