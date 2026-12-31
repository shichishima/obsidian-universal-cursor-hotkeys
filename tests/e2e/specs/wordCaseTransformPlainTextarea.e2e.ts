import { browser, expect } from '@wdio/globals'
import { describe, it, before, after } from 'mocha'

// uppercase-word/lowercase-word/capitalize-word (M-u/l/c) were never
// wired up for plainTextarea/plainInput -- same backlog shape as yank-
// pop/undo-redo/select-all/cursor-top-bottom/transpose-chars (see
// project_plaintextarea_plaininput_generalization_backlog). A brand-new
// generic implementation (propertyKeyTransformWord), NOT a reuse of the
// CM6-coupled transformWord -- one shared function serves all 3
// commands, parameterized by transform, mirroring transformWord's own
// single-dispatcher shape. Same DWIM (do-what-i-mean) rule: a non-empty
// selection transforms that whole span verbatim; an empty selection
// instead transforms the next word found by searching forward from the
// caret (across embedded newlines for plainTextarea).
describe('uppercase/lowercase/capitalize-word (M-u/l/c) for plainTextarea / plainInput', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:uppercase-word', [{ modifiers: ['Alt'], key: 'U' }])
			hm.setHotkeys('universal-cursor-hotkeys:lowercase-word', [{ modifiers: ['Alt'], key: 'L' }])
			hm.setHotkeys('universal-cursor-hotkeys:capitalize-word', [{ modifiers: ['Alt'], key: 'C' }])
			hm.setHotkeys('universal-cursor-hotkeys:set-mark', [{ modifiers: ['Ctrl'], key: ' ' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-right', [{ modifiers: ['Ctrl'], key: 'F' }])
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
			;(app as any).plugins.plugins['universal-cursor-hotkeys'].markActive = false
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
			;(app as any).plugins.plugins['universal-cursor-hotkeys'].markActive = false
		}, { value, caret })
	}

	function textareaValue() {
		return browser.executeObsidian(() => (document.getElementById('uch-diag-textarea') as HTMLTextAreaElement).value)
	}
	function inputValue() {
		return browser.executeObsidian(() => (document.getElementById('uch-diag-input') as HTMLInputElement).value)
	}

	it('(1) plainTextarea: no selection -- transforms the whole next word found forward from the caret', async function () {
		await injectTextarea('hello world', 0)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:uppercase-word')
		await expect(await textareaValue()).toEqual('HELLO world')
	})

	it('(2) plainTextarea: mid-word caret still transforms the WHOLE word (DWIM), not just point-to-end', async function () {
		await injectTextarea('hello world', 2) // caret inside "hello"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:lowercase-word')
		await expect(await textareaValue()).toEqual('hello world') // already lowercase -- unchanged, but confirms it found the whole word, not just "llo"

		await injectTextarea('HELLO world', 2)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:lowercase-word')
		await expect(await textareaValue()).toEqual('hello world') // whole word lowercased, not just "LLO"
	})

	it('(3) plainTextarea: word search crosses an embedded newline when the current line has no more words', async function () {
		await injectTextarea('hi\nworld', 2) // caret at end of "hi", no more words on that line
		await browser.executeObsidianCommand('universal-cursor-hotkeys:uppercase-word')
		await expect(await textareaValue()).toEqual('hi\nWORLD')
	})

	it('(4) plainTextarea: a non-empty selection transforms exactly that span verbatim (DWIM), ignoring word boundaries', async function () {
		await injectTextarea('hello world', 0)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right') // selects "hel"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:capitalize-word')
		await expect(await textareaValue()).toEqual('Hello world')
	})

	it('(5) plainTextarea: no word left to find (caret at the very end) is a safe no-op', async function () {
		await injectTextarea('hello', 5)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:uppercase-word')
		await expect(await textareaValue()).toEqual('hello')
	})

	it('(6) plainInput: capitalize-word on the whole word at the caret', async function () {
		await injectInput('hello world', 7) // caret inside "world"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:capitalize-word')
		await expect(await inputValue()).toEqual('hello World')
	})
})
