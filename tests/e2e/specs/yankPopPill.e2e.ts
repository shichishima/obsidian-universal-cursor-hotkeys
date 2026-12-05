import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Yank-pop (M-y) for an already-committed pill in a tags/list/aliases
// multiselect field -- the round-trip counterpart to
// propertyPillKillWordYankRoundtrip.e2e.ts's own Yank test. A
// committed pill isn't tracked by any undo stack (native or CM6), so
// unlike every other Yank-pop context in this plugin, M-y here
// doesn't call `undo` at all: it removes the pill it tracks via the
// same synthetic-Backspace-on-the-pill technique propertyPillKillWord
// already uses (confirmed live this works even without real DOM focus
// on that pill), then commits a fresh one with the next ring entry.
//
// Right after propertyPillYank's own Enter-commit, focus lands on the
// composing input, NOT the new pill (confirmed live) -- Yank-pop's
// own checkCallback routes an input-focused M-y press to
// propertyPillYankPop instead of the generic title/property-text path
// whenever a pill Yank-pop chain is pending for that exact input.
describe('Yank-pop (M-y) on an already-committed pill', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	async function openNote(path: string) {
		createdPaths.push(path)
		await browser.executeObsidian(async ({ app }, { path2 }) => {
			const plugin = (app as any).plugins.plugins['universal-cursor-hotkeys']
			plugin.killRing = []
			plugin.killCache = ''
			plugin.yankPopPillState = null
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:yank', [{ modifiers: ['Ctrl', 'Shift'], key: 'Y' }])
			hm.setHotkeys('universal-cursor-hotkeys:yank-pop', [{ modifiers: ['Ctrl', 'Shift'], key: 'P' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			const existing = app.vault.getFileByPath(path2)
			if (existing) await app.vault.delete(existing)
			const file = await app.vault.create(path2, '---\nmylist:\n  - itemOne\n  - itemTwo\n---\nbody\n')
			await app.workspace.getLeaf(true).openFile(file)
		}, { path2: path })
		await browser.pause(400)
	}

	async function dismissSuggesterIfOpen() {
		const hasSuggester = await browser.executeObsidian(() => !!document.querySelector('.suggestion-container.mod-property-value .suggestion-item'))
		if (hasSuggester) {
			await browser.keys(['Escape'])
			await browser.pause(200)
		}
	}

	async function focusLastPill() {
		const row = await browser.$('.metadata-property[data-property-key="mylist"]')
		await row.click({ x: 2, y: 2 })
		await browser.pause(150)
		const input = await browser.$('.metadata-property[data-property-key="mylist"] .multi-select-input')
		await input.click()
		await browser.pause(150)
		await dismissSuggesterIfOpen()
		await browser.keys(['ArrowLeft']) // lands on the last pill
		await browser.pause(150)
	}

	function pills() {
		return browser.executeObsidian(() => {
			const row = document.querySelector('.metadata-property[data-property-key="mylist"]') as HTMLElement
			return Array.from(row.querySelectorAll('.multi-select-pill')).map(p => p.textContent)
		})
	}

	function seedKillRing(ring: string[]) {
		return browser.executeObsidian(async ({ app }, ring2) => {
			const plugin = (app as any).plugins.plugins['universal-cursor-hotkeys']
			plugin.killRing = ring2
			plugin.killCache = ring2[0]
			await navigator.clipboard.writeText(ring2[0])
		}, ring)
	}

	it('(1) M-y replaces the just-yanked pill with the next ring entry; chains through a second M-y', async function () {
		await openNote('YankPopPill1.md')
		await seedKillRing(['gamma', 'beta'])
		await focusLastPill() // "itemTwo"

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await browser.pause(200)
		await expect(await pills()).toEqual(['itemOne', 'itemTwo', 'gamma'])

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await browser.pause(200)
		await expect(await pills()).toEqual(['itemOne', 'itemTwo', 'beta'])
	})

	it('(2) an intervening edit (typing into the input) breaks the chain', async function () {
		await openNote('YankPopPill2.md')
		await seedKillRing(['gamma', 'beta'])
		await focusLastPill()

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank')
		await browser.pause(200)
		await expect(await pills()).toEqual(['itemOne', 'itemTwo', 'gamma'])

		// Type something into the now-focused (empty) composing input --
		// this alone must invalidate the pending Yank-pop chain.
		await browser.executeObsidian(() => {
			document.execCommand('insertText', false, 'x')
		})
		await browser.pause(150)

		await browser.executeObsidianCommand('universal-cursor-hotkeys:yank-pop')
		await browser.pause(200)
		// Still just "gamma" plus the unrelated typed "x" in the input --
		// no pill was removed/replaced.
		await expect(await pills()).toEqual(['itemOne', 'itemTwo', 'gamma'])
	})
})
