import { browser, expect } from '@wdio/globals'
import { describe, it, before, after } from 'mocha'

// cursor-top/cursor-bottom (M-</M->) was never wired up for plainTextarea/
// plainInput -- same backlog shape as yank-pop/undo-redo/select-all (see
// project_plaintextarea_plaininput_generalization_backlog). Both cells
// reuse propertyKeyMoveToLineBoundary directly: despite its name, that
// function only ever looks at the WHOLE value (el.value.length/0), never
// at any notion of "line" -- exactly "jump to buffer start/end", crossing
// any embedded newlines. For a plainInput (always single-line) this
// coincides with cursor-home/cursor-end, harmless, wired for consistency.
describe('cursor-top/cursor-bottom (M-</M->) for plainTextarea / plainInput', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-top', [{ modifiers: ['Alt', 'Shift'], key: ',' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-bottom', [{ modifiers: ['Alt', 'Shift'], key: '.' }])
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

	function textareaCaret() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-textarea') as HTMLTextAreaElement
			return el.selectionStart
		})
	}
	function inputCaret() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-input') as HTMLInputElement
			return el.selectionStart
		})
	}

	it('(1) plainTextarea: cursor-top/cursor-bottom jump across embedded newlines to the whole value\'s own start/end', async function () {
		await injectTextarea('one\ntwo\nthree', 6) // caret mid-"two", a non-first/non-last line

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-top')
		await expect(await textareaCaret()).toEqual(0)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-bottom')
		await expect(await textareaCaret()).toEqual('one\ntwo\nthree'.length)
	})

	it('(2) plainInput: cursor-top/cursor-bottom coincide with cursor-home/cursor-end (single line)', async function () {
		await injectInput('hello world', 5)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-top')
		await expect(await inputCaret()).toEqual(0)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-bottom')
		await expect(await inputCaret()).toEqual('hello world'.length)
	})
})
