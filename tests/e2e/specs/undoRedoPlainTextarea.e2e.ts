import { browser, expect } from '@wdio/globals'
import { describe, it, before, after } from 'mocha'

// Undo/Redo (Ctrl-/ recommended hotkey) for a generic plainTextarea/
// plainInput (any third-party plugin's own <textarea>/<input>, e.g.
// Excalidraw) -- never wired up, same shape as title/frontmatter/
// Bases' own gap fixed by titleFrontmatterBasesUndoRedo.e2e.ts's own
// commit: 'undo'/'redo' simply had no plainTextarea/plainInput cell at
// all. Reusing titleUndo(el, redo) directly (it already took a generic
// HTMLElement), but its own `el.instanceOf(HTMLInputElement)` check
// needed widening to `|| el.instanceOf(HTMLTextAreaElement)` too --
// same latent-bug shape as yankPopPlainTextarea.e2e.ts's own
// captureYankPopDomState fix, caught for the same reason (a
// <textarea>'s own selection isn't exposed via document.getSelection()).
describe('Undo / Redo for plainTextarea / plainInput', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:undo', [{ modifiers: ['Ctrl'], key: '/' }])
			hm.setHotkeys('universal-cursor-hotkeys:redo', [{ modifiers: ['Ctrl', 'Shift'], key: '/' }])
			hm.bake()
		})
	})

	after(async function () {
		await browser.executeObsidian(() => {
			document.getElementById('uch-diag-textarea')?.remove()
			document.getElementById('uch-diag-input')?.remove()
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
			el.setSelectionRange(value2.length, value2.length)
		}, value)
	}

	async function injectInput(value: string) {
		await browser.executeObsidian(({ app }, value2) => {
			document.getElementById('uch-diag-input')?.remove()
			const el = document.createElement('input')
			el.type = 'text'
			el.id = 'uch-diag-input'
			el.value = value2
			document.body.appendChild(el)
			el.focus()
			el.setSelectionRange(value2.length, value2.length)
		}, value)
	}

	function textareaValue() {
		return browser.executeObsidian(() => (document.getElementById('uch-diag-textarea') as HTMLTextAreaElement).value)
	}
	function inputValue() {
		return browser.executeObsidian(() => (document.getElementById('uch-diag-input') as HTMLInputElement).value)
	}

	it('(1) plainTextarea: Ctrl-/ undoes an execCommand edit, Ctrl-Shift-/ redoes it', async function () {
		await injectTextarea('hello')
		await browser.executeObsidian(() => {
			document.execCommand('insertText', false, ' world')
		})
		await expect(await textareaValue()).toEqual('hello world')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		await expect(await textareaValue()).toEqual('hello')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:redo')
		await expect(await textareaValue()).toEqual('hello world')
	})

	it('(2) plainInput: same Ctrl-/ / Ctrl-Shift-/ round-trip', async function () {
		await injectInput('hello')
		await browser.executeObsidian(() => {
			document.execCommand('insertText', false, ' world')
		})
		await expect(await inputValue()).toEqual('hello world')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		await expect(await inputValue()).toEqual('hello')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:redo')
		await expect(await inputValue()).toEqual('hello world')
	})

	it('(3) plainTextarea: Ctrl-/ with nothing to undo is a safe no-op', async function () {
		await injectTextarea('untouched')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		await expect(await textareaValue()).toEqual('untouched')
	})
})
