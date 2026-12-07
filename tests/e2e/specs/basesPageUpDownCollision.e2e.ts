import { browser, expect } from '@wdio/globals'
import { describe, it, after } from 'mocha'

// Bases-native-shortcut-collision investigation (fourth and final item,
// see basesSetMarkSelectColumn.e2e.ts / basesHomeEndColumnJump.e2e.ts /
// basesArrowKeyUpgradeSelfCollision.e2e.ts and tests/E2E.md's "Bases
// native-shortcut collisions" section for the first three). Page
// Up/Down turned out to be a hybrid of the first two outcomes, not a
// repeat of either one: part of it was genuinely fixable (and WAS a
// real regression, unlike Home/End's pure no-op), part of it hits the
// exact same unfixable wall as Home/End.
//
// page-up/page-down were registered with a plain `editorCallback`, the
// only command on this whole investigation that wasn't `checkCallback`
// -- Obsidian's own built-in gating for an editorCallback command just
// checks "is there an active MarkdownView/editor right now," with NO
// activeDocument.activeElement awareness at all. Confirmed live: with a
// bare PageUp/PageDown Key Upgrade bound, this meant `pageDown(editor)`
// ran against the HOST note's own body editor whenever a Bases table
// was embedded in a note (`![[some.base]]`) and real focus was on the
// Bases cell-selection container -- moving the host editor's cursor
// while the user was visibly looking at the Bases table, a real,
// confusing regression, the exact same class of bug Set-mark's own
// Ctrl-Space had (just via Obsidian's built-in editorCallback dispatch
// instead of this plugin's own checkCallback logic). Standalone-tab
// Bases was unaffected by THIS particular bug (no MarkdownView exists
// there at all, so Obsidian's own built-in gating already silently
// declined to run the command either way).
//
// Fix for that part: converted page-up/page-down to checkCallback,
// mirroring every other command on this investigation, with an
// explicit BASES_TABLE_CONTAINER_SELECTOR branch returning `false`
// ahead of the generic editor fallback -- same shape as Set-mark's own
// Ctrl-Space fix.
//
// Restoring Bases' own native page-scroll (2026-12-07): `basesTableContainer`'s
// cell now calls `redispatchWithEvacuation('page-down'/'page-up', el)`
// instead of returning `false`. Since Page Up/Down has no separate
// QSA-vs-native-key distinction (whatever's bound to it IS the native
// key Bases watches for), this is always the self-colliding case --
// the cell temporarily un-registers the command's own binding
// in-memory, redispatches a fresh synthetic PageUp/PageDown at the
// container, then restores it, all synchronously within one
// checkCallback invocation (never persisted to hotkeys.json -- see
// HotkeyManagerLike's own comment in main.ts). Test (1) below now
// asserts the active cell actually lands on the last row.
describe('Bases table view: Page Up/Down no longer corrupts the host note when embedded; native paging now works too', function () {
	const createdPaths: string[] = []

	after(async function () {
		await browser.executeObsidian(async ({ app }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:page-up', [])
			hm.setHotkeys('universal-cursor-hotkeys:page-down', [])
			hm.bake()
		})
		await browser.executeObsidian(async ({ app }, paths) => {
			for (const path of paths) {
				const file = app.vault.getFileByPath(path)
				if (file) await app.vault.delete(file)
			}
		}, createdPaths)
	})

	it('(1) standalone Bases tab: bare PageDown Key Upgrade now reaches Bases\' own native page-scroll', async function () {
		const notePaths = Array.from({ length: 20 }, (_, i) => `BasesPageUpDownNote${i}.md`)
		const basePath = 'BasesPageUpDownStandalone.base'
		createdPaths.push(...notePaths, basePath)

		await browser.executeObsidian(async ({ app }, { notePaths2, basePath2 }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:page-up', [{ modifiers: [], key: 'PageUp' }])
			hm.setHotkeys('universal-cursor-hotkeys:page-down', [{ modifiers: [], key: 'PageDown' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			app.workspace.getLeavesOfType('bases').forEach(leaf => leaf.detach())
			for (const p of [...notePaths2, basePath2]) {
				const existing = app.vault.getFileByPath(p)
				if (existing) await app.vault.delete(existing)
			}
			for (let i = 0; i < notePaths2.length; i++) {
				await app.vault.create(notePaths2[i], `---\nmyText: row${i}\n---\nbody${i}\n`)
			}
			const baseFile = await app.vault.create(basePath2, `filters:\n  file.name.contains("BasesPageUpDownNote")\nviews:\n  - type: table\n    name: Table\n    order:\n      - file.name\n      - myText\n`)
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

		// Momentarily re-enters editing mode (Enter) to read which row is
		// active via activeElement, then returns to cell-selection mode
		// (Escape, Escape) -- same technique as
		// basesArrowKeyUpgradeSelfCollision.e2e.ts's own activeCellInfo.
		async function activeRowIndex() {
			await browser.keys(['Enter'])
			await browser.pause(300)
			const result = await browser.executeObsidian(({ app }) => {
				const leaf = app.workspace.getLeavesOfType('bases')[0]
				const container = leaf?.view?.containerEl as HTMLElement
				const active = container.ownerDocument.activeElement as HTMLElement | null
				const cellWrap = active?.closest?.('[data-property]') as HTMLElement | null
				const rowEl = cellWrap?.closest('.bases-tr') as HTMLElement | null
				const rows = Array.from(container.querySelectorAll('.bases-tr')) as HTMLElement[]
				return { rowIndex: rowEl ? rows.indexOf(rowEl) : -1, lastRowIndex: rows.length - 1 }
			})
			await browser.keys(['Escape'])
			await browser.pause(150)
			await browser.keys(['Escape'])
			await browser.pause(150)
			return result
		}

		// .bases-tr:nth-of-type(1) is the first DATA row -- the header row
		// occupies array index 0, so this lands at rowIndex 1 (same
		// off-by-one convention basesArrowKeyUpgradeSelfCollision.e2e.ts's
		// own activeCellInfo relies on).
		const before = await activeRowIndex()
		await expect(before.rowIndex).toBe(1)

		let threw = false
		try {
			await browser.keys(['PageDown'])
		} catch (e) {
			threw = true
		}
		await browser.pause(400)
		await expect(threw).toBe(false)

		// With only 20 data rows, a real PageDown's "page" exceeds the
		// whole table, so it saturates at the last row -- confirmed live.
		const after = await activeRowIndex()
		await expect(after.rowIndex).toBe(after.lastRowIndex)
	})

	it('(2) Bases embedded in a note: PageDown no longer moves the HOST note\'s own cursor while focus is on the Bases table', async function () {
		const notePaths = ['BasesPageUpDownEmbedNote1.md', 'BasesPageUpDownEmbedNote2.md', 'BasesPageUpDownEmbedHost.md']
		const basePath = 'BasesPageUpDownEmbedded.base'
		createdPaths.push(...notePaths, basePath)

		await browser.executeObsidian(async ({ app }, { notePaths2, basePath2, hostPath2 }) => {
			const hm = (app as any).hotkeyManager
			hm.setHotkeys('universal-cursor-hotkeys:page-up', [{ modifiers: [], key: 'PageUp' }])
			hm.setHotkeys('universal-cursor-hotkeys:page-down', [{ modifiers: [], key: 'PageDown' }])
			hm.bake()
			app.workspace.getLeavesOfType('markdown').forEach(leaf => leaf.detach())
			app.workspace.getLeavesOfType('bases').forEach(leaf => leaf.detach())
			for (const p of [...notePaths2, basePath2]) {
				const existing = app.vault.getFileByPath(p)
				if (existing) await app.vault.delete(existing)
			}
			await app.vault.create(notePaths2[0], `---\nmyText: a\n---\nbody1\n`)
			await app.vault.create(notePaths2[1], `---\nmyText: b\n---\nbody2\n`)
			await app.vault.create(basePath2, `filters:\n  file.name.contains("BasesPageUpDownEmbedNote")\nviews:\n  - type: table\n    name: Table\n    order:\n      - file.name\n      - myText\n`)
			const hostFile = await app.vault.create(hostPath2, `# host\n\n![[${basePath2}]]\n`)
			await app.workspace.getLeaf(true).openFile(hostFile)
		}, { notePaths2: notePaths, basePath2: basePath, hostPath2: notePaths[2] })
		await browser.pause(1000)

		const cellEl = await browser.$('.bases-tr:nth-of-type(1) [data-property="note.myText"]')
		await cellEl.click()
		await browser.pause(200)
		await browser.keys(['Escape'])
		await browser.pause(200)
		await browser.keys(['Escape'])
		await browser.pause(200)

		await browser.executeObsidian(({ app }) => {
			const mdView = app.workspace.getLeavesOfType('markdown')[0]?.view as any
			mdView?.editor?.setCursor({ line: 0, ch: 0 })
		})

		await browser.keys(['PageDown'])
		await browser.pause(400)

		const hostCursorAfter = await browser.executeObsidian(({ app }) => {
			const mdView = app.workspace.getLeavesOfType('markdown')[0]?.view as any
			return mdView?.editor?.getCursor()
		})
		// Before the fix, this was {line: 3, ch: 0} on this same 3-line
		// host document -- scrollPage moved the host body's own cursor to
		// the end, even though real focus was visibly on the Bases table.
		await expect(hostCursorAfter).toEqual({ line: 0, ch: 0 })
	})
})
