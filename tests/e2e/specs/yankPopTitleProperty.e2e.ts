import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Yank-pop (M-y) for title/property-text/property-key -- all three
// share titleYank's own Selection-API (or, for the plain property-key
// <input>, selectionStart-based) mechanism, confirmed live via a
// throwaway diagnostic (not committed, see project_upcoming_tasks
// memory's 2026-12-01 entry) that execCommand('undo') chains
// correctly here too, exactly like CM6's own `undo` command: each M-y
// press calls execCommandCompat(doc, 'undo') to remove the PREVIOUS
// yank/yank-pop's own insertion entirely from the widget's native undo
// stack, then inserts the next kill-ring entry fresh -- one real
// Ctrl-Z after an arbitrarily long chain reverts it in a single step,
// Redo lands on the final step.
//
// killRing is seeded directly on the plugin instance rather than via
// real Kill-line presses (already covered end-to-end by yankPop.e2e.ts
// for CM6) -- this file's own focus is the yank-pop MECHANISM itself
// across the title/property-text/property-key widgets, not kill-chain
// behavior again.
describe('Yank-pop (M-y) for title / property-text / property-key', function () {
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
		await browser.executeObsidian(async ({ app }, { path2, frontmatter2 }) => {
			const plugin = (app as any).plugins.plugins['universal-cursor-hotkeys']
			plugin.isKillChaining = false
			plugin.markActive = false
			plugin.killCache = ''
			plugin.killRing = []
			plugin.yankPopState = null
			plugin.yankPopDomState = null
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:yank', [{ modifiers: ['Ctrl'], key: 'Y' }])
			hm.setHotkeys('universal-cursor-hotkeys:yank-pop', [{ modifiers: ['Alt'], key: 'Y' }])
			hm.setHotkeys('universal-cursor-hotkeys:undo', [{ modifiers: ['Ctrl'], key: '/' }])
			hm.setHotkeys('universal-cursor-hotkeys:redo', [{ modifiers: ['Ctrl', 'Shift'], key: '/' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			const existing = app.vault.getFileByPath(path2)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path2, frontmatter2)
			await app.workspace.getLeaf(true).openFile(file)
		}, { path2: path, frontmatter2: frontmatter })
		await browser.pause(400)
	}

	// titleYank/propertyKeyYank both prefer the real OS clipboard over
	// killCache (see their own comments) -- writeText keeps it in sync
	// with ring[0], same as titleYank.e2e.ts's own openNote helper does.
	function seedKillRing(ring: string[]) {
		return browser.executeObsidian(async ({ app }, ring2) => {
			const plugin = (app as any).plugins.plugins['universal-cursor-hotkeys']
			plugin.killRing = ring2
			plugin.killCache = ring2[0]
			await navigator.clipboard.writeText(ring2[0])
		}, ring)
	}

	it('(1) title: M-y cycles backward through a seeded ring; one real Undo reverts the whole chain, Redo restores the final step', async function () {
		await openNote('YankPopTitle1.md', 'body\n')
		await seedKillRing(['gamma', 'beta', 'alpha'])

		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const title = view.containerEl.querySelector(".inline-title[contenteditable='true']") as HTMLElement
			title.focus()
			const sel = title.ownerDocument.getSelection()!
			const range = title.ownerDocument.createRange()
			range.selectNodeContents(title)
			range.collapse(false) // end of the auto-derived title text
			sel.removeAllRanges()
			sel.addRange(range)
		})

		async function titleText() {
			return browser.executeObsidian(({ app, obsidian }) => {
				const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
				return view.containerEl.querySelector(".inline-title[contenteditable='true']")!.textContent
			})
		}

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect(await titleText()).toBe('YankPopTitle1gamma')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await titleText()).toBe('YankPopTitle1beta')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await titleText()).toBe('YankPopTitle1alpha')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		await expect(await titleText()).toBe('YankPopTitle1')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:redo')
		await expect(await titleText()).toBe('YankPopTitle1alpha')
	})

	it('(2) property-text (contenteditable value widget): same M-y chain + Undo', async function () {
		await openNote('YankPopTitle2.md', '---\nmyText: hello\n---\nbody\n')
		await seedKillRing(['two', 'one'])

		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="mytext"]') as HTMLElement
			const value = row.querySelector('.metadata-input-longtext') as HTMLElement
			value.focus()
			const sel = value.ownerDocument.getSelection()!
			const range = value.ownerDocument.createRange()
			range.selectNodeContents(value)
			range.collapse(false)
			sel.removeAllRanges()
			sel.addRange(range)
		})

		async function valueText() {
			return browser.executeObsidian(({ app, obsidian }) => {
				const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
				const row = view.containerEl.querySelector('.metadata-property[data-property-key="mytext"]') as HTMLElement
				return row.querySelector('.metadata-input-longtext')!.textContent
			})
		}

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect(await valueText()).toBe('hellotwo')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await valueText()).toBe('helloone')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		await expect(await valueText()).toBe('hello')
	})

	it('(3) property NAME field (plain <input>): same M-y chain + Undo', async function () {
		await openNote('YankPopTitle3.md', '---\nmyText: v\n---\nbody\n')
		await seedKillRing(['two', 'one'])

		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="mytext"]') as HTMLElement
			const key = row.querySelector('.metadata-property-key-input') as HTMLInputElement
			key.focus()
			key.setSelectionRange(key.value.length, key.value.length)
		})

		async function keyText() {
			return browser.executeObsidian(({ app, obsidian }) => {
				const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
				const row = view.containerEl.querySelector('.metadata-property[data-property-key="mytext"]') as HTMLElement
				return (row.querySelector('.metadata-property-key-input') as HTMLInputElement).value
			})
		}

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await expect(await keyText()).toBe('myTexttwo')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await keyText()).toBe('myTextone')

		await browser.executeObsidianCommand('universal-cursor-hotkeys:undo')
		await expect(await keyText()).toBe('myText')
	})

	it('(4) M-y with no preceding yank is a safe no-op', async function () {
		await openNote('YankPopTitle4.md', 'body\n')
		await seedKillRing(['x'])
		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		const text = await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			return view.containerEl.querySelector(".inline-title[contenteditable='true']")!.textContent
		})
		await expect(text).toBe('YankPopTitle4')
	})

	async function markActive() {
		return browser.executeObsidian(({ app }) =>
			(app as any).plugins.plugins['universal-cursor-hotkeys'].markActive)
	}

	it('(5) regression: title M-y clears an active Set-mark selection, same as Yank', async function () {
		await openNote('YankPopTitle5.md', 'body\n')
		await seedKillRing(['two', 'one'])

		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const title = view.containerEl.querySelector(".inline-title[contenteditable='true']") as HTMLElement
			title.focus()
			const sel = title.ownerDocument.getSelection()!
			const range = title.ownerDocument.createRange()
			range.selectNodeContents(title)
			range.collapse(false)
			sel.removeAllRanges()
			sel.addRange(range)
		})

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		// Set-mark doesn't move the caret, so the yank-pop chain stays valid.
		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await expect(await markActive()).toBe(true)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await markActive()).toBe(false)
	})

	it('(6) regression: property NAME field M-y clears an active Set-mark selection, same as Yank', async function () {
		await openNote('YankPopTitle6.md', '---\nmyText: v\n---\nbody\n')
		await seedKillRing(['two', 'one'])

		await browser.executeObsidian(({ app, obsidian }) => {
			const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!
			const row = view.containerEl.querySelector('.metadata-property[data-property-key="mytext"]') as HTMLElement
			const key = row.querySelector('.metadata-property-key-input') as HTMLInputElement
			key.focus()
			key.setSelectionRange(key.value.length, key.value.length)
		})

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await browser.executeObsidianCommand('universal-cursor-hotkeys:set-mark')
		await expect(await markActive()).toBe(true)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await expect(await markActive()).toBe(false)
	})
})
