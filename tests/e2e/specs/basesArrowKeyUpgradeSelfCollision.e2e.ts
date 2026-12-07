import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Bases-native-shortcut-collision investigation (third item, see
// basesSetMarkSelectColumn.e2e.ts / basesHomeEndColumnJump.e2e.ts and
// tests/E2E.md's "Bases native-shortcut collisions" section for the
// first two). This one is a self-collision, not a collision with
// Bases' own native shortcut: cursor-up/down/left/right's Bases branch
// delegates cell navigation to Bases' native handling via a synthetic
// bare-arrow dispatch (nativeKeyFallback). If a Key Upgrade ALSO binds
// that exact bare key to the same command (the only way a bare arrow
// reaches this plugin's checkCallback at all), the synthetic dispatch
// re-enters the SAME command's own checkCallback instead of ever
// reaching Bases' own listener -- the same mechanism already confirmed
// and fixed for the analogous Properties-row case
// (isKeyBoundToCommand/propertyRowMoveUp/propertyRowMoveDown).
//
// Originally (2026-11-?) this landed as a safe no-op: the existing
// suppressNativeArrowFallback guard bounded the self-re-entry to
// exactly one harmless extra invocation, but the active cell still
// silently failed to move at all, in every direction tested -- and
// cursor-left/cursor-right had no isKeyBoundToCommand-style guard of
// their own at all, reproducing the identical symptom.
//
// Fixed (2026-12-07) via redispatchWithEvacuation: instead of skipping
// the dispatch outright when self-bound, cursor-up/down/left/right's
// basesTableContainer cell now temporarily un-registers the colliding
// command's own binding in-memory (`hm.setHotkeys(fullId, [])`),
// redispatches a fresh synthetic Arrow key, then restores the binding
// -- all synchronously within the one real checkCallback invocation
// (confirmed live: checkCallback is NOT re-entered by the redispatch,
// since the key is unbound at the moment it's dispatched -- callCount
// stays 1, not 2). This reaches Bases' real listener correctly, same
// as the analogous Properties-row fix. cursor-left/right now also get
// the same self-collision guard they were missing before.
describe('Bases table view: ArrowUp/Down/Left/Right Key Upgrade self-collision now reaches Bases\' native navigation', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	it('self-bound bare Arrow keys move the active cell correctly, not just safely', async function () {
		const notePaths = ['BasesArrowSelfNote1.md', 'BasesArrowSelfNote2.md', 'BasesArrowSelfNote3.md']
		const basePath = 'BasesArrowSelf.base'
		createdPaths.push(...notePaths, basePath)

		await browser.executeObsidian(async ({ app }, { notePaths2, basePath2 }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:cursor-up', [{ modifiers: [], key: 'ArrowUp' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-down', [{ modifiers: [], key: 'ArrowDown' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-left', [{ modifiers: [], key: 'ArrowLeft' }])
			hm.setHotkeys('universal-cursor-hotkeys:cursor-right', [{ modifiers: [], key: 'ArrowRight' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			app.workspace.getLeavesOfType('bases').forEach(leaf => leaf.detach())
			for (const p of [...notePaths2, basePath2]) {
				const existing = app.vault.getFileByPath(p)
				if (existing) await app.vault.delete(existing)
			}
			await app.vault.create(notePaths2[0], `---\nmyText: a\nmyNumber: 1\n---\nbody1\n`)
			await app.vault.create(notePaths2[1], `---\nmyText: b\nmyNumber: 2\n---\nbody2\n`)
			await app.vault.create(notePaths2[2], `---\nmyText: c\nmyNumber: 3\n---\nbody3\n`)
			const baseFile = await app.vault.create(basePath2, `filters:\n  file.name.contains("BasesArrowSelfNote")\nviews:\n  - type: table\n    name: Table\n    order:\n      - file.name\n      - myText\n      - myNumber\n`)
			await app.workspace.getLeaf(true).openFile(baseFile)
		}, { notePaths2: notePaths, basePath2: basePath })
		await browser.pause(800)

		await browser.executeObsidian(({ app }) => {
			const cmd = (app as any).commands.commands['universal-cursor-hotkeys:cursor-up']
			;(window as any).__upCallCount = 0
			const orig = cmd.checkCallback.bind(cmd)
			cmd.checkCallback = (checking: boolean) => {
				(window as any).__upCallCount++
				return orig(checking)
			}
		})

		async function activeCellInfo() {
			await browser.keys(['Enter'])
			await browser.pause(300)
			const result = await browser.executeObsidian(({ app }) => {
				const leaf = app.workspace.getLeavesOfType('bases')[0]
				const container = leaf?.view?.containerEl as HTMLElement
				const active = container.ownerDocument.activeElement as HTMLElement | null
				const cellWrap = active?.closest?.('[data-property]') as HTMLElement | null
				const rowEl = cellWrap?.closest('.bases-tr') as HTMLElement | null
				const rows = Array.from(container.querySelectorAll('.bases-tr')) as HTMLElement[]
				return {
					prop: cellWrap?.getAttribute('data-property') ?? null,
					rowIndex: rowEl ? rows.indexOf(rowEl) : -1,
				}
			})
			await browser.keys(['Escape'])
			await browser.pause(150)
			await browser.keys(['Escape'])
			await browser.pause(150)
			return result
		}

		// Row 2 (BasesArrowSelfNote2, myText="b"), middle row/column --
		// has somewhere to go in every direction, so a silent
		// failure-to-move can't be confused with "already at the edge."
		const cellEl = await browser.$('.bases-tr:nth-of-type(2) [data-property="note.myText"]')
		await cellEl.click()
		await browser.pause(200)
		await browser.keys(['Escape'])
		await browser.pause(200)
		await browser.keys(['Escape'])
		await browser.pause(200)

		const start = await activeCellInfo()
		await expect(start).toEqual({ prop: 'note.myText', rowIndex: 2 })

		let threw = false
		try {
			await browser.keys(['ArrowUp'])
		} catch (e) {
			threw = true
		}
		await browser.pause(400)
		await expect(threw).toBe(false)

		// Exactly 1: the real keypress's own invocation. Evacuation's
		// redispatch does NOT re-enter checkCallback, since the command
		// is unbound at the moment it's dispatched.
		const callCount = await browser.executeObsidian(() => (window as any).__upCallCount)
		await expect(callCount).toBe(1)

		const afterArrowUp = await activeCellInfo()
		await expect(afterArrowUp).toEqual({ prop: 'note.myText', rowIndex: 1 })

		await browser.keys(['ArrowRight'])
		await browser.pause(300)
		const afterArrowRight = await activeCellInfo()
		await expect(afterArrowRight).toEqual({ prop: 'note.myNumber', rowIndex: 1 })

		await browser.keys(['ArrowLeft'])
		await browser.pause(300)
		const afterArrowLeft = await activeCellInfo()
		await expect(afterArrowLeft).toEqual({ prop: 'note.myText', rowIndex: 1 })

		await browser.keys(['ArrowDown'])
		await browser.pause(300)
		const afterArrowDown = await activeCellInfo()
		await expect(afterArrowDown).toEqual({ prop: 'note.myText', rowIndex: 2 })
	})
})
