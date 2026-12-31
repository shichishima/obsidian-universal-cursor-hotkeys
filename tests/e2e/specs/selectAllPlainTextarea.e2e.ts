import { browser, expect } from '@wdio/globals'
import { describe, it, before, after } from 'mocha'

// Select all (Mod-A) for a generic plainTextarea/plainInput (any
// third-party plugin's own <textarea>/<input>, e.g. Excalidraw) -- never
// wired up at all: the 'select-all' matrix row had only an `editor`
// cell, so Mod-A fell through to Obsidian's own native "Select all" core
// command, which doesn't check real DOM focus and left the real
// <textarea>/<input> selection untouched (confirmed live before this
// fix). No table-cell concept applies here, unlike CM6's own selectAll,
// so the new propertyKeySelectAll helper is a plain el.select(). Mirrors
// CM6's own selectAll in also arming markActive on the new selection, so
// the very next Ctrl-B/F/N/P/A/E continues extending from it.
describe('Select all (Mod-A) for plainTextarea / plainInput', function () {
	before(async function () {
		await browser.executeObsidian(({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:select-all', [{ modifiers: ['Mod'], key: 'a' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-right', [{ modifiers: ['Ctrl'], key: 'f' }])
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
			el.setSelectionRange(0, 0)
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
			el.setSelectionRange(0, 0)
		}, value)
	}

	function textareaSel() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-textarea') as HTMLTextAreaElement
			return { start: el.selectionStart, end: el.selectionEnd, len: el.value.length }
		})
	}
	function inputSel() {
		return browser.executeObsidian(() => {
			const el = document.getElementById('uch-diag-input') as HTMLInputElement
			return { start: el.selectionStart, end: el.selectionEnd, len: el.value.length }
		})
	}

	it('(1) plainTextarea: Mod-A selects the whole value', async function () {
		await injectTextarea('hello world')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:select-all')
		const sel = await textareaSel()
		await expect(sel.start).toEqual(0)
		await expect(sel.end).toEqual(sel.len)
	})

	it('(2) plainInput: Mod-A selects the whole value', async function () {
		await injectInput('hello world')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:select-all')
		const sel = await inputSel()
		await expect(sel.start).toEqual(0)
		await expect(sel.end).toEqual(sel.len)
	})

	it('(3) plainTextarea: select-all arms the mark, so the next Ctrl-F extends rather than collapsing', async function () {
		await injectTextarea('hello world')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:select-all')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-right')
		const sel = await textareaSel()
		await expect(sel.start).toEqual(0)
		await expect(sel.end).toEqual(sel.len) // still spans the whole value -- never collapsed to a single caret
	})

	it('(4) plainTextarea: Mod-A on an empty value is a safe no-op', async function () {
		await injectTextarea('')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:select-all')
		const sel = await textareaSel()
		await expect(sel.start).toEqual(0)
		await expect(sel.end).toEqual(0)
	})
})
