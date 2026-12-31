import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Confirmed real gap, reported live: uppercase-word on the title left the
// title's own text UNCHANGED while silently uppercasing the BODY instead
// (cursor stayed visually in the title the whole time). Root cause: unlike
// every sibling command (undo/redo/kill-region/kill-line/kill-word-left/
// kill-word-right/yank/yank-pop), the 'cursor-top'/'cursor-bottom'/
// 'select-all'/'transpose-chars'/'uppercase-word'/'lowercase-word'/
// 'capitalize-word' matrix rows never had title/propertyText/
// propertyMultiInput/propertyKey cells at all (only plainTextarea/
// plainInput/editor) -- makeSurfaceCheckCallback's ELEMENT_SURFACE_IDS loop
// found nothing to claim the key for those surfaces, fell through to
// row.editor, and resolveFocusedEditor's own unconditional last-resort
// fallback (`return plugin.app.workspace.activeEditor?.editor`) returned
// the BODY's editor regardless of where real DOM focus actually was.
// Confirmed live via a throwaway diagnostic before this fix: focusing the
// title then running uppercase-word left the title untouched and
// uppercased the body.
//
// Fix adds real title/propertyText/propertyMultiInput cells (new
// titleMoveToBoundary/titleSelectAll/titleTransposeChars/titleTransformWord,
// Selection-API based, same "flat text" assumption titleKillLine/
// titleKillWord already rely on) and propertyKey cells (reusing the
// existing propertyKeyMoveToLineBoundary/propertyKeySelectAll/
// propertyKeyTransposeChars/propertyKeyTransformWord as-is, since
// propertyKey is a real <input>). Uses browser.executeObsidianCommand
// (not real key dispatch) throughout -- this reproduces the bug/fix
// exactly, since the checkCallback resolves its target purely from real
// DOM focus (document.activeElement), not from how the command was
// invoked.
describe('title/propertyText/propertyMultiInput/propertyKey: cursor-top/bottom, select-all, transpose-chars, word-case no longer fall through to the body editor', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	async function openNote(path: string, frontmatter: string) {
		createdPaths.push(path)
		await browser.executeObsidian(async ({ app }, { path2, fm2 }) => {
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			const existing = app.vault.getFileByPath(path2)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path2, `---\n${fm2}\n---\nbody line one\nbody line two\n`)
			await app.workspace.getLeaf(true).openFile(file)
		}, { path2: path, fm2: frontmatter })
		await browser.pause(400)
	}

	async function bodyText() {
		return browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return view.editor.getValue()
		})
	}

	async function focusTitleAt(offset: number) {
		await browser.executeObsidian(({ app, obsidian }, off) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const titleEl = view.containerEl.querySelector(".inline-title[contenteditable='true']") as HTMLElement
			titleEl.focus()
			const textNode = titleEl.firstChild as Text
			const doc = titleEl.ownerDocument
			const range = doc.createRange()
			range.setStart(textNode, off)
			range.collapse(true)
			const sel = doc.getSelection()!
			sel.removeAllRanges()
			sel.addRange(range)
		}, offset)
		await browser.pause(150)
	}

	async function titleText() {
		return browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return (view.containerEl.querySelector(".inline-title[contenteditable='true']") as HTMLElement).textContent
		})
	}

	async function titleSelectionOffsets() {
		return browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const titleEl = view.containerEl.querySelector(".inline-title[contenteditable='true']") as HTMLElement
			const sel = titleEl.ownerDocument.getSelection()!
			return { anchorOffset: sel.anchorOffset, focusOffset: sel.focusOffset, collapsed: sel.isCollapsed }
		})
	}

	async function focusPropertyTextAt(offset: number) {
		await browser.executeObsidian(({ app, obsidian }, off) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="mytext"]') as HTMLElement
			const value = row.querySelector('.metadata-input-longtext') as HTMLElement
			value.focus()
			const textNode = value.firstChild as Text
			const doc = value.ownerDocument
			const range = doc.createRange()
			range.setStart(textNode, off)
			range.collapse(true)
			const sel = doc.getSelection()!
			sel.removeAllRanges()
			sel.addRange(range)
		}, offset)
		await browser.pause(150)
	}

	async function propertyTextValue() {
		return browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="mytext"]') as HTMLElement
			return (row.querySelector('.metadata-input-longtext') as HTMLElement).textContent
		})
	}

	async function focusKeyInputAt(offset: number) {
		await browser.executeObsidian(({ app, obsidian }, off) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="myname"]') as HTMLElement
			const el = row.querySelector('.metadata-property-key-input') as HTMLInputElement
			el.focus()
			el.setSelectionRange(off, off)
		}, offset)
		await browser.pause(150)
	}

	async function keyInputValue() {
		return browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="myname"]') as HTMLElement
			return (row.querySelector('.metadata-property-key-input') as HTMLInputElement).value
		})
	}

	async function focusMultiInputWithText(text: string) {
		await browser.executeObsidian(async ({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="mylist"]') as HTMLElement
			const el = row.querySelector('.multi-select-input') as HTMLElement
			el.focus()
		})
		await browser.pause(150)
		await browser.keys(text.split(''))
		await browser.pause(200)
		// Dismiss the value-suggester popup if it opened, without
		// defocusing the composing input itself.
		const hasSuggester = await browser.executeObsidian(() => !!document.querySelector('.suggestion-container.mod-property-value .suggestion-item'))
		if (hasSuggester) {
			await browser.keys(['Escape'])
			await browser.pause(150)
		}
	}

	async function multiInputText() {
		return browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="mylist"]') as HTMLElement
			return (row.querySelector('.multi-select-input') as HTMLElement).textContent
		})
	}

	it('(1) title: select-all selects the whole title, body stays untouched', async function () {
		await openNote('TitleSelectAll.md', 'unused: x')
		const before = await bodyText()
		await focusTitleAt(3)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:select-all')
		const sel = await titleSelectionOffsets()
		await expect(sel.collapsed).toBe(false)
		await expect(await bodyText()).toEqual(before)
	})

	it('(2) title: uppercase-word transforms the title\'s own word at caret, body stays untouched', async function () {
		await openNote('TitleSelectAll.md', 'unused: x')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			view.containerEl.querySelector(".inline-title[contenteditable='true']")!.textContent = 'hello world'
		})
		const before = await bodyText()
		await focusTitleAt(2) // mid-word in "hello" -- DWIM must capitalize the WHOLE word
		await browser.executeObsidianCommand('universal-cursor-hotkeys:uppercase-word')
		await expect(await titleText()).toEqual('HELLO world')
		await expect(await bodyText()).toEqual(before)
	})

	it('(3) title: transpose-chars swaps the title\'s own chars at caret, body stays untouched', async function () {
		await openNote('TitleSelectAll.md', 'unused: x')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			view.containerEl.querySelector(".inline-title[contenteditable='true']")!.textContent = 'abcd'
		})
		const before = await bodyText()
		await focusTitleAt(2) // between 'b' and 'c'
		await browser.executeObsidianCommand('universal-cursor-hotkeys:transpose-chars')
		await expect(await titleText()).toEqual('acbd')
		await expect(await bodyText()).toEqual(before)
	})

	it('(4) title: cursor-top/cursor-bottom jump to the title\'s own absolute start/end, body stays untouched', async function () {
		await openNote('TitleSelectAll.md', 'unused: x')
		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			view.containerEl.querySelector(".inline-title[contenteditable='true']")!.textContent = 'hello world'
		})
		const before = await bodyText()
		await focusTitleAt(5)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-bottom')
		let sel = await titleSelectionOffsets()
		await expect(sel.focusOffset).toEqual('hello world'.length)
		await browser.executeObsidianCommand('universal-cursor-hotkeys:cursor-top')
		sel = await titleSelectionOffsets()
		await expect(sel.focusOffset).toEqual(0)
		await expect(await bodyText()).toEqual(before)
	})

	it('(5) frontmatter text property value: uppercase-word transforms the property, body stays untouched', async function () {
		await openNote('PropTextUppercase.md', 'myText: hello world')
		const before = await bodyText()
		await focusPropertyTextAt(2) // mid-word in "hello"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:uppercase-word')
		await expect(await propertyTextValue()).toEqual('HELLO world')
		await expect(await bodyText()).toEqual(before)
	})

	it('(6) property name (key) field: uppercase-word transforms the key itself, body stays untouched', async function () {
		await openNote('PropKeyUppercase.md', 'myname: hello world')
		const before = await bodyText()
		await focusKeyInputAt(2) // mid-word in "myname"
		await browser.executeObsidianCommand('universal-cursor-hotkeys:uppercase-word')
		await expect(await keyInputValue()).toEqual('MYNAME')
		await expect(await bodyText()).toEqual(before)
	})

	it('(7) frontmatter multi-select composing input: select-all selects the typed-but-uncommitted text, body stays untouched', async function () {
		await openNote('PropMultiSelectAll.md', 'mylist:\n  - itemOne')
		const before = await bodyText()
		await focusMultiInputWithText('newtag')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:select-all')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:uppercase-word')
		await expect(await multiInputText()).toEqual('NEWTAG')
		await expect(await bodyText()).toEqual(before)
	})
})
