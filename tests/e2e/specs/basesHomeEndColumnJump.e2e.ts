import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Bases-native-shortcut-collision investigation (second item, see
// basesSetMarkSelectColumn.e2e.ts and tests/E2E.md's "Bases
// native-shortcut collisions" section for the first, Ctrl-Space):
// Home/End's own native "jump to first/last column" in Bases'
// cell-selection mode (https://obsidian.md/help/bases/views/table#Shortcuts)
// turned out NOT to be fixable the same way Ctrl-Space originally was
// attempted -- but IS now fixed, via the same mechanism, once it was
// generalized past a plain `false` cell.
//
// Two distinct sub-cases, both now working:
// (1) Ctrl-A/E (macOS-style QSA alias) landing on .bases-table-container:
//     Bases only acts on the BARE Home/End key (gated on
//     `!event.metaKey&&!event.ctrlKey` in its own handler, confirmed via
//     a direct read of Obsidian's own app.js), so Ctrl-A/E was never
//     going to self-collide with Bases' own listener -- a plain
//     nativeKeyFallback (same helper already used for Ctrl-F/B's
//     ArrowLeft/Right fallback) redispatches a bare Home/End and Bases'
//     native column-jump fires correctly.
// (2) A bare Home/End Key Upgrade landing on the same container: this
//     IS always self-colliding (the bare key is simultaneously the
//     trigger and the redispatch target), the same "once bound,
//     Obsidian's Keymap consumes it unconditionally regardless of a
//     recursive dispatch's own return value" wall as cursor-up/down's
//     own self-collision case. Fixed the same way: redispatchWithEvacuation
//     (temporarily un-register cursor-home/cursor-end's own binding
//     in-memory, redispatch, restore) reaches Bases' real listener
//     instead of giving up.
describe('Bases table view: Ctrl-A/E and bare Home/End both reach Bases\' own native column-jump', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	async function activeProp() {
		await browser.keys(['Enter'])
		await browser.pause(300)
		const result = await browser.executeObsidian(({ app }) => {
			const leaf = app.workspace.getLeavesOfType('bases')[0]
			const container = leaf?.view?.containerEl as HTMLElement
			const active = container.ownerDocument.activeElement as HTMLElement | null
			return active?.closest?.('[data-property]')?.getAttribute('data-property') ?? null
		})
		await browser.keys(['Escape'])
		await browser.pause(150)
		await browser.keys(['Escape'])
		await browser.pause(150)
		return result
	}

	it('Ctrl-A/E jump to the first/last column (QSA alias, no self-collision)', async function () {
		const notePaths = ['BasesHomeEndNote1.md', 'BasesHomeEndNote2.md']
		const basePath = 'BasesHomeEnd.base'
		createdPaths.push(...notePaths, basePath)

		await browser.executeObsidian(async ({ app }, { notePaths2, basePath2 }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-home', [{ modifiers: ['Ctrl'], key: 'A' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-end', [{ modifiers: ['Ctrl'], key: 'E' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-right', [{ modifiers: ['Ctrl'], key: 'F' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			app.workspace.getLeavesOfType('bases').forEach(leaf => leaf.detach())
			for (const p of [...notePaths2, basePath2]) {
				const existing = app.vault.getFileByPath(p)
				if (existing) await app.vault.delete(existing)
			}
			await app.vault.create(notePaths2[0], `---\nmyA: a1\nmyText: b1\nmyNumber: 1\n---\nbody1\n`)
			await app.vault.create(notePaths2[1], `---\nmyA: a2\nmyText: b2\nmyNumber: 2\n---\nbody2\n`)
			const baseFile = await app.vault.create(basePath2, `filters:\n  file.name.contains("BasesHomeEndNote")\nviews:\n  - type: table\n    name: Table\n    order:\n      - myA\n      - myText\n      - myNumber\n`)
			await app.workspace.getLeaf(true).openFile(baseFile)
		}, { notePaths2: notePaths, basePath2: basePath })
		await browser.pause(800)

		const cellEl = await browser.$('.bases-tr:nth-of-type(1) [data-property="note.myText"]')
		await cellEl.click()
		await browser.pause(200)
		await browser.keys(['Escape']) // clicked in -> first Escape only clears the click's own text-selection sub-state
		await browser.pause(200)
		await browser.keys(['Escape']) // -> cell-selection mode, real DOM focus on .bases-table-container
		await browser.pause(200)

		await expect(await activeProp()).toBe('note.myText')

		await browser.keys(['Control', 'a'])
		await browser.pause(300)
		await expect(await activeProp()).toBe('note.myA')

		await browser.keys(['Control', 'e'])
		await browser.pause(300)
		await expect(await activeProp()).toBe('note.myNumber')
	})

	it('a bare Home/End Key Upgrade also jumps to the first/last column (self-collision, via evacuation)', async function () {
		const notePaths = ['BasesHomeEndSelfNote1.md', 'BasesHomeEndSelfNote2.md']
		const basePath = 'BasesHomeEndSelf.base'
		createdPaths.push(...notePaths, basePath)

		await browser.executeObsidian(async ({ app }, { notePaths2, basePath2 }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-home', [{ modifiers: [], key: 'Home' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-end', [{ modifiers: [], key: 'End' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			app.workspace.getLeavesOfType('bases').forEach(leaf => leaf.detach())
			for (const p of [...notePaths2, basePath2]) {
				const existing = app.vault.getFileByPath(p)
				if (existing) await app.vault.delete(existing)
			}
			await app.vault.create(notePaths2[0], `---\nmyA: a1\nmyText: b1\nmyNumber: 1\n---\nbody1\n`)
			await app.vault.create(notePaths2[1], `---\nmyA: a2\nmyText: b2\nmyNumber: 2\n---\nbody2\n`)
			const baseFile = await app.vault.create(basePath2, `filters:\n  file.name.contains("BasesHomeEndSelfNote")\nviews:\n  - type: table\n    name: Table\n    order:\n      - myA\n      - myText\n      - myNumber\n`)
			await app.workspace.getLeaf(true).openFile(baseFile)
		}, { notePaths2: notePaths, basePath2: basePath })
		await browser.pause(800)

		const cellEl = await browser.$('.bases-tr:nth-of-type(1) [data-property="note.myText"]')
		await cellEl.click()
		await browser.pause(200)
		await browser.keys(['Escape'])
		await browser.pause(200)
		await browser.keys(['Escape'])
		await browser.pause(200)

		await expect(await activeProp()).toBe('note.myText')

		await browser.keys(['Home'])
		await browser.pause(300)
		await expect(await activeProp()).toBe('note.myA')

		await browser.keys(['End'])
		await browser.pause(300)
		await expect(await activeProp()).toBe('note.myNumber')
	})
})
